// Decodes recorded packets into connections, each with a list of what happened.

import { FormatError } from './bytes.ts';
import type { GameMessage } from './messages.ts';
import { MessageStream, type Received } from './stream.ts';
import { type Connect, type Disconnect, GAME_PORT, type Packet, readPacket } from './transport.ts';

export interface Endpoint { readonly address: string; readonly port: number }

export interface RecordedPacket {
  /** Seconds since 1970. */
  readonly time: number;
  readonly from: Endpoint;
  readonly to: Endpoint;
  readonly payload: Uint8Array;
}

export type Side = 'phone' | 'console';

export type RecordedEvent = { readonly time: number; readonly from: Side } & (
  | { readonly packet: Connect | Disconnect }
  | { readonly message: GameMessage }
  | { readonly problem: string }
);

export interface Connection {
  readonly start: number;
  end: number;
  /** False if the recording started later than the connection. */
  readonly complete: boolean;
  /** True once the console has answered with a ping or a message. */
  accepted: boolean;
  readonly events: RecordedEvent[];
  packets: number;
  pings: number;
  /** Messages that were sent more than once, and state updates that came too late. */
  repeats: number;
}

/** Two recordings can overlap. The same packet ID within this many seconds means the same packet. */
const SAME_PACKET = 60;

/** The packets must be in the order of their time. Traffic on other ports is ignored. */
export function decodeRecording(packets: Iterable<RecordedPacket>): Connection[] {
  const connections = new Map<string, Decoder>();
  for (const packet of packets) {
    const from: Side | null = packet.to.port === GAME_PORT ? 'phone' : packet.from.port === GAME_PORT ? 'console' : null;
    if (!from) continue;
    const [phone, server] = from === 'phone' ? [packet.from, packet.to] : [packet.to, packet.from];
    const key = `${phone.address}:${phone.port} ${server.address}`;
    let decoder = connections.get(key);
    if (!decoder) connections.set(key, decoder = new Decoder(packet));
    decoder.receive(from, packet);
  }
  return [...connections.values()].map((decoder) => decoder.finish());
}

class Decoder {
  readonly connection: Connection;
  readonly #streams: Record<Side, MessageStream>;
  readonly #seen: Record<Side, Map<number, number>> = { phone: new Map(), console: new Map() };

  constructor(first: RecordedPacket) {
    const complete = isConnect(first.payload);
    this.connection = { start: first.time, end: first.time, complete, accepted: !complete, events: [], packets: 0, pings: 0, repeats: 0 };
    this.#streams = { phone: new MessageStream(complete), console: new MessageStream(complete) };
  }

  receive(from: Side, { time, payload }: RecordedPacket): void {
    const { connection } = this;
    let packet: Packet;
    try {
      packet = readPacket(payload);
    } catch (error) {
      if (!(error instanceof FormatError)) throw error;
      connection.packets++;
      connection.events.push({ time, from, problem: error.message });
      return;
    }
    const last = this.#seen[from].get(packet.packetId);
    this.#seen[from].set(packet.packetId, time);
    if (last !== undefined && time - last < SAME_PACKET) return;

    connection.packets++;
    connection.end = time;
    if (from === 'console' && packet.kind !== 'disconnect') connection.accepted = true;
    if (packet.kind === 'ping') connection.pings++;
    else if (packet.kind === 'data') this.#add(time, from, this.#streams[from].receive(packet));
    else connection.events.push({ time, from, packet });
  }

  finish(): Connection {
    for (const from of ['phone', 'console'] as const) {
      this.#add(this.connection.end, from, this.#streams[from].finish());
      this.connection.repeats += this.#streams[from].repeats + this.#streams[from].late;
    }
    return this.connection;
  }

  #add(time: number, from: Side, { messages, problems }: Received): void {
    for (const problem of problems) this.connection.events.push({ time, from, problem });
    for (const message of messages) this.connection.events.push({ time, from, message });
  }
}

function isConnect(payload: Uint8Array): boolean {
  return payload[0] === 0 && payload[1] === 0 && payload[2] === 1;
}
