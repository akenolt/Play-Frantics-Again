// The page on the relay's own screen: what it shows, and who can open it.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { test } from 'node:test';
import { createBoardServer } from '../relay/board.ts';
import { watchAddress } from '../relay/own-address.ts';
import { buildBoard } from '../relay/page.ts';
import { drawQrCode, qrCodePicture } from '../relay/qr.ts';
import { listen } from '../relay/server.ts';
import * as screens from '../web/board-screens.ts';
import { TEXTS } from '../web/language.ts';
import { openBrowser } from './browser.mjs';
import { Party } from './party.mjs';
import { readQrCode } from './qr-reader.mjs';
import { all } from './screens.mjs';

const PHOTO = readFileSync(new URL('../tools/robot.jpg', import.meta.url), 'base64');
const BOARD = { relay: 'first', isDemo: false, console: '192.0.2.20', code: 'data:,code', address: null, moved: false, isRecorded: false, guests: [], problem: null };
const showBoard = (board) => screens.showBoard(board, TEXTS.en);
const textOf = (pieces) => all(pieces).filter((piece) => typeof piece === 'string').join(' | ');

test('the room sees how each player is doing, but nothing of what their phones show', () => {
  const party = new Party();
  const states = () => Object.fromEntries(party.room.guests.map(({ name, state }) => [name, state]));
  const later = (seconds) => { party.run(seconds); return states(); };
  assert.deepEqual(states(), {});
  const anna = party.phone('Anna');
  assert.deepEqual(later(0.02), { Anna: 'joining' });
  const ben = party.phone('Ben');
  party.runUntil(() => states().Anna === 'in' && states().Ben === 'in');
  assert.deepEqual(party.room.guests, [anna, ben].map(({ name, view: { animal } }) => ({ name, animal, photo: PHOTO, state: 'in' })), 'and nothing else');

  anna.vanish();
  assert.deepEqual(later(59), { Anna: 'away', Ben: 'in' });
  assert.deepEqual(later(2), { Anna: 'out', Ben: 'in' });
  anna.connect();
  assert.deepEqual(later(5), { Anna: 'in', Ben: 'in' });
  anna.send({ type: 'leave' });
  assert.deepEqual(later(0.1), { Ben: 'in' });

  party.plugged = false;
  party.runUntil(() => states().Ben !== 'in');
  assert.deepEqual(states(), { Ben: 'lost' });
  party.runUntil(() => states().Ben !== 'lost');
  assert.deepEqual(states(), { Ben: 'no answer' });
});

test('a player is ready after choosing an animal, opening the box and choosing a look, but only in the game when somebody has started it', () => {
  const party = new Party();
  const join = (name) => {
    const phone = Object.assign(party.phone(name), { busy: false });
    party.runUntil(() => phone.view?.screen.name === 'animal');
    return phone;
  };
  const after = (phone, ...messages) => {
    for (const message of messages) phone.send(message);
    party.run(3);
    return party.room.guests.map(({ animal, state }) => `${animal}: ${state}`).join(', ');
  };
  const choose = (animal) => ({ type: 'animal', animal });
  const [confirm, shake, keep, start] = ['confirm', 'shake', 'keep', 'start'].map((type) => ({ type }));

  const anna = join('Anna');
  assert.equal(after(anna, choose(2)), 'Elk: animal');
  assert.equal(after(anna, choose(4)), 'Cow: animal', 'everybody can watch the choice');
  assert.equal(after(anna, confirm), 'Cow: box');
  assert.equal(after(anna, shake, shake), 'Cow: box');
  assert.equal(after(anna, shake), 'Cow: look');
  assert.equal(after(anna, shake, shake), 'Cow: look', 'for as long as it takes');
  assert.equal(after(anna, keep), 'Cow: ready');
  assert.equal(anna.view.screen.name, 'start');

  const ben = join('Ben');
  assert.equal(after(ben, choose(11)), 'Cow: ready, Rhino: animal', 'Anna can only wait');
  assert.equal(anna.view.screen.name, 'waiting');
  assert.equal(after(ben, confirm, shake, shake, shake), 'Cow: ready, Rhino: look');
  assert.equal(after(ben, keep), 'Cow: ready, Rhino: ready');
  party.run(60);
  assert.equal(after(ben), 'Cow: ready, Rhino: ready', 'nobody has tapped the button yet');
  assert.equal(after(ben, start), 'Cow: in, Rhino: in', 'one tap starts the game for everybody');
});

