// Every screen that the relay can name, for the tests of the page and of its languages, and for tools/show-screens.mjs.

import { LEVELS } from '../protocol/tables.ts';
import { spotsOnFloor } from '../relay/floors.ts';
import { TEXTS } from '../web/language.ts';

/** The levels that a phone can name. For the avatar screen, the page has screens of its own. */
export const GAMES = LEVELS.filter(({ name }) => name !== 'Cust').map(({ title }) => title);

const ANIMALS = [{ number: 0, name: 'Chicken', state: 'mine' }, { number: 1, name: 'Elephant', state: 'taken' }, { number: 2, name: 'Elk', state: 'free' }];
export const RUNNERS = [{ id: 'a', name: 'Anna', animal: 'Elk' }, { id: 'b', name: '<b>Ben', animal: 'Rhino' }];
/** Each one comes with the messages that its buttons send. */
export const SCREENS = [
  [{ name: 'connecting', trouble: null }],
  [{ name: 'connecting', trouble: 'no answer' }],
  [{ name: 'connecting', trouble: 'lost' }],
  [{ name: 'connecting', trouble: 'no room' }],
  [{ name: 'animal', animals: ANIMALS }, { type: 'animal', animal: 2 }, { type: 'confirm' }],
  [{ name: 'box' }, { type: 'shake' }],
  [{ name: 'look' }, { type: 'shake' }, { type: 'keep' }],
  [{ name: 'waiting' }],
  [{ name: 'start', players: RUNNERS }, { type: 'start' }],
  [{ name: 'ready', game: 'Friendless Runner' }, { type: 'ready' }],
  [{ name: 'ready', game: 'Something else' }, { type: 'ready' }],
  [{ name: 'ready', game: null }, { type: 'ready' }],
  [{ name: 'skip' }, { type: 'ready' }],
  [{ name: 'watch', game: null, missing: false }],
  [{ name: 'watch', game: 'Something else', missing: true }],
  [{ name: 'swipe' }],
  ...['free', 'blocked', null].map((button) => [{ name: 'play', game: 'Kings of the Hill', button }]),
  [{ name: 'play', game: 'Something else', button: 'free' }],
  ...['cannon', 'chair'].flatMap((kind) => [true, false].map((ready) => [{ name: 'launcher', kind, ready }])),
  [{ name: 'calibrate', tilt: 'sideways' }],
  [{ name: 'calibrate', tilt: 'all' }],
  [{ name: 'auction', items: ['Crown', 'Surprise'], money: 5 }, { type: 'bid', coins: 0, item: 0 }],
  [{ name: 'auction', items: ['Crown', 'Surprise'], money: 0 }, { type: 'bid', coins: 0, item: 0 }],
  [{ name: 'call' }, { type: 'ready' }],
  ...['help', 'hinder', 'coins', 'third', 'special'].map((task) => [{ name: 'mission', task, game: 'Trappy Fields', target: RUNNERS[1] }, { type: 'ready' }]),
  ...['help', 'special'].map((task) => [{ name: 'mission', task, game: null, target: null }, { type: 'ready' }]),
  ...[0, 1, 2].map((count) => [{ name: 'crowns', count }]),
  [{ name: 'play', game: "Backstabbers' Dilemma", button: 'free' }],
  [{ name: 'countdown', seconds: 3 }],
  [{ name: 'sabotage', weapon: 'Freeze', runners: RUNNERS }, { type: 'sabotage', victim: 'a' }, { type: 'sabotage', victim: 'b' }],
  [{ name: 'give', runners: RUNNERS, me: 'b' }, ...['a', 'b'].map((to) => ({ type: 'give', to, sure: false }))],
  ...['bomb', 'spring'].map((kind) => [{ name: 'trap', kind, map: 'field', rows: [['wall', 'goal', 'free'], ['wall', 'start', 'spikes']] }]),
  ...[1, 2, 3].map((round) => [{ name: 'trap', kind: 'spring', map: 'floor', rows: spotsOnFloor(round) }]),
  ...[1, 2, 3, 4, 255].map((place) => [{ name: 'finish', place }]),
  ...['round', 'game', 'auction'].flatMap((of) => [true, false].map((won) => [{ name: 'result', of, won }])),
];
export const VIEW = { name: 'Anna', animal: 'Elk', coins: 3, paused: false, tilt: null };
export const LOCAL = { texts: TEXTS.en, since: 0.5, shakes: 0, item: null, coins: 0, canShake: false, needsStick: false, isStill: false, isSteady: false, portrait: null, photos: new Map() };
/** What the player does while a screen is up, and how the console wants to know the tilt. */
export const SITUATIONS = [{}, { tilt: 'sideways' }, { tilt: 'all', needsStick: true }, { isStill: true }, { isStill: true, isSteady: true }, { canShake: true }];

/** The pieces and everything inside them. */
export const all = (pieces) => pieces.flatMap((piece) => [piece, ...(piece.pieces ? all(piece.pieces) : [])]);
