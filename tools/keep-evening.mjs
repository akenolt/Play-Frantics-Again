// Turns a recording that the relay has made into test data, so that the tests can play the same evening again without a console.
//
// Usage, from the project folder:
//   node tools/keep-evening.mjs captures/relay-2026-12-24-22-13-14.pcapng > tests/evenings/2026-12-24.jsonl
//
// Nothing personal is left: names and the game's ID are gone, and a photo is only its size. In the order in which they came, the people
// are called PERSON, PERSON2 and so on, and the computer players COMPUTER, COMPUTER2 and so on. It also leaves out how the players tilted
// their phones and aimed. Each line is a message: the seconds since the start, whose phone it's about, who sent it, its level and name, and
// its values. "Leave" isn't a message. It says when a phone was gone, if the others played on.

import { readFileSync } from 'node:fs';
import { decodeRecording } from '../protocol/recording.ts';
import { readRecording } from './pcapng.mjs';

/** The console notices after this many seconds that a phone is gone. */
const GONE = 5;

const [file] = process.argv.slice(2);
if (!file) {
  console.error('Usage: node tools/keep-evening.mjs <recording.pcapng> > <file.jsonl>');
  process.exit(1);
}

const connections = decodeRecording(readRecording(readFileSync(file)).packets).filter(({ accepted }) => accepted).sort((a, b) => a.start - b.start);
const [{ start }] = connections;
const end = Math.max(...connections.map((connection) => connection.end));

const names = new Map();
const call = (id, name, others) => names.set(id, others === 0 ? name : `${name}${others + 1}`);
for (const [i, { events }] of connections.entries()) {
  const unreadable = events.find((event) => event.problem);
  if (unreadable) throw new Error(`I can't read everything in this recording: ${unreadable.problem}`);
  const { id } = events.find(({ message }) => message?.name === 'Hello').message.values;
  if (names.has(id)) throw new Error('Somebody came back during this evening. The test can only play evenings where everybody joined once.');
  call(id, 'PERSON', i);
}
let computers = 0;
for (const { events } of connections) for (const { message } of events) if (message?.values.isComputer && !names.has(message.values.id)) call(message.values.id, 'COMPUTER', computers++);

const lines = [];
for (const [i, connection] of connections.entries()) {
  const phone = [...names.values()][i];
  const keep = (time, ...line) => lines.push([Number((time - start).toFixed(3)), phone, ...line]);
  for (const { time, from, message } of connection.events) {
    if (!message) continue;
    const { name, level, values } = message;
    if (name === 'Tilt' || (name === 'Launcher' && !values.shoot)) continue;
    const { name: _name, game: _game, session: _session, ...kept } = values;
    if (values.photo) kept.photo = values.photo.length;
    keep(time, from, level ? `${level.name}.${name}` : name, readable(kept));
  }
  if (connection.end < end - GONE) keep(connection.end, 'phone', 'Leave', {});
}
for (const line of lines.sort(([a], [b]) => a - b)) {
  const text = JSON.stringify(line);
  if (/[\da-f]{8}-[\da-f]{4}-/i.test(text)) throw new Error(`There's somebody whom I don't know: ${text}`);
  console.log(text);
}

function readable(value) {
  if (value instanceof Uint8Array) return `0x${Buffer.from(value).toString('hex')}`;
  if (Array.isArray(value)) return value.map(readable);
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, readable(item)]));
  return names.get(value) ?? value;
}
