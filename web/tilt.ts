// Turns the phone's position into how the player steers. With these numbers, it feels as in the official app, see "Tilt" in docs/protocol.md.

import type { Tilt } from '../relay/messages.ts';

const RADIANS = Math.PI / 180;
/** Nothing happens while the upper edge of the phone is raised by this angle. */
const NEUTRAL = 40 * RADIANS;
/** At about 35 degrees from there, it's as much as it can be. */
const STRENGTH = 1.75;
/** Less than the first one counts as nothing, and more than the second one counts fully. */
const [NOTHING, EVERYTHING] = [0.35, 0.4];
const UPSIDE_DOWN = -0.5;

/** To the right and away from the player, from -1 to 1. */
export interface Lean { readonly x: number; readonly y: number; readonly upsideDown: boolean }
export const UPRIGHT: Lean = { x: 0, y: 0, upsideDown: false };

/** Browsers describe the phone's position with two angles in degrees. `turned` is how far the page is turned on the phone, like 90 if it's wide. */
export function lean({ beta, gamma }: { readonly beta: number; readonly gamma: number }, directions: Tilt, turned = 0): Lean {
  const [b, g, t] = [beta * RADIANS, gamma * RADIANS, turned * RADIANS];
  // Gravity pulls this much to the right side of the phone, to its upper edge, and out of its screen. All together, that's 1.
  const [side, edge, out] = [Math.cos(b) * Math.sin(g), -Math.sin(b), -Math.cos(b) * Math.cos(g)];
  const [right, up] = [side * Math.cos(t) - edge * Math.sin(t), side * Math.sin(t) + edge * Math.cos(t)];
  const limit = (value: number): number => Math.min(1, Math.max(-1, value * STRENGTH));
  const x = limit(right);
  const y = directions === 'all' ? limit(up * Math.cos(NEUTRAL) - out * Math.sin(NEUTRAL)) : 0;
  const share = Math.min(1, Math.max(0, (Math.hypot(x, y) - NOTHING) / (EVERYTHING - NOTHING)));
  const factor = share * share * (3 - 2 * share);
  return { x: x * factor, y: y * factor, upsideDown: limit(up * Math.sin(NEUTRAL) + out * Math.cos(NEUTRAL)) > UPSIDE_DOWN };
}
