// Bytes from our recording of 2026-12-22, for the tests. The only change: a made-up player ID of the same length.
// Messages with photos or names are left out on purpose.

export const PLAYER = '01234567-89ab-4def-8123-456789abcdef';
const player = Buffer.from(PLAYER).toString('hex');

/** Turns readable hex into bytes. Spaces and line bars are ignored. */
export const bytes = (hex) => Uint8Array.from(Buffer.from(hex.replace(/[\s|]/g, ''), 'hex'));

export const PACKETS = {
  connectSetup1: bytes('0000 01 f598 0105 0001 0000 01000300 1e52e2b7'),
  refusal: bytes('0000 03 0000 0000 0000 0001 00010001 0a'),
  goodbye: bytes('0000 03 0000 53c3 0005 0001 00030001 00'), // to a fifth player
  connectOriginal: bytes('0000 01 4752 9519 0001 0000 01000300 8b8c60b5'),
  consolePing: bytes('0000 04 864a 4add 0001 0001 001330d3 00000000 001330d3 00 00 1995'),
  phonePing: bytes('0000 04 4753 9519 0001 0001 0013b97c 00000000 0013b97c 00 00 dd4a'),
  introduction: bytes(`0001 4754 9519 0020 00000000 | ff 41 | 0001 00 3d 01 | 0000 2300 | 3400 9c63 2400 ${player} 0900 4d6f62696c65735632 f94df1`),
  playerLoaded: bytes('0001 475a 9519 0020 fe000000 | ff 11 | 0002 00 0d 02 | 0800 9d63 0100 0400 43757374'),
  acks: bytes('0001 8653 4add 0020 80000000'),
  tilt: bytes('0001 4aff 9519 00a8 fffffffc | 01 0a 7e | 0500 7307 17b7 0000 00'),
  tiltAndLoaded: bytes('0001 4aa0 9519 00a8 ffffffc0 | 01 0a 2f 0500 7307 0000 0000 00 | ff 09 0060 00 05 60 0000 6d07'),
  // The console packed two messages into one here. The first was a photo, so another captured message takes its place.
  combined: bytes('0001 8796 4add 0020 fffc0000 | ff 17 | 0032 fe 00 12 32 | 05 0100 0c00 00 | 0a 0600 6f00 05 0300 000602'),
};

/** Whole messages with their size and type, and what they mean. */
export const MESSAGES = [
  ['0100 0c00 01', 'SpawnFinished', { state: 1 }],
  ['0000 2300', 'Ready', {}],
  ['0000 6b00', 'Shake', {}],
  ['0100 6d00 00', 'PickAnimal', { animal: 0 }],
  ['0200 cf00 00 00', 'Bid', { coins: 0, item: 0 }],
  ['0900 fc01 02ba863e b6d0ccbe 00', 'Launcher', { pull: { x: 0.263, y: -0.4 }, shoot: false }],
  ['0800 fd01 e474bcbd 31c7dc3d', 'MapTap', { place: { x: -0.092, y: 0.108 } }],
  ['0600 e803 0000 00000000', 'Buzz', { rhythm: [], length: 0 }],
  [`2a00 eb03 2400 ${player} 0c000000`, 'Sabotage', { victim: PLAYER, weapon: 12 }],
  ['0800 ef03 44774143 90ce5043', 'Swipe', { movement: { x: 193.466, y: 208.807 } }],
  ['0100 1f05 00', 'Press', { button: 0 }],
  [`2700 7607 2400 ${player} 00`, 'GivePart', { to: PLAYER, sure: false }],
  [`3400 9c63 2400 ${player} 0900 4d6f62696c65735632 f94df1`, 'Hello', { id: PLAYER, product: 'MobilesV2', build: 22241 }],
  ['0b00 9f63 0100 0400 43757374 00 00 01', 'SceneList', { scenes: [{ name: 'Cust', loadAdditively: false, isLoading: false, started: true }] }],
  ['0100 a063 00', 'Pause', { isPaused: false }],
  ['0700 6f00 05 0000 0d 00 19 16', 'State', { takenAnimals: [], isFull: false, screen: 22 }],
];

/** The first full state that a player gets on the avatar screen. */
export const FULL_STATE = bytes(`4400 6f00 0001 0101 0201 03 0000 0400 05 0000 06 00000000 07 00000000 08 0000803f 0901 0a01 0b00 0c 0000 0d01 0e00 0f00
  10 0000 1100 1200 1300 14 00000000 1500 1600 1700 180f 1902`);

/**
 * How the iPhone started a direct connection in our trial of 2026-12-23. The names and the password were made up for that one connection.
 * With the last question, Safari says that it has decided to use this way.
 */
export const QUESTION_PASSWORD = '537403b74d26e97076ceed';
export const QUESTIONS = {
  first: bytes(`0001 004c 2112a442 4667452b4f4d5530364f674a | 0006 0009 316430363a6c54327a 000000 | c057 0004 000003e7 | 802a 0008 dda8fd445114bddf
    0024 0004 6e001eff | 0008 0014 a6eee92aef8702c882f41125058e2187b3ba62a1 | 8028 0004 adcd2825`),
  last: bytes(`0001 0050 2112a442 335667416569374867326373 | 0006 0009 316430363a6c54327a 000000 | c057 0004 000003e7 | 802a 0008 dda8fd445114bddf
    0025 0000 | 0024 0004 6e001eff | 0008 0014 1a88e31b950f388e08a7e2c857853ac823cfa0b9 | 8028 0004 af9c78d0`),
};

/** The first packet of the encryption (DTLS), right after the first question. */
export const FIRST_HELLO = bytes(`16feff00 00000000 00000000 cb010000 bf000000 00000000 bffefdd1 4b8f246b 924fc98f 2f70fb95 05d60438 1e572182 d35ea829 4ab06744 1a7b8d00 00001c13 01130213 03c02bc0 2fcca9cc
  a8c009c0 13c00ac0 14009c00 2f003501 00007900 0a000800 06001d00 17001800 2d000201 01000e00 09000600 01000800 07000033 00260024 001d0020 6df9faa3 25faa835 9714cc80 69296891
  76124bf3 7f49b447 b352577c 21bc3471 00170000 ff010001 00000d00 14001204 03080404 01050308 05050108 06060102 01000b00 02010000 2b000504 fefcfefd`);
