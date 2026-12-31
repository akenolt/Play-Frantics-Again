# How it works

The game talks to its phone app over the local network. This project takes the app's place with two parts: a **page** that the players open in their phones' browsers, and a **relay**, a program on a computer near the console.

```
  GitHub Pages: only the page
            |
            |  over the internet, when a phone opens the page
            |
         phones  ------------------------------>  computer with the relay  ------>  console
                  directly, in the same Wi-Fi                               UDP
```

The game itself never goes over the internet, and nothing here talks to Sony's servers. The console just sees up to four phones in its network, as it always did.

"Confirmed", "likely" and "guess" mean the same as in the [protocol notes](protocol.md).

## Why there has to be a computer near the console

- **A web page can't speak the game's language.** The game only understands UDP packets, and browsers don't let pages send those.
- **Nobody can reach the console from outside.** So a server on the internet can't do this job: the router at home lets nobody in.
- **Somebody has to keep the seats.** The console drops a player after less than six seconds of silence. The relay stays connected while a phone is locked or reloads the page.

Any computer that runs Node.js will do. In the following, it's a laptop.

## Why the page comes from the internet

Phone browsers only let pages with HTTPS use the sensors and the camera. A page that comes directly from the laptop has no HTTPS, and this is what it may do then:

| Without HTTPS | iPhone, any browser | Android, Chrome and most others | Android, Firefox |
|---|---|---|---|
| Shake the phone at the beginning, and tilt it in 10 of the 16 minigames | [No][safari-tilt] | [No][chrome-tilt] | [Yes][firefox-tilt] |
| The camera inside the page | [No][camera] | [No][camera] | [No][camera] |
| Keep the screen on | [No][safari-lock] | [No][chrome-lock] | [No][firefox-lock] |
| Swipes, sound, connection | Yes | Yes | Yes |

For Safari, all rows but the one about the camera are **confirmed**. The rest is **likely**, from the browsers' source code and documentation.

For HTTPS on the laptop, each guest's phone would have to accept a certificate from it. That takes a domain, or several steps on every phone. So the page comes from a website that has HTTPS already, by default from GitHub Pages. That's just a place for two files. No program of ours runs there, and [any other web server](hosting.md) will do too.

For a place without internet, there's `--offline`. Then the relay offers the page itself. Players tap on the box instead of shaking the phone, drag the animal on the screen instead of tilting it, and take the photo with their camera app. This connection isn't encrypted, and everybody in the network can join. If you use `npx`, start the relay once while you still have internet. After that, this works without: `npx --offline play-frantics-again --offline`

## How a phone finds the laptop

A page with HTTPS may not open an ordinary connection to a laptop in the same Wi-Fi. But it may use WebRTC, which is made for video calls and brings its own encryption. Usually, a server on the internet introduces the two sides. We don't need one, because the QR code does it:

1. **The relay shows a QR code** with a link. Its last part, behind the `#`, has the laptop's address in the Wi-Fi, a password and the fingerprint of the relay's key. Browsers keep this part to themselves, so the website never gets it.
2. **The phone loads the page,** and the page prepares the connection with these facts.
3. **The phone asks the laptop if it's there,** and signs the question with the password. The relay only answers if the signature is right.
4. **Both agree on keys.** The phone checks the fingerprint, so nobody else can pretend to be the laptop.
5. **The page sends the password once more,** now encrypted. Otherwise, somebody who listens in the Wi-Fi could repeat the question from step 3 and get in.

