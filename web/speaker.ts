// Plays the page's sounds, and lets the phone vibrate if it can. Browsers only allow sounds after the player has tapped somewhere.

import { RATE, render, SOUNDS, type SoundName } from './sounds.ts';

// These times are in milliseconds.
/** If a short sound can't start by then, we rather skip it. */
const TOO_LATE = 500;
/** A sound that ends early gets quieter this quickly. Otherwise, there would be a click. */
const HUSH = 20;
/** For as long as the fox waits, the phone vibrates in this rhythm, like the official app. */
const RINGING = Array.from({ length: 30 }, (_, i) => (i % 2 ? 500 : 2000));
const VIBRATIONS: Readonly<Partial<Record<SoundName, number | number[]>>> = { ring: RINGING, ding: 150, thud: 200 };

/** Only Safari has this. With "playback", an iPhone also plays the page's sounds if it's on silent. */
interface AudioSession { type: 'auto' | 'playback' }

export class Speaker {
  #isOn: boolean;
  #context: AudioContext | null = null;
  readonly #recordings = new Map<SoundName, AudioBuffer>();
  /** What belongs to the current screen, and how to end it. */
  #tune: { readonly name: SoundName | null; readonly end: () => void } = { name: null, end() {} };

  constructor(isOn: boolean) {
    this.#isOn = isOn;
    for (const tap of ['click', 'touchend']) document.addEventListener(tap, () => this.#wake());
    document.addEventListener('visibilitychange', () => { if (this.#context) this.#wake(); }); // a phone call stops all sounds, for example
  }

  /** Without the sound, the phone still vibrates. */
  set isOn(isOn: boolean) {
    this.#isOn = isOn;
    const { name, end } = this.#tune;
    end();
    this.#tune = { name, end: name && SOUNDS[name].repeats ? this.#start(name) : () => {} };
  }

  /**
   * Plays what belongs to the current screen, and ends what belonged to the one before. Call this after each change of the page. If the
   * player `isAttentive`, nobody has to call them with a "ding".
   */
  show(name: SoundName | null, fresh: boolean, isAttentive = false): void {
    if (!fresh && name === this.#tune.name) return;
    this.#tune.end();
    if (this.#tune.name === 'ring') navigator.vibrate?.(0);
    // Everybody has to wait for the player whom the fox calls. So this call is the only thing that an iPhone on silent plays, too.
    const { audioSession } = navigator as Navigator & { audioSession?: AudioSession };
    if (audioSession) audioSession.type = name === 'ring' || name === 'fox' ? 'playback' : 'auto';
    this.#tune = { name, end: name && !(name === 'ding' && isAttentive) ? this.play(name) : () => {} };
  }

  /** Plays something on top of everything else. Returns a function that ends it early. */
  play(name: SoundName): () => void {
    const pattern = VIBRATIONS[name];
    const vibrates = pattern !== undefined && navigator.vibrate?.(pattern);
    return vibrates && name === 'thud' ? () => {} : this.#start(name);
  }

  #start(name: SoundName): () => void {
    const context = this.#context;
    if (!this.#isOn || !context) return () => {};
    const [source, volume] = [context.createBufferSource(), context.createGain()];
    source.buffer = this.#recordingOf(name, context);
    source.loop = SOUNDS[name].repeats;
    source.connect(volume).connect(context.destination);
    source.start();
    // While the browser doesn't allow any sound, this one waits, and would surprise the player later.
    if (!source.loop) setTimeout(() => { if (context.state !== 'running') source.stop(); }, TOO_LATE);
    return () => {
      volume.gain.setTargetAtTime(0, context.currentTime, HUSH / 1000);
      setTimeout(() => source.stop(), 6 * HUSH);
    };
  }

  /** Once a tap has started it, the browser also lets it go on without one. */
  #wake(): void {
    if (!globalThis.AudioContext || document.hidden) return;
    this.#context ??= new AudioContext();
    if (this.#context.state !== 'running') this.#context.resume().catch(() => {});
  }

  /** This takes a few hundredths of a second at most, and only the first time. */
  #recordingOf(name: SoundName, context: AudioContext): AudioBuffer {
    const known = this.#recordings.get(name);
    if (known) return known;
    const samples = render(name);
    const recording = context.createBuffer(1, samples.length, RATE);
    recording.copyToChannel(samples, 0);
    this.#recordings.set(name, recording);
    return recording;
  }
}
