import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as betweenGames from './between-games.mjs';
import * as friendlessRunner from './friendless-runner.mjs';
import * as kingsOfTheHill from './kings-of-the-hill.mjs';
import { PLAYER } from './samples.mjs';
import { conversation, Simulation } from './simulation.mjs';

const OTHER = 'fedcba98-7654-4321-8fed-cba987654321';
const [OPENING, WATCH_TV, ROUND_LOST, GAME_WON, GAME_LOST, BIG_BUTTON, LAUNCHER, SWIPING, SABOTAGE_PAUSE] = [1, 2, 5, 6, 7, 8, 9, 10, 13];

/** The screens that a player saw, each only once in a row. */
const screens = (player) => conversation(player, {}).map(([, , name, values]) => (name === 'State' ? values.screen : undefined))
  .filter((screen) => screen !== undefined).filter((screen, i, all) => screen !== all[i - 1]);

/**
 * Plays a recorded game again and compares everything that the two sides say. `happen` gets each message of the real console, and does
 * what the fake one can't know: what happened to the animals.
 */
function replay({ minigame, everything, animals, colors, animal, photo, happen }) {
  const simulation = new Simulation({ animals, colors, minigames: [minigame], referee: null });
  const player = simulation.join({ playerId: PLAYER, name: 'PERSON', animal, photo: new Uint8Array(photo) });
  simulation.run(15);
  const { game: noGame } = simulation.console;
  assert.equal(noGame, null, 'the game waits for somebody to start it');

  const start = simulation.now;
  const names = { [PLAYER]: 'PERSON' };
  for (const [time, from, name, values] of everything) {
    simulation.run(time - (simulation.now - start) / 1000);
    const { game } = simulation.console;
    const [, computer, computer2] = game?.runners ?? [];
    if (computer) Object.assign(names, { [computer.id]: 'COMPUTER', [computer2?.id]: 'COMPUTER2' });
    if (from === 'console') {
      if (game) happen(game, name, values);
      continue;
    }
    const victim = computer2?.id;
    if (name !== 'ScenesLoaded') player.session.send(name === 'StartGame' ? 'Cust' : minigame, name, 'victim' in values ? { ...values, victim } : values, simulation.now);
  }
  simulation.run(0.1);

  const withoutNames = ([time, from, name, { name: _, ...values }]) => [time, from, name, values];
  const said = conversation(player, names).filter(([time]) => time >= start).map(withoutNames);
  assert.deepEqual(said.map(([, ...message]) => message), everything.map(([, ...message]) => rounded(message)));
  for (const [i, [time, from, name]] of said.entries()) {
    const [expected] = everything[i];
    const late = (time - start) / 1000 - expected;
    // The PS5 doesn't always take equally long to add the computer players. It also sends photos in smaller pieces than the fake
    // console, and that delays what comes right after them.
    const rough = expected < 20 || everything.some(([at, , other]) => other === 'PlayerCard' && expected >= at && expected < at + 0.3);
    assert.ok(Math.abs(late) < (rough ? 0.4 : 0.15), `${from} ${name} at ${expected} s: ${late.toFixed(2)} s late`);
  }
  return simulation.console.game;
}

test('the same game of Friendless Runner as with the PS5 on 2026-12-22', () => {
  const { TIMELINE, SWIPES } = friendlessRunner;
  const everything = [...TIMELINE, ...SWIPES.map(([time, x, y]) => [time, 'player', 'Swipe', { movement: { x, y } }])].sort((a, b) => a[0] - b[0]);
  const { runners } = replay({ minigame: 'Jog', everything, animals: [9, 6, 2], animal: 0, photo: 2894, happen(game, name, values) {
    const [person, computer, computer2] = game.runners;
    if (values.coins > person.coins) game.coin(person);
    if (name === 'Buzz') game.stumble(person);
    if (game.running && values.alive) {
      for (const [runner, who] of [[computer, 'COMPUTER'], [computer2, 'COMPUTER2']]) {
        while (runner.alive && !values.alive.includes(who)) game.stumble(runner);
      }
    }
    if (game.running && values.screen === WATCH_TV) for (const runner of game.runners) if (runner.alive) game.finish(runner);
    if (computer2) computer2.coins = 23; // PERSON lost with 22 coins
  } });
  assert.deepEqual(runners[2].sabotages, [], 'a new round forgets the sabotages');
});

