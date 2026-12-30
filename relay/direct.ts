// The relay's half of a direct connection to a phone (WebRTC). The phone knows everything about the relay from the QR code
// (relay/invitation.ts), so nobody has to introduce the two. web/direct.ts is the phone's half.
//
// First, the browser asks if we're there (relay/stun.ts). Then both sides agree on keys (DTLS), and texts go through two channels
// (SCTP, relay/channels.ts). The library werift does the last two. All phones use the same port.

import { randomBytes, X509Certificate } from 'node:crypto';
import { createSocket, type RemoteInfo, type Socket } from 'node:dgram';
import { once } from 'node:events';
import type * as Dtls from '../node_modules/werift/lib/dtls/src/index.js';
import type * as Sctp from '../node_modules/werift/lib/sctp/src/index.js';
import { CHANNELS, SAFE, SCTP_PORT, Texts, type Way } from './channels.ts';
import type { Connection } from './server.ts';
import { readQuestion, writeAnswer } from './stun.ts';
import type { Listener } from './websocket.ts';

/**
 * Only these two parts of werift, because they need nothing but Node.js. The rest would load other packages. werift doesn't offer the parts
 * themselves, so this looks for its folder. If we're an installed package, it lies next to ours, not inside.
 */
const part = (path: string): Promise<unknown> => import(new URL(path, import.meta.resolve('werift')).href);
const [{ CipherContext, DtlsServer }, { SCTP }] = await Promise.all([part('dtls/src/index.js'), part('sctp/src/index.js')]) as [typeof Dtls, typeof Sctp];

const ECDSA_WITH_SHA256 = { hash: 4, signature: 3 } as const;
/** We send no audio or video, but every WebRTC connection settles this. */
const MEDIA_PROFILES: [1, 7] = [1, 7];
/** WebRTC's number for texts. */
const TEXT = 51;
/** STUN packets start with a smaller byte than this. */
const FIRST_OF_DTLS = 20;

/** The kinds of SCTP chunks that contain a list, and how many bytes come before it. */
const LISTS = new Map([[1, 16], [2, 16], [4, 0], [5, 0], [6, 0], [9, 0], [130, 0]]);

const LONGEST_MESSAGE = 20_000; // bytes
/** How much a phone may send without completing a message. The library counts down from this window. */
const MOST_WAITING = 100_000; // bytes
const WINDOW = 1024 * 1024; // bytes
/** Each phone tries several times at once. */
const MOST_CONNECTIONS = 100;
// These times are in milliseconds.
const TIME_TO_CONNECT = 10_000;
/** What we've sent before the end may have to be repeated. */
const GOODBYE = 2000;

/** Who the relay is. The phones know the password, and the hash of the certificate. */
export interface Identity { readonly password: string; readonly certificate: string; readonly key: string }

export async function createIdentity(): Promise<Identity> {
  const { certPem, keyPem } = await CipherContext.createSelfSignedCertificateWithKey(ECDSA_WITH_SHA256);
  return { password: randomBytes(16).toString('hex'), certificate: certPem, key: keyPem };
}

export interface DoorOptions {
  readonly identity: Identity;
  readonly host: string;
  /** The first free one counts. */
  readonly ports: readonly number[];
  /** Comes for each phone that knows the password. */
  readonly onPhone: (phone: Connection) => void;
  readonly log?: (text: string) => void;
}

export interface Door {
  readonly port: number;
  readonly fingerprint: string;
  close(): void;
}

/** Waits for phones. */
export async function openDoor({ identity, host, ports, onPhone, log }: DoorOptions): Promise<Door> {
  const socket = await openSocket(host, ports);
  /** By the name that the browser makes up for each attempt. */
  const connections = new Map<string, DirectConnection>();
  /** By the phone's address and port. */
  const senders = new Map<string, DirectConnection>();
  const visitors = new Set<string>();
  let open = true;

  const welcome = (name: string): DirectConnection => {
    const connection = new DirectConnection(identity, {
      transmit: (packet, { address, port }) => { if (open) socket.send(packet, port, address); },
      accept: () => onPhone(connection),
      fail: (reason) => log?.(`The direct connection to a phone failed: ${reason}`),
      end() {
        connections.delete(name);
        for (const [sender, other] of senders) if (other === connection) senders.delete(sender);
      },
    });
    connections.set(name, connection);
    return connection;
  };

  socket.on('error', () => {}); // The connections notice by themselves if nothing arrives.
  socket.on('message', (packet, from) => {
    const sender = `${from.address}:${from.port}`;
    if (packet.length > 0 && packet[0]! >= FIRST_OF_DTLS) return senders.get(sender)?.receive(packet);
    const question = readQuestion(packet, identity.password);
    if (!question) return;
    const known = connections.get(question.theirs);
    if (!known && connections.size >= MOST_CONNECTIONS) return;
    if (!visitors.has(from.address)) log?.(`A phone wants to connect directly, from ${from.address}.`);
    visitors.add(from.address);
    const connection = known ?? welcome(question.theirs);
    if (!known || question.decided) connection.whereabouts = from;
    senders.set(sender, connection);
    socket.send(writeAnswer(question, from, identity.password), from.port, from.address);
  });

  return {
    port: socket.address().port,
    fingerprint: new X509Certificate(identity.certificate).fingerprint256.replaceAll(':', '').toLowerCase(),
    close() {
      open = false;
      for (const connection of [...connections.values()]) connection.stop();
      socket.close();
    },
  };
}

interface Surroundings {
  transmit(packet: Uint8Array, to: RemoteInfo): void;
  /** The phone knows the password. */
  accept(): void;
  fail(reason: string): void;
  end(): void;
}

