import { io } from 'socket.io-client';

// Direkt WebSocket: Polling hängt über manche Tunnel (localhost.run, Cloudflare) fest
export const socket = io({ transports: ['websocket', 'polling'] });

export function emitWithAck(event, payload) {
  return new Promise((resolve) => {
    socket.timeout(8000).emit(event, payload, (err, response) => {
      resolve(err ? { error: 'Keine Antwort vom Server.' } : response);
    });
  });
}
