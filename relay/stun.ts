// How a browser finds us for a direct connection (WebRTC). It knows our address and a password, and asks "are you there?" until somebody
// answers who knows the password too (STUN, RFC 8489). Usually, both sides try out several ways to each other (ICE, RFC 8445). We leave
// that to the browser, because we have only one address.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { ByteReader, ByteWriter, FormatError } from '../protocol/bytes.ts';

const QUESTION = 0x0001;
const ANSWER = 0x0101;
/** The same in every packet, so that nobody mistakes something else for STUN. */
const COOKIE = 0x2112a442;
const CHECKSUM_COOKIE = 0x5354554e;
const [NAMES, SIGNATURE, SENDER, DECIDED, CHECKSUM] = [0x0006, 0x0008, 0x0020, 0x0025, 0x8028];
const IPV4 = 1;

// Sizes in bytes. The length in a packet doesn't count the header.
const HEADER = 20;
const SIGNATURE_SIZE = 20;
const SIGNATURE_FIELD = 4 + SIGNATURE_SIZE;
const ANSWER_LENGTH = 12 + SIGNATURE_FIELD + 8;

export interface Question {
  /** Belongs into the answer. */
  readonly id: Uint8Array;
  /** The names that we and the browser have made up for this connection. */
  readonly ours: string;
  readonly theirs: string;
  /** The browser has decided to use the way that this question took. */
  readonly decided: boolean;
}

/** Returns null if the packet isn't a question, or if its sender doesn't know the password. */
export function readQuestion(packet: Uint8Array, password: string): Question | null {
  const reader = new ByteReader(packet);
  try {
    if (reader.u16be() !== QUESTION || reader.u16be() !== packet.length - HEADER || reader.u32be() !== COOKIE) return null;
    const id = reader.take(12);
    let names = '';
    let decided = false;
    for (;;) {
      const start = packet.length - reader.left;
      const [kind, size] = [reader.u16be(), reader.u16be()];
      const value = reader.take(size);
      if (kind === SIGNATURE) {
        // Whatever comes after the signature isn't signed, so we don't read it.
        if (size !== SIGNATURE_SIZE || !timingSafeEqual(sign(packet.subarray(0, start), password), value)) return null;
        const [ours, theirs] = names.split(':');
        return ours && theirs ? { id, ours, theirs, decided } : null;
      }
      if (kind === NAMES) names = new TextDecoder().decode(value);
      if (kind === DECIDED) decided = true;
      reader.take(-size & 3); // every field starts at a multiple of four
    }
  } catch (error) {
    if (!(error instanceof FormatError)) throw error;
    return null;
  }
}

/** The answer tells the browser from which address its question came. */
export function writeAnswer({ id }: Question, from: { readonly address: string; readonly port: number }, password: string): Uint8Array {
  const writer = new ByteWriter();
  writer.u16be(ANSWER);
  writer.u16be(ANSWER_LENGTH);
  writer.u32be(COOKIE);
  writer.put(id);
  writer.u16be(SENDER);
  writer.u16be(8);
  writer.u16be(IPV4);
  writer.u16be(from.port ^ (COOKIE >>> 16));
  writer.u32be((from.address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0) ^ COOKIE) >>> 0);
  const signature = sign(writer.finish(), password);
  writer.u16be(SIGNATURE);
  writer.u16be(SIGNATURE_SIZE);
  writer.put(signature);
  const checksum = crc32(writer.finish());
  writer.u16be(CHECKSUM);
  writer.u16be(4);
  writer.u32be((checksum ^ CHECKSUM_COOKIE) >>> 0);
  return writer.finish();
}

/** The signature covers everything before it. The length in the header has to be as if the packet ended right after the signature. */
function sign(start: Uint8Array, password: string): Uint8Array {
  const signed = Buffer.from(start); // a copy
  signed.writeUInt16BE(start.length - HEADER + SIGNATURE_FIELD, 2);
  return createHmac('sha1', password).update(signed).digest();
}
