// The phone's side: joins, shows the screen that the relay names, and sends what the player does.

import { readInvitation } from '../relay/invitation.ts';
import { cleanName, type FromPhone, type View } from '../relay/messages.ts';
import { Awake } from './awake.ts';
import { Camera, readPhoto } from './camera.ts';
import { Controls } from './controls.ts';
import { openDirect } from './direct.ts';
import { drawFace, FACES } from './face.ts';
import { watchHolds } from './hold.ts';
import { languageSwitch, onLanguage, TEXTS, type Language } from './language.ts';
import { Link } from './link.ts';
import { patch } from './pieces.ts';
import { showCamera, showElsewhere, showHeader, showJoin, showOutdated, showScreen, showUninvited, type Problem } from './screens.ts';
import { openSocket } from './socket.ts';
import { soundOf } from './sounds.ts';
import { Speaker } from './speaker.ts';
import { edit, undoesWhenShaken } from './typing.ts';

/** A new screen ignores taps for a moment, because they were still meant for the old one. */
const TOO_EARLY = 400; // milliseconds
/** How long the page waits before it says that the relay is gone. */
const PATIENCE = 1500; // milliseconds
/** Whoever has touched the phone within this time doesn't have to be told that there's something to do. */
const ATTENTIVE = 3000; // milliseconds
/** After this time, it also says what the browser is doing, for whoever has to find out why. */
const DETAILS = 6000; // milliseconds
/** So many shakes open the box. */
const SHAKES = 3;
/** If the console has missed one of them, the box comes back after this time. */
const BOX_AGAIN = 5000; // milliseconds
/** What the browser stores the seat under. Other pages may come from the same web server, and they share its memory. */
const MEMORY = 'frantics';

const [header, main, notice, flash] = ['header', 'main', 'notice', 'flash'].map((id) => document.getElementById(id)!) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
const awake = new Awake();

/** What the QR code says, if the page comes from a web server. A page that comes from the relay itself doesn't need it. */
const invitation = readInvitation(location.hash.slice(1));
addEventListener('hashchange', () => location.reload()); // another QR code
/** The relay itself has no HTTPS. */
const isFromWebServer = Boolean(invitation) || location.protocol === 'https:';
/** Why nobody can play with this page, if there's a reason. */
const obstacle = invitation
  ? String(invitation.version) !== document.documentElement.dataset.version && 'outdated'
  : isFromWebServer && 'uninvited';
// The browser may have kept an old page, and a reload gets the new one. If that doesn't help, the web server has an old one too.
if (obstacle === 'outdated' && (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).type !== 'reload') location.reload();

// The file from keeper.ts is next to the page, wherever that is. It keeps a copy of this page, and leaves all others on the web server alone.
if (isFromWebServer) navigator.serviceWorker?.register('keeper.js', { scope: location.pathname }).catch(() => {}); // without it, a reload just needs the internet

/** What the browser stores, so that a player gets the seat back after a reload. */
interface Seat {
  /** A random secret. Whoever knows it gets the seat. */
  key: string;
  /** False on the first screen. */
  playing: boolean;
  /** The player has turned the sound off. */
  silent: boolean;
}

/** What a player enters on the first screen. The browser doesn't store it, so everybody starts from scratch each time, as in the app. */
interface Character {
  name: string;
  /** As a data URL. */
  photo: string | null;
  /** The number of the drawing for the TV if there's no camera. */
  face: number;
}

const { key = randomKey(), playing = false, silent = false } = load();
const seat: Seat = { key, playing, silent };
save(); // This also deletes the name and the photo that an older version of the page has stored.
const newCharacter = (): Character => ({ name: '', photo: null, face: Math.floor(Math.random() * FACES) });
let character = newCharacter();
/** What the TV will show. Nobody gets around the photo, except if there's no camera. */
const portrait = (): string | null => character.photo ?? (camera.isMissing ? drawFace(character.face) : null);
const speaker = new Speaker(!seat.silent);

let language: Language = 'en'; // until the end of this file
let view: View | null = null;
/** What the players look like, by their ID, as data URLs. The page only keeps the others' photos until it's closed. */
const photos = new Map<string, string>();
let elsewhere = false;
/** True from the tap on "Join" until the relay answers. */
let joining = false;
/** True from the tap on "Join" until the console has an animal for the player. */
let isNew = false;
let problem: Problem | null = null;
let leaving = false;
/** Which screen is up and since when, and what the player has done on it: shakes, a choice, and coins for it. */
let shown: { name: string; at: number; shakes: number; item: number | null; coins: number } = { name: '', at: 0, shakes: 0, item: null, coins: 0 };
let lostAt: number | null = null;
let touchedAt = -Infinity;

