// Walks one player through the avatar screen, as a person would do it with the app.
// See "Avatar screen" in docs/protocol.md.

import { ANIMALS } from '../protocol/animals.ts';

/** Give up if the console doesn't react for this many milliseconds. */
const PATIENCE = 15_000;

const STEPS = [
  {
    waitFor: 'the avatar screen',
    ready: (session) => session.screen('Cust') === 'MAKE_CHARACTER',
    pause: 2000,
    act(player, now) {
      player.log('I take the photo.');
      player.session.send('Cust', 'PhotoReady', {}, now);
    },
  },
  {
    waitFor: 'an animal',
    ready: (session) => animalOf(session) >= 0,
    pause: 2000,
    act(player, now) {
      const given = animalOf(player.session);
      const taken = player.session.state('Cust').takenAnimals ?? [];
      const wanted = player.animal ?? ANIMALS.findIndex((_, id) => id !== given && !taken.includes(id));
      if (wanted === given) return player.log(`The console gave me the animal that I want: ${ANIMALS[given]}.`);
      player.log(`The console gave me this animal: ${ANIMALS[given]}. I pick another one: ${ANIMALS[wanted]}.`);
      player.session.send('Cust', 'PickAnimal', { animal: wanted }, now);
    },
  },
  {
    waitFor: 'the console to accept the animal',
    ready: (session) => session.state('Cust').gotAnimal === true,
    atMost: 3000, // If somebody else has it, we keep the animal that we have.
    pause: 1500,
    act(player, now) {
      player.log('I send my photo and my name.');
      player.session.send('Cust', 'PhotoAndName', { photo: player.photo, name: player.name }, now);
    },
  },
  // The third shake opens the box. A fourth one would change how the character looks.
  { pause: 2600, act: shake },
  { pause: 400, act: shake },
  { pause: 400, act: shake },
  {
    waitFor: 'the end of the avatar screen',
    // The screen ALL_DONE only comes when all players are done.
    ready: (session) => session.state('Cust').isDone || session.screen('Cust') === 'ALL_DONE',
    act(player) { player.log(`Finished. ${player.name} should be on the TV now. Animal: ${ANIMALS[animalOf(player.session)]}.`); },
  },
];

function animalOf(session) {
  return session.players.get(session.playerId)?.animal;
}

function shake(player, now) {
  player.log('I shake the phone.');
  player.session.send('Cust', 'Shake', {}, now);
}

export class ScriptedPlayer {
  /** True once the character is finished. */
  finished = false;
  /** What the player is waiting for in vain, or null. */
  stuck = null;
  #step = 0;
  #since = null;
  #readySince = null;

  /**
   * `animal` is the number of the animal that the player wants. Without it, the player takes the first one that is free.
   * With a pace of 0.5, the player makes only half as long pauses as a person.
   */
  constructor({ session, name, photo, animal, log, pace = 1 }) {
    Object.assign(this, { session, name, photo, animal, log, pace });
  }

  /** Call this every few milliseconds once the connection is ready. */
  tick(now) {
    if (this.finished || this.stuck) return;
    this.#since ??= now;
    const { waitFor, ready = () => true, atMost, pause = 0, act } = STEPS[this.#step];
    if (this.#readySince === null) {
      const waited = now - this.#since;
      if (ready(this.session) || waited >= atMost) this.#readySince = now;
      else if (waited > PATIENCE) this.stuck = waitFor;
    }
    if (this.#readySince === null || now < this.#readySince + pause * this.pace) return;
    act(this, now);
    this.#step++;
    this.#since = now;
    this.#readySince = null;
    this.finished = this.#step === STEPS.length;
  }
}
