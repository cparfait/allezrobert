// Ouvre le garage dans un Chrome sans fenêtre et affiche l'état du maillot du coureur monté : coupe visible,
// texture et coloris, uniformes du style Réel (aplat, cuissard). Sert à vérifier un changement de tenue.
//
//   node tools/perf/inspect-kit.mjs [real|v3]
import { readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const style = process.argv[2] ?? 'real';
const code = readFileSync('apps/client/.env.local', 'utf8').split('=').slice(1).join('=').trim();
const chrome = [
  process.env.CHROME_PATH,
  `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
].filter(Boolean).find((path) => existsSync(path));
const profile = resolve('out/captures/chrome-kit-' + style);
rmSync(profile, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: chrome, headless: true, userDataDir: profile,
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
await new Promise((done) => setTimeout(done, 14000));

console.log(await page.evaluate(() => {
  const round = (color) => [color.r, color.g, color.b].map((value) => value.toFixed(3)).join(',');
  const list = globalThis.__arV3 ?? [];
  if (!list.length) return 'aucune vue V3 (le garage est-il ouvert ?)';
  return list.map((view, index) => {
    const rider = view.debugRider;
    if (!rider) return `vue ${index} : pas de coureur monté`;
    const shown = rider.groups
      .filter(({ node }) => node.visible && /^LOD0_/.test(node.name))
      .map(({ id }) => id).join('+');
    const jersey = rider.groups.find(({ id, node }) => id === 40 && node.visible) ? 'long' : 'court';
    return `vue ${index} · maillot ${jersey} · groupes ${shown} · coloris ${round(rider.kit.color.value)}`
      + ` · aplat ${rider.kit.flat.value} (${round(rider.kit.flatColor.value)})`
      + ` · cuissard ${rider.kit.shorts.value} (${round(rider.kit.shortsColor.value)})`
      + ` · col comblé ${rider.closing.on.value}`;
  }).join('\n');
}));
await browser.close();
