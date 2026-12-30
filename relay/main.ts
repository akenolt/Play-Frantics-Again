// Connects the phones to the game. This is the program that runs during a party.
//
// Usage, from the project folder:
//   node relay/main.ts                    (looks for the console in this network)
//   node relay/main.ts 192.0.2.20         (the console has this address)
//   node relay/main.ts --demo [kings]     (a fake console on this computer, to try the page; it can start with another game)
//   node relay/main.ts --help
// Without the project folder, npm gets the same program: npx play-frantics-again
// The QR code comes as soon as the game answers. It leads phones to the public page of this project, and from there directly to this relay.
// There's also a page for this computer's own screen, with the QR code and who's in.
//
// More options:
//   --page <address>    Phones get the page from a web server of your own, such as https://play.example.com. The relay remembers this in
//                       settings.json. With --page default, it goes back to the public page.
//   --offline           The relay offers the page itself, for a place without internet. Without HTTPS, phones can't use tilt or the camera.
//   --port <number>     Only for the page with --offline
//   --record            Saves the traffic with the console and the delay of each swipe and tap in captures/, to find out later why
//                       something went wrong. Names and photos are part of that. To look at it: node tools/decode.mjs <file> --messages
// The tests also use a port after the console's address, --host <address>, --captures <folder>, --settings <file>, and --public <address>
// for another public page.

import { randomUUID } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { appendFileSync, mkdirSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { GAME_PORT } from '../protocol/transport.ts';
import { RecordingWriter } from '../tools/pcapng.mjs';
import { type Board, createBoardServer } from './board.ts';
import { findGame } from './find-game.ts';
import { summarize } from './latency.ts';
import { writeInvitation } from './invitation.ts';
import { addressesAround, findOwnAddress, watchAddress } from './own-address.ts';
import { buildBoard, buildPage, checkPage, checkPublicPage, type Finding, publicPage, version } from './page.ts';
import { Room } from './room.ts';
import type { OpenLink } from './seat.ts';
import { admit, createRelayServer, listen } from './server.ts';
import { readAddress, readSettings, type Settings, writeSettings } from './settings.ts';
import { StayAwake } from './stay-awake.ts';
import { waitForGame } from './wait-for-game.ts';

/** For the relay's own page, with --offline. Without a port in the address, there's less to type. Some computers don't allow the first one. */
const PORTS = [80, 8080];
/** For phones with a page from a web server. They connect directly, with UDP. */
const DIRECT_PORTS = [7700, 7701, 7702, 7703];
/** For the page on this computer's own screen, with TCP. 0 means any free port. */
const BOARD_PORTS = [...DIRECT_PORTS, 0];
const ANY_HOST = '0.0.0.0';
const TICK = 5; // milliseconds
/** If the web server needs longer than this, the QR code comes without having looked there. */
const PATIENCE = 2000; // milliseconds
const MINUTE = 60_000; // milliseconds

/** npx puts us into a folder that it may clean up at any time. Then what we save goes into the home folder, and otherwise into this one. */
const isPackage = import.meta.url.includes('/node_modules/');
const [COMMAND, FOLDER] = isPackage ? ['npx play-frantics-again', join(homedir(), '.play-frantics-again')] : ['node relay/main.ts', '.'];
const WAYS = { '': 'looks for the console in your network', ' 192.0.2.20': 'if the console has this address', ' --demo': 'brings a fake console, so you can try it without one' };
const USAGE = `How to start me:\n${Object.entries(WAYS).map(([more, what]) => `  ${(COMMAND + more).padEnd(36)}${what}`).join('\n')}\nYou can add --record, --offline or --page https://play.example.com. The documents explain them.`;

const { values: options, positionals } = readCommand();
function readCommand() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        demo: { type: 'boolean', default: false },
        page: { type: 'string' },
        public: { type: 'string' },
        offline: { type: 'boolean', default: false },
        port: { type: 'string' },
        host: { type: 'string', default: ANY_HOST },
        record: { type: 'boolean', default: false },
        captures: { type: 'string', default: join(FOLDER, 'captures') },
        settings: { type: 'string', default: join(FOLDER, 'settings.json') },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (error) { // for example, an option that doesn't exist
    return fail(`${(error as Error).message.split('. ')[0]}\n${USAGE}`);
  }
}
function fail(text: string): never {
  console.error(text);
  process.exit(1);
}
if (options.help) {
  console.log(USAGE);
  process.exit();
}
const [address = '', consolePort = String(GAME_PORT)] = (options.demo ? '127.0.0.1' : positionals[0] ?? '').split(':');
if (address && !isIPv4(address)) fail(`"${address}" isn't an address like 192.0.2.20.\n${USAGE}`);
if (positionals.length > 1) fail(USAGE);
if (options.offline && options.page !== undefined) fail("--offline and --page don't go together: either I offer the page, or a web server does.");
/** The console. Until we've found it, the address is empty. */
const them = { address, port: Number(consolePort) };
// Only these two files use packages.
const [{ drawQrCode, qrCodePicture }, { createIdentity, openDoor }] = await Promise.all([import('./qr.ts'), import('./direct.ts')]).catch((error: NodeJS.ErrnoException) => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return fail('Some packages are missing. Run this once: npm ci');
});
const settings = await prepareSettings().catch((error: Error) => fail(error.message));
/** Returns null if the relay offers the page itself. */
async function prepareSettings(): Promise<Settings | null> {
  if (options.offline) return null;
  const known = readSettings(options.settings);
  if (known && options.page === undefined) return known;
  const changed = { ...(known ?? await createIdentity()), page: options.page === undefined || options.page === 'default' ? null : readAddress(options.page) };
  writeSettings(options.settings, changed);
  return changed;
}

