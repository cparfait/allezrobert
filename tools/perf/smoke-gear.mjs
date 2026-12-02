// Vérifie dans le navigateur que le vestiaire liste les nouveaux casques et lunettes, et qu'un casque se pose.
import { readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
const code = readFileSync('apps/client/.env.local', 'utf8').split('=').slice(1).join('=').trim();
const chrome = [process.env.CHROME_PATH, `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`].filter(Boolean).find((p) => existsSync(p));
const profile = resolve('out/captures/chrome-gear');
rmSync(profile, { recursive: true, force: true }); mkdirSync(profile, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, userDataDir: profile,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--window-size=1400,900'], defaultViewport: { width: 1400, height: 900 } });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('[pageerror] ' + String(e).slice(0, 240)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('[error] ' + m.text().slice(0, 200)); });
const click = (src) => page.evaluate((source) => {
  const rx = new RegExp(source, 'i');
  const t = [...document.querySelectorAll('button, a')].find((b) => rx.test((b.textContent ?? '').trim()));
  t?.click(); return t ? (t.textContent ?? '').trim().slice(0, 22) : null;
}, src.source);
await page.goto('http://localhost:5180/?style=real', { waitUntil: 'domcontentloaded', timeout: 60000 });
await new Promise((d) => setTimeout(d, 2500));
await page.evaluate((value) => {
  const dialog = document.querySelector('dialog[open]'); const input = dialog?.querySelector('input');
  if (input) { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); dialog.querySelector('button[type=submit]')?.click(); }
}, code);
await new Promise((d) => setTimeout(d, 4000));
await click(/sans compte|Continuer sans/);
await new Promise((d) => setTimeout(d, 17000));
await click(/^Rouler$/);
await new Promise((d) => setTimeout(d, 4000));
await click(/Passer le tutoriel/);
await new Promise((d) => setTimeout(d, 4000));
await click(/^(Passer|Oui|Terminer)/);
for (let i = 0; i < 20; i++) { if (await page.evaluate(() => !!document.querySelector('button[data-tab="garage"]'))) break; await new Promise((d) => setTimeout(d, 2000)); }
await page.evaluate(() => document.querySelector('button[data-tab="garage"]')?.click());
await new Promise((d) => setTimeout(d, 10000));
console.log('onglet Tenue :', await page.evaluate(() => {
  const t = [...document.querySelectorAll('[data-v3-top] button, .ar-v3-garage button')].find((b) => /tenue/i.test(b.textContent ?? ''));
  t?.click(); return t ? t.textContent.trim().slice(0, 20) : null;
}));
await new Promise((d) => setTimeout(d, 5000));
// Catégorie « Casque » du vestiaire
console.log('catégorie Casque :', await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => /^casque/i.test((x.textContent ?? '').trim()));
  b?.click(); return b ? b.textContent.trim().slice(0, 18) : null;
}));
await new Promise((d) => setTimeout(d, 6000));
// Ouvre la famille « Giro » et essaie le premier casque.
console.log('famille Giro :', await page.evaluate(() => {
  const b = [...document.querySelectorAll('.v3-fold')].find((x) => /^giro/i.test((x.textContent ?? '').replace(/\s+/g, ' ').trim()));
  b?.click(); return b ? b.textContent.replace(/\s+/g, ' ').trim().slice(0, 16) : null;
}));
await new Promise((d) => setTimeout(d, 3000));
console.log('casque choisi :', await page.evaluate(() => {
  const b = [...document.querySelectorAll('.v3-chip')].find((x) => !/locked/.test(x.className));
  b?.click(); return b ? (b.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 26) : null;
}));
await new Promise((d) => setTimeout(d, 6000));
const state = await page.evaluate(() => ({
  articles: [...document.querySelectorAll('.v3-chip')].map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 26)).slice(0, 12),
  total: document.querySelectorAll('.v3-chip').length,
  familles: [...document.querySelectorAll('.v3-fold')].map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 24)).slice(0, 10),
}));
console.log(JSON.stringify(state, null, 1));
await page.screenshot({ path: 'out/captures/gear-tenue.png' });
console.log('erreurs :', errors.slice(0, 6).join(' | ') || 'aucune');
await browser.close();
