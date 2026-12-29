import { createHash } from 'node:crypto';

/**
 * Turns a secret or a name into an ID that looks like the ones of the app. The same input always gives the same ID. So a player gets
 * their old seat back from the console, even after a restart of the relay. That's why this still has the project's first name in it.
 */
export function playerId(secret: string): string {
  const hex = createHash('sha256').update(`frantics-web ${secret}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
