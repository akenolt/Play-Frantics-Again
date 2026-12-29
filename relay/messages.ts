// What a phone's page and the relay say to each other, as JSON over a WebSocket. Both sides use this file.
//
// The page knows nothing about the game's own messages. The relay tells it which screen to show, and it tells the relay what the
// player does.

import type { Way } from './channels.ts';

const LONGEST_NAME = 16; // as in the app

/** The TV can't show everything that a phone can type. Returns null if nothing is left. */
export function cleanName(name: string): string | null {
  const clean = name.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\p{P} ]/gu, '').replace(/ +/g, ' ').trim();
  return [...clean].slice(0, LONGEST_NAME).join('').trim() || null;
}

/** What the TV shows for a player: a photo, or a drawing in place of it. */
export const PHOTO_SIZE = 256; // pixels, as in the app
export const LONGEST_PHOTO = 8000; // bytes

export type FromPhone =
  /**
   * The player has typed a name and wants to play. This or the next message always comes first. The key is a random secret that belongs to
   * one seat. The photo is a JPG file in Base64.
   */
  | { readonly type: 'join'; readonly key: string; readonly name: string; readonly photo: string }
  /** The page comes back by itself, for example after a reload. It has forgotten the name and the photo by then, but the relay hasn't. */
  | { readonly type: 'back'; readonly key: string }
  /** The player wants another animal. */
  | { readonly type: 'animal'; readonly animal: number }
  /** The player is happy with the animal. */
  | { readonly type: 'confirm' }
  /** The player has shaken the phone, or tapped instead. Three shakes open the box, and each further one gives the character another look. */
  | { readonly type: 'shake' }
  /** The player likes how the character looks. */
  | { readonly type: 'keep' }
  /** Everybody is here, the game can start. */
  | { readonly type: 'start' }
  /** The player has read what's on the screen and wants to go on. */
  | { readonly type: 'ready' }
  /** How far the finger moved to the right and up. 1 is the width of the screen. `at` is the phone's clock at that moment. */
  | { readonly type: 'swipe'; readonly x: number; readonly y: number; readonly at: number }
  /** How the player tilts the phone to the right and away from them. 1 is as far as it counts. Comes again and again while the view asks for it. */
  | { readonly type: 'tilt'; readonly x: number; readonly y: number; readonly upsideDown: boolean }
  /** The player has held the phone still during the calibration. Comes again and again until the console goes on. */
  | { readonly type: 'steady' }
  /** The big button goes down or up again. */
  | { readonly type: 'button'; readonly down: boolean; readonly at: number }
  /** Where the launcher points: to the right and up. 1 is as far as it goes. With `shoot`, the player has let go of it. */
  | { readonly type: 'launch'; readonly x: number; readonly y: number; readonly shoot: boolean; readonly at: number }
  /** So many coins for one of the items, by its place in the list. With 0 coins, the player wants none of them. */
  | { readonly type: 'bid'; readonly coins: number; readonly item: number }
  | { readonly type: 'sabotage'; readonly victim: string }
  /** The player points at somebody who could get a part, and the TV shows it. Once they're `sure`, they give it away. */
  | { readonly type: 'give'; readonly to: string; readonly sure: boolean }
  /** The player hides a trap in one of the spots. Both numbers start at 0, in the upper left corner. */
  | { readonly type: 'trap'; readonly row: number; readonly column: number }
  /** The player gives up the seat. */
  | { readonly type: 'leave' }
  /** Answers a ping. `clock` is the phone's clock. */
  | { readonly type: 'pong'; readonly at: number; readonly clock: number };

export type ToPhone =
  | { readonly type: 'view'; readonly view: View }
  /** What a player looks like, as a JPG file in Base64. Comes once, right after the first view that has this player in a list. */
  | { readonly type: 'photo'; readonly id: string; readonly photo: string }
  /** The player's animal hit something. The app vibrates now. */
  | { readonly type: 'hit' }
  | { readonly type: 'ping'; readonly at: number }
  /** The same seat is open in another tab or browser now. */
  | { readonly type: 'elsewhere' }
  /** The page wants to come back, but the relay doesn't know the seat. So this is a new session, and the page shows its first screen. */
  | { readonly type: 'unknown' };

/** Everything that a phone shows. The relay always sends all of it, so a phone that comes back needs nothing else. */
export interface View {
  readonly screen: Screen;
  readonly name: string;
  readonly animal: string | null;
  readonly coins: number;
  readonly paused: boolean;
  /** How the console wants to know the phone's tilt at the moment, whatever the screen shows. */
  readonly tilt: Tilt | null;
}

