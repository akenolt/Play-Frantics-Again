import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPhoto } from '../relay/checks.ts';
import { ClockDifference, summarize } from '../relay/latency.ts';
import { playerId } from '../relay/player-id.ts';
import { robot } from './build.mjs';
import { Party } from './party.mjs';

const idOf = (phone) => playerId(`key-of-${phone.name}`.padEnd(24, '-'));
const isOver = (phone) => phone.view?.screen.name === 'result' && phone.view.screen.of === 'game';

test('one phone plays a whole game', () => {
  const party = new Party();
  const anna = party.phone('Anna');
  party.runUntil(() => isOver(anna));
  assert.deepEqual(anna.screens, ['connecting', 'animal', 'box', 'look', 'start', 'watch', 'ready', 'watch', 'swipe', 'watch', 'swipe', 'watch', 'swipe', 'watch', 'result']);
  assert.equal(anna.view.screen.won, true);
  assert.ok(anna.view.coins > 30);
  const [seat] = party.console.seats.values();
  assert.deepEqual([seat.id, seat.name, anna.view.animal], [idOf(anna), 'Anna', 'Swine']);
  const sent = party.console.log.map((entry) => entry.name);
  assert.deepEqual(sent.slice(0, 10), ['Ready', 'Hello', 'ScenesLoaded', 'PhotoReady', 'PhotoAndName', 'Shake', 'Shake', 'Shake', 'StartGame', 'ScenesLoaded']);
  const swipes = party.console.log.filter((entry) => entry.name === 'Swipe').map((entry) => entry.values.movement);
  assert.deepEqual(new Set(swipes.map(({ x, y }) => `${x} ${y}`)), new Set(['337.5 -56.25']), '1125 is the width of the screen');
});

/** What the console has heard from the phones, without the other messages. */
const heard = (party, ...names) => party.console.log.filter((entry) => names.includes(entry.name));

test('one phone plays Kings of the Hill with its auction, and goes on to the next game', () => {
  const party = new Party({ minigames: ['Kings', 'Jog'], scenes: [] });
  const anna = party.phone('Anna');
  party.runUntil(() => anna.view?.screen.name === 'ready');
  assert.equal(anna.view.screen.game, 'Kings of the Hill');
  party.runUntil(() => anna.view.screen.name === 'ready' && anna.view.screen.game === 'Friendless Runner', 900);
  const screens = anna.screens.slice(anna.screens.indexOf('ready'));
  assert.deepEqual(screens.slice(0, 7), ['ready', 'waiting', 'watch', 'launcher', 'watch', 'calibrate', 'watch']);
  assert.equal(screens.filter((name) => name === 'result').length, 7, 'five rounds, the auction, and the last round together with the whole game');
  const auction = screens.indexOf('auction');
  assert.deepEqual(screens.slice(auction - 2, auction + 5), ['result', 'watch', 'auction', 'waiting', 'result', 'watch', 'launcher']);
  assert.deepEqual(screens.slice(-7), ['watch', 'result', 'watch', 'ready', 'play', 'watch', 'ready'], 'the PS5 waits between two games until everybody is ready');

  assert.deepEqual(heard(party, 'WalkOn', 'Bid').map((entry) => entry.name), ['Bid', 'WalkOn']);
  assert.ok(heard(party, 'HeldSteady').length > 0);
  const shots = heard(party, 'Launcher').map((entry) => entry.values);
  assert.ok(shots.length >= 12);
  assert.deepEqual(shots.slice(0, 2), [false, true].map((shoot) => ({ pull: { x: 0.25, y: 0.75 }, shoot })));
  assert.ok(heard(party, 'Press').length > 6, 'on the hill and on the way to the next game');
  assert.equal(heard(party, 'Release').length, 0, 'Kings of the Hill does not want to know when the button goes up');
});

/** Plays the first game and goes on until the scene that comes after it shows something on the phone. */
function onTheWay(scene, ...names) {
  const party = new Party({ minigames: ['Jog'], scenes: [scene] });
  const phones = names.map((name) => party.phone(name));
  party.runUntil(() => phones.every(isOver));
  return { party, phones };
}

test('the fox calls one player and gives them a secret mission, and a double tap does not skip it', () => {
  const { party, phones } = onTheWay('Secret', 'Anna', 'Ben');
  const isCalled = (phone) => phone.view.screen.name === 'call';
  party.runUntil(() => phones.some(isCalled));
  const [anna, ben] = phones.toSorted((a, b) => isCalled(b) - isCalled(a)); // whoever is called is Anna now
  anna.busy = false;
  assert.deepEqual([ben.view.screen.name, ben.view.screen.missing], ['watch', false]);
  const messages = () => heard(party, 'CallAnswered', 'FoxStarted', 'FoxFinished', 'MissionRead').map((entry) => entry.name);
  for (let i = 0; i < 2; i++) anna.send({ type: 'ready' });
  party.run(0.1);
  assert.deepEqual(messages(), ['CallAnswered', 'FoxStarted']);
  assert.deepEqual(anna.view.screen, { name: 'mission', task: 'special', game: 'Friendless Runner', target: { id: idOf(ben), name: ben.name, animal: ben.view.animal } });
  anna.vanish();
  party.run(2);
  anna.connect();
  party.run(0.2);
  assert.equal(anna.view.screen.name, 'mission', 'the phone still knows the mission after a reload');
  for (let i = 0; i < 2; i++) anna.send({ type: 'ready' });
  party.run(0.3);
  assert.deepEqual(messages(), ['CallAnswered', 'FoxStarted', 'FoxFinished', 'MissionRead']);
  assert.deepEqual(anna.view.screen, { name: 'watch', game: 'Secret Mission', missing: false });
  anna.busy = true;
  party.runUntil(() => [anna, ben].every((phone) => phone.view.screen.name === 'swipe'), 60);
});

test('if the player misses the call, the phone stops ringing after 30 seconds, and the game goes on', () => {
  const { party, phones: [anna] } = onTheWay('Secret', 'Anna');
  party.runUntil(() => anna.view.screen.name === 'call');
  anna.busy = false;
  party.run(29);
  assert.equal(anna.view.screen.name, 'call');
  party.run(2);
  assert.equal(anna.view.screen.name, 'watch');
  anna.busy = true;
  party.runUntil(() => anna.view.screen.name === 'swipe', 60);
  assert.deepEqual(heard(party, 'CallAnswered', 'MissionRead'), []);
});

