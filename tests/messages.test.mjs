import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ByteReader, ByteWriter, FormatError } from '../protocol/bytes.ts';
import { decodeMessage, encodeMessage, identify, messageType, packMessages, screenName, splitMessages } from '../protocol/messages.ts';
import { LEVELS } from '../protocol/tables.ts';
import { readValue, writeValue } from '../protocol/values.ts';
import { message } from './build.mjs';
import { bytes, FULL_STATE, MESSAGES } from './samples.mjs';

const read = (hex, encoding) => readValue(new ByteReader(bytes(hex)), encoding);
const write = (value, encoding) => {
  const writer = new ByteWriter();
  writeValue(writer, encoding, value);
  return writer.finish();
};
const bothWays = (hex, encoding, value) => {
  assert.deepEqual(read(hex, encoding), value, `reading ${hex}`);
  assert.deepEqual(write(value, encoding), bytes(hex), `writing ${value}`);
};
const writeAgain = (captured) => {
  const [raw] = splitMessages(captured);
  assert.deepEqual(encodeMessage(raw.type, decodeMessage(raw).values), captured);
};

// Floats get three decimals and bytes become lists, so that the expected values stay readable.
const simple = (value) => typeof value === 'number' ? Number(value.toFixed(3)) : value instanceof Uint8Array ? [...value]
  : Array.isArray(value) ? value.map(simple) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, simple(v)])) : value;

for (const [hex, name, values] of MESSAGES) {
  test(`captured message: ${name}`, () => {
    const messages = splitMessages(bytes(hex)).map(decodeMessage);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].name, name);
    assert.deepEqual(simple(messages[0].values), values);
    writeAgain(bytes(hex));
  });
}

test('one payload can hold several messages', () => {
  assert.deepEqual(splitMessages(bytes('0000 2300 0100 0c00 01 0000 6b00')).map((m) => decodeMessage(m).name), ['Ready', 'SpawnFinished', 'Shake']);
});

test('state: a full state has every field of the level', () => {
  const { level, values } = decodeMessage(splitMessages(FULL_STATE)[0]);
  assert.equal(Object.keys(values).length, 24 + 2);
  assert.equal(values.isFull, true);
  assert.equal(values.timerSeconds, 1);
  assert.equal(values.swipeDirections, 15);
  assert.equal(screenName(level, values.screen), 'WATCH_TV');
  writeAgain(FULL_STATE);
});

test('state: the extra fields of a level move the shared ones', () => {
  const level = (name) => LEVELS.findIndex((l) => l.name === name);
  const state = (name, hex) => decodeMessage({ type: 100 + 100 * level(name) + 6 + LEVELS[level(name)].messages.indexOf('State'), body: bytes(hex) }).values;
  assert.deepEqual(state('Jog', '17 02'), { screen: 2 });
  assert.deepEqual(state('Rocket', '1b 02'), { screen: 2 });
  assert.deepEqual(state('Walk', '12 01 0300 616263 13 00'), { otherPlayer: 'abc', hasPlayerPanel: false });
});

test('numbers of the messages', () => {
  const names = (type) => { const found = identify(type); return found && [found.level?.name ?? null, found.name]; };
  assert.deepEqual(names(100), ['Cust', 'Buzz']);
  assert.deepEqual(names(111), ['Cust', 'State']);
  assert.deepEqual(names(1007), ['Jog', 'Swipe']);
  assert.deepEqual(names(2209), ['Pass', 'Release']);
  assert.deepEqual(names(25500), [null, 'Hello']);
  assert.deepEqual(names(25506), [null, 'PlayerCard']);
  for (const type of [0, 18, 99, 113, 208, 2210, 2300, 25499, 25507, 65535]) assert.equal(names(type), null, `type ${type}`);
  let known = 0;
  for (let type = 0; type < 0x10000; type++) {
    const found = identify(type);
    if (!found) continue;
    known++;
    assert.equal(messageType(found.name, found.level?.name ?? null), type);
  }
  assert.ok(known > 200);
  assert.throws(() => messageType('PhotoReady', 'Jog'), RangeError);
  assert.throws(() => messageType('PhotoReady', null), RangeError);
});

