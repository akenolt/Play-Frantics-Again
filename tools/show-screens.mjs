// Shows all screens of the phones' page side by side, to proofread a language and to see if its words fit. If something is cut off or a
// button is outside, the screen gets a red frame.
//
// Usage, from the project folder:
//   node tools/show-screens.mjs [width] [height]
//
// Open the address that it prints, and choose a language there. Without a size, the screens are as big as on an iPhone SE.

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { LEVELS } from '../protocol/tables.ts';
import { ITEMS } from '../relay/items.ts';
import { buildPage } from '../relay/page.ts';
import { GAMES, LOCAL, RUNNERS, SCREENS, VIEW } from '../tests/screens.mjs';
import { languageSwitch, TEXTS } from '../web/language.ts';
import { showCamera, showElsewhere, showHeader, showJoin, showOutdated, showScreen, showUninvited } from '../web/screens.ts';

const [width = 375, height = 553] = process.argv.slice(2).map(Number);
const PORTRAIT = `data:image/jpeg;base64,${readFileSync(new URL('robot.jpg', import.meta.url), 'base64')}`;
const NAMES = [...new Set([...Object.values(ITEMS), 'Surprise'])];
const tiltOf = (game) => LEVELS.find(({ title }) => title === game)?.tilt ?? null;

/** Each screen's name, header and main part. */
function* screensIn(language) {
  const texts = TEXTS[language];
  const globe = languageSwitch(language);
  const show = (screen, { tilt = screen.tilt ?? tiltOf(screen.game), ...local } = {}) => {
    const view = { ...VIEW, screen, tilt };
    return [screen.name, showHeader(view, false, true, texts), showScreen(view, { ...LOCAL, texts, ...local })];
  };
  for (const problem of [null, ...Object.keys(texts.join.problems)]) yield ['join', [], [globe, ...showJoin('Anna', null, true, problem, texts)]];
  for (const hasCamera of [true, false]) yield ['join', [], [globe, ...showJoin('Anna', PORTRAIT, hasCamera, null, texts)]];
  yield ['camera', [], showCamera(true, texts)];
  yield ['uninvited', [], [globe, ...showUninvited(texts)]];
  yield ['outdated', [], [globe, ...showOutdated(texts)]];
  yield ['elsewhere', [], showElsewhere(texts)];
  yield show({ name: 'connecting', trouble: null }, { portrait: PORTRAIT });
  for (const [screen] of SCREENS) yield show(screen);
  for (const shakes of [1, 2, 3]) yield show({ name: 'box' }, { shakes });
  for (const name of ['box', 'look']) yield show({ name }, { canShake: true });
  for (const local of [{ isStill: true, isSteady: true }, { needsStick: true }]) yield show({ name: 'calibrate', tilt: 'all' }, local);
  for (const item of [0, 1]) yield show({ name: 'give', runners: RUNNERS, me: 'b' }, { item });
  for (const game of GAMES) {
    const { help, button, mission } = TEXTS.en.games[game] ?? {};
    yield show(help ? { name: 'ready', game } : { name: 'watch', game, missing: false });
    if (button) yield show({ name: 'play', game, button: 'free' });
    if (button && tiltOf(game)) yield show({ name: 'play', game, button: 'free' }, { needsStick: true });
    if (mission) yield show({ name: 'mission', task: 'special', game, target: null });
  }
  for (let i = 0; i < NAMES.length; i += 3) yield show({ name: 'auction', items: NAMES.slice(i, i + 3), money: 132 }, { item: 0, coins: 21 + i });
}

const escaped = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
/** What `patch` in web/pieces.ts does, but as HTML. */
const write = (piece) => (typeof piece === 'string' ? escaped(piece)
  : `<${piece.tag}${Object.entries(piece.attributes).map(([name, value]) => ` ${name}="${escaped(value)}"`).join('')}>${piece.pieces.map(write).join('')}</${piece.tag}>`);

const page = buildPage().replace(/<script.*?<\/script>/s, '');
const fill = ([name, header, main], language) => page.replace('lang="en"', `lang="${language}"`).replace('<body', `<body data-screen="${name}"`)
  .replace(/(<header[^>]*>).*?(?=<\/header>)/s, (_, start) => start + header.map(write).join('')).replace(/(<main[^>]*>).*?(?=<\/main>)/s, (_, start) => start + main.map(write).join(''));

/** This one runs in the browser. */
function check(frame) {
  const { document, getComputedStyle, innerWidth, innerHeight } = frame.contentWindow;
  const isCut = (element) => element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX === 'hidden';
  const isOutside = (button) => { const { left, right, bottom } = button.getBoundingClientRect(); return left < 0 || right > innerWidth || bottom > innerHeight; };
  frame.className = [...document.querySelectorAll('main *')].some(isCut) || [...document.querySelectorAll('main button')].some(isOutside) ? 'bad' : 'good';
}
const overview = (language) => `<!doctype html><html lang="${language}"><meta charset="utf-8"><title>All screens</title>
<style>body { font: 18px system-ui; } a { margin-right: 1em; } iframe { margin: 4px; border: 4px solid #999; } .bad { border-color: red; }</style>
<p>${Object.entries(TEXTS).map(([code, { name }]) => `<a href="/${code}">${name}</a>`).join('')}</p>
<script>${check}</script>
${[...screensIn(language)].map((_, i) => `<iframe src="/${language}/${i}" width="${width}" height="${height}" onload="check(this)"></iframe>`).join('\n')}`;

const server = createServer(({ url }, response) => {
  const [, language, number] = url.split('/');
  if (!Object.hasOwn(TEXTS, language)) return response.writeHead(302, { location: '/en' }).end();
  const screen = number && [...screensIn(language)][Number(number)];
  response.setHeader('content-type', 'text/html; charset=utf-8').end(screen ? fill(screen, language) : overview(language));
});
server.listen(0, '127.0.0.1', () => console.log(`Open http://localhost:${server.address().port}/en in a browser on this computer. Press Ctrl+C to stop.`));
