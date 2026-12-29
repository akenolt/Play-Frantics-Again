// Keeps the phone connected to the relay. After a lock, a reload or lost Wi-Fi, the connection comes back by itself.

import type { Way } from '../relay/channels.ts';
import { type FromPhone, type ToPhone, wayOf } from '../relay/messages.ts';

// All times are in milliseconds.
const RETRY = 1000;
/** The relay sends a ping every second. */
const SILENCE = 3500;
const SHORT_SILENCE = 1500;

/** One connection. When it ends, the link opens the next one. */
export interface Line {
  send(text: string, way: Way): void;
  close(): void;
  /** For somebody who has to find out why there's no connection. */
  readonly state: string;
}

/** What a line reports, but never while it's being opened. */
export interface LineEvents {
  readonly onOpen: () => void;
  readonly onText: (text: string) => void;
  readonly onClose: () => void;
}

export interface LinkOptions {
  readonly open: (events: LineEvents) => Line;
  /** Comes first on every new connection. */
  readonly introduction: () => FromPhone;
  readonly onMessage: (message: Exclude<ToPhone, { type: 'ping' }>) => void;
  /** Comes when the relay is lost, and when it's back. */
  readonly onChange: (connected: boolean) => void;
}

export class Link {
  readonly #options: LinkOptions;
  #line: Line | null = null;
  #wanted = false;
  /** Uses the clock with the date, because the other one can stop while the phone sleeps. */
  #heard = 0;

  constructor(options: LinkOptions) {
    this.#options = options;
    setInterval(() => this.#check(SILENCE), RETRY);
    const back = (): void => { if (!document.hidden) this.#check(SHORT_SILENCE); };
    document.addEventListener('visibilitychange', back);
    for (const event of ['pageshow', 'online']) addEventListener(event, back);
  }

  open(): void {
    this.#wanted = true;
    this.#connect();
  }

  close(): void {
    this.#wanted = false;
    this.#drop();
  }

  get state(): string {
    return this.#line?.state ?? '';
  }

  send(message: FromPhone): void {
    this.#line?.send(JSON.stringify(message), wayOf(message));
  }

  #check(silence: number): void {
    if (this.#wanted && (!this.#line || Date.now() - this.#heard > silence)) this.#connect();
  }

  #connect(): void {
    this.#drop();
    this.#heard = Date.now();
    const line = this.#options.open({
      onOpen: () => { if (this.#line === line) this.send(this.#options.introduction()); },
      onText: (text) => { if (this.#line === line) this.#receive(JSON.parse(text) as ToPhone); },
      onClose: () => { if (this.#line === line) this.#drop(); },
    });
    this.#line = line;
  }

  #receive(message: ToPhone): void {
    this.#heard = Date.now();
    this.#options.onChange(true);
    if (message.type === 'ping') this.send({ type: 'pong', at: message.at, clock: performance.now() });
    else this.#options.onMessage(message);
  }

  #drop(): void {
    const line = this.#line;
    this.#line = null;
    line?.close();
    if (this.#wanted) this.#options.onChange(false);
  }
}
