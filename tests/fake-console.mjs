// A stand-in for the game on the PS5, so that most tests need no hardware. It copies what our recordings show: the order
// of the messages, their contents and the timing. So it proves that our player fits the recordings, and nothing more. Only the
// real console can show that it accepts us.
//
// Its side of the connection is written separately from protocol/connection.ts on purpose.

import { createSocket } from 'node:dgram';
import { isDeepStrictEqual } from 'node:util';
import { ANIMALS } from '../protocol/animals.ts';
import { decodeMessage, encodeMessage, messageType, splitMessages } from '../protocol/messages.ts';
import { MessageStream } from '../protocol/stream.ts';
import { ackedMessages, GAME_PORT, readPacket, writePacket } from '../protocol/transport.ts';
import { fragments, robot } from './build.mjs';
import { Game, QUESTIONS } from './fake-game.mjs';
import { Referee } from './fake-referee.mjs';
import { FULL_STATE, PACKETS } from './samples.mjs';

const ACCEPTED_CRC = 0x8b8c60b5;
const NEW_STATE = decodeMessage(splitMessages(FULL_STATE)[0]).values;
const SCREENS = { NOTHING: 0, MAKE_CHARACTER: 22, ALL_DONE: 23 };
const NOTHING = new Uint8Array();
const MOST_PLAYERS = 4;
/** What it plays, by the names of the levels: Friendless Runner and Kings of the Hill. */
export const MINIGAMES = ['Jog', 'Kings'];
/** Of these, it only knows the question before a round: Thrust Issues, Trappy Fields and Chair Riots. Of The Grand Finale, it has the skip button. */
export const ONLY_QUESTIONS = Object.keys(QUESTIONS);
/** What can happen between two games: Secret Mission and Backstabbers' Dilemma. */
const SCENES = ['Secret', 'Prison'];
const ABOUT_JOINING = new Set(['SceneList', 'Pause', 'PlayerCard', 'SpawnFinished']);
const SHAKES = 3;
/** The PS5 has a picture of its own for a player without a photo. This one has the same format and size. */
const NO_PHOTO = robot(9218, 449);
/** The PS5 sends each player about this many bytes at once (we saw 10,000 to 15,000), and then so many per second. */
const BURST = 12_000;
const BANDWIDTH = 15_000;

/** The first state of a level. */
function newState(level) {
  if (level === 'Cust') return { ...NEW_STATE };
  const { noShaking, hasAcceptButton, ...shared } = NEW_STATE;
  return { ...shared, hasPlayerPanel: true };
}

/** How the console lists a level that is already on. */
const started = (name, i) => ({ name, loadAdditively: i > 0, isLoading: false, started: true });

export class FakeConsole {
  /** The game messages of all players, in the order in which the console handled them. */
  log = [];
  /** All players who have ever been here, by their ID. */
  seats = new Map();
  /** What happens after the avatar screen, or null before that. */
  game = null;
  /** The levels that are loaded. The last one is on top. */
  levels = ['Cust'];
  /** The seats of the players on the avatar screen, in the order in which they came. */
  #lobby = [];
  #links = new Map();
  #connections = 0;
  #transmit;
  #random;
  #animals;
  #colors;
  #show;
  #referee;
  #now = 0;

  /**
   * `animals` are the ones that it hands out, in this order. The PS5 picks one at random, and the `minigames` and `scenes` too. How it
   * picks the `colors` is still open. With a `pace` of 0.5, all pauses in a game are only half as long. `referee` decides what happens to
   * the animals. A test can pass null and do it itself.
   */
  constructor({ transmit, random = Math.random, animals = [9, 8, 7, 5], colors = [3, 2, 1, 0], pace = 1, minigames = MINIGAMES, scenes = SCENES, referee = new Referee(random, pace) }) {
    this.#transmit = transmit;
    this.#random = random;
    this.#animals = [...animals];
    this.#colors = colors;
    this.#show = { pace, minigames, scenes };
    this.#referee = referee;
  }

