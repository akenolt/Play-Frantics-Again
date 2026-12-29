import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ackedMessages, readPacket } from '../protocol/transport.ts';
import { playerId } from '../relay/player-id.ts';
import { TIMELINE } from './five-players.mjs';
import * as onePlayer from './one-player.mjs';
import * as twoPlayers from './two-players.mjs';
import { PLAYER } from './samples.mjs';
import { conversation as timedConversation, PHOTO, Simulation } from './simulation.mjs';

/** What the app sent in the recording, from joining to the finished character. */
const RECORDED = ['Ready', 'Hello', 'ScenesLoaded', 'PhotoReady', 'PickAnimal', 'PhotoAndName', 'Shake', 'Shake', 'Shake'];
const OTHER = 'fedcba98-7654-4321-8fed-cba987654321';
const ABSENT = '00112233-4455-4677-8899-aabbccddeeff';

/** Rules for every single packet. They come from the recording and don't use anything from the connection itself. */
function checkTraffic(traffic) {
  const contents = new Map();
  const arrived = new Set();
  const waitingForAck = [];
  let last = null;
  let newestPing = null;
  let pings = [];
  for (const { now, from, bytes } of traffic) {
    const packet = readPacket(bytes);
    if (from === 'console') {
      if (packet.kind === 'ping') newestPing = { sent: packet.sent, now };
      if (packet.kind === 'data') for (const { messageId } of packet.messages) { arrived.add(messageId); waitingForAck.push(now); }
      continue;
    }
    assert.ok(bytes.length <= 1396, 'the biggest packet of the app has 1396 bytes');
    if (last) {
      assert.equal(packet.packetId, (last.packetId + 1) & 0xffff, 'packets are numbered without gaps');
      assert.equal(packet.sessionId, last.sessionId);
    }
    last = packet;
    if (packet.kind === 'ping') {
      if (pings.length > 0) {
        assert.equal(packet.lastReceived, newestPing.sent);
        assert.ok(Math.abs(packet.sinceReceived - (now - newestPing.now)) <= 1);
      }
      pings.push(now);
    }
    if (packet.kind !== 'data') continue;
    assert.ok(waitingForAck.every((time) => now - time <= 15), 'every message is acked within 15 milliseconds');
    waitingForAck.length = 0;
    assert.equal(packet.ack.messageId % 8, 0, 'the window of an ack ends at a multiple of 8');
    const window = Array.from({ length: 32 }, (_, i) => packet.ack.messageId - 31 + i);
    assert.deepEqual(ackedMessages(packet.ack), window.filter((id) => arrived.has(id)), 'acks name exactly what has arrived');
    assert.ok(Math.max(0, ...arrived) <= packet.ack.messageId);
    for (const { messageId, orderId, payloads } of packet.messages) {
      const known = contents.get(messageId);
      if (known) assert.deepEqual(payloads, known, 'a repeat has the same content');
      else assert.equal(messageId, contents.size + 1, 'messages are numbered without gaps');
      assert.equal(orderId, messageId & 0xff);
      contents.set(messageId, payloads);
    }
  }
  const gaps = pings.slice(1).map((now, i) => now - pings[i]);
  assert.equal(gaps[0], 100);
  assert.ok(gaps.slice(1).every((gap) => gap === 1500), 'a ping every 1.5 seconds');
}

test('joins like the app and stays for five minutes', () => {
  const simulation = new Simulation();
  const player = simulation.join({ playerId: PLAYER });
  simulation.run(315);
  assert.deepEqual(simulation.console.log.map((entry) => entry.name), RECORDED);
  const introduction = simulation.console.log[1].values;
  assert.deepEqual(introduction, { id: PLAYER, product: 'MobilesV2', build: 22241 });
  const { animal, name, photo, shakes, state, link } = simulation.console.seats.get(PLAYER);
  assert.deepEqual({ animal, name, photo, shakes }, { animal: 0, name: 'ROBOT', photo: PHOTO, shakes: 3 });
  assert.equal(state.gotAnimal, true);
  assert.ok(link, 'the console still knows the player');
  const [loaded, ...actions] = simulation.console.log.slice(2).map((entry) => entry.now);
  assert.deepEqual(actions.map((now, i) => Math.floor((now - (actions[i - 1] ?? loaded)) / 100) / 10), [2, 2, 1.5, 2.6, 0.4, 0.4], 'pauses like a person');
  assert.deepEqual([player.connection.state, player.script.finished, player.problems], ['connected', true, []]);
  checkTraffic(player.traffic);
});

/** What a player and the console said to each other, in the form of one-player.mjs: without the times. */
const conversation = (player, names) => timedConversation(player, names).map(([, ...message]) => message);

