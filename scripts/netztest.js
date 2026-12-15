// Netztest: Prüft in ca. 20 Sekunden, ob DNS, Download, Upload und die Tunnel-Server erreichbar sind.
// Aufruf: npm.cmd run netztest
import dns from 'node:dns';
import net from 'node:net';

const results = [];
const say = (ok, label, detail) => {
  results.push({ ok, label });
  console.log(`${ok === true ? '✓' : ok === false ? '✗' : '!'} ${label}: ${detail}`);
};

async function testDns() {
  for (const host of ['trycloudflare.com', 'localhost.run', 'ngrok.com']) {
    try {
      const { address } = await dns.promises.lookup(host);
      say(true, `DNS ${host}`, address);
    } catch (err) {
      say(false, `DNS ${host}`, `nicht gefunden (${err.code})`);
    }
  }
}

function testPort(host, port, label) {
  return new Promise((resolve) => {
    const started = Date.now();
    const socket = net.connect({ host, port, timeout: 6000 });
    socket.on('connect', () => {
      say(true, label, `erreichbar (${Date.now() - started} ms)`);
      socket.destroy();
      resolve();
    });
    const fail = (why) => {
      say(false, label, why);
      socket.destroy();
      resolve();
    };
    socket.on('timeout', () => fail('keine Antwort – wird vermutlich von Firewall/Router blockiert'));
    socket.on('error', (err) => fail(`Fehler ${err.code}`));
  });
}

async function speed(label, url, init, bytes) {
  const started = Date.now();
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
    await res.arrayBuffer();
    const secs = (Date.now() - started) / 1000;
    const mbit = (bytes * 8) / secs / 1e6;
    const ok = mbit >= 2 ? true : mbit >= 0.5 ? 'warn' : false;
    say(ok, label, `${mbit.toFixed(1)} Mbit/s${ok === true ? '' : ' – sehr langsam'}`);
    return mbit;
  } catch (err) {
    say(false, label, `fehlgeschlagen (${err.cause?.code ?? err.name})`);
    return 0;
  }
}

console.log('Netztest läuft (ca. 20 Sekunden) …\n');
await testDns();
await testPort('region1.v2.argotunnel.com', 7844, 'Cloudflare-Tunnelserver (Port 7844)');
await testPort('localhost.run', 22, 'localhost.run (Port 22)');
await testPort('connect.ngrok-agent.com', 443, 'Ngrok (Port 443)');
const down = await speed('Download', 'https://speed.cloudflare.com/__down?bytes=10000000', {}, 10_000_000);
const up = await speed(
  'Upload',
  'https://speed.cloudflare.com/__up',
  { method: 'POST', body: new Uint8Array(3_000_000) },
  3_000_000,
);

console.log('\nAuswertung:');
if (results.every((r) => r.ok === true)) {
  console.log('Alles normal. Dein Netz ist nicht das Problem – dann hakt es beim Tunnel-Anbieter.');
} else {
  if (up > 0 && up < 2) console.log('- Dein Upload ist sehr langsam. Über jeden Tunnel lädt das Spiel dann lange.');
  if (down === 0 || up === 0) console.log('- Ein Speedtest ist fehlgeschlagen: Eine Firewall/ein Virenschutz bremst evtl. Node.js.');
  if (results.some((r) => r.ok === false && r.label.startsWith('DNS')))
    console.log('- DNS-Problem: Dein Router findet manche Namen nicht.');
  if (results.some((r) => r.ok === false && r.label.includes('Port')))
    console.log('- Ein Tunnelserver ist blockiert (Router-Kinderschutz, Firewall oder Virenschutz).');
}
console.log('\nSchick einen Screenshot von diesem Fenster, dann sehen wir weiter.');
