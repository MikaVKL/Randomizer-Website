# Impostor Table

Ein 3D-Randomizer für Impostor-Runden mit Freunden: Alle setzen sich an einen Blackjack-Tisch,
ein Roboter-Dealer teilt Karten aus, und jeder sieht nur seine eigene Rolle.
Erstes Kartenset: **Nuclear Nightmare**.

## Voraussetzungen

- [Node.js](https://nodejs.org) ab Version 20
- Für Spieler außerhalb deines WLANs: `cloudflared` (kostenlos, kein Account nötig)

  ```bash
  winget install --id Cloudflare.cloudflared
  ```

  macOS: `brew install cloudflared`

## Einmalig einrichten

```bash
npm install
```

## Spielen (du bist der Host)

```bash
npm run host
```

Das baut die Seite, startet den Server und öffnet einen Cloudflare-Tunnel. In der Konsole erscheint:

```
================================================================
  Link für deine Freunde:  https://irgendwas-zufaelliges.trycloudflare.com
================================================================
```

1. Öffne den Link selbst, gib deinen Namen ein und klicke auf **Neuen Tisch eröffnen**.
2. Klicke auf **Einladungslink** und schick ihn deinen Freunden. Sie landen direkt an deinem Tisch.
3. Wenn alle sitzen: **Karten austeilen**. Jeder tippt auf seine Karte, um sie anzusehen.

Der Link ändert sich bei jedem Start. Beenden mit `Strg + C`.

Ohne `cloudflared` läuft der Tisch nur lokal unter `http://localhost:3000`.
Im selben WLAN geht auch `http://<deine-PC-IP>:3000`.

### Geheimhaltung

Der Server lost die Rollen aus und schickt jedem Spieler **nur seine eigene Karte**.
Weder die Seite des Hosts noch die Server-Konsole zeigt Rollen an, und nichts wird gespeichert:
Alles liegt nur im Arbeitsspeicher und ist nach dem Beenden weg.

## Karten anpassen

Kartensets liegen in `server/decks/` als JSON-Dateien. Jede Datei ist ein eigenes Set und erscheint
im Host-Menü, sobald es mehr als eins gibt. Änderungen greifen beim nächsten Austeilen, ohne Neustart.

| Feld | Bedeutung |
|---|---|
| `name` | Anzeigename des Sets |
| `impostorTasks` | Aufträge für Impostoren (Pflicht) |
| `innocentChallenges` | Challenges für Unschuldige |
| `innocentChallengeChance` | Wahrscheinlichkeit (0 bis 1), dass ein Unschuldiger eine Challenge bekommt |
| `innocentDefault` | Text für Unschuldige ohne Challenge |
| `impostorTitle`, `innocentTitle` | Überschriften der Karten |

`{player}` im Text wird durch einen zufälligen Mitspieler ersetzt.
Innerhalb einer Runde kommt keine Karte doppelt vor, solange der Vorrat reicht.
Wer gerade Impostor war, wird in der nächsten Runde seltener gezogen.

## Entwicklung

```bash
npm run dev
```

Startet Server (Port 3000) und Vite (Port 5173) mit Live-Reload: http://localhost:5173

- `server/index.js`: Räume, Rollenvergabe, Socket.IO
- `client/src/scene/`: 3D-Szene (Tisch, Dealer, Plätze, Karten)
- `client/src/ui/`: Startseite und Bedienoberfläche
- `client/src/textures.js`: Kartenvorder- und -rückseite, Filz