test("two players hold the button in Backstabbers' Dilemma, and get what they deserve", () => {
  const { party, phones: [anna, ben] } = onTheWay('Prison', 'Anna', 'Ben');
  party.runUntil(() => anna.view.screen.name === 'watch' && anna.view.screen.game === "Backstabbers' Dilemma");
  for (const phone of [anna, ben]) phone.busy = false;
  assert.equal(anna.view.screen.missing, false);
  party.runUntil(() => anna.view.screen.name === 'play');
  assert.deepEqual([anna.view.screen, anna.view.tilt], [{ name: 'play', game: "Backstabbers' Dilemma", button: 'free' }, null]);
  for (const phone of [anna, ben]) phone.press(true);
  party.run(8);
  ben.press(false);
  party.runUntil(() => anna.view.screen.name === 'crowns');
  assert.deepEqual([anna, ben].map((phone) => phone.view.screen.count), [0, 2]);
  party.run(0.1);
  assert.deepEqual(heard(party, 'Press', 'Release').slice(-4).map((entry) => entry.name), ['Press', 'Press', 'Release', 'Release'], 'the relay lets go for Anna when it is over');
});

/** How the map looks on the phone. */
const draw = (rows) => rows.map((spots) => spots.map((spot) => ({ free: '.', target: 'T', closed: '-', wall: '#', spikes: '^', start: 's', goal: 'G', outside: ' ' })[spot]).join(''));

test('the console waits before a round until everybody has given a part away or hidden a trap', () => {
  const party = new Party({ minigames: ['Rocket', 'Trappy', 'Chair'], scenes: [] });
  const [anna, ben] = ['Anna', 'Ben'].map((name) => party.phone(name));
  const answers = (...names) => heard(party, ...names).map((entry) => entry.values);
  /** Anna has to answer by hand, and does it only after a reload. */
  const waitFor = (screen) => {
    party.runUntil(() => anna.view?.screen.name === screen);
    anna.busy = false;
    anna.vanish();
    party.run(30);
    anna.connect();
    party.run(0.5);
    assert.equal(anna.view.screen.name, screen, 'nothing goes on without her');
    assert.equal(ben.view.screen.name, 'waiting');
  };

  waitFor('give');
  const { runners, me } = anna.view.screen;
  assert.deepEqual(runners.map((runner) => runner.id === me), [false, false, true], 'she can keep the part, but that comes last');
  assert.deepEqual([runners[0].name, runners[2]], ['Ben', { id: idOf(anna), name: 'Anna', animal: anna.view.animal }]);
  const before = answers('GivePart').length;
  for (const [to, sure] of [['somebody', true], [runners[1].id, false], [runners[0].id, false], [runners[0].id, true], [runners[1].id, true]]) anna.send({ type: 'give', to, sure });
  party.run(0.1);
  const gift = (runner, sure) => ({ to: runner.id, sure });
  assert.deepEqual(answers('GivePart').slice(before), [gift(runners[1], false), gift(runners[0], false), gift(runners[0], true)], 'she can only give it away once');
  anna.busy = true;
  party.runUntil(() => anna.view.screen.name === 'finish');
  assert.deepEqual([anna, ben].map((phone) => phone.view.screen.place).sort(), [1, 2]);

  waitFor('trap');
  const { kind, map, rows } = anna.view.screen;
  assert.deepEqual([kind, map], ['bomb', 'field']);
  assert.deepEqual(draw(rows), ['     G   ', '##^..-..^', '###...^.#', '###.^...#', '###....^#', '###..^..#', '###^....#', '###.....#', '##^.....^', '###ss#s-#']);
  for (const [row, column] of [[5, 0], [9, 3], [1, 5], [0, 5], [99, 4], [5, 6], [2, 7]]) anna.send({ type: 'trap', row, column });
  party.run(0.1);
  assert.deepEqual(answers('HideTrap').at(-1), { x: 6, y: 4, kind: 0 }, 'only the first one of the free spots counts');
  assert.equal(answers('HideTrap').length, 2);
  anna.busy = true;

  waitFor('trap');
  const floor = anna.view.screen;
  assert.deepEqual([floor.kind, floor.map], ['spring', 'floor']);
  assert.deepEqual(draw(floor.rows), ['.....', '.....', '..T..', '.....', '.....', '.-.-.', '.....', '.....', 'sssss']);
  for (const [row, column] of [[5, 1], [8, 2], [0, 5], [9, 0], [1, 4], [2, 2]]) anna.send({ type: 'trap', row, column });
  party.run(0.1);
  const { x, y } = answers('MapTap').at(-1).place;
  assert.deepEqual([x.toFixed(2), y.toFixed(2)], ['0.19', '0.28'], 'to the right of the target and farther away from the start');
  assert.equal(answers('MapTap').length, 2);
  anna.busy = true;
  party.runUntil(() => isOver(anna));
});

/** Shows any level on the phone, even one that the fake console doesn't know. */
function openLevel(party, phone, level, state) {
  const { console } = party;
  const seat = [...console.seats.values()].find(({ id }) => id === idOf(phone));
  seat.loaded = true;
  console.game = { runners: [seat], receive() {}, tick() {} };
  console.openLevel(level, [seat], { state });
  console.sendFullState(seat);
  party.run(1);
  return seat;
}

test('in Chair Riots, a chair flies to where the finger points, and each round has a floor of its own', () => {
  const party = new Party();
  const anna = party.phone('Anna');
  anna.busy = false;
  party.runUntil(() => anna.view?.screen.name === 'animal');
  openLevel(party, anna, 'Chair', { screen: 9, launcherWorks: true });
  assert.deepEqual(anna.view.screen, { name: 'launcher', kind: 'chair', ready: true });
  anna.launch(0, 0.5, false);
  anna.launch(0.25, 0.75, true);
  party.run(0.1);
  assert.deepEqual(heard(party, 'Launcher').map(({ values }) => values), [
    { pull: { x: 0, y: -0.5 }, shoot: false }, { pull: { x: -0.25, y: -0.75 }, shoot: true },
  ], 'the game turns it around again');

  /** Where a trap on the target goes, and one in the last row before the start. The rounds in the end don't exist, as far as we know. */
  const places = { 1: ['0.010 0.208', '0.190 -0.130'], 2: ['0.202 0.245', '0.382 -0.093'], 3: ['-0.135 0.103', '0.315 -0.167'], 4: ['0.010 0.208', '0.190 -0.130'], [-1]: ['0.010 0.208', '0.190 -0.130'] };
  for (const [round, expected] of Object.entries(places)) {
    openLevel(party, anna, 'Chair', { round: Number(round), screen: 22 });
    const { rows } = anna.view.screen;
    const target = rows.findIndex((spots) => spots.includes('target'));
    const last = rows.findLastIndex((spots) => spots.includes('free'));
    const before = heard(party, 'MapTap').length;
    for (const [row, column] of [[target, rows[target].indexOf('target')], [last, rows[last].lastIndexOf('free')]]) {
      anna.send({ type: 'trap', row, column });
      party.run(5); // until the relay lets the player try again
    }
    assert.deepEqual(heard(party, 'MapTap').slice(before).map(({ values: { place } }) => `${place.x.toFixed(3)} ${place.y.toFixed(3)}`), expected, `round ${round}`);
    assert.ok(rows.at(-1).every((spot) => spot === 'start' || spot === 'outside'), 'the start is always at the bottom');
    assert.equal(new Set(rows.map((spots) => spots.length)).size, 1, 'all rows are equally long');
  }
});

