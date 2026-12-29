import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { FormatError } from '../protocol/bytes.ts';
import { decodeRecording } from '../protocol/recording.ts';
import { readRecording } from '../tools/pcapng.mjs';
import { pcapng, recorded } from './build.mjs';
import { bytes, PACKETS, PLAYER } from './samples.mjs';

const START = 1_790_000_000;
const SECOND_PORT = { address: '192.0.2.10', port: 50001 };

// The start of tonight's connection: refused, then accepted on a new port.
const joining = [
  recorded(START, 'phone', PACKETS.connectSetup1),
  recorded(START + 0.001, 'console', PACKETS.refusal),
  recorded(START + 1.088, 'phone', PACKETS.connectOriginal, SECOND_PORT),
  recorded(START + 1.089, 'console', PACKETS.consolePing, SECOND_PORT),
  recorded(START + 1.119, 'phone', PACKETS.introduction, SECOND_PORT),
  recorded(START + 1.804, 'phone', PACKETS.playerLoaded, SECOND_PORT),
];
const names = (connection) => connection.events.map((e) => e.message?.name ?? e.packet?.kind ?? e.problem);

test('joining: one refused and one accepted connection', () => {
  const [refused, accepted, ...rest] = decodeRecording(joining);
  assert.equal(rest.length, 0);
  assert.deepEqual([refused.accepted, refused.complete, names(refused)], [false, true, ['connect', 'disconnect']]);
  assert.deepEqual([accepted.accepted, accepted.complete, names(accepted)], [true, true, ['connect', 'Ready', 'Hello', 'ScenesLoaded']]);
  assert.deepEqual([accepted.packets, accepted.pings], [4, 1]);
});

test('two overlapping recordings count every packet once', () => {
  const twice = joining.flatMap((packet) => [packet, packet]);
  assert.deepEqual(decodeRecording(twice), decodeRecording(joining));
});

test('a recording that starts in the middle, with a damaged packet and other traffic', () => {
  const other = { ...recorded(START, 'phone', bytes('ff')), to: { address: '192.0.2.99', port: 53 } };
  const [connection, ...rest] = decodeRecording([other, recorded(START, 'phone', bytes('0001 02')), recorded(START + 1, 'phone', PACKETS.tilt), recorded(START + 2, 'phone', PACKETS.playerLoaded)]);
  assert.equal(rest.length, 0);
  assert.deepEqual([connection.complete, connection.accepted], [false, true]);
  assert.deepEqual(names(connection), ['2 bytes expected, 1 left', 'Tilt', 'ScenesLoaded']);
});

for (const options of [{}, { resolution: 9 }, { little: false }, { vlan: true }]) {
  test(`pcapng: reads what was written, ${JSON.stringify(options)}`, () => {
    const { packets, notes } = readRecording(pcapng(joining, options));
    assert.deepEqual(notes, []);
    assert.deepEqual(packets, joining);
  });
}

test('pcapng: a file that is still being written', () => {
  const file = pcapng(joining);
  const { packets, notes } = readRecording(file.subarray(0, file.length - 10));
  assert.deepEqual(packets, joining.slice(0, -1));
  assert.match(notes.join(), /ends in the middle/);
});

test('pcapng: other files are refused', () => {
  assert.throws(() => readRecording(bytes('')), FormatError);
  assert.throws(() => readRecording(bytes('d4c3b2a1 02000400 00000000 00000000')), /not a pcapng file/);
});

const folder = mkdtempSync(join(tmpdir(), 'frantics-'));
after(() => rmSync(folder, { recursive: true }));
const file = join(folder, 'joining.pcapng');
writeFileSync(file, pcapng([...joining, recorded(START + 2, 'console', PACKETS.combined, SECOND_PORT), recorded(START + 3, 'phone', PACKETS.tilt, SECOND_PORT)]));
const decode = (...options) => execFileSync(process.execPath, ['tools/decode.mjs', file, ...options], { encoding: 'utf8' });

test('command line: the summary', () => {
  const output = decode();
  assert.match(output, /^Connection 1: .*refused \(CRCMismatch\), library 01000300, CRC 1e52e2b7$/m);
  assert.match(output, /^Connection 2: .*accepted, library 01000300, CRC 8b8c60b5, 6 packets$/m);
  assert.match(output, /^ +1 x Hello$/m);
  assert.match(output, /PROBLEM from the console: 49 missing messages from ID 1 on/);
  assert.match(output, /^Problems: 1$/m);
});

test('command line: every message, without anything private', () => {
  const output = decode('--messages');
  assert.match(output, /phone {4}Hello {2}id=player1, product="MobilesV2", build=22241/);
  assert.match(output, /phone {4}ScenesLoaded {2}scenes=\["Cust"\]/);
  assert.match(output, /phone {4}Rocket\.Tilt {2}x=-0\.443, y=0, upsideDown=false/);
  assert.match(output, /console {2}Cust\.State {2}takenAnimals=\[0 6 2\]/);
  assert.ok(!output.includes(PLAYER) && !output.includes('192.0.2.'));
});
