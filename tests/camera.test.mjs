// The camera for the photo of a player, without a browser. If the picture really shows up, only a phone can tell.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { brighten, Camera, readPhoto } from '../web/camera.ts';
import { makePortrait } from '../web/portrait.ts';

const SIZE = 256; // pixels
const soon = () => new Promise(setImmediate);
const pixels = (red, green, blue) => Uint8ClampedArray.from({ length: 4 * SIZE * SIZE }, (_, i) => [red, green, blue, 255][i % 4]);

/** Before the player has allowed anything, browsers say no more than this about cameras and microphones. */
const lists = (...kinds) => async () => kinds.map((kind) => ({ kind, deviceId: '', label: '' }));

let listeners;
/** What the page has drawn. */
let drawn;
/** How the browser answers when the page wants the camera, and what the page wanted. */
let answer;
let wishes;
/** What the camera has told the page. */
let news;

class Stream {
  running = true;
  getTracks() { return [{ stop: () => { this.running = false; } }]; }
}

/** Stands for the element on the page. As soon as `starts` is called, the player sees something. */
class Video {
  srcObject = null;
  muted = false;
  constructor(width, height) { Object.assign(this, { videoWidth: width, videoHeight: height }); }
  async play() {}
  starts() { this.onplaying(); }
}

/** Opens the camera and shows it, like the page does. */
async function open(video = new Video(480, 640)) {
  const camera = new Camera({
    onChange() {
      news.push(camera.isOn ? 'on' : camera.isOpen ? 'open' : 'closed');
      camera.show(camera.isOpen ? video : null);
    },
    onRefusal: () => news.push('refused'),
  });
  camera.open();
  camera.show(video);
  await soon();
  return { camera, video };
}

beforeEach(() => {
  [listeners, drawn, wishes, news] = [{}, [], [], []];
  answer = async () => new Stream();
  const pen = {
    drawImage: (...values) => drawn.push(values),
    getImageData: () => ({ data: pixels(200, 200, 200) }),
    putImageData() {},
  };
  globalThis.document = {
    hidden: false,
    addEventListener: (name, listener) => { listeners[name] = listener; },
    createElement: () => ({ getContext: () => pen, toDataURL: (type, quality) => `data:${type};base64,${'A'.repeat(Math.round(100 * quality))}` }),
  };
  navigator.mediaDevices = { enumerateDevices: lists('audioinput', 'videoinput'), getUserMedia: (wish) => { wishes.push(wish); return answer(); } };
  mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
  mock.timers.reset();
  delete globalThis.document;
  delete globalThis.createImageBitmap;
  delete navigator.mediaDevices;
});

test('shows what the front camera sees, and one tap keeps the square in the middle', async () => {
  const { camera, video } = await open();
  assert.deepEqual(wishes, [{ video: { facingMode: 'user' } }]);
  assert.deepEqual([camera.isOpen, camera.isOn, video.muted], [true, false, true], 'the picture is still on its way');
  video.starts();
  mock.timers.tick(60_000);
  assert.equal(camera.isOn, true, 'the player can take as long as they want');

  const { srcObject: stream } = video;
  assert.match(camera.take(), /^data:image\/jpeg;base64,A/);
  assert.deepEqual(drawn, [[video, 0, 80, 480, 480, 0, 0, SIZE, SIZE]]);
  assert.deepEqual([camera.isOpen, stream.running], [false, false], 'nobody films the player any longer than necessary');
  assert.deepEqual(news, ['open', 'on']);
});

test('goes off if the player goes back, even while the browser still asks', async () => {
  let allow;
  answer = () => new Promise((resolve) => { allow = resolve; });
  const { camera, video } = await open();
  camera.close();
  const stream = new Stream();
  allow(stream);
  await soon();
  assert.deepEqual([stream.running, video.srcObject, camera.isOpen, news], [false, null, false, []]);

  // Another try has nothing to do with the ones before it.
  camera.open();
  allow(new Stream());
  await soon();
  assert.equal(camera.isOpen, true);
  camera.close();
  mock.timers.tick(3000);
  camera.open();
  allow(new Stream());
  await soon();
  mock.timers.tick(3000);
  assert.deepEqual([camera.isOpen, camera.isAvailable, news], [true, true, ['open', 'open']]);
});

test('goes off when the player looks at something else', async () => {
  const { camera, video } = await open();
  video.starts();
  listeners.visibilitychange();
  assert.equal(camera.isOpen, true, 'the page is still there');
  document.hidden = true;
  listeners.visibilitychange();
  assert.deepEqual([camera.isOpen, video.srcObject.running, news.at(-1)], [false, false, 'closed']);
  listeners.visibilitychange();
  assert.equal(news.length, 3, 'only once');
});