test('Hot-Rod Heroes has its own message for parts, and ParaChuChu its own screens for the button', () => {
  const party = new Party();
  const anna = party.phone('Anna');
  anna.busy = false;
  party.runUntil(() => anna.view?.screen.name === 'animal');
  openLevel(party, anna, 'Hot', { screen: 12, playing: [idOf(anna)] });
  anna.send({ type: 'give', to: idOf(anna), sure: true });
  party.run(0.1);
  assert.deepEqual(heard(party, 'GivePart').map((entry) => entry.values), [{ to: idOf(anna), sure: true }]);

  const seat = openLevel(party, anna, 'Chu', { screen: 27 });
  assert.deepEqual([anna.view.screen, anna.view.tilt], [{ name: 'play', game: 'ParaChuChu', button: 'free' }, 'all']);
  anna.press(true);
  party.run(0.1);
  party.console.change([seat], { screen: 25 });
  party.run(0.1);
  assert.deepEqual(anna.view.screen, { name: 'play', game: 'ParaChuChu', button: null }, 'the parachute is open');
  assert.deepEqual(heard(party, 'Press', 'Release').map((entry) => entry.name), ['Press', 'Release']);
});

test('one player can skip something on the TV for everybody', () => {
  const party = new Party({ minigames: ['Final'], scenes: [] });
  const [anna, ben] = ['Anna', 'Ben'].map((name) => party.phone(name));
  party.runUntil(() => anna.view?.screen.name === 'skip');
  for (const phone of [anna, ben]) phone.busy = false;
  party.run(20);
  assert.deepEqual([anna, ben].map((phone) => phone.view.screen), [{ name: 'skip' }, { name: 'skip' }]);
  for (let i = 0; i < 3; i++) ben.send({ type: 'ready' });
  party.run(0.1);
  assert.equal(heard(party, 'SkipButton').length, 1);
  assert.deepEqual([anna, ben].map((phone) => phone.view.screen), Array(2).fill({ name: 'watch', game: 'The Grand Finale', missing: false }));
  party.runUntil(() => isOver(anna));
});

test('the avatar screen can have several pages to skip, and three other screens ask for nothing', () => {
  const party = new Party();
  const anna = party.phone('Anna');
  anna.busy = false;
  party.runUntil(() => anna.view?.screen.name === 'animal');
  const [seat] = party.console.seats.values();
  party.console.change([seat], { screen: 20 });
  party.run(0.1);
  assert.deepEqual(anna.view.screen, { name: 'skip' });
  for (const pages of [1, 2]) {
    for (let i = 0; i < 3; i++) anna.send({ type: 'ready' });
    party.run(0.6);
    assert.equal(heard(party, 'SkipButton').length, pages, 'each page needs an answer of its own');
  }
  party.console.change([seat], { screen: 22 });
  party.run(0.1);
  assert.equal(anna.view.screen.name, 'animal');

  for (const screen of [14, 15, 19]) {
    openLevel(party, anna, 'Final', { screen });
    assert.deepEqual(anna.view.screen, { name: 'watch', game: 'The Grand Finale', missing: false });
  }
});

test('the tilt gets through while the game asks for it, and the animal stops if the phone falls silent', () => {
  const party = new Party({ minigames: ['Kings'], referee: null });
  const anna = party.phone('Anna', { lazy: true });
  const tilts = () => heard(party, 'Tilt').map(({ values: { x, y, upsideDown } }) => [x, y, upsideDown]);
  party.runUntil(() => anna.view?.screen.name === 'calibrate');
  const early = tilts().length;
  party.runUntil(() => anna.view.screen.name === 'launcher');
  assert.deepEqual([anna.view.tilt, anna.view.screen], ['sideways', { name: 'launcher', kind: 'cannon', ready: true }]);
  const before = tilts().length;
  assert.ok(before - early <= 2, 'the console does not want to know it during the calibration');
  anna.lean = { x: 0.5, y: 0, upsideDown: false };
  party.run(2);
  assert.ok(Math.abs(tilts().length - before - 20) <= 2);
  assert.deepEqual(tilts().at(-1), [0.5, 0, false]);
  anna.lean = null;
  party.run(0.4);
  assert.equal(tilts().at(-1)[0], 0.5);
  party.run(0.3);
  assert.equal(tilts().at(-1)[0], 0);

  anna.lean = { x: 1, y: 0, upsideDown: false };
  party.run(1);
  assert.equal(tilts().at(-1)[0], 1);
  anna.vanish();
  party.run(0.01);
  assert.equal(tilts().at(-1)[0], 0, 'the relay knows that the phone is gone');
  party.console.game.endRound([]);
  party.run(8.5); // now, it shows the cannon again
  const { length } = tilts();
  party.run(2);
  assert.equal(tilts().length, length, 'the console does not want it any more');
});

test('knows when somebody last touched a phone, whatever the pages send by themselves', () => {
  const party = new Party({ minigames: ['Kings'] });
  assert.equal(party.room.used, 0);
  const anna = party.phone('Anna');
  party.run(0.1);
  assert.ok(party.room.used >= 10_000, 'she has just typed her name');
  party.runUntil(() => anna.view?.screen.name === 'calibrate');
  anna.busy = false;
  party.run(0.1);
  const { used } = party.room;
  assert.ok(used > 11_000, 'and tapped on several screens');
  for (let i = 0; i < 20; i++) {
    anna.send({ type: 'steady' });
    party.run(0.1);
  }
  party.runUntil(() => anna.view.screen.name === 'launcher');
  party.run(2); // the page answers pings and says how the phone lies on the table
  anna.vanish();
  anna.connect();
  party.run(1);
  assert.deepEqual([anna.view.screen.name, party.room.used], ['launcher', used]);
  anna.launch(0.25, 0.75, false);
  party.run(0.1);
  assert.ok(party.room.used > used);
});

