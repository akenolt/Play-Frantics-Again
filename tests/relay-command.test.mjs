import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { SAFE, Texts } from '../relay/channels.ts';
import { readInvitation } from '../relay/invitation.ts';
import { summarize } from '../relay/latency.ts';
import { createIdentity } from '../relay/direct.ts';
import { buildBoard, buildKeeper, buildPage, publicPage } from '../relay/page.ts';
import { readSettings, writeSettings } from '../relay/settings.ts';
import { readRecording } from '../tools/pcapng.mjs';
import { DirectPhone, until } from './direct-phone.mjs';
import { serve } from './fake-console.mjs';
import { readQrCode } from './qr-reader.mjs';
import { decodeFromPort } from './simulation.mjs';

const COMMAND = fileURLToPath(new URL('../relay/main.ts', import.meta.url));
const PHOTO = readFileSync(new URL('../tools/robot.jpg', import.meta.url), 'base64');
const TIME_TO_START = 20_000; // milliseconds
const UNKNOWN = '';

/** Starts the relay as its host does. `output` is all that it has said so far. Usually, the host knows where the console is. */
function startRelay(consolePort, ...options) {
  const folder = mkdtempSync(join(tmpdir(), 'frantics-'));
  if (options[0]?.password) writeSettings(join(folder, 'settings.json'), options.shift()); // from an earlier party
  const address = options[0] === UNKNOWN ? options.shift() : '127.0.0.1';
  const program = spawn(process.execPath, [COMMAND, `${address}:${consolePort}`, '--host', '127.0.0.1', '--captures', folder, '--settings', join(folder, 'settings.json'), ...options]);
  const relay = {
    folder,
    output: '',
    async stop() {
      if (program.exitCode === null) {
        program.kill();
        await once(program, 'exit');
      }
      rmSync(folder, { recursive: true });
    },
  };
  for (const stream of [program.stdout, program.stderr]) stream.setEncoding('utf8').on('data', (text) => { relay.output += text; });
  return relay;
}

/** The first thing that the relay says is where the page for its own screen is. */
const BOARD = /^For a big QR code and a list of who's in, open this on this computer: (http:\/\/localhost:\d+)\n/;
const lookAtBoard = async ({ output }) => (await fetch(`${BOARD.exec(output)[1]}/board`)).json();

