// What each screen looks like. Its words come from web/texts/. A button says in its attribute "data-send" which message it sends to the
// relay, or in "data-hold" if the player has to hold it.

import { fitsTrap, type FromPhone, type Runner, type Screen, type Spot, type Tilt, type View } from '../relay/messages.ts';
import { emoji, face, picture, text, title } from './common.ts';
import { piece, type Piece } from './pieces.ts';
import type { Texts } from './texts/en.ts';

const ITEMS: Readonly<Record<string, string>> = {
  Freeze: '❄️', Moonshine: '🍾', Rocket: '🧨', 'Homing missile': '🚀', Earthquake: '🌋', 'Coin magnet': '🧲', Anvil: '🔨', 'Fuse cutter': '✂️', 'Quick parachute': '🪂',
  'Double score': '✌️', Crown: '👑', 'Two crowns': '👑', 'Dynamite magnet': '🧲', 'Baseball bat': '🏏', Dynamite: '🧨', 'Tinfoil hat': '🎩', 'Speed-up': '⚡', 'Shrink ray': '🔬',
  'Power stomp': '🥾', 'Big stomp': '🥾', Goalkeeper: '🧤', Dash: '💨', 'Tractor wheel': '🚜', 'Hover chair': '💺', 'Spring chair': '💺', 'Speed skates': '⛸️', 'Extra bomb': '💣',
  'Stomp skates': '⛸️', Lance: '🔱', Jetpack: '🚀', Mine: '💣', 'Bouncy ball': '🏀', 'Rocket finger': '👆', Chair: '🪑', 'Bike gun': '🔫', 'Freeze ray': '❄️', Banana: '🍌',
  'Fast unicycle': '🛞', 'Extra doughnut': '🍩', 'Super lance': '🔱',
};
/** What the big button does. */
const BUTTONS: Readonly<Record<string, string>> = {
  'Kings of the Hill': '🏏', 'Heavy Metal': '🥾', 'Dough Knights': '🔱', 'Jetpack Nut Job': '🚀', 'Big-Top Hoppity Hop': '⬇️', 'Icicle Pickle': '⬆️', ParaChuChu: '🪂',
  'Bomb Slingers': '💣', 'Thrust Issues': '🚀', 'Tour de Frantics': '🚲', 'Hot-Rod Heroes': '🏎️', 'Pass the Bomb': '💣', "Backstabbers' Dilemma": '🤝', 'Chair Riots': '🪑',
};
const TRAPS = { bomb: '💣', spring: '🌀' } as const;
const CROWNS = ['🤷', '👑', '👑👑'] as const;
const PLACES = ['🥇', '🥈', '🥉'] as const;

/** What the page knows by itself. */
export interface Local {
  /** Everything that it says, in the player's language. */
  readonly texts: Texts;
  /** Seconds since this screen came up. */
  readonly since: number;
  /** How often the player has shaken the phone, or tapped instead. */
  readonly shakes: number;
  /** What the player has chosen, by its place in the list or on the map. In an auction, the player also says for how much. */
  readonly item: number | null;
  readonly coins: number;
  /** The page notices when the phone is shaken. */
  readonly canShake: boolean;
  /** A finger has to steer, because the browser doesn't tell how the phone is tilted. */
  readonly needsStick: boolean;
  /** The player holds the phone right at the moment. */
  readonly isStill: boolean;
  /** They have done it for long enough. */
  readonly isSteady: boolean;
  /** The portrait of a player who has just joined, until the console has an animal for it. */
  readonly portrait: string | null;
  /** What the players look like, by their ID. Computer players are never in it, and a photo can come a moment after its screen. */
  readonly photos: ReadonlyMap<string, string>;
}

