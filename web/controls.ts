// The controls of the minigames: swiping, the big button, the launcher, and tilting. This file turns fingers and the tilt into messages.
// screens.ts says what the controls look like, and here, they only move. Before the first game, this also notices when the phone is shaken.

import type { FromPhone, Screen, View } from '../relay/messages.ts';
import { Handle } from './handle.ts';
import { MotionSensor } from './motion.ts';
import { type OnSwipe, type Point, SwipeDetector } from './swipes.ts';
import { type Lean, lean, UPRIGHT } from './tilt.ts';

/** On these screens, everything belongs to the fingers. The browser doesn't get to scroll, zoom or go back a page meanwhile. */
const SCREENS: readonly Screen['name'][] = ['swipe', 'play', 'launcher', 'calibrate'];
const TO_SHAKE: readonly Screen['name'][] = ['box', 'look'];

// These times are in milliseconds.
/** The official app sends the tilt ten times per second, too, and what comes from the launcher and the calibration 30 times. */
const TILT = 100;
const PULL = 33;
/** The calibration is over when the player has held the phone still for this long, as in the app. */
const STEADY = 1700;

/** A full pull is this long. 1 is the width of the screen. */
const LAUNCHER = 0.4;
const STICK = 0.2;
/** Whoever lets go before this only wanted to try. */
const SHORTEST = 0.15;

export interface ControlsOptions {
  readonly send: (message: FromPhone) => void;
  /** The player has shaken the phone on a screen that waits for it. */
  readonly onShake: () => void;
  /** Comes when the screen should look different. */
  readonly onChange: () => void;
}

export class Controls {
  readonly #options: ControlsOptions;
  readonly #sensor: MotionSensor;
  readonly #swipes = new SwipeDetector((...swipe) => this.#swipe(...swipe));
  readonly #handle = new Handle();
  #view: View | null = null;
  /**
   * How the page was turned on the phone during the calibration, or when the tilting began. If the player leans the phone far to the side,
   * the browser may turn the page, but the game goes on.
   */
  #turned = 0;
  /** The finger on the big button. */
  #finger: number | null = null;
  #lastPull: Point = { x: 0, y: 0 };
  /** For how long the player has held the phone still. */
  #still = 0;

