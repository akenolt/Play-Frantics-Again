// Everything that our pages say, in English. Each language has a file like this one, with the same texts in the same order. See
// docs/languages.md before you change a text or add a language.
//
// The relay sends the names of games, items and animals in English. So each language looks them up by their English names.

/** What we say about a game. Only its name has to be there, and in English not even that. */
export interface Game {
  readonly name?: string;
  /** How to play it. */
  readonly help?: string;
  /** What the big button does. */
  readonly button?: string;
  /** What else the player should know while the button is there. */
  readonly rule?: string;
  /** The secret mission that belongs to this game. */
  readonly mission?: string;
}

const games: Readonly<Record<string, Game>> = {
  'Friendless Runner': {
    help: 'Swipe left or right to change lanes, and up to jump. You can swipe anywhere on the screen.',
    mission: 'Run in a stack with others for longer than anybody else.',
  },
  'Kings of the Hill': {
    help: 'Shoot yourself onto the hill. Up there, tilt the phone to the left or right to walk, and tap to hit the others. The hill belongs to you if exactly two animals are on it.',
    button: 'Swing',
    mission: 'Get hit more often than anybody else.',
  },
  'Trappy Fields': {
    help: 'Swipe to where you want to run. Fetch the soup and bring it back to the start. Hidden mines only show up when you are close.',
    mission: 'Push the others more often than anybody else.',
  },
  'Chair Riots': {
    help: 'Drag a finger the way your chair should go, and let go. Then tap for tiny hops. Whoever ends up closest to the middle of the target wins.',
    button: 'Hop',
    mission: 'Bump into the others more often than anybody else.',
  },
  'Thrust Issues': {
    help: 'Give rocket parts to each other, good ones or bad ones. Then tilt the phone to the left or right to steer, and tap or hold to fly. The first one over the finish line wins.',
    button: 'Boost',
    mission: 'Give more parts to the winner than anybody else.',
  },
  'Hot-Rod Heroes': {
    help: 'Give car parts to each other, good ones or bad ones. Then hold the button to drive. The first one over the finish line wins.',
    button: 'Hold to drive',
    mission: 'Give more parts to the winner than anybody else.',
  },
  'Tour de Frantics': {
    help: 'Hold the button to ride fast, and let go to get around the corners. The last one on the track wins.',
    button: 'Hold to ride',
    mission: 'Bump into the others more often than anybody else.',
  },
  'Jetpack Nut Job': {
    help: 'Tap or hold to fly, and tilt the phone to the left or right to steer. Lead the others into the traps, and never fall behind.',
    button: 'Fly',
    mission: 'Set off six chestnut traps.',
  },
  'Big-Top Hoppity Hop': {
    help: 'Tilt the phone to the left or right to steer your ball, and tap to drop. Stay off the spikes and pass the dynamite on. The last ball wins.',
    button: 'Drop',
    mission: 'Stun the others more often than anybody else.',
  },
  ParaChuChu: {
    help: 'Tilt the phone to steer while you fall, and hold the button to open your parachute. The later, the better!',
    button: 'Parachute',
    mission: 'Pass dynamite on to somebody else three times.',
  },
  'Heavy Metal': {
    help: "Tilt the phone to skate, and tap to stomp. Keep the ball out of your goal and get it into everybody else's.",
    button: 'Stomp',
    mission: 'Stomp on the ball more often than anybody else.',
  },
  'Icicle Pickle': {
    help: 'Tilt the phone to slide, and tap to jump. The last one on the mountain wins.',
    button: 'Jump',
    mission: 'Ride piggyback more than anybody else.',
  },
  'Bomb Slingers': {
    help: 'Tilt the phone to run, grab bombs, and tap to throw them at the others. The last one standing wins.',
    button: 'Throw',
    mission: 'Catch more bombs than anybody else.',
  },
  'Dough Knights': {
    help: 'Tilt the phone to move, and tap to swing. Collect doughnuts, but get rid of the explosive one before the time is up.',
    button: 'Swing',
    mission: 'Have the explosive doughnut more than anybody else.',
  },
  'Pass the Bomb': {
    help: 'Whoever holds the bomb earns coins. Tap to pass it on before it explodes.',
    button: 'Pass it on',
  },
  'The Grand Finale': {
    help: 'Tilt the phone to move, and tap to use your item or to jump. The last one standing wins.',
  },
  "Backstabbers' Dilemma": {
    button: 'Hold to share',
    rule: 'If only one of you two lets go, that one gets both crowns. If both let go, nobody gets anything.',
  },
};

const coins = (count: number): string => `${count} ${count === 1 ? 'coin' : 'coins'}`;

