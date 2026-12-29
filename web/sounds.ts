// The page's own sounds. Nobody has recorded them: each one is a formula for where the loudspeaker is at each moment. So there's nothing to
// download, and nothing that belongs to somebody else.

import type { Screen } from '../relay/messages.ts';

/** How often per second we calculate where the loudspeaker is. That's enough for tones up to 12,000 Hz. */
export const RATE = 24_000;
/** Whatever is left of a sound at its end disappears in this time. Otherwise, it would end with a click. */
const ENDING = 0.01; // seconds

interface Sound {
  /** In seconds. */
  readonly length: number;
  /** It starts again whenever it's over. */
  readonly repeats: boolean;
  /** Its loudest moment. The loudspeaker can't do more than 1. */
  readonly peak: number;
  /** Returns the formula. It gets the time in seconds, and it may count on getting one moment after the other. */
  readonly make: (random: () => number) => (t: number) => number;
}

const sine = (turns: number): number => Math.sin(2 * Math.PI * turns);
/** Dies away. After this time, about a third is left. Before the start, there's nothing. */
const fade = (t: number, time: number): number => (t < 0 ? 0 : Math.exp(-t / time));
/** Rises from 0 to 1 and falls again, while x goes from 0 to 1. */
const swell = (x: number): number => (x > 0 && x < 1 ? Math.sin(Math.PI * x) : 0);
const bell = (t: number, frequency: number): number => fade(t, 0.16) * sine(frequency * t) + 0.3 * fade(t, 0.05) * sine(3 * frequency * t);

/** Lets the tones around a frequency through. It can move all the time, but only up to 4000 Hz. */
function filter(): (input: number, frequency: number, sharpness: number) => number {
  let low = 0;
  let band = 0;
  return (input, frequency, sharpness) => {
    const step = 2 * Math.sin((Math.PI * frequency) / RATE);
    low += step * band;
    band += step * (input - low - band / sharpness);
    return band / sharpness;
  };
}

