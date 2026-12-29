// Makes a player's portrait for the TV, a small and square JPG file. It's either a photo or a drawing.

import { PHOTO_SIZE } from '../relay/messages.ts';

/**
 * The console sends all portraits to every player, again at each level, at only 15 kB per second. But with less than this, detailed photos
 * get ugly blocks.
 */
const SMALL_ENOUGH = 6000; // bytes

/** Returns a data URL with whatever `paint` has painted. */
export function makePortrait(paint: (pen: CanvasRenderingContext2D) => void): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PHOTO_SIZE;
  paint(canvas.getContext('2d')!);
  for (let percent = 75; ; percent -= 5) { // each browser has its own idea of quality
    const url = canvas.toDataURL('image/jpeg', percent / 100);
    if ((url.length - url.indexOf(',')) * 3 / 4 <= SMALL_ENOUGH || percent === 0) return url;
  }
}
