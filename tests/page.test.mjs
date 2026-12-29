// The parts of the page that don't need a browser. Everything else, we try in a real one.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { readFromPhone } from '../relay/checks.ts';
import { writeInvitation } from '../relay/invitation.ts';
import { buildKeeper, buildPage, checkPage, checkPublicPage, KEEPER, publicPage, version } from '../relay/page.ts';
import { Awake } from '../web/awake.ts';
import { watchHolds } from '../web/hold.ts';
import { TEXTS } from '../web/language.ts';
import { showCamera, showElsewhere, showHeader, showJoin, showOutdated, showScreen, showUninvited } from '../web/screens.ts';
import { SwipeDetector } from '../web/swipes.ts';
import { edit } from '../web/typing.ts';
import { anything, openBrowser } from './browser.mjs';
import { all, LOCAL, RUNNERS, SCREENS, SITUATIONS, VIEW } from './screens.mjs';

const TEXT = TEXTS.en; // tests/languages.test.mjs looks at the others
const WIDTH = 400; // pixels

/** Moves fingers over the screen and returns the swipes. Each step is [finger, x, y], and a fourth value says what the finger does. */
function swipe(...steps) {
  const swipes = [];
  const detector = new SwipeDetector((x, y, at) => swipes.push([x, y, at]));
  steps.forEach(([finger, x, y, what = 'moves'], at) => {
    if (what === 'touches') detector.down(finger, { x, y });
    else detector.move(finger, { x, y }, WIDTH, at, what === 'lifts');
  });
  return swipes;
}

test('a swipe goes out as soon as the finger has moved a fifth of the width, and only once per touch', () => {
  assert.deepEqual(swipe([1, 100, 300, 'touches'], [1, 140, 300], [1, 179, 300], [1, 181, 300], [1, 300, 300], [1, 380, 300, 'lifts']), [[0.2025, 0, 3]]);
  assert.deepEqual(swipe([1, 100, 300, 'touches'], [1, 160, 240]), [[0.15, 0.15, 1]], 'also diagonally, and up is positive');
  assert.deepEqual(swipe([1, 100, 300, 'touches'], [1, 100, 400, 'lifts'], [1, 100, 100]), [[0, -0.25, 1]], 'down is negative');
});

test('a finger that lifts early sends what it has, even nothing', () => {
  assert.deepEqual(swipe([1, 100, 300, 'touches'], [1, 120, 300], [1, 120, 300, 'lifts']), [[0.05, 0, 2]]);
  assert.deepEqual(swipe([1, 100, 300, 'touches'], [1, 100, 300, 'lifts']), [[0, 0, 1]]);
});

test('each finger counts for itself', () => {
  assert.deepEqual(swipe([1, 100, 300, 'touches'], [2, 300, 300, 'touches'], [2, 200, 300], [1, 200, 300], [2, 100, 300]), [[-0.25, 0, 2], [0.25, 0, 3]]);
});

test('ignores fingers that were on the screen before', () => {
  const swipes = [];
  const detector = new SwipeDetector((...all) => swipes.push(all));
  detector.down(1, { x: 0, y: 0 });
  detector.reset();
  detector.move(1, { x: 400, y: 0 }, WIDTH, 0);
  detector.move(2, { x: 400, y: 0 }, WIDTH, 0, true);
  assert.deepEqual(swipes, []);
});

/** What the buttons send, either after a tap ("send") or only once they've been held for a while ("hold"). */
const messagesOf = (pieces, touch = 'send') => pieces.map(({ attributes = {} }) => (attributes.disabled === undefined ? attributes[`data-${touch}`] : undefined))
  .filter((message) => message !== undefined).map((message) => readFromPhone(message));

test('every screen has a text, and its buttons send what the relay understands', () => {
  for (const [screen, ...messages] of SCREENS) {
    for (const { tilt = null, ...local } of SITUATIONS) {
      const pieces = all(showScreen({ ...VIEW, screen, tilt }, { ...LOCAL, ...local }));
      const texts = pieces.filter((piece) => typeof piece === 'string');
      assert.ok(texts.length > 0 && texts.every((text) => text && !/undefined|null|NaN/.test(text)), `${screen.name}: ${texts}`);
      const isForAll = screen.name === 'skip'; // The player decides for everybody, so a tap isn't enough.
      assert.deepEqual([messagesOf(pieces), messagesOf(pieces, 'hold')], isForAll ? [[], messages] : [messages, []], screen.name);
    }
  }
});

