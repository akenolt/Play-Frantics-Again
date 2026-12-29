// Turns the packets of one sender into complete game messages: ignores repeats, restores the order and joins the
// pieces of big messages.

import { ByteReader, FormatError } from './bytes.ts';
import { decodeMessage, FRAGMENT, type GameMessage, type RawMessage, splitMessages } from './messages.ts';
import type { DataPacket, TransportMessage } from './transport.ts';

export interface Received { readonly messages: GameMessage[]; readonly problems: string[] }

/** A sender can't be further ahead than this, because an ack covers only 32 messages. */
const WINDOW = 32;
/** The biggest message we accept. The photos in our recording have less than 10 kB. */
const LIMIT = 1 << 20;

export class MessageStream {
  /** Messages that arrived more than once. */
  repeats = 0;
  /** State updates that arrived after a newer one. */
  late = 0;
  #next: number | null;
  readonly #waiting = new Map<number, TransportMessage>();
  readonly #newest = new Map<number, number>();
  readonly #pieces = new Map<number, { size: number; parts: Uint8Array[] }>();

  /** Set `fromStart` if the packets begin with the first one of the connection. */
  constructor(fromStart: boolean) {
    this.#next = fromStart ? 1 : null;
  }

  receive(packet: DataPacket): Received {
    const result: Received = { messages: [], problems: [] };
    for (const message of packet.messages) {
      if (message.messageId === null) this.#receiveUpdate(message, result);
      else this.#receiveReliable(message.messageId, message, result);
    }
    return result;
  }

  /** Call this when nothing more will come. It returns what was still waiting for a missing message. */
  finish(): Received {
    const result: Received = { messages: [], problems: [] };
    while (this.#waiting.size > 0) this.#skipMissing(result);
    return result;
  }

  #receiveUpdate(message: TransportMessage, result: Received): void {
    const newest = this.#newest.get(message.channel);
    if (newest !== undefined && !isAhead(message.orderId, newest, 0x100)) {
      this.late++;
      return;
    }
    this.#newest.set(message.channel, message.orderId);
    this.#open(message, result);
  }

  #receiveReliable(id: number, message: TransportMessage, result: Received): void {
    this.#next ??= id;
    if ((id !== this.#next && !isAhead(id, this.#next, 0x10000)) || this.#waiting.has(id)) {
      this.repeats++;
      return;
    }
    this.#waiting.set(id, message);
    this.#openWaiting(result);
    while (this.#waiting.size > WINDOW) this.#skipMissing(result);
  }

  #openWaiting(result: Received): void {
    for (let message; this.#next !== null && (message = this.#waiting.get(this.#next)); this.#next = (this.#next + 1) & 0xffff) {
      this.#waiting.delete(this.#next);
      this.#open(message, result);
    }
  }

  #skipMissing(result: Received): void {
    const next = this.#next ?? 0;
    const distance = Math.min(...[...this.#waiting.keys()].map((id) => (id - next) & 0xffff));
    result.problems.push(`${distance} missing message${distance === 1 ? '' : 's'} from ID ${next} on`);
    this.#pieces.clear();
    this.#next = (next + distance) & 0xffff;
    this.#openWaiting(result);
  }

  #open(message: TransportMessage, result: Received): void {
    for (const payload of message.payloads) {
      try {
        for (const raw of splitMessages(payload)) this.#decode(message.channel, raw, result);
      } catch (error) {
        if (!(error instanceof FormatError)) throw error;
        result.problems.push(error.message);
      }
    }
  }

  #decode(channel: number, raw: RawMessage, result: Received): void {
    const complete = raw.type === FRAGMENT ? this.#join(channel, raw.body) : raw;
    if (!complete) return;
    try {
      result.messages.push(decodeMessage(complete));
    } catch (error) {
      if (!(error instanceof FormatError)) throw error;
      result.problems.push(error.message);
    }
  }

  /** Each piece has a 0 and its length in front. A single 1 marks the end. */
  #join(channel: number, body: Uint8Array): RawMessage | null {
    const pieces = this.#pieces.get(channel) ?? { size: 0, parts: [] };
    if (body[0] === 0) {
      const part = body.subarray(3);
      if (body.length < 3 || part.length !== (body[1]! | (body[2]! << 8))) throw new FormatError('piece of a big message with a wrong length');
      pieces.parts.push(part);
      pieces.size += part.length;
      this.#pieces.set(channel, pieces);
      if (pieces.size <= LIMIT) return null;
      this.#pieces.delete(channel);
      throw new FormatError(`big message with more than ${LIMIT} bytes`);
    }
    if (body[0] !== 1 || body.length !== 1) throw new FormatError('piece of a big message without a valid start');
    this.#pieces.delete(channel);
    const whole = new Uint8Array(pieces.size);
    let position = 0;
    for (const part of pieces.parts) {
      whole.set(part, position);
      position += part.length;
    }
    const reader = new ByteReader(whole);
    const size = reader.u16le(); // the lower 16 bits of the real size
    const type = reader.u16le();
    if (size !== (reader.left & 0xffff)) throw new FormatError(`big message ${type} with ${reader.left} bytes, but its size says ${size}`);
    return { type, body: reader.take(reader.left) };
  }
}

/** IDs start again at 0 after the highest number, so "ahead" means less than half a turn away. */
export function isAhead(id: number, than: number, turn: number): boolean {
  const distance = (id - than + turn) % turn;
  return distance > 0 && distance < turn / 2;
}