test('the same game of Kings of the Hill as with the PS5 on 2026-12-24, with its auction', () => {
  // That day, the PS5 took 0.42 seconds longer until the first level. The fake console always takes as long as on 2026-12-22.
  const everything = kingsOfTheHill.TIMELINE.map(([time, ...message]) => [time < 20 ? time : time - 0.42, ...message]);
  replay({ minigame: 'Kings', everything, animals: [9, 5, 7], colors: [2, 1, 3], animal: 6, photo: 3923, happen(game, name, values) {
    if (!game.running || name !== 'State') return;
    const [person, ...computers] = game.runners;
    if (values.coins > person.coins) game.coin(person);
    else if (values.screen === BIG_BUTTON) game.shoot(person);
    else if (values.screen === LAUNCHER && person.place === 'air') game.fall(person);
    else if (values.screen === ROUND_LOST || values.screen === WATCH_TV) game.endRound(computers);
    else if (Object.keys(values).length === 0) game.land(person); // once it was already up there, and we don't know what happened
  } });
});

/** One or two people play until the way to the next game, and say that they are ready. Then the scene comes. */
function onTheWay(scene, people = 1) {
  const simulation = new Simulation({ minigames: ['Jog'], scenes: [scene], referee: null });
  const players = [PLAYER, OTHER].slice(0, people).map((playerId, i) => simulation.join({ playerId, name: `ROBOT${i}` }));
  simulation.run(25);
  const all = (level, name, values = {}) => { for (const { session } of players) session.send(level, name, values, simulation.now); };
  all('Cust', 'StartGame');
  simulation.run(30);
  all('Jog', 'ReadyButton');
  const { game } = simulation.console;
  while (players[0].session.levels.at(-1) !== 'Walk') {
    simulation.run(1);
    if (game.running) for (const runner of game.runners) game.finish(runner);
  }
  simulation.run(5);
  assert.ok(players.every(({ session }) => session.screen('Walk') === 'NEXT_GAME'));
  all('Walk', 'WalkOn');
  while (!players[0].session.state(scene).alive?.length) simulation.run(0.01);
  return { simulation, players, game, all };
}

for (const [scene, title, timeline] of [['Secret', 'secret mission', betweenGames.SECRET_MISSION], ['Prison', "Backstabbers' Dilemma", betweenGames.DILEMMA]]) {
  test(`the same ${title} on the way to the next game as with the PS5 on 2026-12-22`, () => {
    const { simulation, players: [player], game } = onTheWay(scene);
    const start = simulation.now;
    for (const [time, from, name, values] of timeline) {
      simulation.run(time - (simulation.now - start) / 1000);
      if (from === 'player') player.session.send(scene, name, values, simulation.now);
    }
    simulation.run(0.2);
    const names = { [game.runners[1].id]: 'COMPUTER' };
    const said = conversation(player, names).filter(([time, , name]) => time > start && !['ScenesLoaded', 'PlayerCard', 'Pause', 'Tilt'].includes(name));
    // The next game was another one that day.
    const other = JSON.parse(JSON.stringify(timeline).replaceAll(/Trappy|Chair/g, 'Jog'));
    assert.deepEqual(said.map(([, ...message]) => message), other.map(([, ...message]) => message));
    for (const [i, [time, from, name]] of said.entries()) assert.ok(Math.abs((time - start) / 1000 - timeline[i][0]) < 0.15, `${from} ${name} at ${timeline[i][0]} s: ${(time - start) / 1000} s`);
  });
}

