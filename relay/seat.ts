// One player: their connection to the console, what they do there, and what their phone shows. The connection goes on while the
// phone is away for a moment.

import { ANIMALS } from '../protocol/animals.ts';
import { Connection, SETUPS } from '../protocol/connection.ts';
import { Session, type Values } from '../protocol/session.ts';
import { LEVELS, SHARED_MESSAGES } from '../protocol/tables.ts';
import { isPhoto } from './checks.ts';
import { placeOnFloor } from './floors.ts';
import { fitsTrap, type FromPhone, type Screen, type View } from './messages.ts';
import { animalOf, currentLevel, pickWeapon, screenOf, tiltOf } from './screens.ts';

/** A way to the console and back, over the network or in a test. */
export interface Link { send(packet: Uint8Array): void; close(): void }
export type OpenLink = (receive: (packet: Uint8Array, now: number) => void) => Link;

/** What the seats of one relay share: the setup that this console accepts, by its number in SETUPS. */
export interface SharedSetup { number: number }

export interface SeatOptions {
  /** Identifies the player to the console. */
  readonly id: string;
  readonly name: string;
  readonly photo: Uint8Array;
  readonly open: OpenLink;
  readonly setup: SharedSetup;
  readonly random?: () => number;
  /** The console wants the phone to vibrate. The reason depends on the minigame, see "Vibration" in docs/protocol.md. */
  readonly onHit: () => void;
  readonly log: (text: string) => void;
}

export type Action = Exclude<FromPhone, { type: 'join' | 'back' | 'leave' | 'pong' }>;

/**
 * How far a player has come. After `joining`, they choose an `animal`, open the `box`, choose a `look`, and are `ready` until somebody
 * starts the game. Then all of them are `in` it. The last three are the trouble with the console.
 */
export type Progress = 'joining' | 'animal' | 'box' | 'look' | 'ready' | 'in' | 'no answer' | 'lost' | 'no room';

/** The app's unit for swipes: the width of the screen counts as this much. */
const SCREEN_WIDTH = 1125;
/** The official app makes bigger photos than our page, with up to 11 kB in our tests. */
const LONGEST_FROM_CONSOLE = 20_000; // bytes

// All times are in milliseconds.
const OTHER_SETUP = 1000; // like the app
const NO_ROOM = 10_000;
/** A person needs some time for the photo too. */
const PHOTO = 1000;
/** The console has to unpack the photo before it cares about shakes. */
const FIRST_SHAKE = 1000;
/** The app sends at most four shakes per second. */
const NEXT_SHAKE = 250;
/** So many shakes open the box. */
const SHAKES = 3;
/** So many can wait for their turn. After the box, the look shouldn't go on changing when the player has stopped. */
const mostShakes = ({ name }: Screen): number => (name === 'box' ? SHAKES : name === 'look' ? 1 : 0);
/** What only counts once on a screen, so that a double tap does no harm. If the console doesn't react, the player can try again after a while. */
const ONCE: readonly Action['type'][] = ['start', 'ready', 'sabotage', 'launch', 'bid', 'give', 'trap'];
const TRY_AGAIN = 2000;
/** After answering the fox's call, the player first has to see what it's about. And after skipping something, more to skip may come. */
const FIRST_LOOK = 500;
/** If the phone's tilt doesn't come for this long, the animal should stand still instead of walking on. */
const TILT_LOST = 500;

interface CurrentScreen { readonly screen: string | null; readonly weapon: number | null; readonly over: number; readonly answered: boolean }
const NO_SCREEN: CurrentScreen = { screen: null, weapon: null, over: Infinity, answered: false };
/** `shakes` are those that still wait, and `sent` are those that the console has got. */
const NEW_AVATAR = { photoDue: Infinity, photoTaken: false, confirmed: false, shakes: 0, sent: 0, nextShake: Infinity, keepsLook: false };

/** Aiming, or pointing at somebody, doesn't decide anything yet. */
function decides(action: Action): boolean {
  return action.type === 'launch' ? action.shoot : action.type === 'give' ? action.sure : ONCE.includes(action.type);
}

/** The console wouldn't understand another level's messages. */
function knows(level: string, message: string): boolean {
  return SHARED_MESSAGES.includes(message) || LEVELS.find(({ name }) => name === level)?.messages.includes(message) === true;
}

