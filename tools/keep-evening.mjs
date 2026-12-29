// Turns a recording that the relay has made into test data, so that the tests can play the same evening again without a console.
//
// Usage, from the project folder:
//   node tools/keep-evening.mjs captures/relay-2026-12-24-22-13-14.pcapng > tests/evenings/2026-12-24.jsonl
//
// It keeps the longest connection, so it's for evenings with one phone. Nothing personal is left: names and the game's ID are gone, a
// photo is only its size, and the players are called PERSON, COMPUTER, COMPUTER2 and so on. It also leaves out how the player tilted
// the phone and aimed. Each line is a message: the seconds since the start, who sent it, its level and name, and its values.

import { readFileSync } from 'node:fs';
import { decodeRecording } from '../protocol/recording.ts';
import { readRecording } from './pcapng.mjs';

const [file] = process.argv.slice(2);
if (!file) {
  console.error('Usage: node tools/keep-evening.mjs <recording.pcapng> > <file.jsonl>');
  process.exit(1);
}

const [evening] = decodeRecording(readRecording(readFileSync(file)).packets).sort((a, b) => b.events.length - a.events.length);
const unreadable = evening.events.find((event) => event.problem);
if (unreadable) throw new Error(`I can't read everything in this recording: ${unreadable.problem}`);
const messages = evening.events.filter((event) => event.message);

const names = new Map([[messages.find((event) => event.message.name === 'Hello').message.values.id, 'PERSON']]);
for (const { message: { values } } of messages) {
  if (values.isComputer && !names.has(values.id)) names.set(values.id, names.size === 1 ? 'COMPUTER' : `COMPUTER${names.size}`);
}

for (const { time, from, message: { name, level, values } } of messages) {
  if (name === 'Tilt' || (name === 'Launcher' && !values.shoot)) continue;
  const { name: _name, game: _game, session: _session, ...kept } = values;
  if (values.photo) kept.photo = values.photo.length;
  const line = JSON.stringify([Number((time - evening.start).toFixed(3)), from, level ? `${level.name}.${name}` : name, readable(kept)]);
  if (/[\da-f]{8}-[\da-f]{4}-/i.test(line)) throw new Error("There's a player whom I don't know. Did more than one phone play?");
  console.log(line);
}

function readable(value) {
  if (value instanceof Uint8Array) return `0x${Buffer.from(value).toString('hex')}`;
  if (Array.isArray(value)) return value.map(readable);
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, readable(item)]));
  return names.get(value) ?? value;
}
