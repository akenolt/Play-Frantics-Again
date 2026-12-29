// What every player has to do in the background, whatever their screen shows: introduce themself, confirm each new level,
// and remember what the console says. See "Joining" and "State messages" in docs/protocol.md.

import type { Connection } from './connection.ts';
import { encodeMessage, type GameMessage, messageType, screenName } from './messages.ts';
import type { Scene, Value } from './values.ts';

/** The iPhone app introduces itself with these values. */
const PRODUCT = 'MobilesV2';
const BUILD = 22241;
/** The app needs 0.2 to 0.7 seconds to load a level. */
const LOADING = 400;

export type Values = Readonly<Record<string, Value>>;

export class Session {
  readonly playerId: string;
  /** What the console last said about each player, by their ID. */
  readonly players = new Map<string, Values>();
  /** The names of the loaded levels. The last one is on top. */
  levels: readonly string[] = [];
  paused = false;
  /** How often the console has asked for levels. Whoever keeps something about a level can tell by this when it starts anew. */
  loads = 0;
  readonly #connection: Connection;
  readonly #states = new Map<string, { values: Values; screen: string | null }>();
  #loading: { readonly levels: readonly string[]; readonly until: number } | null = null;

  /** The ID identifies the player. With the same one, a player gets their seat back. */
  constructor(connection: Connection, playerId: string) {
    this.#connection = connection;
    this.playerId = playerId;
  }

  /** Call this once. The messages wait until the connection is ready. */
  introduce(now: number): void {
    this.#connection.send([
      encodeMessage(messageType('Ready', null)),
      encodeMessage(messageType('Hello', null), { id: this.playerId, product: PRODUCT, build: BUILD }),
    ], now);
  }

  send(level: string, name: string, values: Values, now: number): void {
    this.#connection.send([encodeMessage(messageType(name, level), values)], now);
  }

  /** Sends a value that the next one replaces anyway. The app sends its tilt like this. */
  update(level: string, name: string, values: Values): void {
    this.#connection.sendUpdate(encodeMessage(messageType(name, level), values));
  }

  /** Pass in every message that the connection returns. */
  receive({ name, level, values }: GameMessage, now: number): void {
    if (name === 'SceneList') {
      const scenes = values.scenes as readonly Scene[];
      this.loads++;
      this.#loading = { levels: scenes.map((scene) => scene.name), until: now + LOADING };
      for (const scene of scenes) if (scene.isLoading) this.#states.delete(scene.name); // what we know is from the last time
    } else if (name === 'PlayerCard') {
      this.players.set(values.id as string, values);
    } else if (name === 'Pause') {
      this.paused = values.isPaused as boolean;
    } else if (name === 'State' && level) {
      const last = this.#states.get(level.name);
      if (!last && !values.isFull) return; // changes mean nothing without the full state before them
      const all = values.isFull || !last ? values : { ...last.values, ...values };
      this.#states.set(level.name, { values: all, screen: typeof all.screen === 'number' ? screenName(level, all.screen) : null });
    }
  }

  tick(now: number): void {
    if (!this.#loading || now < this.#loading.until) return;
    this.levels = this.#loading.levels;
    this.#loading = null;
    this.#connection.send([encodeMessage(messageType('ScenesLoaded', null), { scenes: this.levels })], now);
  }

  /** All values of a level's state, as far as the console has sent them. */
  state(level: string): Values {
    return this.#states.get(level)?.values ?? {};
  }

  /** The name of the screen that the console wants to see in this level. */
  screen(level: string): string | null {
    return this.#states.get(level)?.screen ?? null;
  }
}
