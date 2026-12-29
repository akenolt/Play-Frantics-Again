// Lets a scripted player join the fake console over a simulated network and in simulated time.

import { readFileSync } from 'node:fs';
import { Connection, SETUPS } from '../protocol/connection.ts';
import { decodeRecording } from '../protocol/recording.ts';
import { GAME_PORT } from '../protocol/transport.ts';
import { Session } from '../protocol/session.ts';
import { ScriptedPlayer } from '../tools/scripted-player.mjs';
import { recorded } from './build.mjs';
import { FakeConsole } from './fake-console.mjs';

export const PHOTO = new Uint8Array(readFileSync(new URL('../tools/robot.jpg', import.meta.url)));
const STEP = 5;

/** Random numbers that are the same in every run (mulberry32). */
export function randomNumbers(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export class Simulation {
  now = 1000;
  /** While true, the network loses everything. */
  offline = false;
  #random;
  #network;
  #underway = [];
  #players = [];

  /**
   * `loss` and `repeats` are shares of all packets. `delay` is the shortest and longest time for one way, in milliseconds. The
   * other options go to the fake console.
   */
  constructor({ seed = 1, loss = 0, repeats = 0, delay = [2, 2], ...options } = {}) {
    this.#random = randomNumbers(seed);
    this.#network = { loss, repeats, delay };
    this.console = new FakeConsole({ random: this.#random, ...options, transmit: (packet, port) => {
      this.#carry(packet, (bytes) => this.#players.find((p) => p.port === port)?.receive(bytes));
    } });
  }

  /** Adds a player with a new port. `traffic` lists the player's packets before the network loses any, and those that arrive. */
  join({ playerId, name = 'ROBOT', animal, photo = PHOTO, setup = SETUPS[1], ids } = {}) {
    const player = { port: 50000 + this.#players.length, traffic: [], problems: [] };
    const connection = new Connection({ setup, ids: ids ?? { session: 1 + this.#players.length, packet: 65500 }, transmit: (packet) => {
      player.traffic.push({ now: this.now, from: 'player', bytes: packet });
      this.#carry(packet, (bytes) => this.console.receive(bytes, player.port, this.now));
    } });
    const session = new Session(connection, playerId);
    const script = new ScriptedPlayer({ session, name, photo, animal, log() {} });
    session.introduce(this.now);
    player.receive = (bytes) => {
      player.traffic.push({ now: this.now, from: 'console', bytes });
      const { messages, problems } = connection.receive(bytes, this.now);
      for (const message of messages) session.receive(message, this.now);
      player.problems.push(...problems);
    };
    player.tick = () => {
      connection.tick(this.now);
      if (connection.state !== 'connected') return;
      session.tick(this.now);
      script.tick(this.now);
    };
    this.#players.push(player);
    return Object.assign(player, { connection, session, script });
  }

  run(seconds) {
    for (const end = this.now + seconds * 1000; this.now < end; this.now += STEP) {
      const due = this.#underway.filter((packet) => packet.at <= this.now).sort((a, b) => a.at - b.at);
      this.#underway = this.#underway.filter((packet) => packet.at > this.now);
      for (const { deliver, bytes } of due) deliver(bytes);
      this.console.tick(this.now);
      for (const player of this.#players) player.tick();
    }
  }

  #carry(bytes, deliver) {
    const { loss, repeats, delay: [shortest, longest] } = this.#network;
    for (let copies = this.#random() < repeats ? 2 : 1; copies > 0; copies--) {
      if (this.offline || this.#random() < loss) continue;
      this.#underway.push({ at: this.now + shortest + this.#random() * (longest - shortest), deliver, bytes });
    }
  }
}

/**
 * What a player and the console said to each other: the time in milliseconds, who said it, the name of the message and its values.
 * IDs become the given names, and a photo becomes its size. The game's ID is left out.
 */
export function conversation({ traffic }, names) {
  const [{ events }] = decodeRecording(traffic.map(({ now, from, bytes }) => recorded(now / 1000, from === 'player' ? 'phone' : 'console', bytes)));
  return events.filter((event) => event.message).map(({ time, from, message: { name, values } }) => {
    const readable = JSON.parse(JSON.stringify(values, (_, value) => (value instanceof Uint8Array ? [...value] : typeof value === 'string' ? names[value] ?? value : value)));
    if (values.photo) readable.photo = values.photo.length;
    delete readable.game;
    return [Math.round(time * 1000), from === 'phone' ? 'player' : 'console', name, readable];
  });
}

/** Decodes a recording in which the fake console used another port than the real one. */
export function decodeFromPort(packets, consolePort) {
  const usual = ({ address, port }) => ({ address, port: port === consolePort ? GAME_PORT : port });
  return decodeRecording(packets.map((packet) => ({ ...packet, from: usual(packet.from), to: usual(packet.to) })));
}
