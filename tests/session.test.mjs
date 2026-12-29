import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeMessage, encodeMessage, messageType, splitMessages } from '../protocol/messages.ts';
import { Session } from '../protocol/session.ts';
import { PLAYER } from './samples.mjs';

const from = (level, name, values) => splitMessages(encodeMessage(messageType(name, level), values)).map(decodeMessage)[0];
const scenes = (...names) => from(null, 'SceneList', { scenes: names.map((name) => ({ name, loadAdditively: false, isLoading: true, started: false })) });

function newSession() {
  const sent = [];
  const connection = { send: (messages) => sent.push(...messages.flatMap((m) => splitMessages(m).map(decodeMessage))) };
  return { session: new Session(connection, PLAYER), sent };
}

test('a level is confirmed after 0.4 seconds, and only the newest one', () => {
  const { session, sent } = newSession();
  session.receive(scenes('Prison'), 0);
  session.receive(scenes('Walk', 'Secret'), 300);
  for (let now = 0; now <= 2000; now += 10) session.tick(now);
  assert.deepEqual(sent.map((m) => [m.name, m.values.scenes]), [['ScenesLoaded', ['Walk', 'Secret']]]);
  assert.deepEqual(session.levels, ['Walk', 'Secret']);
});

test('state: changes need a full state first, and a new full state replaces everything', () => {
  const { session } = newSession();
  session.receive(from('Jog', 'State', { screen: 10 }), 0);
  assert.equal(session.screen('Jog'), null);
  session.receive(from('Jog', 'State', { isFull: true, coins: 3, screen: 2 }), 0);
  session.receive(from('Jog', 'State', { screen: 10 }), 0);
  session.receive(from('Walk', 'State', { isFull: true, screen: 2 }), 0);
  assert.deepEqual([session.screen('Jog'), session.state('Jog').coins, session.screen('Walk')], ['SWIPING', 3, 'WATCH_TV']);
  session.receive(from('Jog', 'State', { isFull: true, screen: 11 }), 0);
  assert.deepEqual([session.screen('Jog'), session.state('Jog').coins], ['OUT', undefined]);
});

test('players and pauses are remembered', () => {
  const { session, sent } = newSession();
  session.receive(from(null, 'Pause', { isPaused: true }), 0);
  assert.equal(session.paused, true);
  session.send('Cust', 'PickAnimal', { animal: 6 }, 0);
  assert.deepEqual([sent[0].name, sent[0].values], ['PickAnimal', { animal: 6 }]);
});
