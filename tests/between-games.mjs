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
