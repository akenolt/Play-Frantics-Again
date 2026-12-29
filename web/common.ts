// What our pages have in common.

import { piece, type Piece } from './pieces.ts';

const EMOJI: Readonly<Record<string, string>> = {
  Chicken: '🐔', Elephant: '🐘', Elk: '🦌', Baboon: '🐵', Cow: '🐮', Hound: '🐶', Croc: '🐊', Giraffe: '🦒', Horse: '🐴', Swine: '🐷', Platypus: '🦆', Rhino: '🦏',
};

export const emoji = (animal: string | null): string => EMOJI[animal ?? ''] ?? '🎭';
export const text = (content: string): Piece => piece('p', {}, content);
export const title = (content: string): Piece => piece('h1', {}, content);
export const picture = (content: string, name = 'picture'): Piece => piece('div', { class: name, 'aria-hidden': 'true' }, content);
/** The animal stays next to the photo, because that's who runs around on the TV. */
export const face = (animal: string | null, photo: string | undefined): Piece => (
  piece('div', { class: 'face' }, ...(photo ? [piece('img', { src: photo, alt: '' })] : []), picture(emoji(animal), 'emoji'))
);