test('the big button never hangs, whatever gets lost', () => {
  // Every second one of the messages about the button gets lost, and at the end, the player still holds it.
  const party = new Party({ minigames: ['Flap'], referee: null });
  const anna = party.phone('Anna');
  anna.busy = false;
  const { log } = party.console;
  party.runUntil(() => anna.view?.screen.name === 'animal');
  const seat = openLevel(party, anna, 'Flap', { screen: 8, buttonWorks: true, wantsTilt: true });
  assert.deepEqual([anna.view.screen, anna.view.tilt], [{ name: 'play', game: 'Jetpack Nut Job', button: 'free' }, 'sideways']);
  const { length } = log;
  const buttons = () => log.slice(length).map((entry) => entry.name).filter((name) => name === 'Press' || name === 'Release').join(' ');
  for (const down of [true, false, true, true, false, false, true]) {
    anna.press(down);
    party.run(0.1);
  }
  assert.equal(buttons(), 'Press Release Press Release Press Release Press Release Press');
  party.console.change([seat], { buttonWorks: false });
  party.run(0.1);
  anna.press(false);
  anna.press(true);
  party.run(0.1);
  assert.equal(buttons(), 'Press Release Press Release Press Release Press Release Press Release', 'letting go still counts, but nothing else');
  party.console.change([seat], { buttonWorks: true });
  party.run(0.1);
  anna.press(true);
  party.run(0.1);
  party.console.change([seat], { screen: 0 });
  party.run(0.1);
  assert.equal(buttons().split(' ').slice(10).join(' '), 'Press Release', 'the next screen lets go');
  party.console.change([seat], { screen: 8 });
  party.run(0.1);
  anna.press(true);
  party.run(0.1);
  anna.vanish();
  party.run(0.1);
  assert.equal(buttons().split(' ').slice(12).join(' '), 'Press Release', 'and so does a phone that is gone');
});

test('nobody can bid more than they have, or for something that is not there', () => {
  const party = new Party({ minigames: ['Kings'] });
  const anna = party.phone('Anna');
  party.runUntil(() => anna.view?.screen.name === 'auction', 600);
  anna.busy = false;
  const { items, money } = anna.view.screen;
  assert.deepEqual(items, ['Double score', 'Coin magnet', 'Tinfoil hat'], 'the items of our recording');
  assert.ok(money >= 3);
  for (const [coins, item] of [[money + 1, 0], [1, 3], [money, 2], [1, 1]]) anna.send({ type: 'bid', coins, item });
  party.run(0.4);
  assert.deepEqual(heard(party, 'Bid').map((entry) => entry.values), [{ coins: money, item: 2 }]);
  party.run(1);
  assert.deepEqual([anna.view.screen, anna.view.coins], [{ name: 'result', of: 'auction', won: true }, 0]);
});

test('a player who never swipes loses, and sabotages the others', () => {
  const party = new Party();
  const [anna, ben] = [party.phone('Anna'), party.phone('Ben', { lazy: true })];
  party.runUntil(() => isOver(ben));
  assert.equal(ben.hits, 9);
  assert.deepEqual(ben.screens.filter((name) => ['countdown', 'sabotage', 'result'].includes(name)).slice(0, 5), ['countdown', 'sabotage', 'countdown', 'sabotage', 'countdown']);
  assert.deepEqual([anna, ben].map((phone) => phone.view.screen.won), [true, false]);
  const attacks = party.console.log.filter((entry) => entry.name === 'Sabotage');
  assert.ok(attacks.length > 5);
  assert.ok(attacks.every(({ values }) => [254, 12, 14].includes(values.weapon)));
  assert.ok(new Set(attacks.map(({ values }) => values.weapon)).size > 1, 'the sabotages are random');
  assert.equal(party.console.log.filter((entry) => entry.name === 'CountdownOver').length, ben.screens.filter((name) => name === 'sabotage').length);
});

const inBase64 = (photo) => Buffer.from(photo).toString('base64');

test("a phone gets the photos of the people on its screen, but no photo twice and no computer player's", () => {
  const party = new Party({ minigames: ['Jog'], scenes: [] });
  const [anna, ben] = [['Anna', 6500], ['Ben', 7000]].map(([name, size]) => party.phone(name, { photo: inBase64(robot(size)), lazy: name === 'Anna' }));
  const everybody = new Map([[idOf(anna), inBase64(robot(6500))], [idOf(ben), inBase64(robot(7000))]]);
  party.runUntil(() => [anna, ben].every((phone) => phone.view?.screen.name === 'start'));
  party.run(0.1);
  for (const phone of [anna, ben]) assert.deepEqual(new Map(phone.photos), everybody, 'before the game, everybody sees who is there');

  party.runUntil(() => anna.view.screen.name === 'sabotage');
  party.run(0.1);
  assert.equal(anna.view.screen.runners.length, 2, 'Ben and a computer player');
  assert.equal(anna.photos.length, 2, 'the phone has got nothing new');
  anna.vanish();
  anna.connect();
  party.run(0.1);
  assert.equal(anna.view.screen.name, 'sabotage');
  assert.deepEqual(anna.photos.slice(2), [[idOf(ben), everybody.get(idOf(ben))]], 'after a reload, the page has forgotten the photos');
});

test('a phone also gets the photo of somebody with the official app, but nothing strange', () => {
  const party = new Party();
  const phones = ['Anna', 'Ben'].map((name) => party.phone(name));
  party.runUntil(() => phones.every((phone) => phone.view?.screen.name === 'start'));
  for (const phone of phones) phone.busy = false;
  const [annaSeat, benSeat] = phones.map((phone) => party.console.seats.get(idOf(phone)));
  const count = phones[0].photos.length;
  const [bigger, huge, square, broken, nothing] = [robot(11_000), robot(20_001), robot(9218, 449), robot(9000).subarray(0, 8000), new Uint8Array()];
  for (const photo of [bigger, huge, square, broken, nothing]) party.console.tell(annaSeat, benSeat, { photo });
  party.run(6);
  assert.deepEqual(phones[0].photos.slice(count), [[idOf(phones[1]), inBase64(bigger)]]);
});

test('knows a photo by its format and its measurements', () => {
  const photo = robot(6500);
  const start = Buffer.from(photo).indexOf('ffc0', 'hex');
  const change = (at, hex) => { const copy = photo.slice(); copy.set(Buffer.from(hex, 'hex'), at); return copy; };
  const right = { original: photo, progressive: change(start, 'ffc2'), 'part of something longer': Uint8Array.from([7, ...photo, 7]).subarray(1, 6501) };
  const wrong = { empty: photo.slice(0, 0), 'no start': change(0, '0000'), 'no end': change(6498, '0000'), 'not as high': change(start + 5, '00ff'), 'not as wide': change(start + 7, '00ff'),
    'not even a segment': change(2, '0000'), 'the picture comes first': change(2, 'ffda') };
  for (const [what, bytes] of Object.entries(right)) assert.equal(isPhoto(bytes, 6500), true, what);
  for (const [what, bytes] of Object.entries(wrong)) assert.equal(isPhoto(bytes, 6500), false, what);
  assert.equal(isPhoto(photo, 6499), false, 'too long');
});

