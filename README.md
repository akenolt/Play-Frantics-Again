# Play Frantics Again

Frantics is a party game for the PlayStation 4, and the players' phones are its controllers. That needs an app, and the app is no longer in the app stores. With this project, **any phone with a browser can join again**. Nobody has to install anything on it.

![Four phones: joining with a photo and a name, choosing an animal, a game with a big button, and freezing another player](docs/images/phones.png)

You still need your own copy of the game and a PlayStation. A small program on a computer in the same network, the **relay**, connects the phones to it. [One command](#play) starts it.

**This is an unofficial fan project, free and without ads.** It isn't connected to Sony or the makers of the game, and contains nothing of theirs: no code, no pictures and no sounds.

## How far it is

Three people have played a whole game on a real PS5 with their phones, up to The Grand Finale, and it went well. That was six of the sixteen minigames. The page has the controls for [all of them](docs/minigames.md), but the others have only met our own fake console so far. **Nobody has tried a PS4 or an Android phone yet.** Both should work, so please [tell us](CONTRIBUTING.md#tell-us-how-your-evening-went) if you do.

The relay looks for your console by itself. That's new, and it has only found the fake one so far. If it doesn't find yours, [tell it the address](#if-it-doesnt-work).

## What you need

- **A PlayStation with Frantics,** in your home network
- **A computer in the same network,** with Windows, macOS or Linux. A cable is better than Wi-Fi. So far, only Windows has met a real console. On Linux, all tests pass, and nobody has tried macOS yet.
- **[Node.js](https://nodejs.org) on this computer,** 22.18 or newer. The installer from its website is enough.
- **A phone for each player,** up to four, in the same Wi-Fi. They need the internet to open the page for the first time.

## Play

1. **Open a terminal** on the computer. On Windows, press the Windows key, type `cmd` and press Enter. On a Mac, open the app Terminal.
2. **Type this,** and press Enter:

   ```sh
   npx play-frantics-again
   ```

   The first time, it asks if it may install the package. Press Enter once more. If the computer asks whether Node.js may accept connections from the network, allow it.

3. **Open the link** that it shows, on the same computer. Usually, that's `http://localhost:7700`.
4. **Open Frantics on the PlayStation.** As soon as the relay has found it, the page shows a QR code.
5. **Scan the code with each phone** when the TV shows how to join. Then everybody takes a photo and types a name.

![The page on the computer: a big QR code, and three players who have joined](docs/images/laptop.png)

To stop, close the terminal, or press Ctrl+C in it. The next time, the same command starts the newest version.

**You can try it without a console, too.** This brings a fake one:

```sh
npx play-frantics-again --demo
```

**Good to know:**

- **A phone may disappear for a while.** If somebody locks it, reloads the page or loses the Wi-Fi, they get their seat back. After a minute, the game goes on without them.
- **The internet may disappear too.** The game itself only runs in your own network. See [how it works](docs/how-it-works.md).
- **Turn the sound on.** The phone rings when the fox has a secret mission for somebody.
- **The page speaks English, Ukrainian and Russian.** The 🌐 on the first screen changes that. You can [add a language](docs/languages.md).
- **The computer stays awake,** except on Linux. If it's a laptop, leave the lid open and plug it in.

## If it doesn't work

| What you see | What helps |
|---|---|
| The terminal doesn't know `npx` | Install [Node.js](https://nodejs.org), and open a new terminal after that. |
| PowerShell says that running scripts is disabled | Use the Command Prompt instead: press the Windows key, type `cmd` and press Enter. |
| The relay doesn't find the console | Is Frantics open, and not just the console's menu? Is the computer in the same network, and without a VPN? On a Mac, use Apple's own Terminal, because other terminal apps may first need the [permission for the local network](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy). If that doesn't help, start the relay with the console's address, for example `npx play-frantics-again 192.0.2.20`. On a PS4, the address is under **Settings > Network > View Connection Status**. On a PS5, it's under **Settings > Network > Connection Status > View Connection Status**. |
| The phone can't reach the laptop | Is it in the same Wi-Fi, and not in one for guests? Does the computer's firewall let Node.js accept connections? |
| The phone opens the page, but it doesn't fit the relay | Reload the page while the phone has internet. If that doesn't help, stop the relay and start it again. |
| Shaking and tilting do nothing | Safari asks once if the page may use the motion sensors. If somebody has refused, they can tap on the box and drag the animal on the screen instead. To be asked again, close Safari completely and scan the code once more. |

## Record an evening

If something goes wrong, a recording helps to find out why:

```sh
npx play-frantics-again --record
```

The relay says where the recording ends up. The names and photos of all players are in it, so tell your guests, and keep these files to yourself. Without `--record`, nothing is saved.

## Privacy

- **Names and photos** go from the phone directly to your computer and the console, and to the phones of the other players. They never go over the internet.
- **The computer keeps them only until the relay stops,** and the phones don't store them at all.
- **The page comes from GitHub Pages.** GitHub sees and stores the IP address of each phone that opens it, like any website. It doesn't learn who plays.
- **Only phones that have scanned the QR code can join,** and nobody else in the network can read along.

The details are in [What is stored where](docs/how-it-works.md#what-is-stored-where). If you don't want to depend on GitHub, put the page on [your own web server](docs/hosting.md).

## Documents

- [How it works](docs/how-it-works.md): the parts, and why each of them is there
- [The minigames](docs/minigames.md): what the phone does in each, and what has been tried
- [The protocol](docs/protocol.md) and [all messages](docs/messages.md): how the game talks to a phone
- [Languages](docs/languages.md): which ones there are, and how to add one
- [The page on your own web server](docs/hosting.md)
- [Help with this project](CONTRIBUTING.md): what helps most, how to change something, and the tools

## Licence and names

The code and the documents have the [MIT licence](LICENSE). You may use, change and share them.

Frantics, PlayLink and PlayStation are trademarks of Sony Interactive Entertainment. They appear here only to say what this project works with. The project isn't endorsed by Sony.

Please don't ask here for the game or its app, and don't post copies of them.