class DirectConnection implements Connection {
  listener: Listener = { message() {}, close() {} };
  /** Where the phone is. */
  whereabouts: RemoteInfo | null = null;
  readonly #password: string;
  readonly #surroundings: Surroundings;
  readonly #network: ConstructorParameters<typeof DtlsServer>[0]['transport'];
  readonly #dtls: Dtls.DtlsServer;
  readonly #sctp: Sctp.SCTP;
  readonly #texts = new Texts((channel, text) => this.#transmit(channel, text));
  readonly #deadline: NodeJS.Timeout;
  #accepted = false;
  /** Nobody listens to the phone any more. */
  #over = false;
  #stopped = false;

  constructor({ password, certificate, key }: Identity, surroundings: Surroundings) {
    this.#password = password;
    this.#surroundings = surroundings;
    this.#network = {
      type: 'udp', address: { address: '0.0.0.0', family: 'IPv4', port: 0 }, closed: false, onData() {},
      send: async (packet) => { if (this.whereabouts) surroundings.transmit(packet, this.whereabouts); },
      close: async () => {},
    };
    this.#dtls = new DtlsServer({
      transport: this.#network, cert: certificate, key, signatureHash: ECDSA_WITH_SHA256, srtpProfiles: MEDIA_PROFILES, extendedMasterSecret: true, certificateRequest: true,
      peerIdentityMode: 'authenticated-single-peer', addressValidation: 'ice-authenticated',
      verifyRemoteCertificate: () => true, // We can't know the phone's key, so its first text has to be the password.
    });
    this.#sctp = SCTP.client({ close() {}, send: async (data) => { await this.#dtls.send(data).catch(() => {}); } }, SCTP_PORT);
    // The library has a public way for this too. But here, we decide what happens with a packet that can't be read.
    this.#dtls.onData.subscribe((data) => {
      if (hasEnd(data)) this.#sctp['handleData'](data).catch((error: Error) => this.#giveUp(error));
      else this.#giveUp(new Error('a packet has a wrong length'));
    });
    // The phone starts too. With both sides starting, one lost packet doesn't cost a second.
    this.#dtls.onConnect.subscribe(() => { this.#sctp.start(SCTP_PORT).catch(() => this.stop()); });
    this.#dtls.onError.subscribe((error) => this.#giveUp(error));
    this.#dtls.onClose.subscribe(() => this.stop());
    this.#sctp.stateChanged.closed.subscribe(() => this.stop());
    this.#sctp.onReceive.subscribe((channel, kind, data) => { if (kind === TEXT) this.#read(channel, data); });
    this.#deadline = setTimeout(() => this.stop(), TIME_TO_CONNECT);
  }

  /** Takes an encrypted packet from the phone. */
  receive(packet: Buffer): void {
    const { address, port } = this.whereabouts!;
    this.#network.onData(packet, [address, port]);
    if (WINDOW - this.#sctp['advertisedRwnd'] > MOST_WAITING) this.stop();
  }

  send(text: string, way: Way): void {
    if (!this.#over) this.#texts.send(text, way);
  }

  /** Ends the connection soon. What we've sent before still gets there. */
  close(): void {
    this.#hangUp();
    setTimeout(() => this.stop(), GOODBYE).unref();
  }

  /** Ends the connection now. */
  stop(): void {
    if (this.#stopped) return;
    this.#stopped = true;
    this.#hangUp();
    // The phone gets to know it, unless it's gone.
    this.#sctp.stop().then(() => this.#dtls.close({ notify: true })).catch(() => {}).finally(() => this.#surroundings.end());
  }

  #giveUp({ message }: Error): void {
    if (!this.#over) this.#surroundings.fail(message);
    this.stop();
  }

  #hangUp(): void {
    if (this.#over) return;
    this.#over = true;
    clearTimeout(this.#deadline);
    this.listener.close();
  }

  #read(channel: number, data: Buffer): void {
    if (this.#over) return;
    if (data.length > LONGEST_MESSAGE) return this.stop();
    if (this.#accepted) {
      const text = this.#texts.receive(data.toString());
      if (text !== null) this.listener.message(text);
    } else if (channel === SAFE) {
      // Whoever listens in the Wi-Fi could repeat a phone's question, and get here without knowing the password.
      if (data.toString() !== this.#password) return this.stop();
      this.#accepted = true;
      clearTimeout(this.#deadline);
      this.#surroundings.accept();
    }
  }

  #transmit(channel: number, text: string): void {
    if (!this.#stopped) this.#sctp.send(channel, TEXT, Buffer.from(text), CHANNELS[channel]).catch(() => {}); // the phone may be gone by now
  }
}

/**
 * An SCTP packet consists of chunks, and some of them contain a list. Every chunk and every entry says how long it is. Only a packet that can
 * be read to its end gets through to the library. Browsers send no others.
 */
function hasEnd(bytes: Buffer, isPacket = true): boolean {
  for (let at = isPacket ? 12 : 0; at + 4 <= bytes.length;) {
    const length = bytes.readUInt16BE(at + 2);
    if (length < 4) return false;
    const list = isPacket ? LISTS.get(bytes[at]!) : undefined;
    if (list !== undefined && !hasEnd(bytes.subarray(at + 4 + list, at + length), false)) return false;
    at += length + (-length & 3); // the next one starts at a multiple of 4
  }
  return true;
}

async function openSocket(host: string, ports: readonly number[]): Promise<Socket> {
  for (const port of ports) {
    const socket = createSocket('udp4');
    try {
      socket.bind(port, host);
      await once(socket, 'listening');
      return socket;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE' || port === ports.at(-1)) throw error;
    }
  }
  throw new Error('no ports');
}
