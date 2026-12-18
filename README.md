# Impostor Table

Ein 3D-Randomizer für Impostor-Runden mit Freunden: Alle setzen sich an einen Blackjack-Tisch,
ein Spielzeugfigur-Dealer teilt Karten aus, und jeder sieht nur seine eigene Rolle.
Erstes Kartenset: **Nuclear Nightmare**.


## Immer online (empfohlen): Render

Damit läuft der Tisch dauerhaft im Internet unter einem festen Link, ganz ohne deinen PC.

1. Auf https://render.com mit **„Sign up with GitHub“** anmelden (kostenlos).
2. Oben **New +** → **Blueprint** wählen, das Repo **Randomizer-Website** auswählen und auf **Apply** klicken.
3. Nach ein paar Minuten ist der Tisch unter `https://impostor-table-….onrender.com` erreichbar. Diesen Link einfach an alle schicken.

Gut zu wissen:
- Jede Änderung im Repo wird automatisch übernommen (nach ca. 3–5 Minuten).
- Der kostenlose Server schläft nach 15 Minuten ohne Besucher ein. Der erste Aufruf danach dauert ca. 1 Minute, dann läuft alles normal.
- Selbst bearbeitete Kartensets werden beim Einschlafen auf die Vorlagen zurückgesetzt.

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

Das baut die Seite, startet den Server und öffnet zwei Tunnel gleichzeitig: Cloudflare und als Ersatz localhost.run (über `ssh`, ist bei Windows 10/11 schon dabei). Das Skript testet jeden Link samt Spieldatei. Beide Links stehen sofort in der Konsole. Sobald einer nachweislich funktioniert, erscheint er groß:

```
================================================================
  ✓ Link für deine Freunde:  https://irgendwas-zufaelliges.trycloudflare.com
================================================================
```

1. Öffne den Link selbst, gib deinen Namen ein und klicke auf **Neuen Tisch eröffnen**.
2. Klicke auf **Einladungslink** und schick ihn deinen Freunden. Sie landen direkt an deinem Tisch.
3. Wenn alle sitzen: **Karten austeilen**. Der Dealer wischt das Deck über den Tisch, jeder bekommt eine Karte.
   Jede Runde haben alle Karten eine neue gemeinsame Farbe.

### Runden-Einstellungen (Host, Button **Einstellungen**)

- **Impostoren min./max.**: Liegen beide auseinander (z. B. 0 bis 3), würfelt der Dealer die Anzahl jede Runde neu. Einstellbar von 0 (niemand) bis zur Spielerzahl (alle sind Impostor).
- **Chance je Anzahl**: Liegen min. und max. auseinander, erscheint pro möglicher Anzahl ein Regler (z. B. 0 Impostoren 5 %, 1 Impostor 50 % …). Standard: alle gleich wahrscheinlich.
- **Booster-Pack aufreißen** (Farbe blau, lila oder rot): Nach „Karten austeilen“ steht ein großes Pack aufrecht an der Stelle des Glücksrads, alle Plätze sehen es gleich. Der Host zieht mit der Maus oben am Rand entlang und reißt es auf – alle sehen es live. Danach teilt der Dealer aus. Notfalls gibt es den Knopf „Pack aufreißen“; nach 30 Sekunden öffnet es sich von selbst.
  Niemand erfährt sie, auch der Host nicht. Es gibt höchstens Spieler − 1 Impostoren.
- **Impostoren sehen sich gegenseitig**: Impostoren sehen auf ihrer Karte, wer noch Impostor ist.
- Kartenset auswählen (wenn es mehrere gibt).

**Neu austeilen** während einer Runde fragt vorher nach.

### Glücksrad

Unter **Einstellungen → Modus** wechselt der Host zwischen **Karten** und **Glücksrad**. Das Rad erscheint mit einer
Rauchwolke vor dem Dealer. Der Host schreibt die Einträge (einer pro Zeile, bis zu 24) ins Feld, und alle sehen
live, wie das Rad beschriftet wird. Mit **Drehen** gibt der Dealer dem Rad einen Schubs. Das Ergebnis bestimmt
der Server, alle sehen dieselbe Drehung und am Ende das Gewinnerfeld. Die Liste bleibt beim Host gespeichert.