/** Runs until something is true, while phones vanish at random moments and come back soon. Returns how often that has happened. */
function runWithOutages(party, phones, seed, condition) {
  const back = new Map();
  const random = (() => { let n = seed; return () => { n = (n * 16807) % 2147483647; return n / 2147483647; }; })();
  let outages = 0;
  party.runUntil(() => {
    for (const phone of phones) {
      if (phone.online && random() < 0.004) {
        phone.vanish(random() < 0.5);
        back.set(phone, party.now + 500 + 20_000 * random());
        outages++;
      } else if (!phone.online && party.now >= back.get(phone)) phone.connect();
    }
    return condition();
  }, 900);
  return outages;
}

for (const [title, options, isEnough] of [
  ['phones vanish at random moments and come back, and nobody loses anything', {}, (party) => party.phones.every(isOver)],
  ['the same goes for the way from one game to the next', { minigames: ['Final'], scenes: [] }, (party) => heard(party, 'StartGame').length === 4],
]) {
  test(title, () => {
    for (let seed = 1; seed <= 12; seed++) {
      const party = new Party({ seed, wifi: [1, 80], ...options });
      const phones = ['Anna', 'Ben', 'Cleo', 'Dora'].slice(0, 1 + seed % 4).map((name) => party.phone(name));
      party.runUntil(() => phones.every((phone) => phone.view?.animal), 10); // whoever comes after the start of the game has to wait
      const outages = runWithOutages(party, phones, seed, () => isEnough(party));
      assert.ok(outages > phones.length, `seed ${seed}: ${outages} outages`);
      assert.equal(heard(party, 'Hello').length, phones.length, `seed ${seed}: the console didn't notice anything`);
      assert.deepEqual(party.console.game.runners.slice(0, phones.length).map((runner) => runner.id).sort(), phones.map(idOf).sort());
      assert.equal(heard(party, 'PhotoReady').length, phones.length, 'only before the first game');
    }
  });
}

test('a phone that stays away for long leaves the game, so that the others can go on', () => {
  const party = new Party();
  const anna = party.phone('Anna');
  party.runUntil(() => anna.view);
  const ben = party.phone('Ben');
  party.runUntil(() => ben.view?.screen.name === 'ready');
  ben.vanish();
  party.run(50);
  assert.notEqual(anna.view.screen.name, 'swipe', 'the game waits for Ben');
  party.run(35);
  assert.equal(anna.view.screen.name, 'swipe');
  assert.equal(party.console.seats.get(idOf(ben)).link, null);
  ben.connect();
  party.run(3);
  assert.equal(ben.view.screen.name, 'swipe', 'and Ben is back in the game');
  assert.deepEqual(party.log, ['Anna joins.', 'Ben joins.', 'The phone of Ben is away. I keep the player in the game for a minute.',
    'Ben was away for too long and leaves the game. The seat stays free for them.', 'Ben is back.']);
});

test('after a restart of the relay, everybody is asked for their name again, and then gets their seat back', () => {
  const party = new Party();
  const phones = [party.phone('Anna'), party.phone('Ben')];
  party.runUntil(() => phones.every((phone) => phone.view?.screen.name === 'swipe'));
  const animals = phones.map((phone) => phone.view.animal);
  for (const phone of phones) phone.vanish();
  party.startRelay();
  party.run(2);
  for (const phone of phones) phone.connect(); // The page does this by itself. Maybe it's another evening, with another player.
  party.run(1);
  assert.deepEqual(phones.map((phone) => [phone.unknown, phone.online]), [[true, false], [true, false]]);
  for (const phone of phones) {
    phone.view = null;
    phone.connect(false);
  }
  party.runUntil(() => phones.every((phone) => phone.view?.screen.name === 'swipe'), 5);
  assert.deepEqual(phones.map((phone) => phone.view.animal), animals);
});

test('a page only needs its key to come back, because the relay still knows the name and the photo', () => {
  const party = new Party();
  const photo = inBase64(robot(6500));
  const anna = party.phone('Anna', { photo });
  anna.busy = false;
  party.runUntil(() => anna.view?.screen.name === 'animal');
  anna.vanish();
  party.run(2);
  anna.view = null;
  anna.connect(true);
  party.run(1);
  assert.deepEqual([anna.view.name, anna.view.screen.name], ['Anna', 'animal']);
  anna.busy = true;
  party.runUntil(() => anna.view.screen.name === 'start');
  const [seat] = party.console.seats.values();
  assert.deepEqual([seat.name, inBase64(seat.photo), anna.photos], ['Anna', photo, [[idOf(anna), photo]]]);
});

const namesIn = (party) => party.room.guests.map(({ name }) => name).toSorted();

test('a phone says only once who it is, so it can only have one seat', () => {
  const party = new Party();
  const phones = [party.phone('Anna'), party.phone('Ben')];
  party.run(3);
  phones[0].send({ type: 'back', key: 'key-of-Anna'.padEnd(24, '-') });
  phones[1].send({ type: 'join', key: 'x'.repeat(24), name: 'Eve', photo: inBase64(robot(6500)) });
  party.run(1);
  assert.deepEqual(phones.map((phone) => [phone.online, phone.elsewhere]), [[false, false], [false, false]]);
  assert.deepEqual(namesIn(party), ['Anna', 'Ben']);
});

test('whoever has been away for the longest time loses the seat, but only if somebody else needs it', () => {
  const party = new Party();
  const names = ['Anna', 'Ben', 'Cleo', 'Dora', 'Eve', 'Finn', 'Gus', 'Hilda'];
  const phones = names.map((name) => party.phone(name));
  party.run(1);
  const ninth = party.phone('Ida');
  party.run(1);
  assert.deepEqual([ninth.online, namesIn(party)], [false, names], 'all eight are still there');
  for (const name of ['Cleo', 'Anna']) {
    phones[names.indexOf(name)].vanish();
    party.run(1);
  }
  ninth.connect(false);
  party.run(1);
  assert.deepEqual([ninth.online, namesIn(party)], [true, ['Anna', 'Ben', 'Dora', 'Eve', 'Finn', 'Gus', 'Hilda', 'Ida']], 'Cleo was away for the longest time');
  for (const i of [0, 2]) phones[i].connect(true);
  party.run(1);
  assert.deepEqual([phones[0], phones[2]].map((phone) => [phone.online, phone.unknown]), [[true, false], [false, true]]);
});

