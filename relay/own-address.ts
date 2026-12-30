import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { networkInterfaces } from 'node:os';

/** Without a network, this is all that a computer has. */
const NOWHERE = '127.0.0.1';
const AGAIN = 5000; // milliseconds
/** Most home networks have room for 254 devices, and some for 1022. In a bigger one, we only look at the part around us. */
const [USUAL, BIGGEST] = ['255.255.255.0', '255.255.252.0'];

/** This computer's address in the network of the other one. Connecting a UDP socket sends nothing, it only picks the way out. */
export async function findOwnAddress(other = '192.0.2.1'): Promise<string> {
  const socket = createSocket('udp4');
  try {
    socket.connect(9, other);
    await once(socket, 'connect');
    return socket.address().address;
  } catch {
    return NOWHERE;
  } finally {
    socket.close();
  }
}

const toNumber = (address: string): number => Buffer.from(address.split('.').map(Number)).readUInt32BE();
const toAddress = (number: number): string => [24, 16, 8, 0].map((shift) => (number >>> shift) & 255).join('.');

/** All addresses in the network where this computer has the address `own`. */
export function addressesAround(own: string, interfaces = networkInterfaces()): string[] {
  const known = Object.values(interfaces).flat().find((entry) => entry?.address === own);
  const mask = (toNumber(known?.netmask ?? USUAL) | toNumber(BIGGEST)) >>> 0;
  const network = (toNumber(own) & mask) >>> 0;
  // The first address stands for the network itself, and the last one for everybody in it.
  return Array.from({ length: Math.max(0, 0xffffffff - mask - 1) }, (_, i) => toAddress(network + 1 + i));
}

/** Calls `onChange` when this computer gets another address, for example in another Wi-Fi. `find` looks up the current one. */
export function watchAddress(known: string, find: () => Promise<string>, onChange: (address: string) => void): NodeJS.Timeout {
  return setInterval(async () => {
    const address = await find();
    if (address === known || address === NOWHERE) return;
    known = address;
    onChange(address);
  }, AGAIN);
}