/** The TV shows it in a round frame. */
const frame = (portrait: string, { join }: Texts): Piece => piece('img', { class: 'portrait', src: portrait, alt: join.picture });
const button = (content: readonly Piece[], message: FromPhone, attributes: Readonly<Record<string, string | boolean>> = {}): Piece => (
  piece('button', { type: 'button', class: 'main', 'data-send': JSON.stringify(message), ...attributes }, ...content)
);
/** Only chooses something. The big button below says it to the relay. */
const choice = (content: readonly Piece[], number: number, chosen: number | null, attributes: Readonly<Record<string, string>>): Piece => (
  piece('button', { type: 'button', 'data-item': number, 'aria-pressed': String(number === chosen), ...attributes }, ...content)
);
const runner = ({ id, name, animal }: Runner, { photos }: Local): Piece[] => [face(animal, photos.get(id)), piece('span', {}, name)];
const item = (name: string, { itemName }: Texts): Piece[] => [picture(ITEMS[name] ?? '🎁', 'emoji'), piece('span', {}, itemName(name))];
const gameName = (game: string, { games }: Texts): string => games[game]?.name ?? game;
/** Says what the fox wants. */
function describe({ task, game, target }: Extract<Screen, { name: 'mission' }>, texts: Texts): string {
  const { games, mission } = texts;
  const name = game && gameName(game, texts);
  if (task === 'coins' || task === 'third') return mission[task](name);
  if (task !== 'special') return mission[task](name, target && `${emoji(target.animal)} ${target.name}`);
  const special = games[game ?? '']?.mission;
  return name && special ? mission.special(name, special) : mission.unknown;
}
/** The animal follows the tilt, or the finger. web/controls.ts moves it. */
const steer = (tilt: Tilt, animal: string | null, state = ''): Piece => piece('div', { class: `steer ${tilt} ${state}` }, picture(emoji(animal), 'walker'));

type Screens = { readonly [Name in Screen['name']]: (screen: Extract<Screen, { name: Name }>, view: View, local: Local) => readonly Piece[] };

