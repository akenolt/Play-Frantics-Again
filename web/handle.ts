// A finger that pulls at something: at the launcher, or at the stick that stands in for tilting.

import type { Point } from './swipes.ts';

export class Handle {
  #finger: number | null = null;
  #start: Point = { x: 0, y: 0 };
  /** How far the finger has pulled, to the right and up. 1 is as far as it goes. */
  pull: Point = { x: 0, y: 0 };

  get isHeld(): boolean {
    return this.#finger !== null;
  }

  /** The pull starts wherever the finger touches the screen. Other fingers don't count meanwhile. */
  down(finger: number, { x, y }: Point): void {
    if (this.isHeld) return;
    this.#finger = finger;
    this.#start = { x, y };
    this.pull = { x: 0, y: 0 };
  }

  /** `reach` is the way in pixels that counts as 1. Returns false if it's another finger. */
  move(finger: number, point: Point, reach: number): boolean {
    if (finger !== this.#finger) return false;
    const [x, y] = [(point.x - this.#start.x) / reach, (this.#start.y - point.y) / reach];
    const tooFar = Math.max(1, Math.hypot(x, y));
    this.pull = { x: x / tooFar, y: y / tooFar };
    return true;
  }

  letGo(): void {
    this.#finger = null;
    this.pull = { x: 0, y: 0 };
  }
}
