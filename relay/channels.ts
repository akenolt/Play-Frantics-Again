// The two channels of a direct connection (WebRTC), and how texts use them. Both the page and the relay use this file.

/** Nothing gets lost on this one. But after a lost packet, everything behind it has to wait for the repetition. */
export const SAFE = 0;
/** Nothing waits here, and what gets lost stays lost. */
export const FAST = 1;
/** Both sides know the channels beforehand, by their numbers. */
export const CHANNELS = [{ ordered: true }, { ordered: false, maxRetransmits: 0 }] as const;
export const SCTP_PORT = 5000;

/** A lost packet is often noticed too late for a game. So urgent texts go out this often on the fast channel, before anybody misses them. */
const COPIES = 3;
/** The Wi-Fi loses packets in a row, so the copies don't follow each other at once. */
const PAUSE = 15; // milliseconds

export interface Way {
  /**
   * Urgent texts have a lane, from 0 to 9. There, each text replaces the ones before it, and the other side drops those if they come later.
   * Without a lane, a text waits for all others that do the same.
   */
  readonly lane: number | null;
  /** For what comes again and again anyway: the text goes out only once, and may get lost. */
  readonly once: boolean;
}

export class Texts {
  readonly #send: (channel: number, text: string) => void;
  /** The number of the last text on each lane, here and there. */
  readonly #sent = new Map<number, number>();
  readonly #received = new Map<number, number>();

  /** `send` may still be called when the connection is over. */
  constructor(send: (channel: number, text: string) => void) {
    this.#send = send;
  }

  send(text: string, { lane, once }: Way = { lane: null, once: false }): void {
    if (lane === null) return this.#send(SAFE, text);
    const number = (this.#sent.get(lane) ?? 0) + 1;
    this.#sent.set(lane, number);
    const numbered = `${lane}:${number} ${text}`;
    this.#send(FAST, numbered);
    if (once) return;
    this.#send(SAFE, numbered);
    for (let copy = 1; copy < COPIES; copy++) setTimeout(this.#send, copy * PAUSE, FAST, numbered);
  }

  /** Takes a text from the other side. Returns null if it's a copy or outdated. */
  receive(text: string): string | null {
    const [start, lane, number] = /^(\d):(\d+) /.exec(text) ?? [];
    if (start === undefined) return text;
    if (Number(number) <= (this.#received.get(Number(lane)) ?? 0)) return null;
    this.#received.set(Number(lane), Number(number));
    return text.slice(start.length);
  }
}
