// The public page: does everybody find a page that fits, also with a relay from last year?

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const HAS_GIT = (() => { try { return execFileSync('git', ['--version']).length > 0; } catch { return false; } })();

test('keeps a page for each version that relays may still have', { skip: !HAS_GIT && 'this needs Git' }, (t) => {
  const project = mkdtempSync(join(tmpdir(), 'frantics-'));
  // On Windows, other programs may hold new files for a moment.
  t.after(() => rmSync(project, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  // Without .gitattributes, Git on Windows would change the ends of the lines, and with them the version.
  for (const part of ['.gitattributes', 'package.json', 'relay', 'tools', 'web']) cpSync(join(ROOT, part), join(project, part), { recursive: true });
  const git = (...options) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...options], { cwd: project });
  const [page, messages] = ['web/index.html', 'relay/messages.ts'].map((name) => ({ path: join(project, name), text: readFileSync(join(project, name), 'utf8') }));
  /** Changes the page's title, and maybe also what page and relay have agreed on. */
  const commit = (title, agreement = null) => {
    writeFileSync(page.path, page.text.replace(/<title>.*<\/title>/, `<title>${title}</title>`));
    if (agreement) writeFileSync(messages.path, `${messages.text}// ${agreement}\n`);
    git('add', '--all');
    git('commit', '--quiet', '--message', title);
  };
  git('init', '--quiet');
  // Relays from before the public page never look there, so they need no page.
  const tool = join(project, 'tools/build-site.mjs');
  const code = readFileSync(tool);
  rmSync(tool);
  commit('ancient');
  commit('old', 'A');
  writeFileSync(tool, code);
  commit('first', 'B');
  commit('second');
  commit('third', 'C');
  commit('fourth', 'D');
  commit('fifth');
  commit('sixth', 'C'); // the same agreement as before, but a newer page
  commit('seventh', 'E');

  execFileSync(process.execPath, ['tools/build-site.mjs', 'site'], { cwd: project });
  const site = join(project, 'site');
  const read = (name) => readFileSync(join(site, name), 'utf8');
  const titleOf = (name) => /<title>(.*)<\/title>/.exec(read(name))[1];
  const versionOf = (name) => / data-version="(\d+)"/.exec(read(name))[1];
  const folders = readdirSync(site).filter((name) => /^\d+$/.test(name));
  assert.deepEqual(folders.map((folder) => titleOf(`${folder}/index.html`)).toSorted(), ['fifth', 'second', 'seventh', 'sixth'], 'the last page of each version');
  for (const folder of folders) assert.equal(versionOf(`${folder}/index.html`), folder);
  assert.equal(titleOf('index.html'), 'seventh', 'the newest one is at the top');
  assert.ok(read('404.html') === read('index.html'));
  for (const folder of folders) assert.ok(read(`${folder}/keeper.js`) === read('keeper.js'), 'each page has its keeper');
});