/** The PS5 was in its tutorial mode, which the fake console doesn't have. It makes no difference on this screen. */
const withoutTutorial = (messages) => messages.map(([from, name, { asTutorial, ...values }]) => [from, name, values]);

/** A conversation by subject, because it's a matter of milliseconds which of two players acts first. */
function bySubject(messages) {
  const subjects = Object.groupBy(messages, ([from, name, { id = '' }]) => (from === 'player' ? from : `${name} ${id}`.trim()));
  const [first = {}, ...changes] = (subjects.State ?? []).map(([, , values]) => values);
  const history = (field) => [first, ...changes].map((state) => state[field]).filter((value) => value !== undefined)
    .filter((value, i, all) => JSON.stringify(value) !== JSON.stringify(all[i - 1]));
  return { ...subjects, State: Object.fromEntries(Object.keys(first).map((field) => [field, history(field)])) };
}

test('the same conversations as with the PS5 on 2026-12-22: first one player, then two', () => {
  const simulation = new Simulation({ animals: [0, 4] });
  simulation.console.seats.set(ABSENT, { id: ABSENT, link: null, animal: 0, name: '?', photo: new Uint8Array(2894) });
  const names = { [PLAYER]: 'ROBOT', [OTHER]: 'ROBOT2', [ABSENT]: 'OTHER' };
  const alone = simulation.join({ playerId: PLAYER, animal: 2 });
  simulation.run(315);
  assert.deepEqual(withoutTutorial(conversation(alone, names)), withoutTutorial(onePlayer.CONVERSATION));
  alone.connection.leave();
  simulation.run(10);

  const first = simulation.join({ playerId: PLAYER, animal: 0 });
  simulation.run(2.08);
  const second = simulation.join({ playerId: OTHER, name: 'ROBOT2', animal: 2 });
  simulation.run(315);
  assert.deepEqual(bySubject(withoutTutorial(conversation(first, names))), bySubject(withoutTutorial(twoPlayers.ROBOT)));
  assert.deepEqual(bySubject(withoutTutorial(conversation(second, names))), bySubject(withoutTutorial(twoPlayers.ROBOT2)));
  const [selected, sentPhoto] = ['PickAnimal', 'PhotoAndName'].map((name) => simulation.console.log.findLast((entry) => entry.port === first.port && entry.name === name).now);
  assert.ok(sentPhoto - selected > 1700, 'with several photos to send, the console takes longer than the 1.5 seconds that the player waits anyway');
});

test('the same conversations as with the PS5 on 2026-12-22: five players come and go', () => {
  const simulation = new Simulation({ animals: [0, 0, 2] });
  const names = Object.fromEntries(['OTHER', 'ROBOT', 'ROBOT2', 'ROBOT3', 'ROBOT4', 'ROBOT5'].map((name) => [playerId(name), name]));
  for (const [name, animal, size] of [['OTHER', -1, 2894], ['ROBOT', 0, PHOTO.length], ['ROBOT2', 2, PHOTO.length]]) {
    simulation.console.seats.set(playerId(name), { id: playerId(name), link: null, animal, name: '?', photo: new Uint8Array(size) });
  }
  const players = {};
  const start = simulation.now;
  for (const [time, who, from, name, values] of TIMELINE) {
    if (from !== 'player' || name === 'Hello' || name === 'ScenesLoaded') continue; // the player sends these two without being told
    simulation.run(time - (simulation.now - start) / 1000);
    if (name === 'Ready') {
      players[who] = simulation.join({ playerId: playerId(who.split(' ')[0]) });
      players[who].script.tick = () => {}; // instead, everything happens at the same time as in the recording
    } else if (name === 'leaves') players[who].connection.leave();
    else players[who].session.send('Cust', name, values.photo ? { ...values, photo: PHOTO } : values, simulation.now);
  }
  for (const [who, entries] of Object.entries(Object.groupBy(TIMELINE, (entry) => entry[1]))) {
    const { goodbye, leaves, message } = Object.groupBy(entries.map((entry) => entry.slice(2)), ([, name]) => (['goodbye', 'leaves'].includes(name) ? name : 'message'));
    assert.deepEqual(players[who].connection.ending, goodbye ? { by: 'console', reason: 'Ok' } : { by: 'player', reason: 'left' }, who);
    assert.deepEqual(bySubject(withoutTutorial(conversation(players[who], names))), bySubject(withoutTutorial(message)), who);
  }
});

for (const network of [{ loss: 0.005, repeats: 0.01, delay: [1, 30] }, { loss: 0.3, repeats: 0.1, delay: [1, 120] }]) {
  test(`with ${network.loss * 100} % lost packets, every message still arrives once and in order`, () => {
    for (let seed = 1; seed <= 20; seed++) {
      const simulation = new Simulation({ seed, ...network });
      const player = simulation.join({ playerId: PLAYER });
      simulation.run(25);
      assert.deepEqual(simulation.console.log.map((entry) => entry.name), RECORDED, `seed ${seed}`);
      assert.deepEqual([player.script.finished, player.problems], [true, []]);
    }
  });
}

