import { createSocket } from 'node:dgram';
import { once } from 'node:events';

/** Without a network, this is all that a computer has. */
const NOWHERE = '127.0.0.1';
const AGAIN = 5000; // milliseconds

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

/** Calls `onChange` when this computer gets another address, for example in another Wi-Fi. `find` looks up the current one. */
export function watchAddress(known: string, find: () => Promise<string>, onChange: (address: string) => void): NodeJS.Timeout {
  return setInterval(async () => {
    const address = await find();
    if (address === known || address === NOWHERE) return;
    known = address;
    onChange(address);
  }, AGAIN);
}
