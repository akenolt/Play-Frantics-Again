// Decides what a phone shows, from what the console has said. See "What the phone shows" in docs/protocol.md.

import { ANIMALS } from '../protocol/animals.ts';
import type { Session, Values } from '../protocol/session.ts';
import { LEVELS } from '../protocol/tables.ts';
import { spotsOnFloor } from './floors.ts';
import { ITEMS } from './items.ts';
import type { Runner, Screen, Spot, Task, Tilt } from './messages.ts';

/** The sabotages that a level has. The console leaves the choice to the phone. */
const ARSENALS: Readonly<Record<string, readonly number[]>> = {
  Jog: [254, 12, 14], Trappy: [254, 12], Lock: [254, 12], Ice: [254, 14, 12], Bouncy: [254, 12, 100], Flap: [254, 14], Bike: [254], Final: [140],
};
/** On these screens, the phone has nothing to do. */
const PASSIVE: readonly (string | null)[] = [
  null, 'NOTHING', 'OPENING', 'WATCH_TV', 'GAME_OFF', 'HEADING', 'FOX_SPEAKS', 'COMING_BACK', 'CRASHED', 'TOO_FEW_COINS', 'COUNTDOWN', 'NO_CONNECTION',
];
/** The secret missions by their numbers. */
const TASKS: readonly Task[] = ['help', 'hinder', 'coins', 'third', 'special'];

const titleOf = (level: string | null): string | null => LEVELS.find(({ name }) => name === level)?.title ?? null;

/** The level that is on top. */
export function currentLevel(session: Session): string | null {
  return session.levels.at(-1) ?? null;
}

/** How the console wants to know the phone's tilt right now. */
export function tiltOf(session: Session): Tilt | null {
  const name = currentLevel(session);
  return name !== null && session.state(name).wantsTilt ? LEVELS.find((level) => level.name === name)?.tilt ?? null : null;
}

/** Picks one of the level's sabotages at random, like the app. Returns null if it has none. */
export function pickWeapon(level: string | null, random: () => number): number | null {
  const arsenal = ARSENALS[level ?? ''] ?? [];
  return arsenal[Math.floor(random() * arsenal.length)] ?? null;
}

/** What the console doesn't tell us. */
export interface Own {
  readonly name: string;
  /** The player has confirmed the animal. */
  readonly confirmed: boolean;
  /** The player has shaken often enough to open the box. */
  readonly opened: boolean;
  /** The player likes how the character looks. */
  readonly keepsLook: boolean;
  /** The sabotage that the player can use now. */
  readonly weapon: number | null;
  /** The player has answered the fox's call. */
  readonly answered: boolean;
}

/** What the player sees while the connection to the console works. */
export function screenOf(session: Session, own: Own): Screen {
  const level = currentLevel(session);
  if (level === null) return { name: 'connecting', trouble: null };
  const screen = session.screen(level);
  if (screen === 'HOLD_TO_SKIP') return { name: 'skip' }; // probably also comes on the avatar screen
  if (level === 'Cust') return avatarScreen(session, own);
  const state = session.state(level);
  const game = titleOf(level);
  switch (screen) {
    case 'SWIPING': return { name: 'swipe' };
    // In ParaChuChu, the button opens the parachute, maybe also while the animal tumbles or holds dynamite.
    case 'BIG_BUTTON': case 'PARACHUTE': case 'TUMBLING': case 'HOLDING_BOMB': return { name: 'play', game, button: state.buttonWorks ? 'free' : 'blocked' };
    case 'TILT_ONLY': case 'PULLED': return { name: 'play', game, button: null };
    case 'LAUNCHER': return { name: 'launcher', kind: level === 'Chair' ? 'chair' : 'cannon', ready: state.launcherWorks === true };
    case 'HOLD_STEADY': return { name: 'calibrate', tilt: LEVELS.find(({ name }) => name === level)?.tilt ?? 'sideways' };
    case 'WAITING': case 'BID_MADE': return { name: 'waiting' };
    case 'BIDDING': return { name: 'auction', items: [...state.items as Uint8Array].map((item) => ITEMS[item] ?? 'Surprise'), money: state.money as number };
    case 'ITEM_WON': case 'ITEM_LOST': return { name: 'result', won: screen === 'ITEM_WON', of: 'auction' };
    case 'ROUND_WON': case 'ROUND_LOST': return { name: 'result', won: screen === 'ROUND_WON', of: 'round' };
    case 'GAME_WON': case 'GAME_LOST': return { name: 'result', won: screen === 'GAME_WON', of: 'game' };
    case 'NEXT_GAME': return { name: 'ready', game: null }; // The Walk goes on when everybody is ready
    case 'PHONE_RINGS':
      if (!own.answered) return { name: 'call' };
      // Falls through. The console doesn't change the screen when the player answers.
    case 'FOX_ON_PHONE': case 'MISSION_ARRIVES': case 'MISSION_OPEN':
      return { name: 'mission', task: TASKS[state.mission as number] ?? 'special', game: titleOf(state.nextGame as string | null), target: playersOf(session, [state.target], own)[0] ?? null };
    case 'TWO_CROWNS': return { name: 'crowns', count: 2 };
    case 'ONE_CROWN': return { name: 'crowns', count: 1 };
    case 'NO_CROWN': return { name: 'crowns', count: 0 };
    case 'GIVE_PART': {
      const isMe = ({ id }: Runner): boolean => id === session.playerId;
      return { name: 'give', runners: playersOf(session, state.playing, own).toSorted((a, b) => Number(isMe(a)) - Number(isMe(b))), me: session.playerId };
    }
    case 'TRAP_ON_FIELD': return { name: 'trap', kind: state.nextTrap === 1 ? 'spring' : 'bomb', map: 'field', rows: fieldOf(state) };
    case 'TRAP_ON_FLOOR': return { name: 'trap', kind: 'spring', map: 'floor', rows: spotsOnFloor(state.round as number) };
    case 'AT_FINISH': return { name: 'finish', place: state.racePlace as number };
    case 'SABOTAGE_PAUSE': return { name: 'countdown', seconds: state.sabotagePause as number };
    case 'OUT': {
      const runners = playersOf(session, state.alive, own).filter((runner) => runner.id !== session.playerId);
      if (own.weapon !== null && !state.noSabotage && runners.length > 0) return { name: 'sabotage', weapon: ITEMS[own.weapon]!, runners };
      return { name: 'watch', game, missing: false };
    }
  }
  if (state.wantsReady) return { name: 'ready', game: game ?? level }; // comes last: whoever returns to a running game may still have it
  return { name: 'watch', game, missing: !PASSIVE.includes(screen) };
}