test('whoever types another name gets it, even if the relay still knows the old one', () => {
  const party = new Party();
  const phone = party.phone('Anna');
  phone.busy = false;
  party.runUntil(() => phone.view?.screen.name === 'animal');
  phone.vanish(false); // The player leaves, but the relay does not get to know it.
  phone.name = 'Annabel';
  phone.connect(false);
  party.run(3);
  assert.deepEqual([phone.view.name, phone.view.screen.name], ['Annabel', 'animal']);
  phone.busy = true;
  party.runUntil(() => phone.view.screen.name === 'start');
  assert.deepEqual([...party.console.seats.values()].map((seat) => seat.name), ['Annabel']);
  assert.deepEqual(party.log, ['Anna joins.', 'Anna leaves.', 'Annabel joins.']);
});

test('a fifth phone has to wait for a free place', () => {
  const party = new Party();
  const phones = ['Anna', 'Ben', 'Cleo', 'Dora'].map((name) => party.phone(name));
  for (const phone of phones) phone.busy = false;
  party.run(8);
  const eve = party.phone('Eve');
  eve.busy = false;
  party.run(3);
  assert.deepEqual(eve.view.screen, { name: 'connecting', trouble: 'no room' });
  assert.ok(phones.every((phone) => phone.view.screen.name === 'animal'));
  phones[0].send({ type: 'leave' });
  party.run(1);
  assert.equal(phones[0].online, false);
  party.run(20);
  assert.equal(eve.view.screen.name, 'animal');
});

test('animals: picks another one, but not one that is taken', () => {
  const party = new Party({ animals: [9, 8] });
  const anna = party.phone('Anna');
  anna.busy = false;
  party.runUntil(() => anna.view?.animal);
  const ben = party.phone('Ben');
  ben.busy = false;
  party.runUntil(() => [anna, ben].every((phone) => phone.view?.screen.name === 'animal'));
  const states = (phone) => phone.view.screen.animals.map((animal) => animal.state[0]).join('');
  party.run(1);
  assert.deepEqual([anna, ben].map((phone) => phone.view.animal), ['Swine', 'Horse']);
  assert.deepEqual([anna, ben].map(states), ['fffffffftmff', 'ffffffffmtff']);
  anna.send({ type: 'animal', animal: 6 });
  party.run(1);
  assert.deepEqual([anna, ben].map(states), ['ffffffmftfff', 'fffffftfmfff']);
  ben.send({ type: 'animal', animal: 6 });
  party.run(1);
  assert.deepEqual([anna, ben].map(states), ['ffffffmftfff', 'fffffftfmfff'], 'the croc belongs to Anna');
});

/** Joins with somebody who only does what the test says, and goes on until they can choose an animal. */
function patientPhone(party, name) {
  const phone = party.phone(name);
  phone.busy = false;
  party.runUntil(() => phone.view?.screen.name === 'animal');
  return phone;
}

/** Takes the animal, and gets it out of the box. */
function unpack(party, phone) {
  for (const type of ['confirm', 'shake', 'shake', 'shake']) phone.send({ type });
  party.runUntil(() => phone.view.screen.name === 'look');
}

test('the character waits for the others, and quick taps still count as three shakes', () => {
  const party = new Party();
  const [anna, ben] = [patientPhone(party, 'Anna'), patientPhone(party, 'Ben')];
  anna.send({ type: 'shake' });
  anna.send({ type: 'confirm' });
  party.run(0.1);
  for (let i = 0; i < 10; i++) anna.send({ type: 'shake' });
  party.run(3);
  assert.equal(anna.view.screen.name, 'look');
  assert.equal(heard(party, 'Shake').length, 3);
  const times = heard(party, 'PhotoAndName', 'Shake').map((entry) => entry.now);
  assert.ok(times[1] - times[0] >= 1000 && times[2] - times[1] >= 250 && times[3] - times[2] >= 250);
  anna.send({ type: 'keep' });
  party.run(0.1);
  assert.equal(anna.view.screen.name, 'waiting');
  ben.busy = true;
  party.runUntil(() => ben.view.screen.name === 'start');
  assert.equal(anna.view.screen.name, 'start');
  assert.deepEqual(anna.view.screen.players.map((player) => [player.name, player.animal]), [['Anna', 'Swine'], ['Ben', 'Horse']]);
});

test('the box stays closed if the console has missed a shake', () => {
  const party = new Party();
  const [anna] = ['Anna', 'Ben'].map((name) => patientPhone(party, name));
  const seat = party.console.seats.get(idOf(anna));
  const shakeThreeTimes = () => {
    for (let i = 0; i < 3; i++) anna.send({ type: 'shake' });
    party.run(3);
    return [heard(party, 'Shake').length, anna.view.screen.name];
  };
  anna.send({ type: 'confirm' });
  party.run(0.1);
  seat.complete = false; // as if the photo was still on its way
  assert.deepEqual(shakeThreeTimes(), [3, 'box']);
  seat.complete = true;
  assert.deepEqual(shakeThreeTimes(), [6, 'look']);
});

test('after the box, each shake changes the look until the player likes it, also if everybody else is ready', () => {
  const party = new Party();
  const anna = patientPhone(party, 'Anna');
  const shakes = (...pauses) => {
    const { length } = heard(party, 'Shake');
    for (const pause of pauses) {
      anna.send({ type: 'shake' });
      party.run(pause);
    }
    return heard(party, 'Shake').length - length;
  };
  anna.send({ type: 'confirm' });
  party.run(1.5);
  anna.send({ type: 'keep' }); // nobody has seen it yet
  assert.deepEqual([shakes(0.4, 0.4, 0.4), anna.view.screen.name], [3, 'look']);
  assert.equal([...party.console.seats.values()][0].state.screen, 23, 'the console would already start the game');
  assert.equal(shakes(0.4, 0.3, 0.27, 1), 4, 'as fast as in the official app');
  assert.equal(shakes(...Array(12).fill(0.05), 1), 4, 'faster ones do not pile up');

  anna.vanish();
  anna.connect();
  party.run(0.1);
  assert.equal(anna.view.screen.name, 'look', 'also after a reload');
  assert.equal(shakes(0.05), 1);
  assert.equal(shakes(0.05), 0, 'this one has to wait');
  anna.send({ type: 'keep' });
  assert.equal(shakes(0.4, 0.4), 0, 'and too long, because the player likes the look');
  assert.equal(anna.view.screen.name, 'start');
  anna.vanish();
  anna.connect();
  party.run(0.1);
  assert.equal(anna.view.screen.name, 'start');
});