const now = (): number => performance.now();
const log = (text: string): void => console.log(`${new Date().toLocaleTimeString('sv')}  ${text}`); // Swedish times look like 20:15:00
const findUs = (): Promise<string> => findOwnAddress(options.demo ? undefined : them.address || undefined);
let ownAddress = await findUs();
if (options.demo) {
  const { MINIGAMES, ONLY_QUESTIONS, serve } = await import('../tests/fake-console.mjs');
  const known = [...MINIGAMES, ...ONLY_QUESTIONS];
  const first = known.find((name) => name.toLowerCase() === (positionals[0] ?? known[0])!.toLowerCase()) ?? fail(`The demo only knows these games: ${known.join(', ').toLowerCase()}.`);
  const minigames = [first, ...MINIGAMES.filter((name) => name !== first)];
  await serve(address, { minigames }).catch((error: Error) => fail(`I can't start the fake console: ${error.message}. Is another demo running?`));
}

/** Without --record, the relay keeps nothing of what the players do. */
const path = options.record ? `${options.captures}/relay-${new Date().toLocaleString('sv').replace(/[ :]/g, '-')}` : null;
if (path) mkdirSync(options.captures, { recursive: true });
const recording = path ? new RecordingWriter(`${path}.pcapng`) : null;
const epoch = (time: number): number => (performance.timeOrigin + time) / 1000;

/** Each player has their own port, like a phone with the app has its own address. */
const open: OpenLink = (receive) => {
  const socket = createSocket('udp4');
  const us = { address: ownAddress, port: 0 };
  const save = (from: typeof us, to: typeof us, payload: Uint8Array): void => recording?.add({ time: epoch(now()), from, to, payload });
  socket.on('listening', () => { us.port = socket.address().port; });
  socket.on('error', () => {}); // The connection notices by itself if nothing arrives.
  socket.on('message', (packet, from) => {
    if (from.address !== them.address || from.port !== them.port) return;
    save(them, us, packet);
    receive(packet, now());
  });
  return {
    send: (packet) => { if (them.address) socket.send(packet, them.port, them.address, (error) => { if (!error) save(us, them, packet); }); },
    close: () => socket.close(),
  };
};

/** How long each swipe and tap took, in milliseconds. */
const latencies: number[] = [];
let reported = 0;
const room = new Room({
  open,
  log,
  onInput(input) {
    if (input.latency !== null) latencies.push(input.latency);
    if (path) appendFileSync(`${path}-inputs.jsonl`, `${JSON.stringify({ ...input, time: epoch(input.time) })}\n`);
  },
});
/** Says how fast the newest swipes and taps were. */
function report(from: number): void {
  const delays = summarize(latencies.slice(from));
  const ms = (value: number): string => `${Math.round(value)} ms`;
  if (delays) log(`${delays.count} swipes and taps, from the finger to the network cable: half of them within ${ms(delays.median)}, 95 % within ${ms(delays.p95)}, the slowest ${ms(delays.worst)}.`);
}

const page = buildPage();
const awake = new StayAwake({ log });
const stayAwake = (): void => awake.tick(room.used, now());
stayAwake();
const timers = [
  setInterval(() => room.tick(now()), TICK),
  setInterval(stayAwake, 1000),
  setInterval(() => {
    report(reported);
    reported = latencies.length;
  }, MINUTE),
];
/** Where phones get the page. Once the relay has looked there, this is the exact address. */
let pageAddress = settings?.page ?? publicPage(options.public);
const linkTo = settings ? await acceptDirectly(settings).catch((error: Error) => fail(`Phones can't connect directly: ${error.message}`)) : await offerPage();
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, stop);