test('the same way back to the avatar screen after The Grand Finale as with the PS5 on 2026-12-22', () => {
  const { AFTER_THE_FINALE } = betweenGames;
  const simulation = new Simulation({ minigames: ['Final'], animals: [0], referee: null });
  const player = simulation.join({ playerId: PLAYER, name: 'PERSON', animal: 0, photo: new Uint8Array(2894) });
  const send = (level, name, seconds, values = {}) => { player.session.send(level, name, values, simulation.now); simulation.run(seconds); };
  simulation.run(15);
  send('Cust', 'StartGame', 30);
  send('Final', 'ReadyButton', 10);
  send('Final', 'SkipButton', 5);
  assert.equal(player.session.screen('Final'), 'GAME_WON');
  simulation.console.game.runners[0].crowns = 2;
  while (simulation.console.level === 'Final') simulation.run(0.01);
  const start = simulation.now;
  simulation.run(9);
  // Our player says a bit earlier that it has loaded the level.
  const isTheirs = ([, , name]) => name !== 'ScenesLoaded';
  const said = conversation(player, { [PLAYER]: 'PERSON' }).filter(([time]) => time >= start - 10).filter(isTheirs);
  const expected = AFTER_THE_FINALE.filter(isTheirs);
  const withoutTutorial = ([, from, name, { asTutorial, ...values }]) => [from, name, values];
  assert.deepEqual(said.map(withoutTutorial), expected.map(withoutTutorial));
  for (const [i, [time]] of said.entries()) assert.ok(Math.abs((time - start) / 1000 - expected[i][0]) < 0.5);

  for (let i = 0; i < 3; i++) send('Cust', 'Shake', 0.3);
  assert.equal(player.session.screen('Cust'), 'ALL_DONE');
  send('Cust', 'StartGame', 30);
  assert.equal(player.session.state('Final').wantsReady, true, 'the next game has begun');
  assert.deepEqual([player.session.state('Final').crowns, simulation.console.game.runners.length], [0, 3]);
});

test('the console says the same as on 2026-12-29 when a player leaves after The Grand Finale', () => {
  const simulation = new Simulation({ minigames: ['Final'], referee: null });
  const [first, second, third] = [PLAYER, OTHER, OTHER.replace('f', 'e')].map((playerId) => simulation.join({ playerId }));
  simulation.run(20);
  first.session.send('Cust', 'StartGame', {}, simulation.now);
  simulation.run(30);
  for (const { session } of [first, second, third]) session.send('Final', 'ReadyButton', {}, simulation.now);
  simulation.run(10);
  first.session.send('Final', 'SkipButton', {}, simulation.now);
  simulation.run(60);
  const isDone = () => [first, second].map(({ session }) => session.state('Cust').isDone);
  assert.deepEqual([simulation.console.level, ...isDone()], ['Cust', true, true], 'it still knows the photos and names of all players');
  for (let i = 0; i < 3; i++) {
    first.session.send('Cust', 'Shake', {}, simulation.now);
    simulation.run(0.3);
  }
  third.connection.leave();
  simulation.run(10);
  assert.deepEqual(isDone(), [true, false], 'the second player has not opened the box yet');
  assert.deepEqual([first, second].map(({ session }) => [session.screen('Cust'), session.state('Cust').takenAnimals.length]), Array(2).fill(['MAKE_CHARACTER', 2]));
});

test("in Backstabbers' Dilemma, whoever lets go alone gets both crowns", () => {
  const crowns = (first, second) => {
    const { simulation, players, all } = onTheWay('Prison', 2);
    simulation.run(17);
    all('Prison', 'Press', { button: 0 });
    simulation.run(5);
    for (const [i, holds] of [first, second].entries()) if (!holds) players[i].session.send('Prison', 'Release', { button: 0 }, simulation.now);
    simulation.run(6);
    return players.map(({ session }) => session.screen('Prison'));
  };
  assert.deepEqual(crowns(true, true), ['ONE_CROWN', 'ONE_CROWN']);
  assert.deepEqual(crowns(true, false), ['NO_CROWN', 'TWO_CROWNS']);
  assert.deepEqual(crowns(false, false), ['NO_CROWN', 'NO_CROWN']);
});

