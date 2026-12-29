// The game's messages: which number means what, and which values they contain. See docs/messages.md.

import { ByteReader, ByteWriter, FormatError } from './bytes.ts';
import { type Encoding, FIELDS, JOIN_MESSAGES, type Level, LEVELS, SHARED_MESSAGES, SHARED_SCREENS, SHARED_STATE } from './tables.ts';
import { readValue, type Value, writeValue } from './values.ts';

export interface RawMessage { readonly type: number; readonly body: Uint8Array }

export interface GameMessage {
  readonly type: number;
  readonly name: string;
  /** The level it belongs to, or null for the messages about joining. */
  readonly level: Level | null;
  readonly values: Readonly<Record<string, Value>>;
}

export const FRAGMENT = 17;
/** The most that fits into one payload. Unity splits bigger messages into pieces of 1368 bytes. */
const PAYLOAD = 1400;
const PIECE = 1368;

/** Messages of Unity itself that Frantics uses. */
const UNITY_MESSAGES: Readonly<Record<number, string>> = { 12: 'SpawnFinished', 35: 'Ready' };
const UNITY_FIELDS: Readonly<Record<string, readonly (readonly [string, Encoding])[]>> = { SpawnFinished: [['state', 'packed']], Ready: [] };

const stateFields = new Map(LEVELS.map((level) => {
  const fields = [...SHARED_STATE];
  for (const [number, name, encoding] of level.extraState) fields.splice(number, 0, [name, encoding]);
  return [level, fields];
}));

/** One payload can contain several messages, each with its size and type in front. */
export function splitMessages(payload: Uint8Array): RawMessage[] {
  const reader = new ByteReader(payload);
  const messages: RawMessage[] = [];
  while (reader.left > 0) {
    const size = reader.u16le();
    const type = reader.u16le();
    messages.push({ type, body: reader.take(size) });
  }
  return messages;
}

/** Levels start at 100 and have 100 numbers each. The messages about joining count as level 254. */
export function identify(type: number): { name: string; level: Level | null } | null {
  const unity = UNITY_MESSAGES[type];
  if (unity) return { name: unity, level: null };
  const number = Math.floor((type - 100) / 100);
  const position = (type - 100) % 100;
  const level = LEVELS[number] ?? null;
  const name = number === 254 ? JOIN_MESSAGES[position] : level && [...SHARED_MESSAGES, ...level.messages][position];
  return name ? { name, level } : null;
}

export function decodeMessage({ type, body }: RawMessage): GameMessage {
  const found = identify(type);
  if (!found) throw new FormatError(`unknown message ${type} with ${body.length} bytes`);
  const { name, level } = found;
  const reader = new ByteReader(body);
  const values: Record<string, Value> = {};
  try {
    if (name === 'State' && level) readState(reader, level, values);
    else for (const [field, encoding] of FIELDS[name] ?? UNITY_FIELDS[name] ?? []) values[field] = readValue(reader, encoding);
    if (reader.left > 0) throw new FormatError(`${reader.left} bytes too many`);
  } catch (error) {
    if (error instanceof FormatError) error.message = `${type} ${name}: ${error.message}`;
    throw error;
  }
  return { type, name, level, values };
}

/** A state lists only some of its fields, each with its number in front. */
function readState(reader: ByteReader, level: Level, values: Record<string, Value>): void {
  const fields = stateFields.get(level)!;
  while (reader.left > 0) {
    const number = reader.u8();
    const field = fields[number];
    if (!field) throw new FormatError(`no state field ${number}`);
    values[field[0]] = readValue(reader, field[1]);
  }
}

export function screenName(level: Level, number: number): string {
  return level.screens[number] ?? SHARED_SCREENS[number] ?? `screen ${number}`;
}

/** The number of a message. Pass null as the level for Unity's messages and those about joining. */
export function messageType(name: string, levelName: string | null): number {
  if (levelName === null) {
    const unity = Object.keys(UNITY_MESSAGES).find((type) => UNITY_MESSAGES[Number(type)] === name);
    const position = JOIN_MESSAGES.indexOf(name);
    if (unity || position >= 0) return unity ? Number(unity) : 25500 + position;
  }
  const number = LEVELS.findIndex((level) => level.name === levelName);
  const position = number < 0 ? -1 : [...SHARED_MESSAGES, ...LEVELS[number]!.messages].indexOf(name);
  if (position < 0) throw new RangeError(`no message ${name} in ${levelName ?? 'the join messages'}`);
  return 100 + 100 * number + position;
}

/** Writes a message with its size and type in front. All its fields are needed, except for a State message. */
export function encodeMessage(type: number, values: Readonly<Record<string, Value>> = {}): Uint8Array {
  const found = identify(type);
  if (!found) throw new RangeError(`unknown message ${type}`);
  const { name, level } = found;
  const body = new ByteWriter();
  if (name === 'State' && level) {
    for (const [number, [field, encoding]] of stateFields.get(level)!.entries()) {
      if (!(field in values)) continue;
      body.u8(number);
      writeValue(body, encoding, values[field]!);
    }
  } else {
    for (const [field, encoding] of FIELDS[name] ?? UNITY_FIELDS[name] ?? []) {
      if (!(field in values)) throw new TypeError(`${name} needs ${field}`);
      writeValue(body, encoding, values[field]!);
    }
  }
  return withHeader(type, body.finish());
}

/** Packs messages into payloads for channel 0, as Unity does: big ones are split, and small ones share a payload. */
export function packMessages(messages: readonly Uint8Array[]): Uint8Array[] {
  const payloads: Uint8Array[] = [];
  let payload = new ByteWriter();
  for (const part of messages.flatMap(splitBigMessage)) {
    if (payload.length + part.length > PAYLOAD) {
      payloads.push(payload.finish());
      payload = new ByteWriter();
    }
    payload.put(part);
  }
  if (payload.length > 0) payloads.push(payload.finish());
  return payloads;
}

function splitBigMessage(message: Uint8Array): Uint8Array[] {
  if (message.length <= PAYLOAD) return [message];
  const pieces: Uint8Array[] = [];
  for (let at = 0; at < message.length; at += PIECE) {
    const part = message.subarray(at, at + PIECE);
    pieces.push(withHeader(FRAGMENT, Uint8Array.of(0, part.length & 0xff, part.length >> 8, ...part)));
  }
  return [...pieces, withHeader(FRAGMENT, Uint8Array.of(1))];
}

function withHeader(type: number, body: Uint8Array): Uint8Array {
  const writer = new ByteWriter();
  writer.u16le(body.length & 0xffff); // a big message can have more than fits here
  writer.u16le(type);
  writer.put(body);
  return writer.finish();
}
