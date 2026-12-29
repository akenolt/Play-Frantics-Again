// What players can win in an auction or use against each other, by the game's numbers ("Items" in docs/protocol.md). The names are ours.

export const ITEMS: Readonly<Record<number, string>> = {
  0: 'Coin magnet', 1: 'Anvil', 2: 'Fuse cutter', 3: 'Quick parachute', 4: 'Double score', 5: 'Crown', 6: 'Two crowns', 7: 'Dynamite magnet', 8: 'Baseball bat',
  9: 'Dynamite', 10: 'Tinfoil hat', 11: 'Speed-up', 12: 'Moonshine', 13: 'Shrink ray', 14: 'Rocket', 15: 'Power stomp', 16: 'Big stomp', 17: 'Goalkeeper', 18: 'Dash',
  19: 'Tractor wheel', 21: 'Hover chair', 22: 'Spring chair', 23: 'Speed skates', 30: 'Extra bomb', 31: 'Stomp skates', 32: 'Lance', 33: 'Jetpack', 34: 'Mine',
  36: 'Dynamite', 37: 'Bouncy ball', 38: 'Rocket finger', 39: 'Chair', 40: 'Bike gun', 41: 'Freeze ray', 42: 'Crown', 43: 'Crown', 44: 'Crown', 100: 'Homing missile',
  120: 'Banana', 130: 'Fast unicycle', 131: 'Extra doughnut', 132: 'Super lance', 140: 'Earthquake', 200: 'Fuse cutter', 201: 'Fuse cutter', 202: 'Fuse cutter', 254: 'Freeze',
};
