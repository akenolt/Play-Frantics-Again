import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const COMMAND = fileURLToPath(new URL('../tools/phone-check.mjs', import.meta.url));

describe('the phone check', () => {
  const captures = mkdtempSync(join(tmpdir(), 'frantics-'));
  let server;
  let address;
  let output = '';

  before(async () => {
    server = spawn(process.execPath, [COMMAND, '--host', '127.0.0.1', '--port', '0', '--captures', captures]);
    server.stdout.setEncoding('utf8').on('data', (text) => { output += text; });
    while (!output.includes('Ctrl+C')) await once(server.stdout, 'data');
    [address] = /127\.0\.0\.1:\d+/.exec(output);
  });
  after(async () => {
    server.kill();
    await once(server, 'exit');
    rmSync(captures, { recursive: true });
  });
  const report = (body) => fetch(`http://${address}/results`, { method: 'POST', body });

  test('sends the page with the video inside, and nothing else', async () => {
    const response = await fetch(`http://${address}/`);
    assert.equal(response.status, 200);
    const page = await response.text();
    const [, video] = /<video[^>]* src="data:video\/mp4;base64,([^"]+)"/.exec(page);
    assert.deepEqual(Buffer.from(video, 'base64'), readFileSync(new URL('../tools/awake.mp4', import.meta.url)));
    for (const path of ['awake.mp4', 'results', 'phone-check.mjs', '..%2fREADME.md']) assert.equal((await fetch(`http://${address}/${path}`)).status, 404, path);
  });

  test('saves the results and prints them without control characters', async () => {
    const results = { browser: 'Tést\u001b[31m', rows: [['Tilt', 'no', 'no\nreadings'], 'x'] };
    assert.equal((await report(JSON.stringify(results))).status, 200);
    const [file, ...others] = readdirSync(captures);
    assert.deepEqual(others, []);
    assert.deepEqual(JSON.parse(readFileSync(join(captures, file), 'utf8')), results);
    assert.ok(output.includes('\nTést [31m\n  Tilt | no | no readings\n  x\n'), output);
  });

  test('refuses results that are broken or too long', async () => {
    const before = readdirSync(captures);
    for (const body of ['', '{', 'null', '[]', '{"rows":1}']) assert.equal((await report(body)).status, 400, body);
    assert.equal((await report(JSON.stringify({ rows: ['x'.repeat(100_000)] }))).status, 413);
    assert.deepEqual(readdirSync(captures), before);
  });

  test('sends messages back over a WebSocket, and hangs up if it gets something else', async () => {
    const socket = new WebSocket(`ws://${address}/socket`);
    await once(socket, 'open');
    const received = [];
    socket.addEventListener('message', ({ data }) => received.push(data));
    const texts = ['0', 'ä€🦒', 'x'.repeat(125), '1', '2'];
    for (const text of texts) socket.send(text);
    while (received.length < texts.length) await once(socket, 'message');
    assert.deepEqual(received, texts);
    socket.send('x'.repeat(126));
    await once(socket, 'close');
  });
});