function avatarScreen(session: Session, own: Own): Screen {
  const { takenAnimals, isDone, joined, noShaking } = session.state('Cust');
  const screen = session.screen('Cust');
  const allDone = screen === 'ALL_DONE';
  // After The Grand Finale, the console says at once that everybody is done, because it still knows their names and photos. But all
  // characters are in boxes again, and the next game can't start until the last one is open (likely).
  const isOut = allDone || (isDone && own.opened);
  // For the console, a character is finished as soon as it's out of the box, and after the last one, it goes on at once. The phone doesn't.
  if (isOut && !own.keepsLook && !noShaking) return { name: 'look' };
  if (allDone) return { name: 'start', players: playersOf(session, joined, own) };
  if (noShaking) return { name: 'watch', game: null, missing: false }; // the game has started
  // About to come. After a game, that takes two seconds, and nobody should think that the phone has lost the console.
  if (screen !== 'MAKE_CHARACTER') return session.loads > 1 ? { name: 'watch', game: null, missing: false } : { name: 'connecting', trouble: null };
  if (isOut) return { name: 'waiting' };
  if (own.confirmed) return { name: 'box' };
  const mine = animalOf(session);
  if (mine === null) return { name: 'connecting', trouble: null }; // the console is about to choose one
  const taken = [...takenAnimals as Uint8Array];
  return { name: 'animal', animals: ANIMALS.map((name, number) => ({ number, name, state: number === mine ? 'mine' : taken.includes(number) ? 'taken' : 'free' })) };
}

/** The number of the player's own animal, or null if they don't have one yet. */
export function animalOf(session: Session): number | null {
  const animal = session.players.get(session.playerId)?.animal as number | undefined;
  return animal === undefined || animal < 0 ? null : animal;
}

/**
 * The map of Trappy Fields. The game counts the rows from the start, and we from the far end, where the soup stands behind the last one. We
 * don't offer the first row and the place in front of the soup, because a trap there wouldn't be fair.
 */
function fieldOf(state: Values): Spot[][] {
  const [width, height] = [state.columns, state.rows] as [number, number];
  /** Each of these lists has the places of its things: x, y, x, y and so on. */
  const has = (list: string, x: number, y: number): boolean => (state[list] as Uint8Array).some((value, i, all) => i % 2 === 0 && value === x && all[i + 1] === y);
  return Array.from({ length: height + 1 }, (_, row) => Array.from({ length: width }, (_, x): Spot => {
    const y = height - row;
    if (has('soup', x, y)) return 'goal';
    if (y === height) return 'outside';
    if (has('walls', x, y)) return 'wall';
    if (has('spikes', x, y)) return 'spikes';
    if (has('starts', x, y)) return 'start';
    return y === 0 || has('soup', x, y + 1) ? 'closed' : 'free';
  }));
}

/** Players by their IDs. The console tells everybody a new name, except the player who has chosen it. */
function playersOf(session: Session, ids: unknown, own: Own): Runner[] {
  return (Array.isArray(ids) ? ids as string[] : []).flatMap((id) => {
    const player = session.players.get(id);
    const name = id === session.playerId ? own.name : player?.name as string;
    return player ? [{ id, name, animal: ANIMALS[player.animal as number] ?? '?' }] : [];
  });
}
