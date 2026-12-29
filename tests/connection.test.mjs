import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Connection, SETUPS } from '../protocol/connection.ts';
import { encodeMessage, messageType } from '../protocol/messages.ts';
import { Session } from '../protocol/session.ts';
import { ackedMessages, readPacket, writePacket } from '../protocol/transport.ts';
import { message } from './build.mjs';
import { bytes, PACKETS, PLAYER } from './samples.mjs';

/** The clock of the phone when it sent its first ping in the recording. */
const PHONE_CLOCK = 0x0013b97c;
const CONSOLE = { session: 0x4add, player: 0x9519 };

/** A connection with the numbers from the recording. The console's captured first ping has already arrived. */
function connected({ session } = {}) {
  const sent = [];
  const connection = new Connection({ setup: SETUPS[1], ids: { session: CONSOLE.player, packet: 0x4752 }, transmit: (packet) => sent.push(packet) });
  if (session) new Session(connection, PLAYER).introduce(PHONE_CLOCK - 4);
  connection.tick(PHONE_CLOCK - 4);
  connection.receive(PACKETS.consolePing, PHONE_CLOCK);
  return { connection, sent };
}

const fromConsole = (packet) => writePacket({ packetId: 1, sessionId: CONSOLE.session, ...packet });
const ping = (sent) => fromConsole({ kind: 'ping', localConnection: 1, remoteConnection: 1, sent, lastReceived: 0, sinceReceived: 0, internalDrop: 0, externalDrop: 0,
  remoteSessionId: CONSOLE.player });
const data = (firstId, payloads, ack = { messageId: 32, bits: 0 }) => fromConsole({ kind: 'data', connectionId: 1, ack,
  messages: payloads.map((payload, i) => ({ channel: 0, messageId: firstId + i, orderId: (firstId + i) & 0xff, payloads: [payload] })) });
const select = (number) => message(109, Uint8Array.of(number));
const reliableIds = (packets) => packets.map(readPacket).filter((p) => p.kind === 'data').flatMap((p) => p.messages.map((m) => m.messageId));

test("the first three packets are the app's, byte for byte", () => {
  const { sent } = connected({ session: true });
  assert.deepEqual(sent, [PACKETS.connectOriginal, PACKETS.phonePing, PACKETS.introduction]);
});

test("confirming the first level is the app's packet, except for its number", () => {
  const { connection, sent } = connected({ session: true });
  const level = bytes('0b00 9f63 0100 0400 43757374 00 00 01');
  const session = new Session(connection, PLAYER);
  const ack = { messageId: 32, bits: 0x80000000 }; // the introduction has arrived
  for (let id = 1; id <= 7; id++) {
    const { messages } = connection.receive(data(id, [id < 7 ? bytes('0100 0c00 01') : level], ack), PHONE_CLOCK + 50);
    for (const m of messages) session.receive(m, PHONE_CLOCK + 50);
  }
  session.tick(PHONE_CLOCK + 449);
  assert.equal(sent.length, 3);
  session.tick(PHONE_CLOCK + 450);
  const { packetId, ...ours } = readPacket(sent.at(-1));
  const { packetId: _, ...theirs } = readPacket(PACKETS.playerLoaded);
  assert.deepEqual(ours, theirs);
  assert.equal(packetId, 0x4755);
});

test("tilt goes out at once and only once, in the app's format", () => {
  const { connection, sent } = connected();
  const tilt = encodeMessage(messageType('Tilt', 'Rocket'), { x: -0.443115234375, y: 0, upsideDown: false });
  for (let i = 0; i < 0x17e; i++) connection.sendUpdate(tilt); // the order ID starts again after 255
  assert.deepEqual(readPacket(sent.at(-1)).messages, readPacket(PACKETS.tilt).messages);
  const before = sent.length;
  for (let now = PHONE_CLOCK; now < PHONE_CLOCK + 90; now++) connection.tick(now);
  assert.equal(sent.length, before);
});

