// Startet den Server und zwei Internet-Tunnel gleichzeitig, damit Freunde beitreten können:
//  1. Cloudflare (Programm "cloudflared", muss installiert sein)
//  2. Ersatz: localhost.run über "ssh" (ist bei Windows 10/11 schon dabei, nichts zu installieren)
//  3. Optional: Ngrok (kostenloses Konto nötig, siehe README)
// Alle Links werden sofort angezeigt. Das Skript prüft sie selbst und hebt den ersten,
// der wirklich funktioniert, groß hervor.
import { spawn } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import zlib from 'node:zlib';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const PORT = process.env.PORT || 3000;
const LOCAL = `127.0.0.1:${PORT}`;
const children = new Set();
const line = '='.repeat(64);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let shuttingDown = false;

const server = spawn(process.execPath, ['server/index.js'], { stdio: 'inherit', env: { ...process.env, PORT } });
children.add(server);

let winner = null; // der Tunnel, dessen Link groß angezeigt wurde

// Öffentlicher DNS (Cloudflare/Google): Manche Router kennen neue trycloudflare-Namen nicht,
// obwohl der Link für alle anderen längst funktioniert.
const publicDns = new dns.promises.Resolver();
publicDns.setServers(['1.1.1.1', '8.8.8.8']);

function describe(err) {
  const code = String(err?.code ?? err?.cause?.code ?? err?.name ?? err);
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'ENODATA') return 'Name nicht gefunden (DNS)';
  if (['TIMEOUT', 'ETIMEDOUT', 'TimeoutError', '10060'].includes(code)) return 'keine Antwort (Zeitüberschreitung)';
  if (code === 'ECONNRESET' || code === 'ECONNREFUSED') return `Verbindung abgelehnt (${code})`;
  return code;
}

// Lädt eine Adresse komplett. Mit publicDns wird der Name über 1.1.1.1 aufgelöst statt über den Router.
function get(url, { timeoutMs, publicLookup, gzip }) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('http:') ? http : https;
    const lookup = publicLookup
      ? (host, opts, cb) =>
          publicDns.resolve4(host).then(
            (ips) => (opts?.all ? cb(null, ips.map((address) => ({ address, family: 4 }))) : cb(null, ips[0], 4)),
            (err) => cb(err),
          )
      : undefined;
    let bytes = 0;
    const chunks = [];
    const req = lib.get(
      url,
      { lookup, headers: { 'accept-encoding': gzip ? 'gzip' : 'identity', 'user-agent': 'impostor-table-check', 'ngrok-skip-browser-warning': '1' } },
      (res) => {
        res.on('data', (c) => {
          bytes += c.length;
          chunks.push(c);
        });
        res.on('end', () => {
          clearTimeout(timer);
          let body = Buffer.concat(chunks);
          if (res.headers['content-encoding'] === 'gzip') {
            try {
              body = zlib.gunzipSync(body);
            } catch {}
          }
          resolve({ status: res.statusCode, text: body.toString('utf8'), bytes });
        });
        res.on('error', () => {});
      },
    );
    const timer = setTimeout(() => {
      const err = new Error('timeout');
      err.code = 'TIMEOUT';
      err.bytes = bytes;
      req.destroy(err);
    }, timeoutMs);
    req.on('error', (err) => {
      clearTimeout(timer);
      err.bytes ??= bytes;
      reject(err);
    });
  });
}

