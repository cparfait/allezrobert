// Ouvre le garage dans un Chrome sans fenêtre, passe en vue « Face » et capture le buste du coureur.
// Sert à vérifier à l'œil ce que les shaders de tenue dessinent (col fermé, couleur du maillot).
//
//   node tools/perf/smoke-face.mjs [real|v3] [sortie.png]
import { readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const style = process.argv[2] ?? 'real';
const out = process.argv[3] ?? `out/captures/${style}-buste.png`;
const code = readFileSync('apps/client/.env.local', 'utf8').split('=').slice(1).join('=').trim();
const chrome = [
  process.env.CHROME_PATH,
  `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
].filter(Boolean).find((path) => existsSync(path));
const profile = resolve('out/captures/chrome-buste-' + style);
rmSync(profile, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });
mkdirSync(resolve(out, '..'), { recursive: true });

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  userDataDir: profile,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--window-size=1400,900'],
  defaultViewport: { width: 1400, height: 900 },
});
const page = await browser.newPage();
const click = (source) => page.evaluate((src) => {
  const rx = new RegExp(src, 'i');
  const target = [...document.querySelectorAll('button, a')].find((b) => rx.test((b.textContent ?? '').trim()));
  target?.click();
  return target ? (target.textContent ?? '').trim().slice(0, 22) : null;
}, source.source);

await page.goto(`http://localhost:5180/?style=${style}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await new Promise((done) => setTimeout(done, 2500));
await page.evaluate((value) => {
  const dialog = document.querySelector('dialog[open]');
  const input = dialog?.querySelector('input');
  if (input) { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); dialog.querySelector('button[type=submit]')?.click(); }
}, code);
await new Promise((done) => setTimeout(done, 4000));
await click(/sans compte|Continuer sans/);
await new Promise((done) => setTimeout(done, 16000));
await click(/^Rouler$/);
await new Promise((done) => setTimeout(done, 4000));
await click(/Passer le tutoriel/);
await new Promise((done) => setTimeout(done, 4000));
await click(/^(Passer|Oui|Terminer)/);
for (let i = 0; i < 20; i++) {
  if (await page.evaluate(() => !!document.querySelector('button[data-tab="garage"]'))) break;
  await new Promise((done) => setTimeout(done, 2000));
}
await page.evaluate(() => document.querySelector('button[data-tab="garage"]')?.click());
await new Promise((done) => setTimeout(done, 14000));
console.log('caméra :', await click(/^Face$/));
await new Promise((done) => setTimeout(done, 7000));
await page.screenshot({ path: out });
console.log('capture :', out);
await browser.close();