test('bids for the item and the coins that the player has chosen, also 0 coins', () => {
  const show = (item, coins, money = 12) => all(showScreen({ ...VIEW, screen: { name: 'auction', items: ['Crown', 'Anvil', 'Banana'], money } }, { ...LOCAL, item, coins }));
  assert.deepEqual(messagesOf(show(null, 7)), [], 'the player has to choose something first');
  for (const money of [12, 0]) assert.deepEqual(messagesOf(show(1, 0, money)), [{ type: 'bid', coins: 0, item: 1 }]);
  const pieces = show(2, 7);
  assert.deepEqual(messagesOf(pieces), [{ type: 'bid', coins: 7, item: 2 }]);
  assert.ok(pieces.includes('Bid 7 coins'));
  assert.deepEqual(pieces.filter((piece) => piece.attributes?.['data-item']).map((piece) => piece.attributes['aria-pressed']), ['false', 'false', 'true']);
  assert.equal(pieces.find((piece) => piece.tag === 'input').attributes.max, '12');
});

test('gives the part to the player who is chosen', () => {
  const show = (item) => all(showScreen({ ...VIEW, screen: { name: 'give', runners: RUNNERS, me: 'b' } }, { ...LOCAL, item }));
  assert.deepEqual([0, 1].map((item) => messagesOf(show(item)).at(-1)), ['a', 'b'].map((to) => ({ type: 'give', to, sure: true })));
  assert.deepEqual([null, 0, 1].map((item) => show(item).at(-1)), ['Give it away', 'Give it to Anna', 'Keep it']);
  assert.ok(!show(1).includes('<b>Ben'), "the player's own name is just You");
});

test('shows photos wherever players are listed, always together with the animal', () => {
  const lists = [{ name: 'start', players: RUNNERS }, { name: 'sabotage', weapon: 'Freeze', runners: RUNNERS }, { name: 'give', runners: RUNNERS, me: 'b' }];
  const seen = (screen, photos) => all(showScreen({ ...VIEW, screen }, { ...LOCAL, photos: new Map(photos) }))
    .filter((piece) => piece.attributes?.class === 'face').map(({ pieces }) => pieces.map((piece) => piece.attributes.src ?? piece.pieces[0]));
  for (const screen of lists) {
    assert.deepEqual(seen(screen, []), [['🦌'], ['🦏']], screen.name);
    assert.deepEqual(seen(screen, [['c', 'data:,cleo'], ['b', 'data:,ben']]), [['🦌'], ['data:,ben', '🦏']], screen.name);
  }
});

test('hides the trap in the spot that is chosen, and leaves out what is nothing but walls', () => {
  const rows = [['wall', 'outside', 'goal', 'wall'], ['wall', 'free', 'closed', 'wall'], ['wall', 'free', 'spikes', 'wall'], ['wall', 'start', 'free', 'wall']];
  const show = (item) => all(showScreen({ ...VIEW, screen: { name: 'trap', kind: 'bomb', map: 'field', rows } }, { ...LOCAL, item }));
  const spots = show(null).filter((piece) => piece.attributes?.class?.startsWith('spot'));
  assert.deepEqual(spots.map((piece) => piece.attributes.class.slice(5)), rows.flatMap((row) => row.slice(1, 3)));
  assert.deepEqual(spots.flatMap((piece) => piece.attributes['data-item'] ?? []), ['5', '9', '14']);
  assert.deepEqual(messagesOf(show(9)), [{ type: 'trap', row: 2, column: 1 }]);
  assert.deepEqual(messagesOf(show(14)), [{ type: 'trap', row: 3, column: 2 }]);
  assert.deepEqual([null, 9].map((item) => show(item).filter((piece) => piece === '💣').length), [0, 1]);
});

test('counts down, but never to zero while the relay still waits', () => {
  const number = (since) => all(showScreen({ ...VIEW, screen: { name: 'countdown', seconds: 3 } }, { ...LOCAL, since })).find((piece) => piece.attributes?.class === 'number').pieces[0];
  assert.deepEqual([0, 0.9, 1.1, 2.5, 3.5].map(number), ['3', '3', '2', '1', '1']);
});

test('says when the game is paused, and shows name and coins at the top', () => {
  const view = { ...VIEW, screen: { name: 'swipe' }, coins: 12, paused: true };
  assert.ok(all(showScreen(view, LOCAL)).includes('The game is paused'));
  const texts = (...how) => all(showHeader(view, ...how, TEXT)).filter((piece) => typeof piece === 'string');
  assert.deepEqual([texts(false, true), texts(true, false)], [['🦌', 'Anna', '12', '🔊', 'Leave'], ['🦌', 'Anna', '12', '🔇', 'Really leave?']]);
  const problem = (what) => all(showJoin('', null, true, what, TEXT)).find((piece) => piece.attributes?.class === 'problem').pieces;
  assert.deepEqual([null, 'no name'].map(problem), [[''], ['Please type a name with letters or numbers.']]);
  for (const show of [showUninvited, showOutdated, showElsewhere]) assert.ok(all(show(TEXT)).some((piece) => piece.tag === 'h1'), show.name);
});