async function reachable(t) {
  let step = 'Startseite';
  try {
    const opts = { publicLookup: t.publicDns };
    const page = await get(t.url, { ...opts, timeoutMs: 10_000 });
    // Unsere Seite liefert HTML mit dem Spieltitel; Fehlerseiten der Tunnel-Anbieter nicht.
    if (page.status === 200 && /Impostor/i.test(page.text)) {
      // Erst wenn auch die große Spieldatei komplett durchkommt, taugt der Tunnel wirklich.
      const asset = page.text.match(/\/assets\/[^"']+\.js/)?.[0];
      if (!asset) return true;
      step = 'Spieldatei';
      const started = Date.now();
      const js = await get(new URL(asset, t.url).href, { ...opts, timeoutMs: 45_000, gzip: true });
      if (js.status === 200 && js.bytes > 100_000) {
        t.loadSeconds = ((Date.now() - started) / 1000).toFixed(1);
        return true;
      }
      t.problem = `Startseite geht, Spieldatei nicht (HTTP ${js.status})`;
      return false;
    }
    t.problem =
      page.status === 502 || page.status === 503 || page.status === 530
        ? `Tunnel erreicht den Server nicht (HTTP ${page.status})`
        : `HTTP ${page.status}`;
  } catch (err) {
    t.problem = describe(err);
    if (t.problem.startsWith('Name nicht gefunden') && !t.publicDns) {
      // Router kennt den Namen nicht → ab jetzt über öffentlichen DNS prüfen
      t.publicDns = true;
      t.problem += ' – dein Router kennt den Namen nicht, prüfe über 1.1.1.1';
    } else if (t.problem.startsWith('Name nicht gefunden')) {
      t.problem += ' – auch nicht über 1.1.1.1, der Tunnel ist bei Cloudflare nicht angekommen';
    } else if (t.problem.startsWith('keine Antwort')) {
      const kb = Math.round((err.bytes ?? 0) / 1024);
      t.problem += step === 'Spieldatei' ? ` – Tunnel zu langsam (nur ${kb} KB in 45 s)` : ' – Tunnel hängt';
    }
  }
  return false;
}

function declareWinner(t) {
  if (!winner) {
    winner = t;
    console.log(`\n${line}\n  ✓ Link für deine Freunde:  ${t.url}\n${line}`);
    console.log(`  (über ${t.name} – getestet, Spiel lädt in ${t.loadSeconds ?? '?'} s)`);
    if (t.publicDns) {
      console.log(
        '  Achtung: Nur DEIN Router kennt diesen Link (noch) nicht – bei deinen Freunden geht er.\n' +
          `  Du selbst spielst einfach über http://localhost:${PORT}`,
      );
    }
    console.log('');
  } else if (winner !== t) {
    console.log(`(Der ${t.name}-Link geht jetzt auch, lädt in ${t.loadSeconds ?? '?'} s: ${t.url})\n`);
  }
}

// Prüft einen frisch gemeldeten Link, bis er geht (oder der Tunnel einen neuen Link bekommt).
async function watch(t, url) {
  await sleep(t.firstCheckDelay);
  for (let i = 0; t.url === url && i < 100; i++) {
    let ok = false;
    try {
      ok = await reachable(t);
    } catch (err) {
      t.problem = `Prüfung fehlgeschlagen (${err?.message ?? err})`; // nie das ganze Skript abstürzen lassen
    }
    if (ok) return declareWinner(t);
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
    if (t.fatal?.(t.log)) {
      t.problem = t.fatal(t.log);
      return;
    }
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

// Ngrok (optional): feste Adresse aus ~/.impostor-table/ngrok-domain.txt, falls vorhanden
const DATA_DIR = process.env.DATA_DIR || path.join(homedir(), '.impostor-table');
let ngrokDomain = '';
try {
  ngrokDomain = readFileSync(path.join(DATA_DIR, 'ngrok-domain.txt'), 'utf8')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
} catch {}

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
      '-o', 'BatchMode=yes', // nie nach einem Passwort fragen (würde das Fenster blockieren)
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
    name: 'Ngrok',
    cmd: 'ngrok',
    args: () => [
      'http',
      LOCAL,
      '--log', 'stdout',
      '--log-format', 'logfmt',
      ...(ngrokDomain ? ['--url', `https://${ngrokDomain}`] : []),
    ],
    findUrl: (text) => text.match(/url=(https:\/\/[a-z0-9.-]+)/i)?.[1],
    firstCheckDelay: 2000,
    missingText: 'nicht eingerichtet (optional, siehe README)',
    fatal: (log) =>
      log.some((l) => /ERR_NGROK_4018|authtoken|authentication failed/i.test(l))
        ? 'Schlüssel fehlt: ngrok config add-authtoken DEIN-SCHLÜSSEL'
        : log.some((l) => /ERR_NGROK_(?:320|319|15002)|domain/i.test(l) && /err|fail/i.test(l))
          ? 'Problem mit der festen Adresse in ngrok-domain.txt'
          : null,
  },
].map((t) => ({ ...t, url: null, problem: 'noch kein Link', log: [], restarts: 0, missing: false }));

console.log('Starte Internet-Tunnel (Cloudflare, localhost.run und – falls eingerichtet – Ngrok) …');
for (const t of tunnels) startTunnel(t);

// Nach einer Minute ohne funktionierenden Link: sagen, woran es hängt.
setTimeout(() => {
  if (winner) return;
  console.log('\nHinweis: Noch kein Link funktioniert. Es wird weiter geprüft.');
  for (const t of tunnels) console.log(`  ${t.name}: ${t.url ?? '–'}  (${t.problem})`);
  const hints = tunnels.flatMap((t) => t.log.filter((l) => /ERR|error|failed|denied/i.test(l)).slice(-3));
  if (hints.length) console.log('Letzte Fehlermeldungen:\n  ' + hints.join('\n  '));
  if (tunnels[0].log.some((l) => /status 429/.test(l))) {
    console.log(
      '\nCloudflare sagt "429 = zu viele Anfragen": Nach vielen Neustarts sperrt Cloudflare die\n' +
        'Gratis-Tunnel für deinen Anschluss eine Weile. Lass das Programm einfach laufen oder\n' +
        'starte erst in etwa einer Stunde neu – jeder Neustart verlängert die Sperre.',
    );
  }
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