test('somebody new at the last moment does not make the others choose again', () => {
  const party = new Party();
  const screens = () => party.phones.map((phone) => phone.view.screen.name);
  const anna = patientPhone(party, 'Anna');
  unpack(party, anna);
  anna.send({ type: 'keep' });
  const ben = patientPhone(party, 'Ben');
  assert.deepEqual(screens(), ['waiting', 'animal']);
  unpack(party, ben);
  party.run(0.1);
  assert.deepEqual(screens(), ['start', 'look'], 'Anna could already start the game, as in the official app');
  const cleo = patientPhone(party, 'Cleo');
  assert.deepEqual(screens(), ['waiting', 'look', 'animal']);
  ben.send({ type: 'keep' });
  unpack(party, cleo);
  party.run(0.1);
  assert.deepEqual(screens(), ['start', 'start', 'look']);
  anna.send({ type: 'start' });
  party.run(1);
  assert.deepEqual(screens(), ['watch', 'watch', 'watch'], 'then, it is too late for Cleo');
});

test('the console can say that shaking is over', () => {
  const party = new Party();
  const [anna] = ['Anna', 'Ben'].map((name) => patientPhone(party, name));
  unpack(party, anna);
  party.console.change([party.console.seats.get(idOf(anna))], { noShaking: true });
  party.run(0.1);
  assert.equal(anna.view.screen.name, 'watch');
});

test('whoever has to join the console again also chooses the look again', () => {
  const party = new Party();
  const anna = patientPhone(party, 'Anna');
  unpack(party, anna);
  anna.send({ type: 'keep' });
  party.runUntil(() => anna.view.screen.name === 'start');
  party.plugged = false;
  party.runUntil(() => anna.view.screen.name === 'connecting');
  party.plugged = true;
  party.runUntil(() => anna.view.screen.name === 'animal');
  unpack(party, anna);
  party.run(5);
  assert.equal(anna.view.screen.name, 'look');
});

test('after The Grand Finale, everybody opens a box again, and then the next game can start', () => {
  const party = new Party({ minigames: ['Final'], scenes: [] });
  const [anna, ben] = ['Anna', 'Ben'].map((name) => party.phone(name));
  party.runUntil(() => isOver(anna));
  for (const phone of [anna, ben]) Object.assign(phone, { busy: false, screens: [] });
  party.runUntil(() => anna.view.screen.name === 'animal' && ben.view.screen.name === 'animal');
  assert.deepEqual([anna.screens, party.room.guests.map(({ state }) => state)], [['watch', 'animal'], ['animal', 'animal']]);
  assert.deepEqual([anna, ben].map(({ view }) => view.animal), ['Swine', 'Horse'], 'the console still knows their animals');
  ben.send({ type: 'animal', animal: 4 });
  party.run(0.1);
  unpack(party, ben);
  party.run(0.1);
  assert.deepEqual([anna, ben].map(({ view }) => [view.screen.name, view.animal]), [['animal', 'Swine'], ['look', 'Cow']]);
  ben.send({ type: 'keep' });
  party.run(5);
  assert.deepEqual([anna, ben].map(({ view }) => view.screen.name), ['animal', 'waiting'], 'the console waits for Anna, although it says that she is done');
  anna.send({ type: 'confirm' });
  party.run(0.5);
  assert.equal(anna.view.screen.name, 'box');
  for (const phone of [anna, ben]) phone.busy = true;
  party.runUntil(() => isOver(anna));
  assert.deepEqual(anna.screens.slice(1, 5), ['animal', 'box', 'look', 'start']);
  assert.deepEqual(['PhotoReady', 'PhotoAndName', 'StartGame'].map((name) => heard(party, name).length), [2, 4, 2], 'nobody takes a second photo');
  assert.deepEqual([...party.console.seats.values()].filter((seat) => seat.link).map(({ name }) => name).toSorted(), ['Anna', 'Ben']);
});

test('the next game does not wait for those who have left, and somebody new can join', () => {
  const party = new Party({ minigames: ['Final'], scenes: [] });
  const [anna, ben] = ['Anna', 'Ben'].map((name) => party.phone(name));
  party.runUntil(() => anna.view?.screen.name === 'skip');
  const cleo = party.phone('Cleo');
  party.run(3);
  assert.deepEqual(cleo.view.screen, { name: 'connecting', trouble: 'no room' }, 'too late for the first game');
  ben.busy = cleo.busy = false;
  party.runUntil(() => ben.view.screen.name === 'animal' && cleo.view.screen.name === 'animal');
  assert.equal(heard(party, 'PhotoReady').length, 3, 'Cleo needs a photo');
  ben.vanish();
  unpack(party, cleo);
  cleo.send({ type: 'keep' });
  party.run(30);
  assert.deepEqual([anna, cleo].map((phone) => phone.view.screen.name), ['waiting', 'waiting'], 'Ben may still come back');
  party.runUntil(() => anna.view.screen.name === 'ready', 60);
  party.run(0.1);
  assert.deepEqual([anna, cleo].map((phone) => phone.view.screen.name), ['ready', 'ready']);
  assert.deepEqual(party.console.game.runners.filter((runner) => runner.link).map((runner) => runner.name).toSorted(), ['Anna', 'Cleo']);
});

test('says what is wrong with the console, and gets in as soon as it works', () => {
  const party = new Party();
  party.plugged = false;
  const anna = party.phone('Anna');
  party.run(5);
  assert.deepEqual(anna.view.screen, { name: 'connecting', trouble: null });
  party.run(5);
  assert.deepEqual(anna.view.screen, { name: 'connecting', trouble: 'no answer' });
  party.plugged = true;
  party.runUntil(() => anna.view.screen.name === 'animal', 10);
  party.plugged = false;
  party.run(6);
  assert.deepEqual(anna.view.screen, { name: 'connecting', trouble: 'lost' });
  party.run(8);
  assert.deepEqual(anna.view.screen, { name: 'connecting', trouble: 'no answer' });
  party.plugged = true;
  party.runUntil(() => anna.view.screen.name === 'animal', 12);
  assert.equal(party.log.filter((text) => text.includes("doesn't answer")).length, 2, 'the host hears it once each time');
});

test('the same seat in a second tab replaces the first one', () => {
  const party = new Party();
  const first = party.phone('Anna');
  first.busy = false;
  party.run(5);
  const second = party.phone('Anna', { again: true });
  second.busy = false;
  party.run(1);
  assert.deepEqual([first.elsewhere, first.online, second.elsewhere, second.online], [true, false, false, true]);
  assert.equal(second.view.screen.name, 'animal');
  assert.equal(party.console.log.filter((entry) => entry.name === 'Hello').length, 1);
  first.connect(false); // The player types the name again in the first tab.
  party.run(3);
  assert.deepEqual([second.elsewhere, second.online, first.online, first.view.screen.name], [true, false, true, 'animal']);
});

