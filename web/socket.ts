// The connection for a page that comes from the relay itself: a WebSocket.

import type { Line, LineEvents } from './link.ts';

export function openSocket({ onOpen, onText, onClose }: LineEvents): Line {
  const socket = new WebSocket(`ws://${location.host}/socket`);
  socket.onopen = onOpen;
  socket.onmessage = ({ data }) => onText(data as string);
  socket.onclose = onClose;
  return {
    send(text) { if (socket.readyState === WebSocket.OPEN) socket.send(text); },
    close() { socket.close(); },
    state: 'WebSocket',
  };
}