export const en = {
  /** What the language calls itself. */
  name: 'English',
  /** What the list of languages is called. Only screen readers say it. */
  language: 'Language',
  disclaimer: 'This is an unofficial fan project. It has nothing to do with Sony or the makers of Frantics.',
  /** Such a browser can't know its language either, so it shows this text in all of them. */
  oldBrowser: "This browser can't run the page. An update may help.",

  games,
  /** Three of them share a row. So after nine letters, a word needs a "\u00AD" where it can be split. */
  itemName: (item: string): string => item,
  animalName: (animal: string): string => animal,

  // The phones' page before the game
  tab: 'Party phone',
  join: {
    title: 'Join the game',
    /** Before the player has taken a photo, and then the button for it. */
    forTheTv: 'The TV will show your photo.',
    takePhoto: 'Take a photo',
    /** The same with a photo. */
    thisIsYou: 'This is you on the TV.',
    newPhoto: 'New photo',
    /** The same if the device has no camera. Then the page draws a face. */
    noCamera: "I can't find a camera, so the TV will show this face.",
    otherFace: 'Another face',
    picture: 'Your picture',
    name: 'Your name',
    join: 'Join',
    problems: {
      'no photo': 'Please take a photo first.',
      'no name': 'Please type a name with letters or numbers.',
      /** There is a camera, but the page can't use it. */
      'camera blocked': "I can't use the camera here. Tap again to open your camera app.",
      'bad picture': "I can't read this picture. Please try another one.",
    },
  },
  camera: {
    title: 'Say cheese!',
    video: 'What the camera sees',
    face: 'Your face should fill the circle.',
    take: 'Take the photo',
    back: 'Back',
    privacy: 'Only the laptop, the console and the other players get the photo.',
  },
  uninvited: {
    title: 'Scan the QR code',
    where: "You find it on the laptop that's connected to the console. Your phone's camera can read it.",
  },
  outdated: {
    title: "This page doesn't fit",
    reload: 'It has another version than the program on the laptop. Is your phone connected to the internet? Then reload the page.',
    replace: "If that doesn't help, whoever runs this website has to put the new page there.",
  },

  // Around the screens of the game
  coins,
  soundOn: 'Turn the sound on',
  soundOff: 'Turn the sound off',
  leave: 'Leave',
  reallyLeave: 'Really leave?',
  paused: 'The game is paused',
  unreachable: "This phone can't reach the laptop. Are both in the same Wi-Fi? I keep trying.",
  elsewhere: { title: "You're playing in another tab", here: 'Play here instead' },

  // The screens of the game, in the order in which players see most of them
  /** Also a sentence of its own, with a full stop. */
  lookAtTv: 'Look at the TV',
  /** It means: I've read this. */
  ready: "I'm ready",
  connecting: {
    whichAnimal: 'Which animal are you?',
    closerLook: 'Let me take a closer look …',
    title: 'Connecting to the console',
    wait: 'This takes a few seconds.',
    trouble: {
      'no answer': "The console doesn't answer. Is Frantics open on the TV?",
      lost: 'The console is gone. I keep trying to get you back in.',
      'no room': "There's no free place right now. At most four people can play, and nobody new can join a running game. I keep trying.",
    },
  },
  animal: {
    title: 'Choose your animal',
    playAs: (animal: string | null): string => `Play as ${animal ?? '…'}`,
  },
  box: {
    title: (animal: string | null): string => `Your ${animal ?? 'animal'} is in the box`,
    hit: 'Hit the box',
    /** Takes the place of the first text below if the page notices when the phone is shaken. */
    shake: 'Shake your phone three times!',
    left: ['Hit it three times!', 'Two more!', 'Once more!'],
    hereItComes: (animal: string | null): string => `Here comes your ${animal ?? 'animal'}!`,
  },
  /** The TV shows the new character, and each shake changes how it looks. If the page doesn't notice shakes, a tap on the animal does the same. */
  look: {
    shake: (animal: string | null): string => `Shake your phone to give your ${animal ?? 'animal'} another look.`,
    tap: (animal: string | null): string => `Tap your ${animal ?? 'animal'} to give it another look.`,
    change: 'Another look',
    keep: 'I like it',
  },
  waiting: { title: "You're ready", others: 'Now we wait for the others.' },
  start: {
    title: 'Is everybody here?',
    nobodyNew: 'Nobody new can join after the start.',
    sound: 'Sound on! The fox may call you.',
    start: 'Start the game',
  },
  nextGame: { title: 'Off to the next game', everybody: 'It goes on when everybody is ready.' },
  /** If we have no help for a game. */
  seeOnTv: 'Look at the TV to see how it works.',
  lockRotation: 'If your screen turns when you tilt the phone, lock its rotation.',
  skip: { seenEnough: 'Has everybody seen enough? Then you can skip this.', hold: 'Hold to skip' },
  watch: {
    aboutToStart: 'The game is about to start.',
    missing: (animal: string | null): string => `The browser can't do this part of the game yet. Your ${animal ?? 'animal'} has to get by without you.`,
  },
  swipe: 'Swipe!',
  /** What the big button says if we don't know the game. */
  tap: 'Tap',
  tilt: 'Tilt the phone to steer',
  drag: 'Drag your animal to steer',
  launcher: {
    ready: 'Aim and let go',
    waiting: 'Get ready',
    how: 'Put a finger anywhere and move it to where you want to fly.',
  },
  calibrate: {
    title: 'Hold the phone like this',
    middle: (animal: string | null): string => `Keep your ${animal ?? 'animal'} in the middle for a moment. The upper edge of the phone is a bit higher than the lower one.`,
    perfect: 'Perfect!',
    still: "That's how you stand still.",
    finger: 'You steer with a finger',
    noTilt: "This browser doesn't tell me how you tilt the phone. Drag your animal instead.",
  },
  auction: {
    title: 'What do you want?',
    yourBid: 'Your bid',
    money: (count: number): string => `You have ${coins(count)}. Whoever bids the most gets it.`,
    noMoney: "You don't have any coins, but it's yours if nobody else wants it.",
    bid: (count: number): string => `Bid ${coins(count)}`,
    won: "It's yours!",
    lost: 'You get nothing',
  },
  call: { title: 'The fox is calling you', secret: "Don't let the others see your screen.", answer: 'Answer' },
  /** The game is null if it's just the next one. The player's name has an emoji in front of it, and is null if we don't know who it is. */
  mission: {
    title: 'Your secret mission',
    help: (game: string | null, player: string | null): string => `Help ${player ?? 'the other player'} to win ${game ?? 'the next game'}.`,
    hinder: (game: string | null, player: string | null): string => `Make sure that ${player ?? 'the other player'} doesn't win ${game ?? 'the next game'}.`,
    coins: (game: string | null): string => `Get the most coins in ${game ?? 'the next game'}.`,
    third: (game: string | null): string => `Come third in ${game ?? 'the next game'}.`,
    special: (game: string, mission: string): string => `In ${game}: ${mission}`,
    unknown: "It's something special, but I don't know what.",
    reward: 'If you make it, the fox gives you a crown.',
    accept: 'Got it',
  },
  /** For no crown, one and two. */
  crowns: ['You get nothing', 'You get a crown!', 'You get both crowns!'],
  /** The number of seconds follows, in a line of its own. */
  countdown: { title: "You're out", sabotageIn: 'You can sabotage the others in' },
  sabotage: 'Who gets it?',
  give: {
    title: 'Who gets this part?',
    what: 'Look at the TV to see what it is.',
    you: 'You',
    giveAway: 'Give it away',
    giveTo: (player: string): string => `Give it to ${player}`,
    keep: 'Keep it',
  },
  trap: {
    title: { bomb: 'Hide a bomb', spring: 'Hide a spring' },
    where: "Tap where you want it. Don't let the others see it.",
    spot: (row: number, column: number): string => `Row ${row}, column ${column}`,
    hide: 'Hide it here',
  },
  finish: { places: ["You're first!", "You're second!", "You're third", "You're fourth"], other: "You've made it!" },
  round: { won: 'You made it!', lost: 'You lost this round' },
  game: { won: 'You win!', bow: 'Take a bow.', lost: 'Not this time', winner: 'The TV shows who has won.' },

  // The page on the relay's own screen. The whole room reads it.
  laptop: {
    tab: "Who's in?",
    states: {
      joining: 'Is joining',
      animal: 'Is choosing an animal',
      box: 'Still has to open the box',
      look: 'Is choosing a look',
      ready: 'Is ready to start',
      in: 'In the game',
      away: 'The phone is away. I keep the seat for a minute.',
      out: 'Out of the game. The phone can still come back.',
      'no answer': "The console doesn't answer.",
      lost: 'Has lost the console. I keep trying.',
      'no room': "There's no free place in the game. I keep trying.",
    },
    demo: 'This is a demo without a real console, so the TV shows nothing.',
    recorded: 'This party is being recorded, with names and photos.',
    waiting: 'Waiting for Frantics',
    noAnswer: (address: string): string => `The console at ${address} doesn't answer yet. Is it on, and is Frantics open? The QR code comes as soon as the game answers.`,
    looking: "I'm looking for the console in your network. Open Frantics on it, and the QR code comes by itself. If it doesn't, the terminal says what helps.",
    starting: 'The demo is just starting.',
    code: 'The QR code for the phones',
    scan: 'Scan this with your phone',
    sameWifi: 'It has to be in the same Wi-Fi as this computer.',
    typeAddress: (address: string): string => `You can also type the address: ${address}`,
    moved: 'This computer has a new address. If your phone has lost the connection, scan this new code.',
    nobody: 'Nobody is in yet.',
    stopped: 'The relay has stopped',
    startAgain: 'Start it again in the terminal. Then this page comes back by itself.',
  },
};

export type Texts = typeof en;