/** The recording has floats with 32 bits. */
function rounded(message) {
  return JSON.parse(JSON.stringify(message), (key, value) => (key === 'x' || key === 'y' ? Math.fround(value) : value));
}

/** Two people make their characters, and one of them starts the game. */
function twoPeople(options) {
  const simulation = new Simulation({ minigames: ['Jog'], scenes: [], ...options });
  const [first, second] = [[PLAYER, 'ROBOT'], [OTHER, 'ROBOT2']].map(([playerId, name]) => simulation.join({ playerId, name }));
  simulation.run(25);
  second.session.send('Cust', 'StartGame', {}, simulation.now);
  simulation.run(30);
  return { simulation, first, second, game: simulation.console.game };
}

test('two people get one computer player, and the game waits until both are ready', () => {
  const { simulation, first, second, game } = twoPeople();
  assert.deepEqual(game.runners.map((runner) => runner.isComputer ?? false), [false, false, true]);
  assert.deepEqual([first, second].map((player) => player.session.state('Jog').wantsReady), [true, true]);
  first.session.send('Jog', 'ReadyButton', {}, simulation.now);
  simulation.run(20);
  assert.deepEqual([first, second].map((player) => player.session.state('Jog').wantsReady), [false, true]);
  assert.equal(first.session.state('Jog').screen, WATCH_TV);
  second.session.send('Jog', 'ReadyButton', {}, simulation.now);
  simulation.run(15);
  assert.deepEqual([first, second].map((player) => player.session.screen('Jog')), ['SWIPING', 'SWIPING']);
});

test('without a track, those who swipe win, and the others lose their three lives', () => {
  const { simulation, first, second, game } = twoPeople();
  for (const player of [first, second]) player.session.send('Jog', 'ReadyButton', {}, simulation.now);
  const before = simulation.now;
  for (let level = ''; level !== 'Walk'; level = first.session.levels.at(-1)) {
    assert.ok(simulation.now < before + 300_000, 'a game takes less than five minutes');
    if (first.session.screen('Jog') === 'SWIPING') first.session.send('Jog', 'Swipe', { movement: { x: 300, y: 0 } }, simulation.now);
    simulation.run(1);
  }
  const [winner, loser] = [first, second].map(screens).map((all) => all.slice(all.lastIndexOf(OPENING) + 1, all.findIndex((screen) => screen === GAME_WON || screen === GAME_LOST) + 1));
  assert.deepEqual(winner, [WATCH_TV, SWIPING, WATCH_TV, SWIPING, WATCH_TV, SWIPING, WATCH_TV, GAME_WON]);
  assert.deepEqual(loser, [WATCH_TV, SWIPING, SABOTAGE_PAUSE, ROUND_LOST, WATCH_TV, SWIPING, SABOTAGE_PAUSE, ROUND_LOST, WATCH_TV, SWIPING, SABOTAGE_PAUSE, ROUND_LOST, GAME_LOST]);
  assert.equal(conversation(second, {}).filter(([, , name]) => name === 'Buzz').length, 9);
  simulation.run(5);
  assert.deepEqual([first, second].map((player) => player.session.state('Walk').crowns), [1, 0]);
  assert.ok(first.session.state('Walk').coins > 30);
  first.session.send('Walk', 'WalkOn', {}, simulation.now);
  simulation.run(200);
  assert.deepEqual([first, second].map((player) => player.session.screen('Walk')), ['BIG_BUTTON', 'NEXT_GAME'], 'the PS5 waits there for everybody, too');
  second.session.send('Walk', 'WalkOn', {}, simulation.now);
  simulation.run(20);
  assert.equal(first.session.screen('Jog'), 'WATCH_TV', 'then it starts again');
  assert.equal(first.session.state('Jog').wantsReady, true);
  assert.equal(game, simulation.console.game);
});

