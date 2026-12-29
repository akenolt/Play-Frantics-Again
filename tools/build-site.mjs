// Writes the public page of this project, for GitHub Pages: the newest page at the top, and one folder for each version of what page and
// relay have agreed on. A relay leads phones to the folder of its own version. So whoever hasn't updated it for a while still gets a page
// that fits. The older pages come from the Git history: for each change of the agreement, the last commit before it.
//
// Usage, from the project folder:
//   node tools/build-site.mjs [folder]

import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { AGREEMENT } from '../relay/page.ts';

const [folder = 'dist/site'] = process.argv.slice(2);
const git = (...options) => execFileSync('git', options, { encoding: 'utf8' }).trim();
/** Relays from before this file never look at the public page. */
const isPublic = (commit) => git('ls-tree', '--name-only', commit, 'tools/build-site.mjs') !== '';

if (git('rev-parse', '--is-shallow-repository') === 'true') throw new Error('This needs the whole Git history: git fetch --unshallow');
const changes = git('log', '--first-parent', '--reverse', '--format=%P', '--', ...AGREEMENT).split('\n');
const last = changes.map((parents) => parents.split(' ')[0]).filter((commit) => commit && isPublic(commit));

const copy = mkdtempSync(join(tmpdir(), 'party-page-'));
try {
  if (last.length > 0) git('clone', '--quiet', '--shared', '--no-checkout', '.', copy);
  for (const commit of last) {
    git('-C', copy, 'checkout', '--quiet', commit);
    add(copy, commit.slice(0, 7));
  }
} finally {
  // On Windows, other programs may hold new files for a moment.
  rmSync(copy, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}
add('.', 'now');
// GitHub shows this if somebody asks for a folder that doesn't exist. The page then says that it has another version than the relay.
cpSync(join(folder, 'index.html'), join(folder, '404.html'));

/** Builds the page of a project, with the tools that it had at that time. The newest one always ends up at the top. */
function add(project, name) {
  execFileSync(process.execPath, ['tools/build-page.mjs', resolve(folder)], { cwd: project });
  const [, version] = / data-version="(\d+)"/.exec(readFileSync(join(folder, 'index.html'), 'utf8'));
  for (const file of ['index.html', 'keeper.js']) cpSync(join(folder, file), join(folder, version, file));
  console.log(`${join(folder, version)} has the page of this commit: ${name}`);
}
