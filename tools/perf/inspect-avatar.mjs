// Ouvre le garage dans un Chrome sans fenêtre et affiche l'état du maillot du coureur monté : coupe visible,
// texture et coloris, uniformes du style Réel (aplat, cuissard). Sert à vérifier un changement de tenue.
//
//   node tools/perf/inspect-kit.mjs [real|v3]
import { readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const [head = '1700', hair = '1679', sex = 'male', colour = ''] = process.argv.slice(2);
const style = 'real';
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

await page.evaluateOnNewDocument((value) => localStorage.setItem('ar.v3.equipment', value), JSON.stringify({
  bike: 'base', color: 0, sex,
  kit: { HEAD_TYPE: { id: Number(head), color: 0 }, HAIR: { id: Number(hair), color: 0 }, HEAD_GEAR: { id: 9120, color: 0 } },
  hairColor: colour ? Number(colour) : undefined,
}));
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
  const short = (text) => (text ?? '').slice(0, 8);
  const list = globalThis.__arV3 ?? [];
  const parts = [];
  for (const [index, view] of list.entries()) {
    const rider = view.debugRider;
    if (!rider) { parts.push('vue ' + index + ' : pas de coureur'); continue; }
    parts.push('--- vue ' + index + ' sexe=' + rider.sex + ' corps=' + rider.body);
    for (const { material } of rider.originalMaterials) {
      if (!/^FLESH/i.test(material.name) || !/NodeMaterial$/.test(material.type)) continue;
      const map = material.map;
      parts.push('  peau ' + material.name + ' carte=' + (map ? map.image?.width + 'x' + map.image?.height + ' uuid=' + short(map.uuid) : 'aucune')
        + ' couleur=' + [material.color.r, material.color.g, material.color.b].map((v) => v.toFixed(2)).join(','));
    }
    const heads = rider.groups.filter(({ node }) => node.visible && /^LOD0_/.test(node.name)).map(({ id }) => id).join('+');
    parts.push('  groupes visibles ' + heads);
    for (const item of view.kit ?? []) {
      if (!['HAIR', 'HEAD_TYPE', 'HEAD_GEAR'].includes(item.item.type)) continue;
      const maps = item.left ? (() => { const out = []; item.left.traverse((node) => { if (node.isMesh) out.push(node.material.name + '[' + (node.material.map ? 'carte' : 'sans') + ']'); }); return out.join(' '); })() : 'aucun';
      parts.push('  pièce ' + item.item.type + ' ' + item.item.id + ' « ' + item.item.name + ' » modele=' + (item.left ? 'oui' : 'non') + ' ' + maps);
    }
  }
  return parts.join('\n');
}));
await browser.close();