So only phones that have seen the QR code can join, and nobody else in the Wi-Fi can read along. [libp2p](https://github.com/libp2p/specs/blob/master/webrtc/webrtc-direct.md) connects browsers to servers in the same way.

The password and the key stay the same from party to party, and so does the QR code, as long as the laptop has the same address. To lock out everybody who still has the old code, delete `settings.json`. Only the way from the relay to the console isn't encrypted, because the game itself doesn't do that.

In the code, [invitation.ts](../relay/invitation.ts) is the part behind the `#`, [relay/direct.ts](../relay/direct.ts) is the relay's half of the connection, and [web/direct.ts](../web/direct.ts) is the phone's.

## How the relay finds the console

The game answers everybody who asks it for a connection. So the relay puts the same question to every address in its network, until one of them answers like the game. The question has [a mistake in it](protocol.md#is-the-game-running), on purpose: the game refuses, and nobody joins. All other devices just ignore it.

- **In most home networks, one round takes less than a second.** If the game isn't open yet, the next round comes after two seconds. Later, the breaks get longer, up to ten seconds.
- **The relay believes the first one that answers like the game.** It can't check if that's really a console, and the console gets the names and photos of all players. So in a network with strangers, start the relay with the console's address.
- **In a very big network,** with more than 1022 addresses, it only asks those around its own.
- **With a VPN, it may ask in the wrong network.** Turn the VPN off, or start the relay with the console's address, too.

This has only found our [fake console](../CONTRIBUTING.md#the-fake-console) so far. But a real PS5 answers the same question in less than a millisecond, if the relay knows its address (**confirmed**).

## If something breaks off

| What happens | What we do |
|---|---|
| A phone is locked, reloads the page or loses the Wi-Fi | It gets its seat back, without typing anything. After a minute without the phone, the player leaves the game, so that the others can go on. But the seat stays free for them. |
| The internet is gone | The game goes on. A reload works too, because each phone keeps a copy of the page. Only new players need the internet. |
| The laptop gets a new address, for example in another Wi-Fi | The relay shows a new QR code. Only phones that have lost the connection have to scan it. |
| The relay stops, and starts again | Everybody joins again with photo and name, because the relay has forgotten them. The console gives them back their seats in the game. |
| Nobody touches the laptop for hours | On Windows and macOS, the relay keeps it awake, with the screen on, until nobody has touched a phone for an hour. On Linux, you have to turn off the sleep mode yourself. Leave the lid open, and plug it in. |
| A phone can't reach the laptop | The page says so. Usually, the phone is on mobile data or in a guest Wi-Fi that keeps devices apart, or the laptop's firewall blocks Node.js. |
| The page doesn't fit the relay | The page says so, after it has looked for a newer one. See [Versions](#versions). |

**What has been tried:** the first two rows worked with an iPhone, but only against the [fake console](../CONTRIBUTING.md#the-fake-console) so far. The others worked on a PC with Windows. On Linux, all tests pass, but nobody has played with the relay there or on a Mac yet.

## How fast it is

On an evening with a real PS5, three phones sent 1,491 taps, swipes and shots in 28 minutes. From the finger to the network cable, half of them took at most 19 ms, and 95 % at most 33 ms. The slowest took 112 ms (**confirmed**). With a single phone, it had been the same.

- **Swipes go out three times,** 15 ms apart, and the relay takes the first one that arrives. In a bad Wi-Fi that loses 15 % of all packets, all of 100 swipes arrived like this, and the slowest took 31 ms. That was a simulation on a PC (**confirmed**).
- **Tilt doesn't have to wait.** If a reading gets lost, the next one replaces it.
- **The relay measures every input** and says once a minute how long they took.

Nobody has compared this with the official app yet.

## What is stored where

| Where | What | How long |
|---|---|---|
| On the phone | A random number for the seat, the language, and whether the sound is off. Also a copy of the page. No name, no photo and no cookies. | Until the player deletes the browser's website data. Safari probably does that by itself [after seven days](https://webkit.org/tracking-prevention/) in which nobody has used the page. |
| On the laptop, in memory | Names and photos of the players | Until the player taps on "Leave", or the relay stops |
| On the laptop, in `settings.json` | The relay's password and key, and the address of your own web server, if you have one | Until you delete the file |
| On the laptop, in `captures/`, **only with `--record`** | Everything that goes between relay and console, with names and photos, and the time of each swipe and tap | Until you delete the files. The laptop's page says that the party is being recorded. |
| On the other players' phones | Names, and photos where a player has to choose somebody | Until the page is closed |
| On the console | Name and photo, as from the official app | That's up to the game. |
| On npm | Like any website, npm sees the IP address of the computer when `npx` looks for the relay there. It gets nothing else from the relay. | That's up to npm. |
| On GitHub | GitHub [stores the IP address](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection) of whoever opens the page. It gets neither names nor photos, and doesn't learn who plays with whom. | That's up to GitHub. |

The page loads nothing from anywhere else: no fonts, no ads, and nothing that counts visitors.

`settings.json` and everything in `captures/` are secrets. If you start the relay with `npx`, both are in the folder `.play-frantics-again` in your home folder. If you start it from the project folder, they are there, and Git ignores them.

## Versions

Page and relay have to speak the same language. It's defined in three files, and the version is a number that's calculated from them. The page on GitHub Pages has one folder for each version, and the QR code leads to the right one. So a relay that nobody has updated for a year still finds a page that fits. `npx play-frantics-again` looks for a new version each time and takes it.

If you have the page on [your own web server](hosting.md#put-a-new-version-there), the relay compares it with its own at the start, and says if it's old.

## The two packages

The page needs no packages at all. The relay needs two:

| Package | What for | Licence |
|---|---|---|
| [werift](https://www.npmjs.com/package/werift) 0.29.4 | WebRTC, because Node.js has none. We only use two parts of it, the encryption and the channels. It brings 14 more packages, which lie around unused. | MIT, the others MIT, BSD and MPL 2.0 |
| [uqr](https://www.npmjs.com/package/uqr) 0.1.3 | The QR code | MIT |

One of the two parts of werift isn't meant for use from outside, so a newer version may break it. [Our tests](../tests/direct.test.mjs) have to pass before we change the version. No package runs anything while it's installed.

Everybody gets exactly the versions that we have tested. In the project folder, `npm ci` takes them from `package-lock.json`. `npx` doesn't look at that file, so `package.json` names all 16 packages, each with a single version. A new version of one of them, maybe with something bad in it, can't get onto anybody's computer that way.

[safari-tilt]: https://github.com/WebKit/WebKit/blob/a150f531f5142ec4ad902a7f6e46bd44bfad91df/Source/WebCore/page/LocalDOMWindow.cpp#L2339-L2347
[chrome-tilt]: https://github.com/chromium/chromium/blob/19a3a79ed876c8c7f4c423e9b7591c053b0f87a2/third_party/blink/renderer/modules/device_orientation/device_motion_controller.cc#L63-L64
[firefox-tilt]: https://github.com/mozilla-firefox/firefox/blob/a7e2219c438f305ad65f3a031d2b8b63f5e55a9c/dom/system/nsDeviceSensors.cpp#L556-L616
[safari-lock]: https://github.com/WebKit/WebKit/blob/a150f531f5142ec4ad902a7f6e46bd44bfad91df/Source/WebCore/Modules/screen-wake-lock/WakeLock.idl#L29-L30
[chrome-lock]: https://github.com/chromium/chromium/blob/19a3a79ed876c8c7f4c423e9b7591c053b0f87a2/third_party/blink/renderer/modules/wake_lock/wake_lock.idl#L13-L15
[firefox-lock]: https://github.com/mozilla-firefox/firefox/blob/a7e2219c438f305ad65f3a031d2b8b63f5e55a9c/dom/webidl/WakeLock.webidl#L9-L10
[camera]: https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia
