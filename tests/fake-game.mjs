// What the fake console does once somebody starts the game: Friendless Runner, a walk, Kings of the Hill, another walk, and then again.
// On the way, the fox calls somebody, or two animals play Backstabbers' Dilemma. The screens, their order and the pauses come from our
// recordings, see friendless-runner.mjs, kings-of-the-hill.mjs and between-games.mjs. Of a few other minigames, it only has the question
// that comes before each round. Only The Grand Finale ends the game.
//
// There is no track, no hill, and nothing to see. Instead, somebody else says what happens to the animals: a test with the events of a
// recording, or the Referee in fake-referee.mjs.

import { SHARED_SCREENS } from '../protocol/tables.ts';
import { robot } from './build.mjs';

/** With fewer people, computer players join. */
const FEWEST_RUNNERS = 3;
/** The PS5 has one picture for all of them. This one has the same format and size. */
const COMPUTER_PHOTO = robot(6695);
/** The console repeats the full state this often until everybody is ready. */
const REPEAT = 1.95;
const NOTHING = new Uint8Array();

// Friendless Runner
const LIVES = 3;
/** How long the fox talks before each round. */
const TALK = [8.6, 5.8, 8.95];

// Kings of the Hill. The PS5 goes by time: it plays for 180 seconds, and the auction follows the first round that ends after 60. Our first
// recording had six rounds because of that, with the auction after the third, and the second one had eleven.
const ROUNDS = 6;
const AUCTION_AFTER = 3;
/** The numbers of the items that the PS5 offered in our recording. */
const ITEMS = [4, 0, 10];

/** The state that shows a screen. */
const screen = (name) => ({ screen: Number(Object.keys(SHARED_SCREENS).find((number) => SHARED_SCREENS[number] === name)) });
// These screens belong to one level.
const [NEXT_GAME, BIDDING, BID_MADE, ITEM_WON, ITEM_LOST, PHONE_RINGS, MAKE_CHARACTER] = [23, 22, 23, 24, 25, 22, 22].map((screen) => ({ screen }));
/** For nobody, one or two crowns in Backstabbers' Dilemma. */
const WON = [25, 24, 23].map((screen) => ({ screen }));
/** The secret missions come in this order. The first one is the one from our recording. */
const MISSIONS = [4, 0, 1, 2, 3];
/** How long the fox lets the phone ring. We've never seen it give up, so this is only likely. */
const RINGING = 30;

/**
 * Before each round of these minigames, the PS5 waits for the players' answers: who gets a part, or where a trap goes. This is their first
 * state in our recording, and what asks the question. The Grand Finale is different: at its end, a button can probably skip something. We've
 * never seen it, so this is a guess.
 */
export const QUESTIONS = {
  Rocket: [
    { partPlace: 255, part: '', racePlace: 255, isMyTurn: false },
    { partPlace: 2, part: '2:3', isMyTurn: true, ...screen('GIVE_PART') },
  ],
  Trappy: [
    { soup: NOTHING, columns: 0, rows: 0, walls: NOTHING, starts: NOTHING, spikes: NOTHING, traps: 3, nextTrap: 0 },
    {
      soup: Uint8Array.of(5, 9), columns: 9, rows: 9, starts: Uint8Array.of(4, 0, 3, 0, 6, 0),
      walls: Uint8Array.of(0, 0, 0, 1, 0, 2, 0, 3, 0, 4, 0, 5, 0, 6, 0, 7, 0, 8, 1, 0, 1, 1, 1, 2, 1, 3, 1, 4, 1, 5, 1, 6, 1, 7, 1, 8, 2, 0, 2, 2, 2, 3, 2, 4, 2, 5, 2, 6, 2, 7, 5, 0, 8, 0, 8, 2, 8, 3, 8, 4, 8, 5, 8, 6, 8, 7),
      spikes: Uint8Array.of(2, 1, 2, 8, 3, 3, 4, 6, 5, 4, 6, 7, 7, 5, 8, 1, 8, 8), traps: 1, screen: 22,
    },
  ],
  Chair: [{ round: -1 }, { round: 1, screen: 22 }],
  Final: [{}, screen('HOLD_TO_SKIP')],
};
const AT_FINISH = { screen: 100 };