test('hangs up on phones that send nonsense or too much, and the console hears nothing of it', () => {
  const party = new Party();
  const anna = party.phone('Anna');
  party.runUntil(() => anna.view?.screen.name === 'swipe');
  const { length } = party.console.log;
  const [key, photo] = ['x'.repeat(24), inBase64(robot(6500))];
  const nonsense = ['', '{', 'null', '{"type":"ready"', '{"type":"fly"}', '{"type":"swipe","x":"1","y":0,"at":0}', '{"type":"swipe","x":1e9,"y":0,"at":0}', '{"type":"toString"}',
    ...[{ type: 'join', key: 'short', name: 'X', photo }, { type: 'join', key, name: '🦒', photo }, { type: 'join', key, name: 'X', photo: '' }, { type: 'join', key, name: 'X', photo: inBase64(robot(7000, 449)) },
      { type: 'join', key }, { type: 'back' }, { type: 'back', key: 'short' }, { type: 'back', key, name: 'X' }].map((message) => JSON.stringify(message)),
    '{"type":"shake","more":1}', '{"type":"tilt","x":1.1,"y":0,"upsideDown":false}',
    '{"type":"tilt","x":0,"y":null,"upsideDown":false}', '{"type":"tilt","x":0,"y":0}', '{"type":"button","down":1,"at":0}', '{"type":"launch","x":0,"y":-2,"shoot":true,"at":0}',
    '{"type":"launch","x":0,"y":0,"shoot":true}', '{"type":"bid","coins":-1,"item":0}', '{"type":"bid","coins":1.5,"item":0}', '{"type":"bid","coins":1,"item":21}'];
  for (const text of nonsense) {
    const eve = party.phone(`Eve${nonsense.indexOf(text)}`, { key: 'k'.repeat(24) });
    eve.vanish();
    eve.connect = () => {};
    const socket = party.openSocket(eve);
    let closed = false;
    eve.closed = () => { closed = true; };
    socket.send(text);
    party.run(0.1);
    assert.deepEqual([closed, eve.unknown], [true, false], text);
  }
  // A phone without a seat can't do anything.
  assert.ok(party.console.log.slice(length).every((entry) => entry.name === 'Swipe'));

  anna.busy = false;
  for (let i = 0; i < 1000; i++) anna.swipe(0.3, 0);
  party.run(0.2);
  assert.equal(anna.online, false);
  assert.ok(party.console.log.slice(length).length < 300);
});

test('inputs that do not fit the screen are ignored', () => {
  const party = new Party();
  const anna = party.phone('Anna');
  anna.busy = false;
  party.runUntil(() => anna.view?.screen.name === 'animal');
  const { length } = party.console.log;
  for (const message of [{ type: 'ready' }, { type: 'start' }, { type: 'shake' }, { type: 'keep' }, { type: 'swipe', x: 1, y: 0, at: 0 }, { type: 'sabotage', victim: idOf(anna) }, { type: 'steady' },
    { type: 'tilt', x: 1, y: 0, upsideDown: false }, { type: 'button', down: true, at: 0 }, { type: 'launch', x: 0, y: 1, shoot: true, at: 0 }, { type: 'bid', coins: 0, item: 0 }]) anna.send(message);
  party.run(2);
  assert.equal(party.console.log.length, length);
  assert.equal(anna.online, true);
});

test('a double tap counts once', () => {
  const party = new Party();
  const [anna, ben] = [party.phone('Anna'), party.phone('Ben', { lazy: true })];
  const twice = (phone, message) => { phone.send(message); phone.send(message); };
  const count = (name) => party.console.log.filter((entry) => entry.name === name).length;
  party.runUntil(() => anna.view?.screen.name === 'start');
  anna.busy = ben.busy = false;
  twice(anna, { type: 'start' });
  party.runUntil(() => ben.view.screen.name === 'ready');
  twice(ben, { type: 'ready' });
  twice(anna, { type: 'ready' });
  party.runUntil(() => ben.view.screen.name === 'sabotage');
  twice(ben, { type: 'sabotage', victim: ben.view.screen.runners[0].id });
  party.run(1);
  assert.deepEqual([count('StartGame'), count('ReadyButton'), count('Sabotage')], [1, 2, 1]);
});

test('measures correctly again soon after the clock of a phone has stopped for a while', () => {
  const clock = new ClockDifference();
  for (let now = 0; now < 20_000; now += 1000) clock.add(now, now + 5000 + 3, now + 6);
  assert.equal(clock.toOurs(5500), 500);
  for (let now = 60_000; now < 63_000; now += 1000) clock.add(now, now - 25_000 + 5, now + 10);
  assert.equal(clock.toOurs(36_000), 61_000);
});

test('a finger that waits at the launcher shoots only once', () => {
  const party = new Party({ minigames: ['Kings'], referee: null });
  const anna = party.phone('Anna', { lazy: true });
  party.runUntil(() => anna.view?.screen.name === 'launcher' && anna.view.screen.ready);
  for (const y of [0.2, 0.4, 0.6]) anna.launch(0, y, false);
  for (let i = 0; i < 2; i++) anna.launch(0, 0.6, true);
  anna.launch(0, 0.1, false);
  party.run(1);
  assert.deepEqual(heard(party, 'Launcher').map(({ values }) => [Math.round(values.pull.y * 10), values.shoot]), [[2, false], [4, false], [6, false], [6, true]]);
  party.run(1.5);
  anna.launch(0, 0.6, true);
  party.run(0.1);
  assert.equal(heard(party, 'Launcher').length, 5, 'but if the console does nothing, the player can try again');
  assert.deepEqual(party.inputs.map(({ player, kind }) => [player, kind]), Array(2).fill(['Anna', 'shot']));
});

test('finds the delays that we add on purpose, whatever the clock of the phone says', () => {
  for (const [slow, wifi] of [[0, [2, 4]], [40, [2, 4]], [0, [30, 34]], [25, [10, 60]]]) {
    const party = new Party({ wifi });
    party.phone('Anna', { slow, clock: -5000.25 });
    party.runUntil(() => party.inputs.length >= 60);
    const latencies = party.inputs.map((input) => input.latency);
    const { median, worst } = summarize(latencies);
    const [shortest, longest] = [slow + wifi[0], slow + wifi[1]];
    // The two ways of the quickest ping can differ, and the simulation counts in steps of 5 ms.
    assert.ok(median > shortest - 5 && median < longest + 10, `${median} ms instead of ${shortest} to ${longest}`);
    assert.ok(worst < longest + 15);
  }
});