/** Two people play Kings of the Hill until the calibration. */
function twoKings(options) {
  const party = twoPeople({ minigames: ['Kings'], ...options });
  const { simulation, first, second } = party;
  const all = (name, values = {}) => { for (const player of [first, second]) player.session.send('Kings', name, values, simulation.now); };
  all('ReadyButton');
  simulation.run(24);
  assert.deepEqual([first, second].map((player) => player.session.screen('Kings')), ['HOLD_STEADY', 'HOLD_STEADY']);
  return { ...party, all };
}

test('the calibration is over when everybody holds still, or after half a minute', () => {
  const { simulation, first, all } = twoKings();
  first.session.send('Kings', 'HeldSteady', { button: 0 }, simulation.now);
  simulation.run(3);
  assert.equal(first.session.screen('Kings'), 'HOLD_STEADY');
  all('HeldSteady', { button: 0 });
  simulation.run(3);
  assert.equal(first.session.screen('Kings'), 'OPENING');
  const slow = twoKings();
  slow.simulation.run(31);
  assert.equal(slow.first.session.screen('Kings'), 'OPENING');
});

test('without a hill, those who shoot well land there, and tilting brings them down', () => {
  const { simulation, first, second, game, all } = twoKings();
  all('HeldSteady', { button: 0 });
  simulation.run(5);
  assert.deepEqual([first, second].map((player) => player.session.screen('Kings')), ['LAUNCHER', 'LAUNCHER']);
  game.runners[2].place = null; // the computer player only watches
  const pull = (player, x, y, shoot) => { player.session.send('Kings', 'Launcher', { pull: { x, y }, shoot }, simulation.now); simulation.run(0.1); };
  pull(first, 0.2, 0.9, false);
  assert.equal(first.session.screen('Kings'), 'LAUNCHER', 'the finger is still down');
  pull(first, 0.2, 0.9, true);
  pull(second, 0, 0.3, true);
  assert.deepEqual([first, second].map((player) => player.session.screen('Kings')), ['BIG_BUTTON', 'BIG_BUTTON']);
  simulation.run(1);
  assert.deepEqual([first, second].map((player) => player.session.screen('Kings')), ['BIG_BUTTON', 'LAUNCHER'], 'the second shot was too weak');
  first.session.send('Kings', 'Tilt', { x: 1, y: 0, upsideDown: false }, simulation.now);
  simulation.run(1);
  assert.equal(first.session.screen('Kings'), 'LAUNCHER');
  for (const [player, x] of [[first, -0.4], [second, 0.4]]) {
    player.session.send('Kings', 'Tilt', { x: 0, y: 0, upsideDown: false }, simulation.now);
    pull(player, x, 1, true);
  }
  simulation.run(6);
  assert.deepEqual([first, second].map((player) => player.session.screen('Kings')), ['ROUND_WON', 'ROUND_WON']);
});

for (const [title, bids, results, coins] of [
  ['the highest one wins', [[4, 1], [3, 1]], ['ITEM_WON', 'ITEM_LOST'], [1, 5]],
  ['0 coins win what nobody else wants', [[0, 0], [2, 2]], ['ITEM_WON', 'ITEM_WON'], [5, 3]],
]) test(`the auction ends as soon as everybody has made a bid, and ${title}`, () => {
  const { simulation, first, second, game, all } = twoKings({ referee: null });
  all('HeldSteady', { button: 0 });
  simulation.run(5);
  for (const runner of game.runners) for (let i = 0; i < 5; i++) game.coin(runner);
  for (let round = 1; round <= 3; round++) {
    game.endRound([]);
    simulation.run(12);
  }
  simulation.run(25);
  assert.deepEqual(first.session.levels, ['Kings', 'Auction']);
  assert.deepEqual([first.session.screen('Auction'), first.session.state('Auction').money, first.session.screen('Kings')], ['BIDDING', 5, 'GAME_OFF']);
  const bid = (player, [coins, item]) => player.session.send('Auction', 'Bid', { coins, item }, simulation.now);
  bid(first, bids[0]);
  simulation.run(3);
  assert.deepEqual([first, second].map((player) => player.session.screen('Auction')), ['BID_MADE', 'BIDDING']);
  bid(second, bids[1]);
  simulation.run(1);
  assert.deepEqual([first, second].map((player) => player.session.screen('Auction')), results);
  assert.deepEqual([first, second].map((player) => player.session.state('Auction').coins), coins);
  simulation.run(13);
  assert.deepEqual([first.session.levels, first.session.screen('Kings'), first.session.state('Kings').coins], [['Kings'], 'LAUNCHER', coins[0]]);
});