// Each part has a relay and a console of its own, so both can run at the same time.
describe('the relay, over real network connections on this computer', { concurrency: true }, () => {
  describe('with the page on a web server', { concurrency: false }, () => {
    const CONSOLE_PORT = 53211;
    const OWN_PAGE_PORT = 28217;
    let game;
    let web;
    let address;
    let relay;

    before(async () => {
      game = await serve('127.0.0.1', { port: CONSOLE_PORT, pace: 0.04 });
      web = createServer(({ url }, response) => {
        if (url === '/party/') response.end(buildPage());
        else if (url === '/party') response.writeHead(301, { location: '/party/' }).end(); // as web servers usually do it for a folder
        else response.writeHead(url === '/party/keeper.js' ? 200 : 404, { 'content-type': 'text/javascript' }).end(buildKeeper());
      });
      await once(web.listen(0, '127.0.0.1'), 'listening');
      address = `http://127.0.0.1:${web.address().port}/party/`;
      relay = startRelay(CONSOLE_PORT, '--page', address.slice(0, -1), '--port', String(OWN_PAGE_PORT));
      await until(() => relay.output.includes('has the right page.'), TIME_TO_START);
    });
    after(async () => {
      await relay.stop();
      game.close();
      web.close();
    });

    test('shows the QR code and the link at once if the game is running', () => {
      const link = readQrCode(relay.output);
      assert.ok(link.startsWith(`${address}#`));
      assert.ok(relay.output.replace(BOARD, '').startsWith('Scan this with each phone.') && relay.output.includes(`\n${link}\n`));
      assert.match(relay.output, /\nFrantics is running on the console at 127\.0\.0\.1\.\n(This computer stays awake while you play\. .*\n)?Press Ctrl\+C to stop\.\n/);
      assert.equal(relay.output.includes('stays awake'), ['win32', 'darwin'].includes(process.platform));
      assert.equal(game.fake.seats.size, 0, 'asking the game adds no player');
    });

    test("leads phones to the page's exact address, and remembers it", () => {
      assert.equal(readQrCode(relay.output).split('#')[0], address);
      assert.equal(readSettings(join(relay.folder, 'settings.json')).page, address);
      assert.ok(relay.output.includes(`${address} has the right page.`));
    });

    test('offers phones no other page than the one on the web server', async () => {
      assert.deepEqual(relay.output.replace(BOARD, '').match(/https?:\S+/g).filter((link) => !link.startsWith(address)), []);
      await assert.rejects(fetch(`http://127.0.0.1:${OWN_PAGE_PORT}/`), 'nothing listens there');
    });

    test('has a page for its own screen with the same QR code, and nobody else can open it', async () => {
      const [, home] = BOARD.exec(relay.output);
      assert.equal(await (await fetch(home)).text(), buildBoard());
      const { code, relay: id, ...rest } = await lookAtBoard(relay);
      assert.equal(readQrCode(code), readQrCode(relay.output));
      assert.match(id, /^[0-9a-f-]{36}$/);
      assert.deepEqual(rest, { isDemo: false, console: '127.0.0.1', address: null, moved: false, isRecorded: false, guests: [], problem: null }, 'the link is too long to type');
      // This address leads to the same computer, but only to programs that listen to the whole network.
      await assert.rejects(fetch(home.replace('localhost', '127.0.0.2'), { signal: AbortSignal.timeout(3000) }));
    });

    test('a phone that only knows the QR code plays', async () => {
      const link = readQrCode(relay.output);
      const [page, invitation] = [link.slice(0, link.indexOf('#')), readInvitation(new URL(link).hash.slice(1))];
      assert.equal(await (await fetch(page)).text(), buildPage());
      const phone = await new DirectPhone().connect(invitation);
      const texts = new Texts((channel, text) => phone.send(channel, text));
      const views = [];
      phone.onText = (received) => {
        const text = texts.receive(received);
        if (text === null) return;
        const message = JSON.parse(text);
        if (message.type === 'ping') texts.send(JSON.stringify({ type: 'pong', at: message.at, clock: performance.now() }));
        if (message.type === 'view') views.push(message.view);
      };
      phone.send(SAFE, invitation.password);
      texts.send(JSON.stringify({ type: 'join', key: 'z'.repeat(24), name: 'Yann', photo: PHOTO }));
      await until(() => views.some((view) => view.screen.name === 'animal'), 10_000);
      assert.match(relay.output, /A phone wants to connect directly, from 127\.0\.0\.1\.\n.*Yann joins\./);
      assert.deepEqual((await lookAtBoard(relay)).guests, [{ name: 'Yann', animal: views.at(-1).animal, photo: PHOTO, state: 'animal' }]);
      texts.send(JSON.stringify({ type: 'leave' }));
      await until(() => relay.output.includes('Yann leaves.') && !phone.isOpen);
      await phone.close();
      assert.deepEqual(readdirSync(relay.folder), ['settings.json'], 'the relay keeps nothing of what the players do');
    });
  });

  test('without a web server of its own, leads phones to the public page for its version', async (t) => {
    const CONSOLE_PORT = 53214;
    const web = createServer(({ url }, response) => response.writeHead(url === new URL(address).pathname ? 200 : 404).end(buildPage()));
    await once(web.listen(0, '127.0.0.1'), 'listening');
    const home = `http://127.0.0.1:${web.address().port}/party/`;
    const address = publicPage(home);
    const game = await serve('127.0.0.1', { port: CONSOLE_PORT, pace: 0.04 });
    const before = { ...await createIdentity(), page: 'https://play.example.com/' };
    // The first one runs for the first time. The second one had a page of its own until now.
    const relays = [startRelay(CONSOLE_PORT, '--public', home), startRelay(CONSOLE_PORT, before, '--public', home, '--page', 'default')];
    t.after(async () => {
      for (const relay of relays) await relay.stop();
      game.close();
      web.close();
    });
    for (const relay of relays) await until(() => relay.output.includes(`${address} has the right page.`), TIME_TO_START);
    const passwords = relays.map((relay) => {
      const [page, invitation] = readQrCode(relay.output).split('#');
      const settings = readSettings(join(relay.folder, 'settings.json'));
      assert.deepEqual([page, settings.page, settings.password], [address, null, readInvitation(invitation).password]);
      return settings.password;
    });
    assert.equal(passwords[1], before.password, 'the relay is still the same one');
    assert.notEqual(passwords[0], before.password);
  });

  test('without an address, finds the console by itself, also for a phone that was there first', async (t) => {
    const [CONSOLE_PORT, PAGE_PORT] = [53216, 28219];
    const relay = startRelay(CONSOLE_PORT, UNKNOWN, '--offline', '--port', String(PAGE_PORT));
    let game;
    t.after(async () => {
      await relay.stop();
      game?.close();
    });
    await until(() => relay.output.includes("I'm looking for the console in your network."), TIME_TO_START);
    const { console: unknown, code, isDemo } = await lookAtBoard(relay);
    assert.deepEqual([unknown, code, isDemo], [null, null, false]);
    const socket = new WebSocket(`ws://127.0.0.1:${PAGE_PORT}/socket`);
    await once(socket, 'open');
    const screens = [];
    socket.addEventListener('message', ({ data }) => {
      const { type, at, view } = JSON.parse(data);
      if (type === 'ping') socket.send(JSON.stringify({ type: 'pong', at, clock: performance.now() }));
      if (type === 'view' && screens.at(-1) !== view.screen.name) screens.push(view.screen.name);
    });
    socket.send(JSON.stringify({ type: 'join', key: 'e'.repeat(24), name: 'Early', photo: PHOTO }));
    await until(() => screens.length > 0);
    game = await serve('127.0.0.1', { port: CONSOLE_PORT, pace: 0.04 });
    await until(() => relay.output.includes('Ctrl+C') && screens.includes('animal'), 15_000);
    assert.deepEqual(screens, ['connecting', 'animal']);
    assert.match(relay.output, /\nFrantics is running on the console at 127\.0\.0\.1\.\n/);
    assert.equal((await lookAtBoard(relay)).console, '127.0.0.1');
    socket.close();
  });

  test("shows the QR code soon, even if the web server doesn't answer", async (t) => {
    const CONSOLE_PORT = 53213;
    let askedAt = null;
    const web = createServer(() => { askedAt ??= performance.now(); });
    await once(web.listen(0, '127.0.0.1'), 'listening');
    const game = await serve('127.0.0.1', { port: CONSOLE_PORT, pace: 0.04 });
    const address = `http://127.0.0.1:${web.address().port}/`;
    const relay = startRelay(CONSOLE_PORT, '--page', address);
    t.after(async () => {
      await relay.stop();
      game.close();
      web.close();
      web.closeAllConnections();
    });
    await until(() => relay.output.includes('Ctrl+C'), TIME_TO_START);
    const waited = performance.now() - askedAt;
    assert.ok(askedAt !== null && waited > 1500 && waited < 5000, `${waited} ms`);
    assert.ok(readQrCode(relay.output).startsWith(`${address}#`));
  });

  describe('with its own page', { concurrency: false }, () => {
    const CONSOLE_PORT = 53212;
    const PAGE_PORT = 28218;
    const host = `127.0.0.1:${PAGE_PORT}`;
    let relay;
    let early; // what the relay does before the game runs
    let game;

    before(async () => {
      relay = startRelay(CONSOLE_PORT, '--offline', '--port', String(PAGE_PORT), '--record');
      await until(() => relay.output.includes("doesn't answer"), TIME_TO_START);
      await sleep(1200); // the next question gets no answer either
      early = { output: relay.output, page: await fetch(`http://${host}/`), board: await lookAtBoard(relay) };
      game = await serve('127.0.0.1', { port: CONSOLE_PORT, pace: 0.04 });
      await until(() => relay.output.includes('Ctrl+C'));
    });
    after(async () => {
      await relay.stop();
      game.close();
    });

    test('shows the QR code and the link as soon as the game answers, and not before', async () => {
      assert.match(early.output.replace(BOARD, ''), /^\d\d:\d\d:\d\d {2}The game doesn't answer at 127\.0\.0\.1\. .*\n$/, 'only this one line');
      const board = await lookAtBoard(relay);
      assert.deepEqual([early.board.code, early.board.address], [null, null]);
      assert.deepEqual([readQrCode(board.code), board.address, board.relay], [`http://${host}`, `http://${host}`, early.board.relay]);
      assert.match(relay.output.slice(early.output.length), /^Scan this with each phone\./);
      assert.equal(readQrCode(relay.output), `http://${host}`);
      assert.ok(relay.output.includes(`\nhttp://${host}\n`));
      assert.match(relay.output, /\nPhones get the page from this computer\. .* can't use tilt or the camera\.\n/);
      assert.equal(early.page.status, 200, 'phones that still have the page open can already come back');
    });

    test('sends the page, and nothing else', async () => {
      const page = await fetch(`http://${host}/`);
      assert.deepEqual([page.status, page.headers.get('content-type')], [200, 'text/html; charset=utf-8']);
      assert.equal(await page.text(), buildPage());
      for (const path of ['relay/main.ts', 'README.md', 'settings.json', 'web/', 'web/page.ts', '..%2fREADME.md', 'socket']) assert.equal((await fetch(`http://${host}/${path}`)).status, 404, path);
      assert.doesNotMatch(relay.output, /warning/i);
    });

    test('a phone plays until the first round is over, and with --record, the relay writes down what happened and how fast its swipes were', async () => {
      assert.ok(relay.output.includes(`\nI record this party in the folder ${relay.folder}, with the names and photos of the players. Please tell them`));
      assert.equal((await lookAtBoard(relay)).isRecorded, true);
      const socket = new WebSocket(`ws://${host}/socket`);
      await once(socket, 'open');
      const send = (message) => socket.send(JSON.stringify(message));
      const screens = [];
      let swiping = null;
      let slow = 0;
      const over = new Promise((resolve) => {
        socket.addEventListener('message', ({ data }) => {
          const message = JSON.parse(data);
          if (message.type === 'ping') send({ type: 'pong', at: message.at, clock: performance.now() + 1e6 });
          if (message.type !== 'view') return;
          const { screen } = message.view;
          if (screens.at(-1) !== screen.name) screens.push(screen.name);
          if (screen.name === 'animal') send({ type: 'confirm' });
          else if (screen.name === 'box') for (let i = 0; i < 3; i++) send({ type: 'shake' });
          else if (screen.name === 'look') send({ type: 'keep' });
          else if (screen.name === 'start' || screen.name === 'ready') send({ type: screen.name });
          if (screen.name === 'swipe') {
            // Every second swipe reports a finger movement that was 200 ms ago.
            swiping ??= setInterval(() => send({ type: 'swipe', x: 0.3, y: 0, at: performance.now() + 1e6 - 200 * (slow++ % 2) }), 30);
          } else if (swiping) {
            clearInterval(swiping);
            resolve();
          }
        });
      });
      send({ type: 'join', key: 'k'.repeat(24), name: 'Zoë', photo: PHOTO });
      await over;
      assert.deepEqual(screens, ['connecting', 'animal', 'box', 'look', 'start', 'watch', 'ready', 'watch', 'swipe', 'watch'], relay.output);
      const [seat] = game.fake.seats.values();
      assert.deepEqual([seat.name, Buffer.from(seat.photo).toString('base64')], ['Zoë', PHOTO]);
      assert.match(relay.output, /\d\d:\d\d:\d\d {2}Zoë joins\./);
      socket.close();
      while (!relay.output.includes('is away')) await sleep(10);

      const files = readdirSync(relay.folder);
      const [inputs, recording] = ['inputs.jsonl', '.pcapng'].map((end) => readFileSync(join(relay.folder, files.find((file) => file.endsWith(end)))));
      const lines = inputs.toString().trim().split('\n').map((line) => JSON.parse(line));
      assert.ok(lines.length > 40 && lines.every((line) => line.player === 'Zoë' && line.kind === 'swipe' && Math.abs(Date.now() / 1000 - line.time) < 60));
      const [quick, late] = [0, 1].map((rest) => summarize(lines.filter((_, i) => i % 2 === rest).map((line) => line.latency)));
      assert.ok(quick.median > -5 && quick.median < 20, `${quick.median} ms`);
      assert.ok(Math.abs(late.median - quick.median - 200) < 10, `${late.median} ms`);

      // The relay's own question, and Zoë's two attempts. The game refuses all but the last.
      const connections = decodeFromPort(readRecording(recording).packets, CONSOLE_PORT);
      assert.deepEqual(connections.map((connection) => connection.accepted), [false, false, true]);
      const sent = connections[2].events.filter((event) => event.message && event.from === 'phone').map((event) => event.message.name);
      assert.deepEqual(sent.slice(0, 5), ['Ready', 'Hello', 'ScenesLoaded', 'PhotoReady', 'PhotoAndName']);
      assert.equal(sent.filter((name) => name === 'Swipe').length, lines.length);
    });
  });
});
