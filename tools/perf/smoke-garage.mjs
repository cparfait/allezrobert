import { readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
const code = readFileSync('apps/client/.env.local', 'utf8').split('=').slice(1).join('=').trim();
const style = process.argv[2] ?? 'real';
const chrome = [process.env.CHROME_PATH, `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`].filter(Boolean).find((p) => existsSync(p));
const profile = resolve('out/captures/chrome-o-' + style);
rmSync(profile, { recursive: true, force: true }); mkdirSync(profile, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, userDataDir: profile,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--window-size=1400,900'], defaultViewport: { width: 1400, height: 900 } });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('[pageerror] ' + String(e).slice(0, 400)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('[error] ' + m.text().slice(0, 250)); });
const click = (src) => page.evaluate((source) => {
  const rx = new RegExp(source, 'i');
  const t = [...document.querySelectorAll('button, a')].find((b) => rx.test((b.textContent ?? '').trim()));
  t?.click(); return t ? (t.textContent ?? '').trim().slice(0, 24) : null;
}, src.source);
await page.goto(`http://localhost:5180/?style=${style}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await new Promise((d) => setTimeout(d, 2500));
await page.evaluate((value) => {
  const dialog = document.querySelector('dialog[open]'); const input = dialog?.querySelector('input');
  if (input) { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); dialog.querySelector('button[type=submit]')?.click(); }
}, code);
await new Promise((d) => setTimeout(d, 4000));
await click(/sans compte|Continuer sans/);
await new Promise((d) => setTimeout(d, 16000));
await click(/^Rouler$/);
await new Promise((d) => setTimeout(d, 4000));
await click(/Passer le tutoriel/);
await new Promise((d) => setTimeout(d, 4000));
await click(/^(Passer|Oui|Terminer)/);
for (let i = 0; i < 20; i++) { if (await page.evaluate(() => !!document.querySelector('button[data-tab="garage"]'))) break; await new Promise((d) => setTimeout(d, 2000)); }
await page.evaluate(() => document.querySelector('button[data-tab="garage"]')?.click());
await new Promise((d) => setTimeout(d, 12000));
// Bouton « Vélo » de l'en-tête du panneau (data-v3-top), pas la puce de caméra du bas.
const clicked = await page.evaluate(() => {
  const top = document.querySelector('[data-v3-top]');
  const button = [...(top?.querySelectorAll('button') ?? [])].find((b) => /vélo/i.test(b.textContent ?? ''));
  button?.click();
  return button ? (button.textContent ?? '').trim().slice(0, 20) : [...(top?.querySelectorAll('button') ?? [])].map((b) => (b.textContent ?? '').trim()).join(' | ');
});
console.log('bouton cliqué :', clicked);
await new Promise((d) => setTimeout(d, 5000));
const state = await page.evaluate(() => ({
  ouverts: [...document.querySelectorAll('.ar-v3-garage > *')].filter((el) => !el.hidden).map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 50)),
  velos: [...document.querySelectorAll('.mm-bike')].map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 26)).slice(0, 6),
  marques: [...document.querySelectorAll('.v3-fold')].filter((b) => b.getBoundingClientRect().height > 0).map((b) => (b.textContent ?? '').trim().slice(0, 16)).slice(0, 12),
  chips: [...document.querySelectorAll('.v3-typechips button')].map((b) => (b.textContent ?? '').trim().slice(0, 16)),
}));
console.log(JSON.stringify(state, null, 1));
console.log('erreurs :', errors.slice(0, 6).join(' / ') || 'aucune');
await page.screenshot({ path: `out/captures/${style}-velo-ouvert.png` });
await browser.close();