test('whoever is out can sabotage those who still run, again and again', () => {
  const { simulation, first, second, game } = twoPeople({ referee: null });
  for (const player of [first, second]) player.session.send('Jog', 'ReadyButton', {}, simulation.now);
  simulation.run(15);
  const [, victim, computer] = game.runners;
  const act = (name, values = {}) => { first.session.send('Jog', name, values, simulation.now); simulation.run(0.1); };
  const sabotage = (victim) => act('Sabotage', { victim, weapon: 254 });
  sabotage(OTHER);
  assert.equal(first.session.screen('Jog'), 'SABOTAGE_PAUSE', "the PS5 doesn't check whether the player is out (likely)");
  for (let i = 0; i < 3; i++) game.stumble(game.runners[0]);
  simulation.run(0.1);
  assert.deepEqual([first.session.screen('Jog'), first.session.state('Jog').sabotagePause], ['SABOTAGE_PAUSE', 1]);
  act('CountdownOver');
  assert.equal(first.session.screen('Jog'), 'OUT');
  for (let i = 0; i < 3; i++) game.stumble(computer);
  sabotage(computer.id);
  assert.equal(first.session.screen('Jog'), 'OUT', 'nobody can sabotage a runner who is out');
  sabotage(OTHER);
  assert.deepEqual([first.session.screen('Jog'), first.session.state('Jog').sabotagePause], ['SABOTAGE_PAUSE', 3]);
  assert.deepEqual(victim.sabotages, [{ by: PLAYER, type: 254 }, { by: PLAYER, type: 254 }]);
  game.finish(victim);
  simulation.run(0.1);
  assert.deepEqual([first.session.screen('Jog'), second.session.screen('Jog')], ['ROUND_LOST', 'WATCH_TV']);
});

test('somebody who comes back during a game just goes on, and nobody new can join', () => {
  const { simulation, first, second } = twoPeople({ referee: null });
  for (const player of [first, second]) player.session.send('Jog', 'ReadyButton', {}, simulation.now);
  simulation.run(15);
  simulation.console.game.coin(simulation.console.game.runners[0]);
  first.connection.leave();
  simulation.run(30);
  const again = simulation.join({ playerId: PLAYER });
  const stranger = simulation.join({ playerId: '00112233-4455-4677-8899-aabbccddeeff' });
  simulation.run(3);
  assert.deepEqual([again.session.screen('Jog'), again.session.state('Jog').coins], ['SWIPING', 1]);
  assert.deepEqual(stranger.connection.ending, { by: 'console', reason: 'Ok' });
  const [levels, pauses] = ['SceneList', 'Pause'].map((name) => conversation(again, {}).filter((entry) => entry[2] === name).map((entry) => entry[3]));
  assert.deepEqual(levels, [{ scenes: [{ name: 'Jog', loadAdditively: false, isLoading: false, started: true }] }]);
  assert.deepEqual(pauses, [{ isPaused: true }, { isPaused: false }], 'like after each return in the recording');
});

test('the show stops while nobody is there', () => {
  const { simulation, first, second } = twoPeople();
  for (const player of [first, second]) player.connection.leave();
  simulation.run(10);
  const { round, runners } = simulation.console.game;
  simulation.run(300);
  assert.deepEqual([simulation.console.game.round, simulation.console.level], [round, 'Jog']);
  assert.ok(runners.every((runner) => runner.isComputer || !runner.link));
});
