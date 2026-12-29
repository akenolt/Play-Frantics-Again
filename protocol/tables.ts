// All levels, messages, fields and screens of the game, with their numbers. docs/messages.md has the same tables for people, so change both.
// How sure we are about each of them: docs/protocol.md and docs/messages.md.
//
// The names are ours, because the game only sends numbers. Only the names of the levels are the game's own: the console sends them.

export type Encoding = 'bool' | 'byte' | 'bytes' | 'float' | 'half' | 'int32' | 'optional string' | 'packed' | 'packed list' | 'scene list' | 'string' | 'string list' | 'vector';

export interface Level {
  readonly name: string;
  /** What the TV calls it. */
  readonly title: string;
  /** How its players tilt the phone, if they do: only to the left and right, or in all directions. */
  readonly tilt: 'sideways' | 'all' | null;
  /** Its own messages. The shared ones come before them. */
  readonly messages: readonly string[];
  /** Fields that only this level's state has, with their number. */
  readonly extraState: readonly (readonly [number, string, Encoding])[];
  readonly screens: Readonly<Record<number, string>>;
}

export const SHARED_MESSAGES: readonly string[] = ['Buzz', 'ReadyButton', 'SkipButton', 'Sabotage', 'CountdownOver', 'HeldSteady'];

export const JOIN_MESSAGES: readonly string[] = ['Hello', 'ScenesLoaded', 'OldPlayerCard', 'SceneList', 'Pause', 'ConsoleAway', 'PlayerCard'];