test('pings: at once, after 0.1 seconds, then every 1.5 seconds, always about the newest one', () => {
  const { connection, sent } = connected();
  const pings = () => sent.map(readPacket).filter((p) => p.kind === 'ping');
  for (let ms = 0; ms <= 4600; ms++) {
    if (ms % 1000 === 50) connection.receive(ping(777 + ms), PHONE_CLOCK + ms);
    connection.tick(PHONE_CLOCK + ms);
  }
  assert.deepEqual(pings().map((p) => p.sent - PHONE_CLOCK), [0, 100, 1600, 3100, 4600]);
  assert.deepEqual(pings().slice(1).map((p) => [p.lastReceived - 777, p.sinceReceived]), [[50, 50], [1050, 550], [3050, 50], [4050, 550]]);
});

test('messages are repeated until the console has them', () => {
  const { connection, sent } = connected();
  connection.send([select(1)], PHONE_CLOCK);
  connection.send([select(2)], PHONE_CLOCK);
  for (let ms = 0; ms < 300; ms++) connection.tick(PHONE_CLOCK + ms);
  assert.deepEqual(reliableIds(sent), [1, 2, 1, 2, 1, 2]); // after 75 ms and after another 150 ms
  connection.receive(data(1, [], { messageId: 32, bits: 0x40000000 }), PHONE_CLOCK + 300); // the console has only the second one
  for (let ms = 300; ms < 2000; ms++) connection.tick(PHONE_CLOCK + ms);
  assert.deepEqual(reliableIds(sent).slice(6), [1, 1, 1]); // after another 300, 600 and 600 ms
});

test('acks come after 10 milliseconds, also for repeats', () => {
  const { connection, sent } = connected();
  for (const [ms, expected] of [[0, 0x80000000], [50, 0x80000000]]) {
    connection.receive(data(1, [select(1)]), PHONE_CLOCK + ms);
    const before = sent.length;
    connection.tick(PHONE_CLOCK + ms + 9);
    assert.equal(sent.length, before);
    connection.tick(PHONE_CLOCK + ms + 10);
    assert.deepEqual(readPacket(sent.at(-1)).ack, { messageId: 32, bits: expected });
  }
});

test('acks: a burst of messages gets one ack, and their IDs start again after 65535', () => {
  const { connection, sent } = connected();
  let last = 0;
  while (last < 65_550) {
    sent.length = 0;
    // One message every 4 milliseconds. The ack must not wait until the burst is over.
    for (let ms = 0; ms < 12; ms++) {
      if (ms % 4 === 0) connection.receive(data(++last & 0xffff, [select(1)]), PHONE_CLOCK + ms);
      connection.tick(PHONE_CLOCK + ms);
    }
    const acks = sent.map(readPacket).filter((packet) => packet.kind === 'data').map((packet) => packet.ack);
    assert.equal(acks.length, 1);
    const end = last + ((acks[0].messageId - last) & 0xffff);
    assert.ok(end < Math.max(33, last + 8) && end % 8 === 0);
    const first = Math.max(1, end - 31);
    assert.deepEqual(ackedMessages(acks[0]), Array.from({ length: last - first + 1 }, (_, i) => (first + i) & 0xffff));
  }
});

test('at most 24 messages wait for an ack, and their IDs start again after 65535', () => {
  const { connection, sent } = connected();
  /** The console's ack window after it has received everything up to `last`, except `missing`. */
  const acked = (last, missing) => {
    const end = Math.max(32, Math.ceil(last / 8) * 8);
    let bits = 0;
    for (let id = end - 31; id <= end; id++) bits = bits * 2 + (id <= last && id !== missing ? 1 : 0);
    connection.receive(data(1, [], { messageId: end & 0xffff, bits }), PHONE_CLOCK);
  };
  let last = 0;
  while (last < 70_000) {
    for (let i = 0; i < 30; i++) connection.send([select(i)], PHONE_CLOCK);
    for (const count of [24, 6]) {
      const ids = reliableIds(sent.splice(0));
      assert.deepEqual(ids, Array.from({ length: count }, (_, i) => (last + 1 + i) & 0xffff));
      last += count;
      acked(last);
    }
  }
  // One missing message holds up the rest, because the console's window must always be able to show it.
  for (let i = 0; i < 60; i++) connection.send([select(i)], PHONE_CLOCK);
  acked(last + 24, last + 1);
  assert.equal(reliableIds(sent.splice(0)).length, 24);
  acked(last + 24);
  assert.equal(reliableIds(sent.splice(0)).length, 24);
});

