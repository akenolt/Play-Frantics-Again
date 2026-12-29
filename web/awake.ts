// Keeps the phone's screen on while somebody plays. Browsers offer this only to pages with HTTPS. If the page comes from the relay itself,
// the screen goes off as usual.

export class Awake {
  #wanted = false;
  #lock: WakeLockSentinel | null = null;
  #asking = false;

  constructor() {
    // After a reload, the first tap starts it again.
    for (const tap of ['click', 'touchend']) document.addEventListener(tap, () => this.#start());
    document.addEventListener('visibilitychange', () => this.#start());
  }

  /** Call this during a tap. */
  set(wanted: boolean): void {
    this.#wanted = wanted;
    if (wanted) return this.#start();
    this.#lock?.release().catch(() => {});
  }

  /** If the browser refuses, the next tap tries again. */
  #start(): void {
    if (this.#wanted && !document.hidden && navigator.wakeLock) this.#lockScreen().catch(() => {});
  }

  /** The browser itself ends this whenever the page is hidden. */
  async #lockScreen(): Promise<void> {
    if (this.#asking || this.#lock?.released === false) return;
    this.#asking = true;
    try {
      this.#lock = await navigator.wakeLock.request('screen');
      if (!this.#wanted) await this.#lock.release();
    } finally {
      this.#asking = false;
    }
  }
}
