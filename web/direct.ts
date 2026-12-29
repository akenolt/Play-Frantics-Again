// A direct connection to the relay (WebRTC), through nothing but the Wi-Fi. The page knows everything about the relay from the QR code,
// so nobody has to introduce the two. relay/direct.ts is the relay's half.

import { CHANNELS, SCTP_PORT, Texts } from '../relay/channels.ts';
import type { Invitation } from '../relay/invitation.ts';
import type { Line, LineEvents } from './link.ts';

// These times are in milliseconds.
/** A lost packet can hold up an attempt for seconds. So the next one starts meanwhile, and the first one that gets through wins. */
const NEXT_ATTEMPT = 1000;
/** What the page has sent before the end may have to be repeated. */
const GOODBYE = 1000;

export function openDirect(invitation: Invitation, { onOpen, onText, onClose }: LineEvents): Line {
  const attempts = new Set<RTCPeerConnection>();
  /** The channels of the attempt that got through. */
  let channels: readonly RTCDataChannel[] = [];
  const texts = new Texts((channel, text) => { if (channels[channel]?.readyState === 'open') channels[channel].send(text); });
  let trouble = '';

  /** Ends all attempts except one. */
  const keep = (one: RTCPeerConnection | null): void => {
    clearInterval(timer);
    for (const attempt of attempts) if (attempt !== one) attempt.close();
    attempts.clear();
    if (one) attempts.add(one);
  };

  const attempt = async (): Promise<void> => {
    const connection = new RTCPeerConnection();
    attempts.add(connection);
    const mine = CHANNELS.map((settings, id) => connection.createDataChannel('', { ...settings, negotiated: true, id }));
    for (const channel of mine) {
      channel.onopen = () => {
        if (channels.length > 0 || mine.some(({ readyState }) => readyState !== 'open')) return;
        channels = mine;
        keep(connection);
        texts.send(invitation.password);
        onOpen();
      };
      channel.onmessage = ({ data }) => {
        const text = texts.receive(data as string);
        if (text !== null) onText(text);
      };
      channel.onclose = () => { if (channels === mine) onClose(); };
    }
    await connection.setLocalDescription();
    await connection.setRemoteDescription({ type: 'answer', sdp: describeRelay(invitation) });
  };
  const start = (): void => { attempt().catch((error) => { trouble = String(error); }); }; // the next one may have more luck
  const timer = setInterval(start, NEXT_ATTEMPT);
  start();

  return {
    send: (text, way) => texts.send(text, way),
    close() {
      if (channels.length > 0) setTimeout(keep, GOODBYE, null);
      else keep(null);
    },
    get state() {
      const [oldest] = attempts;
      return `WebRTC: ${trouble || `${oldest?.iceConnectionState}, ${oldest?.connectionState}`}`;
    },
  };
}

/** What the relay would answer if somebody told it about this phone. */
export function describeRelay({ address, port, password, fingerprint }: Invitation): string {
  return [
    'v=0', 'o=- 1 1 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=ice-lite', 'a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', 'a=mid:0', `a=sctp-port:${SCTP_PORT}`, 'a=max-message-size:65536',
    `a=ice-ufrag:relay`, `a=ice-pwd:${password}`, `a=candidate:1 1 udp 2130706431 ${address} ${port} typ host`, 'a=end-of-candidates',
    `a=fingerprint:sha-256 ${fingerprint.toUpperCase().match(/../g)!.join(':')}`, 'a=setup:passive', '',
  ].join('\r\n');
}
