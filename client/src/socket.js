import { io } from 'socket.io-client';

export const socket = io();

export function emitWithAck(event, payload) {
  return new Promise((resolve) => {
    socket.timeout(8000).emit(event, payload, (err, response) => {
      resolve(err ? { error: 'Keine Antwort vom Server.' } : response);
    });
  });
}
