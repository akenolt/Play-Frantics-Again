import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { readQuestion, writeAnswer } from '../relay/stun.ts';
import { bytes, QUESTION_PASSWORD as PASSWORD, QUESTIONS } from './samples.mjs';

const hex = (packet) => Buffer.from(packet).toString('hex');

/** Signs a question with these fields. */
function question(...fields) {
  const start = Buffer.concat([bytes('0001 0000 2112a442 000102030405060708090a0b'), ...fields.map(bytes)]);
  start.writeUInt16BE(start.length + 4, 2);
  return Buffer.concat([start, bytes('0008 0014'), createHmac('sha1', PASSWORD).update(start).digest()]);
}

test("reads the iPhone's questions", () => {
  const { first, last } = QUESTIONS;
  assert.deepEqual(readQuestion(first, PASSWORD), { id: bytes('4667452b4f4d5530364f674a'), ours: '1d06', theirs: 'lT2z', decided: false });
  assert.deepEqual(readQuestion(last, PASSWORD), { id: bytes('335667416569374867326373'), ours: '1d06', theirs: 'lT2z', decided: true });
});

test('reads the sample from the standard', () => { // RFC 5769, section 2.1
  const sample = bytes(`0001 0058 2112a442 b7e7a701bc34d686fa87dfae | 8022 0010 5354554e207465737420636c69656e74 | 0024 0004 6e0001ff | 8029 0008 932ff9b151263b36
    0006 0009 6576746a3a68367659 202020 | 0008 0014 9aeaa70cbfd8cb56781ef2b5b2d3f249c1b571a2 | 8028 0004 e57a3bcf`);
  const { ours, theirs, decided } = readQuestion(sample, 'VOkJxbRl1RmTxUk/WvJxBt');
  assert.deepEqual([ours, theirs, decided], ['evtj', 'h6vY', false]);
});

test('answers exactly like werift', () => {
  const answer = writeAnswer(readQuestion(QUESTIONS.first, PASSWORD), { address: '192.0.2.1', port: 32853 }, PASSWORD);
  assert.equal(hex(answer), hex(bytes(`0101 002c 2112a442 4667452b4f4d5530364f674a | 0020 0008 0001 a147 e112a643
    0008 0014 5a5e043cc38a5fb882526c3e4ba5231033ae0e11 | 8028 0004 955be496`)));
  // The same address as in the standard's sample answer, section 2.2, so its field looks the same too.
  assert.ok(hex(answer).includes('002000080001a147e112a643'));
});

test('ignores everybody who does not know the password, and everything else', () => {
  const { first } = QUESTIONS;
  assert.equal(readQuestion(first, `${PASSWORD}0`), null);
  assert.equal(readQuestion(first, ''), null);
  for (let length = 0; length < first.length; length++) assert.equal(readQuestion(first.subarray(0, length), PASSWORD), null, `${length} bytes`);
  assert.equal(readQuestion(writeAnswer(readQuestion(first, PASSWORD), { address: '192.0.2.1', port: 1 }, PASSWORD), PASSWORD), null);
  assert.equal(readQuestion(bytes('0001 000c 2112a442 000102030405060708090a0b | 0006 0003 613a62 00 | 0025 0000'), PASSWORD), null, 'not signed');
  assert.equal(readQuestion(bytes('0001 0008 2112a442 000102030405060708090a0b | 0008 0004 00000000'), PASSWORD), null, 'a signature that is too short');
});

test('needs both names', () => {
  const names = (field) => { const read = readQuestion(question(...field), PASSWORD); return read && [read.ours, read.theirs]; };
  assert.deepEqual(names(['0006 0003 613a62 00']), ['a', 'b']);
  assert.deepEqual(names(['0025 0000', '0006 0003 613a62 00', 'fff0 0005 0102030405 000000']), ['a', 'b']);
  assert.equal(names([]), null);
  assert.equal(names(['0006 0001 61 000000']), null);
  assert.equal(names(['0006 0002 613a 0000']), null);
  assert.equal(names(['0006 0002 3a62 0000']), null);
});
