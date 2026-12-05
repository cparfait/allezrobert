import { readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
const code = readFileSync('apps/client/.env.local', 'utf8').split('=').slice(1).join('=').trim();
const style = process.argv[2] ?? 'real';
const bike = process.argv[3] ?? 'canyonluxmountainbike2019';
const chrome = [process.env.CHROME_PATH, `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`].filter(Boolean).find((p) => existsSync(p));
const profile = resolve('out/captures/chrome-p-' + style);
rmSync(profile, { recursive: true, force: true }); mkdirSync(profile, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, userDataDir: profile,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--window-size=1400,900'], defaultViewport: { width: 1400, height: 900 } });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('[pageerror] ' + String(e).slice(0, 400)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('[error] ' + m.text().slice(0, 250)); });
page.on('response', (r) => { if (r.status() >= 400) errors.push(`[http ${r.status()}] ${r.url().split('/').slice(-2).join('/')}`); });
await page.evaluateOnNewDocument((value) => {
  localStorage.setItem('ar.v3.equipment', value);
  localStorage.setItem('ar.tutorial', 'done');
}, JSON.stringify({ bike, color: 0, kit: {} }));
const click = (src) => page.evaluate((source) => {
  const rx = new RegExp(source, 'i');
  const t = [...document.querySelectorAll('button, a')].find((b) => rx.test((b.textContent ?? '').trim()));
  t?.click(); return t ? (t.textContent ?? '').trim().slice(0, 22) : null;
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
await new Promise((d) => setTimeout(d, 14000));
const state = await page.evaluate(() => ({
  veloEquipe: localStorage.getItem('ar.v3.equipment'),
  fiche: document.querySelector('.ar-v3-garage')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 120) ?? null,
}));
console.log('style=' + style, '| vélo demandé :', bike);
console.log(JSON.stringify(state, null, 1));
console.log('erreurs :', errors.slice(0, 8).join(' | ') || 'aucune');
await page.screenshot({ path: `out/captures/${style}-bike-${bike}.png` });
await browser.close();
