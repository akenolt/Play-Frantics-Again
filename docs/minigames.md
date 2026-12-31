# The minigames

What the phone shows in each minigame, and how sure we are that it works.

**Six of the sixteen minigames have been played on a real console with this project:** on a PS5, by one person on 2026-12-24, and by three people on 2026-12-29. That second evening was a whole game, from the first photo to The Grand Finale. The other minigames have only met our fake console, a program that behaves like the PS5 in our recordings. Whole evenings work there, even with four phones that lose their connection again and again. But a fake console only proves that we agree with ourselves. If you play one of the others, please [tell us](../CONTRIBUTING.md#tell-us-how-your-evening-went) how it went.

"Confirmed", "likely" and "guess" mean the same as in the [protocol notes](protocol.md).

| Minigame | On the phone | State |
|---|---|---|
| Kings of the Hill | Cannon, tilt left and right, button, and an auction | **Works on the PS5** |
| Tour de Frantics | Button | **Works on the PS5** |
| Pass the Bomb | Button | **Works on the PS5** |
| Trappy Fields | Swipe, and hide bombs and springs | **Works on the PS5,** but no spring came up |
| Bomb Slingers | Tilt in all directions, and a button | **Works on the PS5** |
| The Grand Finale | Tilt in all directions, button, and an auction | **Works on the PS5** |
| Friendless Runner | Swipe | Only on the fake console. We have a recording of the official app. |
| Chair Riots | Launch the chair, button, and hide springs | Same |
| Thrust Issues | Tilt left and right, button, and give parts away | Same |
| Heavy Metal, Dough Knights, Icicle Pickle | Tilt in all directions, and a button | Only on the fake console, and we have no recording |
| Jetpack Nut Job, Big-Top Hoppity Hop | Tilt left and right, and a button | Same |
| ParaChuChu | Tilt in all directions, and a button on screens of its own | Same |
| Hot-Rod Heroes | Button, and give parts away | Same |

**Between the minigames,** there are auctions, the fox's secret missions, Backstabbers' Dilemma and a ready button. All of them have worked on the PS5 with our page, except for Backstabbers' Dilemma. We have a recording of that one.

**The map for the springs in Chair Riots** is our own drawing, one for each of the three rounds. Nobody has compared it with the TV yet.

**You can choose the minigames.** Before a game, the TV offers "game packs". Some are ready-made, and in a custom pack, you choose them yourself (**likely**, several [reviews](https://cogconnected.com/review/frantics-review/) [mention](https://videochums.com/review/frantics) it). It may only appear [after a first, normal game](https://thirdcoastreview.com/2018/03/12/game-review-frantics).

**The phone can also skip something on the TV.** Then it shows a button that the player has to hold for 1.5 seconds, because one player decides for everybody. It probably comes at the end of The Grand Finale, and after the first games on a new console. But we've never seen it on a real console, and two finales have ended without it.

**If the console shows something that the page doesn't know,** the phone says so and points to the TV. As soon as the console goes on, the phone does too.

## How to steer

- **Shake** the phone three times at the beginning, and the animal jumps out of its box. Each further shake gives it another look on the TV, until the player taps on "I like it" (**likely**). Tapping on the box or on the animal does the same. On 2026-12-29, this worked on the PS5 with three phones: after the third shake, it said that the player was done.
- **Tilt:** nothing happens while the upper edge of the phone is raised by about 40°, as in the official app.
- **Safari asks once** if the page may use the motion sensors, right after the tap on "Join".
- **Without the sensors,** the player taps on the box, and drags the animal on the screen instead of tilting the phone. That happens if the player has refused, or if the page comes [without HTTPS](how-it-works.md#why-the-page-comes-from-the-internet).
- **The cannon and the chair** shoot to where the finger moves, counted from the point where it first touches the screen.

## The photo

Every player takes one on the first screen, before joining. The page shows what the front camera sees, like a mirror and in a round frame, and one tap keeps it. The TV shows it, and so do the other phones wherever a player has to choose somebody.

- **Nobody gets in without a photo,** as in the official app. Only if the browser finds no camera on the device, the page draws a face instead, and each tap draws another one.
- **The browser asks first.** If the player refuses or the camera doesn't work, the next tap opens the phone's own camera app instead. On a computer, a window for choosing a picture opens.
- **On the TV, the photo isn't mirrored,** so the others can read what's on a T-shirt.
- **It's small:** 256 × 256 pixels, and at most 6 kB. If the face is too dark, the page makes it brighter.
- **It goes to the relay's computer, the console and the other players' phones,** and nowhere else. See [what is stored where](how-it-works.md#what-is-stored-where).
- **Everybody starts from scratch each time.** The browser stores neither the photo nor the name. Only the relay remembers both, until the player leaves or the relay stops. That's why a reload doesn't ask for them again, and neither does the next game of the same evening.
- **A secret mission shows no photo,** only the animal and the name. A photo would make it too easy for the neighbour on the sofa to see who it's about.

**Still open:** how a photo looks on the TV. The PS5 has accepted the photos of three players, and has sent each of them to the others' phones (**confirmed**).

## The sounds

The music comes from the TV. The phone only makes itself heard when its player is needed or has done something:

| When | Sound |
|---|---|
| The fox calls | An old telephone rings until the player answers |
| The fox explains the secret mission | Mumbling that nobody can understand. The text is on the screen. |
| There's something to do, such as swiping, bidding or hiding a trap | A "ding", unless the player has touched the phone in the last three seconds |
| The console wants the phone to vibrate, see below | A thud, if the phone can't vibrate |
| The cannon shoots, or a chair starts | A twang |
| The player takes a photo, and the phone studies the face | A click, and then soft beeps |

- **Vibrations warn the player:** in Trappy Fields of a trap right next to the animal, in Pass the Bomb when the bomb arrives, and in Bomb Slingers when a bomb is about to explode. In Friendless Runner, the animal has hit something. The page also flashes each time. Safari can't make an iPhone vibrate, so there it's the thud.
- **All of them are our own.** The page calculates them [from formulas](../web/sounds.ts). So there's nothing to download, and nothing from the game in them.
- **The call also rings on a silent iPhone** (**confirmed**), because the others have to wait for this player. All other sounds follow the iPhone's switch.
- **The 🔊 button at the top turns everything off,** the call too. The phone remembers that. If it can vibrate, it still does.
- **Nobody misses anything without the sound,** because the screen shows the same.
- **Browsers want a tap first.** The one on "Join" is enough. After a reload in the middle of a game, the phone is silent until the next tap.

## Look at the controls without a console

In the demo, whole games exist of Friendless Runner and Kings of the Hill. The others only have one screen, such as the question where to hide a trap, or the skip button of The Grand Finale:

```sh
npx play-frantics-again --demo
npx play-frantics-again --demo kings
npx play-frantics-again --demo trappy
npx play-frantics-again --demo chair
npx play-frantics-again --demo rocket
npx play-frantics-again --demo final
```

To see the photos of the others, use `--demo rocket` and join with two phones, or with a phone and a browser on the computer. To hear the fox's call, use `--demo trappy`. It comes about a minute after the start. To try a second game, use `--demo final`. After the skip button, it takes about 45 seconds until everybody can choose an animal again.
