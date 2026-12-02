// Vérifie le clignotement : ouvre le garage, choisit un vélo d'une autre marque, capture trois images.
import { readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
const code = readFileSync('apps/client/.env.local', 'utf8').split('=').slice(1).join('=').trim();
const chrome = [process.env.CHROME_PATH, `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`].filter(Boolean).find((p) => existsSync(p));
const profile = resolve('out/captures/chrome-r');
rmSync(profile, { recursive: true, force: true }); mkdirSync(profile, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, userDataDir: profile,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--window-size=1400,900'], defaultViewport: { width: 1400, height: 900 } });
const page = await browser.newPage();
const click = (src) => page.evaluate((source) => {
  const rx = new RegExp(source, 'i');
  const t = [...document.querySelectorAll('button, a')].find((b) => rx.test((b.textContent ?? '').trim()));
  t?.click(); return t ? (t.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 26) : null;
}, src.source);
await page.goto('http://localhost:5180/?style=real', { waitUntil: 'domcontentloaded', timeout: 60000 });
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
console.log('onglet Vélo :', await page.evaluate(() => {
  const top = document.querySelector('[data-v3-top]');
  const b = [...(top?.querySelectorAll('button') ?? [])].find((x) => /vélo/i.test(x.textContent ?? ''));
  b?.click(); return b ? b.textContent.trim() : null;
}));
await new Promise((d) => setTimeout(d, 4000));
console.log('marque Canyon :', await page.evaluate(() => {
  const b = [...document.querySelectorAll('.v3-fold')].find((x) => /^Canyon/i.test((x.textContent ?? '').trim()));
  b?.click(); return b ? b.textContent.replace(/\s+/g, ' ').trim().slice(0, 20) : null;
}));
await new Promise((d) => setTimeout(d, 2500));
console.log('vélo choisi :', await page.evaluate(() => {
  const row = [...document.querySelectorAll('.mm-bike[data-v3-bike]')][0];
  row?.click(); return row ? row.textContent.replace(/\s+/g, ' ').trim().slice(0, 30) : null;
}));
console.log('lignes clignotantes :', await page.evaluate(() => document.querySelectorAll('.v3-blink').length));
await new Promise((d) => setTimeout(d, 400));
console.log('lignes clignotantes (+400 ms) :', await page.evaluate(() => document.querySelectorAll('.v3-blink').length));
for (let i = 1; i <= 8; i++) {
  await new Promise((d) => setTimeout(d, 500));
  await page.screenshot({ path: `out/captures/blink-${i}.png` });
}
console.log('captures : out/captures/blink-1..4.png');
await browser.close();
