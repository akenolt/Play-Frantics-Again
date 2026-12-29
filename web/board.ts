// The page on the relay's own screen. It asks the relay every second what's new, so it also notices if the relay stops or starts again.

import type { Board } from '../relay/board.ts';
import { showBoard, showGone } from './board-screens.ts';
import { languageSwitch, onLanguage, TEXTS, type Language } from './language.ts';
import { patch } from './pieces.ts';

// These times are in milliseconds.
const AGAIN = 1000;
const PATIENCE = 3000;

const main = document.querySelector('main')!;
let language: Language = 'en'; // until the end of this file
let relay: string | null = null;
/** What the relay has said last. Null if it hasn't answered, and undefined before the first question. */
let board: Board | null | undefined;

/** Null if the relay doesn't answer. */
const ask = (): Promise<Board | null> => fetch('board', { signal: AbortSignal.timeout(PATIENCE) }).then((response) => response.json() as Promise<Board>).catch(() => null);

function render(): void {
  const texts = TEXTS[language];
  if (board !== undefined) patch(main, [languageSwitch(language), ...(board ? showBoard(board, texts) : showGone(texts))]);
}

async function look(): Promise<void> {
  board = await ask();
  if (board && relay !== null && board.relay !== relay) return location.reload(); // a relay that has just been started may have another page
  relay = board?.relay ?? relay;
  render();
  setTimeout(look, AGAIN);
}

onLanguage((chosen) => {
  language = chosen;
  document.title = TEXTS[language].laptop.tab;
  render();
});
void look();
