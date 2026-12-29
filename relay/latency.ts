// Measures how long a swipe or a tap takes from the finger to the console's network packet. The phone says when the finger moved, by its
// own clock. So we first have to know how the two clocks differ.

/** Old measurements don't count any more, because the clocks of a phone and a computer drift apart. */
const NEWEST = 30;
/** Within that time, they don't drift more than this. */
const DRIFT = 5; // milliseconds

/** Compares the clock of one phone with ours. */
export class ClockDifference {
  #samples: { readonly roundTrip: number; readonly difference: number }[] = [];

  /** The phone got our ping, which we sent at `sent`, and answered at `clock` by its own clock. We assume that both ways take equally long. */
  add(sent: number, clock: number, now: number): void {
    const roundTrip = now - sent;
    if (roundTrip < 0) return;
    const difference = clock - (sent + roundTrip / 2);
    const best = this.#best;
    // The clock of a phone can stop while the phone sleeps. Then, everything from before is wrong.
    if (best && Math.abs(difference - best.difference) > (roundTrip + best.roundTrip) / 2 + DRIFT) this.#samples = [];
    this.#samples.push({ roundTrip, difference });
    if (this.#samples.length > NEWEST) this.#samples.shift();
  }

  /** The quickest answer is the most exact one: it can only be wrong by half of its round trip. */
  get #best(): { readonly roundTrip: number; readonly difference: number } | undefined {
    return this.#samples.toSorted((a, b) => a.roundTrip - b.roundTrip)[0];
  }


  /** Turns a time on the phone's clock into one on ours. */
  toOurs(clock: number): number | null {
    const best = this.#best;
    return best ? clock - best.difference : null;
  }
}

/** The numbers that matter: half of the values are at most `median`, and 95 % are at most `p95`. */
export function summarize(values: readonly number[]): { count: number; median: number; p95: number; worst: number } | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const share = (part: number): number => sorted[Math.max(0, Math.ceil(part * sorted.length) - 1)]!;
  return { count: sorted.length, median: share(0.5), p95: share(0.95), worst: sorted.at(-1)! };
}