export class Seat {
  readonly name: string;
  readonly #options: SeatOptions;
  #line: { readonly link: Link; readonly connection: Connection; readonly session: Session; readonly setup: number } | null = null;
  /** False if the player isn't supposed to be in the game. */
  #wanted = true;
  #nextTry = -Infinity;
  #refusedSetups = 0;
  #trouble: Extract<Screen, { name: 'connecting' }>['trouble'] = null;
  /** What the player has done on the avatar screen since it was loaded. */
  #avatar = { load: 0, ...NEW_AVATAR };
  /** When the player can repeat one of the actions that count once. */
  #again = -Infinity;
  /** The console's current screen, which sabotage the player can use there, when its countdown is over, and if the player has answered the call. */
  #current = NO_SCREEN;
  /** The level in which the player holds the big button. */
  #held: string | null = null;
  /** When the phone last said how it's tilted. */
  #tilted = -Infinity;

  constructor(options: SeatOptions) {
    this.#options = options;
    this.name = options.name;
  }

  /** Joins the game again after `disconnect`. */
  connect(): void {
    this.#wanted = true;
  }

  /** Leaves the game. The console keeps the player's seat. */
  disconnect(): void {
    this.#wanted = false;
    this.#hangUp();
    this.#trouble = null;
  }

  /** Call this every few milliseconds. */
  tick(now: number): void {
    if (!this.#line) {
      if (this.#wanted && now >= this.#nextTry) this.#connect(now);
      return;
    }
    const { connection, session } = this.#line;
    connection.tick(now);
    if (connection.state === 'closed') return this.#lost(now);
    if (connection.state === 'connecting') return;
    session.tick(now);
    this.#makeAvatar(session, now);
    this.#follow(session, now);
    if (tiltOf(session) && now - this.#tilted > TILT_LOST) this.letGo(now);
  }

  /** Does what the player wants. Returns false if that isn't possible on the current screen. */
  act(action: Action, now: number): boolean {
    const { screen } = this;
    if (!this.#line || screen.name === 'connecting' || (ONCE.includes(action.type) && now < this.#again)) return false;
    if (!this.#perform(action, screen, this.#line.session, now)) return false;
    if (decides(action)) this.#again = now + (screen.name === 'call' || screen.name === 'skip' ? FIRST_LOOK : TRY_AGAIN);
    return true;
  }

  #perform(action: Action, screen: Screen, session: Session, now: number): boolean {
    const level = currentLevel(session)!;
    const send = (name: string, values: Values = {}): boolean => {
      if (!knows(level, name)) return false;
      session.send(level, name, values, now);
      return true;
    };
    switch (action.type) {
      case 'animal': return screen.name === 'animal' && send('PickAnimal', { animal: action.animal });
      case 'confirm':
        if (screen.name !== 'animal') return false;
        Object.assign(this.#avatar, { confirmed: true, nextShake: now + FIRST_SHAKE });
        return send('PhotoAndName', { photo: this.#options.photo, name: this.name });
      case 'shake':
        if (mostShakes(screen) === 0) return false;
        this.#avatar.shakes++;
        return true;
      case 'keep':
        if (screen.name !== 'look') return false;
        this.#avatar.keepsLook = true;
        return true;
      case 'start': return screen.name === 'start' && send('StartGame');
      case 'ready':
        if (screen.name === 'call') {
          this.#current = { ...this.#current, answered: true };
          return send('CallAnswered') && send('FoxStarted');
        }
        if (screen.name === 'mission') return send('FoxFinished') && send('MissionRead');
        if (screen.name === 'skip') return send('SkipButton');
        return screen.name === 'ready' && send(level === 'Walk' ? 'WalkOn' : 'ReadyButton');
      case 'swipe': return screen.name === 'swipe' && send('Swipe', { movement: { x: action.x * SCREEN_WIDTH, y: action.y * SCREEN_WIDTH } });
      case 'tilt':
        if (!tiltOf(session)) return false;
        this.#sendTilt(session, action, now);
        return true;
      case 'steady': return screen.name === 'calibrate' && send('HeldSteady', { button: 0 });
      case 'button': {
        const isHeld = this.#held !== null;
        if (screen.name !== 'play' || (screen.button !== 'free' && (action.down || !isHeld))) return false;
        if (action.down === isHeld) this.#turnButton(session, level, !action.down, now); // what came between the two got lost
        this.#turnButton(session, level, action.down, now);
        return true;
      }
      case 'launch': {
        if (screen.name !== 'launcher' || !screen.ready) return false;
        const { x, y, shoot } = action;
        // The game shoots a chair away from the pull, so the pull has to point away from where the player wants to go.
        return send('Launcher', { pull: screen.kind === 'chair' ? { x: 0 - x, y: 0 - y } : { x, y }, shoot });
      }
      case 'bid':
        return screen.name === 'auction' && action.item < screen.items.length && action.coins <= screen.money && send('Bid', { coins: action.coins, item: action.item });
      case 'sabotage':
        return screen.name === 'sabotage' && screen.runners.some((runner) => runner.id === action.victim)
          && send('Sabotage', { victim: action.victim, weapon: this.#current.weapon! });
      case 'give':
        return screen.name === 'give' && screen.runners.some((runner) => runner.id === action.to)
          && send('GivePart', { to: action.to, sure: action.sure });
      case 'trap': {
        if (screen.name !== 'trap' || !fitsTrap(screen.rows[action.row]?.[action.column])) return false;
        const { round, nextTrap } = session.state(level);
        if (screen.map === 'floor') return send('MapTap', { place: placeOnFloor(round as number, action) });
        return send('HideTrap', { x: action.column, y: screen.rows.length - 1 - action.row, kind: nextTrap! }); // the game counts from the start
      }
    }
  }

  get screen(): Screen {
    if (this.#line?.connection.state !== 'connected' || this.#line.session.levels.length === 0) return { name: 'connecting', trouble: this.#trouble };
    const [{ confirmed, sent, keepsLook }, { weapon, answered }] = [this.#avatar, this.#current];
    return screenOf(this.#line.session, { name: this.name, confirmed, opened: sent >= SHAKES, keepsLook, weapon, answered });
  }

  get progress(): Progress {
    const { screen } = this;
    if (screen.name === 'connecting') return screen.trouble ?? 'joining';
    if (screen.name === 'animal' || screen.name === 'box' || screen.name === 'look') return screen.name;
    if (screen.name === 'waiting') return currentLevel(this.#line!.session) === 'Cust' ? 'ready' : 'in'; // also comes after a bid
    return screen.name === 'start' ? 'ready' : 'in';
  }

  get view(): View {
    const session = this.#line?.session;
    const animal = session ? animalOf(session) : null;
    const coins = session?.state(currentLevel(session) ?? '').coins ?? 0;
    return {
      screen: this.screen, name: this.name, animal: animal === null ? null : ANIMALS[animal] ?? null, coins: coins as number, paused: session?.paused ?? false,
      tilt: session ? tiltOf(session) : null,
    };
  }

  get photo(): Uint8Array {
    return this.#options.photo;
  }

  /** What a player looks like, if we know it. All computer players have the same picture, so it would only make them harder to tell apart. */
  photoOf(id: string): Uint8Array | null {
    if (id === this.#options.id) return this.photo; // the console doesn't send it back before the first game
    const { photo, isComputer } = this.#line?.session.players.get(id) ?? {};
    return !isComputer && photo instanceof Uint8Array && isPhoto(photo, LONGEST_FROM_CONSOLE) ? photo : null;
  }

  /** The phone is out of reach. The animal shouldn't go on with the last thing it heard. */
  letGo(now: number): void {
    if (this.#line?.connection.state !== 'connected') return;
    const { session } = this.#line;
    if (this.#held) this.#turnButton(session, this.#held, false, now);
    if (tiltOf(session)) this.#sendTilt(session, { x: 0, y: 0, upsideDown: false }, now);
  }

  #sendTilt(session: Session, { x, y, upsideDown }: { readonly x: number; readonly y: number; readonly upsideDown: boolean }, now: number): void {
    this.#tilted = now;
    session.update(currentLevel(session)!, 'Tilt', { x, y, upsideDown });
  }

  /** Some levels only want to know when the button goes down. */
  #turnButton(session: Session, level: string, down: boolean, now: number): void {
    this.#held = down ? level : null;
    const name = down ? 'Press' : 'Release';
    if (knows(level, name)) session.send(level, name, { button: 0 }, now);
  }

  #connect(now: number): void {
    const { id, open, setup: { number: setup } } = this.#options;
    const link = open((packet, time) => this.#receive(link, packet, time));
    const connection = new Connection({ setup: SETUPS[setup]!, transmit: (packet) => link.send(packet) });
    const session = new Session(connection, id);
    this.#line = { link, connection, session, setup };
    this.#avatar.load = -1;
    this.#current = NO_SCREEN;
    this.#held = null;
    session.introduce(now);
    connection.tick(now);
  }

  #receive(link: Link, packet: Uint8Array, now: number): void {
    if (this.#line?.link !== link) return; // too late, from a connection that we have given up
    const { connection, session } = this.#line;
    const { messages, problems } = connection.receive(packet, now);
    for (const problem of problems) this.#options.log(`I can't read a packet for ${this.name}: ${problem}`);
    for (const message of messages) {
      session.receive(message, now);
      if (message.name === 'Buzz') this.#options.onHit();
    }
    if (connection.state === 'closed') return this.#lost(now);
    if (session.players.size > 0) {
      this.#trouble = null;
      this.#refusedSetups = 0;
    }
    this.#follow(session, now);
  }

  /** The connection is over. This decides when to try again, and how. */
  #lost(now: number): void {
    const { connection, session, setup } = this.#line!;
    const { by, reason } = connection.ending!;
    const wasIn = session.players.size > 0;
    this.#hangUp();
    this.#nextTry = now;
    if (reason === 'CRCMismatch') {
      this.#options.setup.number = (setup + 1) % SETUPS.length; // counts from our own one, because another seat may have changed it already
      this.#refusedSetups++;
      this.#nextTry = now + (this.#refusedSetups < SETUPS.length ? OTHER_SETUP : NO_ROOM);
      return;
    }
    const trouble = wasIn ? 'lost' : by === 'console' ? 'no room' : 'no answer';
    if (trouble !== 'no answer' && by === 'console') this.#nextTry = now + NO_ROOM;
    if (trouble !== this.#trouble) {
      this.#options.log(trouble === 'lost' ? `${this.name} has lost the connection to the console (${reason}). I try again.`
        : trouble === 'no room' ? `The console turns ${this.name} away. Are there four players already, or is a game running? I keep trying.`
          : "The console doesn't answer. Is Frantics open? Is the address right? I keep trying.");
    }
    this.#trouble = trouble;
  }

  #hangUp(): void {
    this.#line?.connection.leave();
    this.#line?.link.close();
    this.#line = null;
  }

  /** On the avatar screen, the relay does what doesn't need the player: it takes the photo, and passes on the shakes one by one. */
  #makeAvatar(session: Session, now: number): void {
    if (currentLevel(session) !== 'Cust') return;
    const avatar = this.#avatar;
    if (avatar.load !== session.loads) Object.assign(avatar, NEW_AVATAR, { load: session.loads });
    avatar.shakes = Math.min(avatar.shakes, mostShakes(this.screen));
    if (avatar.shakes > 0 && now >= avatar.nextShake) {
      avatar.shakes--;
      avatar.sent++;
      avatar.nextShake = now + NEXT_SHAKE;
      session.send('Cust', 'Shake', {}, now);
    }
    if (session.screen('Cust') !== 'MAKE_CHARACTER') return;
    if (avatar.photoDue === Infinity) {
      avatar.photoDue = now + PHOTO;
      avatar.photoTaken = session.state('Cust').isDone === true; // the console still has the one from the last game
    }
    if (!avatar.photoTaken && now >= avatar.photoDue) {
      avatar.photoTaken = true;
      session.send('Cust', 'PhotoReady', {}, now);
    }
  }

  /**
   * Gets ready for each new screen of the console. While a countdown is on the screen, this also tells the console when it's over.
   * Afterwards, that would confuse the console.
   */
  #follow(session: Session, now: number): void {
    const level = currentLevel(session);
    const screen = level && session.screen(level);
    if (screen !== this.#current.screen) {
      const seconds = level && screen === 'SABOTAGE_PAUSE' ? session.state(level).sabotagePause as number : Infinity;
      this.#current = { screen, weapon: screen === 'OUT' ? pickWeapon(level, this.#options.random ?? Math.random) : null, over: now + seconds * 1000, answered: false };
      this.#again = -Infinity;
      if (this.#held) this.#turnButton(session, this.#held, false, now);
    } else if (now >= this.#current.over) {
      this.#current = { ...this.#current, over: Infinity };
      session.send(level!, 'CountdownOver', {}, now);
    }
  }
}
