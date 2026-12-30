// Finds the console in the home network, so that nobody has to look up its address.

import { createSocket } from 'node:dgram';
import { isAnswer, QUESTION } from './wait-for-game.ts';

// These times are in milliseconds.
const [SHORTEST, LONGEST] = [2000, 10_000];
/** The console and the game need a while to start. After this, something is probably wrong. */
const PATIENCE = 90_000;
/**
 * To reach an address for the first time, a computer has to call out for it in the whole network. If it did that for all of them at once,
 * some calls would get lost, and always the same ones. So it asks this many, and then waits a moment before the next ones.
 */
const [AT_ONCE, BETWEEN] = [32, 100];

export interface Search {
  /** The game's port. */
  readonly port: number;
  /** Everywhere the console could be. Comes before each round, because this computer may change to another network. */
  readonly addresses: () => Promise<readonly string[]>;
  /** Comes once, if nobody has answered for a long time. */
  readonly onSilence: () => void;
}

/**
 * Asks everybody in the network until the game answers, and returns its address. Other devices just ignore the question. The longer this
 * takes, the longer the breaks get, so that a forgotten relay hardly bothers the network.
 */
export async function findGame({ port, addresses, onSilence }: Search): Promise<string> {
  const socket = createSocket('udp4');
  socket.on('error', () => {}); // The next round may work.
  const answer = new Promise<string>((resolve) => {
    socket.on('message', (packet, from) => { if (from.port === port && isAnswer(packet)) resolve(from.address); });
  });
  let found: string | null = null;
  let left: readonly string[] = [];
  for (let waited = 0, isSilent = false; !found;) {
    if (left.length === 0) left = await addresses();
    for (const address of left.slice(0, AT_ONCE)) socket.send(QUESTION, port, address, () => {}); // It doesn't matter who can't be reached.
    left = left.slice(AT_ONCE);
    const pause = left.length > 0 ? BETWEEN : Math.min(LONGEST, Math.max(SHORTEST, waited / 20));
    let timer: NodeJS.Timeout | undefined;
    found = await Promise.race([answer, new Promise<null>((resolve) => { timer = setTimeout(resolve, pause, null); })]);
    clearTimeout(timer);
    waited += pause;
    if (found || isSilent || waited < PATIENCE) continue;
    isSilent = true;
    onSilence();
  }
  socket.close();
  return found;
}