test('the room sees who has no place in the game', () => {
  const party = new Party();
  const states = () => party.room.guests.map(({ state }) => state);
  for (const name of ['Anna', 'Ben', 'Cleo', 'Dan']) party.phone(name).busy = false;
  party.runUntil(() => states().filter((state) => state === 'animal').length === 4);
  party.phone('Eve');
  party.runUntil(() => states().length === 5 && states()[4] !== 'joining');
  assert.deepEqual(states(), ['animal', 'animal', 'animal', 'animal', 'no room']);
});

test('the page shows the QR code as soon as there is one', () => {
  const code = (pieces) => all(pieces).filter((piece) => piece.attributes?.class === 'code').map((piece) => piece.attributes.src);
  const waiting = showBoard({ ...BOARD, code: null, guests: [{ name: 'Anna', animal: null, photo: PHOTO, state: 'joining' }] });
  assert.deepEqual(code(waiting), []);
  assert.match(textOf(waiting), /^📺 \| Waiting for Frantics \| The console at 192\.0\.2\.20 doesn't answer yet\./);
  assert.match(textOf(showBoard({ ...BOARD, code: null, console: null })), /^📺 \| Waiting for Frantics \| I'm looking for the console in your network\. .* \| This is an unofficial/);
  assert.match(textOf(showBoard({ ...BOARD, code: null, console: null, isDemo: true })), /^📺 \| Waiting for Frantics \| The demo is just starting\. \| This is a demo/);

  const ready = showBoard(BOARD);
  assert.deepEqual(code(ready), ['data:,code']);
  assert.match(textOf(ready), /Scan this with your phone \| It has to be in the same Wi-Fi as this computer\. \| Nobody is in yet\. \| This is an unofficial fan project\./);
  assert.match(textOf(showBoard({ ...BOARD, address: 'http://192.0.2.5:8080' })), /You can also type the address: http:\/\/192\.0\.2\.5:8080 \|/);
  assert.match(textOf(showBoard({ ...BOARD, console: null, isDemo: true })), /This is a demo .* unofficial/);
  assert.deepEqual([false, true].map((isRecorded) => textOf(showBoard({ ...BOARD, isRecorded })).includes('This party is being recorded, with names and photos. This is an unofficial')), [false, true]);
  assert.match(textOf(showBoard({ ...BOARD, problem: "It doesn't work" })), /\| It doesn't work \|/);
  assert.match(textOf(screens.showGone(TEXTS.en)), /The relay has stopped/);
});

test('the page lists the players, and tells them to scan a new code only if that helps somebody', () => {
  const states = ['out', 'in', 'joining', 'animal', 'box', 'ready', 'away', 'no answer', 'lost', 'no room'];
  const guests = states.map((state, i) => ({ name: `Player ${i}`, animal: 'Elk', photo: `photo-${i}`, state }));
  const rows = all(showBoard({ ...BOARD, guests })).filter((piece) => piece.tag === 'li');
  assert.deepEqual(rows.map((row) => all([row]).find((piece) => piece.tag === 'img').attributes.src), [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((i) => `data:image/jpeg;base64,photo-${i}`), 'whoever is out comes last');
  assert.deepEqual(rows.map((row) => row.attributes.class), ['', '', '', '', '', 'away', '', '', '', 'away']);
  const words = rows.map((row) => textOf([row]));
  assert.equal(new Set(words.map((line) => line.split(' | ')[2])).size, states.length, 'each state has its own words');
  assert.deepEqual(words.filter((line) => line.includes('✅')), ['🦌 | Player 1 | In the game | ✅', '🦌 | Player 5 | Is ready to start | ✅'], 'the others still have something to do');

  const news = (...present) => /has a new address/.test(textOf(showBoard({ ...BOARD, moved: true, guests: guests.filter(({ state }) => present.includes(state)) })));
  assert.deepEqual([news(), news('in', 'lost'), news('in', 'away'), news('out')], [false, false, true, true]);
  assert.doesNotMatch(textOf(showBoard({ ...BOARD, guests })), /has a new address/);

  const isTight = (count, problem = null) => all(showBoard({ ...BOARD, problem, guests: guests.slice(0, count) })).some((piece) => piece.attributes?.class === 'players tight');
  assert.deepEqual([isTight(4), isTight(5), isTight(2, 'Oh'), isTight(3, 'Oh')], [false, true, false, true], 'the rows are smaller if something else needs the space');
});

test('the picture has the same QR code as the terminal, with the border that the standard wants', () => {
  for (const link of ['http://192.0.2.10:8080', `https://play.example.com/frantics#${'aB3_-'.repeat(15)}`]) {
    const picture = qrCodePicture(link);
    assert.equal(readQrCode(picture), link);
    assert.equal(readQrCode(drawQrCode(link)), link);
    const svg = decodeURIComponent(picture.slice('data:image/svg+xml,'.length));
    assert.match(svg, /^<svg shape-rendering="crispEdges" xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"><rect fill="white"/);
    assert.equal(Math.min(...[...svg.matchAll(/M(\d+),(\d+)/g)].flatMap(([, x, y]) => [Number(x), Number(y)])), 40, 'four dots of ten');
  }
});

/** Asks the server as a browser does that has come there with this name. */
const ask = (port, path, { host = `localhost:${port}`, method = 'GET' } = {}) => new Promise((resolve, reject) => {
  request({ host: '127.0.0.1', port, path, method, headers: { host } }, async (response) => {
    const { statusCode: status, headers } = response;
    resolve({ status, headers, body: (await response.toArray()).join('') });
  }).on('error', reject).end();
});

test('no website can read the page, not even with a name that leads to this computer', async (t) => {
  let looks = 0;
  const server = createBoardServer('the page', () => ({ ...BOARD, relay: `look ${++looks}` }));
  t.after(() => server.close());
  const port = await listen(server, '127.0.0.1', [0]);
  assert.equal(server.address().address, '127.0.0.1');
  for (const host of [`localhost:${port}`, `127.0.0.1:${port}`]) {
    const page = await ask(port, '/', { host });
    assert.deepEqual([page.status, page.headers['content-type'], page.body], [200, 'text/html; charset=utf-8', 'the page']);
    const board = await ask(port, '/board', { host });
    assert.deepEqual([board.status, board.headers['content-type'], JSON.parse(board.body)], [200, 'application/json', { ...BOARD, relay: `look ${looks}` }]);
    for (const { headers } of [page, board]) {
      assert.deepEqual([headers['cache-control'], headers['x-frame-options'], headers['access-control-allow-origin']], ['no-store', 'DENY', undefined]);
    }
  }
  assert.equal(looks, 2, 'it looks again each time');
  const wrong = [['/', { host: 'play.example.com' }], ['/board', { host: `play.example.com:${port}` }], ['/board', { host: 'localhost' }], ['/board', { host: `192.0.2.10:${port}` }], ['/board', { method: 'POST' }], ['/', { method: 'POST' }], ['/settings.json'], ['/board/']];
  for (const [path, how] of wrong) assert.deepEqual([(await ask(port, path, how)).status, looks], [404, 2], `${path} ${JSON.stringify(how)}`);
});

test('takes the first port that is free', async (t) => {
  const servers = [1, 2, 3].map(() => createBoardServer('', () => BOARD));
  t.after(() => { for (const server of servers) server.close(); });
  const busy = await listen(servers[0], '127.0.0.1', [0]);
  assert.notEqual(await listen(servers[1], '127.0.0.1', [busy, 0, busy]), busy);
  await assert.rejects(listen(servers[2], '127.0.0.1', [busy, busy]), { code: 'EADDRINUSE' });
});

test('the page is a single file, and has nothing of the phones in it', () => {
  const page = buildBoard();
  assert.doesNotMatch(page, /\{\{/, 'everything is filled in');
  const [style, script] = [/<style>(.*?)<\/style>/s, /<script type="module">(.*?)<\/script>/s].map((part) => part.exec(page)[1]);
  const hashOf = (code) => createHash('sha256').update(code).digest('base64');
  assert.ok(page.includes(`content="default-src 'none'; script-src 'sha256-${hashOf(script)}'; style-src 'sha256-${hashOf(style)}'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'"`));
  assert.doesNotMatch(page.replace(/content="[^"]*"/, ''), /(src|href)="(?!data:)/, 'nothing has to be loaded');
  assert.doesNotMatch(script, /^\s*(import|export|interface|type) /m);
  const parts = [...script.matchAll(/^\/\/ (\S+\.ts)$/gm)].map(([, path]) => path).filter((path) => !path.startsWith('web/texts/'));
  assert.deepEqual(parts.toSorted(), ['web/board-screens.ts', 'web/board.ts', 'web/common.ts', 'web/language.ts', 'web/pieces.ts']);
});

test('the page asks every second, says when the relay has stopped, and loads itself again for the next one', async () => {
  let answer = { ...BOARD, code: null };
  let reloads = 0;
  const waiting = [];
  const { main, choose } = openBrowser(buildBoard(), {
    location: { reload: () => { reloads++; } },
    fetch: async (path) => { assert.equal(path, 'board'); return answer ? { json: async () => answer } : Promise.reject(new Error('refused')); },
    setTimeout: (again, time) => { assert.equal(time, 1000); waiting.push(again); },
  });
  assert.equal(main.textContent, 'This browser is too old', 'nobody has answered yet');
  const soon = () => new Promise(setImmediate);
  const shown = () => main.childNodes.slice(1).map((node) => node.textContent).join(' '); // the first one is the list of languages
  /** What the page shows after the next question. */
  const next = async (what) => { answer = what; assert.equal(waiting.length, 1); waiting.pop()(); await soon(); return shown(); };
  await soon();
  assert.match(shown(), /^📺 Waiting for Frantics/);
  assert.match(await next(BOARD), /^ ?Scan this .* Nobody is in yet\./);
  assert.match(await next({ ...BOARD, guests: [{ name: 'Anna', animal: 'Elk', photo: PHOTO, state: 'in' }] }), /Anna In the game/);
  assert.match(await next(null), /^🔌 The relay has stopped/);
  assert.match(await next(BOARD), /Nobody is in yet\./, 'it was only busy');
  choose('uk');
  assert.match(shown(), /Поки нікого немає\./, 'another language comes at once');
  choose('en');
  await next(null);
  assert.equal(reloads, 0);
  assert.match(await next({ ...BOARD, relay: 'second' }), /The relay has stopped/, 'the new page has to show the rest');
  assert.deepEqual([reloads, waiting.length], [1, 0]);
});

test("notices a new address of this computer, but doesn't mind a network that's gone for a moment", async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const seen = [];
  let address = '192.0.2.10';
  const timer = watchAddress(address, async () => address, (changed) => seen.push(changed));
  t.after(() => clearInterval(timer));
  const afterLooking = async (current) => { address = current; t.mock.timers.tick(5000); await new Promise(setImmediate); return seen.splice(0); };
  assert.deepEqual(await afterLooking('192.0.2.10'), []);
  assert.deepEqual(await afterLooking('127.0.0.1'), []);
  assert.deepEqual(await afterLooking('192.0.2.10'), []);
  assert.deepEqual(await afterLooking('192.0.2.77'), ['192.0.2.77']);
  assert.deepEqual(await afterLooking('192.0.2.77'), [], 'only once');
  assert.deepEqual(await afterLooking('192.0.2.10'), ['192.0.2.10']);
});
