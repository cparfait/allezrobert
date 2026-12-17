/**
 * Génère les voix du jeu (speaker, coach, directeur sportif, tutoriel) dans d'autres langues, sur ce PC :
 * voix Piper, modèles de l'auteur. Aucun appel réseau, processeur seulement.
 *
 *   pnpm --filter @allezrobert/client exec tsx scripts/bake-voice-local.ts            (toutes les langues)
 *   pnpm --filter @allezrobert/client exec tsx scripts/bake-voice-local.ts es it      (celles-là)
 *
 * Répliques : scripts/voice-locales/<langue>.ts. Pour une langue de plus : y ajouter un fichier et la voix Piper.
 * Sortie : out/voix-langues/ (hors git, hors public/), rangée comme public/voice/ : <banque>/<langue>/<clé>-<empreinte>.mp3
 * et une table <banque>.json par banque. Seules les phrases nouvelles ou modifiées sont refaites.
 * Avec --installer, les langues demandées sont ensuite copiées dans public/voice/ (livrées avec le jeu) et leurs
 * tables fusionnées, sans toucher au français ni à l'anglais.
 *
 * Moteur : piper1-gpl dans WSL (~/piper-train/venv, celui qui a entraîné les voix), par piper_lot.py. Pas le piper.exe
 * de 2023 : sa phonétisation diffère de celle de l'entraînement et abîme les « r » allemands et portugais.
 *
 * Réglages : PIPER_PYTHON (python de WSL), PIPER_VOICES (dossier des .onnx, obligatoire), AR_VOICE_OUT. ffmpeg doit être dans le PATH.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { announcerLines } from '../src/audio/announcerLines.ts';
import { coachLines } from '../src/audio/coachLines.ts';
import { dsLines } from '../src/audio/dsLines.ts';
import { ONBOARDING_SCRIPT } from '../src/onboarding/script.ts';
import { de } from './voice-locales/de.ts';
import { es } from './voice-locales/es.ts';
import { it } from './voice-locales/it.ts';
import { nl } from './voice-locales/nl.ts';
import { pt } from './voice-locales/pt.ts';
import type { VoiceLocale } from './voice-locales/types.ts';

const LOCALES: Record<string, VoiceLocale> = { es, de, it, nl, pt };
const python = process.env.PIPER_PYTHON ?? '~/piper-train/venv/bin/python';
/** Exports d'entraînement, pas le dossier de l'application : elle le vide et le remplit à sa guise. */
const voices = process.env.PIPER_VOICES ?? '';
if (!voices) throw new Error('PIPER_VOICES manquant : dossier des modèles de voix (.onnx).');
const root = process.env.AR_VOICE_OUT ?? resolve(import.meta.dirname, '../../../out/voix-langues');
/** À changer avec le moteur ou ses réglages (piper_lot.py) : toutes les phrases sont alors refaites. */
const ENGINE = 'piper1-gpl|0.667|0.8|1.0';
/** Piper normalise chaque phrase à pleine échelle ; ramené au niveau des voix actuelles (≈ −17 LUFS). */
const GAIN_DB = Number(process.env.AR_VOICE_GAIN ?? -1);

type Bank = 'announcer' | 'coach' | 'ds' | 'tutorial';

/** Toutes les phrases d'une langue, par banque ; mêmes clés que l'anglais (plus `cs1`). */
function banks(loc: VoiceLocale): Record<Bank, Record<string, string>> {
  const announcer = { ...loc.announcer };
  for (let n = 0; n < 60; n++) announcer[`n${n}`] = loc.number(n, true);
  const coach = { ...loc.coach };
  for (let n = 0; n < 100; n++) coach[`n${n}`] = loc.number(n, false);
  for (let h = 1; h <= 9; h++) {
    coach[`c${h}`] = loc.hundred(h, false);
    coach[`cs${h}`] = loc.hundred(h, true);
  }
  const ds = { ...loc.ds };
  for (let n = 1; n < 100; n++) ds[`o${n}`] = loc.number(n, false);
  // Prénoms et noms des coureurs IA : ceux de la banque, dits par la voix de la langue.
  const enDs = dsLines('en');
  for (const [k, v] of Object.entries(enDs)) if (/^[fl]n-/.test(k)) ds[k] = v;
  const tutorial: Record<string, string> = {};
  const enTutorial: Record<string, string> = {};
  for (const [k, lines] of Object.entries(loc.tutorial)) lines.forEach((t, i) => (tutorial[`${k}-${i}`] = t));
  for (const [k, lines] of Object.entries(ONBOARDING_SCRIPT)) lines.forEach((l, i) => (enTutorial[`${k}-${i}`] = l.en));

  const same = (bank: string, got: Record<string, string>, ref: Record<string, string>) => {
    const missing = Object.keys(ref).filter((k) => !got[k]);
    const extra = Object.keys(got).filter((k) => !ref[k] && k !== 'cs1');
    if (missing.length || extra.length) throw new Error(`${loc.voice}, ${bank} : manque [${missing}], en trop [${extra}]`);
  };
  same('announcer', announcer, announcerLines('en'));
  same('coach', coach, coachLines('en'));
  same('ds', ds, enDs);
  same('tutorial', tutorial, enTutorial);
  return { announcer, coach, ds, tutorial };
}

