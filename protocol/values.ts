// The values inside a game message, as Unity's NetworkWriter writes them.
// See "How values are written" in docs/protocol.md.

import { type ByteReader, type ByteWriter, FormatError } from './bytes.ts';
import type { Encoding } from './tables.ts';

export interface Vector { readonly x: number; readonly y: number }
export interface Scene { readonly name: string; readonly loadAdditively: boolean; readonly isLoading: boolean; readonly started: boolean }
export type Value = number | boolean | string | null | Uint8Array | Vector | readonly string[] | readonly number[] | readonly Scene[];

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const toUtf8 = new TextEncoder();

export function readValue(reader: ByteReader, encoding: Encoding): Value {
  switch (encoding) {
    case 'bool': return readBool(reader);
    case 'byte': return reader.u8();
    case 'int32': return reader.i32le();
    case 'packed': return readPacked(reader, 32);
    case 'float': return reader.f32le();
    case 'half': return readHalf(reader);
    case 'vector': return { x: reader.f32le(), y: reader.f32le() };
    case 'string': return readString(reader);
    case 'optional string': return readBool(reader) ? readString(reader) : null;
    case 'bytes': return reader.take(reader.u16le());
    case 'string list': return readList(reader, readString);
    case 'packed list': return readList(reader, (r) => readPacked(r, 64));
    case 'scene list': return readList(reader, readScene);
  }
}

/** Small numbers take one byte. Bigger ones start with a byte that says how to read the rest. */
function readPacked(reader: ByteReader, bits: 32 | 64): number {
  const first = reader.u8();
  if (first <= 240) return first;
  if (first <= 248) return 240 + 256 * (first - 241) + reader.u8();
  if (first === 249) return 2288 + 256 * reader.u8() + reader.u8();
  const length = first - 247;
  if (length > bits / 8) throw new FormatError(`packed number of ${length} bytes`);
  let value = 0n;
  for (const [i, byte] of reader.take(length).entries()) value |= BigInt(byte) << BigInt(8 * i);
  return Number(BigInt.asIntN(bits, value)); // the game writes its signed numbers this way
}

function readBool(reader: ByteReader): boolean {
  const byte = reader.u8();
  if (byte > 1) throw new FormatError(`bool with the value ${byte}`);
  return byte === 1;
}

function readHalf(reader: ByteReader): number {
  const bits = reader.u16le();
  const sign = bits & 0x8000 ? -1 : 1;
  const exponent = (bits >> 10) & 0x1f;
  const fraction = (bits & 0x3ff) / 0x400;
  if (exponent === 0) return sign * fraction * 2 ** -14;
  if (exponent === 0x1f) return fraction ? NaN : sign * Infinity;
  return sign * (1 + fraction) * 2 ** (exponent - 15);
}

function readString(reader: ByteReader): string {
  const bytes = reader.take(reader.u16le());
  try {
    return utf8.decode(bytes);
  } catch {
    throw new FormatError('text that is not UTF-8');
  }
}

function readScene(reader: ByteReader): Scene {
  return { name: readString(reader), loadAdditively: readBool(reader), isLoading: readBool(reader), started: readBool(reader) };
}

function readList<T>(reader: ByteReader, readItem: (reader: ByteReader) => T): T[] {
  const list: T[] = [];
  for (let count = reader.u16le(); count > 0; count--) list.push(readItem(reader));
  return list;
}

