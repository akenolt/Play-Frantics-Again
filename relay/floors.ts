// The three floors of Chair Riots, one for each round. The console only says which round it is, so we have to know what they look like.

import type { Spot } from './messages.ts';

interface Place { readonly x: number; readonly y: number }
/** One of the squares that we divide a floor into. Both numbers start at 0, in the upper left corner. */
interface Square { readonly row: number; readonly column: number }

const SPOTS: Readonly<Record<string, Spot>> = { '.': 'free', T: 'target', '-': 'closed', s: 'start', ' ': 'outside' };
/**
 * What the player sees from the start, which is the last row. `target` is the place of the 'T' in the game's messages. They count from the
 * middle of a picture that is 3 wide and 4 high: x is a share of its width, and y one of its height.
 */
const FLOORS: readonly { readonly target: Place; readonly rows: readonly string[] }[] = [
  {
    target: { x: 0.01, y: 0.208 },
    rows: [
      '.....',
      '.....',
      '..T..',
      '.....',
      '.....',
      '.-.-.',
      '.....',
      '.....',
      'sssss',
    ],
  },
  {
    target: { x: 0.202, y: 0.245 },
    rows: [
      ' -...... ',
      ' ........',
      '-.....T.-',
      '..--....-',
      '..--.-.. ',
      '.....    ',
      '-.......-',
      '  .......',
      '   ssssss',
    ],
  },
  {
    target: { x: -0.135, y: 0.103 },
    rows: [
      '   .... ',
      '   .... ',
      ' -..... ',
      ' ...... ',
      '..T.... ',
      ' ...... ',
      '  .     ',
      '  .--...',
      '  ......',
      '  ssssss',
    ],
  },
];
/** From one square to the next one. */
const STEP: Place = { x: 0.09, y: (0.09 * 3) / 4 };

/** The console counts the rounds from 1, and there are only three. */
const floorOf = (round: number): (typeof FLOORS)[number] => FLOORS[round - 1] ?? FLOORS[0]!;

export const spotsOnFloor = (round: number): Spot[][] => floorOf(round).rows.map((row) => [...row].map((letter) => SPOTS[letter]!));

/** Where a square is, in the way in which the game's messages say it. */
export function placeOnFloor(round: number, { row, column }: Square): Place {
  const { target, rows } = floorOf(round);
  const middle = rows.findIndex((letters) => letters.includes('T'));
  return { x: target.x + (column - rows[middle]!.indexOf('T')) * STEP.x, y: target.y + (middle - row) * STEP.y };
}
