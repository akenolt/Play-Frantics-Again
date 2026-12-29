// All players of the relay. Each phone has a key, and with it, it always gets its own seat back.

import { readFromPhone, readPhoto } from './checks.ts';
import { ClockDifference } from './latency.ts';
import { cleanName, type FromPhone, type Screen, type ToPhone } from './messages.ts';
import { playerId } from './player-id.ts';
import { type Action, type OpenLink, type Progress, Seat, type SharedSetup } from './seat.ts';

/** A page that is connected to the relay. */
export interface Phone { send(message: ToPhone): void; close(): void }

/** Something that a player did at a certain moment, and how long it took from there to the network cable. */
export interface Input { readonly player: string; readonly kind: 'swipe' | 'button' | 'shot'; readonly time: number; readonly latency: number | null }

/** What the whole room may know about a player. What's on their phone during a game isn't part of it, because the fox's missions are secret. */
export interface Guest {
  readonly name: string;
  readonly animal: string | null;
  /** A JPG file in Base64. */
  readonly photo: string;
  /** Without the phone, a player is `away` first and then `out` of the game. */
  readonly state: Progress | 'away' | 'out';
}

export interface RoomOptions {
  readonly open: OpenLink;
  readonly log?: (text: string) => void;
  /** Comes for each input that has just gone out to the console. */
  readonly onInput?: (input: Input) => void;
  readonly random?: () => number;
}

interface Player {
  readonly seat: Seat;
  clock: ClockDifference;
  phone: Phone | null;
  /** Since when the phone is away. */
  away: number;
  /** What the phone shows, as text. */
  shown: string;
  /** The photos that the phone has, by the ID of the player on them. */
  photos: Map<string, Uint8Array>;
  nextPing: number;
  /** When the phone last answered a ping. */
  heard: number;
  /** How many messages it may still send at the moment. */
  allowance: number;
}

// All times are in milliseconds.
/** After this long without the phone, the player leaves the game, so that the others don't have to wait. The seat remains. */
const PATIENCE = 60_000;
const PING = 1000;
/** A phone that doesn't answer pings for this long is away. */
const SILENCE = 5000;
/** The console takes four players. A few more seats don't hurt, for example if somebody joins again from another browser. */
const MOST_SEATS = 8;
/** The page sends its tilt ten times per second, and a finger at the launcher 30 times. Nobody taps so fast that it adds up to more than this. */
const [MOST_AT_ONCE, MOST_PER_SECOND] = [200, 80];
/** The page also sends these while the phone lies on the table. */
const BY_ITSELF: readonly FromPhone['type'][] = ['back', 'pong', 'tilt', 'steady'];

export class Room {
  readonly #options: RoomOptions;
  readonly #players = new Map<string, Player>();
  readonly #setup: SharedSetup = { number: 0 };
  #last = 0;
  #used = 0;

  constructor(options: RoomOptions) {
    this.#options = options;
  }

  /** When somebody last touched a phone. */
  get used(): number {
    return this.#used;
  }