const link = new Link({
  open: (events) => (invitation ? openDirect(invitation, events) : openSocket(events)),
  introduction: () => (joining ? { type: 'join', key: seat.key, name: character.name, photo: portrait()!.split(',')[1]! } : { type: 'back', key: seat.key }),
  onChange(connected) {
    if (connected) lostAt = null;
    else lostAt ??= performance.now();
    render();
  },
  onMessage(message) {
    if (message.type === 'hit') return hit();
    if (message.type === 'unknown') return stopPlaying();
    if (message.type === 'elsewhere') {
      elsewhere = true;
      link.close();
      lostAt = null;
      awake.set(false);
    } else if (message.type === 'photo') photos.set(message.id, `data:image/jpeg;base64,${message.photo}`);
    else {
      view = message.view;
      joining = false;
      if (view.screen.name !== 'connecting') isNew = false;
    }
    render();
  },
});

const controls = new Controls({
  send(message) {
    link.send(message);
    if (message.type === 'launch' && message.shoot) speaker.play('twang');
  },
  onShake() {
    send({ type: 'shake' }, main.querySelector<HTMLElement>('.box'));
    render();
  },
  onChange: render,
});
const camera = new Camera({
  onChange: render,
  onRefusal() {
    problem = 'camera blocked';
    render();
  },
});

function render(): void {
  const texts = TEXTS[language];
  const name = obstacle || (camera.isOpen ? 'camera' : !seat.playing ? 'join' : elsewhere ? 'elsewhere' : view?.screen.name ?? 'connecting');
  const fresh = name !== shown.name;
  if (fresh) {
    shown = { name, at: performance.now(), shakes: 0, item: null, coins: 0 };
    main.replaceChildren(); // nothing of the old screen should get a tap
    document.body.dataset.screen = name;
    leaving = false;
  }
  if (obstacle) return patch(main, [languageSwitch(language), ...(obstacle === 'outdated' ? showOutdated(texts) : showUninvited(texts))]);
  const current: View = view ?? { screen: { name: 'connecting', trouble: null }, name: character.name, animal: null, coins: 0, paused: false, tilt: null };
  patch(header, seat.playing && !elsewhere ? showHeader(current, leaving, !seat.silent, texts) : []);
  if (camera.isOpen) patch(main, showCamera(camera.isOn, texts));
  else if (!seat.playing) patch(main, [languageSwitch(language), ...showJoin(character.name, portrait(), !camera.isMissing, problem, texts)]);
  else if (elsewhere) patch(main, showElsewhere(texts));
  else {
    const { canShake, needsStick, isStill, isSteady } = controls;
    const since = (performance.now() - shown.at) / 1000;
    patch(main, showScreen(current, { ...shown, texts, since, canShake, needsStick, isStill, isSteady, portrait: isNew ? portrait() : null, photos }));
  }
  camera.show(main.querySelector('video'));
  controls.show(name === view?.screen.name ? view : null, fresh);
  speaker.show(name === current.screen.name && !current.paused ? soundOf(current.screen, isNew) : null, fresh, performance.now() - touchedAt < ATTENTIVE);
  const lost = seat.playing && !elsewhere && lostAt !== null ? performance.now() - lostAt : 0;
  notice.hidden = lost < PATIENCE;
  notice.textContent = lost < PATIENCE ? '' : `${texts.unreachable}${lost < DETAILS ? '' : ` (${link.state})`}`;
}
setInterval(() => { if (shown.name === 'countdown' || lostAt !== null) render(); }, 200);

/** The game wants the phone to vibrate: the animal has hit something, there's a trap next to it, or it's about a bomb. */
function hit(): void {
  speaker.play('thud');
  flash.animate([{ opacity: 0.8 }, { opacity: 0 }], { duration: 400, easing: 'ease-out' });
}

function usePhoto(photo: string): void {
  character.photo = photo;
  problem = null;
  flash.animate([{ opacity: 1, background: '#fff' }, { opacity: 0, background: '#fff' }], { duration: 600, easing: 'ease-out' });
}

