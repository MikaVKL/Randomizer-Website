// Startet den Server und (falls installiert) einen Cloudflare-Tunnel,
// damit Freunde über das Internet beitreten können.
import { spawn } from 'node:child_process';

const PORT = process.env.PORT || 3000;
const children = [];

const server = spawn(process.execPath, ['server/index.js'], { stdio: 'inherit', env: { ...process.env, PORT } });
children.push(server);

const tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${PORT}`]);
children.push(tunnel);

// Cloudflare vergibt den Link, bevor der Tunnel wirklich verbunden ist. Wer ihn zu früh öffnet,
// bekommt eine Fehlerseite (und der Browser merkt sich das manchmal eine Weile).
// Deshalb: erst warten, bis der Tunnel registriert ist, dann den Link selbst prüfen, dann ausgeben.
let url = null;
let registered = false;
let announced = false;
let lastProblem = '';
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
        `  Achtung: Der Link antwortet von diesem PC aus noch nicht (${lastProblem}).\n` +
        '  Es wird weiter geprüft. Teste ihn auch am Handy über mobile Daten (WLAN aus).\n' +
        '  Klappt es gar nicht: Strg + C und "npm.cmd run host" neu starten (gibt einen neuen Link).\n' +
        `${line}\n`,
    );
    const hints = log.filter((l) => /ERR|error|failed/i.test(l)).slice(-5);
    if (hints.length) console.log('Letzte Meldungen von cloudflared:\n' + hints.join('\n') + '\n');
  }
}

function describe(err) {
  const code = err?.cause?.code ?? err?.code ?? err?.name ?? String(err);
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'Name nicht gefunden (DNS) – der Link ist noch nicht bekannt';
  if (code === 'TimeoutError' || code === 'AbortError') return 'keine Antwort (Zeitüberschreitung)';
  if (code === 'ECONNRESET' || code === 'ECONNREFUSED') return `Verbindung abgelehnt (${code})`;
  return code;
}

async function check() {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (res.ok) return true;
    lastProblem =
      res.status === 502 || res.status === 530
        ? `Cloudflare erreicht den Server nicht (HTTP ${res.status})`
        : `HTTP ${res.status}`;
  } catch (err) {
    lastProblem = describe(err);
  }
  return false;
}

async function waitUntilReachable() {
  console.log('Tunnel verbunden, prüfe den Link …');
  // Kurz warten: Wer den neuen Namen zu früh abfragt, bekommt von manchem DNS-Server minutenlang "unbekannt".
  await new Promise((r) => setTimeout(r, 6000));
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (await check()) return announce(true);
    await new Promise((r) => setTimeout(r, 3000));
  }
  announce(false);
  // im Hintergrund weiter prüfen und melden, sobald es geht
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 10_000));
    if (await check()) {
      console.log(`\n${line}\n  Jetzt erreichbar:  ${url}\n${line}\n`);
      return;
    }
  }
  console.log(`Der Link ist nach 5 Minuten immer noch nicht erreichbar (${lastProblem}).`);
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
