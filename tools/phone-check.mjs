// Shows what the browsers on your phones allow over plain HTTP: tilt, a screen that stays on, WebSockets and more.
//
// Usage, from the project folder:
//   node tools/phone-check.mjs [--port 8080]
// The tests also use --host <address> and --captures <folder>.
//
// Open the address that it prints on each phone, in each browser you like. The results end up in captures/.
//
// awake.mp4 is 20 seconds of black and silence, made with ffmpeg:
//   ffmpeg -f lavfi -i color=black:s=64x64:r=2 -f lavfi -i anullsrc=r=16000:cl=mono -t 20 -profile:v baseline -pix_fmt yuv420p -g 10 -b:a 16k awake.mp4

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { plain, readOptions, serveCheck, timeForName } from './check-server.mjs';

const options = readOptions();
// Safari takes video files only from servers that can send them in parts. Inside the page, the video needs no server.
const video = `data:video/mp4;base64,${readFileSync(new URL('awake.mp4', import.meta.url), 'base64')}`;
const page = readFileSync(new URL('phone-check.html', import.meta.url), 'utf8').replace('awake.mp4', video);
let reports = 0;

await serveCheck(options, { page, longest: 100_000, onReport: save, onUpgrade: echo });

/** Saves what a phone found out, and prints it. */
function save(report) {
  if (!Array.isArray(report.rows)) return null;
  const path = join(options.captures, `phone-${timeForName()}-${++reports}.json`);
  writeFileSync(path, JSON.stringify(report, null, 2));
  console.log(`\n${plain(report.browser)}`);
  for (const row of report.rows.slice(0, 20)) console.log(`  ${[row].flat().map(plain).join(' | ')}`);
  console.log(`  Saved as ${path}`);
  return {};
}

/** Opens a WebSocket and sends every message back. It only understands what the test page sends: short texts in one piece. */
function echo(request, socket) {
  const key = request.headers['sec-websocket-key'];
  if (request.url !== '/socket' || !key) return socket.destroy();
  const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  socket.on('error', () => socket.destroy()); // phones vanish without a goodbye
  let waiting = Buffer.alloc(0);
  socket.on('data', (data) => {
    waiting = Buffer.concat([waiting, data]);
    while (waiting.length >= 6) {
      const length = waiting[1] & 0x7f;
      if (waiting[0] !== 0x81 || waiting[1] < 0x80 || length > 125) return socket.destroy();
      if (waiting.length < 6 + length) return;
      const mask = waiting.subarray(2, 6);
      const text = waiting.subarray(6, 6 + length).map((byte, i) => byte ^ mask[i % 4]);
      socket.write(Buffer.concat([Buffer.from([0x81, length]), text]));
      waiting = waiting.subarray(6 + length);
    }
  });
}
