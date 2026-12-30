// What the relay remembers from party to party, in a file that Git ignores. The key in it is a secret. Because the relay keeps its key and
// password, an old QR code still works after a restart, as long as the laptop has the same address.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Identity } from './direct.ts';

export interface Settings extends Identity {
  /** Where the page is on the host's own web server. Null if phones get the public one. */
  readonly page: string | null;
}

/** Returns null if there's no such file yet. */
export function readSettings(file: string): Settings | null {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  try {
    const { page = null, password, certificate, key } = JSON.parse(text) as Record<string, unknown>;
    if ((page !== null && typeof page !== 'string') || typeof certificate !== 'string' || typeof key !== 'string' || typeof password !== 'string' || !/^[0-9a-f]{32}$/.test(password)) throw new Error('something is missing');
    return { page: page === null ? null : readAddress(page), password, certificate, key };
  } catch (error) {
    throw new Error(`I can't use ${file}: ${(error as Error).message}. Delete the file and start me again, with --page if you have a web server of your own. Then everybody needs the new QR code.`);
  }
}

export function writeSettings(file: string, settings: Settings): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
}

/** Checks the address of a page. What the phones need to know comes behind it, so it can't have a part with # itself. */
export function readAddress(text: string): string {
  const url = URL.parse(text);
  if (!url || !/^https?:$/.test(url.protocol) || url.hash) throw new Error(`"${text}" isn't the address of a page. It should look like https://play.example.com`);
  return url.href;
}
