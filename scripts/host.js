// Startet den Server und (falls installiert) einen Cloudflare-Tunnel,
// damit Freunde über das Internet beitreten können.
import { spawn } from 'node:child_process';

const PORT = process.env.PORT || 3000;
const children = [];

const server = spawn(process.execPath, ['server/index.js'], { stdio: 'inherit', env: { ...process.env, PORT } });
children.push(server);

const tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`]);
children.push(tunnel);

// Cloudflare vergibt den Link, bevor der Tunnel wirklich verbunden ist. Wer ihn zu früh öffnet,
// bekommt eine Fehlerseite (und der Browser merkt sich das manchmal eine Weile).
// Deshalb: erst warten, bis der Tunnel registriert ist, dann den Link selbst prüfen, dann ausgeben.
let url = null;
let registered = false;
let announced = false;
const log = [];
const line = '='.repeat(64);

function announce(ok) {
  if (announced) return;
  announced = true;
  if (ok) {
    console.log(`\n${line}\n  Link für deine Freunde (bereit):  ${url}\n${line}\n`);
  } else {
    console.log(
      `\n${line}\n  Link für deine Freunde:  ${url}\n` +
        '  Achtung: Der Link antwortet noch nicht. Ein paar Sekunden warten und dann öffnen.\n' +
        '  Klappt es gar nicht: Strg + C und "npm.cmd run host" neu starten (gibt einen neuen Link).\n' +
        `${line}\n`,
    );
    const hints = log.filter((l) => /ERR|error|failed/i.test(l)).slice(-5);
    if (hints.length) console.log('Letzte Meldungen von cloudflared:\n' + hints.join('\n') + '\n');
  }
}

async function waitUntilReachable() {
  console.log('Tunnel verbunden, prüfe den Link …');
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (res.ok) return announce(true);
    } catch {
      // noch nicht erreichbar
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  announce(false);
}

const scan = (chunk) => {
  const text = String(chunk);
  log.push(...text.split('\n').filter(Boolean));
  if (log.length > 200) log.splice(0, log.length - 200);
  const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (match && !url) {
    url = match[0];
    console.log('Tunnel wird aufgebaut …');
    // Falls die Registrierungs-Meldung ausbleibt: nach 20 s trotzdem prüfen
    setTimeout(() => {
      if (!registered) {
        registered = true;
        waitUntilReachable();
      }
    }, 20_000);
  }
  if (url && !registered && /Registered tunnel connection/i.test(text)) {
    registered = true;
    waitUntilReachable();
  }
};
tunnel.stdout.on('data', scan);
tunnel.stderr.on('data', scan);
tunnel.on('error', () => {
  console.log(
    '\n"cloudflared" ist nicht installiert, deshalb läuft der Tisch nur lokal:' +
      `\n  http://localhost:${PORT}` +
      '\nInstallation (Windows): winget install --id Cloudflare.cloudflared' +
      '\nDanach "npm run host" erneut starten.\n',
  );
});

const shutdown = () => {
  for (const child of children) child.kill();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
server.on('exit', shutdown);
