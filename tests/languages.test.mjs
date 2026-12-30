// What our pages say in each language, and which language they choose.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ANIMALS } from '../protocol/animals.ts';
import { ITEMS } from '../relay/items.ts';
import { buildBoard, buildPage } from '../relay/page.ts';
import { showBoard, showGone } from '../web/board-screens.ts';
import { languageSwitch, TEXTS } from '../web/language.ts';
import { showCamera, showElsewhere, showHeader, showJoin, showOutdated, showScreen, showUninvited } from '../web/screens.ts';
import { openBrowser } from './browser.mjs';
import { Party } from './party.mjs';
import { all, GAMES, LOCAL, SCREENS, SITUATIONS, VIEW } from './screens.mjs';

const { en, ...OTHERS } = TEXTS;
/** Which letters a language has, apart from a few names. A new language needs a line here. */
const LETTERS = {
  uk: /^[абвгґдеєжзиіїйклмнопрстуфхцчшщьюя’]*$/iu,
  ru: /^[абвгдеёжзийклмнопрстуфхцчшщъыьэюя]*$/iu,
};
const NAMES = /Wi-Fi|QR|Frantics|Sony|Anna|<b>Ben|Something else|http:\S+/g;

test('all languages have the same texts', () => {
  const outline = (texts) => Object.entries(texts).flatMap(([name, text]) => (typeof text === 'object' ? outline(text).map((inner) => `${name}.${inner}`) : [`${name}: ${typeof text}`]));
  const { games, ...texts } = en;
  assert.deepEqual(Object.keys(games).filter((game) => !GAMES.includes(game)), [], 'the relay has no other names');
  for (const [code, { games: theirGames, ...theirTexts }] of Object.entries(OTHERS)) {
    assert.deepEqual(outline(theirTexts), outline(texts), code);
    assert.deepEqual(Object.keys(theirGames).toSorted(), GAMES.toSorted(), code);
    for (const game of GAMES) assert.deepEqual(outline(theirGames[game]), ['name: string', ...outline(games[game] ?? {})], `${code}: ${game}`);
  }
});

test('each name that comes from the relay is translated, and a new one stays as it is', () => {
  const items = [...Object.values(ITEMS), 'Surprise'];
  for (const [code, { itemName, animalName }] of Object.entries(OTHERS)) {
    assert.deepEqual([items.filter((item) => itemName(item) === item), ANIMALS.filter((animal) => animalName(animal) === animal)], [[], []], code);
    assert.equal(new Set(ANIMALS.map(animalName)).size, ANIMALS.length, code);
    for (const item of items) assert.doesNotMatch(itemName(item), /[\p{L}’]{10}/u, 'three of them have to fit side by side');
    assert.deepEqual([itemName('Teapot'), animalName('Unicorn')], ['Teapot', 'Unicorn']);
  }
});

/** Every text that people can see or hear, on all pages. */
function* everything(texts) {
  const words = function* (pieces) {
    for (const piece of all(pieces)) yield* typeof piece === 'string' ? [piece] : ['alt', 'aria-label'].flatMap((name) => piece.attributes[name] || []);
  };
  const hold = (chosen) => ({ ...LOCAL, texts, item: chosen, coins: chosen ?? 0, shakes: chosen ?? 0, portrait: 'data:,me' });
  const more = GAMES.flatMap((game) => [
    { name: 'ready', game }, { name: 'watch', game, missing: false }, { name: 'play', game, button: 'free' }, { name: 'mission', task: 'special', game, target: null },
  ]);
  for (const screen of [...SCREENS.map(([screen]) => screen), ...more]) {
    for (const { tilt = null, ...local } of SITUATIONS) {
      for (const [chosen, animal] of [[null, 'Elk'], [0, 'Swine'], [1, null], [3, 'Rhino']]) yield* words(showScreen({ ...VIEW, screen, tilt, animal, paused: chosen === 0 }, { ...hold(chosen), ...local }));
    }
  }
  yield* words([[true, true], [false, false]].flatMap((how) => showHeader(VIEW, ...how, texts)));
  const looks = [[null, true], ['data:,me', true], ['data:,me', false]]; // no photo yet, with a photo, and without a camera
  yield* words([null, ...Object.keys(texts.join.problems)].flatMap((problem) => looks.flatMap((look) => showJoin('Anna', ...look, problem, texts))));
  yield* words([showCamera(true, texts), ...[showUninvited, showOutdated, showElsewhere].map((show) => show(texts))].flat());

  const guests = Object.keys(texts.laptop.states).map((state) => ({ name: 'Anna', animal: 'Elk', photo: '', state }));
  const board = { relay: '', isDemo: false, console: 'http:x', code: 'data:,code', address: 'http:y', moved: true, guests, problem: null };
  const waiting = [{}, { console: null }, { isDemo: true }].map((more) => ({ ...board, code: null, ...more }));
  yield* words([board, { ...board, guests: [] }, ...waiting].flatMap((what) => showBoard(what, texts)));
  yield* words(showGone(texts));
  yield* [texts.tab, texts.laptop.tab, texts.language, texts.oldBrowser, texts.unreachable];
}