  /** All players, in the order in which they came. */
  get guests(): readonly Guest[] {
    return [...this.#players.values()].map(({ seat, phone, away }) => {
      const { name, animal } = seat.view;
      const state = phone ? seat.progress : away === Infinity ? 'out' : 'away';
      return { name, animal, photo: Buffer.from(seat.photo).toString('base64'), state };
    });
  }

  /** Takes a text from a phone. The first one must say who it is. Hangs up if the phone sends nonsense. */
  receive(phone: Phone, text: string, now: number): void {
    const message = readFromPhone(text);
    if (!message) return phone.close();
    if (!BY_ITSELF.includes(message.type)) this.#used = now;
    const player = [...this.#players.values()].find((other) => other.phone === phone);
    if (message.type === 'join' || message.type === 'back') {
      if (player) phone.close();
      else if (message.type === 'join') this.#join(phone, message, now);
      else this.#comeBack(phone, message.key, now);
      return;
    }
    if (!player || --player.allowance < 0) return phone.close();
    if (message.type === 'pong') {
      player.heard = now;
      player.clock.add(message.at, message.clock, now);
    } else if (message.type === 'leave') this.#leave(player);
    else this.#act(player, message, now);
  }

  /** The connection to a phone is over. */
  gone(phone: Phone, now: number): void {
    const player = [...this.#players.values()].find((other) => other.phone === phone);
    if (!player) return;
    Object.assign(player, { phone: null, away: now, shown: '' });
    player.seat.letGo(now);
    this.#log(`The phone of ${player.seat.name} is away. I keep the player in the game for a minute.`);
  }

  /** Call this every few milliseconds. */
  tick(now: number): void {
    const passed = now - this.#last;
    this.#last = now;
    for (const player of this.#players.values()) {
      player.allowance = Math.min(MOST_AT_ONCE, player.allowance + passed * MOST_PER_SECOND / 1000);
      if (player.phone && now - player.heard > SILENCE) {
        const { phone } = player;
        this.gone(phone, now);
        phone.close();
      }
      if (!player.phone && now - player.away > PATIENCE) {
        player.away = Infinity;
        player.seat.disconnect();
        this.#log(`${player.seat.name} was away for too long and leaves the game. The seat stays free for them.`);
      }
      player.seat.tick(now);
      if (player.phone && now >= player.nextPing) {
        player.nextPing = now + PING;
        player.phone.send({ type: 'ping', at: now });
      }
      this.#show(player);
    }
  }

  /** Leaves the game with all players. */
  close(): void {
    for (const { seat, phone } of this.#players.values()) {
      seat.disconnect();
      phone?.close();
    }
    this.#players.clear();
  }

  #join(phone: Phone, { key, name, photo }: Extract<FromPhone, { type: 'join' }>, now: number): void {
    const [cleaned, picture] = [cleanName(name), readPhoto(photo)];
    if (!cleaned || !picture) return phone.close();
    const known = this.#players.get(key);
    if (known) { // Only a new character gets the new name and face onto the TV.
      this.#replacePhone(known);
      this.#leave(known);
    }
    this.#makeRoom();
    if (this.#players.size >= MOST_SEATS) return phone.close();
    const player = this.#addPlayer(key, cleaned, picture);
    this.#log(`${player.seat.name} joins.`);
    this.#connect(player, phone, now);
  }

  #comeBack(phone: Phone, key: string, now: number): void {
    const player = this.#players.get(key);
    if (!player) {
      phone.send({ type: 'unknown' });
      return phone.close();
    }
    this.#replacePhone(player);
    this.#log(`${player.seat.name} is back.`);
    this.#connect(player, phone, now);
  }

  /** The seat goes to another tab or browser. */
  #replacePhone(player: Player): void {
    const { phone } = player;
    player.phone = null;
    phone?.send({ type: 'elsewhere' });
    phone?.close();
  }

  #connect(player: Player, phone: Phone, now: number): void {
    Object.assign(player, { phone, clock: new ClockDifference(), shown: '', photos: new Map(), nextPing: now, heard: now, allowance: MOST_AT_ONCE });
    player.seat.connect();
    this.#show(player);
  }

  #addPlayer(key: string, name: string, photo: Uint8Array): Player {
    const { open, random } = this.#options;
    const seat = new Seat({ id: playerId(key), name, photo, open, random, setup: this.#setup, log: (text) => this.#log(text), onHit: () => player.phone?.send({ type: 'hit' }) });
    const player: Player = { seat, clock: new ClockDifference(), phone: null, away: Infinity, shown: '', photos: new Map(), nextPing: 0, heard: 0, allowance: 0 };
    this.#players.set(key, player);
    return player;
  }

  /** Forgets the player who has been away for the longest time, if there are too many. */
  #makeRoom(): void {
    if (this.#players.size < MOST_SEATS) return;
    const [longest] = [...this.#players].filter(([, player]) => !player.phone).toSorted(([, a], [, b]) => a.away - b.away);
    if (!longest) return;
    longest[1].seat.disconnect();
    this.#players.delete(longest[0]);
  }

  #leave(player: Player): void {
    player.seat.disconnect();
    for (const [key, other] of this.#players) if (other === player) this.#players.delete(key);
    this.#log(`${player.seat.name} leaves.`);
    player.phone?.close();
  }

  #act(player: Player, action: Action, now: number): void {
    const done = player.seat.act(action, now);
    const kind = action.type === 'swipe' || action.type === 'button' ? action.type : action.type === 'launch' && action.shoot ? 'shot' : null;
    if (done && kind && 'at' in action) {
      const at = player.clock.toOurs(action.at);
      this.#options.onInput?.({ player: player.seat.name, kind, time: now, latency: at === null ? null : now - at });
    }
    this.#show(player);
  }

  /** Sends the view to the phone if it has changed. */
  #show(player: Player): void {
    if (!player.phone) return;
    const { view } = player.seat;
    const text = JSON.stringify(view);
    if (text !== player.shown) {
      player.shown = text;
      player.phone.send({ type: 'view', view });
    }
    this.#showPhotos(player, player.phone, view.screen);
  }

  /**
   * Sends the photos of the players on the screen, unless the phone has them already. That happens before the first game, when nobody is in
   * a hurry. The console repeats all photos at every level, and they are too big for that.
   */
  #showPhotos({ seat, photos }: Player, phone: Phone, screen: Screen): void {
    const players = 'players' in screen ? screen.players : 'runners' in screen ? screen.runners : [];
    for (const { id } of players) {
      const [photo, known] = [seat.photoOf(id), photos.get(id)];
      if (!photo || (known && Buffer.compare(known, photo) === 0)) continue;
      photos.set(id, photo);
      phone.send({ type: 'photo', id, photo: Buffer.from(photo).toString('base64') });
    }
  }

  #log(text: string): void {
    this.#options.log?.(text);
  }
}
