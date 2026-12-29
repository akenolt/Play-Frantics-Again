// Listens to what the browser says about how the phone is held and moved.

/** Twice as strong as gravity. With this and the next number, a shake counts as in the official app, see "Avatar screen" in docs/protocol.md. */
const SHAKE = 2 * 9.81; // m/s²
/** One shake has many such moments, so the next one only counts after this time. */
const NEXT_SHAKE = 250; // milliseconds

/** Not all browsers have this. iPhones ask the player, and only during a tap. */
interface AsksFirst { readonly requestPermission?: () => Promise<string> }
type Force = DeviceMotionEventAcceleration | null;

export interface MotionOptions {
  /** The phone is held in another way. This also tells if the browser has said so for the first time. */
  readonly onTilt: (isFirst: boolean) => void;
  readonly onShake: () => void;
  /** From now on, the browser tells how the phone is moved. */
  readonly onMotion: () => void;
}

export class MotionSensor {
  readonly #options: MotionOptions;
  #wanted = false;
  /** True while the player is being asked, and after the answer. */
  #asked = false;
  #nextShake = -Infinity;
  /** What the browser has said last. It says nothing on a page without HTTPS, or if the player has refused. */
  angles: { readonly beta: number; readonly gamma: number } | null = null;
  /** The same goes for how the phone is moved. */
  canShake = false;

  constructor(options: MotionOptions) {
    this.#options = options;
    // After a reload, the first tap may have to start it again.
    for (const tap of ['click', 'touchend']) document.addEventListener(tap, () => this.#ask());
  }

  /** Call this during a tap. */
  start(): void {
    this.#wanted = true;
    this.#ask();
  }

  #ask(): void {
    if (!this.#wanted || this.#asked) return;
    this.#asked = true;
    const { DeviceOrientationEvent: tilt, DeviceMotionEvent: motion } = globalThis as { DeviceOrientationEvent?: AsksFirst; DeviceMotionEvent?: AsksFirst };
    const questions = [tilt, motion].flatMap((kind) => (kind?.requestPermission ? [kind.requestPermission()] : []));
    if (questions.length === 0) return this.#listen();
    // Safari shows only one question for both. If the player refuses, the browser stays silent. It only throws an error if it wants to be asked
    // during a tap.
    Promise.all(questions).then(() => this.#listen(), () => { this.#asked = false; });
  }

  #listen(): void {
    addEventListener('deviceorientation', ({ beta, gamma }) => {
      if (beta === null || gamma === null) return; // a computer
      const isFirst = this.angles === null;
      this.angles = { beta, gamma };
      this.#options.onTilt(isFirst);
    });
    addEventListener('devicemotion', ({ accelerationIncludingGravity, acceleration, timeStamp }) => this.#move([accelerationIncludingGravity, acceleration], timeStamp));
  }

  #move(forces: readonly Force[], now: number): void {
    const strongest = Math.max(...forces.map((force) => Math.hypot(force?.x ?? 0, force?.y ?? 0, force?.z ?? 0)));
    if (strongest === 0) return; // a computer
    if (!this.canShake) {
      this.canShake = true;
      this.#options.onMotion();
    }
    if (strongest <= SHAKE || now < this.#nextShake) return;
    this.#nextShake = now + NEXT_SHAKE;
    this.#options.onShake();
  }
}
