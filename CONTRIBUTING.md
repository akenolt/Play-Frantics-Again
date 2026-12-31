# Help with this project

The most useful thing is an evening with your console. This project has only met one PS5 so far, and probably only iPhones.

## Tell us how your evening went

Open an issue and say what you played with, also if everything was fine. Nobody has tried these yet:

- A **PS4**
- An **Android** phone, or four people with their phones at the same time
- The relay on a **Mac** or on **Linux**
- The [search for the console](docs/how-it-works.md#how-the-relay-finds-the-console)
- The [minigames](docs/minigames.md) that have only met our fake console

If something went wrong, this helps: the minigame, what the TV and the phone showed at that moment, the phone and its browser, and the last lines in the terminal. **Remove names, addresses and the link from them.** The link lets others into your game while they're in your network.

**Please don't attach recordings or photos of a party.** They show people who haven't agreed to that. If a recording could help, say so, and we find a way together. Often, a summary [without anything personal](#look-into-a-recording) is enough.

## What must stay out

This project contains only our own work, and it has to stay like that:

- **Nothing from the game or its app:** no code, not even rewritten by a tool, no pictures, sounds or texts, no files, and no links to copies of them.
- **Nothing that gets around a protection,** and nothing that changes the console or the game.
- **Nothing from projects whose licence doesn't fit** the [MIT licence](LICENSE), such as the GPL.
- **Nothing personal:** no recordings, names, photos or addresses. In examples, use `play.example.com` and `192.0.2.20`.

Facts are welcome: which message the console sends, and what the phone has to answer. Describe them in your own words. The game only sends numbers, so the names of messages, fields and screens are our own words, too.

## Start

You need [Node.js](https://nodejs.org) 22.18 or newer, and no console. Clone this project with Git, or download it (**Code > Download ZIP** on GitHub) and unpack it. Then type this in its folder:

```sh
npm ci
npm test
node relay/main.ts --demo
```

If PowerShell says that running scripts is disabled, use `npm.cmd` instead of `npm`.

`node relay/main.ts` is the same program as `npx play-frantics-again`, but with your changes. The demo is the real relay with the real page. Only the console is a fake one. If you have changed the page, add `--offline`, because the public page doesn't have your changes yet. Then the relay offers your page itself. In a browser on the same computer, `http://localhost` leads there too, and tilt and camera aren't blocked.

## Rules for changes

- **Say how sure you are.** Each claim about the game is **confirmed** (seen in the traffic of a real game, or tested with a real console), **likely** or a **guess**. They belong into [docs/protocol.md](docs/protocol.md) and [docs/messages.md](docs/messages.md), and new ones should say how we know.
- **Add a test,** and run `npm test` before each commit. On GitHub, the tests run on Linux and Windows, but not on macOS.
- **No new packages** without talking about it first. There are [two](docs/how-it-works.md#the-two-packages), and each one is a risk for everybody's laptop.
- **There's no build step for the relay.** Node.js runs the TypeScript files as they are, so they can only use types that can simply be removed. The [settings](tsconfig.json) for the TypeScript compiler know that. In packages from npm, Node.js refuses to do it, so [start.mjs](relay/start.mjs) removes the types there.
- **The page is a single file,** without a framework and without anything from other websites.
- **All words for players** are in `web/texts/`, in three languages. Write the ones that you can, and say which ones are missing. The [rules](docs/languages.md#change-a-text-or-add-a-language) are short.
- **If you change what page and relay say to each other,** nothing else is needed. The [version](docs/how-it-works.md#versions) changes by itself.
- **Leave the `version` in `package.json` alone.** If it changes on the main branch, GitHub publishes the relay on npm.

## The fake console

[tests/fake-console.mjs](tests/fake-console.mjs) behaves like the PS5 in our recordings. The demo and most tests use it. It has whole games of Friendless Runner and Kings of the Hill, and single screens of others.

It only proves that we agree with ourselves. So nothing counts as done before it has worked with a real console.

## Look into a recording

With [`--record`](README.md#record-an-evening), the relay saves what it says to the console and back in `captures/`. If you start it with `npx`, this folder is in `.play-frantics-again` in your home folder.

```sh
node tools/decode.mjs captures/evening.pcapng              # a summary
node tools/decode.mjs captures/evening.pcapng --messages   # every message with its time
```

The output leaves out names, photos, players' IDs and addresses. The recording itself has all of them.

A recording can also become a test. This keeps the messages and removes everything personal, but look through the result before you share it:

```sh
node tools/keep-evening.mjs captures/evening.pcapng > tests/evenings/2026-12-24.jsonl
```

From then on, the [tests](tests/evenings.test.mjs) play this evening again. The first time, they fail and print how each player was doing during the evening. If that's right, add it to `STATES` in the test.

## The phone check

This shows what a phone's browser allows without HTTPS:

```sh
node tools/phone-check.mjs
```

Open the address that it prints on a phone in the same network, with `http://` in front, and follow the page. It tries tilt, swipes, the connection and more, and takes about 20 seconds. The test below the results shows if the screen stays on, and takes two minutes. The results end up in `captures/`.

## More tools

| Command | What it does |
|---|---|
| `node tools/play.mjs 192.0.2.20` | Joins the game on a real console with a scripted player, stays for five minutes and leaves. It never starts the game. `--name` and `--animal` change the player. |
| `node tools/show-screens.mjs` | Shows all screens of the phones side by side |
| `node tools/build-page.mjs` | Writes the page for a [web server](docs/hosting.md) into `dist/` |
| `node tools/build-site.mjs` | Writes the whole public page, with a folder for each version. GitHub runs this after each change of the main branch, if all tests pass. |
| `node tools/check-version.mjs` | Tells if npm needs the version that's in `package.json`. GitHub runs this after that. |

## Folders

| Folder | What's in it |
|---|---|
| `relay/` | The program that runs during a party. It gives each phone a seat with its own connection to the console. |
| `web/` | The page for the phones, and the one for the laptop's own screen |
| `protocol/` | Reads and writes the game's packets and messages, and keeps a connection to the console |
| `tests/` | The tests and the fake console. The recorded bytes in there contain nothing personal. |
| `tools/` | The commands above |
| `docs/` | How everything works |
| `captures/` | Your recordings, which Git ignores |
| `local/` | A place for notes about your own set-up. Git ignores it. |