  get level() {
    return this.levels.at(-1);
  }

  receive(bytes, port, now) {
    this.#now = now;
    const packet = readPacket(bytes);
    if (packet.kind === 'connect' && packet.crc !== ACCEPTED_CRC) return this.#transmit(PACKETS.refusal, port);
    if (packet.kind === 'connect' && !this.#links.has(port)) {
      const link = { port, connection: ++this.#connections, session: 1 + Math.floor(this.#random() * 0xffff), packetId: Math.floor(this.#random() * 0x10000),
        player: packet, pings: 0, nextPing: 0, lastPing: null, heard: now, stream: new MessageStream(true), arrived: new Set(), ackAt: null, sent: 0, unacked: [],
        waiting: [], credit: BURST, creditAt: now };
      this.#links.set(port, link);
    }
    const link = this.#links.get(port);
    if (!link) return;
    link.heard = now;
    if (packet.kind === 'connect') this.#ping(link, now);
    if (packet.kind === 'ping') {
      const first = link.lastPing === null;
      if (first) this.#ping(link, now); // the PS5's second ping doesn't mention ours yet
      link.lastPing = { sent: packet.sent, at: now };
      if (first) link.nextPing = now + 96;
    }
    if (packet.kind !== 'data') return;
    for (const id of ackedMessages(packet.ack)) link.unacked = link.unacked.filter((message) => message.id !== id);
    for (const { messageId } of packet.messages) {
      if (messageId === null) continue;
      link.arrived.add(messageId);
      link.ackAt ??= now + 14;
    }
    const { messages, problems } = link.stream.receive(packet);
    if (problems.length > 0) throw new Error(`The player sent something unreadable: ${problems.join(', ')}`);
    for (const message of messages) {
      this.log.push({ now, port, name: message.name, values: message.values });
      this.#play(link, message);
    }
  }

  tick(now) {
    this.#now = now;
    if (this.game) {
      this.#referee?.tick(this.game, now);
      this.game.tick(now);
    }
    for (const [port, link] of this.#links) {
      const seat = this.seats.get(link.playerId);
      if (now - link.heard > 5000) {
        this.#links.delete(port);
        if (seat) this.#leave(seat);
        continue;
      }
      if (seat?.news) this.sendChanges(seat);
      if (now >= link.nextPing) this.#ping(link, now);
      for (const message of link.unacked) {
        if (now < message.again) continue;
        message.again = now + 70;
        this.#data(link, [message]);
      }
      this.#sendWaiting(link, now);
      if (link.ackAt !== null && now >= link.ackAt) this.#data(link, []);
    }
  }

