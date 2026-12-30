# The protocol

How the game Frantics and a player's phone talk to each other. In this project, the relay does all of this, and the phones only get small messages from the relay ([how it works](how-it-works.md)).

Every claim has one of three labels:

- **confirmed**: seen in the network traffic of a real game, or tested with a real PS5
- **likely**: it fits everything we know, but nobody has seen it on the network yet. So a real console may behave differently.
- **guess**: only an idea

This is where the confirmed facts come from:

- **The recording** is the network traffic of a whole game between the official iPhone app and a PS5, on 2026-12-22. It goes from joining to the finale, with three reconnects.
- **Our tests** are from the same day. Up to five scripted players of this project joined this PS5. [Everything that they said](../tests/one-player.mjs) to each other is in our tests.
- **The evening with our page** was on 2026-12-24. An iPhone played on the same PS5 for 20 minutes, with five minigames, an auction and a secret mission.
- **The evening with three players** was on 2026-12-29. Three phones with our page played a whole game on the same PS5: five minigames, two auctions and The Grand Finale. A [test](../tests/evenings.test.mjs) plays both evenings again.

Nobody has tried any of this with a PS4 yet.

## In short

The phone is a normal Unity network client. It connects to the console on UDP port 7655 and introduces itself with an ID that it created itself. The console decides what happens and tells each phone which screen to show. The phone sends back only simple input: buttons, swipes, tilt and a few choices.

Joining needs no password, PIN or account. The list of all messages is in the [message reference](messages.md). The game only sends their numbers, so the names in these documents are our own.

## Frantics