test('no text is broken, or has something of another language in it', () => {
  assert.deepEqual(Object.keys(LETTERS), Object.keys(OTHERS));
  for (const [code, texts] of Object.entries(TEXTS)) {
    for (const text of everything(texts)) {
      assert.doesNotMatch(text, /undefined|null|NaN|object|=>| {2}|^ | $/, code);
      const letters = text.replace(NAMES, '').replace(/[^\p{L}’']/gu, '');
      if (code in LETTERS) assert.match(letters, LETTERS[code], `${code}: ${text}`);
    }
  }
});

test('coins have the right form after each number', () => {
  const bids = (code, ...counts) => counts.map((count) => TEXTS[code].auction.bid(count));
  assert.deepEqual(bids('en', 0, 1, 2), ['Bid 0 coins', 'Bid 1 coin', 'Bid 2 coins']);
  assert.deepEqual(bids('uk', 0, 1, 2, 4, 5, 11, 12, 21, 22, 25), ['0 монет', '1 монету', '2 монети', '4 монети', '5 монет', '11 монет', '12 монет', '21 монету', '22 монети', '25 монет'].map((coins) => `Поставити ${coins}`));
  assert.deepEqual(bids('ru', 0, 1, 2, 4, 5, 11, 12, 21, 22, 25), ['0 монет', '1 монету', '2 монеты', '4 монеты', '5 монет', '11 монет', '12 монет', '21 монету', '22 монеты', '25 монет'].map((coins) => `Поставить ${coins}`));
  assert.deepEqual([TEXTS.uk, TEXTS.ru].map(({ coins }) => coins(1)), ['1 монета', '1 монета']);
});

test('a page speaks the first language of the browser that we have, until somebody chooses another one', () => {
  const fetch = async () => { throw new Error('no answer'); };
  const pages = [
    [buildPage(), ({ tab, join }) => [tab, join.title, 1]],

    [buildBoard(), ({ laptop }) => [laptop.tab, undefined, 0]], // it shows nothing before the relay answers, see tests/board.test.mjs
  ];
  for (const [page, expected] of pages) {
    const visit = (languages, stored) => {
      const { document, main, choose } = openBrowser(page, { languages, stored, fetch });
      const speaks = () => {
        const { documentElement: { lang }, title } = document;
        assert.deepEqual([title, main.querySelector('h1')?.textContent, main.querySelectorAll('select').length], expected(TEXTS[lang]));
        return lang;
      };
      return { speaks, choose };
    };
    for (const [languages, language] of [[['uk-UA', 'en-US'], 'uk'], [['de-DE', 'RU', 'uk'], 'ru'], [['en-GB', 'uk'], 'en'], [['de', 'fr-FR'], 'en'], [[], 'en'], [['constructor'], 'en']]) {
      assert.equal(visit(languages).speaks(), language, languages.join());
    }

    const stored = {};
    const { speaks, choose } = visit(['uk'], stored);
    const MEMORY = 'frantics-language';
    assert.equal(stored[MEMORY], undefined, 'it only stores what somebody has chosen');
    choose('ru');
    assert.deepEqual([speaks(), stored[MEMORY], visit(['uk'], stored).speaks()], ['ru', 'ru', 'ru']);
    choose('Klingon');
    assert.deepEqual([speaks(), stored[MEMORY], visit(['uk'], { [MEMORY]: 'Klingon' }).speaks()], ['ru', 'ru', 'uk']);
    assert.ok(Object.keys(stored).every((name) => name.startsWith('frantics')), 'other pages from the same web server share this memory');

    const strict = visit(['uk'], new Proxy({}, { get() { throw new Error('no storage'); }, set() { throw new Error('no storage'); } }));
    strict.choose('en');
    assert.equal(strict.speaks(), 'en', 'a browser that stores nothing can still change it');
  }
});

test('names in Cyrillic get to the console and to the other phones as they are', () => {
  const party = new Party();
  const names = ['Ґалаґан Її Є', 'Ёжик Ъыэ', 'Соломія’'];
  const phones = names.map((name, i) => party.phone(name, { key: String(i).repeat(24) }));
  party.runUntil(() => phones.every((phone) => phone.view?.screen.name === 'start'));
  for (const players of [[...party.console.seats.values()], phones[0].view.screen.players]) assert.deepEqual(players.map(({ name }) => name).toSorted(), names.toSorted());
});

test('the list has each language under its own name, and an old browser gets a text in all of them', () => {
  const [, select] = languageSwitch('uk').pieces;
  assert.equal(select.attributes['aria-label'], 'Мова');
  assert.deepEqual(select.pieces.map(({ attributes: { value, selected }, pieces }) => [value, ...pieces, selected]), [['en', 'English', undefined], ['uk', 'Українська', ''], ['ru', 'Русский', undefined]]);
  for (const page of [buildPage(), buildBoard()]) {
    const [, fallback] = /<main[^>]*>(.*?)<\/main>/s.exec(page);
    assert.deepEqual([...fallback.matchAll(/<p lang="(..)">([^<]+)<\/p>/g)].map(([, code, text]) => [code, text]), Object.entries(TEXTS).map(([code, { oldBrowser }]) => [code, oldBrowser]));
  }
});

test('the tool for proofreading shows the screens in each language', async (t) => {
  const tool = spawn(process.execPath, [fileURLToPath(new URL('../tools/show-screens.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => tool.kill());
  const [line] = await once(tool.stdout, 'data');
  const [address] = /http:\S+(?=\/en )/.exec(line);
  const read = async (path) => (await fetch(address + path)).text();
  for (const [code, { join, auction }] of Object.entries(TEXTS)) {
    const frames = [...(await read(`/${code}`)).matchAll(/<iframe src="([^"]+)"/g)].map(([, path]) => path);
    assert.ok(frames.length > SCREENS.length);
    const [first, last] = await Promise.all([frames[0], frames.at(-1)].map(read));
    assert.ok(first.includes(`<h1>${join.title}</h1>`) && last.includes(`<h1>${auction.title}</h1>`), code);
  }
  assert.ok((await read('/')).includes('<html lang="en">'), 'everything else leads there');
});