export const SOUNDS = {
  /** The fox calls: a hammer hits the two bells of an old telephone in turn. It rings twice, and then there's a pause. */
  ring: {
    length: 3, repeats: true, peak: 0.9,
    make() {
      const bells = [1050, 1330].map((frequency, i) => ({ frequency, hits: [0, 1].flatMap((ring) => Array.from({ length: 8 }, (_, hit) => ring + (hit + i / 2) / 11)) }));
      return (t) => bells.reduce((sum, { frequency, hits }) => {
        while (hits.length > 1 && hits[1]! <= t) hits.shift();
        const since = t - hits[0]!;
        return sum + fade(since, 0.3) * sine(frequency * t) + 0.5 * fade(since, 0.12) * sine(2.4 * frequency * t) + 0.3 * fade(since, 0.05) * sine(4.1 * frequency * t);
      }, 0);
    },
  },

  /** The fox talks. Nobody can understand a word, but the screen says what it wants. */
  fox: {
    length: 4, repeats: false, peak: 0.7,
    make(random) {
      /** The voice gets this high, and the mouth opens this far. Both are frequencies. */
      const syllables: { readonly from: number; readonly to: number; readonly pitch: number; readonly mouth: number }[] = [];
      for (let from = 0.2; from < 3.5;) {
        const to = from + 0.12 + 0.12 * random();
        syllables.push({ from, to, pitch: 140 + 90 * random(), mouth: 650 + 850 * random() });
        from = to + (random() < 0.3 ? 0.15 : 0.01); // between two words, it's longer
      }
      const [throat, lips] = [filter(), filter()];
      let turns = 0;
      return (t) => {
        while (syllables.length > 1 && t > syllables[0]!.to) syllables.shift();
        const { from, to, pitch, mouth } = syllables[0]!;
        const open = swell((t - from) / (to - from));
        turns = (turns + (pitch * (1 + 0.15 * open)) / RATE) % 1;
        const voice = (2 * turns - 1) * Math.sqrt(open);
        const tone = 350 + (mouth - 350) * open;
        return throat(voice, tone, 5) + 0.5 * lips(voice, 2.4 * tone, 6);
      };
    },
  },

  /** Look at your phone, there's something to do. */
  ding: { length: 0.8, repeats: false, peak: 0.5, make: () => (t) => bell(t, 1175) + bell(t - 0.1, 1568) },

  /** The animal has hit something. For phones that can't vibrate. */
  thud: {
    length: 0.3, repeats: false, peak: 0.9,
    make(random) {
      const wood = filter();
      return (t) => fade(t, 0.05) * Math.tanh(3 * sine(250 * t + 10 * (1 - fade(t, 0.03)))) + 4 * wood(fade(t, 0.012) * (random() - 0.5), 1200, 1.5);
    },
  },

  /** The player shakes the phone, and something tumbles around in the box. */
  rattle: {
    length: 0.35, repeats: false, peak: 0.6,
    make(random) {
      const knocks = Array.from({ length: 5 }, (_, i) => ({ at: 0.05 * (i + random()), loudness: 1 - 0.15 * i, tone: 400 + 600 * random(), cardboard: filter() }));
      return (t) => knocks.reduce((sum, { at, loudness, tone, cardboard }) => sum + loudness * cardboard(fade(t - at, 0.012) * (random() - 0.5), tone, 2), 0);
    },
  },

  /** The camera takes a photo. */
  shutter: {
    length: 0.25, repeats: false, peak: 0.6,
    make(random) {
      const metal = filter();
      return (t) => metal((fade(t, 0.008) + 0.8 * fade(t - 0.09, 0.015)) * (random() - 0.5), 3000, 2);
    },
  },

  /** The phone thinks about a face. */
  scan: {
    length: 1.6, repeats: true, peak: 0.25,
    make(random) {
      const notes = Array.from({ length: 16 }, () => 523 * 2 ** ([0, 2, 4, 7, 9, 12, 14, 16][Math.floor(8 * random())]! / 12));
      return (t) => swell(((10 * t) % 1) * 1.25) * sine((notes[Math.floor(10 * t)] ?? 0) * t);
    },
  },

  /** The cannon shoots, or a chair starts. */
  twang: {
    length: 0.6, repeats: false, peak: 0.7,
    make() {
      const rubber = filter();
      let turns = 0.5;
      return (t) => {
        turns = (turns + (250 * (1 + 0.35 * fade(t, 0.15) * sine(14 * t))) / RATE) % 1;
        return fade(t, 0.16) * Math.tanh(4 * rubber(2 * turns - 1, 500 + 2000 * fade(t, 0.1), 1.5));
      };
    },
  },
} as const satisfies Readonly<Record<string, Sound>>;

export type SoundName = keyof typeof SOUNDS;

/** Calculates a whole sound. Some of them are a bit different on each phone. */
export function render(name: SoundName, random: () => number = Math.random): Float32Array<ArrayBuffer> {
  const { length, peak, make } = SOUNDS[name];
  const formula = make(random);
  const samples = Float32Array.from({ length: length * RATE }, (_, i) => formula(i / RATE));
  const loudest = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
  return samples.map((sample, i) => (sample / loudest) * peak * Math.min(1, (samples.length - i) / (ENDING * RATE)));
}

/**
 * What the players hear when this screen comes up, or null. On all the screens with a "ding", there's something to do, and the others may
 * have to wait for it. `isNew` is true for players who have just joined.
 */
export function soundOf(screen: Screen, isNew: boolean): SoundName | null {
  switch (screen.name) {
    case 'connecting': return isNew && !screen.trouble ? 'scan' : null;
    case 'call': return 'ring';
    case 'mission': return 'fox';
    case 'play': return screen.button === null ? null : 'ding';
    case 'launcher': return screen.ready ? 'ding' : null;
    case 'ready': case 'calibrate': case 'swipe': case 'auction': case 'sabotage': case 'give': case 'trap': return 'ding';
    default: return null;
  }
}
