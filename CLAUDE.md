# Impostor Table – Hinweise für Claude

Ein 3D-Casino im Browser (React, react-three-fiber, Socket.IO). Antworten und Texte im Spiel auf Deutsch.
Siehe README.md für Bedienung und Aufbau.

## Neue Figur (Skin) einbauen – jedes Mal prüfen

Neue geheime Figuren stehen in `client/src/scene/skins.jsx` (SKINS) und müssen auch in `server/index.js` (SKINS) eingetragen werden.
Modelle aus Dateien liegen in `client/public/models/` und werden mit `scripts/obj-to-skin.mjs` (OBJ) oder
`scripts/glb-to-skin.cjs` (GLB, Maße in `scripts/glb-to-skin.html`) in eine sitzende Figur umgewandelt.

Vor dem Commit im Testbereich prüfen (`npx vite`, dann `http://localhost:5173/?testbereich`, Fotos per Playwright):

1. Alle Figuren von vorn, beiden Seiten, hinten, oben (`view=front|side|side2|back|top`).
2. Schultern aus der Nähe (`view=close|close2|closeback`): keine Löcher oder Zacken, wo die Original-Arme entfernt wurden.
3. Alle 7 Gesten bei der neuen Figur (`window.benchEmote(platz, 'wave'|'point'|'thumbs'|'facepalm'|'shrug'|'slam'|'clap')`):
   Hände dürfen nicht im Körper oder Kopf verschwinden, nichts darf durch den Stuhl ragen.
4. `/reh` auf die neue Figur (`deer=1&view=over` und `view=front`): Figur kippt mit allen Teilen um und steht wieder auf.
5. Nichts ragt durch die Stuhllehne oder den Tisch.

Dem Nutzer berichten, was geprüft wurde und was nicht.
