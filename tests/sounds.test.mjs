// The page's sounds, without a browser. Only ears can tell if they're nice.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { RATE, render, soundOf, SOUNDS } from '../web/sounds.ts';
import { Speaker } from '../web/speaker.ts';

const NAMES = Object.keys(SOUNDS);

/** The same numbers in each run. */
function dice(seed) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

/** How much of a sound's energy is above this frequency. */
function shareAbove(samples, frequency) {
  const energy = (values) => values.reduce((sum, value) => sum + value * value, 0);
  const slowness = Math.exp((-2 * Math.PI * frequency) / RATE);
  let [low, high] = [0, 0];
  return energy(samples.map((sample) => {
    high = slowness * (high + sample - low);
    low = sample;
    return high;
  })) / energy(samples);
}

test('no sound is louder than a loudspeaker can be, and none ends with a click', () => {
  for (const name of NAMES) {
    for (const seed of [1, 2, 3]) {
      const samples = render(name, dice(seed));
      assert.equal(samples.length, SOUNDS[name].length * RATE);
      assert.ok(Math.abs(Math.max(...samples.map(Math.abs)) - SOUNDS[name].peak) < 0.01 && SOUNDS[name].peak <= 1, name);
      assert.ok(samples.slice(-20).every((sample) => Math.abs(sample) < 0.01), name);
    }
  }
});

test('the small loudspeaker of a phone can play them', () => {
  for (const name of NAMES) assert.ok(shareAbove(render(name, dice(1)), 250) > 0.5, name);
});

test('the phone rings twice, and then it dies away before it starts again', () => {
  const samples = render('ring');
  const loudness = Array.from({ length: 6 }, (_, half) => Math.max(...samples.subarray((half * RATE) / 2, ((half + 1) * RATE) / 2).map(Math.abs)));
  assert.ok(loudness.slice(0, 4).every((loud) => loud > 0.25), String(loudness));
  assert.ok(loudness.at(-1) < 0.1, String(loudness));
});

test('the fox says something else on each phone', () => {
  assert.notDeepEqual(render('fox', dice(1)), render('fox', dice(2)));
  assert.deepEqual(render('fox', dice(1)), render('fox', dice(1)));
});

test('each screen on which there is something to do makes itself heard', () => {
  const sound = (screen, isNew = false) => soundOf(screen, isNew);
  assert.deepEqual([sound({ name: 'call' }), sound({ name: 'mission' })], ['ring', 'fox']);
  for (const name of ['ready', 'calibrate', 'swipe', 'auction', 'sabotage', 'give', 'trap']) assert.equal(sound({ name }), 'ding', name);
  assert.deepEqual(['free', 'blocked', null].map((button) => sound({ name: 'play', button })), ['ding', 'ding', null], 'without a button, there is only the tilt');
  assert.deepEqual([false, true].map((ready) => sound({ name: 'launcher', ready })), [null, 'ding']);
  for (const name of ['animal', 'box', 'look', 'waiting', 'start', 'watch', 'crowns', 'countdown', 'finish', 'result']) assert.equal(sound({ name }), null, name);
  const connecting = (trouble, isNew) => sound({ name: 'connecting', trouble }, isNew);
  assert.deepEqual([connecting(null, true), connecting('no answer', true), connecting(null, false)], ['scan', null, null]);
});

/** The browser: what the page listens to, and what comes out of its loudspeaker. */
let listeners;
let playing;
let vibrations;
/** What the browser does when a page wants to start its sound. */
let allows;

class Context {
  state = 'suspended';
  currentTime = 0;
  destination = 'loudspeaker';
  constructor() { Context.last = this; }
  async resume() { if (allows) this.state = 'running'; }
  createBuffer(channels, length, rate) { return { length, rate, copyToChannel(samples) { this.samples = samples; } }; }
  createGain() { return { gain: { setTargetAtTime() {} }, connect(to) { return to; } }; }
  createBufferSource() {
    const source = {
      connect: (to) => to,
      start: () => playing.push(source),
      stop: () => { source.isStopped = true; },
    };
    return source;
  }
}

/** The names of all sounds that the player hears now, or would hear if none of them ended by itself. */
const heard = () => playing.filter(({ isStopped }) => !isStopped).map(({ buffer }) => NAMES.find((name) => buffer.length === SOUNDS[name].length * RATE));
const tap = () => listeners.click();
const wait = (milliseconds) => mock.timers.tick(milliseconds);

beforeEach(() => {
  [listeners, playing, vibrations, allows] = [{}, [], [], true];
  globalThis.document = { hidden: false, addEventListener: (name, listener) => { listeners[name] = listener; } };
  globalThis.AudioContext = Context;
  navigator.audioSession = { type: 'auto' };
  mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
  mock.timers.reset();
  delete globalThis.document;
  delete globalThis.AudioContext;
  delete navigator.audioSession;
  delete navigator.vibrate;
});

