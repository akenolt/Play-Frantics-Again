// How the relay finds the console in the home network. All packets stay on this computer.

import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { readPacket } from '../protocol/transport.ts';
import { findGame } from '../relay/find-game.ts';
import { addressesAround } from '../relay/own-address.ts';
import { QUESTION } from '../relay/wait-for-game.ts';
import { until } from './direct-phone.mjs';
import { serve } from './fake-console.mjs';
import { PACKETS } from './samples.mjs';

/** Listens at an address of this computer, and answers everybody with these packets, `through` another socket if there is one. */
async function listenAt(t, address, port, { answers = [], through } = {}) {
  const socket = createSocket('udp4');
  const heard = [];
  socket.on('message', (packet, from) => {
    heard.push(packet);
    for (const answer of answers) (through ?? socket).send(answer, from.port, from.address);
  });
  try {
    socket.bind(port, address);
    await once(socket, 'listening');
  } catch (error) {
    if (error.code !== 'EADDRNOTAVAIL') throw error;
    return null;
  }
  t.after(() => socket.close());
  return { heard, answers, socket, port: socket.address().port };
}

test('knows all addresses in this network, but in a huge one only those around this computer', () => {
  const around = (address, netmask) => {
    const all = addressesAround(address, { lo: [{ address: '127.0.0.1', netmask: '255.0.0.0' }], wifi: [{ address: 'fe80::1', netmask: 'ffff::' }, { address, netmask }] });
    assert.equal(new Set(all).size, all.length);
    return [all.length, all[0], all.at(-1)];
  };
  assert.deepEqual(around('192.0.2.77', '255.255.255.0'), [254, '192.0.2.1', '192.0.2.254']);
  assert.deepEqual(around('203.0.113.9', '255.255.255.248'), [6, '203.0.113.9', '203.0.113.14']);
  assert.deepEqual(around('10.1.6.200', '255.255.252.0'), [1022, '10.1.4.1', '10.1.7.254']);
  assert.deepEqual(around('10.1.6.200', '255.0.0.0'), [1022, '10.1.4.1', '10.1.7.254']);
  assert.deepEqual(around('10.1.6.200', '255.255.255.255'), [0, undefined, undefined], 'a VPN often has a network for one');
  assert.deepEqual([addressesAround('192.0.2.77', {}).length, addressesAround('192.0.2.77', {})[76]], [254, '192.0.2.77'], 'the usual size, if nothing is known');
});

test('finds the game wherever it runs, and adds no player', async (t) => {
  const PORT = 53217;
  // Neither of these is the game. The first one sends nonsense, the question itself, and a game message. The second one uses another port.
  const { socket: through } = await listenAt(t, '127.0.0.1', 0);
  const strangers = [
    await listenAt(t, '127.0.0.2', PORT, { answers: [Buffer.from('HTTP/1.1 400 Bad Request\r\n\r\n'), QUESTION, PACKETS.introduction] }),
    await listenAt(t, '127.0.0.3', PORT, { answers: [PACKETS.refusal], through }),
  ];
  let found = null;
  let silences = 0;
  const search = findGame({ port: PORT, addresses: async () => ['127.0.0.2', '127.0.0.3', '127.0.0.4', '127.0.0.1'], onSilence: () => { silences++; } }).then((address) => { found = address; });
  // A Mac only has the first address of these, so there are no strangers.
  await until(() => strangers.every((stranger) => !stranger || stranger.heard.length === 1));
  await sleep(200);
  assert.equal(found, null);
  const game = await serve('127.0.0.1', { port: PORT, pace: 0.04 });
  t.after(() => game.close());
  await search;
  assert.deepEqual([found, silences, game.fake.seats.size], ['127.0.0.1', 0, 0]);
});

test('asks a big network in small groups, so that no question gets lost', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const console = await listenAt(t, '127.0.0.1', 0);
  let found = null;
  findGame({ port: console.port, addresses: async () => Array(70).fill('127.0.0.1'), onSilence: () => {} }).then((address) => { found = address; });
  for (const [pause, heard] of [[0, 32], [100, 64], [100, 70], [2000, 102]]) {
    t.mock.timers.tick(pause);
    await until(() => console.heard.length >= heard);
    assert.equal(console.heard.length, heard);
  }
  console.answers.push(PACKETS.refusal);
  t.mock.timers.tick(100);
  await until(() => found);
  assert.equal(console.heard.length, 134, "it doesn't ask the rest");
});

test('asks again and again, less and less often, and says once that nobody answers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const console = await listenAt(t, '127.0.0.1', 0);
  let [silences, found, rounds] = [0, null, 0];
  findGame({ port: console.port, addresses: async () => { rounds++; return ['127.0.0.1']; }, onSilence: () => { silences++; } }).then((address) => { found = address; });
  /** Lets this many milliseconds pass, and returns when the next questions were asked. */
  const pass = async (milliseconds) => {
    const times = [];
    for (let time = 500; time <= milliseconds; time += 500) {
      const before = rounds;
      t.mock.timers.tick(500);
      await new Promise(setImmediate); // so that whoever waits hears about it
      if (rounds > before) times.push(time);
    }
    return times;
  };
  await until(() => console.heard.length === 1);
  assert.equal(readPacket(console.heard[0]).kind, 'connect');
  assert.deepEqual(await pass(8000), [2000, 4000, 6000, 8000]);
  await pass(80_000);
  assert.equal(silences, 0);
  await pass(10_000);
  assert.equal(silences, 1);
  await pass(600_000);
  assert.deepEqual([(await pass(60_000)).length, silences, found], [6, 1, null]);

  await until(() => console.heard.length === rounds);
  console.answers.push(PACKETS.refusal);
  await pass(10_000);
  await until(() => found);
  assert.equal(found, '127.0.0.1');
  const before = rounds;
  assert.deepEqual([await pass(60_000), rounds], [[], before], 'it has stopped');
});
