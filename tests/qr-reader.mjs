// Reads a QR code from what the relay prints, or from its picture for a page, by the same rules as a phone (ISO/IEC 18004). It repairs
// nothing and only knows what our links need: versions 1 to 6 with bytes in them.

import assert from 'node:assert/strict';

const BLACK_ON_WHITE = '\x1b[38;5;16;48;5;231m';
const DOTS = { ' ': [0, 0], '▀': [1, 0], '▄': [0, 1], '█': [1, 1] };
/** All bytes of a code, by version. */
const TOTAL = [26, 44, 70, 100, 134, 172];
/** How many bytes are there to repair each block, and how many blocks. By the number of the level, then by version. */
const REPAIR = [[10, 16, 26, 18, 24, 16], [7, 10, 15, 20, 26, 18], [17, 28, 22, 16, 22, 28], [13, 22, 18, 26, 18, 24]];
const BLOCKS = [[1, 1, 1, 2, 2, 4], [1, 1, 1, 1, 1, 2], [1, 1, 2, 4, 4, 4], [1, 1, 2, 2, 4, 4]];
/** Where the result is 0, the dot is turned around. */
const MASKS = [
  (x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
  (x, y) => (x * y) % 2 + (x * y) % 3, (x, y) => ((x * y) % 2 + (x * y) % 3) % 2, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2,
];

export function readQrCode(source) {
  const code = findDots(source.startsWith('data:image/svg+xml,') ? rowsOfPicture(source) : rowsOfText(source));
  const size = code.length;
  const version = (size - 17) / 4;
  assert.ok(Number.isInteger(version) && version >= 1 && version <= 6 && code.every((row) => row.length === size), `${size} dots`);
  const places = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  const format = places.reduce((sum, [x, y], i) => sum | code[y][x] << i, 0) ^ 0x5412;
  const [level, mask] = [format >> 13, MASKS[format >> 10 & 7]];

  const middle = size - 7; // of the small square, which version 1 doesn't have
  const isPattern = (x, y) => x === 6 || y === 6 || (x < 9 && y < 9) || (x >= size - 8 && y < 9) || (x < 9 && y >= size - 8)
    || (version > 1 && Math.abs(x - middle) <= 2 && Math.abs(y - middle) <= 2);
  const bits = [];
  let up = true;
  for (let right = size - 1; right > 0; right -= 2, up = !up) { // two columns at once, up and down
    if (right === 6) right--;
    for (let i = 0; i < size; i++) {
      const y = up ? size - 1 - i : i;
      for (const x of [right, right - 1]) if (!isPattern(x, y)) bits.push(code[y][x] ^ (mask(x, y) === 0));
    }
  }
  const bytes = Array.from({ length: TOTAL[version - 1] }, (_, i) => toNumber(bits.slice(8 * i, 8 * i + 8)));

  // The bytes take turns between the blocks. The last blocks can be longer by one.
  const [repair, count] = [REPAIR[level][version - 1], BLOCKS[level][version - 1]];
  const short = Math.floor(bytes.length / count) - repair;
  const blocks = Array.from({ length: count }, () => []);
  const next = bytes.values();
  for (let i = 0; i <= short; i++) for (let b = 0; b < count; b++) if (i < short || b >= count - bytes.length % count) blocks[b].push(next.next().value);
  const content = blocks.flat().flatMap((byte) => Array.from({ length: 8 }, (_, i) => byte >> 7 - i & 1));
  for (let i = 0; i < repair; i++) for (const block of blocks) block.push(next.next().value);
  assert.ok(blocks.every((block) => isIntact(block, repair)), 'the bytes for repairs fit');

  assert.equal(toNumber(content.slice(0, 4)), 4, 'contains bytes');
  const length = toNumber(content.slice(4, 12));
  return Buffer.from(Array.from({ length }, (_, i) => toNumber(content.slice(12 + 8 * i, 20 + 8 * i)))).toString();
}

function rowsOfText(printed) {
  const lines = printed.split('\n').filter((line) => line.startsWith(BLACK_ON_WHITE)).map((line) => [...line.slice(BLACK_ON_WHITE.length, line.lastIndexOf('\x1b'))]);
  return lines.flatMap((line) => [0, 1].map((half) => line.map((character) => DOTS[character][half])));
}

/** Each black dot is a square in the picture. */
function rowsOfPicture(address) {
  const svg = decodeURIComponent(address);
  const squares = [...svg.matchAll(/M(\d+),(\d+)h(\d+)v\3h-\3z/g)].map((square) => square.slice(1).map(Number));
  const size = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)[1]) / squares[0][2];
  const rows = Array.from({ length: size }, () => Array(size).fill(0));
  for (const [x, y, side] of squares) rows[y / side][x / side] = 1;
  return rows;
}

function findDots(rows) {
  const used = (list) => [list.findIndex((dots) => dots.includes(1)), list.findLastIndex((dots) => dots.includes(1)) + 1];
  const [top, bottom] = used(rows);
  const [left, right] = used(rows[0].map((_, x) => rows.map((row) => row[x])));
  assert.ok(Math.min(top, left, rows.length - bottom, rows[0].length - right) >= 2, 'has a white border');
  return rows.slice(top, bottom).map((row) => row.slice(left, right));
}

const toNumber = (bits) => bits.reduce((sum, bit) => sum * 2 + bit, 0);

/** Reed and Solomon's check: seen as a polynomial, a block is 0 at certain points. */
function isIntact(block, repair) {
  const twice = (n) => n << 1 ^ (n & 0x80 ? 0x11d : 0);
  const times = (a, b) => { let sum = 0; for (; b; b >>= 1, a = twice(a)) if (b & 1) sum ^= a; return sum; };
  for (let i = 0, point = 1; i < repair; i++, point = twice(point)) if (block.reduce((sum, byte) => times(sum, point) ^ byte, 0) !== 0) return false;
  return true;
}
