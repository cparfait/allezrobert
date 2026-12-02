// Ouvre le jeu dans un Chrome sans fenêtre, capture les erreurs de la console et les exceptions de page, puis
// enregistre une capture d'écran. Sert à diagnostiquer « le garage est vide » sans accès au navigateur du joueur.
//
//   node tools/perf/smoke.mjs [url] [--out capture.png] [--wait 20000] [--style reel|beta]
//
// Le profil est vierge (premier lancement) et WebGPU est activé comme dans tools/perf/src/measure.ts.
import { mkdirSync, rmSync } from 'node:fs';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const url = args.find((value) => value.startsWith('http')) ?? 'http://localhost:5180/';
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const out = option('--out', 'out/captures/smoke.png');
const wait = Number(option('--wait', '25000'));

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
    `${process.env['PROGRAMFILES(X86)']}\\Google\\Chrome\\Application\\chrome.exe`,
    `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  ].filter(Boolean);
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error('Chrome introuvable : définir CHROME_PATH');
  return found;
}

const profile = resolve('out/captures/chrome-smoke');
rmSync(profile, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });
mkdirSync(resolve(out, '..'), { recursive: true });

const browser = await puppeteer.launch({
  executablePath: chromePath(),
  headless: true,
  userDataDir: profile,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=default', '--window-size=1280,800'],
  defaultViewport: { width: 1280, height: 800 },
});

const page = await browser.newPage();
const logs = [];
page.on('console', (message) => logs.push(`[${message.type()}] ${message.text()}`.slice(0, 300)));
page.on('pageerror', (error) => logs.push(`[pageerror] ${String(error).slice(0, 400)}`));
page.on('requestfailed', (request) => logs.push(`[requestfailed] ${request.url().slice(0, 160)} ${request.failure()?.errorText ?? ''}`));
page.on('response', (response) => {
  if (response.status() >= 400) logs.push(`[http ${response.status()}] ${response.url().slice(0, 160)}`);
});

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await new Promise((done) => setTimeout(done, wait));

// Ce que la page affiche : titre, nombre de boutons, contenu textuel du garage s'il est là.
const state = await page.evaluate(() => ({
  titre: document.querySelector('h1')?.textContent?.trim().slice(0, 60) ?? null,
  connexion: !!document.querySelector('#early-login'),
  splash: !!document.querySelector('#splash:not(.out)'),
  boutons: document.querySelectorAll('button').length,
  canvas: [...document.querySelectorAll('canvas')].map((c) => `${c.width}x${c.height}`),
  texte: document.body.innerText.replace(/\s+/g, ' ').slice(0, 400),
}));

await page.screenshot({ path: out, fullPage: false });
console.log('URL', url);
console.log('état', JSON.stringify(state, null, 1));
console.log('--- journal (' + logs.length + ' lignes)');
for (const line of logs.slice(0, 60)) console.log('  ' + line);
await browser.close();
