// The relay as a package from npm, as with: npx play-frantics-again

import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { publicPage, version } from '../relay/page.ts';
import { readSettings } from '../relay/settings.ts';
import { until } from './direct-phone.mjs';
import { serve } from './fake-console.mjs';
import { readQrCode } from './qr-reader.mjs';

const PROJECT = fileURLToPath(new URL('../', import.meta.url));
const CONSOLE_PORT = 53215;
const TIME_TO_START = 20_000; // milliseconds
const readJson = (path) => JSON.parse(readFileSync(join(PROJECT, path), 'utf8'));
const { name, dependencies } = readJson('package.json');
/** Every file that npm would publish. */
let files;

before(() => {
  const { stdout } = spawnSync('npm pack --dry-run --json', { cwd: PROJECT, shell: true, encoding: 'utf8' });
  files = Object.values(JSON.parse(stdout))[0].files.map(({ path }) => path);
});

test('everybody gets exactly the packages that we have tested', () => {
  // npm only looks at our lock file in the project folder. For everybody else, the versions in package.json count.
  const locked = Object.entries(readJson('package-lock.json').packages).filter(([path]) => path);
  assert.deepEqual(dependencies, Object.fromEntries(locked.map(([path, { version: number }]) => [path.replace('node_modules/', ''), number])));
});

test('the package has everything that its files need, and nothing private', () => {
  const NEEDS = /(?:from|import|import\() ?'(\.[^']+)'|new URL\('(\.\.?\/[^']+)', import\.meta\.url\)/g;
  const inPackage = new Set(files);
  for (const file of files.filter((path) => /\.(ts|mjs)$/.test(path))) {
    const code = readFileSync(join(PROJECT, file), 'utf8').replaceAll(/^import type .*$/gm, '');
    for (const [, imported, read = imported] of code.matchAll(NEEDS)) {
      const path = new URL(read, `file:///${file}`).pathname.slice(1);
      if (path) assert.ok(inPackage.has(path), `${file} needs ${path}`);
    }
  }
  const folders = Object.groupBy(files, (path) => (path.includes('/') ? path.split('/')[0] : '.'));
  assert.deepEqual(Object.keys(folders).toSorted(), ['.', 'protocol', 'relay', 'tests', 'tools', 'web']);
  assert.deepEqual(folders['.'].toSorted(), ['LICENSE', 'README.md', 'package.json']);
  assert.deepEqual(files.filter((path) => /\.test\.|settings|captures|evenings/.test(path)), ['relay/settings.ts']);
});

test('GitHub publishes a version exactly if npm needs it', async (t) => {
  const { version: ours } = readJson('package.json');
  const folder = mkdtempSync(join(tmpdir(), 'frantics-package-'));
  let answer;
  const npm = createServer(({ url }, response) => {
    assert.equal(url, `/${name}`);
    response.writeHead(answer.status, { 'content-type': 'application/json' }).end(JSON.stringify({ versions: Object.fromEntries(answer.versions.map((one) => [one, {}])) }));
  });
  await once(npm.listen(0, '127.0.0.1'), 'listening');
  t.after(() => {
    npm.close();
    rmSync(folder, { recursive: true });
  });
  /** What the workflow gets to know, or null if the program fails, so that somebody notices. */
  const ask = async (status, ...versions) => {
    answer = { status, versions };
    const file = join(folder, 'output');
    writeFileSync(file, '');
    const run = promisify(execFile)(process.execPath, ['tools/check-version.mjs', `http://127.0.0.1:${npm.address().port}`], { cwd: PROJECT, env: { ...process.env, GITHUB_OUTPUT: file } });
    return run.then(() => readFileSync(file, 'utf8'), () => null);
  };
  const [, output] = /if: steps\.version\.outputs\.(\w+) == 'true'\n +run: npm publish\n/.exec(readFileSync(join(PROJECT, '.github/workflows/pipeline.yml'), 'utf8'));
  assert.equal(await ask(200, '0.0.1', '0.0.2'), `${output}=true\n`, 'a new version');
  assert.equal(await ask(200, '0.0.1', ours), `${output}=false\n`, 'a change without a new version');
  assert.equal(await ask(404), `${output}=false\n`, 'the very first version has to come from the owner');
  assert.equal(await ask(503), null, 'npm has a problem');
});