test('says so if the browser refuses, and does not ask again', async () => {
  answer = async () => { throw new Error('NotAllowedError'); };
  const { camera } = await open();
  assert.deepEqual([news, camera.isOpen, camera.isAvailable, camera.isMissing], [['refused'], false, false, false]);
});

test('finds out if there is a camera at all, without asking the player', async () => {
  const look = async (list) => {
    if (navigator.mediaDevices) navigator.mediaDevices.enumerateDevices = list;
    let calls = 0;
    const camera = new Camera({ onChange: () => { calls++; } });
    await soon();
    assert.equal(calls, camera.isMissing ? 1 : 0, 'the page only has to change without a camera');
    return camera.isMissing;
  };
  assert.deepEqual([await look(lists('audioinput', 'videoinput')), await look(lists('audioinput', 'audiooutput')), await look(lists())], [false, true, true]);
  assert.equal(await look(async () => { throw new Error('no list'); }), false, 'in doubt, there is one');
  delete navigator.mediaDevices;
  assert.equal(await look(), false, 'without HTTPS, browsers say nothing');
  assert.deepEqual(wishes, []);
});

test('notices when the camera is gone', async () => {
  answer = async () => { throw Object.assign(new Error(), { name: 'NotFoundError' }); };
  const { camera } = await open();
  assert.deepEqual([news, camera.isOpen, camera.isMissing], [['closed'], false, true]);
});

test('gives up if the picture never comes', async () => {
  const { camera, video } = await open();
  mock.timers.tick(4900);
  assert.equal(camera.isOpen, true);
  mock.timers.tick(200);
  assert.deepEqual([news, camera.isOpen, camera.isAvailable, video.srcObject.running], [['open', 'refused'], false, false, false]);
});

test('without HTTPS, browsers have no camera for the page', () => {
  assert.equal(new Camera({}).isAvailable, true);
  delete navigator.mediaDevices;
  assert.equal(new Camera({}).isAvailable, false);
});

test("reads photos from the phone's camera app", async () => {
  const picture = { width: 4000, height: 3000, close() { this.closed = true; } };
  globalThis.createImageBitmap = async () => picture;
  assert.match(await readPhoto(new Blob()), /^data:image\/jpeg/);
  assert.deepEqual([drawn, picture.closed], [[[picture, 500, 0, 3000, 3000, 0, 0, SIZE, SIZE]], true]);
  globalThis.createImageBitmap = async () => { throw new Error('no picture'); };
  await assert.rejects(readPhoto(new Blob()));
});

test('makes a file that is small enough, with as much quality as possible', () => {
  /** Finds out which quality the page takes if a file with the best one has so many bytes. */
  const qualityOf = (bytes) => {
    let last;
    document.createElement = () => ({
      getContext: () => ({}),
      toDataURL(type, quality) {
        assert.ok(quality >= 0 && quality <= 1, 'browsers would ignore anything else');
        last = quality;
        return `data:${type};base64,${'A'.repeat(Math.ceil(bytes * Math.max(quality, 0.01) / 0.75 * 4 / 3))}`;
      },
    });
    makePortrait(() => {});
    return last;
  };
  assert.deepEqual([1000, 5900, 8900, 17_900, 1_000_000].map(qualityOf), [0.75, 0.75, 0.5, 0.25, 0]);
});

test('makes dark photos brighter, but no others', () => {
  const after = (...color) => {
    const photo = pixels(...color);
    brighten(photo);
    assert.ok(photo.every((value, i) => value === photo[i % 4]), 'the same everywhere');
    return [...photo.subarray(0, 4)];
  };
  assert.deepEqual(after(100, 80, 60), [100, 80, 60, 255]);
  assert.deepEqual(after(40, 30, 20), [80, 60, 40, 255], 'twice as bright, but the same colour');
  assert.deepEqual(after(10, 10, 10), [35, 35, 35, 255], 'there is a limit');
  assert.deepEqual(after(0, 0, 0), [0, 0, 0, 255]);

  // A dark wall behind a face with enough light doesn't matter.
  const face = pixels(10, 10, 10);
  for (let y = 60; y < 196; y++) face.fill(150, 4 * (y * SIZE + 60), 4 * (y * SIZE + 196));
  const before = face.slice();
  brighten(face);
  assert.deepEqual(face, before);
});
