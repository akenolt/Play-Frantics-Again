import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FormatError } from '../protocol/bytes.ts';
import { ackedMessages, DISCONNECT_REASONS, readPacket, writePacket } from '../protocol/transport.ts';
import { bytes, PACKETS } from './samples.mjs';

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

test('connect: both setups of the app', () => {
  assert.deepEqual(readPacket(PACKETS.connectSetup1), { kind: 'connect', packetId: 0xf598, sessionId: 0x0105, localConnection: 1,
    remoteConnection: 0, libraryVersion: 0x01000300, crc: 0x1e52e2b7 });
  assert.equal(readPacket(PACKETS.connectOriginal).crc, 0x8b8c60b5);
});

test('connect: the public hex dump from the Unity forum', () => {
  const first = readPacket(bytes('0000 01 e9f3 6ff7 0001 0000 01000300 984045eb'));
  const retry = readPacket(bytes('0000 01 e9f4 6ff7 0001 0000 01000300 984045eb'));
  assert.deepEqual({ ...retry, packetId: retry.packetId - 1 }, first);
});

test('disconnect: the console refuses a wrong CRC', () => {
  const packet = readPacket(PACKETS.refusal);
  assert.equal(packet.kind, 'disconnect');
  assert.equal(DISCONNECT_REASONS[packet.reason], 'CRCMismatch');
});

test('disconnect: the console ends a connection that it had accepted', () => {
  assert.deepEqual(readPacket(PACKETS.goodbye), { kind: 'disconnect', packetId: 0, sessionId: 0x53c3, localConnection: 5, remoteConnection: 1,
    libraryVersion: readPacket(PACKETS.connectOriginal).libraryVersion, reason: 0 });
});

test("ping: names the other side's session", () => {
  const [phone, server] = [readPacket(PACKETS.phonePing), readPacket(PACKETS.consolePing)];
  assert.equal(phone.sent, 0x0013b97c);
  assert.equal(phone.remoteSessionId, server.sessionId);
  assert.equal(server.remoteSessionId, phone.sessionId);
});

test('data: a group with one reliable message', () => {
  const packet = readPacket(PACKETS.introduction);
  assert.deepEqual([packet.connectionId, packet.packetId, packet.sessionId], [1, 0x4754, 0x9519]);
  assert.equal(packet.messages.length, 1);
  const { channel, messageId, orderId, payloads } = packet.messages[0];
  assert.deepEqual([channel, messageId, orderId, payloads.length, payloads[0].length], [0, 1, 1, 1, 60]);
});

test('data: tilt on its own channel, alone and before a reliable message', () => {
  const [tilt] = readPacket(PACKETS.tilt).messages;
  assert.deepEqual([tilt.channel, tilt.messageId, tilt.orderId, tilt.payloads[0].length], [1, null, 0x7e, 9]);
  assert.deepEqual(readPacket(PACKETS.tiltAndLoaded).messages.map((m) => [m.channel, m.messageId]), [[1, null], [0, 0x60]]);
});

test('data: several messages combined into one', () => {
  const [message] = readPacket(PACKETS.combined).messages;
  assert.deepEqual([message.messageId, message.orderId, message.payloads.map((p) => p.length)], [50, 50, [5, 10]]);
});

test('data: a length takes one byte up to 127 and two bytes from 128 on', () => {
  const size = (lengths, payload) => readPacket(bytes(`0001 0001 0001 0020 00000000 | ff ${lengths[0]} | 0001 00 ${lengths[1]} 01 ${'00'.repeat(payload)}`)).messages[0].payloads[0].length;
  assert.equal(size(['7f', '7b'], 122), 122);
  assert.equal(size(['80 85', '80 80'], 127), 127);
  assert.equal(size(['85 65', '85 60'], 1375), 1375); // a piece of a photo, as in the recording
});

test('acks: the ID is the end of a window of 32 messages', () => {
  assert.deepEqual(ackedMessages({ messageId: 32, bits: 0 }), []);
  assert.deepEqual(ackedMessages({ messageId: 32, bits: 0xfe000000 }), range(1, 7));
  assert.deepEqual(ackedMessages({ messageId: 40, bits: 0xffffff80 }), range(9, 33));
  assert.deepEqual(ackedMessages({ messageId: 0, bits: 0xffffffff }), [...range(65505, 65535), 0]);
});

test('writing: every captured packet comes out byte for byte', () => {
  for (const [name, packet] of Object.entries(PACKETS)) assert.deepEqual(writePacket(readPacket(packet)), packet, name);
});

test('writing: two reliable messages get a wrapper each, as in the recording', () => {
  const [first, second] = [bytes('0000 6b00'), bytes('0100 6d00 00')];
  const message = (messageId, orderId, payload) => ({ channel: 0, messageId, orderId, payloads: [payload] });
  const packet = { kind: 'data', connectionId: 1, packetId: 2, sessionId: 3, ack: { messageId: 32, bits: 0 }, messages: [message(4, 7, first), message(5, 8, second)] };
  const written = bytes('0001 0002 0003 0020 00000000 | ff 09 0004 00 05 07 00006b00 | ff 0a 0005 00 06 08 01006d0000');
  assert.deepEqual(writePacket(packet), written);
  assert.deepEqual(readPacket(written), packet);
});

test('damaged packets are refused with a FormatError', () => {
  for (const [name, packet] of Object.entries(PACKETS)) {
    for (let length = 0; length < packet.length; length++) {
      if (length === 12 && packet[1] === 1) continue; // a data packet may end after its acks
      if (name === 'tiltAndLoaded' && length === 24) continue; // or after a complete message
      assert.throws(() => readPacket(packet.subarray(0, length)), FormatError, `${name}, first ${length} bytes`);
    }
    assert.throws(() => readPacket(Uint8Array.from([...packet, 0])), FormatError, `${name}, one byte too many`);
  }
});
