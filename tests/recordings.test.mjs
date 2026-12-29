// Checks our code against every recording in captures/. These files contain personal data, so they are not in the repository.
// On a computer without them, the tests are skipped.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Connection, SETUPS } from '../protocol/connection.ts';
import { decodeMessage, encodeMessage, FRAGMENT, packMessages, splitMessages } from '../protocol/messages.ts';
import { decodeRecording } from '../protocol/recording.ts';
import { GAME_PORT, readPacket, writePacket } from '../protocol/transport.ts';
import { readRecording } from '../tools/pcapng.mjs';

const folder = new URL('../captures/', import.meta.url);
const files = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.pcapng')) : [];
if (files.length === 0) test('recordings', { skip: 'there are none on this computer' });

for (const file of files) {
  const packets = readRecording(readFileSync(new URL(file, folder))).packets
    .filter(({ from, to }) => from.port === GAME_PORT || to.port === GAME_PORT)
    .map((packet) => ({ ...packet, payload: new Uint8Array(packet.payload) }));
  if (packets.length === 0) continue;
  const connections = [...Map.groupBy(packets, ({ from, to }) => (from.port === GAME_PORT ? to : from).port).values()];

  test(`${file}: ${packets.length} packets are the same after reading and writing them`, () => {
    for (const { payload } of packets) {
      const packet = readPacket(payload);
      assert.deepEqual(writePacket(packet), payload);
      if (packet.kind !== 'data') continue;
      for (const raw of packet.messages.flatMap((message) => message.payloads).flatMap(splitMessages)) {
        if (raw.type !== FRAGMENT) assert.deepEqual(splitMessages(encodeMessage(raw.type, decodeMessage(raw).values)), [raw]);
      }
    }
  });

  test(`${file}: big messages are split into the same pieces`, () => {
    for (const traffic of connections) {
      const { events } = decodeRecording(traffic)[0];
      for (const side of ['phone', 'console']) {
        const payloads = new Map(); // by the message's ID, because lost messages are sent again
        for (const { from, payload } of traffic) {
          const packet = readPacket(payload);
          if (packet.kind !== 'data' || (from.port === GAME_PORT) !== (side === 'console')) continue;
          for (const message of packet.messages) if (message.messageId !== null) payloads.set(message.messageId, message.payloads);
        }
        const theirs = [...payloads].sort(([a], [b]) => a - b).flatMap(([, parts]) => parts.flatMap(splitMessages));
        const ours = events.filter((event) => event.message && event.from === side)
          .flatMap(({ message }) => packMessages([encodeMessage(message.type, message.values)]).flatMap(splitMessages));
        assert.deepEqual(ours.filter((raw) => raw.type === FRAGMENT), theirs.filter((raw) => raw.type === FRAGMENT));
      }
    }
  });

  test(`${file}: our player's connection understands the console as well as the decoder does`, () => {
    for (const traffic of connections) {
      const recorded = decodeRecording(traffic)[0];
      if (!recorded.accepted || !recorded.complete) continue;
      const connection = new Connection({ setup: SETUPS[1], ids: { session: readPacket(traffic[0].payload).sessionId, packet: 0 }, transmit() {} });
      connection.tick(0);
      const messages = [];
      for (const { time, from, payload } of traffic) {
        if (from.port !== GAME_PORT) continue;
        const received = connection.receive(payload, time * 1000);
        assert.deepEqual(received.problems, []);
        messages.push(...received.messages);
      }
      const goodbye = recorded.events.some((event) => event.from === 'console' && event.packet?.kind === 'disconnect');
      assert.equal(connection.state, goodbye ? 'closed' : 'connected');
      assert.deepEqual(messages, recorded.events.filter((event) => event.message && event.from === 'console').map((event) => event.message));
    }
  });
}
