// Startet den Server und (falls installiert) einen Cloudflare-Tunnel,
// damit Freunde über das Internet beitreten können.
import { spawn } from 'node:child_process';

const PORT = process.env.PORT || 3000;
const children = [];

const server = spawn(process.execPath, ['server/index.js'], { stdio: 'inherit', env: { ...process.env, PORT } });
children.push(server);

const tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`]);
children.push(tunnel);

let announced = false;
const scan = (chunk) => {
  const match = String(chunk).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (match && !announced) {
    announced = true;
    const line = '='.repeat(64);
    console.log(`\n${line}\n  Link für deine Freunde:  ${match[0]}\n${line}\n`);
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