export class Game {
  /** First the people in the order in which they came, then the computer players. */
  runners = [];
  /** The minigame that is on, by the name of its level. */
  minigame = null;
  /** True while the animals run. */
  running = false;
  round = 0;
  #stage;
  #pace;
  #script;
  #scenes;
  #walks = 0;
  #missions = 0;
  /** The show's own clock in seconds. It stands still while nobody is there. */
  #clock = 0;
  #last = null;
  #next = { at: 0 };

  /**
   * `stage` is the fake console. With a pace of 0.5, all pauses are only half as long. `minigames` come in this order, again and again, or until
   * The Grand Finale. The `scenes` do the same on the way from one to the next, and then there's one walk without any.
   */
  constructor(stage, people, { pace, minigames, scenes }) {
    this.#stage = stage;
    this.#pace = pace;
    this.#scenes = scenes;
    this.runners = [...people];
    this.#script = this.#show(minigames);
  }

  get people() {
    return this.runners.filter((runner) => !runner.isComputer);
  }

  tick(now) {
    if (this.#last !== null && this.people.some((person) => person.link)) this.#clock += (now - this.#last) / 1000;
    this.#last = now;
    while (this.#clock >= this.#next.at || this.#next.until?.()) {
      const step = this.#script.next().value;
      const [pause, until] = typeof step === 'function' ? [Infinity, step] : [step].flat();
      this.#next = { at: this.#clock + pause * this.#pace, until };
    }
  }

  /** Takes a message from somebody who plays. */
  receive(runner, { name, values }) {
    if (name === 'ScenesLoaded' && runner.returning) this.#showAgain(runner);
    else if (name === 'ScenesLoaded') runner.loaded = true;
    else if (name === 'ReadyButton') {
      runner.ready = true;
      this.#stage.change([runner], { wantsReady: false, ...(this.minigame === 'Kings' ? screen('WAITING') : {}) });
    } else if (name === 'WalkOn') {
      runner.ready = true;
      this.#stage.change([runner], screen('BIG_BUTTON'));
    } else if (name === 'Swipe') runner.swipes.push(values.movement);
    else if (name === 'HeldSteady') runner.steady = true;
    else if (name === 'Tilt') runner.tilt = { x: values.x, y: values.y };
    else if (name === 'Launcher') runner.pull = { ...values.pull, go: values.shoot };
    else if (name === 'Press') Object.assign(runner, { presses: runner.presses + 1, holds: true });
    else if (name === 'Release') runner.holds = false;
    else if (name === 'CallAnswered') runner.hasAnswered = true;
    else if (name === 'MissionRead') runner.onMission = true;
    else if (name === 'Bid') {
      runner.bid = values;
      this.#stage.change([runner], { bid: values.coins, chosenItem: values.item, ...BID_MADE });
    } else if (['HideTrap', 'MapTap'].includes(name) || values.sure) {
      runner.answer = values;
      this.#stage.change([runner], screen('WAITING'));
    } else if (name === 'SkipButton') { // one player does it for all
      for (const person of this.people) person.answer = values;
      this.#stage.change(this.people, screen('WATCH_TV'));
    } else if (name === 'CountdownOver' && !runner.alive) this.#stage.change([runner], screen('OUT'));
    else if (name === 'Sabotage') {
      const victim = this.runners.find((other) => other.id === values.victim);
      if (!this.running || !victim?.alive) return; // then the PS5 ignores it
      victim.sabotages.push({ by: runner.id, type: values.weapon });
      this.#stage.change([runner], { sabotagePause: 3, ...screen('SABOTAGE_PAUSE') });
    }
  }

  coin(runner) {
    this.#stage.change([runner], { coins: ++runner.coins });
  }

  // ---- what can happen in Friendless Runner ----

  /** The runner hits something. The third time in a round is the last one. */
  stumble(runner) {
    if (runner.link) this.#stage.send(runner, 'Buzz', { rhythm: [], length: 0 });
    if (--runner.lives > 0) return;
    runner.alive = false;
    this.#stage.change(this.people, this.#lists);
    if (this.runners.some((other) => this.#runs(other))) this.#stage.change([runner], { sabotagePause: 1, ...screen('SABOTAGE_PAUSE') });
  }

  /** The runner reaches the finish line. */
  finish(runner) {
    runner.finished = true;
    this.#stage.change([runner], screen('WATCH_TV'));
  }

  // ---- what can happen in Kings of the Hill ----

  /** The cannon shoots, no matter who has fired it. */
  shoot(runner) {
    Object.assign(runner, { place: 'air', pull: null });
    this.#stage.change([runner], { buttonWorks: true, ...screen('BIG_BUTTON') });
  }

  land(runner) {
    runner.place = 'hill';
    this.#sendNothing(runner);
  }

  /** The animal falls down and gets back into a cannon. */
  fall(runner) {
    runner.place = 'cannon';
    this.#stage.change([runner], { buttonWorks: false, ...screen('LAUNCHER') });
  }

  endRound(winners) {
    for (const runner of this.runners) runner.won = winners.includes(runner);
    this.running = false;
  }

  #runs(runner) {
    return runner.alive && !runner.finished;
  }

  get #lists() {
    return { alive: this.runners.filter((runner) => runner.alive).map((runner) => runner.id), playing: this.runners.map((runner) => runner.id) };
  }

  /** The whole show. Each `yield` is a pause in seconds, a condition to wait for, or both, if the condition can end the pause. */
  *#show(minigames) {
    const plays = { Jog: () => this.#friendlessRunner(), Kings: () => this.#kingsOfTheHill() };
    yield* this.#gather();
    for (;;) {
      for (const [i, minigame] of minigames.entries()) {
        Object.assign(this, { minigame, round: 0 });
        yield* minigame in plays ? plays[minigame]() : this.#question(minigame);
        this.minigame = null;
        if (minigame === 'Final') return yield* this.#goBack();
        yield* this.#walk(minigames[(i + 1) % minigames.length]);
      }
    }
  }

  /** Computer players join. */
  *#gather() {
    const { people } = this;
    this.#stage.change(people, { noShaking: true, ...screen('WATCH_TV') });
    yield 7.9;
    const computers = [];
    while (this.runners.length < FEWEST_RUNNERS) {
      computers.push(this.#stage.addComputer());
      this.runners.push(computers.at(-1));
      this.#stage.change(people, { joined: this.runners.map((runner) => runner.id) });
      yield 0.1;
    }
    yield 2.4;
    for (const [i, computer] of computers.entries()) {
      this.#tell(computer);
      this.#stage.change(people, { takenAnimals: Uint8Array.from(this.runners.slice(0, people.length + i + 1), (runner) => runner.animal) });
      yield 0.5;
    }
    yield 1.05;
    for (const computer of computers) {
      computer.photo = COMPUTER_PHOTO;
      this.#tell(computer, { photo: NOTHING });
      this.#tell(computer);
    }
    yield 11.7;
  }

  *#friendlessRunner() {
    const { people } = this;
    yield* this.#load('Jog', { pause: 2.7 });
    yield* this.#getReady();
    yield 0.6;
    this.#stage.change(people, screen('OPENING'));
    yield 3.95;
    for (const talk of TALK) {
      this.round++;
      for (const runner of this.runners) Object.assign(runner, { alive: true, finished: false, lives: LIVES, swipes: [], sabotages: [] });
      this.#stage.change(people, { ...this.#lists, wantsTilt: false, ...screen('WATCH_TV') });
      yield talk;
      for (const person of people) this.#sendNothing(person);
      yield 0.95;
      this.#stage.change(people, { wantsTilt: true, ...screen('SWIPING') });
      this.running = true;
      yield () => !this.runners.some((runner) => this.#runs(runner));
      this.running = false;
      this.#stage.change(people.filter((person) => !person.alive), screen('ROUND_LOST'));
      yield this.round < TALK.length ? 8.2 : 12.85;
    }
    this.#crown((runner) => runner.coins);
    yield 15.85;
  }

  *#kingsOfTheHill() {
    const { people } = this;
    for (const runner of this.runners) Object.assign(runner, { points: 0, steady: false, tilt: { x: 0, y: 0 } });
    yield* this.#load('Kings', { pause: 1.35, state: { launcherWorks: false } });
    yield* this.#getReady();
    yield 1.45;
    this.#stage.change(people, screen('WATCH_TV'));
    yield 0.6;
    this.#stage.change(people, screen('LAUNCHER')); // the PS5 does this too, for a moment
    yield 0.04;
    this.#stage.change(people, screen('OPENING'));
    yield 21.05;
    this.#stage.change(people, { wantsTilt: false, ...screen('HOLD_STEADY') });
    const steady = () => people.every((person) => person.steady || !person.link);
    yield [30, steady];
    if (steady()) yield 1;
    this.#stage.change(people, screen('OPENING'));
    yield 3.8;
    while (this.round < ROUNDS) yield* this.#roundOnTheHill();
    yield 10.8;
    this.#crown((runner) => runner.points);
    yield 14.05;
  }

