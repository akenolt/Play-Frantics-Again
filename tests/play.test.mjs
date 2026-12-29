import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { readRecording } from '../tools/pcapng.mjs';
import { serve } from './fake-console.mjs';
import { decodeFromPort } from './simulation.mjs';

const COMMAND = fileURLToPath(new URL('../tools/play.mjs', import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'frantics-'));
after(() => rmSync(folder, { recursive: true }));

/** Runs the command and reads the recording that it leaves behind. Each test has its own port, so that all can run at once. */
async function play(port, ...options) {
  const captures = mkdtempSync(join(folder, 'play-'));
  const { code, output } = await new Promise((resolve) => {
    execFile(process.execPath, [COMMAND, `127.0.0.1:${port}`, '--quick', '--record', '--captures', captures, ...options], (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, output: stdout + stderr });
    });
  });
  const [file] = readdirSync(captures);
  const { packets, notes } = readRecording(readFileSync(join(captures, file)));
  assert.deepEqual(notes, []);
  return { code, output, connections: decodeFromPort(packets, port) };
}

/** Waits until the player has a seat on the fake console, however long this busy computer takes, or until the command has ended without one. */
async function seated(fake, player) {
  const wait = async () => { while (fake.seats.size === 0) await sleep(20, null, { ref: false }); };
  await Promise.race([wait(), player]);
}

describe('the command, over real network connections on this computer', { concurrency: true }, () => {
  test('joins with the second setup, stays, and records everything', async () => {
    const { fake, close } = await serve('127.0.0.1', { port: 53221 });
    const { code, output, connections } = await play(53221, '--minutes', '0.03', '--name', 'Zoë?', '--animal', 'rhino').finally(close);
    assert.equal(code, 0, output);
    assert.match(output, /PASSED: connected for 0\.03 minutes/);
    const [seat] = fake.seats.values();
    assert.deepEqual([seat.name, seat.animal, seat.shakes, seat.photo], ['Zoë?', 11, 3, new Uint8Array(readFileSync(new URL('../tools/robot.jpg', import.meta.url)))]);
    assert.deepEqual(connections.map((connection) => connection.accepted), [false, true]);
    const { start, events } = connections[1];
    assert.ok(Math.abs(Date.now() / 1000 - start) < 30, 'the recording has the right time');
    assert.deepEqual(events.filter((event) => event.problem), []);
    assert.deepEqual(events.filter((event) => event.message && event.from === 'phone').map((event) => event.message.name), fake.log.map((entry) => entry.name));
  });

  test('says so when nobody answers', async () => {
    const { code, output, connections } = await play(53222);
    assert.equal(code, 1);
    assert.match(output, /FAILED: no answer from 127\.0\.0\.1/);
    assert.deepEqual(connections.map((connection) => connection.accepted), [false]);
  });

  test('says so when the console turns the player away', async () => {
    const { fake, close } = await serve('127.0.0.1', { port: 53224 });
    for (const id of ['A', 'B', 'C', 'D']) fake.seats.set(id, { id, link: {} });
    const { code, output } = await play(53224).finally(close);
    assert.equal(code, 1);
    assert.match(output, /FAILED: the console turned the player away/);
  });

  test('says so when the same player joins a second time', async () => {
    const { fake, close } = await serve('127.0.0.1', { port: 53225 });
    const first = play(53225);
    await seated(fake, first);
    const [{ code, output }, second] = await Promise.all([first, play(53225, '--minutes', '0.01')]).finally(close);
    assert.equal(code, 1);
    assert.match(output, /Connected\.[^]*FAILED: the console ended the connection\. Did ROBOT join a second time\?/);
    assert.equal(second.code, 0, second.output);
  });

  test('says so when the console goes away', async () => {
    const { fake, close } = await serve('127.0.0.1', { port: 53223 });
    const player = play(53223);
    await seated(fake, player);
    close();
    const { code, output } = await player;
    assert.equal(code, 1);
    assert.match(output, /Connected\.[^]*FAILED: the console stopped answering/);
  });
});