/** The counterpart of readValue. It throws a TypeError if the value doesn't fit the encoding. */
export function writeValue(writer: ByteWriter, encoding: Encoding, value: Value): void {
  switch (encoding) {
    case 'bool': return writer.u8(bool(value) ? 1 : 0);
    case 'byte': return writer.u8(integer(value, 0, 0xff));
    case 'int32': return writer.i32le(integer(value, -(2 ** 31), 2 ** 31 - 1));
    case 'packed': return writePacked(writer, value, 32);
    case 'float': return writer.f32le(number(value));
    case 'half': return writeHalf(writer, number(value));
    case 'vector': return writeVector(writer, value);
    case 'string': return writeString(writer, value);
    case 'optional string': {
      writer.u8(value === null ? 0 : 1);
      return value === null ? undefined : writeString(writer, value);
    }
    case 'bytes': {
      if (!(value instanceof Uint8Array)) throw new TypeError('bytes expected');
      return writeBytes(writer, value);
    }
    case 'string list': return writeList(writer, value, writeString);
    case 'packed list': return writeList(writer, value, (w, item) => writePacked(w, item, 64));
    case 'scene list': return writeList(writer, value, writeScene);
  }
}

function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new TypeError('true or false expected');
  return value;
}

function number(value: unknown): number {
  if (typeof value !== 'number') throw new TypeError('number expected');
  return value;
}

function integer(value: unknown, min: number, max: number): number {
  if (!Number.isInteger(value) || number(value) < min || number(value) > max) throw new TypeError(`whole number from ${min} to ${max} expected`);
  return number(value);
}

function writePacked(writer: ByteWriter, value: unknown, bits: 32 | 64): void {
  // Negative numbers are written as if they had no sign, so they always take the longest form.
  const n = BigInt.asUintN(bits, BigInt(integer(value, bits === 32 ? -(2 ** 31) : Number.MIN_SAFE_INTEGER, bits === 32 ? 2 ** 32 - 1 : Number.MAX_SAFE_INTEGER)));
  if (n <= 240n) return writer.u8(Number(n));
  if (n <= 2287n) {
    writer.u8(241 + (Number(n) - 240 >> 8));
    return writer.u8(Number(n) - 240 & 0xff);
  }
  if (n <= 67823n) {
    writer.u8(249);
    writer.u8(Number(n) - 2288 >> 8);
    return writer.u8(Number(n) - 2288 & 0xff);
  }
  let length = 3;
  while (n >> BigInt(8 * length)) length++;
  writer.u8(247 + length);
  for (let i = 0; i < length; i++) writer.u8(Number(n >> BigInt(8 * i) & 0xffn));
}

function writeHalf(writer: ByteWriter, value: number): void {
  const sign = value < 0 || Object.is(value, -0) ? 0x8000 : 0;
  const size = Math.abs(value);
  let bits: number;
  if (Number.isNaN(value)) bits = 0x7e00;
  else if (size < 2 ** -14) bits = Math.round(size * 2 ** 24);
  else {
    const exponent = Math.floor(Math.log2(size));
    // A fraction that rounds up to 1024 correctly raises the exponent by one.
    bits = size >= 65520 ? 0x7c00 : (exponent + 15) * 0x400 + Math.round((size / 2 ** exponent - 1) * 0x400);
  }
  writer.u16le(sign | bits);
}

function writeVector(writer: ByteWriter, value: Value): void {
  const { x, y } = Object(value) as Partial<Vector>;
  writer.f32le(number(x));
  writer.f32le(number(y));
}

function writeString(writer: ByteWriter, value: unknown): void {
  if (typeof value !== 'string') throw new TypeError('text expected');
  writeBytes(writer, toUtf8.encode(value));
}

function writeBytes(writer: ByteWriter, bytes: Uint8Array): void {
  writer.u16le(integer(bytes.length, 0, 0xffff));
  writer.put(bytes);
}

function writeScene(writer: ByteWriter, value: unknown): void {
  const { name, loadAdditively, isLoading, started } = Object(value) as Partial<Scene>;
  writeString(writer, name);
  for (const flag of [loadAdditively, isLoading, started]) writer.u8(bool(flag) ? 1 : 0);
}

function writeList(writer: ByteWriter, value: Value, writeItem: (writer: ByteWriter, item: unknown) => void): void {
  if (!Array.isArray(value)) throw new TypeError('list expected');
  writer.u16le(integer(value.length, 0, 0xffff));
  for (const item of value) writeItem(writer, item);
}
