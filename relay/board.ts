// The page for the relay's own screen: a big QR code, and who's in. Nobody else in the network can open it.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Guest } from './room.ts';
import { HEADERS } from './server.ts';

/** Everything that the page shows. The whole room can read it, so it never says what's on somebody's phone. */
export interface Board {
  /** Another one after each start of the relay. */
  readonly relay: string;
  /** True if there's only our fake console. */
  readonly isDemo: boolean;
  /** The console's address. Null as long as the relay is still looking for it, and in a demo. */
  readonly console: string | null;
  /** The QR code, as the address of a picture. Null until the game has answered. */
  readonly code: string | null;
  /** Where the code leads, if that's short enough to type it. */
  readonly address: string | null;
  /** True if this computer's address has changed, so that an older code leads nowhere. */
  readonly moved: boolean;
  /** The guests should know that. */
  readonly isRecorded: boolean;
  readonly guests: readonly Guest[];
  /** What's wrong with the page on the web server. */
  readonly problem: string | null;
}

/** `look` says what there is to see at the moment. The page asks for it again and again. */
export function createBoardServer(page: string, look: () => Board): Server {
  const server = createServer(({ method, url, headers: { host } }, response) => {
    // A website could give its own name to this computer's address. Without this, it could then read everything here.
    const isOurs = ['localhost', '127.0.0.1'].some((name) => host === `${name}:${(server.address() as AddressInfo).port}`);
    if (isOurs && method === 'GET' && url === '/') response.writeHead(200, HEADERS).end(page);
    else if (isOurs && method === 'GET' && url === '/board') response.writeHead(200, { ...HEADERS, 'content-type': 'application/json' }).end(JSON.stringify(look()));
    else response.writeHead(404, { 'content-type': 'text/plain' }).end();
  });
  return server;
}
