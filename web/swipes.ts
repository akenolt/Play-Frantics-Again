// Turns touches into swipes by the same rule as the official app, see "Swipes" in docs/protocol.md: the swipe goes out while the
// finger is still moving, as soon as it has moved far enough. A finger that lifts earlier sends the movement so far. So each touch
// gives exactly one swipe.

/** 1 is the width of the screen. */
const FAR_ENOUGH = 0.2;

export interface Point { readonly x: number; readonly y: number }
/** The movement to the right and up. */
export type OnSwipe = (x: number, y: number, at: number) => void;

export class SwipeDetector {
  readonly #onSwipe: OnSwipe;
  /** Where each finger touched the screen, unless its swipe is out already. */
  readonly #touches = new Map<number, Point>();

  constructor(onSwipe: OnSwipe) {
    this.#onSwipe = onSwipe;
  }

  /** Forgets all fingers that are on the screen. They only count again after a new touch. */
  reset(): void {
    this.#touches.clear();
  }

  down(finger: number, { x, y }: Point): void {
    this.#touches.set(finger, { x, y });
  }

  /** Points are in pixels, and `width` is the width of the screen when the phone is upright. */
  move(finger: number, point: Point, width: number, at: number, lifted = false): void {
    const start = this.#touches.get(finger);
    if (!start) return;
    const [x, y] = [(point.x - start.x) / width, (start.y - point.y) / width];
    if (!lifted && Math.hypot(x, y) < FAR_ENOUGH) return;
    this.#touches.delete(finger);
    this.#onSwipe(x, y, at);
  }
}