test('an ack counts only for messages that have been sent', () => {
  const { connection, sent } = connected();
  connection.receive(data(1, [], { messageId: 32, bits: 0xffffffff }), PHONE_CLOCK);
  connection.send([select(1)], PHONE_CLOCK);
  connection.tick(PHONE_CLOCK + 75);
  assert.deepEqual(reliableIds(sent), [1, 1]);
});

test('how a connection ends', () => {
  const run = (connection, from, to) => { for (let now = from; now <= to && connection.state !== 'closed'; now++) connection.tick(now); };
  const attempt = (transmit) => new Connection({ setup: SETUPS[0], ids: { session: 1, packet: 7 }, transmit });
  const attempts = [];
  const unanswered = attempt((packet) => attempts.push(readPacket(packet)));
  run(unanswered, 0, 7499);
  assert.equal(unanswered.state, 'connecting');
  assert.deepEqual(attempts.map((packet) => [packet.kind, packet.packetId]), [7, 8, 9, 10, 11].map((id) => ['connect', id]));
  run(unanswered, 7500, 7500);
  assert.deepEqual(unanswered.ending, { by: 'network', reason: 'no answer' });

  const refused = attempt(() => {});
  refused.tick(0);
  refused.receive(PACKETS.refusal, 1);
  assert.deepEqual(refused.ending, { by: 'console', reason: 'CRCMismatch' });

  const { connection: silent } = connected();
  run(silent, PHONE_CLOCK, PHONE_CLOCK + 5000);
  assert.equal(silent.state, 'connected');
  run(silent, PHONE_CLOCK + 5001, PHONE_CLOCK + 5001);
  assert.deepEqual(silent.ending, { by: 'network', reason: 'silence' });

  const { connection: thrownOut } = connected();
  thrownOut.receive(fromConsole({ kind: 'disconnect', localConnection: 1, remoteConnection: 1, libraryVersion: 0x01000300, reason: 6 }), PHONE_CLOCK);
  assert.deepEqual(thrownOut.ending, { by: 'console', reason: 'Timeout' });

  const { connection: forgotten } = connected();
  forgotten.receive(PACKETS.refusal, PHONE_CLOCK); // it names no session
  assert.equal(forgotten.ending.by, 'console');

  const { connection: gone, sent } = connected();
  const before = sent.length;
  gone.leave();
  gone.send([select(1)], PHONE_CLOCK);
  gone.sendUpdate(select(1));
  gone.receive(ping(1), PHONE_CLOCK);
  gone.tick(PHONE_CLOCK + 2000);
  assert.deepEqual([gone.ending, sent.length], [{ by: 'player', reason: 'left' }, before]);
});

test('packets of other sessions are ignored', () => {
  const { connection } = connected();
  const strangers = [
    writePacket({ ...readPacket(data(1, [select(1)])), sessionId: 0x1234 }),
    writePacket({ ...readPacket(data(1, [select(1)])), connectionId: 2 }),
    writePacket({ ...readPacket(ping(1)), sessionId: 0x1234 }),
    writePacket({ ...readPacket(ping(1)), remoteSessionId: 0x1234 }),
    writePacket({ ...readPacket(ping(1)), remoteConnection: 2 }),
    fromConsole({ kind: 'disconnect', sessionId: 0x1234, localConnection: 1, remoteConnection: 1, libraryVersion: 0, reason: 6 }),
    fromConsole({ kind: 'disconnect', localConnection: 1, remoteConnection: 2, libraryVersion: 0, reason: 6 }),
    PACKETS.connectOriginal,
  ];
  for (const packet of strangers) assert.deepEqual(connection.receive(packet, PHONE_CLOCK + 4000), { messages: [], problems: [] });
  connection.tick(PHONE_CLOCK + 5001);
  assert.equal(connection.ending.reason, 'silence'); // none of them counted as a sign of life
});