  /** The first round comes right after the introduction. The one after the auction starts a bit differently, too. */
  *#roundOnTheHill() {
    const { people } = this;
    this.round++;
    for (const runner of this.runners) Object.assign(runner, { place: 'cannon', pull: null, presses: 0 });
    if (this.round > 1) {
      if (this.round === AUCTION_AFTER + 1) this.#stage.change(people, screen('LAUNCHER'));
      else this.#stage.change(people, { launcherWorks: false, ...this.#lists, ...screen('LAUNCHER') });
      yield this.round === AUCTION_AFTER + 1 ? 0.28 : 0.53;
      this.#stage.change(people, { wantsTilt: false });
      yield 3.8;
    }
    this.#stage.change(people, { launcherWorks: true, wantsTilt: true, ...screen('LAUNCHER') });
    this.running = true;
    yield () => !this.running;
    const last = this.round === ROUNDS;
    if (last) {
      this.#stage.change(people, { buttonWorks: false, ...screen('WATCH_TV') });
      yield 1;
    }
    for (const runner of this.runners) {
      if (runner.won) runner.points++;
      this.#stage.change([runner], { roundPoints: Number(runner.won), ...screen(runner.won ? 'ROUND_WON' : 'ROUND_LOST') });
    }
    if (last) return;
    yield 0.065;
    for (const person of people) {
      if (person.state.buttonWorks) this.#stage.change([person], { buttonWorks: false });
      else this.#sendNothing(person);
    }
    if (this.round !== AUCTION_AFTER) return void (yield 7.1);
    yield 8.67;
    yield* this.#auction();
  }

  /** The level below goes on afterwards. */
  *#auction() {
    const { people } = this;
    this.#stage.change(people, screen('GAME_OFF'));
    this.#stage.openLevel('Auction', people, { above: true, state: { bid: 0, items: NOTHING, money: 0, chosenItem: -1 } });
    yield* this.#arrive();
    yield 0.23;
    for (const person of people) this.#stage.sendStateBelow(person);
    yield 2.73;
    this.#sendFullStates();
    this.#sendFullStates();
    yield 0.175;
    this.#stage.change(people, { ...this.#lists, joined: this.runners.map((runner) => runner.id) });
    this.#sendFullStates();
    yield 0.03;
    for (const person of people) this.#sendNothing(person);
    yield 20.7;
    for (const runner of this.runners) runner.bid = null;
    for (const person of people) this.#stage.change([person], { items: Uint8Array.from(ITEMS), money: person.coins, ...BIDDING });
    const complete = () => people.every((person) => person.bid || !person.link);
    yield [90.55, complete];
    if (complete()) yield 0.5;
    // The highest bid wins, even if it's 0 coins. The PS5 probably draws lots if it's a tie. Here, the first player wins.
    const bidders = people.filter((person) => person.bid).sort((a, b) => b.bid.coins - a.bid.coins);
    for (const person of people) {
      const won = person.bid && bidders.find(({ bid }) => bid.item === person.bid.item) === person;
      if (won) person.coins -= person.bid.coins;
      this.#stage.change([person], won ? { bid: person.bid.coins, coins: person.coins, ...ITEM_WON } : ITEM_LOST);
    }
    yield 11.7;
    this.#stage.closeLevel(people);
    yield* this.#arrive();
    yield 0.28;
    this.#stage.change(people, { launcherWorks: false });
    this.#sendFullStates();
  }

  /** The PS5 asks the players one after the other who gets a part. Here, they all answer at the same time. */
  *#question(level) {
    const { people } = this;
    const [state, question] = QUESTIONS[level];
    yield* this.#load(level, { pause: 1.5, state });
    yield* this.#getReady();
    yield 0.6;
    this.#stage.change(people, screen('OPENING'));
    yield 4;
    for (const person of people) person.answer = null;
    this.#stage.change(people, question);
    yield () => people.every((person) => person.answer || !person.link);
    yield 3.2;
    if (level === 'Rocket') {
      for (const [i, runner] of this.runners.entries()) this.#stage.change([runner], { racePlace: i + 1, ...AT_FINISH });
      yield 7.6;
    }
    this.#crown((runner) => runner.coins);
    yield level === 'Final' ? 6.5 : 13;
  }

  /**
   * After The Grand Finale, the avatar screen comes back. The PS5 still knows everybody's animal, photo and name, so it says at once that they
   * are done. But all characters are in boxes again, and the next game has to wait until everybody has opened theirs (likely).
   */
  *#goBack() {
    this.#stage.change(this.people, screen('WATCH_TV'));
    yield 30.4;
    this.#stage.change(this.people, screen('NOTHING'));
    yield 3.2;
    this.runners = this.people.filter((person) => person.link);
    const { people } = this;
    this.#stage.openLevel('Cust', people);
    yield 0.35;
    this.#sendFullStates();
    this.#sendFullStates();
    this.#stage.change(people, { joined: people.map((person) => person.id), ...screen('NOTHING') });
    this.#sendFullStates();
    const takenAnimals = Uint8Array.from(people, (person) => person.animal);
    this.#stage.change(people, { takenAnimals, isDone: true, ...screen('WATCH_TV') });
    for (const person of people) Object.assign(person, { coins: 0, crowns: 0, color: undefined, shakes: 0 });
    yield* this.#arrive();
    yield 0.03;
    this.#stage.change(people, { coins: 0, crowns: 0 });
    yield 0.08;
    this.#stage.change(people, { takenAnimals });
    this.#sendFullStates();
    yield 0.04;
    this.#stage.change(people, { noSabotage: true, ...MAKE_CHARACTER });
    this.#stage.endGame();
  }

  /** Between two games, the animals walk to the next one. The PS5 waits there until every phone has said that its player is ready. */
  *#walk(next) {
    const { people } = this;
    yield* this.#load('Walk', { pause: 0 });
    this.#stage.change(people, { noSabotage: true, ...NEXT_GAME });
    yield () => people.every((person) => person.ready || !person.link);
    const scene = this.#scenes[this.#walks++ % (this.#scenes.length + 1)];
    if (scene) {
      yield 0.53;
      yield* scene === 'Secret' ? this.#secretMission(next) : this.#dilemma();
      this.#stage.closeLevelBelow(people);
      yield 0.4;
      return;
    }
    yield 9;
    this.#stage.change(people, screen('WATCH_TV'));
    yield 5;
  }

  /** The fox calls somebody. We don't know yet what the other phones show meanwhile. In the fake one, it's nothing. */
  *#secretMission(nextGame) {
    const { people } = this;
    yield* this.#open('Secret', { mission: 0, nextGame: null, foxOnTv: false, target: null });
    yield 4.95;
    const chosen = people[this.#missions % people.length];
    const target = this.runners[(this.runners.indexOf(chosen) + 1) % this.runners.length];
    this.#stage.change([chosen], { mission: MISSIONS[this.#missions++ % MISSIONS.length], nextGame, target: target.id });
    yield 1;
    Object.assign(chosen, { hasAnswered: false, onMission: false });
    this.#stage.change([chosen], PHONE_RINGS);
    const answered = () => chosen.hasAnswered || !chosen.link;
    yield [RINGING, answered];
    if (answered()) yield () => chosen.onMission || !chosen.link;
    yield 0.06;
    this.#stage.change([chosen], screen('WATCH_TV'));
    yield 7.9;
  }

  /** Two animals hold an anvil. If one lets go in the end, that one gets both crowns. If both do, there are none. */
  *#dilemma() {
    const { people } = this;
    yield* this.#open('Prison', {});
    yield 16.87;
    const two = [...people, ...this.runners.filter((runner) => runner.isComputer)].slice(0, 2);
    for (const runner of two) runner.holds = false;
    this.#stage.change(two, screen('BIG_BUTTON'));
    yield 10.48;
    const loyal = two.filter((runner) => runner.holds).length;
    for (const runner of two) {
      const crowns = loyal === 2 ? 1 : loyal === 1 && !runner.holds ? 2 : 0;
      runner.crowns += crowns;
      this.#stage.change([runner], WON[crowns]);
    }
    yield 15.9;
  }

  /** Opens a scene on top of The Walk. */
  *#open(level, state) {
    const { people } = this;
    this.#stage.change(people, screen('WATCH_TV'));
    this.#stage.openLevel(level, people, { above: true, state });
    yield* this.#arrive();
    yield 0.03;
    for (const person of people) this.#stage.sendStateBelow(person);
    this.#sendFullStates();
    for (const person of people) for (let i = 0; i < 3; i++) this.#stage.send(person, 'SceneOpened', {}, 'Walk');
    this.#stage.change(people, { ...this.#lists, joined: this.runners.map((runner) => runner.id) });
    this.#sendFullStates();
  }

  /** Changes to another level. `pause` is the time between the data of the players and the first state. */
  *#load(level, { pause, state }) {
    const { people } = this;
    for (const runner of this.runners) Object.assign(runner, { alive: true, presses: 0 });
    this.#stage.openLevel(level, people, { state });
    yield* this.#arrive();
    yield pause;
    this.#sendFullStates();
    this.#sendFullStates();
    yield 0.6;
    this.#stage.change(people, { ...this.#lists, joined: this.runners.map((runner) => runner.id) });
    this.#sendFullStates();
  }

  /** Waits until the phones have loaded the levels, and tells them about the players. */
  *#arrive() {
    const { people } = this;
    yield [15, () => people.every((person) => person.loaded || !person.link)];
    for (const runner of this.runners) this.#tell(runner);
    for (const person of people) this.#stage.send(person, 'Pause', { isPaused: false });
  }

  /** Waits until everybody has pressed the button. */
  *#getReady() {
    const { people } = this;
    this.#stage.change(people, { wantsReady: true });
    this.#sendFullStates();
    const ready = () => people.every((person) => person.ready || !person.link);
    do {
      this.#sendFullStates();
      yield [REPEAT, ready];
    } while (!ready());
  }

  /** Whoever has the most wins the minigame. */
  #crown(count) {
    const most = Math.max(...this.runners.map(count));
    for (const runner of this.runners) {
      const wins = count(runner) === most;
      if (wins) runner.crowns++;
      this.#stage.change([runner], screen(wins ? 'GAME_WON' : 'GAME_LOST'));
    }
  }

  /** What somebody gets who comes back into the running game. */
  #showAgain(person) {
    Object.assign(person, { returning: false, loaded: true });
    for (const runner of this.runners) this.#stage.tell(person, runner);
    this.#stage.send(person, 'Pause', { isPaused: true });
    this.#stage.send(person, 'Pause', { isPaused: false });
    this.#stage.sendStateBelow(person);
    this.#stage.sendFullState(person);
  }

  #tell(runner, details) {
    for (const person of this.people) this.#stage.tell(person, runner, details);
  }

  #sendFullStates() {
    for (const person of this.people) this.#stage.sendFullState(person);
  }

  /** The PS5 often sends a state without any changes. */
  #sendNothing(person) {
    this.#stage.sendChanges(person);
  }
}
