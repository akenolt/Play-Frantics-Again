# Message reference

Every message and state field of the game, with its number. Read the [protocol notes](protocol.md) first. They explain how a player joins and how values are written.

The game only sends numbers, so the names in these tables are our own. Only the names of the levels come from the game, because the console sends them as text.

- **Confirmed** by our recordings, as far as they occurred there: the messages about joining and those of levels 0, 1, 3, 4, 9, 10, 12, 13, 14, 17, 18, 19, 20 and 21, with their state fields
- **Likely:** everything else. If a recording of yours shows something different, the recording is right.

The code uses the same tables, in [protocol/tables.ts](../protocol/tables.ts).

- **Message number:** 100 + 100 × level + position in the level's list. So `+1` is 401 in level 3.
- **Types:** see [How values are written](protocol.md#how-values-are-written). State fields use a [format of their own](protocol.md#state-messages).
- **Input:** the main control. The messages show more than that. For example, Kings of the Hill also uses a launcher.

## Levels

Every level starts with the same 6 messages: +0 Buzz, +1 ReadyButton, +2 SkipButton, +3 Sabotage, +4 CountdownOver, +5 HeldSteady.

| Level | Name | Title | Input | Its own messages |
|---|---|---|---|---|
| 0 | Cust | Avatar screen | - | 106 PhotoReady, 107 Shake, 108 PhotoAndName, 109 PickAnimal, 110 StartGame, 111 State, 112 Tilt |
| 1 | Auction | Auction | - | 206 State, 207 Bid |
| 2 | AuctionBC | Crown Auction | - | 306 State, 307 Bid |
| 3 | Kings | Kings of the Hill | tilt left/right | 406 State, 407 Tilt, 408 Launcher, 409 Press |
| 4 | Chair | Chair Riots | drag | 506 State, 507 YourShot, 508 Launcher, 509 MapTap, 510 Press |
| 5 | Heavy | Heavy Metal | tilt | 606 State, 607 Tilt, 608 Press |
| 6 | Hot | Hot-Rod Heroes | one button | 706 State, 707 Tilt, 708 Press, 709 Release, 710 GivePart |
| 7 | Psycho | Dough Knights | tilt | 806 State, 807 BombWarning, 808 Tilt, 809 Press |
| 8 | Flap | Jetpack Nut Job | tilt left/right | 906 State, 907 Tilt, 908 Press, 909 Release |
| 9 | Jog | Friendless Runner | swipe | 1006 State, 1007 Swipe |
| 10 | Trappy | Trappy Fields | swipe | 1106 State, 1107 HideTrap, 1108 Swipe |
| 11 | Bouncy | Big-Top Hoppity Hop | tilt left/right | 1206 State, 1207 Tilt, 1208 Press |
| 12 | Walk | The Walk (between games) | - | 1306 State, 1307 SceneOpened, 1308 Tilt, 1309 ChooseLevel, 1310 WalkOn, 1311 Press |
| 13 | Prison | Backstabbers' Dilemma | - | 1406 State, 1407 Tilt, 1408 Press, 1409 Release |
| 14 | Secret | Secret Mission | - | 1506 State, 1507 Tilt, 1508 FoxStarted, 1509 FoxFinished, 1510 MissionRead, 1511 CallAnswered |
| 15 | Ice | Icicle Pickle | tilt | 1606 State, 1607 Tilt, 1608 Press |
| 16 | Chu | ParaChuChu | tilt | 1706 State, 1707 Tilt, 1708 Press, 1709 Release |
| 17 | Lock | Bomb Slingers | tilt | 1806 State, 1807 BombWarning, 1808 Tilt, 1809 Press |
| 18 | Rocket | Thrust Issues | tilt left/right | 1906 State, 1907 Tilt, 1908 Press, 1909 Release, 1910 GivePart |
| 19 | Bike | Tour de Frantics | one button | 2006 State, 2007 Tilt, 2008 Press, 2009 Release |
| 20 | Final | The Grand Finale | tilt | 2106 State, 2107 Tilt, 2108 Press, 2109 Bid |
| 21 | Pass | Pass the Bomb | - | 2206 State, 2207 Tilt, 2208 Press, 2209 Release |

Crown Auction has never come up. Its messages and fields are probably the same as in Auction, with numbers of their own.

Outside the levels, "level" 254 carries the messages about joining: 25500 Hello, 25501 ScenesLoaded, 25502 OldPlayerCard, 25503 SceneList, 25504 Pause, 25505 ConsoleAway, 25506 PlayerCard.

## Message contents

The values come in this order, without names or separators. State messages are [different](#state-fields).

| Message | Direction | Values | Meaning |
|---|---|---|---|
| Bid | phone → console | coins (packed), item (packed) | What the player bids in an [auction](protocol.md#auctions), and for which offer |
| BombWarning | console → phone | - | The player's bomb is about to explode (likely) |
| Buzz | console → phone | rhythm (packed list), length (int32) | The phone should [vibrate](protocol.md#vibration) |
| CallAnswered | phone → console | - | The player has answered [the fox's call](protocol.md#between-two-minigames) |
| ChooseLevel | phone → console | level (packed), mode (packed) | Never seen. Maybe it was for testing (guess). |
| ConsoleAway | console → phone | isAway (bool) | Never seen. The game is in the background on the console, or back again (likely). |
| CountdownOver | phone → console | - | The pause before the next [sabotage](protocol.md#sabotage) is over |
| FoxFinished | phone → console | - | The fox has said everything |
| FoxStarted | phone → console | - | The fox has begun to talk |
| GivePart | phone → console | to (string), sure (bool) | Who gets [a part](protocol.md#giving-parts-away) |
| HeldSteady | phone → console | button (packed) | The player has held the phone in the [neutral position](protocol.md#tilt) |
| Hello | phone → console | id (string), product (string), build (packed) | Introduces the player, see [Joining](protocol.md#joining) |
| HideTrap | phone → console | x (packed), y (packed), kind (int32) | Where [a trap](protocol.md#hiding-traps) goes in Trappy Fields |
| Launcher | phone → console | pull (vector), shoot (bool) | How the player pulls the [launcher](protocol.md#launcher) |
| MapTap | phone → console | place (vector) | Where [a trap](protocol.md#hiding-traps) goes in Chair Riots |
| MissionRead | phone → console | - | The player has put the fox's message away |
| OldPlayerCard | console → phone | id (string), animal (packed), colour (packed), photo (bytes), isGone (bool), startsAnew (bool), name (string), product (string), build (packed), session (string), isComputer (bool) | Never seen. PlayerCard for old versions of the app (likely). |
| Pause | both | isPaused (bool) | The game is paused, or goes on |
| PhotoAndName | phone → console | photo (bytes), name (string) | The player has confirmed the animal |
| PhotoReady | phone → console | - | The player has taken the photo |
| PickAnimal | phone → console | animal (packed) | The player picks another animal |
| PlayerCard | console → phone | id (string), animal (int32), colour (int32), photo (bytes), isGone (bool), startsAnew (bool), name (string), product (string), build (int32), session (string), isComputer (bool), game (string) | All about one player |
| Press | phone → console | button (packed) | The big [button](protocol.md#buttons) goes down |
| ReadyButton | phone → console | - | The player is ready for the minigame |
| Release | phone → console | button (packed) | The big button goes up again |
| Sabotage | phone → console | victim (string), weapon (int32) | Whom the player [bothers](protocol.md#sabotage), and how |
| SceneList | console → phone | scenes (scene list) | The levels that the phone should load |
| SceneOpened | console → phone | - | Comes three times after another level has opened on top of The Walk |
| ScenesLoaded | phone → console | scenes (string list) | The phone has loaded these levels |
| Shake | phone → console | - | The player has shaken the phone |
| SkipButton | phone → console | - | Never seen. The player wants to skip something (likely). |
| StartGame | phone → console | - | A player starts the game |
| Swipe | phone → console | movement (vector) | A [swipe](protocol.md#swipes) |
| Tilt | phone → console | x (half), y (half), upsideDown (bool) | How the phone is [tilted](protocol.md#tilt) |
| WalkOn | phone → console | - | The player is ready to [walk on](protocol.md#between-two-minigames) |
| YourShot | console → phone | - | Comes in Chair Riots, 0.1 seconds before the launcher does |

## State fields

These 24 fields exist in every level:

| Number | Field | Type | Meaning |
|---|---|---|---|
| 0 | buttonGlows | bool | The big button should catch the eye (likely) |
| 1 | buttonWorks | bool | The big [button](protocol.md#buttons) can be pressed |
| 2 | launcherWorks | bool | The [launcher](protocol.md#launcher) can be pulled |
| 3 | alive | text list | The IDs of all who aren't out |
| 4 | gotAnimal | bool | The player got the animal that they picked |
| 5 | takenAnimals | bytes | The numbers of all animals that somebody has |
| 6 | coins | int32 | The player's coins |
| 7 | crowns | int32 | The player's crowns |
| 8 | timerSeconds | float | Always 1 so far. For the screen COUNTDOWN (likely). |
| 9 | hasTimer | bool | Always true so far. The same (likely). |
| 10 | wantsTilt | bool | The phone should send how it's [tilted](protocol.md#tilt) |
| 11 | isDone | bool | The player's character is finished, or the console still has the photo and the name from [the last game](protocol.md#the-next-game) |
| 12 | playing | text list | The IDs of all who take part |
| 13 | isFull | bool | This is a [full state](protocol.md#state-messages) |
| 14 | asTutorial | bool | The minigame begins with a [practice round](protocol.md#starting-a-minigame) |
| 15 | wantsReady | bool | The console waits for ReadyButton |
| 16 | joined | text list | The IDs of all players, in the order in which they joined |
| 17 | hasPlayerPanel | bool | False on the avatar screen, and true in all other levels |
| 18 | playerNumber | byte | Always 0 so far |
| 19 | roundPoints | byte | The player's points in this round |
| 20 | sabotagePause | float | Seconds until the next [sabotage](protocol.md#sabotage) |
| 21 | noSabotage | bool | Nobody can use sabotages now |
| 22 | swipeDirections | byte | 15 if all directions count, and 0 if none does (likely) |
| 23 | screen | byte | What the phone shows, see [Screens](#screens) |

Some levels add fields of their own. Each extra field moves the shared fields after it up by one.

| Level | Extra fields, with their number in that level |
|---|---|
| Cust | 22 noShaking (bool), 23 hasAcceptButton (bool) |
| Auction | 5 bid (int32), 6 items (bytes), 17 money (int32), 25 chosenItem (int32) |
| AuctionBC | 5 bid (int32), 6 items (bytes), 17 money (int32), 25 chosenItem (int32) |
| Chair | 8 round (int32) |
| Hot | 8 part (text), 9 partPlace (byte), 10 racePlace (byte), 11 restartsProgress (bool), 18 isMyTurn (bool), 22 ownParts (text), 26 progressSeconds (float), 31 hasProgress (bool) |
| Psycho | 8 bombs (int32) |
| Trappy | 5 soup (bytes), 9 columns (byte), 10 rows (byte), 19 walls (bytes), 23 starts (bytes), 27 spikes (bytes), 29 traps (int32), 30 nextTrap (byte) |
| Bouncy | 7 countdown (int32) |
| Walk | 8 possibleLevels (bytes), 18 otherPlayer (text), 24 nextLevel (byte), 26 hint (text) |
| Secret | 15 mission (int32), 17 nextGame (text), 21 foxOnTv (bool), 26 target (text) |
| Chu | 20 pullSeconds (float), 23 hasBomb (bool) |
| Rocket | 8 partPlace (byte), 9 part (text), 10 racePlace (byte), 17 isMyTurn (bool) |
| Final | 5 bid (int32), 6 items (bytes), 17 money (int32), 22 role (byte), 23 finalGame (byte), 27 chosenItem (int32) |

## Screens

The field screen says what the phone shows, see [What the phone shows](protocol.md#what-the-phone-shows). Every level knows these: 0 NOTHING, 1 OPENING, 2 WATCH_TV, 3 WAITING, 4 ROUND_WON, 5 ROUND_LOST, 6 GAME_WON, 7 GAME_LOST, 8 BIG_BUTTON, 9 LAUNCHER, 10 SWIPING, 11 OUT, 12 GIVE_PART, 13 SABOTAGE_PAUSE, 14 TOO_FEW_COINS, 15 COUNTDOWN, 16 GAME_OFF, 17 HOLD_STEADY, 18 TILT_ONLY, 19 NO_CONNECTION, 20 HOLD_TO_SKIP.

| Level | Extra screens |
|---|---|
| Cust | 22 MAKE_CHARACTER, 23 ALL_DONE |
| Auction | 22 BIDDING, 23 BID_MADE, 24 ITEM_WON, 25 ITEM_LOST |
| AuctionBC | 22 BIDDING, 23 BID_MADE, 24 ITEM_WON, 25 ITEM_LOST |
| Chair | 22 TRAP_ON_FLOOR |
| Hot | 100 AT_FINISH |
| Flap | 22 COMING_BACK |
| Trappy | 22 TRAP_ON_FIELD |
| Walk | 22 GAME_LIST, 23 NEXT_GAME |
| Prison | 22 SPECIAL, 23 TWO_CROWNS, 24 ONE_CROWN, 25 NO_CROWN, 26 HEADING, 27 FOX_SPEAKS |
| Secret | 22 PHONE_RINGS, 23 FOX_ON_PHONE, 24 MISSION_ARRIVES, 25 MISSION_OPEN |
| Chu | 22 SPECIAL, 23 TUMBLING, 24 HOLDING_BOMB, 25 PULLED, 26 CRASHED, 27 PARACHUTE |
| Lock | 22 SPECIAL |
| Rocket | 100 AT_FINISH |
| Final | 22 BIDDING, 23 BID_MADE, 24 ITEM_WON, 25 ITEM_LOST |
