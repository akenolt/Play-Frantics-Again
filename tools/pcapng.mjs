// Reads the UDP packets of a recording made with Wireshark (pcapng), and writes recordings in the same format.
// The format is public: https://datatracker.ietf.org/doc/draft-ietf-opsawg-pcapng/

import { closeSync, openSync, writeSync } from 'node:fs';
import { ByteWriter, FormatError } from '../protocol/bytes.ts';

const SECTION = 0x0a0d0d0a;
const INTERFACE = 1;
const PACKET = 6;
const ETHERNET = 1;

/** Returns the packets, plus notes about anything that was left out. */
export function readRecording(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || view.getUint32(0) !== SECTION) throw new FormatError('This is not a pcapng file. Wireshark saves this format by default.');
  const packets = [];
  const notes = new Set();
  let interfaces = [];
  let little = true;
  for (let start = 0; start < bytes.length;) {
    if (start + 12 > bytes.length) { notes.add(CUT_OFF); break; }
    if (view.getUint32(start) === SECTION) { // the only number that is the same in both byte orders
      little = view.getUint32(start + 8) !== 0x1a2b3c4d;
      interfaces = [];
    }
    const type = view.getUint32(start, little);
    const length = view.getUint32(start + 4, little);
    if (length < 12 || length % 4 !== 0) throw new FormatError(`The recording is damaged at byte ${start}.`);
    if (start + length > bytes.length) { notes.add(CUT_OFF); break; }
    if (type === INTERFACE) {
      if (length < 20) throw new FormatError(`The recording is damaged at byte ${start}.`);
      interfaces.push({ link: view.getUint16(start + 8, little), ticks: ticksPerSecond(view, start + 16, start + length - 4, little) });
    } else if (type === PACKET) {
      if (length < 32) throw new FormatError(`The recording is damaged at byte ${start}.`);
      const source = interfaces[view.getUint32(start + 8, little)];
      const size = view.getUint32(start + 20, little);
      if (!source || size > length - 32) throw new FormatError(`The recording is damaged at byte ${start}.`);
      if (size < view.getUint32(start + 24, little)) notes.add('Some packets are shortened, because the recording has a size limit.');
      if (source.link !== ETHERNET) { notes.add(`Packets with link type ${source.link} are left out.`); } else {
        const ticks = (BigInt(view.getUint32(start + 12, little)) << 32n) | BigInt(view.getUint32(start + 16, little));
        const udp = readUdp(bytes.subarray(start + 28, start + 28 + size), notes);
        if (udp) packets.push({ time: Number((ticks * 1_000_000n) / source.ticks) / 1e6, ...udp });
      }
    }
    start += length;
  }
  return { packets, notes: [...notes] };
}

const CUT_OFF = 'The file ends in the middle of a packet. That is normal while it is still being recorded.';

/** The option if_tsresol: a power of 10, or of 2 if the top bit is set. Microseconds if it is missing. */
function ticksPerSecond(view, start, end, little) {
  for (let at = start; at + 4 <= end;) {
    const code = view.getUint16(at, little);
    const length = view.getUint16(at + 2, little);
    if (code === 0) break;
    if (code === 9 && length === 1 && at + 5 <= end) {
      const value = view.getUint8(at + 4);
      return value & 0x80 ? 2n ** BigInt(value & 0x7f) : 10n ** BigInt(value);
    }
    at += 4 + Math.ceil(length / 4) * 4;
  }
  return 1_000_000n;
}

/** Ethernet, then IPv4, then UDP. Returns null for everything else. */
function readUdp(frame, notes) {
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const ip = frame.length > 16 && view.getUint16(12) === 0x8100 ? 18 : 14; // 0x8100: a VLAN tag comes first
  if (frame.length < ip + 20 || view.getUint16(ip - 2) !== 0x0800 || view.getUint8(ip) >> 4 !== 4 || view.getUint8(ip + 9) !== 17) return null;
  if (view.getUint16(ip + 6) & 0x3fff) { notes.add('Packets that were split by the network are left out.'); return null; }
  const udp = ip + (view.getUint8(ip) & 15) * 4;
  if (frame.length < udp + 8) return null;
  const end = udp + view.getUint16(udp + 4);
  if (end < udp + 8 || end > frame.length) return null;
  const address = (at) => frame.subarray(at, at + 4).join('.');
  return { from: { address: address(ip + 12), port: view.getUint16(udp) }, to: { address: address(ip + 16), port: view.getUint16(udp + 2) },
    payload: frame.subarray(udp + 8, end) };
}

/** Writes our own traffic to a new file. We only know the content of each UDP packet, so the headers around it are made up. */
export class RecordingWriter {
  #file;

  constructor(path) {
    this.#file = openSync(path, 'wx');
    this.#block(SECTION, (body) => {
      u32le(body, 0x1a2b3c4d);
      body.u16le(1); // version 1.0
      body.u16le(0);
      u32le(body, 0xffffffff); // the length of the section, "unknown"
      u32le(body, 0xffffffff);
    });
    this.#block(INTERFACE, (body) => {
      body.u16le(ETHERNET);
      body.u16le(0);
      u32le(body, 0); // no limit for the size of a packet
    });
  }

  add({ time, from, to, payload }) {
    const frame = new ByteWriter();
    frame.put(new Uint8Array(12)); // the two network cards
    frame.u16be(0x0800); // IPv4
    frame.u16be(0x4500);
    frame.u16be(28 + payload.length);
    frame.u32be(0);
    frame.u16be(0x4011); // at most 64 hops, UDP
    frame.u16be(0); // no checksum
    for (const { address } of [from, to]) frame.put(Uint8Array.from(address.split('.'), Number));
    for (const { port } of [from, to]) frame.u16be(port);
    frame.u16be(8 + payload.length);
    frame.u16be(0); // no checksum
    frame.put(payload);
    this.#block(PACKET, (body) => {
      const microseconds = BigInt(Math.round(time * 1e6));
      for (const number of [0, Number(microseconds >> 32n), Number(microseconds & 0xffffffffn), frame.length, frame.length]) u32le(body, number);
      body.put(frame.finish());
    });
  }

  close() {
    closeSync(this.#file);
  }

  #block(type, fill) {
    const body = new ByteWriter();
    fill(body);
    body.put(new Uint8Array(-body.length & 3)); // up to the next multiple of 4
    const block = new ByteWriter();
    u32le(block, type);
    u32le(block, 12 + body.length);
    block.put(body.finish());
    u32le(block, 12 + body.length);
    writeSync(this.#file, block.finish());
  }
}

function u32le(writer, value) {
  writer.u16le(value & 0xffff);
  writer.u16le(value >>> 16);
}
