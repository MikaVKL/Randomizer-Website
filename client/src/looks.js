// Blickrichtungen der Mitspieler. Bewusst außerhalb von React gespeichert, damit die
// häufigen Updates keine Neu-Renderings auslösen; die 3D-Szene liest sie pro Frame.
import { socket } from './socket.js';

/** @type {Map<string, { yaw: number, pitch: number, holding: boolean, zoom: boolean }>} */
export const looks = new Map();

socket.on('look', ({ id, yaw, pitch, holding, zoom }) => {
  looks.set(id, { yaw, pitch, holding, zoom });
});

/** Stand aus dem Raumzustand übernehmen (z. B. nach Beitritt). */
export function syncLooks(players) {
  for (const p of players) {
    if (p.look) looks.set(p.id, p.look);
  }
}