const SCREENS: Screens = {
  // Like the app, this pretends that the face has something to do with the animal.
  connecting: ({ trouble }, _, { portrait, texts }) => (portrait && !trouble ? [
    piece('div', { class: 'scanner' }, frame(portrait, texts)),
    title(texts.connecting.whichAnimal),
    text(texts.connecting.closerLook),
  ] : [picture('📡', 'picture busy'), title(texts.connecting.title), text(trouble ? texts.connecting.trouble[trouble] : texts.connecting.wait)]),

  animal: ({ animals }, _, { texts }) => [
    title(texts.animal.title),
    piece('div', { class: 'animals' }, ...animals.map(({ number, name, state }) => (
      button([picture(emoji(name), 'emoji'), piece('span', {}, texts.animalName(name))], { type: 'animal', animal: number }, { class: `animal ${state}`, disabled: state !== 'free', 'aria-pressed': String(state === 'mine') })
    ))),
    button([texts.animal.playAs(animals.find(({ state }) => state === 'mine')?.name ?? null)], { type: 'confirm' }),
  ],

  // Whoever can't shake the phone taps on the box, and later on the animal.
  box: (_, { animal }, { shakes, canShake, texts: { box, lookAtTv } }) => (shakes < 3 ? [
    title(box.title(animal)),
    button(['📦'], { type: 'shake' }, { class: 'box', 'aria-label': box.hit }),
    text(canShake && shakes === 0 ? box.shake : box.left[shakes]!),
  ] : [picture(emoji(animal)), title(lookAtTv), text(box.hereItComes(animal))]),

  look: (_, { animal }, { canShake, texts: { look, lookAtTv } }) => [
    button([emoji(animal)], { type: 'shake' }, { class: 'box', 'aria-label': look.change }),
    title(lookAtTv),
    text(canShake ? look.shake(animal) : look.tap(animal)),
    button([look.keep], { type: 'keep' }),
  ],

  waiting: (_, { animal }, { texts: { waiting } }) => [picture(emoji(animal)), title(waiting.title), text(waiting.others)],

  start: ({ players }, _, local) => [
    title(local.texts.start.title),
    piece('ul', { class: 'players' }, ...players.map((player) => piece('li', {}, ...runner(player, local)))),
    text(local.texts.start.nobodyNew),
    piece('p', { class: 'small' }, local.texts.start.sound),
    button([local.texts.start.start], { type: 'start' }),
  ],

  ready: ({ game }, { animal, tilt }, { needsStick, texts }) => (game === null ? [
    picture(emoji(animal)),
    title(texts.nextGame.title),
    text(texts.nextGame.everybody),
    button([texts.ready], { type: 'ready' }),
  ] : [
    title(gameName(game, texts)),
    text(texts.games[game]?.help ?? texts.seeOnTv),
    ...(tilt && !needsStick ? [piece('p', { class: 'small' }, texts.lockRotation)] : []),
    button([texts.ready], { type: 'ready' }),
  ]),

  skip: (_, __, { texts: { skip, lookAtTv } }) => [
    picture('📺'),
    title(lookAtTv),
    text(skip.seenEnough),
    piece('button', { type: 'button', class: 'main', 'data-hold': JSON.stringify({ type: 'ready' } satisfies FromPhone) }, skip.hold),
  ],

  watch: ({ game, missing }, { animal }, { texts }) => [
    picture('📺'),
    title(texts.lookAtTv),
    text(missing ? texts.watch.missing(animal) : game ? gameName(game, texts) : texts.watch.aboutToStart),
  ],

  swipe: (_, { animal }, { texts }) => [picture(emoji(animal), 'picture swiper'), text(texts.swipe)],

  play({ game, button: state }, { animal, tilt }, { needsStick, texts }) {
    if (!tilt && !state) return [picture('📺'), title(texts.lookAtTv)]; // the console listens to nothing at the moment
    const { button: action, rule } = texts.games[game ?? ''] ?? {};
    return [
      ...(tilt ? [steer(tilt, animal), text(needsStick ? texts.drag : texts.tilt)] : []),
      ...(rule ? [text(rule)] : []),
      ...(state ? [piece('div', { class: `push ${state}` }, picture(BUTTONS[game ?? ''] ?? '👆'), piece('strong', {}, action ?? texts.tap))] : []),
    ];
  },

  launcher: ({ kind, ready }, { animal }, { texts: { launcher } }) => [
    piece('div', { class: `launcher ${kind} ${ready ? '' : 'waiting'}` }, piece('div', { class: 'arrow' }), picture(emoji(animal), 'walker')),
    title(ready ? launcher.ready : launcher.waiting),
    text(launcher.how),
  ],

  calibrate: ({ tilt }, { animal }, { needsStick, isStill, isSteady, texts: { calibrate } }) => [
    title(needsStick ? calibrate.finger : isSteady ? calibrate.perfect : calibrate.title),
    steer(tilt, animal, isSteady ? 'steady' : isStill ? 'still' : ''),
    text(needsStick ? calibrate.noTilt : isSteady ? calibrate.still : calibrate.middle(animal)),
  ],

  // Even 0 coins can win something, if nobody else wants the same. So the player always has to choose.
  auction: ({ items, money }, _, { item: chosen, coins, texts }) => [
    title(texts.auction.title),
    piece('div', { class: 'items' }, ...items.map((name, i) => choice(item(name, texts), i, chosen, { class: 'item' }))),
    ...(money > 0 ? [piece('input', { type: 'range', id: 'coins', min: 0, max: money, value: coins, 'aria-label': texts.auction.yourBid })] : []),
    text(money > 0 ? texts.auction.money(money) : texts.auction.noMoney),
    button([texts.auction.bid(coins)], { type: 'bid', coins, item: chosen ?? 0 }, { disabled: chosen === null }),
  ],

  call: (_, __, { texts: { call } }) => [
    picture('🦊', 'picture ringing'),
    title(call.title),
    text(call.secret),
    button([call.answer], { type: 'ready' }),
  ],

  mission: (screen, _, { texts }) => [
    picture('🤫'),
    title(texts.mission.title),
    text(describe(screen, texts)),
    text(texts.mission.reward),
    button([texts.mission.accept], { type: 'ready' }),
  ],

  crowns: ({ count }, _, { texts }) => [picture(CROWNS[count]), title(texts.crowns[count]!), text(`${texts.lookAtTv}.`)],

  countdown: ({ seconds }, _, { since, texts: { countdown } }) => [
    picture('💥'),
    title(countdown.title),
    text(countdown.sabotageIn),
    piece('p', { class: 'number' }, String(Math.max(1, Math.ceil(seconds - since)))),
  ],

  sabotage: ({ weapon, runners }, _, local) => [
    title(`${ITEMS[weapon] ?? '💣'} ${local.texts.itemName(weapon)}`),
    text(local.texts.sabotage),
    piece('div', { class: 'victims' }, ...runners.map((victim) => button(runner(victim, local), { type: 'sabotage', victim: victim.id }))),
  ],

  give({ runners, me }, _, local) {
    const { item: chosen, texts: { give } } = local;
    const target = runners[chosen ?? -1];
    return [
      title(give.title),
      text(give.what),
      piece('div', { class: 'items' }, ...runners.map((friend, i) => (
        choice(runner(friend.id === me ? { ...friend, name: give.you } : friend, local), i, chosen, { class: 'item', 'data-send': JSON.stringify({ type: 'give', to: friend.id, sure: false } satisfies FromPhone) })
      ))),
      button([target?.id === me ? give.keep : target ? give.giveTo(target.name) : give.giveAway], { type: 'give', to: target?.id ?? '', sure: true }, { disabled: !target }),
    ];
  },

  trap({ kind, map, rows }, _, { item: chosen, texts: { trap } }) {
    const width = rows[0]!.length;
    const columns = [...rows[0]!.keys()].filter((column) => rows.some((row) => fitsTrap(row[column]))); // at the sides, there may be nothing but walls
    const things: Readonly<Partial<Record<Spot, string>>> = map === 'field' ? { goal: '🍜', spikes: '▲', start: '🐾' } : {};
    const spot = (what: Spot, row: number, column: number): Piece => {
      const number = row * width + column;
      if (fitsTrap(what)) return choice(number === chosen ? [TRAPS[kind]] : [], number, chosen, { class: `spot ${what}`, 'aria-label': trap.spot(row + 1, columns.indexOf(column) + 1) });
      return piece('div', { class: `spot ${what}` }, ...(things[what] ? [things[what]] : []));
    };
    return [
      title(trap.title[kind]),
      piece('div', { class: `map ${map}` }, ...rows.map((spots, row) => piece('div', { class: 'row' }, ...columns.map((column) => spot(spots[column]!, row, column))))),
      text(trap.where),
      button([trap.hide], { type: 'trap', row: Math.floor((chosen ?? 0) / width), column: (chosen ?? 0) % width }, { disabled: chosen === null }),
    ];
  },

  finish: ({ place }, _, { texts: { finish, lookAtTv } }) => [picture(PLACES[place - 1] ?? '🏁'), title(finish.places[place - 1] ?? finish.other), text(`${lookAtTv}.`)],

  result: ({ of, won }, { animal }, { texts: { game, auction, round, lookAtTv } }) => (of === 'game'
    ? [picture(won ? '🏆' : emoji(animal)), title(won ? game.won : game.lost), text(won ? game.bow : game.winner)]
    : of === 'auction' ? [picture(won ? '🎁' : '🤷'), title(won ? auction.won : auction.lost), text(`${lookAtTv}.`)]
      : [picture(won ? emoji(animal) : '🩹'), title(won ? round.won : round.lost), text(`${lookAtTv}.`)]),
};

