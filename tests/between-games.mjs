// What can happen on the way from one game to the next, from our recording of 2026-12-22 with a real PS5 and the official app. The first
// number is the time in seconds since the scene was ready, so since the last full state. IDs, names, and what belongs to The Walk below
// are left out. There was only one person, and the PS5 added the other two players.

const opened = (name) => ['SceneList', { scenes: [{ name, loadAdditively: false, isLoading: true, started: false }] }];
const closed = (name) => ['SceneList', { scenes: [{ name, loadAdditively: true, isLoading: false, started: true }] }];

/** The fox called and gave the person a mission. */
export const SECRET_MISSION = [
  [4.37, 'console', 'State', { isFull: false, mission: 4, nextGame: 'Trappy', target: 'COMPUTER' }],
  [5.37, 'console', 'State', { screen: 22 }],
  [8.31, 'player', 'CallAnswered', {}],
  [8.85, 'player', 'FoxStarted', {}],
  [17.24, 'player', 'FoxFinished', {}],
  [26.89, 'player', 'MissionRead', {}],
  [26.97, 'console', 'State', { screen: 2 }],
  [34.86, 'console', ...closed('Secret')],
  [35.3, 'console', ...opened('Trappy')],
];

/** The first state of the avatar screen. */
const NEW = {
  buttonGlows: true, buttonWorks: true, launcherWorks: true, alive: [], gotAnimal: false, takenAnimals: [], coins: 0, crowns: 0, timerSeconds: 1, hasTimer: true,
  wantsTilt: true, isDone: false, playing: [], isFull: true, wantsReady: false, joined: [], hasPlayerPanel: false, playerNumber: 0, roundPoints: 0,
  sabotagePause: 0, noSabotage: false, noShaking: false, hasAcceptButton: false, swipeDirections: 15, screen: 2,
};

/**
 * After The Grand Finale, the avatar screen comes back. Here, the times count from the list of levels. The console says at once that the
 * person is done. But then it says nothing more until the recording ends 8 seconds later, not even that everybody is done.
 */
export const AFTER_THE_FINALE = [
  [0, 'console', ...opened('Cust')],
  [0.35, 'console', 'State', { ...NEW, crowns: 2 }],
  [0.35, 'console', 'State', { ...NEW, crowns: 2 }],
  [0.35, 'console', 'State', { ...NEW, crowns: 2, joined: ['PERSON'], screen: 0 }],
  [0.35, 'console', 'State', { takenAnimals: [0], isDone: true, isFull: false, screen: 2 }],
  [0.67, 'player', 'ScenesLoaded', { scenes: ['Cust'] }],
  [0.79, 'console', 'PlayerCard', { id: 'PERSON', animal: 0, colour: -1, photo: 2894, isGone: false, startsAnew: false, name: 'PERSON', product: 'EU2', build: 22218, session: '', isComputer: false }],
  [0.79, 'console', 'Pause', { isPaused: false }],
  [0.82, 'console', 'State', { crowns: 0 }],
  [0.9, 'console', 'State', { ...NEW, takenAnimals: [0], isDone: true, joined: ['PERSON'] }],
  [0.94, 'console', 'State', { isFull: false, noSabotage: true, screen: 22 }],
];

/** Backstabbers' Dilemma. The person let go too early, and it seems that the other player did it too. */
export const DILEMMA = [
  [16.28, 'console', 'State', { isFull: false, screen: 8 }],
  [17.62, 'player', 'Press', { button: 0 }],
  [17.73, 'player', 'Release', { button: 0 }],
  [19, 'player', 'Press', { button: 0 }],
  [24.59, 'player', 'Release', { button: 0 }],
  [26.75, 'console', 'State', { screen: 25 }],
  [42.67, 'console', ...closed('Prison')],
  [43.04, 'console', ...opened('Chair')],
];
