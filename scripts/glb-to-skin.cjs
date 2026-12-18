// Wandelt eine stehende Figur (GLB) in eine sitzende Tisch-Figur um (Arme weg, Beine gebeugt, Teile getrennt).
// Aufruf: node scripts/glb-to-skin.cjs <name> <eingabe.glb> <ausgabe.glb>
// <name> ist ein Eintrag in CFG in scripts/glb-to-skin.html (dort stehen die Maße des Modells).
// Läuft im Browser (Playwright), damit Texturen und Materialien erhalten bleiben.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const [name, input, output] = process.argv.slice(2);
if (!name || !input || !output) {
  console.error('Aufruf: node scripts/glb-to-skin.cjs <name> <eingabe.glb> <ausgabe.glb>');
  process.exit(1);
}
const root = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const file = url === '/input.glb' ? path.resolve(input) : url.startsWith('/three/') ? path.join(root, 'node_modules', url) : path.join(__dirname, 'glb-to-skin.html');
  fs.readFile(file, (err, data) => {
    if (err) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.html') ? 'text/html' : 'model/gltf-binary' });
    res.end(data);
  });
});
server.listen(0, async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error(e.message));
    await page.goto(`http://localhost:${server.address().port}/?m=${encodeURIComponent(name)}`);
    await page.waitForFunction(() => window.done, null, { timeout: 60000 });
    console.log(await page.evaluate(() => window.done));
    fs.writeFileSync(output, Buffer.from(await page.evaluate(() => window.out), 'base64'));
  } finally {
    await browser.close();
    server.close();
  }
});