### Befehlszeile (Host, Taste `^`)

`^` öffnet und schließt die Befehlszeile (Esc schließt auch). Die Personen sind aus Sicht des Hosts nummeriert:
**p1 ist der Host**, danach die anderen (die Nummern stehen beim Host in der Spielerliste).

| Befehl | Wirkung |
| --- | --- |
| `/kick p3` oder `/kick Name` | Person in die Hölle ziehen lassen (darf sofort wieder beitreten) |
| `/smite p2` | Blitz trifft die Person, sie ist 30 Sekunden verkohlt |
| `/shrink p2`, `/grow p2`, `/normal p2` | Person schrumpft, wächst oder wird wieder normal (die Sicht dieser Person ändert sich mit). Derselbe Befehl noch mal macht auch wieder normal |
| `/swap p2 p4` | Zwei Personen tauschen die Plätze |
| `/reh p3` | Ein Reh trabt heran, scharrt, rammt die Person mit dem Geweih vom Stuhl und galoppiert davon (bis zu 3 Personen) |
| `/spotlight p3` | Raum dunkel, Scheinwerfer auf die Person. Aus mit `/spotlight off`, demselben Befehl noch mal oder dem Button „Licht an“ |
| `/drink p2 p3 p5` | Stellt jeder genannten Person einen Shot hin (max. 3). Trinken ist freiwillig: Shot anklicken oder „Trinken“. Danach schwankt die Sicht 20 Sekunden mit leichter Übelkeit, und die anderen sehen rote Wangen. Jeder weitere Shot im Rausch macht es stärker (bis Stufe 5) und verlängert um 20 Sekunden. Zwischen zwei Shots muss man erst austrinken |
| `/players` | Nummern anzeigen |
| `/deal` | Karten (neu) austeilen |
| `/cards`, `/wheel` | Modus wechseln |
| `/spin` | Glücksrad drehen |
| `/impostors 2` oder `/impostors 1-3` | Anzahl der Impostoren |
| `/help` | alle Befehle |

Bei `/smite`, `/shrink`, `/grow`, `/normal` und `/drink` gehen mehrere Ziele gleichzeitig (`p2 p3`) oder `alle`.

### Atmosphäre

- **Sounds**: Karten, Glücksrad, Blitz, Höllenloch, Shots und Spielautomaten, dazu leises Raumrauschen.
  Lautstärke über 🔊 oben rechts (Rechtsklick schaltet stumm). Die Einstellung wird gespeichert.
- **Spielautomaten** an den Seitenwänden: anklicken zieht den Hebel. Nur für dich, ohne Einsatz.
  Solange die Maus über einem Automaten ist, bleibt der Blick stehen.
- **Barkeeper und Zapfhahn** (Selbstbedienung): Hinter dem Dealer steht ein Barkeeper. Klick auf den Zapfhahn
  auf dem Tresen, dann zapft er und das Glas fliegt im Bogen zu deinem Platz. Wer mehr als 3 Mal pro Minute
  bestellt, bekommt eine Flasche an den Kopf (Sterne, Beule) und wird 30 Sekunden nicht bedient.
  Der Host kann die Selbstbedienung unter **Einstellungen** ausschalten. `/drink` geht immer.
- **Barbesucher**: ein Mann im Anzug sitzt an der Bar, nippt am Whisky und dreht sich ab und zu zum Tisch um.
- **Glücksrad**: erscheint in einer Rauchwolke und verschwindet mit einer kleinen Explosion.
- **Dealer**: wenn länger nichts passiert, schaut er auf seine Armbanduhr.

### Geheimnis

An der Bar stehen im obersten Regal drei Flaschen, die etwas stärker leuchten. Wer sie in der richtigen
Reihenfolge anklickt (von rechts nach links), öffnet das Hinterzimmer und kann eine geheime Figur wählen.
Alle am Tisch sehen die gewählte Figur.

Dazu gibt es Figuren aus Modelldateien: **Coole Banane** und **Bauarbeiter** (umgewandelt mit
`node scripts/glb-to-skin.cjs <name> <modell.glb> <ausgabe.glb>`, Maße pro Modell in `scripts/glb-to-skin.html`).

