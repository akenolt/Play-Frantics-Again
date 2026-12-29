import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { after, before, describe, test } from 'node:test';
import { acceptWebSocket } from '../relay/websocket.ts';

describe('our side of a WebSocket', { concurrency: true }, () => {
  const server = createServer();
  let host;
  /** What the server heard, by the path of the connection. */
  const heard = new Map();
  const connections = new Map();

  before(async () => {
    server.on('upgrade', (incoming, socket) => {
      const connection = acceptWebSocket(incoming, socket);
      if (!connection) return;
      const messages = [];
      heard.set(incoming.url, messages);
      connections.set(incoming.url, connection);
      connection.listener = {
        message: (text) => { messages.push(text); connection.send(`Echo ${text}`); },
        close: () => messages.push(null),
      };
    });
    await once(server.listen(0, '127.0.0.1'), 'listening');
    host = `127.0.0.1:${server.address().port}`;
  });
  after(() => {
    for (const connection of connections.values()) connection.close();
    server.close();
  });

  /** Opens a connection and returns the raw network socket behind it, to send whatever we want. */
  async function raw(path, headers = {}) {
    const outgoing = request(`http://${host}${path}`, { headers: { upgrade: 'websocket', connection: 'upgrade', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', ...headers } }).end();
    const [answer, socket] = await Promise.race([once(outgoing, 'upgrade'), once(outgoing, 'response')]);
    if (answer.statusCode !== 101) return { status: answer.statusCode };
    const bytes = [];
    socket.on('data', (data) => bytes.push(...data));
    return { status: 101, accept: answer.headers['sec-websocket-accept'], socket, bytes, end: once(socket, 'close') };
  }
  /** A frame as a browser sends it. */
  const frame = (first, content, mask = [1, 2, 3, 4]) => {
    const data = Buffer.from(content);
    const length = data.length < 126 ? [data.length | 0x80] : [126 | 0x80, data.length >> 8, data.length & 0xff];
    return Buffer.from([first, ...length, ...mask, ...data.map((byte, i) => byte ^ mask[i % 4])]);
  };

  test('exchanges texts of all lengths with a browser', async () => {
    const socket = new WebSocket(`ws://${host}/texts`);
    const received = [];
    socket.addEventListener('message', ({ data }) => received.push(data));
    await once(socket, 'open');
    const texts = ['', 'ä€🦒', 'x'.repeat(125), 'y'.repeat(126), 'z'.repeat(20_000)];
    for (const text of texts) socket.send(text);
    while (received.length < texts.length) await once(socket, 'message');
    assert.deepEqual(received, texts.map((text) => `Echo ${text}`));
    connections.get('/texts').send('w'.repeat(70_000));
    const [{ data }] = await once(socket, 'message');
    assert.equal(data.length, 70_000);
    socket.close();
    const [{ code }] = await once(socket, 'close');
    assert.equal(code, 1000);
    assert.deepEqual(heard.get('/texts'), [...texts, null]);
  });

  test('answers with the key from the standard, and puts split texts together', async () => {
    const { accept, socket, bytes, end } = await raw('/pieces');
    assert.equal(accept, 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=', 'the example in RFC 6455');
    const whole = Buffer.concat([frame(0x01, 'Hel'), frame(0x89, '?'), frame(0x80, 'lo'), frame(0x8a, ''), frame(0x88, '')]);
    for (const byte of whole) { socket.write(Buffer.of(byte)); await new Promise(setImmediate); }
    await end;
    assert.deepEqual(heard.get('/pieces'), ['Hello', null]);
    assert.deepEqual(bytes, [0x8a, 1, 0x3f, 0x81, 10, ...Buffer.from('Echo Hello'), 0x88, 2, 0x03, 0xe8], 'pong, text, goodbye');
  });

  const wrong = {
    'a text without a mask': [Buffer.from([0x81, 1, 65]), 1002],
    'binary data': [frame(0x82, 'A'), 1002],
    'compression': [frame(0xc1, 'A'), 1002],
    'a piece without a start': [frame(0x80, 'A'), 1002],
    'a new text inside another one': [Buffer.concat([frame(0x01, 'A'), frame(0x81, 'B')]), 1002],
    'a split ping': [frame(0x09, 'A'), 1002],
    'a long ping': [frame(0x89, 'A'.repeat(126)), 1002],
    'something that is no text': [frame(0x81, Buffer.of(0xff)), 1007],
    'a text that is too long': [frame(0x81, 'A'.repeat(20_001)), 1009],
    'a text that is announced as huge': [Buffer.from([0x81, 0xff, 0, 0, 0, 1, 0, 0, 0, 0]), 1009],
    'too long a text in pieces': [Buffer.concat([frame(0x01, 'A'.repeat(15_000)), frame(0x80, 'A'.repeat(15_000))]), 1009],
  };
  for (const [name, [bytes, code]] of Object.entries(wrong)) {
    test(`hangs up after ${name}`, async () => {
      const path = `/${encodeURIComponent(name)}`;
      const { socket, bytes: answer, end } = await raw(path);
      socket.write(bytes);
      await end;
      assert.deepEqual(answer, [0x88, 2, code >> 8, code & 0xff]);
      assert.deepEqual(heard.get(path), [null]);
    });
  }

  test('only accepts our own page', async () => {
    assert.equal((await raw('/own', { origin: `http://${host}` })).status, 101);
    assert.equal((await raw('/other', { origin: 'http://example.com' })).status, 403);
    assert.equal((await raw('/old', { 'sec-websocket-version': '8' })).status, 400);
  });

  test('gives up on a phone that takes nothing', async () => {
    const { socket } = await raw('/asleep');
    socket.pause();
    const connection = connections.get('/asleep');
    let sent = 0;
    while (!heard.get('/asleep').includes(null) && sent < 200) {
      connection.send('x'.repeat(100_000));
      sent++;
      await new Promise(setImmediate);
    }
    assert.ok(sent < 200, 'it stops at some point');
    socket.destroy();
  });

  test('notices when a phone vanishes', async () => {
    const { socket } = await raw('/gone');
    socket.destroy();
    while (heard.get('/gone').length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(heard.get('/gone'), [null]);
  });
});
