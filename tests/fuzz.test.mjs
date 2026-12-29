// Damaged and random input must never crash the parsers. The only error they may throw is a FormatError.
// The random numbers are the same in every run, so a failure can be repeated.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FormatError } from '../protocol/bytes.ts';
import { Connection, SETUPS } from '../protocol/connection.ts';
import { decodeMessage } from '../protocol/messages.ts';
import { decodeRecording } from '../protocol/recording.ts';
import { MessageStream } from '../protocol/stream.ts';
import { readPacket, writePacket } from '../protocol/transport.ts';
import { isPhoto } from '../relay/checks.ts';
import { readInvitation, writeInvitation } from '../relay/invitation.ts';
import { readQuestion } from '../relay/stun.ts';
import { readRecording } from '../tools/pcapng.mjs';
import { pcapng, recorded, robot } from './build.mjs';
import { bytes, FULL_STATE, MESSAGES, PACKETS, QUESTION_PASSWORD, QUESTIONS } from './samples.mjs';

let seed = 20261222;
function random(limit) { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % limit;
}

function damage(original) {
  const copy = original.slice(0, random(4) === 0 ? random(original.length + 1) : original.length);
  for (let i = random(4); i >= 0 && copy.length > 0; i--) copy[random(copy.length)] = random(3) === 0 ? [0, 1, 0x7f, 0x80, 0xfe, 0xff][random(6)] : random(256);
  return copy;
}

function attempt(action) {
  try {
    return action();
  } catch (error) {
    if (!(error instanceof FormatError)) throw error;
    return null;
  }
}

test('packets', () => {
  const originals = Object.values(PACKETS);
  let stream = new MessageStream(true);
  let readable = 0;
  for (let i = 0; i < 60_000; i++) {
    if (i % 500 === 0) stream = new MessageStream(i % 1000 === 0);
    const input = i % 5 === 0 ? Uint8Array.from({ length: random(80) }, () => random(256)) : damage(originals[random(originals.length)]);
    const packet = attempt(() => readPacket(input));
    if (packet) {
      readable++;
      assert.deepEqual(readPacket(writePacket(packet)), packet);
    }
    if (packet?.kind === 'data') stream.receive(packet); // must not throw at all
  }
  assert.ok(readable > 10_000, `only ${readable} packets got past the first check`);
});

test('messages of every kind', () => {
  const originals = [...MESSAGES.map(([hex]) => bytes(hex)), FULL_STATE].map((m) => ({ type: m[2] | (m[3] << 8), body: m.subarray(4) }));
  for (let i = 0; i < 60_000; i++) {
    const { type, body } = originals[random(originals.length)];
    attempt(() => decodeMessage({ type: random(3) === 0 ? 100 + random(2300) : type, body: damage(body) }));
  }
});

test('recordings', () => {
  const original = pcapng(Object.values(PACKETS).map((payload, i) => recorded(1_790_000_000 + i, i % 2 ? 'console' : 'phone', payload)));
  for (let i = 0; i < 4_000; i++) {
    const recording = attempt(() => readRecording(damage(original)));
    if (recording) decodeRecording(recording.packets);
  }
});

test('a connection survives everything except a proper goodbye', () => {
  const originals = [PACKETS.consolePing, PACKETS.combined, PACKETS.acks, PACKETS.refusal];
  let connection;
  let goodbyes = 0;
  for (let i = 0; i < 40_000; i++) {
    if (!connection || connection.state === 'closed') {
      connection = new Connection({ setup: SETUPS[1], ids: { session: 0x9519, packet: 0 }, transmit: (packet) => assert.ok(readPacket(packet)) });
      connection.tick(i);
      connection.receive(PACKETS.consolePing, i);
      assert.equal(connection.state, 'connected');
    }
    const input = damage(originals[random(originals.length)]);
    connection.receive(input, i);
    connection.tick(i);
    if (connection.state !== 'closed') continue;
    goodbyes++;
    assert.equal(connection.ending.by, 'console');
    assert.equal(readPacket(input).kind, 'disconnect');
  }
  assert.ok(goodbyes > 100);
});

test('the first packets of a direct connection', () => {
  const original = QUESTIONS.last;
  const signed = original.length - 8; // the checksum comes after the signature, so we don't read it
  let readable = 0;
  for (let i = 0; i < 20_000; i++) {
    const input = damage(original);
    if (!readQuestion(input, QUESTION_PASSWORD)) continue; // must not throw at all
    readable++;
    assert.deepEqual(input.subarray(0, signed), original.subarray(0, signed));
  }
  assert.ok(readable > 100, `only ${readable} questions were readable`);
});

test('photos', () => {
  const original = robot(6500);
  const header = Buffer.from(original).indexOf('ffda', 'hex'); // everything that matters comes before the picture itself
  let right = 0;
  for (let i = 0; i < 20_000; i++) {
    const input = original.slice(random(4) === 0 ? random(original.length) : 0);
    for (let j = random(4); j > 0; j--) input[random(Math.min(header, input.length))] = random(256);
    if (isPhoto(input, 6500)) right++; // must not throw at all
  }
  assert.ok(right > 5_000 && right < 15_000, `${right} photos were right`);
});

test('invitations', () => {
  const original = new TextEncoder().encode(writeInvitation({ version: 1, address: '192.0.2.10', port: 7700, password: 'ab'.repeat(16), fingerprint: 'cd'.repeat(32) }));
  const letters = Array.from({ length: 128 }, (_, i) => i).filter((letter) => /[\w-]/.test(String.fromCharCode(letter)));
  let readable = 0;
  for (let i = 0; i < 20_000; i++) {
    const input = i % 2 === 0 ? damage(original) : original.map((letter) => (random(20) === 0 ? letters[random(letters.length)] : letter));
    const invitation = readInvitation(Buffer.from(input).toString('latin1')); // must not throw at all
    if (!invitation) continue;
    readable++;
    assert.deepEqual(readInvitation(writeInvitation(invitation)), invitation);
  }
  assert.ok(readable > 9_000, `only ${readable} invitations were readable`); // every one without a wrong letter
});