/** Only to the left and right, or in all directions. */
export type Tilt = 'sideways' | 'all';
export interface Animal { readonly number: number; readonly name: string; readonly state: 'free' | 'mine' | 'taken' }
export interface Runner { readonly id: string; readonly name: string; readonly animal: string }
/** Make somebody win or not win, get the most coins, come third, or something that belongs to the game. */
export type Task = 'help' | 'hinder' | 'coins' | 'third' | 'special';
/** What is in a place on a map. `target` is the middle of the one in Chair Riots. Animals can go to a closed place, but no trap can. */
export type Spot = 'free' | 'target' | 'closed' | 'wall' | 'spikes' | 'start' | 'goal' | 'outside';
export const fitsTrap = (spot: Spot | undefined): boolean => spot === 'free' || spot === 'target';

export type Screen =
  /** There is no connection to the console yet, or not any more. */
  | { readonly name: 'connecting'; readonly trouble: 'no answer' | 'lost' | 'no room' | null }
  | { readonly name: 'animal'; readonly animals: readonly Animal[] }
  /** The new character is in a box, and the player has to shake it out. */
  | { readonly name: 'box' }
  /** The character is out, and the player can shake on until they like how it looks. */
  | { readonly name: 'look' }
  /** The character is finished, but others are still busy. */
  | { readonly name: 'waiting' }
  /** All characters are finished. */
  | { readonly name: 'start'; readonly players: readonly Runner[] }
  /** Without a game, it's about going on to the next one. */
  | { readonly name: 'ready'; readonly game: string | null }
  /** The TV shows something that one player can skip for everybody. */
  | { readonly name: 'skip' }
  /** `missing` means that the phone would have something to do now, but we haven't built it yet. */
  | { readonly name: 'watch'; readonly game: string | null; readonly missing: boolean }
  | { readonly name: 'swipe' }
  /** The player steers by tilting, if the view asks for it, or presses the big button, or both. The console can block the button. */
  | { readonly name: 'play'; readonly game: string | null; readonly button: 'free' | 'blocked' | null }
  /** The player moves a finger to where they want to go, and lets go. The cannon is at the bottom, and the chair in the middle. */
  | { readonly name: 'launcher'; readonly kind: 'cannon' | 'chair'; readonly ready: boolean }
  /** The player learns how to hold the phone. */
  | { readonly name: 'calibrate'; readonly tilt: Tilt }
  | { readonly name: 'auction'; readonly items: readonly string[]; readonly money: number }
  /** The fox calls the player, and the others shouldn't see why. */
  | { readonly name: 'call' }
  /** What the fox wants the player to do in the next game. The target is the other player that it's about. */
  | { readonly name: 'mission'; readonly task: Task; readonly game: string | null; readonly target: Runner | null }
  /** How many crowns the player gets in Backstabbers' Dilemma. */
  | { readonly name: 'crowns'; readonly count: 0 | 1 | 2 }
  /** The player is out, and can sabotage somebody in so many seconds. */
  | { readonly name: 'countdown'; readonly seconds: number }
  | { readonly name: 'sabotage'; readonly weapon: string; readonly runners: readonly Runner[] }
  /** The player gives a part of a vehicle to somebody. */
  | { readonly name: 'give'; readonly runners: readonly Runner[]; readonly me: string }
  /** The player hides a trap in Trappy Fields or on the floor of Chair Riots. The first row is the farthest one. */
  | { readonly name: 'trap'; readonly kind: 'bomb' | 'spring'; readonly map: 'field' | 'floor'; readonly rows: readonly (readonly Spot[])[] }
  /** The player has reached the finish line. The first one has place 1. */
  | { readonly name: 'finish'; readonly place: number }
  | { readonly name: 'result'; readonly of: 'round' | 'game' | 'auction'; readonly won: boolean };

/** These can't wait for each other. */
const LANES: readonly (FromPhone | ToPhone)['type'][] = ['view', 'swipe', 'button', 'launch', 'tilt'];

/** How a message travels on a direct connection. */
export function wayOf(message: FromPhone | ToPhone): Way {
  const lane = LANES.indexOf(message.type);
  return { lane: lane < 0 ? null : lane, once: message.type === 'tilt' || (message.type === 'launch' && !message.shoot) };
}