test('the photo can only be taken once the picture is there, and stays until the console has an animal', () => {
  const buttons = (isOn) => showCamera(isOn, TEXT).filter((piece) => piece.tag === 'button').map(({ pieces: [words], attributes }) => (attributes.disabled === undefined ? words : `(${words})`));
  assert.deepEqual([false, true].map(buttons), [['(Take the photo)', 'Back'], ['Take the photo', 'Back']]);
  const isThere = (trouble) => all(showScreen({ ...VIEW, screen: { name: 'connecting', trouble } }, { ...LOCAL, portrait: 'data:,me' })).some((piece) => piece.attributes?.src === 'data:,me');
  assert.deepEqual([null, 'no answer', 'lost'].map(isThere), [true, false, false]);
});

test('the page is a single file that needs nothing else', () => {
  const page = buildPage();
  assert.doesNotMatch(page, /\{\{/, 'everything is filled in');
  assert.match(page, new RegExp(`<html lang="en" data-version="${version()}">`));
  const [, style] = /<style>(.*?)<\/style>/s.exec(page);
  const [, script] = /<script type="module">(.*?)<\/script>/s.exec(page);
  const hashOf = (code) => createHash('sha256').update(code).digest('base64');
  assert.match(page, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; /);
  assert.ok(page.includes(`script-src 'sha256-${hashOf(script)}'; style-src 'sha256-${hashOf(style)}'; img-src data:; worker-src 'self'; connect-src 'self' ws:;`), 'the browser may run our script, but no other');
  assert.doesNotMatch(page.replace(/content="[^"]*"/, ''), /(src|href)="(?!data:)/, 'nothing has to be loaded');

  new Script(script); // throws if it isn't JavaScript
  assert.doesNotMatch(script, /^\s*(import|export|interface|type) /m);
  const parts = [...script.matchAll(/^\/\/ (\S+\.ts)$/gm)].map(([, path]) => path);
  const others = ['keeper.ts', 'board.ts', 'board-screens.ts'];
  const scripts = readdirSync(new URL('../web/', import.meta.url), { recursive: true }).filter((name) => name.endsWith('.ts') && !others.includes(name)).map((name) => `web/${name.replaceAll('\\', '/')}`);
  assert.deepEqual(parts.toSorted(), ['relay/channels.ts', 'relay/invitation.ts', 'relay/messages.ts', ...scripts].toSorted());
});

test('the file that keeps the page is a script of its own', () => {
  const keeper = buildKeeper();
  new Script(keeper);
  assert.deepEqual([...keeper.matchAll(/^\/\/ (\S+\.ts)$/gm)].map(([, path]) => path), ['web/keeper.ts']);
  assert.doesNotMatch(keeper, /^\s*(import|export|interface|type|declare) /m);
});

test('the tool writes everything that a web server needs', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'frantics-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const place = join(folder, 'my games', 'frantics');
  execFileSync(process.execPath, [fileURLToPath(new URL('../tools/build-page.mjs', import.meta.url)), place]);
  const files = Object.fromEntries(readdirSync(place).map((name) => [name, readFileSync(join(place, name), 'utf8')]));
  assert.deepEqual(files, { 'index.html': buildPage(), [KEEPER]: buildKeeper() });
});

test('the page starts, remembers the seat, and asks for the keeper next to it, wherever it is', () => {
  const [, script] = /<script type="module">(.*?)<\/script>/s.exec(buildPage());
  const stored = {};
  const localStorage = { getItem: (name) => stored[name] ?? null, setItem: (name, text) => { stored[name] = text; } };
  const performance = { now: () => 0, getEntriesByType: () => [{ type: 'reload' }] };
  /** Opens the page. Returns the address of the keeper that it asks for, and which page this keeper is for. */
  const start = (address, hasKeepers = true) => {
    const location = new URL(address);
    const asked = [];
    const serviceWorker = { register: async (file, { scope }) => { asked.push(...[file, scope].map((path) => new URL(path, location).href)); } };
    const navigator = new Proxy({}, { get: (_, name) => (name !== 'serviceWorker' ? anything : hasKeepers ? serviceWorker : undefined) });
    new Script(script).runInNewContext({ document: anything, navigator, Element: class {}, Text: class {}, addEventListener() {}, setInterval() {}, atob, performance, crypto, localStorage, location });
    return asked;
  };

  assert.deepEqual(start('http://192.0.2.10/'), [], "the relay's own page needs none");
  const first = stored.frantics;
  assert.match(JSON.parse(first).key, /^[0-9a-f]{32}$/);
  const invitation = writeInvitation({ version: 1, address: '192.0.2.10', port: 7700, password: 'ab'.repeat(16), fingerprint: 'cd'.repeat(32) });
  for (const [path, folder] of [['', ''], ['frantics/', 'frantics/'], ['my/games/frantics/', 'my/games/frantics/'], ['games/party.html', 'games/']]) {
    const page = `https://play.example.com/${path}`;
    for (const link of [page, `${page}#${invitation}`]) assert.deepEqual(start(link), [`https://play.example.com/${folder}${KEEPER}`, page]);
  }
  assert.deepEqual(start(`http://play.example.com/#${invitation}`, false), [], "browsers don't have this without HTTPS");
  assert.deepEqual(stored, { frantics: first });
});

const PAGE = buildPage();
const soon = () => new Promise(setImmediate);
/** Somebody with the page on their phone. Before everything that they do, a second passes, because the page ignores whoever is too fast. */
class Guest {
  /** The connection to the relay, and what the page has sent through it. */
  line = null;
  #now = 0;
  #page;

  /** `stored` is the browser's memory, and `mediaDevices` is what it knows about cameras. Everything in `more` is there for the page, too. */
  constructor({ stored = {}, mediaDevices, ...more } = {}) {
    const guest = this;
    class WebSocket {
      static OPEN = 1;
      readyState = 1;
      sent = [];
      constructor() { guest.line = this; }
      send(text) { this.sent.push(JSON.parse(text)); }
      close() {}
    }
    const performance = { now: () => this.#now };
    this.#page = openBrowser(PAGE, { stored, navigator: { languages: ['en'], mediaDevices }, WebSocket, performance, scrollTo() {}, createImageBitmap: async () => ({ close() {} }), ...more });
  }

  find(what) { return this.#page.document.querySelector(what); }
  sees(text) { return this.#page.main.textContent.includes(text); }
  get buttons() { return this.#page.main.querySelectorAll('button').map((button) => button.textContent.trim()); }
  get name() { return this.find('#name').getAttribute('value'); }
  /** What the round frame shows. */
  get portrait() { return atob(this.find('img')?.getAttribute('src').split(',')[1] ?? ''); }

  does(type, event) {
    this.#now += 1000;
    this.#page.fire(type, event);
  }
  taps(what) { this.does('click', { target: this.find(what) }); }
  tapsOn(text) { this.does('click', { target: this.#page.main.querySelectorAll('button').find((button) => button.textContent === text) }); }
  /** The phone is moved this hard, in m/s². */
  moves(force) { this.does('devicemotion', { accelerationIncludingGravity: { x: 0, y: force, z: 0 }, acceleration: null, timeStamp: this.#now }); }
  types(name) { this.does('input', { target: Object.assign(this.find('#name'), { value: name }) }); }
  /** Has taken a photo with the phone's own camera app. */
  async brings(photo) {
    this.does('change', { target: Object.assign(this.find('#file'), { files: [photo] }) });
    await soon();
  }
  joins() {
    this.does('submit', { preventDefault() {} });
    this.line?.onopen();
  }
  hears(message) { this.line.onmessage({ data: JSON.stringify(message) }); }
}
const [WITHOUT_PHOTO, WITH_PHOTO, WITHOUT_CAMERA] = ['🤳 📷 Take a photo', '📷 New photo', '🎨 Another face'].map((look) => [look, 'Join']);

test('the browser stores neither the name nor the photo, so every first screen starts from scratch', async () => {
  const key = '0123456789abcdef'.repeat(2);
  // This is what an older version of the page has stored.
  const stored = { frantics: JSON.stringify({ key, name: 'Anna', photo: 'data:image/jpeg;base64,b2xk', face: 7, playing: false, silent: true }) };
  const isStored = (playing) => assert.deepEqual(stored, { frantics: JSON.stringify({ key, playing, silent: true }) });
  let guest = new Guest({ stored });
  const startsFromScratch = () => {
    assert.deepEqual([guest.name, guest.buttons], ['', WITHOUT_PHOTO]);
    isStored(false);
  };
  const joinsAs = async (name) => {
    guest.types(name);
    await guest.brings('a photo');
    assert.deepEqual([guest.name, guest.portrait], [name, 'a photo']);
    isStored(false);
    guest.joins();
    isStored(true);
    const joined = [{ type: 'join', key, name, photo: btoa('a photo') }];
    assert.deepEqual(guest.line.sent, joined);
    return joined;
  };
  const losesRelay = () => {
    guest.line.onclose();
    guest.does('visibilitychange'); // the page tries again
    guest.line.onopen();
  };

  startsFromScratch();
  const joined = await joinsAs('Оленка');
  losesRelay();
  assert.deepEqual(guest.line.sent, joined, "the relay hasn't answered yet, so it may not know them");
  guest.hears({ type: 'view', view: { ...VIEW, screen: { name: 'connecting', trouble: null } } });
  losesRelay();
  assert.deepEqual(guest.line.sent, [{ type: 'back', key }]);

  guest.hears({ type: 'unknown' }); // another relay, so maybe it's another evening
  startsFromScratch();
  await joinsAs('Ben');
  guest.hears({ type: 'view', view: { ...VIEW, screen: { name: 'waiting' } } });
  for (let i = 0; i < 2; i++) guest.taps('#leave');
  assert.deepEqual(guest.line.sent.at(-1), { type: 'leave' });
  startsFromScratch();

  await joinsAs('Cleo');
  guest = new Guest({ stored }); // a reload
  guest.line.onopen();
  assert.deepEqual(guest.line.sent, [{ type: 'back', key }]);
  assert.equal(guest.sees('Cleo'), false);
  isStored(true);
  guest.hears({ type: 'unknown' });
  startsFromScratch();
});

test('nobody gets in without a photo, unless the browser finds no camera', async () => {
  const lists = (...kinds) => ({ enumerateDevices: async () => kinds.map((kind) => ({ kind, label: '' })) });
  const fails = { enumerateDevices: async () => { throw new Error('no list'); } };
  for (const mediaDevices of [lists('audioinput', 'videoinput'), fails, undefined]) { // in doubt, there's a camera
    const guest = new Guest({ mediaDevices });
    await soon();
    assert.deepEqual([guest.buttons, guest.portrait], [WITHOUT_PHOTO, '']);
    guest.types('Anna');
    let hasKeyboard = true;
    guest.find('#name').blur = () => { hasKeyboard = false; };
    guest.joins();
    assert.deepEqual([guest.line, guest.sees('Please take a photo first.'), hasKeyboard], [null, true, false], 'the button for the photo has to be in sight');
    await guest.brings('a photo');
    assert.deepEqual([guest.buttons, guest.sees('first')], [WITH_PHOTO, false]);
    guest.joins();
    assert.equal(atob(guest.line.sent[0].photo), 'a photo');
  }

  const guest = new Guest({ mediaDevices: lists('audioinput') });
  await soon();
  assert.deepEqual([guest.buttons, guest.sees("I can't find a camera")], [WITHOUT_CAMERA, true]);
  const { portrait } = guest;
  guest.taps('img');
  assert.match(guest.portrait, /^a drawing in /);
  assert.notEqual(guest.portrait, portrait);
  guest.joins();
  assert.deepEqual([guest.line, guest.sees('Please type a name')], [null, true]);
  guest.types('Ben');
  guest.joins();
  assert.equal(atob(guest.line.sent[0].photo), guest.portrait, 'the TV shows the same face');
});

test('the photo comes from the camera, or from the camera app if the page may not use it', async () => {
  let answer;
  const mediaDevices = { enumerateDevices: async () => [{ kind: 'videoinput' }], getUserMedia: async () => answer() };
  const allows = () => ({ getTracks: () => [] });
  const fails = (name) => () => { throw Object.assign(new Error(), { name }); };
  const wantsPhoto = async (guest, how) => {
    answer = how;
    guest.taps('#camera');
    await soon();
  };

  const guest = new Guest({ mediaDevices });
  guest.types('Anna');
  await wantsPhoto(guest, allows);
  assert.deepEqual(guest.buttons, ['Take the photo', 'Back']);
  guest.taps('#back');
  assert.deepEqual(guest.buttons, WITHOUT_PHOTO, 'going back is no way around it');
  await wantsPhoto(guest, allows);
  guest.find('video').onplaying();
  guest.taps('#take');
  assert.deepEqual([guest.name, guest.buttons, guest.portrait], ['Anna', WITH_PHOTO, 'a photo']);
  await wantsPhoto(guest, fails('NotFoundError')); // Somebody has unplugged the camera.
  assert.deepEqual([guest.buttons, guest.portrait], [WITHOUT_CAMERA, 'a photo']);
  guest.taps('#face');
  assert.match(guest.portrait, /^a drawing in /);

  const shy = new Guest({ mediaDevices });
  await wantsPhoto(shy, fails('NotAllowedError'));
  assert.deepEqual([shy.buttons, shy.sees('Tap again to open your camera app.')], [WITHOUT_PHOTO, true], "that doesn't get anybody a drawing");
  const file = shy.find('#file');
  let hasOpened = false;
  file.click = () => { hasOpened = true; };
  await wantsPhoto(shy, allows);
  assert.deepEqual([hasOpened, file.getAttribute('capture'), shy.sees('Tap again')], [true, 'user', false]);
  await shy.brings('a photo');
  assert.deepEqual([shy.buttons, shy.portrait], [WITH_PHOTO, 'a photo']);
});

test('shaking the phone opens the box, and goes on to change the look until the player likes it', async () => {
  let boxAgain;
  const guest = new Guest({ setTimeout: (callback, delay) => { if (delay === 5000) boxAgain = callback; } });
  guest.types('Anna');
  await guest.brings('a photo');
  guest.joins();
  const shows = (name, more) => guest.hears({ type: 'view', view: { ...VIEW, screen: { name }, ...more } });
  const sends = (action) => {
    const { length } = guest.line.sent;
    action();
    return guest.line.sent.slice(length).map(({ type }) => type);
  };
  const shake = () => guest.moves(30);

  shows('animal', { screen: { name: 'animal', animals: [] } });
  assert.deepEqual(sends(shake), []);
  shows('box');
  assert.ok(guest.sees('Shake your phone three times!'));
  assert.deepEqual(sends(() => guest.moves(9.81)), []);
  assert.deepEqual([sends(shake), guest.sees('Two more!')], [['shake'], true]);
  shows('box', { paused: true });
  assert.deepEqual([sends(shake), guest.sees('Two more!')], [[], true]);
  shows('box');
  assert.deepEqual([sends(() => guest.tapsOn('📦')), guest.sees('Once more!')], [['shake'], true], 'a tap does the same');
  assert.deepEqual([sends(shake), guest.sees('Here comes your Elk!')], [['shake'], true]);
  assert.deepEqual(sends(shake), ['shake'], 'maybe the console has missed one');
  boxAgain();
  assert.ok(guest.sees('Shake your phone three times!'));
  for (let i = 0; i < 3; i++) shake();

  shows('look');
  assert.ok(guest.sees('Shake your phone to give your Elk another look.'));
  for (let i = 0; i < 5; i++) assert.deepEqual(sends(shake), ['shake']);
  assert.deepEqual([sends(() => guest.tapsOn(guest.buttons[0])), sends(() => guest.tapsOn('I like it'))], [['shake'], ['keep']]);
  shows('box');
  assert.ok(guest.sees('Shake your phone three times!'), 'before the next game, it starts from scratch');
});

test('without a word about how the phone is moved, the page asks for taps', () => {
  const words = (name, canShake) => all(showScreen({ ...VIEW, screen: { name } }, { ...LOCAL, canShake })).filter((piece) => typeof piece === 'string').join(' ');
  assert.match(words('box', true), /Shake your phone three times!/);
  assert.match(words('box', false), /Hit it three times!/);
  assert.match(words('look', true), /Shake your phone/);
  assert.match(words('look', false), /Tap your Elk/);
});

/** The browser's field for the name, with the part that is selected. */
function field(value, selectionStart = value.length, selectionEnd = selectionStart) {
  return {
    value, maxLength: 16, selectionStart, selectionEnd,
    setRangeText(text, start, end, select) {
      assert.equal(select, 'end');
      this.value = this.value.slice(0, start) + text + this.value.slice(end);
      this.selectionStart = this.selectionEnd = start + text.length;
    },
  };
}

test('the page types the name itself on an iPhone, which would otherwise want to undo it when it is shaken', async () => {
  const after = (start, ...edits) => {
    for (const [inputType, data = null] of edits) assert.equal(edit(start, { inputType, data }), true, inputType);
    return [start.value, start.selectionStart];
  };
  const typed = (...letters) => letters.map((letter) => ['insertText', letter]);
  assert.deepEqual(after(field(''), ...typed('A', 'n', 'n', 'a')), ['Anna', 4]);
  assert.deepEqual(after(field('Ana', 1), ...typed('n')), ['Anna', 2], 'in the middle');
  assert.deepEqual(after(field('Anna', 1, 3), ...typed('x')), ['Axa', 2], 'in place of what is selected');
  assert.deepEqual(after(field('Anna', 1, 3), ['deleteContentBackward']), ['Aa', 1]);
  assert.deepEqual(after(field('Zoë'), ['deleteContentBackward']), ['Zo', 2]);
  assert.deepEqual(after(field('Zoe\u0308'), ['deleteContentBackward']), ['Zo', 2], 'also if the dots are a letter of their own');
  assert.deepEqual(after(field('Ben🦊'), ['deleteContentBackward']), ['Ben', 3]);
  assert.deepEqual(after(field('', 0), ['deleteContentBackward']), ['', 0]);
  assert.deepEqual(after(field('Anna', 0), ['deleteContentBackward']), ['Anna', 0]);
  assert.deepEqual(after(field('Anna Maria '), ['deleteWordBackward'], ['deleteWordBackward'], ['deleteWordBackward']), ['', 0]);
  assert.deepEqual(after(field('Anna Maria'), ['deleteWordBackward']), ['Anna ', 5]);
  assert.deepEqual(after(field('Anna Maria', 5), ['deleteSoftLineBackward']), ['Maria', 0]);
  assert.deepEqual(after(field('Anna'), ['insertFromPaste', ' and all of her friends']), ['Anna and all of ', 16]);
  assert.deepEqual(after(field('123456789012345'), ['insertText', '🦊']), ['123456789012345', 15], 'half an emoji would be no use');
  const long = field('𝒜𝓃𝓃𝒶'.repeat(4));
  assert.deepEqual(after(long, ['insertText', 'x']), [long.value, 32], 'already too long');
  for (const [inputType, data = null] of [['insertText'], ['deleteByCut'], ['insertReplacementText', 'Anne'], ['insertCompositionText', 'あ']]) {
    const start = field('Anna');
    assert.deepEqual([edit(start, { inputType, data }), start.value], [false, 'Anna'], inputType);
  }

  for (const isPhone of [true, false]) {
    const guest = new Guest({ CSS: { supports: (name) => isPhone && name === '-webkit-touch-callout' } });
    const input = Object.assign(guest.find('#name'), field(''));
    const types = (data, { target = input, cancelable = true, isComposing = false } = {}) => {
      let isPrevented = false;
      guest.does('beforeinput', { target, cancelable, isComposing, inputType: 'insertText', data, preventDefault() { isPrevented = true; } });
      return isPrevented;
    };
    assert.deepEqual([...'Ole'].map((letter) => types(letter)), Array(3).fill(isPhone));
    assert.deepEqual([types('x', { cancelable: false }), types('x', { isComposing: true }), types('x', { target: guest.find('#file') })], [false, false, false]);
    assert.equal(input.value, isPhone ? 'Ole' : '');
    if (!isPhone) continue;
    await guest.brings('a photo');
    guest.joins();
    assert.equal(guest.line.sent[0].name, 'Ole');
  }
});

test('some buttons only count once they have been held for as long as in the app', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const listeners = {};
  let isFilling = false;
  const body = { toggleAttribute: (name, isThere) => { if (name === 'data-holding') isFilling = isThere; } };
  globalThis.document = { body, addEventListener: (name, listener) => { listeners[name] = listener; } };
  t.after(() => { delete globalThis.document; });
  const held = [];
  watchHolds((button) => held.push(button.name));
  const button = { name: 'skip', isConnected: true };
  const [onButton, elsewhere] = [button, null].map((found) => ({ target: { closest: (what) => (what === '[data-hold]' ? found : null) } }));
  const wait = (time) => t.mock.timers.tick(time);

  listeners.pointerdown(onButton);
  wait(1499);
  assert.deepEqual([held, isFilling], [[], true]);
  wait(1);
  assert.deepEqual(held, ['skip']);
  wait(5000);
  assert.deepEqual(held, ['skip'], 'only once per touch');
  for (const end of [() => listeners.pointerup(), () => listeners.pointercancel(), () => listeners.pointerdown(elsewhere), () => { button.isConnected = false; }]) {
    listeners.pointerdown(onButton);
    wait(1000);
    end();
    assert.equal(isFilling, !button.isConnected);
    wait(5000);
    assert.deepEqual(held, ['skip'], 'too short, or another screen has come');
  }
  const [, seconds] = /\[data-holding\] \[data-hold\] \{[^}]*transition: background-size ([\d.]+)s linear;/.exec(buildPage());
  assert.equal(Number(seconds), 1.5, 'the button is full at the same moment');
});

test('the screen stays on while somebody plays', async () => {
  const listeners = {};
  const locks = [];
  const soon = () => new Promise(setImmediate);
  globalThis.document = { hidden: false, addEventListener: (name, listener) => { listeners[name] = listener; } };
  navigator.wakeLock = {
    async request() {
      const lock = { released: false, release: async () => { lock.released = true; } };
      locks.push(lock);
      return lock;
    },
  };
  try {
    const awake = new Awake();
    listeners.click();
    assert.equal(locks.length, 0, 'nobody plays yet');
    awake.set(true);
    await soon();
    listeners.click();
    await soon();
    assert.equal(locks.length, 1, 'one lock is enough');

    // The browser ends it when the player locks the phone or looks at another page.
    locks[0].released = document.hidden = true;
    listeners.visibilitychange();
    await soon();
    assert.equal(locks.length, 1);
    document.hidden = false;
    listeners.visibilitychange();
    await soon();
    assert.equal(locks.length, 2, 'the player is back');

    awake.set(false);
    await soon();
    assert.equal(locks[1].released, true);

    // Without HTTPS, browsers don't have this at all.
    delete navigator.wakeLock;
    awake.set(true);
  } finally {
    delete globalThis.document;
    delete navigator.wakeLock;
  }
});

/** A web server with these files, by their path. Each one is a status, headers and a text. */
async function openWebServer(t) {
  const site = { files: {}, address: '', stop };
  const server = createServer(({ url }, response) => {
    const [status, headers = {}, text = ''] = site.files[url] ?? [404];
    response.writeHead(status, headers).end(text);
  });
  function stop() {
    server.close();
    server.closeAllConnections();
  }
  t.after(stop);
  await once(server.listen(0, '127.0.0.1'), 'listening');
  site.address = `http://127.0.0.1:${server.address().port}`;
  return site;
}
const OURS = '<html data-version="1"><body><script>play()</script></body></html>';
const SCRIPT = { 'content-type': 'text/javascript; charset=utf-8' };
const RIGHT_KEEPER = [200, SCRIPT, buildKeeper()];

test('finds the right page and its exact address, whatever the web server does with folders', async (t) => {
  const site = await openWebServer(t);
  const page = [200, {}, OURS];
  const sites = [
    // [what the host types, where the page really is, and the files]
    ['/', '/', { '/': page, '/keeper.js': RIGHT_KEEPER }],
    ['/party.html', '/party.html', { '/party.html': page, '/keeper.js': RIGHT_KEEPER }],
    ['/games/party/', '/games/party/', { '/games/party/': page, '/games/party/keeper.js': RIGHT_KEEPER }],
    // Most web servers lead to the address with the slash. Others have the page at both, or only at this one.
    ['/party', '/party/', { '/party': [301, { location: '/party/' }], '/party/': page, '/party/keeper.js': RIGHT_KEEPER }],
    ['/party', '/party/', { '/party': page, '/party/': page, '/party/keeper.js': RIGHT_KEEPER }],
    ['/party', '/party/', { '/party/': page, '/party/keeper.js': RIGHT_KEEPER }],
    // Many also lead from one name to another, or from HTTP to HTTPS.
    ['/old', '/new/', { '/old': [302, { location: '/new' }], '/new': page, '/new/': page, '/new/keeper.js': RIGHT_KEEPER }],
  ];
  for (const [typed, exact, files] of sites) {
    site.files = files;
    const address = site.address + exact;
    assert.deepEqual(await checkPage(site.address + typed, OURS), { isRight: true, address, text: `${address} has the right page.` });
  }
});

test("says what's wrong with the page on the web server", async (t) => {
  const site = await openWebServer(t);
  const address = `${site.address}/party/`;
  const say = async (page, keeper = RIGHT_KEEPER) => {
    site.files = { '/party/': page, '/party/keeper.js': keeper };
    const finding = await checkPage(address, OURS);
    assert.deepEqual([finding.isRight, finding.address], [finding.text === `${address} has the right page.`, address], finding.text);
    return finding.text.replace(address, 'It');
  };
  const withRules = (rules) => say([200, rules, OURS]);
  assert.equal(await withRules({ 'content-security-policy': "frame-ancestors 'none'", 'permissions-policy': 'geolocation=()' }), 'It has the right page.');
  assert.match(await withRules({ 'content-security-policy': "default-src 'self'", 'permissions-policy': 'gyroscope=()' }), /may block a part of it: content-security-policy and permissions-policy\.$/);
  for (const part of ['camera', 'microphone']) assert.match(await withRules({ 'permissions-policy': `${part}=()` }), /may block a part of it: permissions-policy\.$/);
  assert.match(await withRules({ 'content-security-policy': "worker-src 'none'" }), /may block a part of it: content-security-policy\.$/);
  for (const keeper of [[404], [200, SCRIPT, 'an old one'], [200, { 'content-type': 'text/plain' }, buildKeeper()]]) {
    assert.match(await say([200, {}, OURS], keeper), /^It has the right page, but keeper\.js next to it is missing or old\. .* copy both files in dist\/ to the web server\.$/);
  }
  assert.match(await say([200, {}, OURS.replace('</body>', '<script src="https://example.com/count.js"></script></body>')]), /^It has the right page, but something changes it on the way/);
  assert.match(await say([200, {}, '<html data-version="2"><body><script>play(2)</script></body></html>']), /^It has the page of another version than this relay\. Run/);
  assert.match(await say([200, {}, '<h1>Welcome</h1>']), /^It has some other page\. Is ours in a folder there\?/);
  assert.equal(await say([502, {}, 'oops']), "It doesn't work: the web server answers with the error 502.");

  // The address without a slash has the same problem, and that's the one to talk about.
  site.files = { '/party': [200, {}, OURS], '/party/': [200, {}, OURS] };
  const typed = `${site.address}/party`;
  const { isRight, address: known, text } = await checkPage(typed, OURS);
  assert.deepEqual([isRight, known, text.startsWith(`${typed} has the right page, but keeper.js`)], [false, typed, true]);
  site.stop();
  assert.match(await say([200, {}, OURS]), /^I can't open It from this computer: \S/);
});

test('the public page only has to be of the same version, and each version has its own folder', async (t) => {
  assert.equal(publicPage('https://example.com/party/'), `https://example.com/party/${version()}/`);
  assert.match(publicPage(), new RegExp(`^https://[^/]+\\.github\\.io/[\\w.-]+/${version()}/$`), 'from package.json');

  const site = await openWebServer(t);
  const address = publicPage(`${site.address}/party/`);
  const say = async (...answer) => {
    site.files = { [new URL(address).pathname]: answer };
    const { isRight, address: known, text } = await checkPublicPage(address);
    assert.deepEqual([known, isRight], [address, text === `${address} has the right page.`], text);
    return text.replace(address, 'It');
  };
  assert.equal(await say(200, {}, buildPage()), 'It has the right page.');
  assert.equal(await say(200, {}, buildPage().replace('</body>', '<!-- a newer one --></body>')), 'It has the right page.');
  assert.match(await say(404, {}, buildPage()), /^There's no page for this version of the project at It\. .*docs\/hosting\.md\.$/);
  assert.equal(await say(503), "It doesn't work: the web server answers with the error 503.");
  for (const other of ['<h1>Welcome to this hotel</h1>', buildPage().replace(` data-version="${version()}"`, ' data-version="1"')]) {
    assert.match(await say(200, {}, other), /^It has some other page\. Does this network want you to log in first\?$/);
  }
  site.stop();
  assert.match(await say(200, {}, buildPage()), /^I can't open It from this computer: \S/);
});
