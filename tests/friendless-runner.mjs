// A whole game of Friendless Runner, from our recording of 2026-12-22 with a real PS5: everything that the official app and the
// console said to each other from the start button to the next level. The first number is the time in seconds.
//
// PERSON is the one with the phone. The PS5 added the other two. Nothing personal is in it: the IDs are gone, a photo is only its
// size in bytes, and the names are left out.

const ALL = ['PERSON', 'COMPUTER', 'COMPUTER2'];

/** What the console says about a player. */
const data = (id, animal, colour, photo) => ['PlayerCard', {
  id, animal, colour, photo, isGone: false, startsAnew: false, product: 'EU2', build: 22218, session: '',
  isComputer: id !== 'PERSON',
}];

/** The first state in this level. */
const NEW_STATE = {
  buttonGlows: true, buttonWorks: true, launcherWorks: true, alive: [],
  gotAnimal: false, takenAnimals: [], coins: 0, crowns: 0, timerSeconds: 1,
  hasTimer: true, wantsTilt: true, isDone: false, playing: [], isFull: true,
  asTutorial: false, wantsReady: false, joined: [], hasPlayerPanel: true, playerNumber: 0,
  roundPoints: 0, sabotagePause: 0, noSabotage: false, swipeDirections: 15, screen: 2,
};

/** Everything except the swipes. */
export const TIMELINE = [
  [0, 'player', 'StartGame', {}],
  [0.05, 'console', 'State', { noShaking: true, screen: 2 }],
  [7.97, 'console', 'State', { joined: ['PERSON', 'COMPUTER'] }],
  [8.07, 'console', 'State', { joined: ALL }],
  [10.49, 'console', ...data('COMPUTER', 6, -1, 9218)],
  [10.5, 'console', 'State', { takenAnimals: [0, 6] }],
  [11.02, 'console', ...data('COMPUTER2', 2, -1, 9218)],
  [11.02, 'console', 'State', { takenAnimals: [0, 6, 2] }],
  [12.56, 'console', ...data('COMPUTER', 6, -1, 0)],
  [12.56, 'console', ...data('COMPUTER', 6, -1, 6695)],
  [12.59, 'console', ...data('COMPUTER2', 2, -1, 0)],
  [12.75, 'console', ...data('COMPUTER2', 2, -1, 6695)],
  [24.3, 'console', 'SceneList', { scenes: [{ name: 'Jog', loadAdditively: false, isLoading: true, started: false }] }],
  [24.71, 'player', 'ScenesLoaded', { scenes: ['Jog'] }],
  [24.73, 'console', ...data('PERSON', 0, 3, 2894)],
  [24.73, 'console', ...data('COMPUTER', 6, 2, 6695)],
  [24.88, 'console', ...data('COMPUTER2', 2, 1, 6695)],
  [24.88, 'console', 'Pause', { isPaused: false }],
  [27.39, 'console', 'State', NEW_STATE],
  [27.39, 'console', 'State', NEW_STATE],
  [27.99, 'console', 'State', { ...NEW_STATE, alive: ALL, playing: ALL, joined: ALL }],
  [27.99, 'console', 'State', { ...NEW_STATE, alive: ALL, playing: ALL, wantsReady: true, joined: ALL }],
  [27.99, 'console', 'State', { ...NEW_STATE, alive: ALL, playing: ALL, wantsReady: true, joined: ALL }],
  [29.94, 'console', 'State', { ...NEW_STATE, alive: ALL, playing: ALL, wantsReady: true, joined: ALL }],
  [31.77, 'player', 'ReadyButton', {}],
  [31.82, 'console', 'State', { isFull: false, wantsReady: false }],
  [32.45, 'console', 'State', { screen: 1 }],
  [36.4, 'console', 'State', { alive: ALL, wantsTilt: false, playing: ALL, screen: 2 }],
  [45, 'console', 'State', {}],
  [45.97, 'console', 'State', { wantsTilt: true, screen: 10 }],
  [52.07, 'console', 'State', { coins: 1 }],
  [55.44, 'console', 'State', { coins: 2 }],
  [56.01, 'console', 'State', { coins: 3 }],
  [56.54, 'console', 'State', { coins: 4 }],
  [64.98, 'console', 'State', { coins: 5 }],
  [70.16, 'console', 'State', { alive: ['PERSON', 'COMPUTER'], coins: 6, playing: ALL }],
  [74.09, 'console', 'State', { coins: 7 }],
  [76.36, 'console', 'State', { screen: 2 }],
  [76.56, 'console', 'State', { coins: 8 }],
  [84.57, 'console', 'State', { alive: ALL, wantsTilt: false, playing: ALL }],
  [90.38, 'console', 'State', {}],
  [91.34, 'console', 'State', { wantsTilt: true, screen: 10 }],
  [95.88, 'console', 'State', { coins: 9 }],
  [96.78, 'console', 'State', { coins: 10 }],
  [100.82, 'console', 'State', { coins: 11 }],
  [101.65, 'console', 'State', { coins: 12 }],
  [106.13, 'console', 'State', { coins: 13 }],
  [111.96, 'console', 'State', { alive: ['PERSON', 'COMPUTER2'], playing: ALL }],
  [115.53, 'console', 'Buzz', { rhythm: [], length: 0 }],
  [124.04, 'console', 'Buzz', { rhythm: [], length: 0 }],
  [125.81, 'console', 'State', { coins: 14 }],
  [125.98, 'console', 'State', { coins: 15 }],
  [128.71, 'console', 'State', { coins: 16 }],
  [131.76, 'console', 'Buzz', { rhythm: [], length: 0 }],
  [131.76, 'console', 'State', { alive: ['COMPUTER2'], playing: ALL, sabotagePause: 1, screen: 13 }],
  [132.63, 'player', 'CountdownOver', {}],
  [132.63, 'player', 'CountdownOver', {}],
  [132.68, 'console', 'State', { screen: 11 }],
  [134.46, 'player', 'Sabotage', { victim: 'COMPUTER2', weapon: 12 }],
  [134.52, 'console', 'State', { sabotagePause: 3, screen: 13 }],
  [136.06, 'console', 'State', { alive: [], playing: ALL, screen: 5 }],
  [144.27, 'console', 'State', { alive: ALL, wantsTilt: false, playing: ALL, screen: 2 }],
  [153.23, 'console', 'State', {}],
  [154.21, 'console', 'State', { wantsTilt: true, screen: 10 }],
  [156.57, 'console', 'State', { coins: 17 }],
  [157.48, 'console', 'State', { coins: 18 }],
  [158.31, 'console', 'State', { coins: 19 }],
  [162.81, 'console', 'State', { coins: 20 }],
  [169.66, 'console', 'State', { coins: 21 }],
  [178.06, 'console', 'State', { coins: 22 }],
  [187.71, 'console', 'Buzz', { rhythm: [], length: 0 }],
  [191.54, 'console', 'Buzz', { rhythm: [], length: 0 }],
  [194.08, 'console', 'State', { screen: 2 }],
  [206.94, 'console', 'State', { screen: 7 }],
  [222.8, 'console', 'SceneList', { scenes: [{ name: 'Walk', loadAdditively: false, isLoading: true, started: false }] }],
];

