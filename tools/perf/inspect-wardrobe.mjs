// Ouvre le garage, passe au panneau « Personnage » et liste les articles d'un emplacement du vestiaire.
// Sert à vérifier ce que le joueur voit : noms, nombre, tuile choisie.
//
//   node tools/perf/inspect-wardrobe.mjs [HEAD_TYPE|HAIR|FACIAL_HAIR] [male|female]
import { readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const [slot = 'HEAD_TYPE', sex = 'male'] = process.argv.slice(2);
const code = readFileSync('apps/client/.env.local', 'utf8').split('=').slice(1).join('=').trim();
const chrome = [
  process.env.CHROME_PATH,
  `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
].filter(Boolean).find((path) => existsSync(path));
const profile = resolve('out/captures/chrome-vestiaire');
rmSync(profile, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: chrome, headless: true, userDataDir: profile,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--window-size=1400,900'],
  defaultViewport: { width: 1400, height: 900 },
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error).slice(0, 200)));
await page.evaluateOnNewDocument((value) => localStorage.setItem('ar.v3.equipment', value),
  JSON.stringify({ bike: 'base', color: 0, sex, kit: {} }));
const click = (source) => page.evaluate((src) => {
  const rx = new RegExp(src, 'i');
  const target = [...document.querySelectorAll('button, a')].find((b) => rx.test((b.textContent ?? '').trim()));
  target?.click();
  return target ? (target.textContent ?? '').trim().slice(0, 22) : null;
}, source.source);

await page.goto('http://localhost:5180/?style=real', { waitUntil: 'domcontentloaded', timeout: 60000 });
await new Promise((done) => setTimeout(done, 2500));
await page.evaluate((value) => {
  const dialog = document.querySelector('dialog[open]');
  const input = dialog?.querySelector('input');
  if (input) {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    dialog.querySelector('button[type=submit]')?.click();
  }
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
await new Promise((done) => setTimeout(done, 12000));
console.log('onglet Personnage :', await click(/^Personnage$/));
await new Promise((done) => setTimeout(done, 4000));
console.log('emplacement ' + slot + ' :', await page.evaluate((value) => {
  const tile = [...document.querySelectorAll('.gr-slot')].find((node) => node.dataset.v3Slot === value);
  tile?.click();
  return tile ? (tile.textContent ?? '').trim() : 'absent';
}, slot));
await new Promise((done) => setTimeout(done, 5000));
console.log(await page.evaluate((value) => {
  const title = [...document.querySelectorAll('b, strong, h3, .gr-type')].map((node) => (node.textContent ?? '').trim())
    .find((text) => new RegExp('^' + value, 'i').test(text)) ?? '';
  const chips = [...document.querySelectorAll('.v3-chip')].map((node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim());
  return JSON.stringify({ titre: title, total: chips.length, articles: chips }, null, 1);
}, slot === 'HEAD_TYPE' ? 'Tête' : slot === 'HAIR' ? 'Cheveux' : 'Barbe'));
if (errors.length) console.log('erreurs :', errors.slice(0, 4).join(' | '));
await browser.close();
