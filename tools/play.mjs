// Joins the game with a scripted player and keeps it there for a while. It shows whether a console accepts our client at all.
//
// Usage, from the project folder:
//   node tools/play.mjs <address of the console> [--minutes 5] [--name ROBOT] [--animal Elk] [--record]
// The tests also use a port after the address, --quick (short pauses) and --captures <folder>.
//
// With --record, it saves its traffic in captures/, with the names and photos of everybody in the game. To look at it:
//   node tools/decode.mjs <file> --messages

import { createSocket } from 'node:dgram';
import { mkdirSync, readFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { ANIMALS } from '../protocol/animals.ts';
import { Connection, SETUPS } from '../protocol/connection.ts';
import { Session } from '../protocol/session.ts';
import { GAME_PORT } from '../protocol/transport.ts';
import { playerId } from '../relay/player-id.ts';
import { RecordingWriter } from './pcapng.mjs';
import { ScriptedPlayer } from './scripted-player.mjs';

const { values: options, positionals: [target = ''] } = parseArgs({
  allowPositionals: true,
  options: {
    minutes: { type: 'string', default: '5' },
    name: { type: 'string', default: 'ROBOT' },
    animal: { type: 'string' },
    record: { type: 'boolean', default: false },
    captures: { type: 'string', default: 'captures' },
    quick: { type: 'boolean', default: false },
  },
});
const pace = options.quick ? 0.05 : 1;
const [address, port = GAME_PORT] = target.split(':');
const minutes = Number(options.minutes);
const animal = options.animal === undefined ? undefined : ANIMALS.findIndex((name) => name.toLowerCase() === options.animal.toLowerCase());
if (!isIPv4(address) || !(minutes > 0) || animal === -1) {
  console.error('Usage: node tools/play.mjs <address of the console, like 192.0.2.20> [--minutes 5] [--name ROBOT] [--animal Elk] [--record]');
  console.error(`The animals: ${ANIMALS.join(', ')}`);
  process.exit(1);
}

const time = new Date().toLocaleString('sv').replace(/[ :]/g, '-'); // Swedish dates start with the year
const path = options.record ? `${options.captures}/play-${time}-${options.name.replace(/[^\p{L}\p{N}]/gu, '_')}.pcapng` : null;
if (path) mkdirSync(options.captures, { recursive: true });
const recording = path ? new RecordingWriter(path) : null;
const photo = readFileSync(new URL('robot.jpg', import.meta.url));
const start = performance.now();
const log = (text) => {
  const seconds = (performance.now() - start) / 1000;
  console.log(`${String(Math.floor(seconds / 60)).padStart(2, '0')}:${(seconds % 60).toFixed(1).padStart(4, '0')}  ${text}`);
};

let result;
for (const setup of SETUPS) {
  log(`I connect to ${address} with ${setup.name}.`);
  result = await play(setup);
  if (result.reason !== 'CRCMismatch' || setup === SETUPS.at(-1)) break;
  log("The console doesn't accept this setup. That's normal, I try the next one.");
  await sleep(1000 * pace); // like the app
}
recording?.close();
console.log();
console.log(result.passed ? `PASSED: connected for ${minutes} minutes with a finished character.` : `FAILED: ${explain(result)}`);
if (path) console.log(`Recording: ${path}`);
process.exitCode = result.passed ? 0 : 1;

/** Plays until the time is over or the connection ends. */
function play(setup) {
  return new Promise((resolve) => {
    const socket = createSocket('udp4');
    let networkError = null;
    let timer;
    const finish = (outcome) => {
      clearInterval(timer);
      process.off('SIGINT', stop);
      socket.close();
      resolve({ networkError, ...outcome });
    };
    const stop = () => finish({ reason: 'stopped' });
    socket.on('error', (error) => { networkError = error.code; }); // Linux reports closed ports like this, Windows doesn't.
    process.on('SIGINT', stop);

    socket.connect(Number(port), address, (error) => {
      if (error) return finish({ reason: 'no answer', networkError: error.code });
      const [us, them] = [socket.address(), { address, port: Number(port) }];
      const save = (from, to, payload) => recording?.add({ time: (performance.timeOrigin + performance.now()) / 1000, from, to, payload });
      const connection = new Connection({ setup, transmit: (packet) => {
        save(us, them, packet);
        socket.send(packet);
      } });
      const session = new Session(connection, playerId(options.name));
      const player = new ScriptedPlayer({ session, name: options.name, photo, animal, log, pace });
      let finishedAt = null;
      let nextReport = 1;
      session.introduce(performance.now());

      socket.on('message', (packet) => {
        const now = performance.now();
        save(them, us, packet);
        const before = connection.state;
        const { messages, problems } = connection.receive(packet, now);
        if (before === 'connecting' && connection.state === 'connected') log('Connected.');
        for (const problem of problems) log(`I can't read a packet: ${problem}`);
        for (const message of messages) {
          session.receive(message, now);
          if (message.name === 'SceneList') log(`The console wants to see: ${message.values.scenes.map((scene) => scene.name).join(', ')}`);
        }
      });

      const tick = () => {
        const now = performance.now();
        connection.tick(now);
        if (connection.state === 'closed') return finish({ ...connection.ending, welcome: session.players.size > 0 });
        if (connection.state === 'connecting') return;
        session.tick(now);
        player.tick(now);
        if (player.stuck) return finish({ reason: 'stuck', stuck: player.stuck });
        if (!player.finished) return;
        if (finishedAt === null) log(`I stay for ${minutes} minutes.`);
        finishedAt ??= now;
        const stayed = (now - finishedAt) / 60_000;
        if (stayed >= minutes) {
          connection.leave();
          return finish({ passed: true });
        }
        if (stayed >= nextReport) {
          log(`Still connected after ${nextReport} ${nextReport === 1 ? 'minute' : 'minutes'}.`);
          nextReport++;
        }
      };
      tick();
      timer = setInterval(tick, 10);
    });
  });
}

function explain({ by, reason, welcome, stuck, networkError }) {
  if (reason === 'stopped') return 'stopped by you.';
  if (reason === 'stuck') return `I waited for ${stuck}, but it didn't come.`;
  if (reason === 'no answer') return `no answer from ${address}${networkError ? ` (${networkError})` : ''}. Is Frantics open and showing how to join? Is the address right?`;
  if (reason === 'silence') return 'the console stopped answering for five seconds.';
  if (reason === 'Ok' && !welcome) return 'the console turned the player away. Are there four players already, or is a game running?';
  if (reason === 'Ok') return `the console ended the connection. Did ${options.name} join a second time?`;
  return `the ${by} ended the connection (${reason}).`;
}