let board: Omit<Board, 'guests'> = { relay: randomUUID(), isDemo: options.demo, console: options.demo ? null : address || null, code: null, address: null, moved: false, isRecorded: options.record, problem: null };
const boardPort = await listen(createBoardServer(buildBoard(), () => ({ ...board, guests: room.guests })), '127.0.0.1', BOARD_PORTS);
console.log(`For a big QR code and a list of who's in, open this on this computer: http://localhost:${boardPort}`);

// Phones that still have the page open can already come back while this waits.
if (!them.address) {
  log("I'm looking for the console in your network. Open Frantics on it, and the QR code comes by itself.");
  them.address = await findGame({
    port: them.port,
    addresses: async () => addressesAround(options.host === ANY_HOST ? await findOwnAddress() : options.host),
    onSilence: () => log(`I haven't found it yet. Is Frantics open on the console? Is this computer in the same network, and without a VPN? If that doesn't help, press Ctrl+C and start me with the console's address, for example ${COMMAND} 192.0.2.20\nOn a PS4, the address is under Settings > Network > View Connection Status. On a PS5, it's under Settings > Network > Connection Status > View Connection Status. I keep looking.`),
  });
  board = { ...board, console: them.address };
}
await waitForGame(open, () => log(`The game doesn't answer at ${them.address}. Is the console on, is Frantics open, and is the address right? I keep trying, and show the QR code as soon as it answers.`));
ownAddress = await findUs(); // maybe this computer has only now changed to the right network
const looking = settings && lookAtPage(settings);
if (looking) await Promise.race([looking, sleep(PATIENCE)]);
invite();
console.log(options.demo ? 'This is a demo without a real console, so your TV shows nothing.' : `Frantics is running on the console at ${them.address}.`);
if (options.offline) console.log("Phones get the page from this computer. There's no HTTPS here, so they can't use tilt or the camera.");
if (path) console.log(`I record this party in the folder ${options.captures}, with the names and photos of the players. Please tell them, and keep these files to yourself.`);
if (awake.isPossible) console.log("This computer stays awake while you play. If it's a laptop, leave the lid open.");
console.log('Press Ctrl+C to stop.');
if (options.host === ANY_HOST) {
  timers.push(watchAddress(ownAddress, findUs, (changed) => {
    ownAddress = changed;
    board = { ...board, moved: true };
    log('This computer has a new address, so the old QR code leads nowhere. Phones that have lost the connection have to scan the new one.');
    invite();
  }));
}
if (settings && looking) await reportPage(settings, await looking);

/** Shows the way to this relay. */
function invite(): void {
  const link = linkTo(options.host === ANY_HOST ? ownAddress : options.host);
  board = { ...board, code: qrCodePicture(link), address: link.includes('#') ? null : link };
  console.log(`Scan this with each phone. It has to be in the same network as this computer.\n\n${drawQrCode(link)}\n\n${link}\n`);
}

/** Looks if the web server has the right page, and where exactly. Phones that already have a copy only find it at this address. */
async function lookAtPage(known: Settings): Promise<Finding> {
  if (known.page === null) return checkPublicPage(pageAddress);
  const finding = await checkPage(pageAddress, page);
  if (finding.isRight && finding.address !== pageAddress) {
    pageAddress = finding.address;
    try {
      writeSettings(options.settings, { ...known, page: pageAddress });
    } catch { /* Then the relay finds it again next time. */ }
  }
  return finding;
}

/** Says what's on the web server. If that's not the right page, somebody may be busy with it, or the internet is down. So this looks again. */
async function reportPage(known: Settings, { isRight, text }: Finding): Promise<void> {
  if (isRight || text !== board.problem) log(text);
  board = { ...board, problem: isRight ? null : text };
  if (!isRight) setTimeout(async () => reportPage(known, await lookAtPage(known)), MINUTE);
}

/** Opens the port for phones that got the page from a web server. Returns what makes the link that leads them there and then to our address. */
async function acceptDirectly(identity: Settings): Promise<(host: string) => string> {
  const door = await openDoor({ identity, host: options.host, ports: DIRECT_PORTS, onPhone: (phone) => admit(phone, room, now), log });
  return (host) => `${pageAddress}#${writeInvitation({ version: version(), address: host, port: door.port, password: identity.password, fingerprint: door.fingerprint })}`;
}

/** Offers the page itself, and everybody in the network can join there. Returns what makes the link to it from our address. */
async function offerPage(): Promise<(host: string) => string> {
  const ports = options.port === undefined ? PORTS : [Number(options.port)];
  const port = await listen(createRelayServer(page, room, now), options.host, ports)
    .catch((error: Error) => fail(`I can't use port ${ports.at(-1)}: ${error.message}. Is the relay already running? Otherwise, try --port 8081.`));
  return (host) => `http://${host}${port === 80 ? '' : `:${port}`}`;
}

function stop(): void {
  for (const timer of timers) clearInterval(timer);
  awake.stop();
  room.close();
  report(0);
  recording?.close();
  process.exit();
}
