// The player's side of a connection to the console. It has no clock and no socket of its own: the owner passes in the
// time and the packets that arrive, and sends the packets that come out. So it runs the same way in the relay and in tests.
// Why it behaves like this: "Behaviour of a connection" in docs/protocol.md.

import { FormatError } from './bytes.ts';
import { packMessages } from './messages.ts';
import { isAhead, MessageStream, type Received } from './stream.ts';
import { type Ack, ackedMessages, type DataPacket, type Disconnect, DISCONNECT_REASONS, type Packet, type Ping, readPacket,
  type TransportMessage, writePacket } from './transport.ts';

/** The app has two setups. A console accepts only one of them, depending on its version of the game. */
export interface Setup { readonly name: string; readonly crc: number; readonly pingInterval: number }

/** In the order in which the app tries them, each from a new port. */
export const SETUPS: readonly Setup[] = [
  { name: 'setup 1', crc: 0x1e52e2b7, pingInterval: 500 },
  { name: 'setup 2', crc: 0x8b8c60b5, pingInterval: 1500 },
];

export const LIBRARY_VERSION = 0x01000300;
/** Our own number for the connection. There is only one per socket. */
const LOCAL = 1;

// All times are in milliseconds.
const CONNECT_AGAIN = 1500;
const CONNECT_ATTEMPTS = 5;
const SECOND_PING = 100;
/** Without any packet for this long, both sides count the connection as lost. */
const SILENCE = 5000;
/** The console sends a message again after about 70 ms without an ack, so ours has to be faster. */
const ACK_DELAY = 10;
/** The console's acks take up to 25 ms. */
const SEND_AGAIN = 75;
const SEND_AGAIN_AT_MOST = 600;
/** An ack covers 32 messages, but the console rounds its end up by as many as 7. So this many can never fall out of it. */
const IN_FLIGHT = 24;

export interface Ending { readonly by: 'console' | 'network' | 'player'; readonly reason: string }

interface Unacked { readonly id: number; readonly payload: Uint8Array; due: number; wait: number }

export interface ConnectionOptions {
  readonly setup: Setup;
  readonly transmit: (packet: Uint8Array) => void;
  /** Random, unless a test needs certain numbers. */
  readonly ids?: { readonly session: number; readonly packet: number };
}

export class Connection {
  state: 'connecting' | 'connected' | 'closed' = 'connecting';
  /** Why the connection is closed. */
  ending: Ending | null = null;

  readonly #setup: Setup;
  readonly #transmit: (packet: Uint8Array) => void;
  readonly #session: number;
  #packetId: number;
  #remote = { session: 0, connection: 0 };

  #attempts = 0;
  #nextConnect = -Infinity;
  #nextPing = Infinity;
  #lastHeard = 0;
  #lastPing: { readonly sent: number; readonly arrived: number } | null = null;

  /** Payloads that haven't been sent yet. */
  #waiting: Uint8Array[] = [];
  /** Payloads that have been sent, but the console hasn't confirmed them. Oldest first. */
  #unacked: Unacked[] = [];
  #messageId = 0;
  #updateId = 0;

  readonly #incoming = new MessageStream(true);
  readonly #arrived = new ArrivedMessages();
  #ackDue = Infinity;

  constructor({ setup, transmit, ids = randomIds() }: ConnectionOptions) {
    this.#setup = setup;
    this.#transmit = transmit;
    this.#session = ids.session;
    this.#packetId = ids.packet;
  }