test('survives an outage of 4 seconds, and comes back to the old seat after a longer one', () => {
  const simulation = new Simulation();
  const outage = (seconds) => {
    simulation.offline = true;
    simulation.run(seconds);
    simulation.offline = false;
  };
  const player = simulation.join({ playerId: PLAYER });
  simulation.run(20);
  outage(4);
  simulation.run(20);
  assert.equal(player.connection.state, 'connected');
  outage(6);
  assert.deepEqual(player.connection.ending, { by: 'network', reason: 'silence' });
  assert.equal(simulation.console.seats.get(PLAYER).link, null);

  const again = simulation.join({ playerId: PLAYER });
  simulation.run(20);
  assert.deepEqual([again.connection.state, again.script.finished], ['connected', true]);
  assert.equal(simulation.console.seats.size, 1);
  assert.deepEqual(simulation.console.log.slice(RECORDED.length).map((entry) => entry.name), RECORDED, 'makes the character again');
});

test('a name always gets the same ID, which looks like the ones that the app makes', () => {
  assert.match(playerId('ROBOT'), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(playerId('ROBOT'), playerId('ROBOT'));
  assert.notEqual(playerId('ROBOT'), playerId('Robot'));
});

test('two players at once get different animals', () => {
  const simulation = new Simulation({ delay: [1, 40] });
  const players = [simulation.join({ playerId: PLAYER, name: 'ROBOT' }), simulation.join({ playerId: OTHER, name: 'ANDROID' })];
  simulation.run(30);
  const seats = [PLAYER, OTHER].map((id) => simulation.console.seats.get(id));
  assert.deepEqual(seats.map((seat) => [seat.name, seat.shakes]), [['ROBOT', 3], ['ANDROID', 3]]);
  assert.notEqual(seats[0].animal, seats[1].animal);
  for (const [i, { script, traffic }] of players.entries()) {
    assert.equal(script.finished, true);
    const data = traffic.filter((entry) => entry.from === 'player').map((entry) => readPacket(entry.bytes)).filter((packet) => packet.kind === 'data');
    assert.ok(data.every((packet) => packet.connectionId === seats[i].link.connection), 'everyone uses the number that the console gave them');
  }
});

test('a player who comes later picks a free animal', () => {
  const simulation = new Simulation();
  simulation.join({ playerId: PLAYER });
  simulation.run(15);
  simulation.join({ playerId: OTHER });
  simulation.run(15);
  assert.deepEqual([PLAYER, OTHER].map((id) => simulation.console.seats.get(id)).map((seat) => [seat.animal, seat.state.gotAnimal]), [[0, true], [1, true]]);
});

test('keeps the animal from the console if somebody else has the wanted one', () => {
  const simulation = new Simulation({ animals: [9, 8] });
  simulation.join({ playerId: PLAYER, animal: 11 });
  simulation.run(5);
  const late = simulation.join({ playerId: OTHER, animal: 11 });
  simulation.run(30);
  assert.deepEqual([PLAYER, OTHER].map((id) => simulation.console.seats.get(id)).map((seat) => [seat.animal, seat.state.gotAnimal]), [[11, true], [8, false]]);
  assert.equal(late.script.finished, true);
});

test('asks for no other animal if the console gives it the wanted one', () => {
  const simulation = new Simulation({ animals: [9] });
  simulation.join({ playerId: PLAYER, animal: 9 });
  simulation.run(20);
  assert.deepEqual(simulation.console.log.map((entry) => entry.name), RECORDED.filter((name) => name !== 'PickAnimal'));
});

test("a finished player doesn't wait for a slow one", () => {
  const simulation = new Simulation();
  const quick = simulation.join({ playerId: PLAYER });
  const slow = simulation.join({ playerId: OTHER });
  slow.script.tick = () => {};
  simulation.run(60);
  assert.deepEqual([quick.script.finished, quick.session.screen('Cust')], [true, 'MAKE_CHARACTER']);
  delete slow.script.tick;
  simulation.run(20);
  assert.deepEqual([quick, slow].map((player) => player.session.screen('Cust')), ['ALL_DONE', 'ALL_DONE'], 'the console waits for both');
});

test('gives up if the console never shows the avatar screen', () => {
  const simulation = new Simulation();
  simulation.console.receive = ((receive) => function (bytes, port, now) {
    if (readPacket(bytes).kind !== 'data') receive.call(this, bytes, port, now);
  })(simulation.console.receive);
  const player = simulation.join({ playerId: PLAYER });
  simulation.run(20);
  assert.equal(player.script.stuck, 'the avatar screen');
});
