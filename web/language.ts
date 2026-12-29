// Which language a page speaks. The browser knows what its owner reads, and a globe in the corner is for everybody else.

import { picture } from './common.ts';
import { piece, type Piece } from './pieces.ts';
import { en } from './texts/en.ts';
import { ru } from './texts/ru.ts';
import { uk } from './texts/uk.ts';

/** Everything that our pages say, by the usual code of each language. */
export const TEXTS = { en, uk, ru };
export type Language = keyof typeof TEXTS;

/** What the browser stores the choice under. Other pages may come from the same web server, and they share its memory. */
const MEMORY = 'frantics-language';

const isOurs = (code: string): code is Language => Object.hasOwn(TEXTS, code);

/** What somebody has chosen here before, or else the first of the browser's languages that we have. */
export function findLanguage(): Language {
  return [recall(), ...navigator.languages].map((code) => code.split('-')[0]!.toLowerCase()).find(isOurs) ?? 'en';
}

/** Calls this now, and again whenever somebody chooses another language. */
export function onLanguage(use: (language: Language) => void): void {
  const change = (language: Language): void => {
    document.documentElement.lang = language;
    use(language);
  };
  document.addEventListener('change', ({ target }) => {
    if (!(target instanceof HTMLSelectElement) || !isOurs(target.value)) return;
    keep(target.value);
    change(target.value);
  });
  change(findLanguage());
}

/** A globe. The browser's own list of languages lies over it, and nobody sees it until they tap there. */
export const languageSwitch = (current: Language): Piece => piece('div', { class: 'language' }, picture('🌐', 'globe'), piece('select', { 'aria-label': TEXTS[current].language },
  ...Object.entries(TEXTS).map(([code, { name }]) => piece('option', { value: code, lang: code, selected: code === current }, name))));

/** Some browsers don't let a page store anything. Then a choice only counts until the next reload. */
function recall(): string {
  try {
    return localStorage.getItem(MEMORY) ?? '';
  } catch {
    return '';
  }
}

function keep(language: Language): void {
  try {
    localStorage.setItem(MEMORY, language);
  } catch { /* see above */ }
}