Eine der geheimen Figuren ist die **Import-Figur**: ein hochgeladenes 3D-Modell (`client/public/models/import-figur.glb`).
Kopf, Körper und Beine stammen aus der Datei, die Arme sind die normalen animierten Arme. Neu erzeugt wird die Datei aus
einem OBJ mit `node scripts/obj-to-skin.mjs <modell.obj> client/public/models/import-figur.glb`.

Im Hinterzimmer kann man außerdem ein **eigenes Gesicht** hochladen (PNG, JPG oder WebP). Das Foto wird im Browser
zugeschnitten (Zoom und Ausschnitt per Schieberegler), verkleinert und vorne auf den Kopf der normalen Figur gelegt.
Es liegt nur im Arbeitsspeicher des Servers und ist nach dem Beenden weg.

### Steuerung

| Aktion | Maus / Touch | Tastatur |
|---|---|---|
| Umschauen | Maus bewegen (Blick folgt dem Cursor) / Handy: ziehen | A/D, W/S oder Pfeiltasten |
| Wieder geradeaus schauen | Maus in die Mitte / Handy: Doppeltipp | – |
| Zoomen (deine Figur klemmt sich ein Monokel ins Auge) | Mausrad oder rechte Maustaste halten / Handy: zwei Finger auseinander | – |
| Eigene Karte aufnehmen / ablegen | Klick auf die Karte | Leertaste |
| Karte umdrehen (wenn aufgenommen) | Seitlich ziehen, über die Hälfte schnappt sie um | F |
| Karte wieder ablegen | Doppelklick | Leertaste |

Der Link ändert sich bei jedem Start. Schick nur den Link aus dem großen Kasten weiter. Geht nach einer Minute keiner, nennt die Konsole den Grund. Beenden mit `Strg + C`.

Ohne `cloudflared` übernimmt der Ersatz-Tunnel. Geht auch der nicht, läuft der Tisch nur lokal unter `http://localhost:3000`.
Im selben WLAN geht auch `http://<deine-PC-IP>:3000`.

### Wenn der Link nicht geht

**Netztest:** `npm.cmd run netztest` prüft in ca. 20 Sekunden DNS, Download, Upload und ob die Tunnelserver erreichbar sind.

**Ngrok einrichten (optional, zuverlässiger):** Läuft dann automatisch als dritter Tunnel mit.

1. Kostenloses Konto anlegen: https://dashboard.ngrok.com/signup
2. Installieren: `winget install ngrok.ngrok` und danach das Konsolenfenster neu öffnen.
3. Im Dashboard unter **Your Authtoken** den Schlüssel kopieren und einmalig eintragen:
   `ngrok config add-authtoken DEIN-SCHLÜSSEL`
4. Optional, für einen Link, der immer gleich bleibt: Im Dashboard unter **Domains** die kostenlose Domain anlegen und sie (z. B. `irgendwas.ngrok-free.app`) in die Datei `C:\Users\<du>\.impostor-table\ngrok-domain.txt` schreiben.

Beim ersten Öffnen zeigt Ngrok deinen Freunden eine Hinweisseite: einfach auf **Visit Site** klicken.

Die anderen sehen, wohin du schaust, ob du gerade deine Karte in den Händen hältst (natürlich nur die Rückseite)
und ob du zoomst (Monokel).
Dafür werden pro Spieler höchstens etwa 10 kleine Updates pro Sekunde gesendet, und nur, wenn sich der Blick ändert
(rund 1 KB/s). Die anderen Browser interpolieren dazwischen, deshalb wirkt es flüssig.

### Geheimhaltung

Der Server lost die Rollen aus und schickt jedem Spieler **nur seine eigene Karte**.
Weder die Seite des Hosts noch die Server-Konsole zeigt Rollen an, und nichts wird gespeichert:
Alles liegt nur im Arbeitsspeicher und ist nach dem Beenden weg.

## Abstimmung: Wer ist der Impostor?

