// The copy of the page on the phone, without a browser. `web` stands for the web server, and `shelf` for what the browser has stored.

import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

const ADDRESS = 'https://play.example.com/games/frantics/';
const soon = () => new Promise(setImmediate);
const down = async () => { throw new TypeError('no internet'); };
const sends = (text, options) => async () => new Response(text, options);
/** How the keeper itself asks for the page. */
const OWN = [ADDRESS, { cache: 'no-store' }];

const listeners = {};
let web;
let asked;
let shelf;
let takenOver;

Object.assign(globalThis, {
  registration: { scope: ADDRESS },
  skipWaiting: async () => { takenOver = true; },
  addEventListener: (name, listener) => { listeners[name] = listener; },
  fetch: (...request) => { asked.push(request); return web(); },
  caches: {
    open: async () => ({ put: async (address, answer) => { shelf.set(address, answer); } }),
    match: async (address) => shelf.get(address)?.clone(),
  },
});
await import('../web/keeper.ts');

beforeEach(() => {
  [web, asked, shelf, takenOver] = [sends('page 1'), [], new Map(), false];
});

/** The browser starts the file for the first time, or a new version of it. */
async function install() {
  let work;
  listeners.install({ waitUntil: (promise) => { work = promise; } });
  await work;
}

/** Somebody opens or reloads the page. `answer` is what the browser gets, and `end` comes when everything is done. */
function visit(request = { mode: 'navigate', url: ADDRESS }) {
  let answer;
  let end;
  listeners.fetch({ request, respondWith: (promise) => { answer = promise; }, waitUntil: (promise) => { end = promise; } });
  return { answer, end };
}
const textOf = async (answer) => (await answer).text();
const kept = () => shelf.get(ADDRESS)?.clone().text();

test('keeps the page right after the first visit', async () => {
  await install();
  assert.deepEqual([asked, await kept(), takenOver], [[OWN], 'page 1', true]);
  web = down;
  assert.equal(await textOf(visit().answer), 'page 1');
});

test("doesn't start without a copy", async () => {
  for (const trouble of [down, sends('Bad gateway', { status: 502 })]) {
    web = trouble;
    await assert.rejects(install());
    assert.equal(shelf.size, 0);
  }
});

test('prefers the page from the web server, and keeps only this one', async () => {
  await install();
  for (const [i, url] of [ADDRESS, `${ADDRESS}#invitation`, `${ADDRESS}?from=somewhere#invitation`].entries()) {
    const page = `page ${i + 2}`;
    web = sends(page);
    const { answer, end } = visit({ mode: 'navigate', url });
    assert.equal(await textOf(answer), page);
    await end;
    // The invitation has the relay's password in it, so it must not end up here.
    assert.deepEqual([asked.at(-1), [...shelf.keys()], await kept()], [OWN, [ADDRESS], page]);
  }
});

test('waits three seconds for the web server, and also keeps a page that comes later', async (t) => {
  await install();
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const answers = [];
  web = () => new Promise((done) => { answers.push(done); });
  const texts = [];
  const pass = async (milliseconds) => {
    mock.timers.tick(milliseconds);
    await soon();
  };
  const reload = () => {
    const { answer, end } = visit();
    answer.then(async (page) => { texts.push(await page.text()); });
    return end;
  };
  const end = reload();
  await pass(2999);
  assert.deepEqual(texts, []);
  await pass(1);
  assert.deepEqual(texts, ['page 1']);

  // The player tries again at once. By the end of the next three seconds, the first answer has come.
  reload();
  await pass(2000);
  answers[0](new Response('page 2'));
  await end;
  assert.equal(await kept(), 'page 2');
  await pass(1000);
  assert.deepEqual(texts, ['page 1', 'page 2']);
});

test('waits as long as it takes if there is no copy', async (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  let send;
  web = () => new Promise((done) => { send = done; });
  const { answer } = visit();
  await soon();
  mock.timers.tick(60_000);
  await soon();
  send(new Response('page 2'));
  assert.equal(await textOf(answer), 'page 2');
  assert.deepEqual(asked, [OWN], 'and asks only once');
});

test('takes the copy if the web server has a problem, or if the connection breaks in the middle of the page', async () => {
  await install();
  const broken = new ReadableStream({ start(stream) { stream.enqueue(new TextEncoder().encode('half a')); stream.error(new TypeError('gone')); } });
  for (const trouble of [sends('Bad gateway', { status: 502 }), sends('Not found', { status: 404 }), sends(broken)]) {
    web = trouble;
    const { answer, end } = visit();
    assert.equal(await textOf(answer), 'page 1');
    await end;
    assert.equal(await kept(), 'page 1');
  }
});

test('if the copy is gone, the browser asks the web server itself', async () => {
  await install();
  shelf.clear();
  const request = { mode: 'navigate', url: ADDRESS };
  web = sends('Bad gateway', { status: 502 });
  assert.equal((await visit(request).answer).status, 502);
  assert.deepEqual(asked.slice(-2), [OWN, [request]]);
  web = down;
  await assert.rejects(visit(request).answer, /no internet/);
  web = sends('page 2');
  const { answer, end } = visit(request);
  assert.equal(await textOf(answer), 'page 2');
  await end;
  assert.deepEqual([asked.at(-1), await kept()], [OWN, 'page 2']);
});

test("the page doesn't look like one from another address", async () => {
  // Some web servers lead to another address first. Browsers follow this by themselves, but refuse an answer that somebody else has followed.
  web = async () => Object.defineProperty(new Response('page 1', { headers: { 'content-type': 'text/html; charset=utf-8' } }), 'redirected', { value: true });
  await install();
  for (const page of [shelf.get(ADDRESS), await visit().answer]) assert.deepEqual([page.redirected, page.headers.get('content-type')], [false, 'text/html; charset=utf-8']);
});

test('works like no keeper at all if the browser stores nothing', async (t) => {
  const { open, match } = caches;
  t.after(() => Object.assign(caches, { open, match }));
  caches.open = caches.match = async () => { throw new DOMException('full', 'QuotaExceededError'); };
  const { answer, end } = visit();
  assert.equal(await textOf(answer), 'page 1');
  await end;
  web = sends('Bad gateway', { status: 502 });
  assert.equal((await visit().answer).status, 502);
});

test('leaves everything but the page alone, wherever it is', async (t) => {
  t.after(() => { registration.scope = ADDRESS; });
  // The start of a domain, a folder, and a file with another name. The browser asks for every address that starts like this.
  for (const address of ['https://play.example.com/', ADDRESS, 'https://play.example.com/games/party.html']) {
    registration.scope = address;
    asked = [];
    const others = [['navigate', `${address}keeper.js`], ['navigate', `${address}2`], ['navigate', `${address}another/`], ['cors', address]];
    for (const [mode, url] of others) assert.deepEqual(visit({ mode, url }), { answer: undefined, end: undefined }, `${mode} ${url}`);
    assert.deepEqual(asked, []);
    assert.equal(await textOf(visit({ mode: 'navigate', url: `${address}#invitation` }).answer), 'page 1');
    assert.deepEqual(asked, [[address, { cache: 'no-store' }]]);
  }
});
