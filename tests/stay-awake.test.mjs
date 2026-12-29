// The relay keeps its computer awake. Most of this uses a system that only pretends. The last test asks the real one.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { StayAwake } from '../relay/stay-awake.ts';

const HOUR = 3_600_000;

/** `helpers` are the programs that the relay has started, and `log` is what it tells its host. */
function pretend(platform) {
  const helpers = [];
  const log = [];
  const start = (command, options, settings) => {
    const helper = Object.assign(new EventEmitter(), {
      command, options, settings, isRunning: true, stderr: new PassThrough(),
      kill: () => helper.end(null),
      end(code) {
        helper.isRunning = false;
        setImmediate(() => helper.emit('close', code)); // never at once
      },
    });
    helpers.push(helper);
    return helper;
  };
  return { helpers, log, awake: new StayAwake({ platform, start, log: (text) => log.push(text) }) };
}
const soon = () => sleep(10);

test('the computer stays awake until nobody has touched a phone for an hour', async () => {
  const { helpers, log, awake } = pretend('win32');
  assert.equal(awake.isPossible, true);
  const isAwake = () => helpers.map(({ isRunning }) => isRunning);
  awake.tick(0, 0);
  awake.tick(0, 1000);
  assert.deepEqual(isAwake(), [true], 'from the start, and one helper is enough');
  awake.tick(2 * HOUR, 3 * HOUR - 1);
  assert.deepEqual([isAwake(), log], [[true], []]);
  awake.tick(2 * HOUR, 3 * HOUR);
  assert.deepEqual(isAwake(), [false]);
  awake.tick(2 * HOUR, 3 * HOUR + 1000);
  await soon();
  assert.deepEqual([isAwake(), log], [[false], ['Nobody has touched a phone for an hour, so this computer may fall asleep now.']]);

  awake.tick(5 * HOUR, 5 * HOUR);
  assert.deepEqual(isAwake(), [false, true], 'somebody is back');
  awake.stop();
  await soon();
  assert.deepEqual([isAwake(), log.length], [[false, false], 1]);
});

test("says why it can't keep the computer awake, and leaves it at that", async () => {
  const troubles = [
    ['Add-Type is blocked', (helper) => { helper.stderr.write('Add-Type is blocked\r\nAt line:3 char:12\r\n'); helper.end(1); }],
    ['spawn ENOENT', (helper) => { helper.emit('error', new Error('spawn ENOENT')); helper.end(-2); }],
    ['the helper has ended with code 3', (helper) => helper.end(3)],
    ['x'.repeat(200), (helper) => { helper.stderr.write('x'.repeat(1000)); helper.end(1); }],
  ];
  for (const [reason, happen] of troubles) {
    const { helpers, log, awake } = pretend('win32');
    awake.tick(0, 0);
    happen(helpers[0]);
    await soon();
    awake.tick(0, 1000);
    awake.tick(0, HOUR);
    assert.deepEqual([helpers.length, log], [1, [`I can't keep this computer awake: ${reason}. Switch its sleep mode off while you play.`]]);
  }
});

test('a Mac has its own program for this', () => {
  const { helpers, awake } = pretend('darwin');
  awake.tick(0, 0);
  assert.deepEqual([awake.isPossible, helpers.length], [true, 1]);
  const [{ command, options }] = helpers;
  assert.deepEqual([command, ...options], ['/usr/bin/caffeinate', '-d', '-i', '-w', String(process.pid)]);
});

test('on other systems, the host has to do it', () => {
  const { helpers, log, awake } = pretend('linux');
  awake.tick(0, 0);
  awake.tick(0, HOUR);
  awake.stop();
  assert.deepEqual([awake.isPossible, helpers, log], [false, [], []]);
});

const NEEDS = { skip: !['win32', 'darwin'].includes(process.platform), timeout: 30_000 };
test('the real system stays awake, and the helper goes away even if the relay crashes', NEEDS, async (t) => {
  const until = async (condition) => { while (!condition()) await sleep(50); };
  const isRunning = (id) => { try { return process.kill(id, 0); } catch { return false; } };
  const relay = spawn(process.execPath, ['--input-type=module', '--eval', `
    import { spawn } from 'node:child_process';
    import { StayAwake } from ${JSON.stringify(new URL('../relay/stay-awake.ts', import.meta.url).href)};
    const start = (...all) => {
      const helper = spawn(...all);
      console.log(helper.pid);
      helper.stdout.pipe(process.stdout);
      return helper;
    };
    new StayAwake({ log: console.log, start }).tick(0, 0);
    setInterval(() => {}, 1000);`]);
  t.after(() => relay.kill());
  let output = '';
  relay.stdout.setEncoding('utf8').on('data', (text) => { output += text; });
  const lines = () => output.split(/\r?\n/).slice(0, -1);
  await until(() => lines().length > 0);
  const helper = Number(lines()[0]);
  if (process.platform === 'win32') {
    await until(() => lines().length > 1);
    assert.equal(Number(lines()[1]), 0x80000003, output);
  } else {
    await until(() => lines().length > 1 || spawnSync('pmset', ['-g', 'assertions'], { encoding: 'utf8' }).stdout.includes(`pid ${helper}(caffeinate)`));
  }
  const { length } = lines();
  await sleep(300);
  assert.ok(isRunning(helper) && lines().length === length, output);
  const gone = once(relay, 'exit');
  relay.kill('SIGKILL');
  await gone;
  await until(() => !isRunning(helper));
});