/** The swipes: the time, and how far the finger moved to the right and up. */
export const SWIPES = [
  [47.75, 57.96, 46.02], [48.35, 193.47, 208.81], [50.72, 305.11, -29.83], [51.25, -284.66, -46.02], [52.15, 271.02, 30.68],
  [53.92, -343.47, -45.17], [55.45, 10.23, 299.15], [59.19, 382.67, -23.86], [61.24, 65.63, 356.25], [63.21, 259.94, -22.16],
  [64.62, 34.94, 248.01], [66.38, 46.02, 333.24], [68.22, 33.24, 331.53], [68.91, 345.17, 5.97], [69.79, 79.26, 394.6],
  [75.41, 327.27, -22.16], [93.71, 333.24, -33.24], [95.5, 121.88, 380.11], [98.48, 37.5, 256.53], [100.09, -167.9, -37.5],
  [102.06, 312.78, -10.23], [102.6, 321.31, -6.82], [102.96, 103.13, 442.33], [104.45, 291.48, -16.19], [105.79, 270.17, -11.08],
  [107.26, 39.21, 282.1], [108.65, -345.17, -47.73], [109.05, 348.58, 5.11], [110.16, -319.6, -43.47], [110.46, -348.58, -63.92],
  [111.1, -274.43, -64.77], [111.59, -357.1, -69.89], [112.55, 396.31, 5.97], [116.09, 0, 0], [116.22, 248.01, -14.49],
  [116.53, 65.63, 348.58], [117.96, 363.07, 1.7], [125.24, 18.75, 270.17], [126.17, 109.94, 383.52], [127.43, -351.14, -75.85],
  [127.79, 25.57, 283.81], [129.32, 351.14, -22.16], [131.35, 318.75, -59.66], [131.73, 324.72, -61.36], [158.6, 260.8, 20.45],
  [159.16, 31.53, 333.24], [162.71, 59.66, -305.97], [164.26, 341.76, 17.05], [168.15, 249.72, 35.8], [172.19, 104.83, 375.85],
  [173.25, -351.99, -17.9], [173.69, -267.61, -41.76], [179.78, -294.03, -52.84], [181.96, -306.82, -42.61], [183.36, 269.32, 35.8],
  [184.26, 311.93, -27.27], [184.8, 339.21, -5.97], [185.28, 52.84, 361.36], [185.66, 394.6, -1.7], [186.09, 13.64, -190.91],
  [187.17, 311.93, -50.28], [187.43, 248.86, -40.91], [187.65, 167.9, -38.35], [189.5, 10.23, 322.16], [191.3, 73.3, -408.24],
  [191.67, 415.06, -20.45], [192.99, 346.88, -0.85], [193.46, 34.94, 335.8],
];