export const LEVELS: readonly Level[] = [
  { name: 'Cust', title: 'Avatar screen', tilt: null, messages: ['PhotoReady', 'Shake', 'PhotoAndName', 'PickAnimal', 'StartGame', 'State', 'Tilt'], extraState: [[22, 'noShaking', 'bool'], [23, 'hasAcceptButton', 'bool']], screens: { 22: 'MAKE_CHARACTER', 23: 'ALL_DONE' } },
  { name: 'Auction', title: 'Auction', tilt: null, messages: ['State', 'Bid'], extraState: [[5, 'bid', 'int32'], [6, 'items', 'bytes'], [17, 'money', 'int32'], [25, 'chosenItem', 'int32']], screens: { 22: 'BIDDING', 23: 'BID_MADE', 24: 'ITEM_WON', 25: 'ITEM_LOST' } },
  { name: 'AuctionBC', title: 'Crown Auction', tilt: null, messages: ['State', 'Bid'], extraState: [[5, 'bid', 'int32'], [6, 'items', 'bytes'], [17, 'money', 'int32'], [25, 'chosenItem', 'int32']], screens: { 22: 'BIDDING', 23: 'BID_MADE', 24: 'ITEM_WON', 25: 'ITEM_LOST' } },
  { name: 'Kings', title: 'Kings of the Hill', tilt: 'sideways', messages: ['State', 'Tilt', 'Launcher', 'Press'], extraState: [], screens: {} },
  { name: 'Chair', title: 'Chair Riots', tilt: null, messages: ['State', 'YourShot', 'Launcher', 'MapTap', 'Press'], extraState: [[8, 'round', 'int32']], screens: { 22: 'TRAP_ON_FLOOR' } },
  { name: 'Heavy', title: 'Heavy Metal', tilt: 'all', messages: ['State', 'Tilt', 'Press'], extraState: [], screens: {} },
  { name: 'Hot', title: 'Hot-Rod Heroes', tilt: null, messages: ['State', 'Tilt', 'Press', 'Release', 'GivePart'], extraState: [[8, 'part', 'optional string'], [9, 'partPlace', 'byte'], [10, 'racePlace', 'byte'], [11, 'restartsProgress', 'bool'], [18, 'isMyTurn', 'bool'], [22, 'ownParts', 'optional string'], [26, 'progressSeconds', 'float'], [31, 'hasProgress', 'bool']], screens: { 100: 'AT_FINISH' } },
  { name: 'Psycho', title: 'Dough Knights', tilt: 'all', messages: ['State', 'BombWarning', 'Tilt', 'Press'], extraState: [[8, 'bombs', 'int32']], screens: {} },
  { name: 'Flap', title: 'Jetpack Nut Job', tilt: 'sideways', messages: ['State', 'Tilt', 'Press', 'Release'], extraState: [], screens: { 22: 'COMING_BACK' } },
  { name: 'Jog', title: 'Friendless Runner', tilt: null, messages: ['State', 'Swipe'], extraState: [], screens: {} },
  { name: 'Trappy', title: 'Trappy Fields', tilt: null, messages: ['State', 'HideTrap', 'Swipe'], extraState: [[5, 'soup', 'bytes'], [9, 'columns', 'byte'], [10, 'rows', 'byte'], [19, 'walls', 'bytes'], [23, 'starts', 'bytes'], [27, 'spikes', 'bytes'], [29, 'traps', 'int32'], [30, 'nextTrap', 'byte']], screens: { 22: 'TRAP_ON_FIELD' } },
  { name: 'Bouncy', title: 'Big-Top Hoppity Hop', tilt: 'sideways', messages: ['State', 'Tilt', 'Press'], extraState: [[7, 'countdown', 'int32']], screens: {} },
  { name: 'Walk', title: 'The Walk (between games)', tilt: null, messages: ['State', 'SceneOpened', 'Tilt', 'ChooseLevel', 'WalkOn', 'Press'], extraState: [[8, 'possibleLevels', 'bytes'], [18, 'otherPlayer', 'optional string'], [24, 'nextLevel', 'byte'], [26, 'hint', 'optional string']], screens: { 22: 'GAME_LIST', 23: 'NEXT_GAME' } },
  { name: 'Prison', title: "Backstabbers' Dilemma", tilt: null, messages: ['State', 'Tilt', 'Press', 'Release'], extraState: [], screens: { 22: 'SPECIAL', 23: 'TWO_CROWNS', 24: 'ONE_CROWN', 25: 'NO_CROWN', 26: 'HEADING', 27: 'FOX_SPEAKS' } },
  { name: 'Secret', title: 'Secret Mission', tilt: null, messages: ['State', 'Tilt', 'FoxStarted', 'FoxFinished', 'MissionRead', 'CallAnswered'], extraState: [[15, 'mission', 'int32'], [17, 'nextGame', 'optional string'], [21, 'foxOnTv', 'bool'], [26, 'target', 'optional string']], screens: { 22: 'PHONE_RINGS', 23: 'FOX_ON_PHONE', 24: 'MISSION_ARRIVES', 25: 'MISSION_OPEN' } },
  { name: 'Ice', title: 'Icicle Pickle', tilt: 'all', messages: ['State', 'Tilt', 'Press'], extraState: [], screens: {} },
  { name: 'Chu', title: 'ParaChuChu', tilt: 'all', messages: ['State', 'Tilt', 'Press', 'Release'], extraState: [[20, 'pullSeconds', 'float'], [23, 'hasBomb', 'bool']], screens: { 22: 'SPECIAL', 23: 'TUMBLING', 24: 'HOLDING_BOMB', 25: 'PULLED', 26: 'CRASHED', 27: 'PARACHUTE' } },
  { name: 'Lock', title: 'Bomb Slingers', tilt: 'all', messages: ['State', 'BombWarning', 'Tilt', 'Press'], extraState: [], screens: { 22: 'SPECIAL' } },
  { name: 'Rocket', title: 'Thrust Issues', tilt: 'sideways', messages: ['State', 'Tilt', 'Press', 'Release', 'GivePart'], extraState: [[8, 'partPlace', 'byte'], [9, 'part', 'optional string'], [10, 'racePlace', 'byte'], [17, 'isMyTurn', 'bool']], screens: { 100: 'AT_FINISH' } },
  { name: 'Bike', title: 'Tour de Frantics', tilt: null, messages: ['State', 'Tilt', 'Press', 'Release'], extraState: [], screens: {} },
  { name: 'Final', title: 'The Grand Finale', tilt: 'all', messages: ['State', 'Tilt', 'Press', 'Bid'], extraState: [[5, 'bid', 'int32'], [6, 'items', 'bytes'], [17, 'money', 'int32'], [22, 'role', 'byte'], [23, 'finalGame', 'byte'], [27, 'chosenItem', 'int32']], screens: { 22: 'BIDDING', 23: 'BID_MADE', 24: 'ITEM_WON', 25: 'ITEM_LOST' } },
  { name: 'Pass', title: 'Pass the Bomb', tilt: null, messages: ['State', 'Tilt', 'Press', 'Release'], extraState: [], screens: {} },
];