/** Installs the package as npm does, with the other packages next to it. */
function install(folder) {
  const packages = join(folder, 'node_modules');
  for (const file of files) cpSync(join(PROJECT, file), join(packages, name, file));
  for (const other of Object.keys(dependencies)) {
    if (other.includes('/')) mkdirSync(join(packages, other.split('/')[0]), { recursive: true });
    symlinkSync(join(PROJECT, 'node_modules', other), join(packages, other), 'junction');
  }
  return join(packages, name, 'relay/start.mjs');
}

test('runs as an installed package, and saves everything in the home folder', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'frantics-package-'));
  const [home, elsewhere] = ['home', 'elsewhere'].map((path) => join(folder, path));
  for (const path of [home, elsewhere]) mkdirSync(path);
  const start = install(folder);
  const page = `<html data-version="${version()}">`;
  const web = createServer((_, response) => response.end(page));
  await once(web.listen(0, '127.0.0.1'), 'listening');
  const address = `http://127.0.0.1:${web.address().port}/`;
  const game = await serve('127.0.0.1', { port: CONSOLE_PORT, pace: 0.04 });
  const relay = spawn(process.execPath, [start, `127.0.0.1:${CONSOLE_PORT}`, '--host', '127.0.0.1', '--public', address, '--record'], { cwd: elsewhere, env: { ...process.env, HOME: home, USERPROFILE: home } });
  t.after(async () => {
    if (relay.exitCode === null) {
      relay.kill();
      await once(relay, 'exit');
    }
    game.close();
    web.close();
    rmSync(folder, { recursive: true, maxRetries: 5, retryDelay: 200 });
  });
  let output = '';
  for (const stream of [relay.stdout, relay.stderr]) stream.setEncoding('utf8').on('data', (text) => { output += text; });
  await until(() => output.includes('has the right page.') || relay.exitCode !== null, TIME_TO_START);
  assert.equal(readQrCode(output).split('#')[0], publicPage(address), output);
  assert.doesNotMatch(output, /warning/i);

  const ours = join(home, '.play-frantics-again');
  assert.deepEqual(readdirSync(ours).toSorted(), ['captures', 'settings.json']);
  assert.equal(readSettings(join(ours, 'settings.json')).page, null);
  assert.ok(output.includes(`I record this party in the folder ${join(ours, 'captures')}, `), output);
  assert.deepEqual([readdirSync(elsewhere), readdirSync(join(ours, 'captures')).length], [[], 1]);
});

test('says how to use it, with the command that people have typed', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'frantics-package-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const start = install(folder);
  const run = (...options) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, options, { encoding: 'utf8' });
    return [status, stdout, stderr];
  };
  const answer = run(start, '--help');
  const [, help] = answer;
  assert.deepEqual(answer, [0, help, '']);
  assert.match(help, /^How to start me:\n {2}npx play-frantics-again {2,}looks .*\n {2}npx play-frantics-again 192\.0\.2\.20 {2,}uses .*\n {2}npx play-frantics-again --demo {2,}brings .*\nYou can add /);
  assert.deepEqual(run(start, '--recrod'), [1, '', `Unknown option '--recrod'\n${help}`]);
  assert.deepEqual(run(start, '192.0.2'), [1, '', `"192.0.2" isn't an address like 192.0.2.20.\n${help}`]);
  assert.deepEqual(run(start, '192.0.2.20', '192.0.2.21'), [1, '', help]);

  // As if Node.js was so old that it lacks what we need.
  const OLD = 'import modules, { syncBuiltinESMExports } from "node:module"; delete modules.registerHooks; syncBuiltinESMExports();';
  assert.deepEqual(run('--import', `data:text/javascript,${encodeURIComponent(OLD)}`, start), [1, '', `Node.js ${process.versions.node} is too old for this. Get the newest one at https://nodejs.org\n`]);
});
