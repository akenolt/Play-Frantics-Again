// The controls of the minigames, without a browser: what the fingers and the tilt of the phone turn into.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Controls } from '../web/controls.ts';
import { Handle } from '../web/handle.ts';
import { lean } from '../web/tilt.ts';
import { SCREENS } from './screens.mjs';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} instead of ${expected}`);

test('the tilt has the same numbers as in the official app', () => {
  const [level, right, left] = [[40, 0], [40, 45], [40, -45]].map(([beta, gamma]) => lean({ beta, gamma }, 'all'));
  assert.deepEqual([level.x, level.y, level.upsideDown].map(Number), [0, 0, 0], 'nothing happens while the upper edge is raised by 40 degrees');
  near(right.x, 0.95);
  near(left.x, -0.95);
  near(lean({ beta: 40 - 35, gamma: 0 }, 'all').y, 1); // away from the player
  near(lean({ beta: 40 + 35, gamma: 0 }, 'all').y, -1);
  near(lean({ beta: 40 - 15, gamma: 0 }, 'all').y, 0.45);
  assert.equal(lean({ beta: 40 - 11, gamma: 0 }, 'all').y, 0, 'the first 11 degrees count as nothing');
  const { x, y } = lean({ beta: 0, gamma: 90 }, 'all');
  assert.deepEqual([x, Number(y.toFixed(3))], [1, 0], 'on its right side');
});

test('in games that only go to the left and right, it does not matter how far the upper edge is raised', () => {
  for (const beta of [0, 20, 60, 89]) assert.deepEqual(lean({ beta, gamma: 0 }, 'sideways'), { x: 0, y: 0, upsideDown: false }, `${beta}`);
  near(lean({ beta: 0, gamma: 20 }, 'sideways').x, 0.6);
  assert.equal(lean({ beta: 180, gamma: 0 }, 'sideways').upsideDown, true, 'the screen looks to the floor');
});

test('someone who holds the phone sideways tilts it from there', () => {
  // Turned to the left by 90 degrees, the phone's right side is up. Then it leans to the right, which is its lower edge.
  const upright = lean({ beta: 0, gamma: -40 }, 'all', 90);
  assert.deepEqual([upright.x, upright.y].map((value) => Number(value.toFixed(3))), [0, 0]);
  near(lean({ beta: 45, gamma: -40 }, 'all', 90).x, 1);
  near(lean({ beta: -45, gamma: 40 }, 'all', 270).x, 1);
});

test('a finger can pull in any direction, but only up to 1', () => {
  const handle = new Handle();
  assert.equal(handle.move(1, { x: 50, y: 50 }, 100), false, 'it has to touch the screen first');
  handle.down(1, { x: 100, y: 300 });
  handle.down(2, { x: 0, y: 0 });
  assert.equal(handle.move(2, { x: 50, y: 50 }, 100), false, 'only one finger counts');
  assert.equal(handle.move(1, { x: 130, y: 260 }, 100), true);
  assert.deepEqual(handle.pull, { x: 0.3, y: 0.4 });
  handle.move(1, { x: 400, y: -100 }, 100);
  assert.deepEqual(handle.pull, { x: 0.6, y: 0.8 });
  handle.letGo();
  assert.deepEqual([handle.isHeld, handle.pull], [false, { x: 0, y: 0 }]);
});

/** As much of a browser as the controls need. The screen is 400 pixels wide, and time only passes with `tick`. */
function browser(t, { asks, refuses = false } = {}) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const listeners = {};
  const addEventListener = (name, listener) => { (listeners[name] ??= []).push(listener); };
  const events = { DeviceOrientationEvent: {}, DeviceMotionEvent: {} };
  const asked = [];
  if (asks) {
    for (const [name, event] of Object.entries(events)) {
      event.requestPermission = async () => {
        asked.push(name);
        if (!asks.duringTap) throw new Error('the browser wants a tap');
        return refuses ? 'denied' : 'granted';
      };
    }
  }
  Object.assign(globalThis, {
    document: { addEventListener, body: { toggleAttribute() {} }, querySelector: () => null }, addEventListener, ...events, innerWidth: 400, innerHeight: 800, screen: { orientation: { angle: 0 } },
  });
  const sent = [];
  let changes = 0;
  let shakes = 0;
  const controls = new Controls({ send: (message) => sent.push(message), onShake: () => { shakes++; }, onChange: () => { changes++; } });
  const happen = (name, event = {}) => { for (const listener of listeners[name] ?? []) listener({ target: { closest: () => event.stick ?? null }, timeStamp: 7, ...event }); };
  return {
    controls,
    happen,
    tick: (milliseconds) => t.mock.timers.tick(milliseconds),
    show: (screen, tilt = null, fresh = true) => controls.show({ screen, tilt }, fresh),
    /** What the controls have sent since the last time. */
    sent: () => sent.splice(0).map(({ at, ...message }) => message),
    get changes() { return changes; },
    get shakes() { return shakes; },
    /** What the page has asked the player for since the last time. */
    asked: () => asked.splice(0),
  };
}
const finger = (pointerId, clientX = 0, clientY = 0, more = {}) => ({ pointerId, x: clientX, y: clientY, ...more });
const down = { type: 'button', down: true };
const up = { type: 'button', down: false };

test('the big button knows when it goes down and up, even with two thumbs in a hurry', (t) => {
  const { show, happen, sent } = browser(t);
  show({ name: 'play', game: 'Something', button: 'free' });
  happen('pointerdown', finger(1));
  happen('pointerup', finger(1));
  assert.deepEqual(sent(), [down, up]);
  happen('pointerdown', finger(1));
  happen('pointerdown', finger(2));
  happen('pointerup', finger(1));
  assert.deepEqual(sent(), [down, down], 'the second thumb holds it now');
  happen('pointercancel', finger(2));
  assert.deepEqual(sent(), [up]);
  show({ name: 'play', game: 'Something', button: 'blocked' }, null, false);
  happen('pointerdown', finger(1));
  happen('pointerup', finger(1));
  assert.deepEqual(sent(), []);
});

test('a finger from the last screen does not press or shoot anything', (t) => {
  const { show, happen, sent } = browser(t);
  show({ name: 'launcher', kind: 'cannon', ready: true });
  happen('pointerdown', finger(1, 200, 600));
  happen('pointermove', finger(1, 200, 500));
  show({ name: 'play', game: 'Something', button: 'free' });
  happen('pointerup', finger(1, 200, 500));
  assert.deepEqual(sent(), []);
  show({ name: 'launcher', kind: 'cannon', ready: true });
  happen('pointermove', finger(1, 200, 400));
  happen('pointerup', finger(1, 200, 400));
  assert.deepEqual(sent(), []);
});

test('the launcher follows the finger 30 times per second, and shoots when it lifts', (t) => {
  const { show, happen, sent, tick } = browser(t);
  show({ name: 'launcher', kind: 'cannon', ready: false });
  happen('pointerdown', finger(1, 200, 600));
  happen('pointermove', finger(1, 200, 520));
  tick(100);
  assert.deepEqual(sent(), [], 'the cannon is not ready yet');
  show({ name: 'launcher', kind: 'cannon', ready: true }, null, false);
  tick(100);
  assert.deepEqual(sent(), [{ type: 'launch', x: 0, y: 0.5, shoot: false }], 'once is enough while the finger stays there');
  for (const y of [510, 500, 490]) happen('pointermove', finger(1, 200, y));
  happen('pointermove', finger(1, 296, 472));
  tick(33);
  assert.deepEqual(sent(), [{ type: 'launch', x: 0.6, y: 0.8, shoot: false }]);
  happen('pointerup', finger(1, 296, 472));
  tick(100);
  assert.deepEqual(sent(), [{ type: 'launch', x: 0.6, y: 0.8, shoot: true }]);
});

test('a chair goes where the finger goes, and a short pull does not shoot at all', (t) => {
  const { show, happen, sent, tick } = browser(t);
  show({ name: 'launcher', kind: 'chair', ready: true });
  const none = { type: 'launch', x: 0, y: 0, shoot: false };
  happen('pointerdown', finger(1, 200, 400));
  happen('pointerup', finger(1, 200, 496, { timeStamp: 8 }));
  assert.deepEqual(sent(), [{ type: 'launch', x: 0, y: -0.6, shoot: true }]);
  happen('pointerdown', finger(1, 200, 400));
  happen('pointerup', finger(1, 210, 400));
  assert.deepEqual(sent(), [none]);
  happen('pointerdown', finger(1, 200, 400));
  happen('pointermove', finger(1, 200, 496));
  happen('pointercancel', finger(1, 200, 496));
  tick(100);
  assert.deepEqual(sent(), [none], 'the phone has taken the finger away');
});

test('sends the tilt ten times per second, but only while the game asks for it', (t) => {
  const { controls, show, happen, sent, tick } = browser(t);
  controls.start();
  happen('deviceorientation', { beta: 40, gamma: 90 });
  show({ name: 'watch', game: null, missing: false });
  tick(500);
  assert.deepEqual(sent(), []);
  show({ name: 'watch', game: null, missing: false }, 'sideways');
  tick(300);
  assert.deepEqual(sent(), Array(3).fill({ type: 'tilt', x: 1, y: 0, upsideDown: false }));
});

test('the game goes on as before if the phone turns the page while the player tilts it', (t) => {
  const { controls, show, happen, sent, tick } = browser(t);
  controls.start();
  const screen = { name: 'play', game: 'Something', button: 'free' };
  show(screen, 'sideways');
  happen('deviceorientation', { beta: 40, gamma: 90 });
  globalThis.screen.orientation.angle = 270;
  show(screen, 'sideways', false);
  tick(100);
  assert.deepEqual(sent(), [{ type: 'tilt', x: 1, y: 0, upsideDown: false }]);
  show(screen, null, false);
  show(screen, 'sideways', false);
  tick(100);
  assert.equal(sent()[0].x, -1, 'in the next round, the page counts as it is now: the raised edge is on its right side');
});

test('a finger steers if the browser does not know the tilt, and another one presses the button', (t) => {
  const { controls, show, happen, sent, tick } = browser(t);
  controls.start();
  happen('deviceorientation', { beta: null, gamma: null }); // what a computer says
  assert.equal(controls.needsStick, true);
  show({ name: 'play', game: 'Something', button: 'free' }, 'sideways');
  happen('pointerdown', finger(1, 200, 200, { stick: {} }));
  happen('pointermove', finger(1, 240, 160));
  tick(100);
  happen('pointerdown', finger(2, 200, 600));
  happen('pointerup', finger(2, 200, 600));
  happen('pointerup', finger(1, 240, 160));
  tick(100);
  assert.deepEqual(sent(), [{ type: 'tilt', x: 0.5, y: 0, upsideDown: false }, down, up, { type: 'tilt', x: 0, y: 0, upsideDown: false }]);
});

test('the calibration counts from how the player holds the phone by then', (t) => {
  const { controls, show, happen, sent, tick } = browser(t);
  controls.start();
  show({ name: 'watch', game: null, missing: false }, 'sideways');
  show({ name: 'calibrate', tilt: 'all' });
  globalThis.screen.orientation.angle = 90; // now, the player turns the phone
  happen('deviceorientation', { beta: 0, gamma: -40 });
  tick(1720);
  assert.deepEqual(sent(), [{ type: 'steady' }]);
  const screen = { name: 'launcher', kind: 'cannon', ready: true };
  show(screen);
  show(screen, 'all', false);
  tick(100);
  assert.deepEqual(sent().map(({ x, y }) => [Math.abs(x), Math.abs(y)]), [[0, 0]]);
});

test('without a big button, the finger steers from anywhere', (t) => {
  const { show, happen, sent, tick } = browser(t);
  show({ name: 'play', game: 'Something', button: null }, 'all');
  happen('pointerdown', finger(1, 200, 700));
  happen('pointermove', finger(1, 200, 660));
  tick(100);
  assert.deepEqual(sent(), [{ type: 'tilt', x: 0, y: 0.5, upsideDown: false }]);
});

test('the calibration takes 1.7 seconds without a break', (t) => {
  const page = browser(t);
  page.controls.start();
  page.happen('deviceorientation', { beta: 40, gamma: 0 });
  page.show({ name: 'calibrate', tilt: 'all' });
  page.tick(1500);
  page.happen('deviceorientation', { beta: 80, gamma: 0 });
  page.tick(100);
  assert.deepEqual([page.controls.isStill, page.sent()], [false, []]);
  page.happen('deviceorientation', { beta: 40, gamma: 0 });
  page.tick(1600);
  assert.deepEqual([page.controls.isStill, page.controls.isSteady, page.sent()], [true, false, []]);
  const { changes } = page;
  page.tick(3000);
  assert.deepEqual([page.controls.isSteady, page.changes], [true, changes + 1]);
  const messages = page.sent();
  assert.ok(messages.length > 30 && messages.every(({ type }) => type === 'steady'), 'like the app, it repeats this until the console goes on');
  page.show({ name: 'watch', game: null, missing: false });
  page.tick(1000);
  assert.deepEqual(page.sent(), []);
});

const G = 9.81; // m/s², how strong gravity is
/** What the browser says at this moment about how the phone is moved, with and without gravity. */
const moved = (timeStamp, withGravity, without = null) => ['devicemotion', { timeStamp, accelerationIncludingGravity: withGravity, acceleration: without }];

test('a shake is twice as strong as gravity, and only four of them count per second', (t) => {
  const page = browser(t);
  page.controls.start();
  page.show({ name: 'box' });
  const nothing = { x: null, y: null, z: null };
  page.happen(...moved(0, nothing, nothing));
  assert.deepEqual([page.controls.canShake, page.changes], [false, 0], 'a computer');
  for (const time of [10, 20]) page.happen(...moved(time, { x: 0, y: 0, z: -G }, { x: 0, y: 0, z: 0 }));
  assert.deepEqual([page.controls.canShake, page.changes, page.shakes], [true, 1, 0], 'now, the page looks different');
  const count = (...event) => {
    const { shakes } = page;
    page.happen(...moved(...event));
    return page.shakes - shakes;
  };
  assert.deepEqual([1.9, 2.1].map((force, i) => count(1000 + i, { x: 0, y: force * G, z: 0 })), [0, 1]);
  assert.equal(count(2000, { x: 1.3 * G, y: -1.3 * G, z: 1.3 * G }), 1, 'all directions together');
  assert.equal(count(3000, { x: 0, y: 0, z: G }, { x: 0, y: 0, z: 2.1 * G }), 1, 'gravity must not weaken it');
  assert.equal(count(4000, null, { x: 2.1 * G, y: 0, z: 0 }), 1);
  assert.deepEqual([4100, 4249, 4250, 4499, 4501].map((time) => count(time, { x: 3 * G, y: 0, z: 0 })), [0, 0, 1, 0, 1]);
});

test('only the box and the new character care about shakes, and not while the game is paused', (t) => {
  const page = browser(t);
  page.controls.start();
  let time = 0;
  const shake = () => page.happen(...moved(time += 1000, { x: 0, y: 3 * G, z: 0 }));
  const wanted = SCREENS.map(([screen]) => screen).filter((screen) => {
    const { shakes } = page;
    page.show(screen);
    shake();
    return page.shakes > shakes;
  });
  assert.deepEqual(wanted.map(({ name }) => name), ['box', 'look']);
  const { shakes } = page;
  page.controls.show({ screen: { name: 'box' }, tilt: null, paused: true }, true);
  shake();
  page.controls.show(null, true);
  shake();
  assert.equal(page.shakes, shakes);
  assert.deepEqual(page.sent(), [], 'the page does that');
});

test('iPhones ask the player if the page may know how they are held and moved, and only during a tap', async (t) => {
  const soon = () => new Promise(setImmediate);
  const asks = { duringTap: false };
  const page = browser(t, { asks });
  const both = ['DeviceOrientationEvent', 'DeviceMotionEvent'];
  const moves = () => {
    for (const gamma of [0, 1]) page.happen('deviceorientation', { beta: 40, gamma });
    for (const time of [0, 1]) page.happen(...moved(time, { x: 0, y: 0, z: -G }));
  };
  page.happen('click');
  assert.deepEqual(page.asked(), [], 'nobody plays yet');
  page.controls.start(); // after a reload, without a tap
  await soon();
  moves();
  assert.deepEqual([page.controls.needsStick, page.controls.canShake, page.asked()], [true, false, both]);
  asks.duringTap = true;
  page.happen('touchend');
  page.happen('click');
  await soon();
  moves();
  assert.deepEqual([page.controls.needsStick, page.controls.canShake, page.asked(), page.changes], [false, true, both, 2], 'now, the page looks different');
  page.happen('click');
  assert.deepEqual(page.asked(), [], 'once is enough');
});

test('if the player refuses, the page does not ask again', async (t) => {
  const page = browser(t, { asks: { duringTap: true }, refuses: true });
  page.controls.start();
  await new Promise(setImmediate);
  page.asked();
  page.happen('click');
  assert.deepEqual([page.controls.needsStick, page.controls.canShake, page.asked()], [true, false, []]);
});
