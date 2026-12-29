// A phone with a direct connection to the relay. The library werift plays the browser, which our own code can't.

import { setTimeout as sleep } from 'node:timers/promises';
import { crc32c, RTCPeerConnection } from 'werift';
import { CHANNELS, SAFE } from '../relay/channels.ts';
import { describeRelay } from '../web/direct.ts';

export class DirectPhone {
  /** Each entry has the number of the channel and the text. */
  received = [];
  onText = null;
  #connection = new RTCPeerConnection({ iceServers: [], iceUseDefaultStunServer: false, iceUseIpv6: false, iceInterfaceAddresses: { udp4: '127.0.0.1' } });
  #channels = CHANNELS.map((settings, id) => this.#connection.createDataChannel('', { ...settings, negotiated: true, id }));

  constructor() {
    for (const channel of this.#channels) {
      channel.onMessage.subscribe((data) => {
        this.received.push([channel.id, String(data)]);
        this.onText?.(String(data));
      });
    }
  }

  /** Needs only what an invitation says. */
  async connect(invitation) {
    await this.#connection.setLocalDescription(await this.#connection.createOffer());
    await this.#connection.setRemoteDescription({ type: 'answer', sdp: describeRelay(invitation) });
    await Promise.all(this.#channels.map(async (channel) => { while (channel.readyState !== 'open') await new Promise((done) => { channel.stateChanged.once(done); }); }));
    return this;
  }

  send(channel, text) {
    if (this.#channels[channel].readyState === 'open') this.#channels[channel].send(text);
  }

  /** Sends any chunk, even one that no browser would send. */
  sendChunk(hex) {
    const packet = Buffer.from(`1388 1388 00000000 00000000 ${hex}`.replaceAll(' ', ''), 'hex');
    packet.writeUInt32LE(crc32c(packet), 8);
    return this.#connection.sctpTransport.dtlsTransport.sendData(packet);
  }

  get isOpen() {
    return this.#channels[SAFE].readyState === 'open';
  }

  close() {
    return this.#connection.close();
  }
}

/** Waits until something is true. */
export async function until(condition, patience = 3000) {
  for (const end = performance.now() + patience; !condition();) {
    if (performance.now() > end) throw new Error(`still not true after ${patience} ms: ${condition}`);
    await sleep(5);
  }
}
