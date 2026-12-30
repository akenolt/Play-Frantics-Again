// Finds out if the game is running on the console, so that nobody scans the QR code in vain.

import { FormatError } from '../protocol/bytes.ts';
import { LIBRARY_VERSION } from '../protocol/connection.ts';
import { readPacket, writePacket } from '../protocol/transport.ts';
import type { OpenLink } from './seat.ts';

/** Fits none of the app's setups, so every version of the game should refuse it. */
const WRONG_CRC = 0x12345678;
/**
 * Asks for a connection that the game doesn't want. It refuses at once and forgets about it, so nobody joins the game. The question is
 * always the same, even its packet ID, so our decoder shows it only once.
 */
export const QUESTION = writePacket({ kind: 'connect', packetId: 1, sessionId: 1, localConnection: 1, remoteConnection: 0, libraryVersion: LIBRARY_VERSION, crc: WRONG_CRC });
const AGAIN = 1000; // milliseconds

/** Asks until the game answers. If the first question gets no answer, this calls `onSilence`, but only once. */
export async function waitForGame(open: OpenLink, onSilence: () => void): Promise<void> {
  let finish = (): void => {};
  const answer = new Promise<void>((resolve) => { finish = resolve; });
  const link = open((packet) => { if (isAnswer(packet)) finish(); });
  link.send(QUESTION);
  let isSilent = false;
  const timer = setInterval(() => {
    if (!isSilent) onSilence();
    isSilent = true;
    link.send(QUESTION);
  }, AGAIN);
  await answer;
  clearInterval(timer);
  link.close();
}

/** The game refuses us, or lets us in, which would be a surprise. Anything else comes from another program. */
export function isAnswer(bytes: Uint8Array): boolean {
  try {
    const { kind } = readPacket(bytes);
    return kind === 'disconnect' || kind === 'ping';
  } catch (error) {
    if (error instanceof FormatError) return false;
    throw error;
  }
}