test('packed numbers: every form at its limits', () => {
  const cases = { '00': 0, 'f0': 240, 'f1 00': 240, 'f1 01': 241, 'f8 ff': 2287, 'f9 0000': 2288, 'f9 ffff': 67823, 'fa f00801': 67824,
    'fa ffffff': 16777215, 'fb 00000001': 16777216, 'fb ffffff7f': 2147483647, 'fb ffffffff': -1 };
  for (const [hex, value] of Object.entries(cases)) {
    // The second way to write 240 is only ever read. A writer takes the shortest one.
    if (hex === 'f1 00') assert.equal(read(hex, 'packed'), value);
    else bothWays(hex, 'packed', value);
  }
  assert.throws(() => read('fc 0000000001', 'packed'), FormatError);
  bothWays('0300 00 f1 90 ff ffffffffffffffff', 'packed list', [0, 384, -1]);
  bothWays('0200 fc 0000000001 fe ffffffffffff1f', 'packed list', [2 ** 32, 2 ** 53 - 1]);
});

test('half floats', () => {
  const cases = { '0000': 0, '003c': 1, '00bc': -1, '0038': 0.5, 'ff7b': 65504, '0100': 2 ** -24, '0004': 2 ** -14, '007c': Infinity, '00fc': -Infinity, '007e': NaN };
  for (const [hex, value] of Object.entries(cases)) bothWays(hex, 'half', value);
  for (let bits = 0; bits < 0x10000; bits++) {
    const hex = Buffer.from([bits & 0xff, bits >> 8]).toString('hex');
    const value = read(hex, 'half');
    if (!Number.isNaN(value)) assert.deepEqual(write(value, 'half'), bytes(hex));
  }
  const nearest = (value) => read(Buffer.from(write(value, 'half')).toString('hex'), 'half');
  assert.equal(nearest(0.1), 0.0999755859375);
  assert.equal(nearest(1.9999), 2); // rounding up can change the exponent
  assert.equal(nearest(65519), 65504);
  assert.equal(nearest(65520), Infinity);
});

test('text', () => {
  bothWays('0000', 'string', '');
  bothWays('0500 5ac3a9 6272', 'string', 'Zébr');
  bothWays('00', 'optional string', null);
  bothWays('01 0000', 'optional string', '');
  assert.throws(() => read('0100 ff', 'string'), FormatError);
});

test('wrong contents are refused with a FormatError', () => {
  assert.throws(() => decodeMessage({ type: 109, body: bytes('00 00') }), /109 PickAnimal: 1 bytes too many/);
  assert.throws(() => decodeMessage({ type: 109, body: bytes('') }), /109 PickAnimal: 1 bytes expected, 0 left/);
  assert.throws(() => decodeMessage({ type: 25504, body: bytes('02') }), /bool with the value 2/);
  assert.throws(() => decodeMessage({ type: 1006, body: bytes('18 00') }), /no state field 24/);
  assert.throws(() => decodeMessage({ type: 9999, body: bytes('00') }), /unknown message 9999/);
  assert.throws(() => splitMessages(bytes('0500 6d00 00')), FormatError);
});

test('values that don\'t fit are refused before anything is sent', () => {
  const wrong = { bool: [1, null], byte: [-1, 256, 1.5, '1'], int32: [2 ** 31], packed: [2 ** 32, NaN], float: ['1', null], half: [undefined], vector: [null, { x: 1 }],
    string: [null, 5, 'x'.repeat(65536)], 'optional string': [undefined], bytes: [[1, 2], new Uint8Array(65536)], 'string list': ['x', [1]], 'packed list': [[0.5]],
    'scene list': [[null], [{ name: 'Cust' }]] };
  for (const [encoding, values] of Object.entries(wrong)) for (const value of values) assert.throws(() => write(value, encoding), TypeError, `${encoding}: ${String(value).slice(0, 20)}`);
  assert.throws(() => encodeMessage(109), /PickAnimal needs animal/);
  assert.throws(() => encodeMessage(9999), RangeError);
});

test('payloads are filled like in the recording', () => {
  // The console's first answer: SpawnFinished twice, a player with a picture, and the level to load.
  const messages = [message(12, new Uint8Array(1)), message(12, new Uint8Array(1)), message(25506, new Uint8Array(9317)), message(25503, new Uint8Array(11))];
  assert.deepEqual(packMessages(messages).map((payload) => payload.length), [1385, 1375, 1375, 1375, 1375, 1375, 1140]);
  assert.deepEqual(packMessages([message(108, new Uint8Array(1396))]).map((payload) => payload.length), [1400]);
  assert.deepEqual(packMessages([message(108, new Uint8Array(1397))]).map((payload) => payload.length), [1375, 45]);
  assert.deepEqual(packMessages([]), []);
});
