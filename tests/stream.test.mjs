import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MessageStream } from '../protocol/stream.ts';
import { fragments, message, reliable } from './build.mjs';

// PickAnimal carries one small number, so it shows which message arrived.
const select = (number) => message(109, Uint8Array.of(number));
const update = (orderId, number) => ({ kind: 'data', messages: [{ channel: 1, messageId: null, orderId, payloads: [select(number)] }] });
const numbers = ({ messages }) => messages.map((m) => m.values.animal);
const length = (value) => [value.length & 0xff, value.length >> 8];
const text = (string) => [...length(string), ...Buffer.from(string)];
const filler = (size) => Uint8Array.from({ length: size }, (_, i) => i % 251);

test('messages come out in order, and repeats are ignored', () => {
  const stream = new MessageStream(true);
  assert.deepEqual(numbers(stream.receive(reliable(1, select(1)))), [1]);
  assert.deepEqual(numbers(stream.receive(reliable(3, select(3), select(4)))), []);
  assert.deepEqual(numbers(stream.receive(reliable(3, select(3)))), []);
  assert.deepEqual(numbers(stream.receive(reliable(2, select(2)))), [2, 3, 4]);
  assert.deepEqual(numbers(stream.receive(reliable(1, select(1)))), []);
  assert.equal(stream.repeats, 2);
  assert.deepEqual(stream.finish(), { messages: [], problems: [] });
});

test('message IDs start again after 65535', () => {
  const stream = new MessageStream(false);
  assert.deepEqual(numbers(stream.receive(reliable(65534, select(1), select(2), select(3), select(4)))), [1, 2, 3, 4]);
  assert.deepEqual(numbers(stream.receive(reliable(65535, select(2)))), []);
  assert.equal(stream.repeats, 1);
});

test('a missing message is reported once nothing can fill the gap any more', () => {
  const stream = new MessageStream(true);
  const all = [];
  const problems = [];
  for (let id = 1; id <= 40; id++) {
    if (id === 3 || id === 4) continue;
    const result = stream.receive(reliable(id, select(id)));
    all.push(...numbers(result));
    problems.push(...result.problems);
  }
  assert.deepEqual(problems, ['2 missing messages from ID 3 on']);
  assert.deepEqual(all, Array.from({ length: 40 }, (_, i) => i + 1).filter((id) => id !== 3 && id !== 4));
});

test('the end of a recording returns what was still waiting', () => {
  const stream = new MessageStream(true);
  assert.deepEqual(numbers(stream.receive(reliable(2, select(2)))), []);
  const rest = stream.finish();
  assert.deepEqual([numbers(rest), rest.problems], [[2], ['1 missing message from ID 1 on']]);
});

test('state updates: only newer ones count, also after order ID 255', () => {
  const stream = new MessageStream(true);
  const arrived = [[254, 1], [0, 3], [255, 2], [0, 3], [1, 4]].flatMap(([order, number]) => numbers(stream.receive(update(order, number))));
  assert.deepEqual(arrived, [1, 3, 4]);
  assert.equal(stream.late, 2);
});

/** Sends the pieces in pairs with swapped order: 2, 1, 4, 3 and so on. */
function receiveSwapped(pieces) {
  const stream = new MessageStream(true);
  const order = pieces.map((_, i) => ((i ^ 1) < pieces.length ? i ^ 1 : i));
  const results = order.map((i) => stream.receive(reliable(i + 1, pieces[i])));
  return { messages: results.flatMap((r) => r.messages), problems: results.flatMap((r) => r.problems) };
}

test('a photo arrives in pieces and in the wrong order', () => {
  const photo = filler(2894);
  const pieces = fragments(message(108, Uint8Array.from([...length(photo), ...photo, ...text('ZEBRA')])));
  const { messages, problems } = receiveSwapped(pieces);
  assert.deepEqual([pieces.length, messages.length, problems], [4, 1, []]);
  assert.deepEqual([messages[0].name, messages[0].values], ['PhotoAndName', { photo, name: 'ZEBRA' }]);
});

test('a message of more than 64 kB, for which the size field is too small', () => {
  const names = Array.from({ length: 300 }, (_, i) => String(i).padEnd(250, '.'));
  const { messages, problems } = receiveSwapped(fragments(message(25501, Uint8Array.from([...length(names), ...names.flatMap((name) => [...text(name)])]))));
  assert.deepEqual(problems, []);
  assert.deepEqual(messages.map((m) => m.values), [{ scenes: names }]);
});

test('damaged pieces are reported, and the next message still arrives', () => {
  const stream = new MessageStream(true);
  const result = stream.receive(reliable(1, message(17, Uint8Array.of(0, 9, 0, 1)), message(17, Uint8Array.of(7)), message(17, Uint8Array.of(1)), message(9999, Uint8Array.of(1)), select(5)));
  assert.equal(result.problems.length, 4);
  assert.deepEqual(numbers(result), [5]);
});

test('endless big messages are cut off', () => {
  const stream = new MessageStream(true);
  const piece = message(17, Uint8Array.from([0, 0x58, 0x05, ...filler(1368)]));
  const problems = [];
  for (let id = 1; id <= 800; id++) problems.push(...stream.receive(reliable(id, piece)).problems);
  assert.deepEqual(problems, ['big message with more than 1048576 bytes']);
});
