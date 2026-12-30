// Tells if npm needs the version of the relay that's in package.json. GitHub asks this after each change of the main branch, and publishes
// new versions, see .github/workflows/pipeline.yml. This program itself never publishes anything.
//
// Usage, from the project folder:
//   node tools/check-version.mjs

import { appendFileSync, readFileSync } from 'node:fs';

const [registry = 'https://registry.npmjs.org'] = process.argv.slice(2);
const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));

const answer = await fetch(`${registry}/${name}`);
if (!answer.ok && answer.status !== 404) throw new Error(`npm doesn't say which versions it has. It answers: ${answer.status}`);
const known = answer.ok ? Object.keys((await answer.json()).versions) : [];
// npm only trusts GitHub with packages that it already has.
const isNew = known.length > 0 && !known.includes(version);

if (known.length === 0) console.log(`npm doesn't have ${name} yet. Its owner has to publish the first version by hand.`);
else console.log(isNew ? `Version ${version} is new. The last one was ${known.at(-1)}.` : `npm already has version ${version}.`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `new=${isNew}\n`);
