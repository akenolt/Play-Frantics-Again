#!/usr/bin/env node
// Starts the relay from an installed package, as with: npx play-frantics-again
// Node.js runs TypeScript by itself, but not in packages. So this removes the types while Node.js loads the files. In the project folder,
// node relay/main.ts does the same.

import { readFileSync } from 'node:fs';
import * as modules from 'node:module';

const { registerHooks, stripTypeScriptTypes } = modules;
if (!registerHooks || !stripTypeScriptTypes) {
  console.error(`Node.js ${process.versions.node} is too old for this. Get the newest one at https://nodejs.org`);
  process.exit(1);
}
const { toJavaScript } = await import('./strip-types.mjs');
registerHooks({
  load: (url, context, next) => (url.endsWith('.ts') ? { format: 'module', shortCircuit: true, source: toJavaScript(readFileSync(new URL(url), 'utf8')) } : next(url, context)),
});
await import('./main.ts');
