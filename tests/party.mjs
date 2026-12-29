// A whole party in simulated time: the fake console, the relay, and phones that act like people.

import { readFileSync } from 'node:fs';
import { Room } from '../relay/room.ts';
import { FakeConsole } from './fake-console.mjs';
import { randomNumbers } from './simulation.mjs';

const PHOTO = readFileSync(new URL('../tools/robot.jpg', import.meta.url), 'base64');
const STEP = 5;

export class Party {
  now = 10_000;
  /** What the relay tells its host. */
  log = [];
  /** The swipes, taps and shots that went out to the console. */
  inputs = [];
  phones = [];
  #random;
  #wifi;
  #underway = [];
  #links = new Map();
  #ports = 50000;
  /** False if the cable to the console is unplugged. */
  plugged = true;

  /** `wifi` is the shortest and longest time that a message needs between a phone and the relay. The other options go to the fake console. */
  constructor({ seed = 1, wifi = [2, 6], ...options } = {}) {
    this.#random = randomNumbers(seed);
    this.#wifi = wifi;
    this.console = new FakeConsole({ random: this.#random, ...options, transmit: (packet, port) => this.#later(2, () => { if (this.plugged) this.#links.get(port)?.(packet, this.now); }) });
    this.startRelay();
  }

  /** A new relay knows nobody, like after a crash. */
  startRelay() {
    this.#links.clear();
    this.room = new Room({
      random: this.#random,
      log: (text) => this.log.push(text),
      onInput: (input) => this.inputs.push(input),
      open: (receive) => {
        const port = this.#ports++;
        this.#links.set(port, receive);
        return { send: (packet) => this.#later(2, () => { if (this.plugged) this.console.receive(packet, port, this.now); }), close: () => this.#links.delete(port) };
      },
    });
  }

  phone(name, options) {
    const phone = new TestPhone(this, name, { random: this.#random, key: `key-of-${name}`.padEnd(24, '-'), ...options });
    this.phones.push(phone);
    return phone;
  }

  run(seconds) {
    for (const end = this.now + seconds * 1000; this.now < end; this.now += STEP) {
      const due = this.#underway.filter((message) => message.at <= this.now).sort((a, b) => a.at - b.at || a.number - b.number);
      this.#underway = this.#underway.filter((message) => message.at > this.now);
      for (const { deliver } of due) deliver();
      this.console.tick(this.now);
      this.room.tick(this.now);
      for (const phone of this.phones) phone.tick(this.now);
    }
  }

  /** Runs until something is true. */
  runUntil(condition, seconds = 400) {
    for (const end = this.now + seconds * 1000; !condition();) {
      if (this.now >= end) throw new Error(`nothing for ${seconds} seconds; ${this.phones.map((phone) => `${phone.name}: ${JSON.stringify(phone.view?.screen)}`).join('; ')}`);
      this.run(0.05);
    }
  }

  #count = 0;
  #later(delay, deliver) {
    this.#underway.push({ at: this.now + delay, number: this.#count++, deliver });
  }

  /** A WebSocket keeps everything in order, so a slow message holds up those after it. */
  openSocket(phone) {
    const [shortest, longest] = this.#wifi;
    const lane = () => { let last = 0; return (deliver) => { last = Math.max(last, this.now + shortest + this.#random() * (longest - shortest)); this.#later(last - this.now, deliver); }; };
    const [up, down] = [lane(), lane()];
    let open = true;
    let accepting = true;
    const end = {
      send: (message) => down(() => { if (open) phone.receive(JSON.parse(JSON.stringify(message))); }),
      close: () => { accepting = false; down(() => { if (open) phone.closed(); open = false; }); },
    };
    return {
      send: (text) => up(() => { if (open && accepting) this.room.receive(end, text, this.now); }),
      /** The phone loses the connection. The relay notices at once, or not at all. */
      cut: (noticed) => { open = false; if (noticed) this.room.gone(end, this.now); },
    };
  }
}

class TestPhone {
  view = null;
  /** The names of all screens so far, each only once in a row. */
  screens = [];
  hits = 0;
  /** All photos that the relay has sent, each with the player's ID. */
  photos = [];
  elsewhere = false;
  /** True if the relay doesn't know this phone's seat. Then a real page shows its first screen. */
  unknown = false;
  /** False if somebody else decides what this phone does. */
  busy = true;
  /** How the player tilts the phone, or null if it doesn't say so. */
  lean = { x: 0, y: 0, upsideDown: false };
  #party;
  #options;
  #socket = null;
  #next = Infinity;
  #nextTilt = 0;

  /**
   * `clock` is how much the phone's clock differs from ours. `lazy` players never swipe, tap, shoot or bid. `slow` is the time from the
   * finger to the message. With `again`, the page was open before, and comes back with nothing but its key. The `photo` is a JPG file in Base64.
   */
  constructor(party, name, options) {
    this.#party = party;
    this.#options = { clock: 123_456.7, lazy: false, slow: 0, again: false, photo: PHOTO, ...options };
    this.name = name;
    this.connect(this.#options.again);
  }

  /** `again` is false if the player has just typed their name. */
  connect(again = this.view !== null) {
    this.unknown = false;
    this.#socket = this.#party.openSocket(this);
    const { key, photo } = this.#options;
    this.send(again ? { type: 'back', key } : { type: 'join', key, name: this.name, photo });
  }

  /** The phone is locked or out of reach. */
  vanish(noticed = true) {
    this.#socket?.cut(noticed);
    this.#socket = null;
  }

  get online() {
    return this.#socket !== null;
  }

  get clock() {
    return this.#party.now + this.#options.clock;
  }

  send(message) {
    this.#socket?.send(typeof message === 'string' ? message : JSON.stringify(message));
  }

  closed() {
    this.#socket = null;
  }

  receive(message) {
    if (message.type === 'ping') this.send({ type: 'pong', at: message.at, clock: this.clock });
    else if (message.type === 'hit') this.hits++;
    else if (message.type === 'elsewhere') this.elsewhere = true;
    else if (message.type === 'unknown') this.unknown = true;
    else if (message.type === 'photo') {
      const { players, runners } = this.view.screen;
      if (![...players ?? [], ...runners ?? []].some(({ id }) => id === message.id)) throw new Error(`${this.name} has got a photo of somebody who isn't on the screen`);
      this.photos.push([message.id, message.photo]);
    } else {
      this.view = message.view;
      const { name } = this.view.screen;
      if (this.screens.at(-1) !== name) {
        this.screens.push(name);
        this.#next = this.#party.now + 500 + 1000 * this.#options.random();
      }
    }
  }

  /** The page sends the tilt whenever the game asks for it. Everything else is what a person would do on this screen, but not at once. */
  tick(now) {
    if (!this.#socket || !this.view) return;
    if (this.view.tilt && this.lean && now >= this.#nextTilt) {
      this.#nextTilt = now + 100;
      this.send({ type: 'tilt', ...this.lean });
    }
    if (!this.busy || now < this.#next) return;
    this.#next = now + 700;
    const { screen } = this.view;
    if (screen.name === 'animal') this.send({ type: 'confirm' });
    else if (screen.name === 'box') this.send({ type: 'shake' });
    else if (screen.name === 'look') this.send({ type: 'keep' });
    else if (screen.name === 'start') {
      const isChoosing = (phone) => phone.online && phone.view?.screen.name === 'look';
      if (!this.#party.phones.some(isChoosing)) this.send({ type: 'start' }); // they're polite
    }
    else if (['ready', 'skip', 'call', 'mission'].includes(screen.name)) this.send({ type: 'ready' });
    else if (screen.name === 'sabotage') this.send({ type: 'sabotage', victim: screen.runners[0].id });
    else if (screen.name === 'give') for (const sure of [false, true]) this.send({ type: 'give', to: screen.runners[0].id, sure });
    else if (screen.name === 'trap') {
      const row = screen.rows.findIndex((spots) => spots.includes('free'));
      this.send({ type: 'trap', row, column: screen.rows[row].indexOf('free') });
    }
    else if (screen.name === 'calibrate') this.send({ type: 'steady' });
    else if (this.#options.lazy) return;
    else if (screen.name === 'swipe') this.swipe(0.3, -0.05);
    else if (screen.name === 'play' && screen.button === 'free') for (const down of [true, false]) this.press(down);
    else if (screen.name === 'launcher' && screen.ready) for (const shoot of [false, true]) this.launch(0.25, 0.75, shoot);
    else if (screen.name === 'auction') this.send({ type: 'bid', coins: screen.money, item: screen.items.length - 1 });
  }

  swipe(x, y) {
    this.send({ type: 'swipe', x, y, at: this.clock - this.#options.slow });
  }

  press(down) {
    this.send({ type: 'button', down, at: this.clock - this.#options.slow });
  }

  launch(x, y, shoot) {
    this.send({ type: 'launch', x, y, shoot, at: this.clock - this.#options.slow });
  }
}