test('stays silent until the first tap, as the browser wants it', () => {
  const speaker = new Speaker(true);
  speaker.show('ding', true);
  speaker.play('thud');
  assert.deepEqual(heard(), []);
  tap();
  assert.deepEqual(heard(), [], 'nothing old comes later');
  speaker.play('thud');
  assert.deepEqual(heard(), ['thud']);
});

test('rings until the player answers', () => {
  const speaker = new Speaker(true);
  tap();
  speaker.show('ring', true);
  for (let i = 0; i < 3; i++) speaker.show('ring', false); // the page has changed, but not the screen
  wait(20_000);
  assert.deepEqual([heard(), playing[0].loop], [['ring'], true]);
  speaker.show('fox', true);
  wait(3000);
  assert.deepEqual([heard(), playing[1].loop], [['fox'], false]);
  speaker.show(null, true);
  wait(200);
  assert.deepEqual(heard(), []);
});

test('an iPhone on silent plays only the call', () => {
  const speaker = new Speaker(true);
  const types = [];
  for (const name of ['ding', 'ring', 'fox', null, 'ding']) {
    speaker.show(name, true);
    types.push(navigator.audioSession.type);
  }
  assert.deepEqual(types, ['auto', 'playback', 'playback', 'auto', 'auto']);
  delete navigator.audioSession; // only Safari has it
  speaker.show('ring', true);
});

test('two screens in a row with something to do are two sounds, and a pause ends them', () => {
  const speaker = new Speaker(true);
  tap();
  speaker.show('ding', true);
  speaker.show('ding', false);
  assert.equal(playing.length, 1);
  speaker.show('ding', true);
  assert.equal(playing.length, 2);
  assert.equal(playing[0].buffer, playing[1].buffer, 'calculated only once');
  speaker.show('ring', true);
  speaker.show(null, false); // the same screen, but somebody has paused the game
  wait(200);
  assert.deepEqual(heard(), []);
  speaker.show('ring', false);
  assert.deepEqual(heard(), ['ring']);
});

test('nobody has to call a player who is using the phone, except for the fox', () => {
  const speaker = new Speaker(true);
  tap();
  speaker.show('ding', true, true);
  speaker.show('ding', false, false); // something else on the page has changed a while later
  assert.deepEqual(heard(), []);
  speaker.show('ring', true, true);
  assert.deepEqual(heard(), ['ring']);
});

test('what the browser does not play in time never comes, except for the ringing', async () => {
  const speaker = new Speaker(true);
  tap();
  await null;
  Context.last.state = 'interrupted'; // a phone call, for example
  allows = false;
  speaker.play('thud');
  speaker.show('ring', true);
  wait(1000);
  assert.deepEqual(heard(), ['ring']);
  allows = true;
  listeners.visibilitychange(); // the player is back
  assert.equal(Context.last.state, 'running');
});

test('wakes up neither before the first tap nor in the background', () => {
  Context.last = null;
  new Speaker(true);
  listeners.visibilitychange();
  assert.equal(Context.last, null);
  document.hidden = true;
  tap();
  assert.equal(Context.last, null);
});

test('the player can turn the sound off and on, also while the phone is ringing', () => {
  const speaker = new Speaker(false);
  tap();
  speaker.show('ring', true);
  assert.deepEqual(heard(), []);
  speaker.isOn = true;
  assert.deepEqual(heard(), ['ring']);
  speaker.isOn = false;
  speaker.play('thud');
  wait(200);
  assert.deepEqual(heard(), []);
  speaker.show('ding', true);
  speaker.isOn = true;
  assert.deepEqual(heard(), [], 'an old "ding" does not come again');
});

test('phones that can vibrate do so, and then a hit needs no sound', () => {
  navigator.vibrate = (pattern) => { vibrations.push(pattern); return true; };
  const speaker = new Speaker(false); // also without the sound
  tap();
  speaker.show('ring', true);
  const [ringing] = vibrations.splice(0);
  assert.ok(ringing.reduce((sum, time) => sum + time, 0) >= 30_000, 'the console waits this long');
  assert.ok(ringing.length < 100, 'Chrome ignores the rest');
  speaker.show('fox', true);
  speaker.isOn = true;
  speaker.play('thud');
  assert.deepEqual([vibrations, heard()], [[0, 200], []]);
  speaker.show('ring', true);
  assert.deepEqual(heard(), ['ring']);
  navigator.vibrate = () => false; // the browser doesn't want to
  speaker.play('thud');
  assert.deepEqual(heard(), ['ring', 'thud']);
});

test('works without sound if the browser has none', () => {
  delete globalThis.AudioContext;
  const speaker = new Speaker(true);
  tap();
  speaker.show('ring', true);
  speaker.play('thud');
  speaker.isOn = false;
});
