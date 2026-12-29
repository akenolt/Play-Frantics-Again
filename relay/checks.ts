// Checks everything that phones send. A phone can send anything, so nothing gets past this file unless it has the right form and size.

import { type FromPhone, LONGEST_PHOTO, PHOTO_SIZE } from './messages.ts';

type Check = (value: unknown) => boolean;
const isText = (longest: number): Check => (value) => typeof value === 'string' && value.length <= longest;
const isNumber = (least: number, most: number): Check => (value) => typeof value === 'number' && value >= least && value <= most;
const isClock = isNumber(0, 1e12);
const isYesOrNo: Check = (value) => typeof value === 'boolean';
const isWhole = (most: number): Check => (value) => Number.isInteger(value) && isNumber(0, most)(value);
const isShare = isNumber(-1, 1);
const isKey: Check = (value) => typeof value === 'string' && /^[\w-]{20,64}$/.test(value);

const FIELDS: { readonly [Type in FromPhone['type']]: Readonly<Record<string, Check>> } = {
  join: { key: isKey, name: isText(200), photo: isText(4 * Math.ceil(LONGEST_PHOTO / 3)) },
  back: { key: isKey },
  animal: { animal: isWhole(11) },
  confirm: {},
  shake: {},
  keep: {},
  start: {},
  ready: {},
  swipe: { x: isNumber(-10, 10), y: isNumber(-10, 10), at: isClock },
  tilt: { x: isShare, y: isShare, upsideDown: isYesOrNo },
  steady: {},
  button: { down: isYesOrNo, at: isClock },
  launch: { x: isShare, y: isShare, shoot: isYesOrNo, at: isClock },
  bid: { coins: isWhole(1000), item: isWhole(20) },
  sabotage: { victim: isText(64) },
  give: { to: isText(64), sure: isYesOrNo },
  trap: { row: isWhole(255), column: isWhole(255) },
  leave: {},
  pong: { at: isClock, clock: isClock },
};

/** Reads what a phone has sent. Phones can send anything, so this returns null if it isn't exactly one of the messages above. */
export function readFromPhone(text: string): FromPhone | null {
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof message !== 'object' || message === null || !('type' in message) || typeof message.type !== 'string') return null;
  const { type } = message;
  if (!Object.hasOwn(FIELDS, type)) return null;
  const fields = Object.entries(FIELDS[type as FromPhone['type']]);
  const values = message as Record<string, unknown>;
  if (Object.keys(values).length !== fields.length + 1 || !fields.every(([name, isRight]) => isRight(values[name]))) return null;
  return message as FromPhone;
}

/** Decodes a photo. Returns null if it isn't one, because the console would have to deal with it. */
export function readPhoto(base64: string): Uint8Array | null {
  const bytes = new Uint8Array(Buffer.from(base64, 'base64'));
  return isPhoto(bytes, LONGEST_PHOTO) ? bytes : null;
}

/** Says if this is a JPG file with the measurements of a player's photo. */
export function isPhoto(bytes: Uint8Array, longest: number): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (bytes.length < 4 || bytes.length > longest || view.getUint16(0) !== 0xffd8 || view.getUint16(bytes.length - 2) !== 0xffd9) return false;
  // A JPG file is a list of segments, each with a marker and its length. One of them has the measurements.
  for (let at = 2; at + 9 <= bytes.length; at += 2 + view.getUint16(at + 2)) {
    const marker = view.getUint16(at);
    if (marker === 0xffc0 || marker === 0xffc2) return view.getUint16(at + 5) === PHOTO_SIZE && view.getUint16(at + 7) === PHOTO_SIZE;
    if (marker < 0xffc0 || marker === 0xffda) return false; // the picture starts, but its measurements are still unknown
  }
  return false;
}