function join(): void {
  const name = cleanName(character.name);
  problem = !portrait() ? 'no photo' : !name ? 'no name' : null;
  if (problem !== 'no name') {
    document.querySelector<HTMLInputElement>('#name')!.blur(); // The keyboard hides the button for the photo, and on an iPhone it can leave the page shifted.
    scrollTo(0, 0);
  }
  if (name && !problem) {
    character.name = name;
    seat.playing = true;
    save();
    view = null;
    joining = isNew = true;
    awake.set(true);
    controls.start();
    link.open();
  }
  render();
}

function leave(): void {
  link.send({ type: 'leave' });
  stopPlaying();
}

/** Shows the first screen, with nothing in it. */
function stopPlaying(): void {
  link.close();
  lostAt = null;
  awake.set(false);
  seat.playing = false;
  save();
  character = newCharacter();
  render();
}

/** Sends what a button says, and shows that it has been pressed. If the player shakes the phone, the button may be gone already. */
function send(message: FromPhone, button: HTMLElement | null): void {
  link.send(message);
  if (message.type === 'shake') {
    const box = shown;
    if (++box.shakes === SHAKES) setTimeout(() => { box.shakes = 0; render(); }, BOX_AGAIN);
    speaker.play('rattle');
    button?.animate([-12, 10, -6, 0].map((degrees) => ({ transform: `rotate(${degrees}deg)` })), { duration: 250 });
  } else if (!button?.ariaPressed) button?.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 1000 });
}

document.addEventListener('submit', (event) => {
  event.preventDefault();
  if (performance.now() - shown.at >= TOO_EARLY) join();
});

document.addEventListener('click', (event) => {
  const button = (event.target as Element).closest('button');
  if (!button || performance.now() - shown.at < TOO_EARLY) return;
  if (button.id === 'face') {
    character.photo = null; // from a camera that is gone
    character.face = (character.face + 1) % FACES;
  } else if (button.id === 'camera') {
    problem = null;
    if (camera.isAvailable) void camera.open();
    else document.querySelector<HTMLInputElement>('#file')!.click();
  } else if (button.id === 'take') {
    speaker.play('shutter');
    usePhoto(camera.take());
  } else if (button.id === 'back') camera.close();
  else if (button.id === 'here') {
    elsewhere = false;
    awake.set(true);
    link.open();
  } else if (button.id === 'sound') {
    seat.silent = !seat.silent;
    save();
    speaker.isOn = !seat.silent;
    if (!seat.silent) speaker.play('ding'); // so that the player hears that it's on
  } else if (button.id === 'leave') {
    if (leaving) return leave();
    leaving = true;
    setTimeout(() => { leaving = false; render(); }, 3000);
  } else {
    if (button.dataset.item) shown.item = Number(button.dataset.item);
    if (button.dataset.send) send(JSON.parse(button.dataset.send) as FromPhone, button);
  }
  render();
});
watchHolds((button) => send(JSON.parse(button.dataset.hold!) as FromPhone, button));

document.addEventListener('pointerup', () => { touchedAt = performance.now(); });

document.addEventListener('input', ({ target }) => {
  if (!(target instanceof HTMLInputElement)) return;
  if (target.id === 'name') character.name = target.value;
  if (target.id !== 'coins') return;
  shown.coins = Number(target.value);
  render();
});

if (undoesWhenShaken()) {
  document.addEventListener('beforeinput', (event) => {
    const { target } = event;
    if (!(target instanceof HTMLInputElement) || target.id !== 'name' || !event.cancelable || event.isComposing || !edit(target, event)) return;
    event.preventDefault();
    character.name = target.value;
  });
}

document.addEventListener('change', ({ target }) => {
  if (!(target instanceof HTMLInputElement) || target.id !== 'file' || !target.files?.[0]) return;
  readPhoto(target.files[0]).then(usePhoto, () => { problem = 'bad picture'; }).then(render);
  target.value = ''; // otherwise, the same file again wouldn't count
});

document.addEventListener('contextmenu', (event) => event.preventDefault());

function randomKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Some browsers don't let a page store anything. Then a reload costs the seat, but everything else works. */
function load(): Partial<Seat> {
  try {
    return JSON.parse(localStorage.getItem(MEMORY) ?? '{}') as Partial<Seat>;
  } catch {
    return {};
  }
}

function save(): void {
  try {
    localStorage.setItem(MEMORY, JSON.stringify(seat));
  } catch { /* see above */ }
}

if (seat.playing && !obstacle) {
  awake.set(true);
  controls.start();
  link.open();
}
onLanguage((chosen) => {
  language = chosen;
  document.title = TEXTS[language].tab;
  render();
});
