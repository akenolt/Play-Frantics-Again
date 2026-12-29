// Writes the page for a web server with HTTPS into dist/, or into another folder. It has two files: index.html is the whole page, and
// keeper.js keeps a copy of it on the phones. Copy both into any folder of any web server, and tell the relay the address:
//   node relay/main.ts --demo --page https://play.example.com
//
// Usage, from the project folder:
//   node tools/build-page.mjs [folder]

import { mkdirSync, writeFileSync } from 'node:fs';
import { buildKeeper, buildPage, KEEPER } from '../relay/page.ts';

const [folder = 'dist'] = process.argv.slice(2);
mkdirSync(folder, { recursive: true });
for (const [name, content] of [['index.html', buildPage()], [KEEPER, buildKeeper()]]) {
  writeFileSync(`${folder}/${name}`, content);
  console.log(`${folder}/${name} is ready (${Math.ceil(content.length / 1024)} KB).`);
}
console.log("That's all your web server needs.");