  constructor(options: ControlsOptions) {
    this.#options = options;
    this.#sensor = new MotionSensor({
      onTilt: (isFirst) => { if (isFirst) options.onChange(); else this.#move(); },
      onShake: () => { if (this.#view && !this.#view.paused && TO_SHAKE.includes(this.#view.screen.name)) options.onShake(); },
      onMotion: options.onChange,
    });
    document.addEventListener('pointerdown', (event) => this.#down(event));
    document.addEventListener('pointermove', (event) => this.#drag(event));
    document.addEventListener('pointerup', (event) => this.#up(event, true));
    document.addEventListener('pointercancel', (event) => this.#up(event, false));
    for (const touch of ['touchstart', 'touchmove'] as const) document.addEventListener(touch, (event) => { if (this.#isOn && event.cancelable) event.preventDefault(); }, { passive: false });
    setInterval(() => this.#sendTilt(), TILT);
    setInterval(() => {
      this.#sendPull();
      // The app also repeats this until the console goes on. Maybe once isn't enough.
      if (this.#view?.screen.name === 'calibrate' && this.isSteady) this.#options.send({ type: 'steady' });
    }, PULL);
  }

  /** Call this during a tap, because the browser may have to ask the player if the page may know how the phone is held and moved. */
  start(): void {
    this.#sensor.start();
  }

  /** The browser doesn't tell how the phone is tilted. Then, a finger steers. */
  get needsStick(): boolean {
    return this.#sensor.angles === null;
  }

  /** The browser tells how the phone is moved. Otherwise, the player taps instead of shaking it. */
  get canShake(): boolean {
    return this.#sensor.canShake;
  }

  /** The player is holding the phone still. */
  get isStill(): boolean {
    return this.#still > 0;
  }

  /** The player has held it still for long enough. */
  get isSteady(): boolean {
    return this.#still >= STEADY;
  }

  /** Call this after each change of the page. On a `fresh` screen, only new touches count. */
  show(view: View | null, fresh: boolean): void {
    if (this.#directions(view) && !this.#directions(this.#view)) this.#turned = angle();
    this.#view = view;
    if (fresh) {
      this.#swipes.reset();
      this.#handle.letGo();
      this.#press(null);
      this.#still = 0;
    }
    this.#move();
  }

  get #isOn(): boolean {
    return this.#view !== null && SCREENS.includes(this.#view.screen.name);
  }

  #directions(view: View | null): View['tilt'] {
    return view?.screen.name === 'calibrate' ? view.screen.tilt : view?.tilt ?? null;
  }

  get #lean(): Lean {
    const directions = this.#directions(this.#view);
    if (!directions) return UPRIGHT;
    if (this.#sensor.angles) return lean(this.#sensor.angles, directions, this.#turned);
    const { x, y } = this.#view?.screen.name === 'launcher' ? UPRIGHT : this.#handle.pull;
    return { x, y: directions === 'all' ? y : 0, upsideDown: false };
  }


  #down(event: PointerEvent): void {
    const screen = this.#view?.screen;
    const isPlaying = screen?.name === 'play';
    const onStick = this.needsStick && (screen?.name === 'calibrate' || (isPlaying && (!screen.button || (event.target as Element).closest('.steer'))));
    if (screen?.name === 'swipe') this.#swipes.down(event.pointerId, event);
    else if (screen?.name === 'launcher' || onStick) this.#handle.down(event.pointerId, event);
    else if (isPlaying && screen.button === 'free') {
      this.#options.send({ type: 'button', down: true, at: event.timeStamp });
      this.#press(event.pointerId);
    }
  }

  #drag(event: PointerEvent): void {
    this.#swipes.move(event.pointerId, event, width(), event.timeStamp);
    if (this.#handle.move(event.pointerId, event, width() * (this.#view?.screen.name === 'launcher' ? LAUNCHER : STICK))) this.#move();
  }

  #up(event: PointerEvent, lifted: boolean): void {
    this.#swipes.move(event.pointerId, event, width(), event.timeStamp, true);
    if (event.pointerId === this.#finger) {
      this.#options.send({ type: 'button', down: false, at: event.timeStamp });
      this.#press(null);
    }
    if (!this.#handle.move(event.pointerId, event, width() * LAUNCHER)) return;
    if (this.#view?.screen.name === 'launcher' && this.#view.screen.ready) {
      const { x, y } = this.#handle.pull;
      const shoot = lifted && Math.hypot(x, y) >= SHORTEST;
      this.#options.send({ type: 'launch', ...(shoot ? { x, y } : { x: 0, y: 0 }), shoot, at: event.timeStamp });
    }
    this.#handle.letGo();
    this.#lastPull = this.#handle.pull;
    this.#move();
  }

  #press(finger: number | null): void {
    this.#finger = finger;
    document.body.toggleAttribute('data-pressed', finger !== null);
  }

  #swipe(...[x, y, at]: Parameters<OnSwipe>): void {
    this.#options.send({ type: 'swipe', x, y, at });
    const length = Math.max(0.01, Math.hypot(x, y));
    const away = `translate(${(35 * x) / length}vmin, ${(-35 * y) / length}vmin)`;
    document.querySelector('.swiper')?.animate([{ transform: 'none' }, { transform: away }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
  }

  #sendTilt(): void {
    if (this.#view?.tilt) this.#options.send({ type: 'tilt', ...this.#lean });
    if (this.#view?.screen.name !== 'calibrate' || this.isSteady) return;
    this.#turned = angle();
    const { x, y, upsideDown } = this.#lean;
    const wasStill = this.isStill;
    this.#still = x === 0 && y === 0 && !upsideDown ? this.#still + TILT : 0;
    if (this.isSteady || this.isStill !== wasStill) this.#options.onChange();
  }

  /** The TV shows where the launcher points while the finger is still on it. */
  #sendPull(): void {
    const [{ pull, isHeld }, screen] = [this.#handle, this.#view?.screen];
    if (!isHeld || screen?.name !== 'launcher' || !screen.ready || (pull.x === this.#lastPull.x && pull.y === this.#lastPull.y)) return;
    this.#lastPull = pull;
    this.#options.send({ type: 'launch', ...pull, shoot: false, at: performance.now() });
  }

  /** Moves what follows the finger or the tilt. */
  #move(): void {
    const control = document.querySelector<HTMLElement>('.steer, .launcher');
    if (!control) return;
    const { x, y } = control.className.includes('launcher') ? this.#handle.pull : this.#lean;
    for (const [name, value] of Object.entries({ '--x': x, '--y': -y, '--length': Math.hypot(x, y), '--angle': `${Math.atan2(x, y)}rad` })) control.style.setProperty(name, String(value));
  }
}

const width = (): number => Math.min(innerWidth, innerHeight);
const angle = (): number => screen.orientation?.angle ?? 0;
