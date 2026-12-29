// For a relay without a page on a web server: sends the page to phones in the same network, and keeps a WebSocket open with each of them.
// Phones that got the page from a web server connect directly, see relay/direct.ts.

import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Way } from './channels.ts';
import { wayOf } from './messages.ts';
import type { Phone, Room } from './room.ts';
import { acceptWebSocket, type Listener } from './websocket.ts';

/** For all pages that the relay sends itself. */
export const HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store', // after an update, no phone should show an old page
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};

/** How texts get to a phone and back. */
export interface Connection {
  listener: Listener;
  send(text: string, way: Way): void;
  close(): void;
}

/** Lets a phone into the room. `now` is the relay's clock in milliseconds. */
export function admit(connection: Connection, room: Room, now: () => number): void {
  const phone: Phone = { send: (message) => connection.send(JSON.stringify(message), wayOf(message)), close: () => connection.close() };
  connection.listener = { message: (text) => room.receive(phone, text, now()), close: () => room.gone(phone, now()) };
}

/** Takes the first port that is free, and returns it. */
export async function listen(server: Server, host: string, ports: readonly number[]): Promise<number> {
  for (const [i, port] of ports.entries()) {
    try {
      await once(server.listen(port, host), 'listening');
      break;
    } catch (error) {
      if (i === ports.length - 1) throw error;
    }
  }
  return (server.address() as AddressInfo).port;
}

export function createRelayServer(page: string, room: Room, now: () => number): Server {
  const server = createServer((request, response) => {
    if (request.method === 'GET' && request.url === '/') response.writeHead(200, HEADERS).end(page);
    else response.writeHead(404, { 'content-type': 'text/plain' }).end();
  });
  server.on('upgrade', (request, socket) => {
    if (request.url !== '/socket') return socket.destroy();
    const connection = acceptWebSocket(request, socket);
    if (connection) admit(connection, room, now);
  });
  return server;
}
