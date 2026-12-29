// Offers a page to the phones in the network and saves what they report. The phone check and the direct check use it.

import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { findOwnAddress } from '../relay/own-address.ts';

const MB = 1_000_000; // bytes

/** Reads the options that all checks have, and creates the folder for the results. */
export function readOptions() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: 'string', default: '8080' },
      host: { type: 'string' },
      captures: { type: 'string', default: 'captures' },
    },
  });
  mkdirSync(values.captures, { recursive: true });
  return { ...values, positionals };
}

/** The time as part of a file name, like 2026-12-22-18-17-29. */
export const timeForName = () => new Date().toLocaleString('sv').replace(/[ :]/g, '-'); // Swedish dates start with the year

/** Leaves out everything that could confuse the terminal. */
export const plain = (text) => String(text).replace(/[^\p{L}\p{N}\p{P}\p{S} ]/gu, ' ').slice(0, 200);

/**
 * `onReport` gets what a phone reports. It returns an answer for the phone, or null if the report has the wrong form.
 * `onUpgrade` gets the phones' WebSockets.
 */
export async function serveCheck({ port, host }, { page, longest = MB, onReport, onUpgrade }) {
  const server = createServer(async (request, response) => {
    const answer = (status, body = '', type = 'text/html') => {
      response.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' }).end(body);
    };
    if (request.method === 'GET' && request.url === '/') return answer(200, page);
    if (request.method !== 'POST' || request.url !== '/results') return answer(404);
    const report = await readReport(request, longest);
    if (typeof report === 'number') return answer(report);
    const reply = onReport(report);
    if (reply === null) answer(400);
    else answer(200, JSON.stringify(reply), 'application/json');
  });
  server.on('upgrade', onUpgrade);
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? `Port ${port} is taken. Is a check already running? Otherwise try --port 8081.` : error.message);
    process.exit(1);
  });
  server.listen({ port: Number(port), host }, async () => {
    console.log(`On your phone, in the same network, open: http://${host ?? await findOwnAddress()}:${server.address().port}`);
    console.log('Press Ctrl+C to stop.');
  });
}

/** Phones can send anything, so this checks the size and the form. Returns an object, or the number of an HTTP error. */
async function readReport(request, longest) {
  const parts = [];
  let length = 0;
  try {
    for await (const part of request) {
      length += part.length;
      if (length <= longest) parts.push(part);
    }
    if (length > longest) return 413;
    const report = JSON.parse(Buffer.concat(parts));
    return report !== null && typeof report === 'object' ? report : 400;
  } catch {
    return 400;
  }
}
