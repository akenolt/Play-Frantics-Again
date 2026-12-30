// What the page on the relay's own screen looks like. Its words come from web/texts/, except for a problem that the relay describes.

import type { Board } from '../relay/board.ts';
import type { Guest } from '../relay/room.ts';
import { face, picture, text, title } from './common.ts';
import { piece, type Piece } from './pieces.ts';
import type { Texts } from './texts/en.ts';

const SIGNS: Readonly<Record<Guest['state'], string>> = { joining: '⏳', animal: '⏳', box: '⏳', look: '⏳', ready: '✅', in: '✅', away: '📵', out: '💤', 'no answer': '⚠️', lost: '⚠️', 'no room': '⚠️' };

const small = (content: string): Piece => piece('p', { class: 'small' }, content);

const showGuest = ({ name, animal, photo, state }: Guest, { laptop }: Texts): Piece => (
  piece('li', { class: state === 'away' || state === 'out' ? 'away' : '' },
    face(animal, `data:image/jpeg;base64,${photo}`),
    piece('div', {}, piece('strong', {}, name), small(laptop.states[state])),
    picture(SIGNS[state], 'sign'))
);

export function showBoard({ isDemo, console, code, address, moved, isRecorded, guests, problem }: Board, texts: Texts): readonly Piece[] {
  const { laptop, disclaimer } = texts;
  const about = [isDemo && laptop.demo, isRecorded && laptop.recorded, disclaimer].filter(Boolean).join(' ');
  if (!code) return [picture('📺', 'picture busy'), title(laptop.waiting), text(isDemo ? laptop.starting : console ? laptop.noAnswer(console) : laptop.looking), small(about)];
  const news = [
    moved && guests.some(({ state }) => state === 'away' || state === 'out') && laptop.moved,
    problem,
  ].filter((words) => typeof words === 'string');
  const isTight = guests.length + 2 * news.length > 4; // for a small laptop
  return [
    piece('div', { class: 'invitation' },
      piece('img', { class: 'code', src: code, alt: laptop.code }),
      piece('div', {},
        title(laptop.scan),
        text(`${laptop.sameWifi}${address ? ` ${laptop.typeAddress(address)}` : ''}`),
        ...news.map((words) => piece('p', { class: 'news' }, words)),
        guests.length > 0
          ? piece('ul', { class: `players ${isTight ? 'tight' : ''}` }, ...guests.toSorted((a, b) => Number(a.state === 'out') - Number(b.state === 'out')).map((guest) => showGuest(guest, texts)))
          : text(laptop.nobody))),
    small(about),
  ];
}

/** The relay doesn't answer any more. */
export function showGone({ laptop }: Texts): readonly Piece[] {
  return [picture('🔌'), title(laptop.stopped), text(laptop.startAgain)];
}