- Nach dem Austeilen kann der Host auf **„Abstimmen“** klicken. Jeder aus der Runde wählt einen Mitspieler oder „Überspringen“; umentscheiden geht, bis alle abgestimmt haben.
- Man sieht nur, *wer* schon abgestimmt hat. Wenn alle durch sind (oder der Host „Jetzt auswerten“ drückt), wird nach einem Trommelwirbel aufgelöst.
- Rausgewählt wird, wer allein die meisten Stimmen hat. Danach steht da, wer wirklich Impostor war und wer für wen gestimmt hat.
- **Impostor erwischt:** Ein Türsteher bricht durch die Wand, schnappt sich den Impostor und legt ihn per Suplex auf den Boden. Alle Kameras schauen kurz hin.
- **Daneben:** traurige Posaune.

## Gesten und Raumklang

- Gesten gibt es nur noch über das Gesten-Rad: am PC **R gedrückt halten**, die Maus in eine Richtung bewegen und R loslassen. Der Blick bleibt so lange stehen; ohne Wischen loslassen = keine Geste.
- Auf dem Handy öffnet der runde 👋-Knopf links das Rad, dort tippt man die Geste an.
- Gesten: 👋 Winken, 👉 Zeigen (in deine Blickrichtung), 👍 Daumen hoch, 🤦 Facepalm, 🤷 Schulterzucken, 👊 auf den Tisch hauen, 👏 Klatschen. Deine Figur macht die Geste bei allen anderen, darüber erscheint kurz das Emoji. Die Tasten 1–7 gehen als Abkürzung weiterhin.
- Geräusche sind räumlich: Checks, Chips, Erhöhen, Passen, Tischhauen und Klatschen kommen von dem Platz, an dem sie passieren. Mit Kopfhörern hört man, wer gerade dran war.
- Im Hintergrund murmeln Gäste aus allen Ecken des Casinos; ab und zu klirren Gläser, dudelt ein Automat oder jubelt ein anderer Tisch.

## Poker (Texas Hold'em)

