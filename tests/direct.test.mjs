// The relay's half of a direct connection. The other half of the library werift plays the phone.

import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { after, before, describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { FAST, SAFE, Texts } from '../relay/channels.ts';
import { createIdentity, openDoor } from '../relay/direct.ts';
import { DirectPhone, until } from './direct-phone.mjs';
import { FIRST_HELLO, QUESTION_PASSWORD, QUESTIONS } from './samples.mjs';
import { randomNumbers } from './simulation.mjs';

const HOST = '127.0.0.1';

/** Everything that the relay hears from one phone. */
class Guest {
  texts = [];
  closed = 0;
  constructor(connection) {
    this.connection = connection;
    connection.listener = { message: (text) => { this.texts.push(text); this.onText?.(text); }, close: () => { this.closed++; } };
  }
}

/** Stands between a phone and the relay, and loses packets in both directions. */
async function openBadWifi(target) {
  const random = randomNumbers(1);
  const [near, far] = [createSocket('udp4'), createSocket('udp4')];
  const wifi = { loss: 0, lost: 0, close() { near.close(); far.close(); } };
  let phone;
  const pass = (send) => { if (random() < wifi.loss) wifi.lost++; else send(); };
  near.on('message', (packet, from) => { phone = from; pass(() => far.send(packet, target, HOST)); });
  far.on('message', (packet) => pass(() => near.send(packet, phone.port, phone.address)));
  for (const socket of [near, far]) await once(socket.bind(0, HOST), 'listening');
  return Object.assign(wifi, { port: near.address().port });
}

describe('a direct connection', () => {
  let door;
  let identity;
  let facts;
  let guests;
  const trouble = [];
  const phones = [];

  before(async () => {
    identity = await createIdentity();
    door = await openDoor({ identity, host: HOST, ports: [0], onPhone: (connection) => guests.push(new Guest(connection)), log: (text) => trouble.push(text) });
    facts = { address: HOST, port: door.port, password: identity.password, fingerprint: door.fingerprint };
  });
  after(async () => {
    await Promise.all(phones.map((phone) => phone.close()));
    door.close();
  });
  const enter = async ({ password = identity.password, ...others } = {}) => {
    const phone = await new DirectPhone().connect({ ...facts, ...others });
    phones.push(phone);
    phone.send(SAFE, password);
    return phone;
  };

  test('carries texts both ways, for several phones at one port', async () => {
    guests = [];
    const [anna, ben] = [await enter(), await enter()];
    await until(() => guests.length === 2);
    anna.send(SAFE, 'Hi, I am Anna');
    ben.send(FAST, 'and I am Ben 🐘');
    await until(() => guests.every((guest) => guest.texts.length > 0));
    assert.deepEqual(guests.map((guest) => guest.texts), [['Hi, I am Anna'], ['and I am Ben 🐘']]);
    const long = 'x'.repeat(15_000);
    guests[0].connection.send(long, { lane: null, once: false });
    guests[1].connection.send('look', { lane: 0, once: false });
    guests[1].connection.send('and forget', { lane: 7, once: true });
    await until(() => anna.received.length > 0 && ben.received.length === 5);
    assert.deepEqual(anna.received, [[SAFE, long]]);
    assert.deepEqual(ben.received.toSorted(), [[SAFE, '0:1 look'], [FAST, '0:1 look'], [FAST, '0:1 look'], [FAST, '0:1 look'], [FAST, '7:1 and forget']]);
  });

  test('takes only one of the copies of an urgent text', async () => {
    guests = [];
    const phone = await enter();
    const texts = new Texts((channel, text) => phone.send(channel, text));
    for (const text of ['one', 'two', 'three']) {
      texts.send(text, { lane: 1, once: false });
      texts.send(`after ${text}`);
      await sleep(5);
    }
    await until(() => guests[0].texts.length === 6);
    await sleep(100);
    assert.deepEqual(guests[0].texts, ['one', 'after one', 'two', 'after two', 'three', 'after three']);
  });

  test('an urgent text replaces the older ones, but only on its own lane', () => {
    const [sent, texts] = [[], new Texts((channel, text) => sent.push(text))];
    for (const [text, lane] of [['left', 1], ['down', 2], ['right', 1], ['up', 2]]) texts.send(text, { lane, once: true });
    const [left, down, right, up] = sent;
    const other = new Texts(() => {});
    assert.deepEqual([right, left, down, right, 'safe', up, down].map((text) => other.receive(text)), ['right', null, 'down', null, 'safe', 'up', null]);
  });

  test('lets nobody in without the password', async () => {
    guests = [];
    const stranger = await enter({ password: 'x' }); // knew how to sign the question, but not the password itself
    await until(() => !stranger.isOpen);
    assert.deepEqual(guests, []);
    // Without the right password or fingerprint, there's no connection at all.
    const others = [{ password: '0'.repeat(32) }, { fingerprint: facts.fingerprint.replace(/^../, (byte) => (byte === '00' ? '01' : '00')) }].map(async (wrong) => {
      const phone = new DirectPhone();
      phones.push(phone);
      return Promise.race([phone.connect({ ...facts, ...wrong }).then(() => 'connected'), sleep(700, 'still waiting')]);
    });
    assert.deepEqual(await Promise.all(others), ['still waiting', 'still waiting']);
    await until(() => trouble.length > 1); // a busy computer needs longer
    assert.deepEqual(trouble, ['A phone wants to connect directly, from 127.0.0.1.', 'The direct connection to a phone failed: dtls received fatal alert: BadCertificate']);
  });

  test('answers the first packets of a real iPhone', async () => {
    const other = await openDoor({ identity: { ...identity, password: QUESTION_PASSWORD }, host: HOST, ports: [0], onPhone() {} });
    const iphone = createSocket('udp4');
    const answers = [];
    iphone.on('message', (packet) => answers.push(packet));
    for (const packet of [QUESTIONS.first, FIRST_HELLO]) {
      const count = answers.length;
      iphone.send(packet, other.port, HOST);
      await until(() => answers.length > count);
    }
    assert.equal(answers[0].readUInt16BE(), 0x0101, 'yes, we are here');
    assert.deepEqual([answers[1][0], answers[1][13]], [22, 3], 'a HelloVerifyRequest, as in the trial');
    iphone.close();
    other.close();
  });

  test('says goodbye on both sides', async () => {
    guests = [];
    const [first, second] = [await enter(), await enter()];
    await until(() => guests.length === 2);
    first.send(SAFE, 'the last words');
    await first.close();
    await until(() => guests[0].closed === 1);
    assert.deepEqual(guests[0].texts, ['the last words']);

    guests[1].connection.send('the relay goes', { lane: null, once: false });
    guests[1].connection.close();
    assert.equal(guests[1].closed, 1);
    second.send(SAFE, 'too late');
    await until(() => !second.isOpen);
    assert.deepEqual(second.received, [[SAFE, 'the relay goes']]);
    assert.deepEqual([guests[1].texts, guests[1].closed], [[], 1]);
  });

  test('loses nothing important in a bad Wi-Fi', async (t) => {
    guests = [];
    const wifi = await openBadWifi(door.port);
    t.after(() => wifi.close());
    const phone = await enter({ port: wifi.port });
    await until(() => guests.length === 1);
    const [guest] = guests;
    wifi.loss = 0.1;
    const texts = new Texts((channel, text) => phone.send(channel, text));
    const arrivals = new Map();
    guest.onText = (text) => arrivals.set(text, performance.now());
    const departures = [];
    const pauses = monitorEventLoopDelay({ resolution: 1 }); // on a busy computer, this test is late itself
    pauses.enable();
    for (let n = 0; n < 50; n++) {
      departures.push(performance.now());
      texts.send(`swipe ${n}`, { lane: 1, once: false });
      if (n % 10 === 0) texts.send(`button ${n}`);
      await sleep(20);
    }
    await until(() => arrivals.has('button 40'), 10_000);
    const names = [...arrivals.keys()];
    assert.deepEqual(names.filter((name) => name.startsWith('button')), ['button 0', 'button 10', 'button 20', 'button 30', 'button 40']);
    const swipes = names.filter((name) => name.startsWith('swipe')).map((name) => Number(name.slice(6)));
    assert.deepEqual(swipes, swipes.toSorted((a, b) => a - b), 'in the right order');
    pauses.disable();
    const limit = 60 + pauses.max / 1e6;
    const late = departures.filter((time, n) => !(arrivals.get(`swipe ${n}`) - time < limit));
    assert.ok(late.length <= 3, `${late.length} of 50 swipes were late or lost`); // one in a thousand loses all its copies
    assert.ok(wifi.lost > 20, `${wifi.lost} lost packets`);
  });

  test('hangs up on phones that send too much', async () => {
    guests = [];
    const phone = await enter();
    await until(() => guests.length === 1);
    phone.send(SAFE, 'x'.repeat(20_001));
    await until(() => !phone.isOpen);
    assert.deepEqual([guests[0].texts, guests[0].closed], [[], 1]);
  });

  test('hangs up on phones that send nonsense, and goes on', { timeout: 10_000 }, async () => {
    // Chunks with lengths that can't be right, and one of a kind that doesn't exist.
    for (const chunk of ['0003 0000', '0400 0008 0001 0000', '0100 0018 00000001 00100000 0001 0001 00000001 8008 0000', '0300 0008 00000001', '9900 0004']) {
      guests = [];
      const phone = await enter();
      await until(() => guests.length === 1);
      await phone.sendChunk(chunk);
      await until(() => !phone.isOpen);
      assert.equal(guests[0].closed, 1);
    }
  });
});