/** What each message contains, in this order. The state messages are different, see SHARED_STATE. */
export const FIELDS: Readonly<Record<string, readonly (readonly [string, Encoding])[]>> = {
  Bid: [['coins', 'packed'], ['item', 'packed']],
  BombWarning: [],
  Buzz: [['rhythm', 'packed list'], ['length', 'int32']],
  CallAnswered: [],
  ChooseLevel: [['level', 'packed'], ['mode', 'packed']],
  ConsoleAway: [['isAway', 'bool']],
  CountdownOver: [],
  FoxFinished: [],
  FoxStarted: [],
  GivePart: [['to', 'string'], ['sure', 'bool']],
  HeldSteady: [['button', 'packed']],
  Hello: [['id', 'string'], ['product', 'string'], ['build', 'packed']],
  HideTrap: [['x', 'packed'], ['y', 'packed'], ['kind', 'int32']],
  Launcher: [['pull', 'vector'], ['shoot', 'bool']],
  MapTap: [['place', 'vector']],
  MissionRead: [],
  OldPlayerCard: [['id', 'string'], ['animal', 'packed'], ['colour', 'packed'], ['photo', 'bytes'], ['isGone', 'bool'], ['startsAnew', 'bool'], ['name', 'string'], ['product', 'string'], ['build', 'packed'], ['session', 'string'], ['isComputer', 'bool']],
  Pause: [['isPaused', 'bool']],
  PhotoAndName: [['photo', 'bytes'], ['name', 'string']],
  PhotoReady: [],
  PickAnimal: [['animal', 'packed']],
  PlayerCard: [['id', 'string'], ['animal', 'int32'], ['colour', 'int32'], ['photo', 'bytes'], ['isGone', 'bool'], ['startsAnew', 'bool'], ['name', 'string'], ['product', 'string'], ['build', 'int32'], ['session', 'string'], ['isComputer', 'bool'], ['game', 'string']],
  Press: [['button', 'packed']],
  ReadyButton: [],
  Release: [['button', 'packed']],
  Sabotage: [['victim', 'string'], ['weapon', 'int32']],
  SceneList: [['scenes', 'scene list']],
  SceneOpened: [],
  ScenesLoaded: [['scenes', 'string list']],
  Shake: [],
  SkipButton: [],
  StartGame: [],
  Swipe: [['movement', 'vector']],
  Tilt: [['x', 'half'], ['y', 'half'], ['upsideDown', 'bool']],
  WalkOn: [],
  YourShot: [],
};

/** The state that every level has. The number of a field is its place in this list, plus one for each extra field before it. */
export const SHARED_STATE: readonly (readonly [string, Encoding])[] = [
  ['buttonGlows', 'bool'],
  ['buttonWorks', 'bool'],
  ['launcherWorks', 'bool'],
  ['alive', 'string list'],
  ['gotAnimal', 'bool'],
  ['takenAnimals', 'bytes'],
  ['coins', 'int32'],
  ['crowns', 'int32'],
  ['timerSeconds', 'float'],
  ['hasTimer', 'bool'],
  ['wantsTilt', 'bool'],
  ['isDone', 'bool'],
  ['playing', 'string list'],
  ['isFull', 'bool'],
  ['asTutorial', 'bool'],
  ['wantsReady', 'bool'],
  ['joined', 'string list'],
  ['hasPlayerPanel', 'bool'],
  ['playerNumber', 'byte'],
  ['roundPoints', 'byte'],
  ['sabotagePause', 'float'],
  ['noSabotage', 'bool'],
  ['swipeDirections', 'byte'],
  ['screen', 'byte'],
];

export const SHARED_SCREENS: Readonly<Record<number, string>> = {
  0: 'NOTHING', 1: 'OPENING', 2: 'WATCH_TV', 3: 'WAITING', 4: 'ROUND_WON', 5: 'ROUND_LOST', 6: 'GAME_WON', 7: 'GAME_LOST', 8: 'BIG_BUTTON', 9: 'LAUNCHER', 10: 'SWIPING',
  11: 'OUT', 12: 'GIVE_PART', 13: 'SABOTAGE_PAUSE', 14: 'TOO_FEW_COINS', 15: 'COUNTDOWN', 16: 'GAME_OFF', 17: 'HOLD_STEADY', 18: 'TILT_ONLY', 19: 'NO_CONNECTION', 20: 'HOLD_TO_SKIP',
};