  /** Does everything that is due by now. Call it every few milliseconds. The first call sends the first packet. */
  tick(now: number): void {
    if (this.state === 'connecting') return this.#connect(now);
    if (this.state === 'closed') return;
    if (now - this.#lastHeard > SILENCE) return this.#close('network', 'silence');
    if (now >= this.#nextPing) this.#ping(now, this.#setup.pingInterval);
    this.#sendDue(now);
    if (now >= this.#ackDue) this.#sendData([]);
  }

  /** Sends messages reliably and in order. Those passed together share a packet if they fit. */
  send(messages: readonly Uint8Array[], now: number): void {
    if (this.state === 'closed') return;
    this.#waiting.push(...packMessages(messages));
    this.#sendDue(now);
  }

  /** Sends a message once, without making sure that it arrives. Only for values that the next message replaces anyway. */
  sendUpdate(message: Uint8Array): void {
    if (this.state !== 'connected') return;
    this.#updateId = (this.#updateId + 1) & 0xff;
    this.#sendData([{ channel: 1, messageId: null, orderId: this.#updateId, payloads: [message] }]);
  }

  /** Takes a packet from the console and returns the game messages that are complete now, in the right order. */
  receive(bytes: Uint8Array, now: number): Received {
    let packet: Packet;
    try {
      packet = readPacket(bytes);
    } catch (error) {
      if (!(error instanceof FormatError)) throw error;
      return { messages: [], problems: [error.message] };
    }
    if (packet.kind === 'data') return this.#receiveData(packet, now);
    if (packet.kind === 'ping') this.#receivePing(packet, now);
    if (packet.kind === 'disconnect') this.#receiveDisconnect(packet);
    return { messages: [], problems: [] };
  }

  /** Leaves like the app: it sends nothing more, and the console notices after a few seconds. */
  leave(): void {
    if (this.state !== 'closed') this.#close('player', 'left');
  }

  #connect(now: number): void {
    if (now < this.#nextConnect) return;
    if (this.#attempts === CONNECT_ATTEMPTS) return this.#close('network', 'no answer');
    this.#attempts++;
    this.#nextConnect = now + CONNECT_AGAIN;
    this.#write({ kind: 'connect', ...this.#header(), libraryVersion: LIBRARY_VERSION, crc: this.#setup.crc });
  }

  #receivePing(packet: Ping, now: number): void {
    if (this.state === 'closed' || packet.remoteSessionId !== this.#session || packet.remoteConnection !== LOCAL) return;
    if (this.state === 'connecting') {
      // The first ping means that the console accepts us. Our own first one doesn't mention it, like the app's.
      this.#remote = { session: packet.sessionId, connection: packet.localConnection };
      this.state = 'connected';
      this.#ping(now, SECOND_PING);
    }
    if (packet.sessionId !== this.#remote.session) return;
    this.#lastHeard = now;
    this.#lastPing = { sent: packet.sent, arrived: now };
    this.#sendDue(now);
  }

  #receiveDisconnect(packet: Disconnect): void {
    if (this.state === 'closed' || packet.remoteConnection !== LOCAL) return;
    if (packet.sessionId !== 0 && packet.sessionId !== this.#remote.session) return;
    this.#close('console', DISCONNECT_REASONS[packet.reason] ?? `reason ${packet.reason}`);
  }

  #receiveData(packet: DataPacket, now: number): Received {
    if (this.state !== 'connected' || packet.connectionId !== LOCAL || packet.sessionId !== this.#remote.session) return { messages: [], problems: [] };
    this.#lastHeard = now;
    const acked = new Set(ackedMessages(packet.ack));
    this.#unacked = this.#unacked.filter((message) => !acked.has(message.id));
    for (const { messageId } of packet.messages) {
      if (messageId === null) continue;
      this.#arrived.add(messageId);
      this.#ackDue = Math.min(this.#ackDue, now + ACK_DELAY); // also for repeats, because our last ack may be lost
    }
    this.#sendDue(now);
    return this.#incoming.receive(packet);
  }

  #sendDue(now: number): void {
    if (this.state !== 'connected') return;
    while (this.#waiting.length > 0 && this.#inFlight < IN_FLIGHT) {
      this.#messageId = (this.#messageId + 1) & 0xffff;
      this.#unacked.push({ id: this.#messageId, payload: this.#waiting.shift()!, due: now, wait: SEND_AGAIN });
    }
    for (const message of this.#unacked) {
      if (now < message.due) continue;
      message.due = now + message.wait;
      message.wait = Math.min(2 * message.wait, SEND_AGAIN_AT_MOST);
      this.#sendData([{ channel: 0, messageId: message.id, orderId: message.id & 0xff, payloads: [message.payload] }]);
    }
  }

  /** Counts from the oldest message without an ack to the newest one. */
  get #inFlight(): number {
    const oldest = this.#unacked[0];
    return oldest ? ((this.#messageId - oldest.id) & 0xffff) + 1 : 0;
  }

  #sendData(messages: readonly TransportMessage[]): void {
    this.#ackDue = Infinity; // every data packet contains the newest acks
    this.#write({ kind: 'data', connectionId: this.#remote.connection, packetId: this.#nextPacketId(), sessionId: this.#session, ack: this.#arrived.ack, messages });
  }

  #ping(now: number, next: number): void {
    this.#nextPing = now + next;
    const clock = (time: number): number => Math.floor(time) >>> 0;
    this.#write({
      kind: 'ping', ...this.#header(), sent: clock(now), lastReceived: this.#lastPing?.sent ?? 0,
      sinceReceived: clock(now - (this.#lastPing?.arrived ?? 0)), internalDrop: 0, externalDrop: 0, remoteSessionId: this.#remote.session,
    });
  }

  #header(): { packetId: number; sessionId: number; localConnection: number; remoteConnection: number } {
    return { packetId: this.#nextPacketId(), sessionId: this.#session, localConnection: LOCAL, remoteConnection: this.#remote.connection };
  }

  /** Counts all packets, whatever their kind. */
  #nextPacketId(): number {
    const id = this.#packetId;
    this.#packetId = (id + 1) & 0xffff;
    return id;
  }

  #write(packet: Packet): void {
    this.#transmit(writePacket(packet));
  }

  #close(by: Ending['by'], reason: string): void {
    this.state = 'closed';
    this.ending = { by, reason };
    this.#waiting = [];
    this.#unacked = [];
  }
}

function randomIds(): { session: number; packet: number } {
  return { session: 1 + Math.floor(Math.random() * 0xffff), packet: Math.floor(Math.random() * 0x10000) };
}

/** Remembers which messages have arrived. Inside, the numbers don't start again after 65535. */
class ArrivedMessages {
  #highest = 0;
  readonly #recent = new Set<number>();

  add(id: number): void {
    const highest = this.#highest & 0xffff;
    const number = isAhead(id, highest, 0x10000) ? this.#highest + ((id - highest) & 0xffff) : this.#highest - ((highest - id) & 0xffff);
    this.#highest = Math.max(this.#highest, number);
    this.#recent.add(number);
    for (const old of this.#recent) if (old < this.#highest - 64) this.#recent.delete(old);
  }

  /** The window ends at the highest message, rounded up to a multiple of 8. The first possible window is 1 to 32. */
  get ack(): Ack {
    const end = Math.max(32, Math.ceil(this.#highest / 8) * 8);
    let bits = 0;
    for (let number = end - 31; number <= end; number++) bits = (bits << 1) | (this.#recent.has(number) ? 1 : 0);
    return { messageId: end & 0xffff, bits: bits >>> 0 };
  }
}
