import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SETUPS } from '../protocol/connection.ts';
import { decodeRecording } from '../protocol/recording.ts';
import { readPacket } from '../protocol/transport.ts';
import { waitForGame } from '../relay/wait-for-game.ts';
import { recorded } from './build.mjs';
import { FakeConsole } from './fake-console.mjs';
import { PACKETS } from './samples.mjs';

/** Waits for a fake console, which only hears something while it's `running`. The clock only moves when the test wants it. */
function start(t, { running }) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const wait = { running, sent: [], answers: [], silences: 0, closed: 0, done: false };
  const open = (receive) => {
    wait.answer = (packet) => { wait.answers.push(packet); receive(packet, 0); };
    return { send: (packet) => { wait.sent.push(packet); if (wait.running) wait.game.receive(packet, 50000, 0); }, close: () => { wait.closed++; } };
  };
  wait.game = new FakeConsole({ transmit: (packet) => wait.answer(packet) });
  wait.pass = async (milliseconds) => {
    t.mock.timers.tick(milliseconds);
    await new Promise(setImmediate); // so that whoever waits hears about it
  };
  waitForGame(open, () => { wait.silences++; }).then(() => { wait.done = true; });
  return wait;
}

test('a running game answers at once, and nobody has joined it', async (t) => {
  const wait = start(t, { running: true });
  await wait.pass(0);
  assert.deepEqual([wait.done, wait.closed, wait.silences], [true, 1, 0]);
  assert.deepEqual(wait.answers, [PACKETS.refusal]);
  assert.equal(wait.game.seats.size, 0);
  await wait.pass(10_000);
  assert.equal(wait.sent.length, 1);
});

test('asks every second until the game answers, but says only once that it is silent', async (t) => {
  const wait = start(t, { running: false });
  await wait.pass(999);
  assert.deepEqual([wait.sent.length, wait.silences], [1, 0]);
  await wait.pass(1);
  assert.deepEqual([wait.sent.length, wait.silences], [2, 1]);
  await wait.pass(3_600_000);
  assert.deepEqual([wait.sent.length, wait.silences, wait.done, wait.closed], [3602, 1, false, 0]);
  wait.running = true;
  await wait.pass(1000);
  assert.deepEqual([wait.sent.length, wait.silences, wait.done, wait.closed], [3603, 1, true, 1]);
  await wait.pass(10_000);
  assert.equal(wait.sent.length, 3603);
});

test('asks like the app, but with a number that belongs to no version of the game', (t) => {
  const { sent } = start(t, { running: false });
  const { packetId, sessionId, crc, ...ours } = readPacket(sent[0]);
  const { packetId: _, sessionId: __, crc: known, ...theirs } = readPacket(PACKETS.connectSetup1);
  assert.deepEqual(ours, theirs);
  const numbers = SETUPS.map((setup) => setup.crc);
  assert.ok(numbers.includes(known) && !numbers.includes(crc));
});

test('a long wait is only one line in a decoded recording', async (t) => {
  const wait = start(t, { running: false });
  await wait.pass(600_000);
  const connections = decodeRecording(wait.sent.map((packet, i) => recorded(i, 'phone', packet)));
  assert.deepEqual(connections.map(({ accepted, events }) => [accepted, events.length]), [[false, 1]]);
});

test('another program on the same port does not count', async (t) => {
  const wait = start(t, { running: false });
  for (const packet of [Uint8Array.of(), Buffer.from('HTTP/1.1 400 Bad Request\r\n\r\n'), PACKETS.introduction]) wait.answer(packet);
  await wait.pass(1000);
  assert.deepEqual([wait.done, wait.silences], [false, 1]);
});