  /** What the game does on the screens where players join and make their character. */
  #play(link, message) {
    const { name, values } = message;
    const seat = this.seats.get(link.playerId);
    if (name === 'Hello') this.#welcome(link, values.id);
    else if (this.game && seat) this.game.receive(seat, message);
    else if (name === 'StartGame' && this.#lobby.length > 0 && this.#allFinished) this.game = new Game(this, this.#lobby, this.#show);
    else if (name === 'ScenesLoaded') {
      this.#lobby.push(seat);
      this.#announce(seat);
      this.send(seat, 'Pause', { isPaused: false });
      this.sendFullState(seat);
      this.change(this.#lobby, { joined: this.#lobby.map((player) => player.id) });
      this.change([seat], { screen: SCREENS.NOTHING });
      this.sendFullState(seat);
      this.change([seat], { takenAnimals: this.#claimed, screen: SCREENS.MAKE_CHARACTER });
      this.#updateFinished();
    } else if (name === 'PhotoReady') {
      if (seat.animal < 0) this.#give(seat, this.#freeAnimal());
      seat.name = ANIMALS[seat.animal]; // until the player has a name
      this.#announce(seat);
      this.change(this.#lobby, { takenAnimals: this.#claimed });
    } else if (name === 'PickAnimal') {
      const free = !this.#isTaken(values.animal);
      if (free) {
        this.#give(seat, values.animal);
        this.#announce(seat);
      }
      this.change(this.#lobby, { takenAnimals: this.#claimed });
      this.change([seat], { gotAnimal: free });
      this.sendFullState(seat);
    } else if (name === 'PhotoAndName') {
      Object.assign(seat, { name: values.name, photo: values.photo, complete: true });
      for (const other of this.seats.values()) {
        if (other === seat || !other.link) continue;
        this.tell(other, seat, { photo: NOTHING });
        this.tell(other, seat);
      }
    } else if (name === 'Shake' && seat.complete) { // without a photo and a name, the game ignores shakes
      seat.shakes++;
      if (seat.shakes !== SHAKES) return;
      if (this.#allFinished) this.change(this.#lobby, { screen: SCREENS.ALL_DONE });
      else this.change([seat], { isDone: true });
    }
  }

  /**
   * Gives a player a new seat or the old one. On the avatar screen, whoever comes back keeps the animal and the photo, but has to
   * make the character again. In a running game, they just go on, and nobody new can join.
   */
  #welcome(link, id) {
    const seat = this.seats.get(id) ?? { id, animal: -1, photo: NOTHING };
    if (seat.link) { // The player joins a second time. The new connection takes over.
      this.#end(seat.link);
      this.#leave(seat);
    }
    const { game } = this;
    if (game ? !game.runners.includes(seat) : [...this.seats.values()].filter((other) => other.link).length === MOST_PLAYERS) return this.#end(link);
    if (game) Object.assign(seat, { link, returning: true });
    else this.seats.set(id, Object.assign(seat, { link, name: '?', shakes: 0, complete: false, coins: 0, crowns: 0, state: newState('Cust'), changes: {}, news: false }));
    link.playerId = id;
    if (game?.isRecorded) return; // the recording also has everything that follows
    this.send(seat, 'SpawnFinished', { state: 0 });
    this.send(seat, 'SpawnFinished', { state: 1 });
    const { photo } = seat;
    if (photo.length === 0) seat.photo = NO_PHOTO; // new players only hear about this picture a moment later
    this.#announce(seat, { photo, startsAnew: true });
    this.send(seat, 'SceneList', { scenes: this.levels.map(started) });
  }

  /**
   * On the avatar screen, whoever leaves keeps the seat, but not the name. The others only hear that the animal is free again. In a
   * running game, we haven't seen yet what the others hear. In the fake one, it's nothing.
   */
  #leave(seat) {
    seat.link = null;
    if (this.game) return;
    seat.name = '?';
    this.#lobby = this.#lobby.filter((other) => other !== seat);
    this.change(this.#lobby, { takenAnimals: this.#claimed });
    this.#updateFinished();
  }

  /** The avatar screen is back. From now on, everything is like before the first game. */
  endGame() {
    this.#lobby = this.game.runners.filter((seat) => seat.link);
    for (const [id, seat] of this.seats) if (seat.isComputer) this.seats.delete(id);
    this.game = null;
  }

  /** Adds a player that the console itself controls. */
  addComputer() {
    const seat = { id: `computer-${this.seats.size}`.padEnd(36, '0'), link: null, isComputer: true, photo: NO_PHOTO, animal: -1, coins: 0, crowns: 0 };
    this.seats.set(seat.id, seat);
    this.#give(seat, this.#freeAnimal());
    seat.name = ANIMALS[seat.animal];
    return seat;
  }

  /** Changes to another level, or opens one `above` the current one. `state` is what differs from the usual first state. */
  openLevel(level, people, { above = false, state = {} } = {}) {
    const below = above ? this.levels : [];
    this.levels = [...below, level];
    for (const [i, seat] of this.game.runners.entries()) seat.color ??= this.#colors[i];
    for (const seat of people) {
      Object.assign(seat, { loaded: false, ready: false, changes: {}, news: false, below: above ? seat.state : null });
      seat.state = { ...newState(level), coins: seat.coins, crowns: seat.crowns, ...state };
      this.send(seat, 'SceneList', { scenes: [...below.map(started), { name: level, loadAdditively: above, isLoading: true, started: false }] });
    }
  }

  /** Closes everything below the upper level. The PS5 does it a moment before the next level comes. */
  closeLevelBelow(people) {
    this.levels = this.levels.slice(-1);
    for (const seat of people) this.send(seat, 'SceneList', { scenes: [{ ...started(this.level), loadAdditively: true }] });
  }

  /** Closes the upper level. The one below goes on. */
  closeLevel(people) {
    this.levels = this.levels.slice(0, -1);
    for (const seat of people) {
      Object.assign(seat, { loaded: false, changes: {}, news: false, state: { ...seat.below, coins: seat.coins }, below: null });
      this.send(seat, 'SceneList', { scenes: this.levels.map(started) });
    }
  }

  /**
   * When somebody comes, those who are done have to wait again. When somebody goes, maybe they don't have to any more. The PS5 did it like
   * this when everybody was done, and also when one of two others wasn't. We haven't seen yet what it does if the last one who isn't leaves.
   */
  #updateFinished() {
    const { true: done = [], false: busy = [] } = Object.groupBy(this.#lobby, (seat) => seat.shakes >= SHAKES);
    this.change(done, this.#allFinished ? { isDone: false, screen: SCREENS.ALL_DONE } : { isDone: true, screen: SCREENS.MAKE_CHARACTER });
    this.change(busy, { isDone: false }); // after a game, it was still true for everybody
  }

  get #allFinished() {
    return this.#lobby.every((seat) => seat.shakes >= SHAKES);
  }

  /** The animals of the players on the avatar screen. */
  get #claimed() {
    return Uint8Array.from([...this.seats.values()].filter((seat) => this.#lobby.includes(seat) && seat.animal >= 0).map((seat) => seat.animal));
  }

  /** An absent player's animal is free for others. */
  #isTaken(animal) {
    return [...this.seats.values()].some((seat) => (seat.link || seat.isComputer) && seat.animal === animal);
  }

  #freeAnimal() {
    const next = this.#animals.findIndex((animal) => !this.#isTaken(animal));
    return next < 0 ? ANIMALS.findIndex((_, animal) => !this.#isTaken(animal)) : this.#animals.splice(next, 1)[0];
  }

  #give(seat, animal) {
    for (const other of this.seats.values()) if (other.animal === animal) other.animal = -1;
    seat.animal = animal;
  }

  /** Tells everybody about a player, and that player about everybody. */
  #announce(seat, details) {
    const others = [...this.seats.values()].filter((other) => other !== seat);
    this.tell(seat, seat, details);
    for (const other of others) this.tell(other, seat);
    for (const other of others) this.tell(seat, other);
  }

  /** Sends one player the data of another one, or their own. */
  tell(listener, seat, details) {
    this.send(listener, 'PlayerCard', { id: seat.id, animal: seat.animal, colour: seat.color ?? -1, photo: seat.photo, isGone: false,
      startsAnew: false, name: seat.name, product: 'EU2', build: 22218, session: '', isComputer: seat.isComputer ?? false, game: '0'.repeat(32), ...details });
  }

  /**
   * Changes the state of some players. Like the PS5, the fake console sends all changes of one moment together. A list goes along
   * with the next change even if it's the same as before.
   */
  change(seats, values) {
    for (const seat of seats) {
      if (seat.isComputer) continue; // no phone, no state
      for (const [field, value] of Object.entries(values)) {
        const same = isDeepStrictEqual(seat.state[field], value);
        if (same && typeof value !== 'object') continue;
        seat.state[field] = value;
        seat.changes[field] = value;
        seat.news ||= !same;
      }
    }
  }

  sendFullState(seat) {
    this.send(seat, 'State', { ...seat.state, isFull: true });
    Object.assign(seat, { changes: { isFull: false }, news: false }); // goes along with the next change
  }

  /** The state of the level below, if there is one. */
  sendStateBelow(seat) {
    if (seat.below) this.send(seat, 'State', { ...seat.below, isFull: true }, this.levels.at(-2));
  }

  /** Sends what has changed, even if that is nothing. */
  sendChanges(seat) {
    this.send(seat, 'State', seat.changes);
    Object.assign(seat, { changes: {}, news: false });
  }

  /** Sends a message to a player. Those who are gone or controlled by the console don't get any. */
  send({ link }, name, values, level = this.level) {
    if (!link) return;
    const message = encodeMessage(messageType(name, ABOUT_JOINING.has(name) ? null : level), values);
    for (const payload of message.length > 1400 ? fragments(message) : [message]) link.waiting.push({ id: ++link.sent, payload });
    this.#sendWaiting(link, this.#now);
  }

  /** Sends as much as the bandwidth allows, and not too far ahead of the oldest message without an ack. */
  #sendWaiting(link, now) {
    link.credit = Math.min(BURST, link.credit + (now - link.creditAt) * BANDWIDTH / 1000);
    link.creditAt = now;
    while (link.waiting.length > 0) {
      const [message] = link.waiting;
      if (message.payload.length > link.credit || message.id >= (link.unacked[0]?.id ?? message.id) + 24) return;
      link.waiting.shift();
      link.credit -= message.payload.length;
      message.again = now + 77;
      link.unacked.push(message);
      this.#data(link, [message]);
    }
  }

  #data(link, messages) {
    link.ackAt = null;
    let end = 32;
    while (end < Math.max(0, ...link.arrived)) end += 8;
    let bits = '';
    for (let id = end - 31; id <= end; id++) bits += link.arrived.has(id) ? '1' : '0';
    this.#write(link, { kind: 'data', connectionId: link.player.localConnection, ack: { messageId: end, bits: parseInt(bits, 2) },
      messages: messages.map(({ id, payload }) => ({ channel: 0, messageId: id, orderId: id % 256, payloads: [payload] })) });
  }

  /** Ends a connection with a goodbye. The PS5 does it for a fifth player, and for the old connection of one who joins again. */
  #end(link) {
    this.#links.delete(link.port);
    this.#transmit(writePacket({ kind: 'disconnect', packetId: 0, sessionId: link.session, localConnection: link.connection,
      remoteConnection: link.player.localConnection, libraryVersion: link.player.libraryVersion, reason: 0 }), link.port);
  }

  #ping(link, now) {
    link.nextPing = now + 1500;
    this.#write(link, { kind: 'ping', localConnection: link.connection, remoteConnection: link.player.localConnection, sent: Math.floor(now),
      lastReceived: link.lastPing?.sent ?? 0, sinceReceived: Math.floor(now - (link.lastPing?.at ?? 0)), internalDrop: 0, externalDrop: 0, remoteSessionId: link.player.sessionId });
  }

  #write(link, packet) {
    this.#transmit(writePacket({ ...packet, packetId: link.packetId, sessionId: link.session }), link.port);
    link.packetId = (link.packetId + 1) % 0x10000;
  }
}

/**
 * Runs the fake console on a real network port, in real time.
 * @param {string} [address]
 * @param {{ port?: number, pace?: number, minigames?: readonly string[] }} [options]
 */
export function serve(address = '127.0.0.1', { port: ownPort = GAME_PORT, ...options } = {}) {
  const socket = createSocket('udp4');
  const fake = new FakeConsole({ ...options, transmit: (packet, port) => socket.send(packet, port, address) });
  socket.on('message', (packet, { port }) => fake.receive(packet, port, performance.now()));
  const timer = setInterval(() => fake.tick(performance.now()), 5);
  const close = () => { clearInterval(timer); socket.close(); };
  return new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.bind(ownPort, address, () => resolve({ fake, close }));
  });
}
