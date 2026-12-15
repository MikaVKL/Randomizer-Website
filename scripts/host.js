// Startet den Server und zwei Internet-Tunnel gleichzeitig, damit Freunde beitreten können:
//  1. Cloudflare (Programm "cloudflared", muss installiert sein)
//  2./3. Ersatz: localhost.run und Pinggy über "ssh" (ist bei Windows 10/11 schon dabei)
// Beide Links werden sofort angezeigt. Das Skript prüft sie selbst und hebt den ersten,
// der wirklich funktioniert, groß hervor.
import { spawn } from 'node:child_process';

const PORT = process.env.PORT || 3000;
const LOCAL = `127.0.0.1:${PORT}`;
const children = new Set();
const line = '='.repeat(64);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let shuttingDown = false;

const server = spawn(process.execPath, ['server/index.js'], { stdio: 'inherit', env: { ...process.env, PORT } });
children.add(server);

let winner = null; // der Tunnel, dessen Link groß angezeigt wurde

function describe(err) {
  const code = err?.cause?.code ?? err?.code ?? err?.name ?? String(err);
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'Name nicht gefunden (DNS)';
  if (code === 'TimeoutError' || code === 'AbortError') return 'keine Antwort (Zeitüberschreitung)';
  if (code === 'ECONNRESET' || code === 'ECONNREFUSED') return `Verbindung abgelehnt (${code})`;
  return code;
}