/** « C:\\dossier » → « /mnt/c/dossier » (vu de WSL). */
const wsl = (p: string) => resolve(p).replace(/^([A-Za-z]):/, (_, d: string) => `/mnt/${d.toLowerCase()}`).replaceAll('\\', '/');

/** Synthèse d'un lot par un seul processus. */
function synth(model: string, jobs: { text: string; output_file: string }[]): Promise<void> {
  return new Promise((ok, ko) => {
    const p = spawn('wsl', ['--', 'bash', '-c', `${python} '${wsl(resolve(import.meta.dirname, 'piper_lot.py'))}' '${wsl(model)}'`], { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', ko);
    p.on('close', (code) => (code === 0 ? ok() : ko(new Error(`Piper : code ${code} ${err.slice(-600)}`))));
    p.stdin.end(`${jobs.map((j) => JSON.stringify({ text: j.text, output_file: wsl(j.output_file) })).join('\n')}\n`, 'utf8');
  });
}

/** Copie une langue de `root` dans public/voice/ : fichiers nouveaux, orphelins retirés, table fusionnée. */
function install(lang: string): void {
  const pub = resolve(import.meta.dirname, '../public/voice');
  type Tables = Record<string, Record<string, string>>;
  for (const bank of ['announcer', 'coach', 'ds', 'tutorial'] satisfies Bank[]) {
    const read = (dir: string): Tables => {
      const f = resolve(dir, bank, `${bank}.json`);
      return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as Tables) : {};
    };
    const table = read(root)[lang] as Record<string, string>;
    const dir = resolve(pub, bank, lang);
    mkdirSync(dir, { recursive: true });
    const keep = new Set(Object.values(table));
    for (const f of keep) if (!existsSync(resolve(pub, bank, f))) copyFileSync(resolve(root, bank, f), resolve(pub, bank, f));
    for (const f of readdirSync(dir)) if (!keep.has(`${lang}/${f}`)) rmSync(join(dir, f));
    writeFileSync(resolve(pub, bank, `${bank}.json`), `${JSON.stringify({ ...read(pub), [lang]: table }, null, 1)}\n`);
  }
  console.log(`${lang} : installée dans public/voice/`);
}

const args = process.argv.slice(2);
const installing = args.includes('--installer');
const asked = args.filter((a) => a !== '--installer');
for (const l of asked) if (!LOCALES[l]) throw new Error(`Langue inconnue : ${l} (connues : ${Object.keys(LOCALES)})`);

for (const lang of asked.length ? asked : Object.keys(LOCALES)) {
  const loc = LOCALES[lang] as VoiceLocale;
  const model = join(voices, `${loc.voice}.onnx`);
  if (!existsSync(model)) throw new Error(`Voix introuvable : ${model} (PIPER_VOICES)`);
  // L'empreinte suit la voix : un modèle réentraîné (même nom) refait les phrases.
  const voiceId = createHash('sha256').update(readFileSync(model)).digest('hex').slice(0, 16);
  const tmp = mkdtempSync(join(tmpdir(), 'ar-voix-'));
  const todo: { text: string; output_file: string; mp3: string }[] = [];
  for (const [bank, lines] of Object.entries(banks(loc))) {
    const dir = resolve(root, bank, lang);
    mkdirSync(dir, { recursive: true });
    const table: Record<string, string> = {};
    for (const [key, written] of Object.entries(lines)) {
      const text = loc.spoken.reduce((t, [a, b]) => t.replaceAll(a, b), written);
      const hash = createHash('sha256').update(`${voiceId}|${ENGINE}|${GAIN_DB}|${text}`).digest('hex').slice(0, 10);
      table[key] = `${lang}/${key}-${hash}.mp3`;
      const mp3 = resolve(root, bank, table[key] as string);
      if (!existsSync(mp3) || !statSync(mp3).size) todo.push({ text, mp3, output_file: join(tmp, `${todo.length}.wav`) });
    }
    const keep = new Set(Object.values(table));
    for (const f of readdirSync(dir)) if (!keep.has(`${lang}/${f}`)) rmSync(join(dir, f));
    const index = resolve(root, bank, `${bank}.json`);
    const all = existsSync(index) ? JSON.parse(readFileSync(index, 'utf8')) : {};
    writeFileSync(index, `${JSON.stringify({ ...all, [lang]: table }, null, 1)}\n`);
    writeFileSync(resolve(root, bank, `${lang}.textes.json`), `${JSON.stringify(lines, null, 1)}\n`);
  }
  if (todo.length) await synth(model, todo.map(({ text, output_file }) => ({ text, output_file })));
  for (const j of todo) {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', j.output_file, '-af', `volume=${GAIN_DB}dB`, '-ac', '1', '-ar', '44100', '-b:a', '96k', j.mp3], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`ffmpeg (${j.text}) : ${r.error ?? r.stderr}`);
  }
  rmSync(tmp, { recursive: true, force: true });
  console.log(`${lang} (${loc.voice}) : ${todo.length} phrase(s) générée(s)`);
  if (installing) install(lang);
}