| Claim | Status | How we know |
|---|---|---|
| The game uses both layers of Unity's old network library UNET: the high-level API (HLAPI) on top of the [transport](#unet-transport) (LLAPI). The phone is the client. | **confirmed** | With these two formats, every message in the recording can be read to the last byte. |
| Its messages are ordinary HLAPI messages with numbers of their own: 100 + 100 × level + position | **confirmed** | The recording: 25500 to 25506 for joining, 106 to 111 on the avatar screen, 1000 to 1007 in Friendless Runner (level 9) |
| The game listens on UDP port 7655 | **confirmed** | The recording |
| Channel 0 is reliable and in order. Channel 1 is for state updates, and only tilt uses it. | **confirmed** | The recording |
| Nothing is encrypted | **confirmed** | Scene names and product codes are readable in the recording. |
| A player is identified by a GUID that the phone creates and keeps. Joining again with the same GUID brings back the old seat. | **confirmed** | The recording, see [Leaving and coming back](#leaving-and-coming-back). The PS5 also accepts a GUID that we made up. |
| Several players can share one IP address | **confirmed** | Our tests, with four players from one computer |
| At most four players | **confirmed** | Our tests: the PS5 [turned a fifth one away](#joining). Computer players count too (likely). |
| A player who completes the avatar screen appears on the TV as a character. | **confirmed** | Our tests. Joining alone isn't enough (likely), see [Avatar screen](#avatar-screen). |
| The only version check is UNET's own: library version and CRC | likely | In the recording, app and console play together with different build numbers. A wrong CRC is refused (confirmed). |
| The console drops a player that doesn't report the right scenes within 15 seconds after the console has loaded them | likely | - |

The official app can find the console by itself. We don't use its way. Our relay [asks everybody in the network](#is-the-game-running) instead, or the host types the console's address.

### Connection settings

| Setting | Value |
|---|---|
| Port | UDP 7655 |
| Channels | 0: reliable sequenced, 1: state update |
| Packet size | 1500 bytes |
| Acks | 32-bit |
| Connect timeout | 1500 ms, 5 attempts |
| Disconnect timeout | 5000 ms |
| Ping interval | 500 ms in setup 1, 1500 ms in setup 2 |

**Confirmed** by the recording: the port, the two channels, the ack size and the ping interval of 1500 ms. The others are **likely**.

There are two setups. The official app tries setup 1 first. If the console answers with a CRC mismatch, it tries setup 2 about a second later, from a new UDP port. Our PS5 accepts the second one:

| Setup | Library version | CRC | Our PS5 |
|---|---|---|---|
| 1 | `01 00 03 00` | `1e 52 e2 b7` | refuses it with reason 10 |
| 2 | `01 00 03 00` | `8b 8c 60 b5` | accepts it within milliseconds |

These bytes are **confirmed**, by the recording and by our own client, which tries both in the same order. Which one a console accepts probably depends on its version of the game (**likely**).

#### Is the game running?

Before the relay shows its QR code, it asks for a connection with the CRC `12 34 56 78`, which belongs to neither setup. Any answer means that the game is there. A refusal adds no player. If the relay doesn't know the console's address, it puts this question to every address in the network.

- **Confirmed** on 2026-12-24: while Frantics was closed, 22 questions in a row got no answer. Once it was open, the PS5 refused the next one within 0.6 ms.
- **Confirmed:** this refusal is the same as the one for setup 1, byte for byte. The PS5 has sent that one on the avatar screen and during a running game, always within 2 ms. The other players hear nothing about it.
- **Likely:** the game answers on every screen, not only while it shows how to join.

### Joining

**Confirmed** by the recording, except for what happens inside the console: the temporary ID in step 1 and the rules in step 3. Of these rules, we have only tested the second one. The whole exchange took less than a second.

1. The phone opens a UNET connection. The console gives it a temporary ID.
2. The phone sends two messages on channel 0: Unity's empty Ready message (type 35), then `Hello` (25500) with its GUID, a product code and its build number.
3. The console turns the player away if one of these is true:
   - It hasn't finished loading its current scene.
   - Four players are already in the game. Computer players count, absent ones don't.
   - New players aren't allowed at the moment, and this GUID isn't part of the running game.

   It doesn't say why. It only ends the connection with a [goodbye](#behaviour-of-a-connection), 30 ms after the introduction in our test. The other players hear nothing about it.
4. Unity's part of the console answers Ready with two SpawnFinished messages (type 12).
5. The console sends the data of all players: `PlayerCard` (25506), or `OldPlayerCard` (25502) to old versions of the app (likely). Then it sends `SceneList` (25503) with a list of scene names.
6. The phone loads the scenes and answers with `ScenesLoaded` (25501): the same names in the same order. A client can simply repeat the list.
7. The console sends the player data again and says whether the game is paused (`Pause`, 25504). The player is now in, and the first full [state](#state-messages) follows at once.

For each new level, the console sends `SceneList` to all phones and waits for every `ScenesLoaded`, up to 15 seconds (likely).

A level can bring a second scene, for example Backstabbers' Dilemma on top of The Walk. In the recording, the phone then answers after each scene, first with `Walk` and then with `Walk` and `Prison`.

The name isn't part of the introduction. It follows from the avatar screen.

This is the iPhone app's introduction from the recording. Only the GUID is made up:

```
34 00 | 9c 63 | 24 00 | 30 31 32 ... 65 66 | 09 00 | 4d 6f 62 69 6c 65 73 56 32 | f9 4d f1
 size   25500   length    GUID, 36 letters   length    M  o  b  i  l  e  s  V  2     22241
```

The game on our PS5 calls itself `EU2`, with the build number 22218. Our client uses the numbers of the iPhone app.

The phone can send `Pause` too. In the recording it sent "paused", and "not paused" four seconds later, probably because the app was in the background for a moment (**guess**).

### Leaving and coming back

In the recording, the phone left four times and came back three times, always during a running game. **Confirmed:**

- Each time, the phone just stopped sending, without a goodbye. The console sent nothing more either after 4 to 6 seconds, which fits the disconnect timeout of 5 seconds. So our client simply stops sending too.
- To come back, the phone connects again from the start, with both setups and the same GUID.
- The console gives the player the old seat back, with the same name, animal, colour, coins and crowns. There is no avatar screen this time.
- It sends the data of all players, the current scene and a full state. That takes less than three seconds from the phone's first packet.
- `SceneList` then says that the scene has already started. When everybody changes to a new level, it says that the scene is loading.

A player who stays away (**confirmed** by our tests):

- The seat remains. After 14 hours, the PS5 still sent the data of the absent player to our client, with the same animal and photo. Only the name was gone, and the game had a new ID.
- The animal is free for others. The PS5 gave it to our player and set the absent player's animal to -1.
- Absent players are missing in the lists `takenAnimals` and `joined` of the state messages.
- Whoever comes back to the avatar screen still has the seat, the animal and the photo. But the name is `?`, and the player has to make the character again.

On the avatar screen, when a player leaves or joins twice (**confirmed** by our tests):

- 5.4 to 5.9 seconds after the player's last packet, all others get a new `takenAnimals` list without that animal. Nothing tells them who left. Even `joined` stays the same until the next player joins.
- The seat loses its name, but not its animal and photo. A player who joined 25 seconds later got `?` as the name of the absent one.
- If a player joins again while the old connection still works, the new connection takes over the seat. The console ends the old one with a [goodbye](#behaviour-of-a-connection), 30 ms after the introduction in our test. For the others, it looks as if the player had left and come back.

**Likely:** the game is paused while a player is missing. The first `Pause` message after joining says whether the game is paused at that moment. After each return it said "paused", and "not paused" followed at once.

### Avatar screen

The game starts with this screen (level 0). On the TV, each new character is inside a box. The phone sends:

1. **`PhotoReady`** (106) after taking the photo. The console gives the player an animal and uses its name until the player has one.
2. **`PickAnimal`** (109), only if the player picks another animal. The console answers with a full state, in which `gotAnimal` says whether the player gets it.
3. **`PhotoAndName`** (108) when the player confirms: the photo as a JPG file, and the name. The console ignores shakes until it has this. In the recording, the photo has 256 × 256 pixels, quality 75 and only 2.9 kB, because it shows a wall instead of a face. The official app's names have at most 16 letters (**likely**).
4. **`Shake`** (107) for each shake of the phone. After three shakes, the character jumps out of the box and is finished. The message has no content, so a tap on a button does the same.

`StartGame` (110) asks the console to start the game. One player is enough, and it can be any of them. On 2026-12-29, the second of three did it (**confirmed**). The console probably ignores it until everybody is finished (**likely**).

The twelve animals by number: 0 Chicken, 1 Elephant, 2 Elk, 3 Baboon, 4 Cow, 5 Hound, 6 Croc, 7 Giraffe, 8 Horse, 9 Swine, 10 Platypus and 11 Rhino. All except 8, 10 and 11 are **confirmed**. The other three are **likely**, and the PS5 has accepted 10.

When all players are finished, the console switches their phones to the screen `ALL_DONE`. A player who is finished only has to stay connected. In our test, both sides then sent nothing but pings for five minutes.

**Confirmed** by the recording and our tests:

- The order of the messages, the console's answers, and that three shakes are enough
- More shakes may follow, even after `ALL_DONE`. In the recording, there were four, with pauses of 0.27 to 0.41 seconds, and `ALL_DONE` came 0.07 seconds after the third one. On 2026-12-29, one player sent 29 of them. The console answers each one with a state message without any news, and once everybody is done, all players get it.
- After the finale, the console returned to this screen, and the phone stayed connected without joining again. Then the boxes are closed again, see [The next game](#the-next-game).
- A player who already has an animal keeps it when taking the photo.
- The console refuses an animal that somebody else has. It answers with a full state in which `gotAnimal` is false. The player keeps the animal from before, and the others hear nothing.

**Likely:**

- A player whose old animal now belongs to somebody else gets a new one, just like somebody without an animal: a random one that is free.
- Each shake after the third one gives the character another look, at random, until the game starts.
- The official app counts a shake when the acceleration is more than twice as strong as gravity, either with gravity itself in it or without. It counts at most one in 0.25 seconds. The console checks nothing of this, so it's up to the phone.
- If the player does nothing for ten seconds, the official app sends the shakes by itself. Our page waits.

### Names and languages

- **Phone and console never tell each other their language** (**confirmed**: no recorded message contains it). So the TV can speak another language than the phones.
- **What the TV does with a name in Cyrillic is open.** A console that speaks Russian can probably show it, and one that speaks English shows boxes or nothing in its place (**guess**). Our relay sends every name as the player has typed it.

### Several players

What the console tells the players about each other on the avatar screen. **Confirmed** by our tests:

- **Player data:** When a player joins, loads the screen, takes the photo or picks an animal, the console sends the new data (`PlayerCard`) to everybody. The acting player gets its own data first, and then the data of all others again, including absent players. The photos are always part of it.
- **Name and photo:** When a player sends these two, the others get two messages: one with the new name and an empty photo, and then one with the photo. The sender gets no answer.
- **Standard picture:** A new player has an empty photo at first. A moment later, the console uses a picture of its own with 9,218 bytes, until the player sends a photo. This picture has 449 × 449 pixels, but the players' photos have 256 × 256.
- **Lists:** Everybody gets the list `joined` again when a player has loaded the screen, and the list `takenAnimals` after each photo or choice. The first list is in the order in which the players joined, the second one in the order of their seats.
- **The end:** A player who is done while others are still busy gets `isDone`. As soon as the last one is done, everybody gets the screen `ALL_DONE` at the same moment. This last player doesn't get `isDone`, and neither does somebody who plays alone.
- **Late players:** When somebody else joins after that and has loaded the screen, all who are done go back to `MAKE_CHARACTER`, now with `isDone`. So the phone has to show them that they are waiting. When the new player is done too, everybody gets `ALL_DONE` again.
- **Leaving:** When a player leaves after everybody was done, the screen stays `ALL_DONE`, and `isDone` goes back to false.

**Confirmed** by the recording: at every level start, the console sends all photos again, and the level's first state only after them. This took up to 1.4 seconds for three photos with 17 kB in total, so the size matters. Ours have at most 6 kB, because detailed pictures get ugly blocks with less. Four of them should take about 1.6 seconds (**likely**).

### Starting a minigame

**Confirmed** by the recordings of eight minigames:

1. The phones load the new level, see [Joining](#joining).
2. The console sends a full state with `wantsReady` set to true. It repeats it every two seconds until the player is ready.
3. The player taps the ready button, and the phone sends `ReadyButton`. The screen is `WAITING` until the others are ready too.
4. Games with tilt can show the `HOLD_STEADY` screen. Once the player has held the phone in the [neutral position](#tilt) for 1.7 seconds, the phone sends `HeldSteady`, about 30 times per second, until that screen goes away. The console waits for everybody: the screen goes away 1.04 to 1.07 seconds after the first message of the last player, twice with the official app and five times with our page. Whether a single message would do is **open**.
5. From then on, `screen` tells the phone which screen and which input to show.

The avatar screen, The Walk, the auction, Backstabbers' Dilemma, Secret Mission and Pass the Bomb don't wait for `ReadyButton`.

**The tutorial:** if `asTutorial` is true, the minigame begins with a practice round, and some of its rules are different. Trappy Fields came as a tutorial on 2026-12-22 and Tour de Frantics two days later, and since then, both have come without one (**confirmed**). So the console may remember what it has already explained (**guess**).

### What the phone shows

The field `screen` of the state says it. **Confirmed** by our recordings, except for `TILT_ONLY`, which is **likely**:

| Screen | What the player does |
|---|---|
| `NOTHING`, `OPENING`, `WATCH_TV`, `GAME_OFF` | Nothing on the phone. If `wantsReady` is true, they tap the ready button. |
| `WAITING` | They are done and wait |
| `SWIPING` | They [swipe](#swipes) |
| `BIG_BUTTON` | They press the big [button](#buttons). It only works while `buttonWorks` is true. |
| `LAUNCHER` | They aim and shoot with the [launcher](#launcher). It only works while `launcherWorks` is true. |
| `TILT_ONLY` | They only tilt the phone |
| `HOLD_STEADY` | They learn how to hold the phone |
| `GIVE_PART` | They choose [who gets a part](#giving-parts-away) |
| `SABOTAGE_PAUSE`, `OUT` | They are out and can [bother the others](#sabotage) |
| `ROUND_WON`, `ROUND_LOST`, `GAME_WON`, `GAME_LOST` | They see the result |

[Tilt](#tilt) doesn't depend on the screen. The phone sends it whenever `wantsTilt` is true in a level that uses it.

Four screens have never come up, so this is only **likely**. Our page has the button of the first one, and only leads to the TV for the others.

- **`HOLD_TO_SKIP`:** a button that sends `SkipButton` after the player has held it for 1.5 seconds. It probably comes at the end of The Grand Finale and of a crown auction, and on the avatar screen for people who play for the first time.
- **`TOO_FEW_COINS`:** only a text
- **`COUNTDOWN`:** a countdown. We know no message that would tell the console when it's over.
- **`NO_CONNECTION`:** the phone has no connection

Some levels have screens of their own, see the [message reference](messages.md#screens). In ParaChuChu, the player holds the button to open the parachute while `PARACHUTE` is on, and the other screens only need tilt (**likely**).

### What the console waits for

Most of the game goes on by itself. But at these points, the console waits for every phone, so one phone that can't answer holds up everybody:

| Where | It waits for | How long | Status |
|---|---|---|---|
| Before a minigame | `ReadyButton` | At least 43 seconds | **confirmed** |
| `HOLD_STEADY` | `HeldSteady` | 30 seconds | **confirmed** |
| The cannon in Kings of the Hill | `Launcher` | Until the round is over. The longest wait was 54 seconds. | **confirmed** |
| [Auctions](#auctions) | `Bid` | 90 seconds, and then the player gets nothing | **confirmed** |
| [The Walk](#between-two-minigames) | `WalkOn` | At least 5 minutes, and probably without an end | **confirmed** |
| [`TRAP_ON_FIELD`](#hiding-traps) in Trappy Fields | `HideTrap` | Practically without an end | likely |
| [`TRAP_ON_FLOOR`](#hiding-traps) in Chair Riots | `MapTap` | 40 seconds | likely |
| [`GIVE_PART`](#giving-parts-away) in Thrust Issues and Hot-Rod Heroes | `GivePart` | We know no limit | likely |
| [The fox's call](#between-two-minigames) | Its four messages | 30 seconds for the answer. After an answer, we know no limit. | likely |

### Computer players

**Confirmed** by the recording, in which one person played:

- 8 seconds after `StartGame`, two computer players joined. They have IDs, animals and photos like everybody else, but `isComputer` is true in their data. For two seconds, they have the [standard picture](#several-players) of a new player. Then all of them get one and the same photo, whatever their animal is. It has 256 × 256 pixels and 6,695 bytes, and was the same in all our recordings.
- 24 seconds after `StartGame`, the first minigame started to load. It was 27.5 seconds with three people, and no computer player joined them.

**Likely:**

- The game fills up to three players, and one person is enough to start.
- When somebody leaves a running game, a computer player takes over their animal, and the TV says so. When they come back, they get their animal back.

### A game of Friendless Runner

**Confirmed** by the recording of a whole game with three rounds:

| | Screen | What happens |
|---|---|---|
| 1 | `WATCH_TV` with `wantsReady` | Everybody taps the ready button |
| 2 | `OPENING` | Starts 0.6 seconds later and lasts 4 seconds |
| 3 | `WATCH_TV` | The fox talks for 7 to 10 seconds. `wantsTilt` is false. |
| 4 | `SWIPING` | The animals run, and the phone sends a `Swipe` for each swipe. `coins` grows with each coin. |
| 5a | `WATCH_TV` | The player has reached the finish line |
| 5b | `SABOTAGE_PAUSE` and `OUT` | The player is out, see [below](#sabotage) |
| 6 | `ROUND_LOST` | The round is over. Only those who are out get this screen. |
| 7 | Back to step 3 after 8 seconds | Two more rounds |
| 8 | `GAME_WON` or `GAME_LOST` | Comes 13 seconds after the last round. The next level loads 16 seconds later. |

- **Hits:** each time the player's animal hits something, the console sends `Buzz`, with an empty `rhythm` and a `length` of 0. After the third time in a round, the animal is out.
- **Lists:** `alive` contains all animals that aren't out, and `playing` all that take part.
- **Swiping down** is allowed too. It brings a jumping animal back to the ground (**likely**).

### A game of Kings of the Hill

The players shoot themselves onto a hill and push each other off it. The hill belongs to two animals: whoever is up there with exactly one other for long enough wins the round (**likely**).

**Confirmed** by three recordings of the relay. In the first one, from 2026-12-24, the player couldn't shoot, tap or bid yet. In the second one, from the same day, they could, and won. The third one is the evening with three players:

| | Screen | What happens |
|---|---|---|
| 1 | `WATCH_TV` with `wantsReady` | Everybody taps the ready button and then waits for the others |
| 2 | `OPENING` | The fox explains the rules for 21 seconds |
| 3 | `HOLD_STEADY` | At most 30 seconds. Then `OPENING` comes again for 4 seconds. |
| 4 | `LAUNCHER` | The animals sit in cannons. From the second round on, launcher and tilt only start to work after 4.3 seconds. |
| 5 | `BIG_BUTTON` | The animal is out of the cannon. This comes about 0.06 seconds after the shot. If the animal misses the hill or falls off it, step 4 comes again. |
| 6 | `ROUND_WON` or `ROUND_LOST` | The round is over, and `roundPoints` is 1 or 0. The next round starts 7 seconds later. |
| 7 | `GAME_OFF` | Once per game, there's an [auction](#auctions) |
| 8 | `GAME_WON` or `GAME_LOST` | 11 seconds after the last round. The Walk loads 14 to 16 seconds later. |

- **The clock:** it only runs from the moment when the launcher works until the end of the round. The three games ended after 179.7, 179.4 and 175.0 seconds. The auction follows the first round that ends after more than 60 seconds. So the first game had six rounds and the second one eleven, both times with the auction after the third. The third game had five rounds, with the auction after the second (**confirmed**).
- **Two can win:** on 2026-12-29, two of the three players got `GAME_WON` and a crown each (**confirmed**).
- **Leaving the cannon without a shot:** sometimes `BIG_BUTTON` comes although nobody has shot, after 2 to 13 seconds. In most cases, the animal is back in the cannon within a second. Nothing that the phone sent explains it. Maybe another animal knocks it out (**guess**).
- **Landing:** if the animal lands on the hill, a state message without any field comes 0.9 to 2.8 seconds after it has left the cannon. All flights without this message ended in the cannon again after at most 1.6 seconds (**likely**).

### Sabotage

In some minigames, those who are out can bother the others. **Confirmed** by the recording of Friendless Runner:

1. The console sends the screen `SABOTAGE_PAUSE`, with a `sabotagePause` of 1 second. The phone shows a countdown and sends `CountdownOver` at its end. In the recording, the app sent it twice.
2. The console answers with the screen `OUT`. The phone shows one sabotage and the players, and the player picks a victim.
3. The phone sends `Sabotage`, with the victim's ID and the type of the sabotage.
4. The console sends `SABOTAGE_PAUSE` again, now with 3 seconds. This goes on until the round is over.

**Likely:**

- The phone chooses the sabotage, not the player and not the console. Each time the screen `OUT` comes, it takes one of the minigame's sabotages at random.
- The console ignores the choice if the victim is out or the round is over. The first part is **confirmed**: once, the victim went out at the same moment, and no answer came. After two seconds, our page lets the player choose again.
- It answers every `CountdownOver` of a player who is out with the screen `OUT`, even after the round. So the phone may only send it while the countdown is on the screen.

| Minigame | Its sabotages | Pause (in the tutorial) |
|---|---|---|
| Friendless Runner | Freeze (254), moonshine (12), rocket (14) | 3 s |
| Trappy Fields and Bomb Slingers | Freeze, moonshine | 7 s (9 s) |
| Icicle Pickle | Freeze, rocket, moonshine | 7 s (9 s) |
| Big-Top Hoppity Hop | Freeze, moonshine, homing missile (100) | 7 s (9 s) |
| Jetpack Nut Job | Freeze, rocket | 4 s |
| Tour de Frantics | Freeze | 6 s (8 s) |
| The Grand Finale | Earthquake (140) | 3 s |
| All others | None | |

**Confirmed** by our evenings: Trappy Fields and Bomb Slingers with both of their sabotages, the pauses in Tour de Frantics with and without a tutorial, and the earthquake in The Grand Finale. In the finale, `OUT` comes at once, without the pause of 1 second before it.

### Auctions

An auction is a level of its own, on top of the minigame that it interrupts. The Grand Finale has one too, but inside its own level. **Confirmed** by our recordings:

1. The console sends the screen `BIDDING`, the offers (`items`, a list of [item numbers](#items)) and how many coins the player can spend (`money`). Kings of the Hill had three offers each time, and the finale four.
2. The phone sends one `Bid`, with the number of coins and the offer (`item`, counted from 0).
3. The console answers with `BID_MADE`. That state repeats the bid (`bid` and `chosenItem`).
4. Half a second after the last player's bid, everybody gets `ITEM_WON` or `ITEM_LOST`, and the coins that are left. In the finale, this comes at once, and the last player doesn't get `BID_MADE`.
5. Without a bid, `ITEM_LOST` comes after 90 seconds.

- **The highest bid wins, even if it's 0 coins.** On 2026-12-29, somebody got an item for 0 coins because nobody else had chosen it, and another 0 coins lost against a bid of 6 (**confirmed**). A tie is probably decided at random (**likely**).
- **A bid that loses costs nothing. In the finale, though, everybody's coins are gone after the auction,** whatever they've bid. On 2026-12-29, one player had bid 6 of 49 coins, one 11 of 59, and one 0 of 25. Afterwards, they all had 0 (**confirmed**).

### Items

Everything that players can win in an auction or use as a sabotage has a number. [relay/items.ts](../relay/items.ts) lists them, with names of our own. The console has offered 0, 4, 8, 10, 18, 22, 30, 34, 38, 39, 40 and 201 in auctions, and 12, 140 and 254 were used as sabotages (**confirmed**). All other numbers are **likely**.

### Giving parts away

Before each round of Thrust Issues and Hot-Rod Heroes, the players give each other parts for their vehicles, one player after the other. **Confirmed** by the recording of three rounds of Thrust Issues:

1. `isMyTurn` becomes true. 3.3 seconds later, the screen `GIVE_PART` comes, and with it the number of the part (`part`).
2. As soon as the player points at somebody, the phone sends `GivePart` with the ID of that player, and with `sure` set to false.
3. When the player confirms it, the same message goes out again, with `sure` set to true. The console answers with `WAITING`.
4. At the finish line, the screen `AT_FINISH` comes, with the place in `racePlace`. The first one gets 1, and 255 means that there's no place yet.

Hot-Rod Heroes has the same message, with a number of its own (**likely**).

Can players keep a part for themselves? That's **open**. In the recording, all three parts went to others. [One review](https://www.pushsquare.com/reviews/ps4/frantics) sounds as if they can, so our page offers it.

### Hiding traps

**Trappy Fields** asks for a trap before each round, with the screen `TRAP_ON_FIELD`. Only the practice round of the [tutorial](#starting-a-minigame) has no traps. **Confirmed** by the recordings:

- The state has a map: the size of the field (`columns` and `rows`), and the lists `walls`, `spikes`, `starts` and `soup`, which say where these things are. Each list goes x, y, x, y and so on.
- The animals start in row 0. The soup is behind the last row.
- The phone sends `HideTrap` with x, y and the kind of trap from `nextTrap`. 0 is a bomb and 1 a spring (**likely**).
- x and y count as in the lists. Three times, our player hid a bomb right in front of a computer player, and each time, that animal was out about a second after the start.
- **`Buzz` is a warning,** with the `rhythm` 0, 250, 500. It comes right after the swipe that brings the animal to a field next to a hidden trap, also to one's own trap. A trap that's only diagonally next to it doesn't count. This was right in all 14 cases on 2026-12-29 in which we know exactly where the animal stood. An animal that then steps on the trap is out 0.7 seconds later. The TV probably shows a warning too (**likely**).
- Two players may choose the same field. The console accepts both traps.
- Sometimes the screen is `NOTHING` for 2.1 seconds, and then `SWIPING` again. The animal has probably run into spikes (**likely**).
- When the last animal goes out, the round ends without a winner. If two players have equally many points at the end, both get `GAME_WON` and a crown.

Some fields probably don't work. Our page leaves out walls, spikes, the first row and the field in front of the soup (**guess**). The PS5 accepted all six places that our player chose, also those right in front of an animal and one next to the field in front of the soup (**confirmed**).

**Chair Riots** asks for a trap before each round, with the screen `TRAP_ON_FLOOR`. It's a spring (**likely**).

- The console doesn't send a map. It only says which of the three rounds it is, with `round` in the state, from 1 to 3 (**confirmed**).
- Each round has a floor of its own, with another shape and the target in another place (**likely**). Our simple drawing of them is in [relay/floors.ts](../relay/floors.ts).
- The phone sends `MapTap` with a place on the floor. In the recording, they were (−0.092, 0.108), (−0.27, 0.056) and (0.148, 0.059), one for each round (**confirmed**).
- The place counts from the middle of a picture that's 3 wide and 4 high. x is a share of its width and y a share of its height, both between −0.5 and 0.5. Up is away from the start (**likely**).

In both minigames, the console answers with `WAITING`.

### Between two minigames

On the way to the next minigame, the animals walk through a level of its own, The Walk. It shows the screen `NEXT_GAME` and [waits](#what-the-console-waits-for) until every phone has sent `WalkOn`.

`nextLevel` already says what comes next: it's the number of the next [level](messages.md#levels). That was right all ten times (**confirmed**).

After that, there are four possibilities. **Confirmed** by the recordings, but the fox's call and Backstabbers' Dilemma have only come up when one person played:

**Nothing special.** `BIG_BUTTON` comes at once, also while the others aren't ready yet, and the player can tap (`Press`). `WATCH_TV` follows 3 to 9 seconds after the last player was ready, and the next minigame loads 2.5 to 5 seconds later.

**The fox calls a player.** The level Secret Mission opens on top of The Walk:

| Seconds | From | Message |
|---|---|---|
| 4.4 | Console | The mission: its kind (`mission`), the next minigame (`nextGame`) and the other player that it's about (`target`) |
| 5.4 | Console | The screen `PHONE_RINGS`. The phone rings. |
| 8.3 | Phone | `CallAnswered`: the player has answered |
| 8.9 | Phone | `FoxStarted`: the fox begins to talk |
| 17.2 | Phone | `FoxFinished`: the fox has said everything |
| 26.9 | Phone | `MissionRead`: the player has put the message away |
| 27.0 | Console | `WATCH_TV`. The next minigame loads 8 seconds later. |

The console doesn't mind if the messages come in pairs. Our page sent `CallAnswered` and `FoxStarted` together, and 6.3 seconds later the other two. `WATCH_TV` came 0.09 seconds after that (**confirmed**).

**Likely:** if the player doesn't answer within 30 seconds, all phones show `WATCH_TV`. Two seconds later, the level ends as it does after a mission. The console also cancels the call if the player's connection to it drops and comes back. The screens `FOX_ON_PHONE`, `MISSION_ARRIVES` and `MISSION_OPEN` are steps that the phone takes by itself after the answer.

**Also likely:** only one player gets a call, and a mission that works out brings a crown. The kinds are 0: help the other player to win, 1: keep them from winning, 2: get the most coins, 3: come third, 4: something special that depends on the minigame. What the other phones show meanwhile is **open**.

**Backstabbers' Dilemma** also opens on top of The Walk. Two players hold an anvil together. After 16 seconds, they get `BIG_BUTTON`, and the phone says when the button goes down and up. The result comes 10.5 seconds later as a screen: `TWO_CROWNS`, `ONE_CROWN` or `NO_CROWN`. The next minigame loads 16 seconds after that. **Likely:** if both still hold the button at the end, both get a crown. If only one of them lets go, that one gets two. If both let go, nobody gets anything.

**Pass the Bomb** opens on top of The Walk as well, without a ready button:

1. When the player gets the bomb, the console sends `Buzz`, with an empty `rhythm` and a `length` of 2, and then `BIG_BUTTON`.
2. `Press` passes the bomb on. The screen is `NOTHING` again 0.05 seconds later.
3. The player gets a coin about 0.6 seconds after the bomb has arrived, even if it's already gone by then. Whoever kept it for more than 1.9 seconds got a second one, 2.6 seconds after it had arrived.
4. After 15 to 20 seconds, the bomb explodes, and the results come at once. On 2026-12-29, the player who had it got `GAME_LOST`. The two others got `GAME_WON`, and a crown half a second later. The next minigame loads about 20 seconds after that.

So whoever has the bomb at the end loses (**likely**). On 2026-12-24, though, our player lost two seconds after passing it on. Maybe it was on its way back to them (**guess**).

### Tour de Frantics and Bomb Slingers

**Confirmed** by both evenings with our page. On the first one, Tour de Frantics came as a tutorial, and the recording ends after one round of Bomb Slingers.

**Tour de Frantics:**

- Each round begins with `BIG_BUTTON`. `wantsTilt` is false at first and becomes true 5.3 seconds later. That's probably the start (**likely**), because this minigame doesn't use tilt.
- When only one animal is left, the screen `NOTHING` comes 2 seconds later, together with `roundPoints`. The next round begins after 7 more seconds.
- In the second round of the tutorial, the game pauses for 7 seconds, probably to explain the sabotages (**likely**). Until then, `noSabotage` is true.
- On 2026-12-29, the third round ended with `WATCH_TV` while two animals were still driving. From the start to the end, the three rounds had taken 119.8 seconds together. So this minigame probably lasts two minutes (**likely**).
- After the last round, `crowns` comes 7 seconds later, `GAME_WON` 3 seconds after that, and The Walk 13 seconds later.

**Bomb Slingers:**

- After the ready button come `WAITING`, `WATCH_TV`, `OPENING` for 8 to 10 seconds, `HOLD_STEADY`, and `OPENING` again for 4 seconds. Then the round begins with `BIG_BUTTON` and tilt.
- `buttonWorks` is true while the player holds a bomb (**likely**). It becomes false 0.3 seconds after `Press`.
- `BombWarning` comes together with a `Buzz` that has a `length` of 1, and both repeat every 0.5 seconds until the player throws the bomb. So this bomb is probably about to explode (**likely**). It came nine times, and all players threw it in time.
- `ROUND_WON` and `ROUND_LOST` come 5 seconds after only one animal is left. 4 seconds later, `OPENING` follows for 4 more, and then the next round.
- The game on 2026-12-29 had three rounds of 90, 56 and 10 seconds. The last one ended while all three animals were in it, and all players got `ROUND_WON`. So the time was probably up (**likely**).
- After the last round, `crowns` comes 4 seconds later, `GAME_WON` or `GAME_LOST` 3 seconds after that, and The Walk 17 seconds later.

### The Grand Finale

The last level of an evening. **Confirmed** by two recordings. In the one of the official app, one person played, and in ours, three:

1. After the last `ReadyButton`, the TV tells a story for about 40 seconds. Then comes an [auction](#auctions) for the items that the animals use in the finale.
2. `HOLD_STEADY` follows, and after it `BIG_BUTTON` for 23.5 seconds. Both times, nobody went out during this part, so the players can probably try out their items (**likely**). The button uses the item or makes the animal jump (**likely**).
3. Then the rounds begin, each with `BIG_BUTTON`. A player who is out sees `OUT`, and can [cause an earthquake](#sabotage) every 3 seconds. The round ends when only one animal is left. The next one begins 6.5 seconds later, or 4 seconds after that if somebody is gone for good, and the others come back.
4. On 2026-12-29, the player with two crowns was gone after going out three times, and the one with three crowns after four times. In the older recording, a player with two crowns went out twice and still won. So **everybody has one life, and one more for each crown** (**likely**). Whoever is gone still gets `OUT` and the earthquakes in the next round.
5. When all others are gone, the last player gets `GAME_WON`, 7 to 10 seconds later. The others don't get `GAME_LOST`, only `WATCH_TV`.
6. 40 to 45 seconds after that, the console returns to the avatar screen by itself. `HOLD_TO_SKIP` didn't come.

The field `role` probably says what the animal can use (**likely**). It comes 18 to 20 seconds after the auction: 2 for the player who had won item 30, 7 for item 34 and 12 for item 39, and 11 for the one who hadn't won anything.

### The next game

After The Grand Finale, the avatar screen comes back. **Confirmed** by the recording and by the evening with three players:

- The console still knows the players' animals, photos and names. It sends them again, and sets the crowns back to 0.
- It says `isDone` at once, and 1 to 1.5 seconds later `MAKE_CHARACTER`. Then it waits: in the older recording, the only player did nothing, and no `ALL_DONE` came in the 8 seconds until the end.
- A player may pick another animal, and send `PhotoAndName` again without a `PhotoReady` before it. On 2026-12-29, the PS5 took all of that from our page, and the three shakes too.
- When another player left, the one who hadn't shaken yet got `isDone` with false. The one who had shaken didn't. So before that, `isDone` only means that the console has the photo and the name.

**Likely:** all characters are in boxes again, and the next game can only start when everybody has shaken theirs out. The console counts the shakes from the beginning, so the phone has to count them too.

Nobody has started a second game with our page and a real console yet.

### How values are written

The game uses Unity's own writer, whose source is public. All numbers are little-endian, unlike the [transport's](#unet-transport) headers. **Confirmed** by the recording for every type in the first table, and for packed numbers up to 67823.

| Type | Bytes |
|---|---|
| packed | 1 to 5 bytes, see below |
| bool | 1 byte |
| int32, float | 4 bytes |
| half | 2 bytes, a 16-bit floating-point number |
| vector | 2 floats |
| string | length (2 bytes), then UTF-8 text |
| bytes | length (2 bytes), then the bytes |
| string list, packed list, scene list | count (2 bytes), then the items |
| scene | Name (string), LoadAdditively, IsLoading, Started (3 bools) |

A packed number `v` takes the first form that fits:

| Up to | Bytes |
|---|---|
| 240 | `v` |
| 2287 | 241 + (`v` − 240) div 256, (`v` − 240) mod 256 |
| 67823 | 249, (`v` − 2288) div 256, (`v` − 2288) mod 256 |
| 16777215 | 250, then 3 bytes |
| any | 251, then 4 bytes |

### Big messages

A message on channel 0 can have at most 1400 bytes. Unity splits a bigger one, such as a photo, into several Fragment messages (type 17). **Confirmed** by the recording:

- Each piece is a 0 byte, a length (2 bytes) and up to 1368 bytes of the original message.
- A last Fragment message with a single 1 byte marks the end.
- Unity fills each payload up to 1400 bytes. So the last piece shares its payload with the end mark and with small messages that follow.

Put together, the pieces are the original message, including its own size and type. This is separate from the transport's fragments, which the game's two channels don't use.

### State messages

The console keeps a state for each player and sends it as the `State` message of the current level, on channel 0. It contains the screen to show, the coins, which inputs are active and more.

**Confirmed** by the recording: with these rules and our tables, all state messages from ten levels can be read to the last byte.

- **Content:** pairs of a field number (1 byte) and a value, repeated to the end of the message.
- **Field numbers:** each level counts its own fields, so the same field can have another number in another level. The [message reference](messages.md#state-fields) lists them.
- **Order:** first a full state, with `isFull` set to true. After that, only fields with a new value, plus some that haven't changed, mostly lists and `asTutorial`. The console may send the same full state several times, and a message without any field is possible too.
- **Values:** bool and byte take 1 byte. int32 and float take 4. Text is a bool that says whether there is any, then a string. Lists are a count (2 bytes) and the items.

### Tilt

The message `Tilt` has two numbers between −1 and 1, and a bool. Our page calculates them like this:

1. It takes the direction of gravity: x points to the right edge of the phone, y to its upper edge and z out of the screen. Together, they have the length 1. A phone that lies on the table has (0, 0, −1).
2. It turns this by 40°, so that nothing happens while the upper edge is raised by that much: y' = y · cos 40° − z · sin 40°, and z' = y · sin 40° + z · cos 40°. If the player tilts the phone away, y' gets bigger.
3. In levels marked "tilt left/right", y' is always 0.
4. It multiplies everything by 1.75 and limits each part to the range −1 to 1.
5. Small tilts count as none. If x and y' together are shorter than 0.35, both become 0. From there, they rise smoothly to their full value at 0.4.
6. It sends x and y' as half floats, and a bool that says if z' is above −0.5. Then the phone is tipped far over.

It sends this at most ten times per second, on channel 1. In the recording, the official app did it about eight times per second (a median gap of 130 ms).

**Confirmed** by the recording of Thrust Issues (level 18) and The Grand Finale (level 20): the channel, the format, the rate and the range. y stays 0 in the first one, which is marked "tilt left/right", but not in the second. That these steps feel the same as the official app is **likely**: an iPhone with our page steered well in Kings of the Hill and Bomb Slingers.

### Swipes

A `Swipe` contains the finger's movement as a vector.

- **Unit (likely):** the full width of the screen counts as 1125. All 176 swipes in the recording are whole pixels multiplied by 1125/1320, and the largest iPhones are 1320 pixels wide.
- **When (likely):** while the finger is still moving, as soon as it's far enough from the point where it touched the screen. If the finger lifts earlier, the movement so far goes out, even zero for a tap. So every touch gives exactly one swipe.
- **Far enough (likely):** about a fifth of the screen's width. Of the 176 recorded swipes, 163 are between 243 and 454 long. The other 13 are at most 236 long, so those fingers lifted early.

### Launcher

Kings of the Hill and Chair Riots use a handle that the player pulls and lets go. The message `Launcher` has a vector (`pull`) and a bool (`shoot`).

- The vector goes from the centre of the handle to the finger. It is relative to the full pull, and its length is at most 1.
- In Chair Riots, the phone turns the vector around, so it points away from the finger. The game turns it around once more, so the chair still flies to where the finger is (**likely**). In Kings of the Hill, neither of them does that.
- In Chair Riots, a pull shorter than 0.171 counts as none, and the phone sends a zero vector. Kings of the Hill has no such limit (**likely**).
- While the finger moves, the phone sends about 30 messages per second, with the bool set to false.
- When the finger is lifted, it sends the last position once more, with the bool set to true. If the pull was too short, the bool stays false and nothing is launched.

**Confirmed** by the recording of Chair Riots (6 pulls, 421 messages): the format, both limits of the length, the last message, and the rate. In Kings of the Hill, the PS5 took all shots from our page.

### Buttons

`Press` and `Release` carry a button number. In the recording it is 0 in all 192 messages, from five levels. Our page always sends 0 as well, and that worked in The Walk, The Grand Finale, Kings of the Hill, Tour de Frantics, Bomb Slingers and Pass the Bomb. The phone can send `Release` more often than `Press`. Several levels don't have `Release`, so there it only matters when the button goes down.

In Thrust Issues, the console blocks the button for 0.13 seconds each time the player lets go of it, and sometimes for 2.5 seconds (**confirmed**).

### Vibration

The console can make a phone vibrate, with the message `Buzz`. Its meaning depends on the minigame. **Confirmed** by our recordings:

| Minigame | `rhythm` | `length` | When |
|---|---|---|---|
| Friendless Runner | empty | 0 | The animal has hit something |
| Trappy Fields | 0, 250, 500 | 0 | [A trap is right next to the animal](#hiding-traps) |
| Bomb Slingers | empty | 1 | The bomb is probably about to explode (**likely**) |
| Pass the Bomb | empty | 2 | The bomb has arrived |

It doesn't come often: 59 times for all three players on 2026-12-29, and 41 of them were in Trappy Fields.

**Likely:** `rhythm` is a list of times in milliseconds, first a pause and then the vibration, and so on. Without one, `length` stands for a time: 0 is very short, and each step up is longer.

### Still open

- Whether a PS4 behaves like our PS5, and with which version of the game
- Whether a running game goes on without a player who stays away for longer than a minute
- How [the next game](#the-next-game) of an evening begins. Our recordings end before that.
- What the others hear when somebody leaves during a game. So far, we only know it from the avatar screen.
- What happens when the only player who isn't done leaves the avatar screen. The others probably get `ALL_DONE` (**guess**).
- Whether any minigame uses a button number other than 0
- Everything marked **open** above: [names in Cyrillic](#names-and-languages), [the end of the calibration](#starting-a-minigame), [the fox's call](#between-two-minigames) with several people, [parts for oneself](#giving-parts-away), and [fields without traps](#hiding-traps)
- Why an animal sometimes leaves [the cannon](#a-game-of-kings-of-the-hill) without a shot

## UNET transport

These are about Unity's transport (LLAPI) in general. "The recording" shows them in the traffic of Frantics.

| # | Claim | Status | How we know |
|---|---|---|---|
| U1 | 16-bit and 32-bit fields are big-endian. The only exception is the library version in a disconnect packet. | **confirmed** | [Layout posted by the LLAPI developer][spec], May 2018. It parses [an independent hex dump][dump] and our recording exactly. The exception: when the PS5 ends a connection, it sends `00 03 00 01`, the phone's `01 00 03 00` backwards. |
| U2 | Connection ID 0 marks a system packet | **confirmed** | Same |
| U3 | System packet types: 1 connect, 3 disconnect, 4 ping | **confirmed** | [UNetLib][unetlib]. The recording contains all three. The number for discovery broadcasts is unknown. |
| U4 | A connect packet is 19 bytes and carries a library version and a CRC | **confirmed** | Same as U1 |
| U5 | The server accepts a connection by sending a ping that repeats the client's session ID, with its two bytes swapped | **confirmed** | The recording |
| U6 | A message length takes 1 byte up to 127, otherwise 2 bytes with the top bit set | **confirmed** | The recording contains both forms. |
| U7 | Channel 255 wraps a group of reliable messages. Channel 254 wraps several messages from one channel. | **confirmed** | The recording. Every message on channel 0 is in such a group, even a single one. Two messages in one packet get a group each. |
| U8 | Acks are a message ID plus one to four 32-bit words, present only if a reliable channel exists | **confirmed** | The recording, with one word. Unity's published source for 2018.4 has the same four sizes. |
| U9 | The CRC covers the channel and QoS setup, not the maximum number of connections | likely | Comment on `CRCMismatch` in Unity's published source; [the developer's reply][lib]. The calculation itself is unknown. The two setups of Frantics suggest that the ping interval counts too. |
| U10 | The library version changes between Unity versions | likely | `0x01000100` in UNetLib (Unity 5.5.1), `0x01000300` in the hex dump (February 2018) and in Frantics |
| U11 | Defaults in 2018.4: packet size 1440, fragment size 500, connect and disconnect timeout 2000 ms, ping 500 ms, ack delay 33 ms, 32-bit acks | likely | Unity's published source for 2018.4. Frantics [overrides several](#connection-settings). |
| U12 | HLAPI messages start with a 16-bit size and a 16-bit type, both little-endian. One packet can carry several. | **confirmed** | Unity's HLAPI source and the recording |
| U13 | HLAPI splits big messages on a reliable sequenced channel by itself, see [Big messages](#big-messages) | **confirmed** | Same |
| U14 | A message that isn't acked in time is sent again under the same message ID, so the receiver has to ignore repeats. | **confirmed** | The recording: about one message in five |
| U15 | The message ID in an ack is the end of a window of 32 messages: the highest one received, rounded up to a multiple of 8, but at least 32. In the 32-bit word, the highest bit stands for the first message of the window. | **confirmed** | The recording: fits all 2186 packets with acks |

### Packet layouts

Sizes in bytes, in order. Source: the posted layout (U1). **Confirmed** by the recording, except for the discovery broadcast and fragments.

| Packet | Fields |
|---|---|
| System packet, start | connection ID = 0 (2), type (1), packet ID (2), session ID (2), local connection ID (2), remote connection ID (2) |
| Connect, adds | library version (4), CRC (4) |
| Disconnect, adds | library version (4, little-endian), reason (1) |
| Ping, adds | time sent (4), last ping time received (4), time since then (4), internal drop rate (1), external drop rate (1), remote session ID with its bytes swapped (2) |
| Discovery broadcast (own layout) | connection ID = 0 (2), type (1), client port (2), GUID text (36), version (4), subversion (4) |
| User packet, start | connection ID (2), packet ID (2), session ID (2), then acks if used: message ID (2), ack words (4 to 16) |
| Message | channel ID (1), length (1 or 2), channel header, payload. The length counts the channel header too. |
| Group of reliable messages | 255 (1), length, then for each message: message ID (2), channel ID (1), length, order ID (1), payload. The inner length counts the order ID and the payload. |
| Combined messages in such a group | message ID (2), 254 (1), channel ID (1), length, order ID (1), then for each message: length, payload |

Channel headers: reliable adds a message ID (2). Sequenced and state update add an order ID (1). Fragmented adds a fragmented-message ID (1), fragment index (1) and fragment count (1).

### Behaviour of a connection

How both sides use these packets. **Confirmed** by the recording. A PC between the phone and the console made it, so the phone's times include the Wi-Fi. Our client follows the same rules, and the PS5 accepts it.

- **Numbers:** Packet IDs start at a random number and count every packet that a side sends, whatever its kind. Message IDs start at 1. The order ID of a reliable message is the lower byte of its message ID. State updates have order IDs of their own, also from 1 on. The console numbers its connections from 1 on, and a new one gets the lowest number that is free.
- **Start:** The console answers a connect packet within a millisecond, with a ping. The phone answers with its own first ping. This one doesn't mention the console's ping yet, so its "last ping time" is 0. After that, the phone can send messages.
- **Pings:** Both sides send another ping after 0.1 seconds, and then one every 1.5 seconds. It names the newest ping that has arrived, and the time since then.
- **Acks:** Every data packet carries the newest acks, and a packet without messages does it if there is nothing else to send. The console confirms a message after 14 ms (at most 25), the phone after about 32 ms. Repeats are confirmed again.
- **Repeats:** Without an ack, the console sends a message again after about 77 ms, and the phone after about 64 ms.
- **Refusal:** If the CRC is wrong, the console answers with a disconnect packet and reason 10. It names no session: its packet ID and session ID are 0. Its library version is `0x01000100`, an older one.
- **Goodbye:** To end a connection that it has accepted, the console sends a disconnect packet with reason 0 and its own session ID. Here too, the packet ID is 0.
- **Bandwidth:** The console sends each player only about 15,000 bytes per second. After a quiet moment, it sends 10,000 to 15,000 bytes at once, and then one packet of 1.4 kB about every 95 ms. Because of this, an answer on the avatar screen took up to 1.2 seconds with two players, and up to 3.6 seconds with four new ones.

**Likely**, from the [settings](#connection-settings): without an answer, the official app repeats the connect packet every 1.5 seconds and gives up after five of them.

**Guess**, about the reason for the limited bandwidth: Unity limits every connection by itself. Its [documentation][bandwidth] says that the limit depends on the packet size and the minimum update timeout. One packet of 1500 bytes every 100 ms would be exactly 15,000 bytes per second. The formula printed there allows ten times as much, though.

### Worked example

This dump was posted to the Unity forum in February 2018. Nobody in the thread decoded it. With the layout above it is two connect attempts from the same client:

```
00 00 | 01 | e9 f3 | 6f f7 | 00 01 | 00 00 | 01 00 03 00 | 98 40 45 eb
00 00 | 01 | e9 f4 | 6f f7 | 00 01 | 00 00 | 01 00 03 00 | 98 40 45 eb
 conn  type packet  session  local   remote   lib version       CRC
```

Only the packet ID goes up. That is what a retry should look like, and it is good evidence for U1, U2 and U4.

## Thanks

These projects and posts made this much easier. None of their code is in here.

- [UNetLib][unetlib], an open version of UNET's server side
- The posts of the LLAPI developer in the Unity forum about [the packet layout][spec] and [the CRC][lib]
- [hidden-agenda-web-controller](https://github.com/ModularTheGod/hidden-agenda-web-controller), [reverse-of-power](https://github.com/synchrone/reverse-of-power) and [its version for browsers](https://github.com/TotoBarbota/reverse-of-power-web-version), which do the same for other PlayLink games

[spec]: https://discussions.unity.com/t/binary-protocol-specification/634157
[dump]: https://discussions.unity.com/t/information-about-structure-of-unet-udp-packets/692990
[lib]: https://discussions.unity.com/t/standalone-library-binaries-aka-server-dll/698228
[unetlib]: https://github.com/snuutti/UNetLib
[bandwidth]: https://docs.unity3d.com/2018.4/Documentation/ScriptReference/Networking.ConnectionConfig.InitialBandwidth.html
