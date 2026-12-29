// Plays whole evenings with a real PS5 again, from what tools/keep-evening.mjs has kept of the recordings. The fake console says what the
// PS5 said, at the same times, and the phones do what the players did. The relay has to tell the console the same as on that evening. Only
// one thing isn't in the recordings: when the players said that they liked the look of their character, because the console doesn't hear that.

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
/** So many seconds before the console heard from a phone for the first time, the player joined. */
const JOINING = 0.1;

/** What a player did to make the relay send a message. The relay sends the other ones by itself. */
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
  Leave: () => ({ type: 'leave' }),
};
/** How the players were doing, for the list on the relay's own screen. Each state is there only once in a row. */
const STATES = {
  '2026-12-24': ['joining animal box look ready in'],
  // After The Grand Finale, the first one made a new character, the second one left, and the third one did nothing more.
  '2026-12-29': ['animal box look ready', 'animal gone', 'animal'].map((afterwards) => `joining animal box look ready in joining ${afterwards}`),
};

/** These aren't messages of the game: the greeting of our connection, and our own note that a phone was gone. */
const NOT_IN_GAME = ['Ready', 'Hello', 'Leave'];

/** Takes the place of the game in the fake console. It only listens, and says what the PS5 said. */
class RecordedGame {
  isRecorded = true;
  runners;
  #stage;
  #lines;

  constructor(stage, ids, lines) {
    this.#stage = stage;
    this.#lines = [...lines];
    this.runners = ids.map((id) => ({ id, animal: -1, photo: PHOTO, name: '?', link: null, heard: [] }));
    for (const runner of this.runners) stage.seats.set(runner.id, runner);
  }

  /** When the evening began. */
  get start() {
    return this.#stage.log[0]?.now;
  }

  receive({ heard }, { name, level, values }) {
    if (name !== 'Tilt') heard.push([(this.#stage.log.at(-1).now - this.start) / 1000, level ? `${level.name}.${name}` : name, values]);
  }

  tick(now) {
    while (this.#lines.length > 0 && now >= this.start + this.#lines[0][0] * 1000) {
      const [, id, , title, values] = this.#lines.shift();
      const [name, level] = title.split('.').reverse();
      this.#stage.send(this.#stage.seats.get(id), name, values, level);
    }
  }
}

for (const file of readdirSync(FOLDER)) {
  const day = file.slice(0, 10);
  test(`the relay plays the evening of ${day} again`, () => {
    const lines = readFileSync(new URL(file, FOLDER), 'utf8').trim().split('\n');
    const ids = new Map(lines.map((line) => JSON.parse(line)[1]).map((name) => [name, playerId(`key-of-${name}`.padEnd(24, '-'))]));
    const evening = lines.map((line) => JSON.parse(line, (key, value) => {
      if (ids.has(value)) return ids.get(value);
      if (typeof value === 'string' && value.startsWith('0x')) return new Uint8Array(Buffer.from(value.slice(2), 'hex'));
      if (key === 'photo') return PHOTO; // big ones would come late a second time
      return value?.id && value.photo ? { ...value, name: '?', game: '', session: '' } : value;
    }));
    const { console: said, phone: done } = Object.groupBy(evening, ([, , from]) => from);
    const party = new Party({ referee: null });
    const game = party.console.game = new RecordedGame(party.console, [...ids.values()], said);

    const players = new Map([...ids].map(([name, id]) => [id, { name, phone: null, states: [], own: done.filter(([, who]) => who === id) }]));
    const watch = () => {
      for (const { name, phone, states } of players.values()) {
        const { state } = party.room.guests.find((guest) => guest.name === name) ?? { state: 'gone' };
        if (phone && state !== states.at(-1)) states.push(state);
      }
    };
    /** Players shake as long as they want. Then they say that they like their look, and the relay takes no shake after that. */
    const keepLook = ({ phone, own }) => { if (phone.view.screen.name === 'look' && !own[0]?.[3].endsWith('.Shake')) phone.send({ type: 'keep' }); };
    const join = (player) => {
      const { name } = player;
      const phone = player.phone = party.phone(name);
      phone.busy = false;
      const receive = phone.receive.bind(phone);
      phone.receive = (message) => {
        receive(message);
        assert.ok(!phone.view.screen.missing, `the page knows what to show at ${(party.now - game.start) / 1000} s`);
        keepLook(player);
        watch();
      };
    };

    for (const [time, id, , title, values] of done) {
      const player = players.get(id);
      if (game.start !== undefined) party.run(time - (player.phone ? WAY : JOINING) - (party.now - game.start) / 1000);
      if (!player.phone) join(player);
      if (game.start === undefined) party.runUntil(() => game.start !== undefined);
      const { phone, own } = player;
      own.shift();
      const action = ACTIONS[title.split('.').at(-1)];
      if (action) phone.send(action(values, phone));
    }
    party.run(1);

    assert.deepEqual([...players.values()].map(({ states }) => states.join(' ')), STATES[day], 'also while the players wait for the others in a game');
    const comparable = ([title, { weapon, name, photo, ...values }]) => [title, values]; // the relay picks the sabotage at random
    for (const [i, { heard }] of game.runners.entries()) {
      const expected = done.filter(([, id, , title]) => id === game.runners[i].id && !NOT_IN_GAME.includes(title));
      assert.deepEqual(heard.map(([, ...message]) => comparable(message)), expected.map(([, , , ...message]) => comparable(message)));
      for (const [j, [time, title]] of heard.entries()) assert.ok(Math.abs(time - expected[j][0]) < 0.05, `${title} came at ${time} s instead of ${expected[j][0]} s`);
    }
  });
}