Unter **Einstellungen → ♠ Poker** wird der Tisch zum Pokertisch (No Limit Hold'em, 2–10 Spieler).

- Jeder startet mit Chips (500–5.000, einstellbar), die Blinds sind 5/10 bis 50/100. Der Tisch merkt sich die Chips pro Name, auch nach Neuladen.
- Der Dealer verteilt je zwei Karten; deine siehst nur du (unten im Fenster und vor dir auf dem Tisch).
- Unten: **Passen**, **Checken/Mitgehen**, **Erhöhen** (Regler mit Min, ½ Pot, Pot, Alles) und **All-in**.
- Wer 30 Sekunden nichts macht, checkt oder passt automatisch (wer weg ist, schon nach 4 Sekunden).
- Nach jeder Hand zeigt ein Banner den Gewinner und die Gewinnerhand; ab Full House gibt es die „Krasse Hand!“-Show. Nebenpots bei All-in werden richtig aufgeteilt.
- Die nächste Hand startet automatisch nach ein paar Sekunden (der Host kann pausieren). Mit „Booster-Pack vor jeder Hand“ reißt der Host vorher ein Pack auf.
- Pleite? „Neue Chips holen“. Der Host kann alle Chips zurücksetzen.
- **Karten ansehen:** Leertaste, Klick auf deine Karten oder „Karten ansehen“ – du nimmst sie in die Hand und hältst sie vor dich.
- Die Karten in der Mitte stehen leicht aufgestellt und zeigen zu dir. Mit der Maus drüberfahren zeigt sie groß.
- Einsatz frei eintippen (Enter setzt) oder per Regler/Min/½ Pot/Pot/Alles.
- Geräusche: Klopfen beim Checken, Registrierkasse beim Erhöhen, Chips beim Mitgehen und eine völlig übertriebene All-in-Show. Beim All-in schiebt die Figur ihre Chips mit beiden Händen in die Mitte – manchmal bleibt ein Chip liegen und wird hinterhergeschnippt.
- Oben rechts läuft ein Ticker mit den letzten Aktionen (verschwindet nach ein paar Sekunden).
- Der Dealer macht zwischendurch Kartentricks.
- Kartendesign „Nachtblau“: eigene Gestaltung, Bilder in `client/public/poker/`.

## Spielautomaten

Die Automaten an den Wänden laufen mit denselben Chips wie beim Poker (oben links neben dem Tischcode).

- Anklicken = Hebel ziehen, ein Spiel kostet 20 Chips. Der Server würfelt die Walzen, alle sehen den Automaten drehen.
- Gewinne (Vielfaches des Einsatzes): 7-7-7 ×150 (Jackpot), 3 Diamanten ×50, 3× BAR ×30, 3 Sterne ×25, 3 Glocken ×15, 3 Kirschen ×10, 2 Kirschen ×2. Die Tabelle steht auch auf jedem Automaten.
- Beim Jackpot gibt es für alle die Show: Lichter, Münzregen, Fanfare und eine Meldung.
- Während man in einer Poker-Hand sitzt, ist der Automat gesperrt. Unter 20 Chips gibt es oben „Neue Chips“.
- Beim Poker läuft Hintergrundmusik in Schleife (`client/public/music/poker.mp3`, im Ton-Menü abschaltbar).
- Im Ton-Menü kann jeder **eigene Musik** von seinem Gerät wählen. Die Datei bleibt im eigenen Browser, wird nicht hochgeladen und läuft nur bei einem selbst.
- Ein Zeitlimit pro Zug (30 s) kann der Host in den Poker-Einstellungen einschalten; standardmäßig wartet der Tisch.
- Wer All-in geht und alles verliert, bekommt einen Ziegelstein an den Bildschirm geworfen (zum Ausprobieren: `/ziegel` in der Befehlszeile).

## Karten anpassen (Buffs & Debuffs)

Als Host klickst du am Tisch auf **Karten bearbeiten**. Dort kannst du:

- Buffs und Debuffs für Impostor und Unschuldige schreiben, ändern, zwischen Buff/Debuff umschalten und löschen
- die **Effekt-Chance** einstellen (wie wahrscheinlich eine Karte überhaupt einen Effekt bekommt; 0 % = nur Rollen)
- den Text für Karten ohne Effekt ändern
- weitere Kartensets anlegen, umbenennen und löschen

Alles wird automatisch gespeichert und bleibt über Neustarts erhalten. Nur der Host sieht den Editor.
`{player}` im Text wird durch einen zufälligen Mitspieler ersetzt.

Innerhalb einer Runde kommt kein Effekt doppelt vor, solange der Vorrat reicht.
Wer gerade Impostor war, wird in der nächsten Runde seltener gezogen.

### Wo liegen die Kartensets?

Auf dem Rechner, auf dem der Server läuft, im Benutzerordner:

- Windows: `C:\Users\<Name>\.impostor-table\decks\`
- macOS/Linux: `~/.impostor-table/decks/`

Der genaue Pfad steht beim Start in der Konsole. Weil der Ordner außerhalb des Projekts liegt,
bleiben deine Karten erhalten, wenn du eine neue Version des Projekts herunterlädst.
Beim allerersten Start wird er mit der Vorlage aus `server/decks/` befüllt.
Ein anderer Ort lässt sich mit der Umgebungsvariable `DATA_DIR` festlegen.

## Entwicklung

```bash
npm run dev
```

Startet Server (Port 3000) und Vite (Port 5173) mit Live-Reload: http://localhost:5173

- `server/index.js`: Räume, Rollenvergabe, Socket.IO
- `server/decks.js`: Kartensets laden, speichern, anlegen, löschen
- `client/src/ui/DeckEditor.jsx`: Karten-Editor für den Host
- `client/src/scene/`: 3D-Szene (Casino-Raum, Tisch, Dealer, Plätze, Karten)
- `client/src/ui/`: Startseite und Bedienoberfläche
- `client/src/textures.js`: Kartenvorderseite und Filz
- `client/src/TestBench.jsx`: Testbereich für alle Figuren (nur mit `npm run dev`, dann `http://localhost:5173/?testbereich`)
- `client/public/card-back.png`: Kartenrückseite (einfach durch eine andere Grafik ersetzen, Seitenverhältnis ca. 2:3)

## Fremde 3D-Modelle

- Reh: „Deer“ von Pixel (Poly Pizza)
- Coole Banane: „Cool Bannana Guy“ von Polygonal Mind (Poly Pizza)
- Bauarbeiter: „Worker“ von Quaternius (Poly Pizza)
- Import-Figur: hochgeladenes OBJ-Modell mit seinen Texturen
