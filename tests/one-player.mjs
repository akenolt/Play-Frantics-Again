// A test of 2026-12-22 with a real PS5 and one of our players: everything that the two said to each other, in order.
// After the last message, both sides sent nothing but pings and acks for five minutes.
//
// There is nothing personal in it: the players have made-up names instead of IDs, photos are only a size in bytes, and the
// ID of the game is left out. OTHER is somebody from the evening before who had left.

export const CONVERSATION = [
  ['player', 'Ready', {}],
  ['player', 'Hello', { id: 'ROBOT', product: 'MobilesV2', build: 22241 }],
  ['console', 'SpawnFinished', { state: 0 }],
  ['console', 'SpawnFinished', { state: 1 }],
  ['console', 'PlayerCard', { id: 'ROBOT', animal: -1, colour: -1, photo: 0, isGone: false, startsAnew: true, name: '?', product: 'EU2', build: 22218, session: '', isComputer: false }],
  ['console', 'PlayerCard', { id: 'OTHER', animal: 0, colour: -1, photo: 2894, isGone: false, startsAnew: false, name: '?', product: 'EU2', build: 22218, session: '', isComputer: false }],
  ['console', 'SceneList', { scenes: [{ name: 'Cust', loadAdditively: false, isLoading: false, started: true }] }],
  ['player', 'ScenesLoaded', { scenes: ['Cust'] }],
  ['console', 'PlayerCard', { id: 'ROBOT', animal: -1, colour: -1, photo: 9218, isGone: false, startsAnew: false, name: '?', product: 'EU2', build: 22218, session: '', isComputer: false }],
  ['console', 'PlayerCard', { id: 'OTHER', animal: 0, colour: -1, photo: 2894, isGone: false, startsAnew: false, name: '?', product: 'EU2', build: 22218, session: '', isComputer: false }],
  ['console', 'Pause', { isPaused: false }],
  ['console', 'State', { buttonGlows: true, buttonWorks: true, launcherWorks: true, alive: [], gotAnimal: false, takenAnimals: [], coins: 0, crowns: 0, timerSeconds: 1, hasTimer: true, wantsTilt: true, isDone: false, playing: [], isFull: true, asTutorial: false, wantsReady: false, joined: [], hasPlayerPanel: false, playerNumber: 0, roundPoints: 0, sabotagePause: 0, noSabotage: false, noShaking: false, hasAcceptButton: false, swipeDirections: 15, screen: 2 }],
  ['console', 'State', { buttonGlows: true, buttonWorks: true, launcherWorks: true, alive: [], gotAnimal: false, takenAnimals: [], coins: 0, crowns: 0, timerSeconds: 1, hasTimer: true, wantsTilt: true, isDone: false, playing: [], isFull: true, asTutorial: true, wantsReady: false, joined: ['ROBOT'], hasPlayerPanel: false, playerNumber: 0, roundPoints: 0, sabotagePause: 0, noSabotage: false, noShaking: false, hasAcceptButton: false, swipeDirections: 15, screen: 0 }],
  ['console', 'State', { takenAnimals: [], isFull: false, asTutorial: true, screen: 22 }],
  ['player', 'PhotoReady', {}],
  ['console', 'PlayerCard', { id: 'ROBOT', animal: 0, colour: -1, photo: 9218, isGone: false, startsAnew: false, name: 'Chicken', product: 'EU2', build: 22218, session: '', isComputer: false }],
  ['console', 'PlayerCard', { id: 'OTHER', animal: -1, colour: -1, photo: 2894, isGone: false, startsAnew: false, name: '?', product: 'EU2', build: 22218, session: '', isComputer: false }],
  ['console', 'State', { takenAnimals: [0], asTutorial: true }],
  ['player', 'PickAnimal', { animal: 2 }],
  ['console', 'PlayerCard', { id: 'ROBOT', animal: 2, colour: -1, photo: 9218, isGone: false, startsAnew: false, name: 'Chicken', product: 'EU2', build: 22218, session: '', isComputer: false }],
  ['console', 'PlayerCard', { id: 'OTHER', animal: -1, colour: -1, photo: 2894, isGone: false, startsAnew: false, name: '?', product: 'EU2', build: 22218, session: '', isComputer: false }],
  ['console', 'State', { buttonGlows: true, buttonWorks: true, launcherWorks: true, alive: [], gotAnimal: true, takenAnimals: [2], coins: 0, crowns: 0, timerSeconds: 1, hasTimer: true, wantsTilt: true, isDone: false, playing: [], isFull: true, asTutorial: true, wantsReady: false, joined: ['ROBOT'], hasPlayerPanel: false, playerNumber: 0, roundPoints: 0, sabotagePause: 0, noSabotage: false, noShaking: false, hasAcceptButton: false, swipeDirections: 15, screen: 22 }],
  ['player', 'PhotoAndName', { photo: 6419, name: 'ROBOT' }],
  ['player', 'Shake', {}],
  ['player', 'Shake', {}],
  ['player', 'Shake', {}],
  ['console', 'State', { isFull: false, asTutorial: true, screen: 23 }],
];
