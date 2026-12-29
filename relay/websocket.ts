// The server's side of a WebSocket (RFC 6455). Node.js only comes with the browser's side. This is all that our page needs: texts in
// both directions, no compression and no binary data. Whoever sends anything else, or too much, gets disconnected.

import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import type { Duplex } from 'node:stream';

const LONGEST_MESSAGE = 20_000; // bytes
/** A phone that sleeps takes nothing. With more than this waiting for it, we give up. */
const MOST_WAITING = 200_000; // bytes
const FINAL = 0x80;
const MASKED = 0x80;
const [CONTINUATION, TEXT, CLOSE, PING, PONG] = [0, 1, 8, 9, 10];
/** Why we close a connection, as the browser gets to know it. */
const REASONS = { done: 1000, unexpected: 1002, notText: 1007, tooLong: 1009 } as const;

export interface Listener {
  message(text: string): void;
  /** Comes exactly once, whoever ends the connection. */
  close(): void;
}

/** Answers a browser that wants to open a WebSocket. Returns null and hangs up if the request isn't right. */
export function acceptWebSocket(request: IncomingMessage, socket: Duplex): WebSocketConnection | null {
  const { upgrade, host, origin, 'sec-websocket-key': key, 'sec-websocket-version': version } = request.headers;
  // Browsers say which page wants the connection. Only our own page gets one, not some other website that a guest has open.
  const foreign = origin !== undefined && origin !== `http://${host}` && origin !== `https://${host}`;
  if (request.method !== 'GET' || upgrade?.toLowerCase() !== 'websocket' || version !== '13' || !key || foreign) {
    socket.end(`HTTP/1.1 ${foreign ? '403 Forbidden' : '400 Bad Request'}\r\nConnection: close\r\n\r\n`);
    return null;
  }
  const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  return new WebSocketConnection(socket);
}

export class WebSocketConnection {
  /** Set this right after the connection is accepted. */
  listener: Listener = { message() {}, close() {} };
  readonly #socket: Duplex;
  #waiting: Buffer = Buffer.alloc(0);
  /** The pieces of a text that isn't complete yet. */
  #pieces: Buffer[] = [];
  #open = true;

  constructor(socket: Duplex) {
    this.#socket = socket;
    if (socket instanceof Socket) socket.setNoDelay(true).setKeepAlive(true, 30_000); // no waiting for more to send, and no dead connections
    socket.on('data', (data: Buffer) => this.#receive(data));
    socket.on('error', () => this.#end()); // phones vanish without a goodbye
    socket.on('close', () => this.#end());
    socket.on('end', () => this.#end());
  }

  send(text: string): void {
    if (!this.#open) return;
    this.#write(TEXT, Buffer.from(text));
    if (this.#socket.writableLength > MOST_WAITING) this.#end();
  }

  close(reason: keyof typeof REASONS = 'done'): void {
    if (!this.#open) return;
    const code = Buffer.alloc(2);
    code.writeUInt16BE(REASONS[reason]);
    this.#write(CLOSE, code);
    this.#end();
  }

  #receive(data: Buffer): void {
    this.#waiting = this.#waiting.length > 0 ? Buffer.concat([this.#waiting, data]) : data;
    while (this.#open) {
      const frame = this.#takeFrame();
      if (!frame) return;
      const { kind, final, content } = frame;
      if (kind === CLOSE) this.close();
      else if (kind === PING) this.#write(PONG, content);
      else if (kind === TEXT || kind === CONTINUATION) this.#receiveText(kind, final, content);
    }
  }

  /** Cuts the next frame out of what has arrived. Returns null if it isn't complete yet or not allowed. */
  #takeFrame(): { kind: number; final: boolean; content: Buffer } | null {
    const bytes = this.#waiting;
    if (bytes.length < 2) return null;
    const [first, second] = [bytes[0]!, bytes[1]!];
    const kind = first & 0x0f;
    const final = (first & FINAL) !== 0;
    const isControl = kind >= CLOSE;
    const allowed = [CONTINUATION, TEXT, CLOSE, PING, PONG].includes(kind) && (first & 0x70) === 0 && (second & MASKED) !== 0;
    let length = second & 0x7f;
    if (!allowed || (isControl && (!final || length > 125))) return this.#refuse('unexpected');
    if (length === 127) return this.#refuse('tooLong');
    let at = 2;
    if (length === 126) {
      if (bytes.length < 4) return null;
      length = bytes.readUInt16BE(2);
      at = 4;
    }
    if (length > LONGEST_MESSAGE) return this.#refuse('tooLong');
    if (bytes.length < at + 4 + length) return null;
    const mask = bytes.subarray(at, at + 4);
    const content = Buffer.from(bytes.subarray(at + 4, at + 4 + length));
    for (let i = 0; i < length; i++) content[i]! ^= mask[i % 4]!;
    this.#waiting = bytes.subarray(at + 4 + length);
    return { kind, final, content };
  }

  #receiveText(kind: number, final: boolean, content: Buffer): void {
    if ((kind === TEXT) === this.#pieces.length > 0) return void this.#refuse('unexpected'); // a new text inside another one, or a piece without a start
    this.#pieces.push(content);
    if (this.#pieces.reduce((sum, piece) => sum + piece.length, 0) > LONGEST_MESSAGE || this.#pieces.length > 100) return void this.#refuse('tooLong');
    if (!final) return;
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(this.#pieces));
    } catch {
      return void this.#refuse('notText');
    }
    this.#pieces = [];
    this.listener.message(text);
  }

  #refuse(reason: keyof typeof REASONS): null {
    this.close(reason);
    return null;
  }

  #write(kind: number, content: Buffer): void {
    const header = content.length < 126 ? Buffer.of(FINAL | kind, content.length) : Buffer.alloc(content.length < 0x10000 ? 4 : 10);
    if (header.length === 4) {
      header.set([FINAL | kind, 126]);
      header.writeUInt16BE(content.length, 2);
    } else if (header.length === 10) {
      header.set([FINAL | kind, 127]);
      header.writeUInt32BE(content.length, 6);
    }
    this.#socket.write(Buffer.concat([header, content]));
  }

  #end(): void {
    if (!this.#open) return;
    this.#open = false;
    this.#waiting = Buffer.alloc(0);
    this.#socket.end();
    // If the phone is gone, nobody confirms the end.
    setTimeout(() => this.#socket.destroy(), 1000).unref();
    this.listener.close();
  }
}
