# Languages

The pages speak **English, Ukrainian and Russian**. That goes for the page on the phones and the one on the laptop's own screen. The terminal and these documents are only in English, and so is what the laptop's page says about a problem with the web server.

## Which language a phone gets

- **The first language of its browser that we have,** or else English.
- **The 🌐 in the corner changes it.** It's on the first screen. During a game, tap on "Leave" twice, choose another language, and join again with a new photo and your name. The seat is still yours.
- **The browser remembers the choice.** The laptop's page has a choice of its own.
- **A party can mix languages.** Neither the relay nor the console knows which one a phone speaks.

## Names

- **Minigames:** in English and Russian, they probably have the same names as on the TV. The game has no Ukrainian, so these names are ours.
- **Items and animals:** these translations are ours, so the TV may use other words.
- **Computer players:** the phones call them what the console calls them, for example "Elk", because the TV does that too.
- **People** can type any letters. Phones and laptop show them. But a console that speaks English probably [can't show Cyrillic letters](protocol.md#names-and-languages) on the TV, so Latin ones are the safe choice until somebody has tried it.

## Change a text, or add a language

All words are in `web/texts/`, with one file for each language. The code has none.

1. Copy [en.ts](../web/texts/en.ts), for example to `de.ts`, and translate it. Its comments explain the texts that aren't obvious. For words that change with a number or in a sentence, look at how [uk.ts](../web/texts/uk.ts) does it.
2. Add the language to `TEXTS` in [language.ts](../web/language.ts). In the [tests](../tests/languages.test.mjs), say which letters it has.
3. Run `npm test`. It finds texts that are missing, names without a translation, and letters that belong to another language.
4. Run this, and open the address that it prints. It shows all screens of the phones side by side, with a red frame around those where something doesn't fit:

   ```sh
   node tools/show-screens.mjs
   ```

   Then try it with `320 568` for a very small phone, and with `667 331` for one that lies on its side.
5. Try it on a phone. For that, the page has to come [from a web server of your own](hosting.md), because the public one doesn't have your text yet.

**Rules for the texts:**

- **Friendly and short.** In Ukrainian and Russian, players are "ти" and "ты".
- **No text says if a player is a man or a woman.** So Ukrainian and Russian avoid the past tense for players: "Победа!", but not "Ты победил".
- **Players' names stay as they were typed,** so a sentence has to work without another ending: "Пусть победит Anna".
- **Big buttons have one line** for about 20 letters.
- **Items have little space,** because three of them share a row. After nine letters, a word needs a `\u00AD` where it can be split.

**What has been tried** on 2026-12-27: in Chrome on a PC, nothing is cut off in any language or in any of the three sizes. Only the first screen scrolls a little on small phones when it shows an error. On an iPhone, the pages look and read right too.
