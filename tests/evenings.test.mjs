// Plays whole evenings with a real PS5 again, from what tools/keep-evening.mjs has kept of the recordings. The fake console says what the
// PS5 said, at the same times, and the phone does what the player did. The relay has to tell the console the same as on that evening. Only
// one thing is new: since 2026-12-29, players also say when they like the look of their character, but the console doesn't hear that.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { playerId } from '../relay/player-id.ts';
import { Party } from './party.mjs';

const FOLDER = new URL('evenings/', import.meta.url);
/** The app's unit for swipes: the width of the screen counts as this much. */
const SCREEN_WIDTH = 1125;
const PHOTO = Uint8Array.of(1);
/** The recorded times are those at the relay. A message from the phone takes this many seconds to get there. */
const WAY = 0.01;

/** What the player did to make the relay send a message. The relay sends the other ones by itself. */
const ACTIONS = {
  PickAnimal: ({ animal }) => ({ type: 'animal', animal }),
  PhotoAndName: () => ({ type: 'confirm' }),
  Shake: () => ({ type: 'shake' }),
  StartGame: () => ({ type: 'start' }),
  ...Object.fromEntries(['ReadyButton', 'WalkOn', 'CallAnswered', 'FoxFinished'].map((name) => [name, () => ({ type: 'ready' })])),
  HeldSteady: () => ({ type: 'steady' }),
  Press: (_, { clock }) => ({ type: 'button', down: true, at: clock }),
  Release: (_, { clock }) => ({ type: 'button', down: false, at: clock }),
  Swipe: ({ movement: { x, y } }, { clock }) => ({ type: 'swipe', x: x / SCREEN_WIDTH, y: y / SCREEN_WIDTH, at: clock }),
  Launcher: ({ pull }, { clock }) => ({ type: 'launch', ...pull, shoot: true, at: clock }),
  Bid: ({ coins, item }) => ({ type: 'bid', coins, item }),
  HideTrap: ({ x, y }, { view: { screen: { rows } } }) => ({ type: 'trap', row: rows.length - 1 - y, column: x }),
  Sabotage: ({ victim }) => ({ type: 'sabotage', victim }),
};

/** Takes the place of the game in the fake console. It only listens, and says what the PS5 said. */
class RecordedGame {
  heard = [];
  runners;
  #stage;
  #lines;

  constructor(stage, id, lines) {
    this.#stage = stage;
    this.#lines = [...lines];
    this.runners = [{ id, animal: -1, photo: PHOTO, name: '?', link: null }];
    stage.seats.set(id, this.runners[0]);
  }

  /** When the evening began. */
  get start() {
    return this.#stage.log[0]?.now;
  }

  receive(_, { name, level, values }) {
    if (name !== 'Tilt') this.heard.push([(this.#stage.log.at(-1).now - this.start) / 1000, level ? `${level.name}.${name}` : name, values]);
  }

  tick(now) {
    while (this.#lines.length > 0 && now >= this.start + this.#lines[0][0] * 1000) {
      const [, , title, values] = this.#lines.shift();
      const [name, level] = title.split('.').reverse();
      this.#stage.send(this.runners[0], name, values, level);
    }
  }
}

for (const file of readdirSync(FOLDER)) {
  test(`the relay plays the evening of ${file.slice(0, 10)} again`, () => {
    const party = new Party({ referee: null });
    const phone = party.phone('PERSON');
    phone.busy = false;
    const id = playerId('key-of-PERSON'.padEnd(24, '-'));
    /** How the player is doing, for the list on the relay's own screen. Each state is there only once in a row. */
    const states = [];
    const receive = phone.receive.bind(phone);
    phone.receive = (message) => {
      receive(message);
      if (phone.view.screen.name === 'look') phone.send({ type: 'keep' });
      const [{ state }] = party.room.guests;
      if (state !== states.at(-1)) states.push(state);
    };
    const evening = readFileSync(new URL(file, FOLDER), 'utf8').trim().split('\n').map((line) => JSON.parse(line, (key, value) => {
      if (value === 'PERSON') return id;
      if (typeof value === 'string' && value.startsWith('0x')) return new Uint8Array(Buffer.from(value.slice(2), 'hex'));
      if (key === 'photo') return PHOTO; // big ones would come late a second time
      return value?.id && value.photo ? { ...value, name: '?', game: '', session: '' } : value;
    }));
    const { console: other = [], phone: own } = Object.groupBy(evening, ([, from]) => from);
    // The fake console greets the player itself.
    const game = party.console.game = new RecordedGame(party.console, id, other.slice(other.findIndex(([, , name]) => name === 'SceneList') + 1));
    party.runUntil(() => game.start !== undefined);

    for (const [time, , title, values] of own) {
      party.run(time - WAY - (party.now - game.start) / 1000);
      assert.ok(!phone.view?.screen.missing, `the page knows what to show at ${time} s`);
      const action = ACTIONS[title.split('.').at(-1)];
      if (action) phone.send(action(values, phone));
    }
    party.run(1);
    assert.deepEqual(states, ['joining', 'animal', 'box', 'look', 'ready', 'in'], 'also while the player waits for the others in a game');

    const comparable = ([title, { weapon, name, photo, ...values }]) => [title, values]; // the relay picks the sabotage at random
    assert.deepEqual(game.heard.map(([, ...message]) => comparable(message)), own.slice(2).map(([, , ...message]) => comparable(message)));
    for (const [i, [time, title]] of game.heard.entries()) {
      const [expected] = own[i + 2];
      assert.ok(Math.abs(time - expected) < (i === 0 ? 0.5 : 0.05), `${title} came at ${time} s instead of ${expected} s`);
    }
  });
}
