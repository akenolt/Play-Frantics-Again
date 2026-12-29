// Shows what is in a recording of the game's traffic.
//
// Usage, from the project folder:
//   node tools/decode.mjs captures/r1_join.pcapng               a summary
//   node tools/decode.mjs captures/r1_join.pcapng --messages    every message with its time
//
// Several files can be parts of one recording. The output leaves out names, photos, IDs and addresses.

import { readFileSync } from 'node:fs';
import { screenName } from '../protocol/messages.ts';
import { decodeRecording } from '../protocol/recording.ts';
import { LEVELS } from '../protocol/tables.ts';
import { DISCONNECT_REASONS } from '../protocol/transport.ts';
import { readRecording } from './pcapng.mjs';

const files = process.argv.slice(2).filter((argument) => !argument.startsWith('--'));
const showMessages = process.argv.includes('--messages');
if (files.length === 0) {
  console.error('Usage: node tools/decode.mjs <recording.pcapng> [more files] [--messages]');
  process.exit(1);
}

const recordings = files.map((file) => readRecording(readFileSync(file)));
for (const [i, { notes }] of recordings.entries()) for (const note of notes) console.log(`${files[i]}: ${note}`);
const connections = decodeRecording(recordings.flatMap((r) => r.packets).sort((a, b) => a.time - b.time));
if (connections.length === 0) console.log("No game traffic found. It uses UDP port 7655. Did you record on the PC's Ethernet adapter?");

const players = new Map();
let problems = 0;
for (const [i, connection] of connections.entries()) {
  if (i > 0) console.log();
  console.log(`Connection ${i + 1}: ${headline(connection)}`);
  if (showMessages) for (const event of connection.events) console.log(`${clock(event.time)}  ${event.from.padEnd(7)}  ${describe(event)}`);
  else summarize(connection);
  problems += connection.events.filter((event) => event.problem).length;
}
if (connections.length > 0) console.log(`\n${problems === 0 ? 'Every message could be decoded.' : `Problems: ${problems}`}`);

function headline({ start, end, complete, accepted, packets, events }) {
  const connect = events.find((event) => event.packet?.kind === 'connect')?.packet;
  const refused = events.find((event) => event.from === 'console' && event.packet?.kind === 'disconnect');
  const setup = connect ? `, library ${hex(connect.libraryVersion)}, CRC ${hex(connect.crc)}` : '';
  if (!accepted) return `${clock(start)}, ${refused ? `refused (${reason(refused.packet)})` : 'no answer'}${setup}`;
  return `${clock(start)} to ${clock(end)}, ${complete ? 'accepted' : 'started before the recording'}${setup}, ${packets} packets`;
}

function summarize({ events, repeats }) {
  const counts = { phone: new Map(), console: new Map() };
  for (const { time, from, message, packet, problem } of events) {
    if (message) counts[from].set(title(message), (counts[from].get(title(message)) ?? 0) + 1);
    if (message?.name === 'SceneList') {
      for (const { name, isLoading } of message.values.scenes) if (isLoading) console.log(`  ${clock(time)}  ${LEVELS.find((level) => level.name === name)?.title ?? name}`);
    }
    if (packet?.kind === 'disconnect') console.log(`  ${clock(time)}  ${from} disconnects (${reason(packet)})`);
    if (problem) console.log(`  ${clock(time)}  PROBLEM from the ${from}: ${problem}`);
  }
  for (const from of ['phone', 'console']) {
    if (counts[from].size === 0) continue;
    console.log(`  From the ${from}:`);
    for (const [name, count] of [...counts[from]].sort(([, a], [, b]) => b - a)) console.log(`  ${String(count).padStart(6)} x ${name}`);
  }
  if (repeats > 0) console.log(`  Ignored because they came again or too late: ${repeats}`);
}

function describe({ packet, message, problem }) {
  if (problem) return `PROBLEM: ${problem}`;
  if (packet) return packet.kind === 'connect' ? `connect, library ${hex(packet.libraryVersion)}, CRC ${hex(packet.crc)}` : `disconnect (${reason(packet)})`;
  const values = Object.entries(message.values).map(([name, value]) => `${name}=${show(name, value, message.level)}`);
  return `${title(message)}  ${values.join(', ')}`.trimEnd();
}

function show(name, value, level) {
  if (name === 'photo') return value.length ? `(${value[0] === 0xff && value[1] === 0xd8 ? 'JPG, ' : ''}${value.length} bytes)` : '(none)';
  if (name === 'name' || name === 'session' || name === 'game') return value ? `(${value.length} characters)` : '(empty)';
  if (name === 'screen') return `${value} ${screenName(level, value)}`;
  if (typeof value === 'string') return /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value) ? player(value) : JSON.stringify(value);
  if (typeof value === 'number') return String(Number(value.toFixed(3)));
  if (typeof value !== 'object' || value === null) return String(value);
  if (value instanceof Uint8Array) return `[${value.join(' ')}]`;
  if (Array.isArray(value)) return `[${value.map((item) => show('', item, level)).join(' ')}]`;
  if ('started' in value) return `${value.name}(${['loadAdditively', 'isLoading', 'started'].filter((flag) => value[flag]).join(' ')})`;
  return `(${show('', value.x)}, ${show('', value.y)})`;
}

function player(guid) {
  if (!players.has(guid)) players.set(guid, `player${players.size + 1}`);
  return players.get(guid);
}

function title({ name, level }) {
  return level ? `${level.name}.${name}` : name;
}

function reason({ reason }) {
  return DISCONNECT_REASONS[reason] ?? `reason ${reason}`;
}

function hex(number) {
  return number.toString(16).padStart(8, '0');
}

function clock(time) {
  const date = new Date(time * 1000);
  return `${date.toLocaleTimeString('en-GB')}.${String(date.getMilliseconds()).padStart(3, '0')}`;
}