export function showScreen(view: View, local: Local): readonly Piece[] {
  const show = SCREENS[view.screen.name] as (screen: Screen, view: View, local: Local) => readonly Piece[];
  return [...show(view.screen, view, local), ...(view.paused ? [piece('p', { class: 'paused' }, local.texts.paused)] : [])];
}

export function showHeader({ animal, name, coins }: View, leaving: boolean, hasSound: boolean, texts: Texts): readonly Piece[] {
  return [
    picture(emoji(animal), 'emoji'),
    piece('strong', {}, name),
    piece('span', { class: 'coins', 'aria-label': texts.coins(coins) }, String(coins)),
    piece('button', { type: 'button', id: 'sound', 'aria-label': hasSound ? texts.soundOff : texts.soundOn }, hasSound ? '🔊' : '🔇'),
    piece('button', { type: 'button', id: 'leave' }, leaving ? texts.reallyLeave : texts.leave),
  ];
}

/** What went wrong with the photo or the name. */
export type Problem = keyof Texts['join']['problems'];

/** The first screen, before the player has a seat. The portrait is a photo, or a drawing if there's no camera. It's missing until the player has taken the photo. */
export function showJoin(name: string, portrait: string | null, hasCamera: boolean, problem: Problem | null, texts: Texts): readonly Piece[] {
  const { join, disclaimer } = texts;
  return [
    title(join.title),
    piece('form', { id: 'join' },
      // People tap on the picture as well as on the words below it.
      piece('button', { type: 'button', id: hasCamera ? 'camera' : 'face', class: 'look' },
        portrait ? frame(portrait, texts) : picture('🤳', 'portrait'),
        piece('span', {}, hasCamera ? `📷 ${portrait ? join.newPhoto : join.takePhoto}` : `🎨 ${join.otherFace}`)),
      piece('p', { class: 'small' }, !hasCamera ? join.noCamera : portrait ? join.thisIsYou : join.forTheTv),
      piece('input', { type: 'file', id: 'file', accept: 'image/*', capture: 'user', hidden: true }), // opens the phone's own camera app
      piece('label', { for: 'name' }, join.name),
      piece('input', { id: 'name', maxlength: 16, value: name, autocomplete: 'off', autocorrect: 'off', autocapitalize: 'words', spellcheck: 'false', enterkeyhint: 'go' }),
      piece('p', { class: 'problem', role: 'alert' }, problem ? join.problems[problem] : ''),
      piece('button', { class: 'main' }, join.join)),
    piece('p', { class: 'small' }, disclaimer),
  ];
}

/** What the camera sees, as soon as it's on. */
export function showCamera(isOn: boolean, { camera }: Texts): readonly Piece[] {
  return [
    title(camera.title),
    piece('video', { class: 'portrait', autoplay: true, muted: true, playsinline: true, 'aria-label': camera.video }),
    text(camera.face),
    piece('button', { type: 'button', class: 'main', id: 'take', disabled: !isOn }, camera.take),
    piece('button', { type: 'button', class: 'minor', id: 'back' }, camera.back),
    piece('p', { class: 'small' }, camera.privacy),
  ];
}

/** Somebody has opened the page without the QR code. */
export function showUninvited({ uninvited, disclaimer }: Texts): readonly Piece[] {
  return [picture('📷'), title(uninvited.title), text(uninvited.where), piece('p', { class: 'small' }, disclaimer)];
}

/** Page and relay are from different versions of this project. */
export function showOutdated({ outdated }: Texts): readonly Piece[] {
  return [picture('🧩'), title(outdated.title), text(outdated.reload), text(outdated.replace)];
}

export function showElsewhere({ elsewhere }: Texts): readonly Piece[] {
  return [picture('👯'), title(elsewhere.title), piece('button', { type: 'button', class: 'main', id: 'here' }, elsewhere.here)];
}