async function reachable(t) {
  try {
    const res = await fetch(t.url, { signal: AbortSignal.timeout(8000) });
    const html = res.ok ? await res.text() : '';
    // Unsere Seite liefert HTML mit dem Spieltitel; Fehlerseiten der Tunnel-Anbieter nicht.
    if (res.ok && /Impostor/i.test(html)) {
      // Erst wenn auch die große Spieldatei komplett durchkommt, taugt der Tunnel wirklich.
      const asset = html.match(/\/assets\/[^"']+\.js/)?.[0];
      if (!asset) return true;
      const started = Date.now();
      const js = await fetch(new URL(asset, t.url), { signal: AbortSignal.timeout(30_000) });
      if (js.ok && (await js.arrayBuffer()).byteLength > 100_000) {
        t.loadSeconds = ((Date.now() - started) / 1000).toFixed(1);
        return true;
      }
      t.problem = `Startseite geht, Spieldatei nicht (HTTP ${js.status})`;
      return false;
    }
    t.problem =
      res.status === 502 || res.status === 503 || res.status === 530
        ? `Tunnel erreicht den Server nicht (HTTP ${res.status})`
        : `HTTP ${res.status}`;
  } catch (err) {
    t.problem = describe(err);
    if (t.problem.startsWith('keine Antwort')) t.problem += ' – Tunnel zu langsam oder hängt';
  }
  return false;
}

function declareWinner(t) {
  if (!winner) {
    winner = t;
    console.log(`\n${line}\n  ✓ Link für deine Freunde:  ${t.url}\n${line}`);
    console.log(`  (über ${t.name} – getestet, Spiel lädt in ${t.loadSeconds ?? '?'} s)\n`);
  } else if (winner !== t) {
    console.log(`(Der ${t.name}-Link geht jetzt auch, lädt in ${t.loadSeconds ?? '?'} s: ${t.url})\n`);
  }
}

// Prüft einen frisch gemeldeten Link, bis er geht (oder der Tunnel einen neuen Link bekommt).
async function watch(t, url) {
  await sleep(t.firstCheckDelay);
  for (let i = 0; t.url === url && i < 100; i++) {
    if (await reachable(t)) return declareWinner(t);
    await sleep(i < 20 ? 3000 : 10_000);
  }
}

function startTunnel(t) {
  // stdin offen lassen: bei ssh-Tunneln gilt ein geschlossenes stdin sonst als 'Nutzer weg'
  const child = spawn(t.cmd, t.args(), { stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdin.on('error', () => {});
  children.add(child);
  const scan = (chunk) => {
    const text = String(chunk);
    t.log.push(...text.split('\n').filter(Boolean));
    if (t.log.length > 200) t.log.splice(0, t.log.length - 200);
    const url = t.findUrl(text);
    if (url && url !== t.url) {
      const wasWinner = winner === t;
      t.url = url;
      t.problem = 'wird noch geprüft';
      if (wasWinner) {
        winner = null;
        console.log(`\n${t.name} hat einen NEUEN Link vergeben – der alte geht nicht mehr. Wird geprüft …`);
      }
      console.log(`${t.name}-Link: ${url}  (wird geprüft …)`);
      watch(t, url);
    }
  };
  child.stdout.on('data', scan);
  child.stderr.on('data', scan);
  child.on('error', () => {
    t.missing = true;
    t.problem = t.missingText;
  });
  child.on('exit', async () => {
    children.delete(child);
    if (shuttingDown || t.missing) return;
    t.url = null;
    t.problem = 'Verbindung beendet';
    if (winner === t) {
      winner = null;
      console.log(`\n${t.name}-Tunnel wurde getrennt – starte neu …`);
    }
    if (++t.restarts <= 5) {
      await sleep(5000);
      if (!shuttingDown) startTunnel(t);
    }
  });
}

const knownHosts = process.platform === 'win32' ? 'NUL' : '/dev/null';
const tunnels = [
  {
    name: 'Cloudflare',
    cmd: 'cloudflared',
    args: () => ['tunnel', '--no-autoupdate', '--url', `http://${LOCAL}`],
    findUrl: (text) => text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0],
    firstCheckDelay: 8000,
    missingText: 'cloudflared ist nicht installiert (winget install --id Cloudflare.cloudflared)',
  },
  {
    name: 'localhost.run',
    cmd: 'ssh',
    args: () => [
      '-T',
      '-o', 'StrictHostKeyChecking=no',
      '-o', `UserKnownHostsFile=${knownHosts}`,
      '-o', 'ServerAliveInterval=30',
      '-o', 'ExitOnForwardFailure=yes',
      '-R', `80:${LOCAL}`,
      'nokey@localhost.run',
    ],
    findUrl: (text) =>
      text.match(/tunneled with tls termination,\s*(https:\/\/[a-z0-9.-]+)/i)?.[1] ??
      text.match(/https:\/\/[a-z0-9-]+\.lhr\.life/)?.[0],
    firstCheckDelay: 2000,
    missingText: 'ssh ist nicht vorhanden',
  },
  {
    name: 'Pinggy',
    cmd: 'ssh',
    args: () => [
      '-T',
      '-p', '443',
      '-o', 'StrictHostKeyChecking=no',
      '-o', `UserKnownHostsFile=${knownHosts}`,
      '-o', 'ServerAliveInterval=30',
      '-R', `0:${LOCAL}`,
      'a.pinggy.io',
    ],
    findUrl: (text) => text.match(/https:\/\/[a-z0-9-]+\.[a-z]\.free\.pinggy\.(?:link|online)/)?.[0],
    firstCheckDelay: 2000,
    missingText: 'ssh ist nicht vorhanden',
  },
].map((t) => ({ ...t, url: null, problem: 'noch kein Link', log: [], restarts: 0, missing: false }));

console.log('Starte Internet-Tunnel (Cloudflare, localhost.run, Pinggy) …');
for (const t of tunnels) startTunnel(t);

// Nach einer Minute ohne funktionierenden Link: sagen, woran es hängt.
setTimeout(() => {
  if (winner) return;
  console.log('\nHinweis: Noch kein Link funktioniert. Es wird weiter geprüft.');
  for (const t of tunnels) console.log(`  ${t.name}: ${t.url ?? '–'}  (${t.problem})`);
  const hints = tunnels.flatMap((t) => t.log.filter((l) => /ERR|error|failed|denied/i.test(l)).slice(-3));
  if (hints.length) console.log('Letzte Fehlermeldungen:\n  ' + hints.join('\n  '));
  console.log(
    `Lokal geht der Tisch trotzdem: http://localhost:${PORT}\n` +
      'Klappt es gar nicht: Strg + C und "npm.cmd run host" neu starten.\n',
  );
}, 60_000);

const shutdown = () => {
  shuttingDown = true;
  for (const child of children) child.kill();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
server.on('exit', shutdown);
