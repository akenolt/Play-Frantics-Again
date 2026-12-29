// Builds small recordings, packets and pictures for the tests.

import { readFileSync } from 'node:fs';

const ROBOT = readFileSync(new URL('../tools/robot.jpg', import.meta.url));
const PHONE = { address: '192.0.2.10', port: 50000 };
const CONSOLE = { address: '192.0.2.20', port: 7655 };

/** A recorded packet from the phone or the console. */
export const recorded = (time, from, payload, phone = PHONE) => ({ time, from: from === 'phone' ? phone : CONSOLE, to: from === 'phone' ? CONSOLE : phone, payload });

/** A data packet as readPacket returns it, with one reliable message per payload. */
export const reliable = (firstId, ...payloads) => ({
  kind: 'data', messages: payloads.map((payload, i) => ({ channel: 0, messageId: (firstId + i) & 0xffff, orderId: (firstId + i) & 0xff, payloads: [payload] })),
});

/** A game message with its size and type in front. */
export function message(type, body) {
  const bytes = new Uint8Array(4 + body.length);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, body.length & 0xffff, true);
  view.setUint16(2, type, true);
  bytes.set(body, 4);
  return bytes;
}

/** Splits a big message the way Unity does. */
export function fragments(whole, size = 1368) {
  const pieces = [];
  for (let at = 0; at < whole.length; at += size) {
    const part = whole.subarray(at, at + size);
    pieces.push(message(17, Uint8Array.from([0, part.length & 0xff, part.length >> 8, ...part])));
  }
  return [...pieces, message(17, Uint8Array.of(1))];
}

/** Our robot as a JPG file with exactly so many bytes. A comment inside fills it up. The file can also claim to have other measurements. */
export function robot(bytes, pixels = 256) {
  const rest = bytes - ROBOT.length - 2;
  const picture = Uint8Array.from([...ROBOT.subarray(0, 2), 0xff, 0xfe, rest >> 8, rest & 0xff, ...new Uint8Array(rest - 2), ...ROBOT.subarray(2)]);
  const measurements = Buffer.from(picture.buffer).indexOf('ffc0', 'hex') + 5;
  for (const at of [0, 2]) new DataView(picture.buffer).setUint16(measurements + at, pixels);
  return picture;
}

/** A pcapng file. `resolution` is the power of ten of its clock, for example 9 for nanoseconds. */
export function pcapng(packets, { little = true, resolution, vlan = false } = {}) {
  const block = (type, body) => {
    const length = 12 + Math.ceil(body.length / 4) * 4;
    const bytes = new Uint8Array(length);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, type, little);
    view.setUint32(4, length, little);
    bytes.set(body, 8);
    view.setUint32(length - 4, length, little);
    return bytes;
  };
  const numbers = (...pairs) => {
    const bytes = new Uint8Array(pairs.reduce((sum, [size]) => sum + size, 0));
    const view = new DataView(bytes.buffer);
    let at = 0;
    for (const [size, value] of pairs) {
      if (size === 1) view.setUint8(at, value); else if (size === 2) view.setUint16(at, value, little); else view.setUint32(at, value, little);
      at += size;
    }
    return bytes;
  };
  const option = resolution === undefined ? [] : [[2, 9], [2, 1], [1, resolution], [1, 0], [2, 0], [4, 0]];
  const blocks = [block(0x0a0d0d0a, numbers([4, 0x1a2b3c4d], [2, 1], [2, 0], [4, 0xffffffff], [4, 0xffffffff])), block(1, numbers([2, 1], [2, 0], [4, 0], ...option))];
  for (const { time, from, to, payload } of packets) {
    const frame = ethernet(from, to, payload, vlan);
    const ticks = BigInt(Math.round(time * 1e6)) * 10n ** BigInt((resolution ?? 6) - 6);
    blocks.push(block(6, Uint8Array.from([...numbers([4, 0], [4, Number(ticks >> 32n)], [4, Number(ticks & 0xffffffffn)], [4, frame.length], [4, frame.length]), ...frame])));
  }
  return Uint8Array.from(blocks.flatMap((b) => [...b]));
}

function ethernet(from, to, payload, vlan) {
  const start = vlan ? 18 : 14;
  const bytes = new Uint8Array(start + 28 + payload.length);
  const view = new DataView(bytes.buffer);
  if (vlan) view.setUint16(12, 0x8100);
  view.setUint16(start - 2, 0x0800);
  view.setUint8(start, 0x45);
  view.setUint16(start + 2, 28 + payload.length);
  view.setUint8(start + 9, 17);
  bytes.set(from.address.split('.').map(Number), start + 12);
  bytes.set(to.address.split('.').map(Number), start + 16);
  view.setUint16(start + 20, from.port);
  view.setUint16(start + 22, to.port);
  view.setUint16(start + 24, 8 + payload.length);
  bytes.set(payload, start + 28);
  return bytes;
}
