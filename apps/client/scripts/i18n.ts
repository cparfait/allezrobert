/**
 * Relève les textes anglais à traduire et contrôle les catalogues src/i18n/locales/<langue>.json.
 *
 *   pnpm --filter @allezrobert/client i18n              ce qui manque dans chaque langue
 *   pnpm --filter @allezrobert/client i18n --ecrire     écrit out/i18n/textes.json et manque-<langue>.tsv (numéro, texte), à traduire
 *   pnpm --filter @allezrobert/client i18n --ajouter d  fusionne d/<langue>-*.tsv (numéro, traduction) dans les catalogues
 *
 * Les textes du compagnon sont aussi écrits dans apps/companion/src/locales/ (le téléphone ne charge pas ceux du jeu).
 *
 * Un texte est relevé s'il passe par tx / txAll / strings, ou s'il est la valeur `en` d'une paire { fr, en }.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ONBOARDING_SCRIPT } from '../src/onboarding/script.ts';
import { de } from './voice-locales/de.ts';
import { es } from './voice-locales/es.ts';
import { it } from './voice-locales/it.ts';
import { nl } from './voice-locales/nl.ts';
import { pt } from './voice-locales/pt.ts';
import { collectTexts } from './i18n-extract.ts';

const LANGS = ['es', 'de', 'it', 'pt', 'nl'] as const;
const repo = resolve(import.meta.dirname, '../../..');
const file = (l: string) => resolve(import.meta.dirname, `../src/i18n/locales/${l}.json`);
const read = (f: string): Record<string, string> => (existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as Record<string, string>) : {});

const { texts, unknown } = collectTexts(repo);
/** Même ordre que les fichiers : le traducteur lit les textes d'un écran à la suite. */
const keys = [...texts.keys()];
const args = process.argv.slice(2);
const out = resolve(repo, 'out/i18n');
const save = (f: string, all: Record<string, string>, kept: string[]) => writeFileSync(f, `${JSON.stringify(Object.fromEntries(kept.filter((k) => all[k]).sort().map((k) => [k, all[k]])), null, 1)}\n`);
if (args[0] === '--ajouter') {
  const dir = resolve(args[1] ?? out);
  const numbered = JSON.parse(readFileSync(resolve(out, 'textes.json'), 'utf8')) as string[];
  const voices = { es, de, it, pt, nl };
  for (const l of LANGS) {
    const all = { ...read(file(l)) };
    // Sous-titres du tutoriel : ceux que dit la voix.
    for (const [k, lines] of Object.entries(ONBOARDING_SCRIPT)) lines.forEach((x, i) => (all[x.en] = voices[l].tutorial[k as keyof typeof ONBOARDING_SCRIPT]?.[i] ?? ''));
    for (const f of readdirSync(dir).filter((n) => n.startsWith(`${l}-`) && n.endsWith('.tsv')))
      for (const row of readFileSync(resolve(dir, f), 'utf8').split(/\r?\n/)) {
        const [, n, text] = /^(\d+)\t(.*)$/.exec(row) ?? [];
        const key = n && numbered[Number(n)];
        if (key && text) all[key] = text.replaceAll('\\n', '\n');
      }
    save(file(l), all, keys);
    save(resolve(repo, `apps/companion/src/locales/${l}.json`), all, keys.filter((k) => texts.get(k)?.some((f) => /^(apps\/companion|packages\/shared)\//.test(f))));
  }
}
console.log(`${texts.size} textes`);
const holes = (s: string) => [...new Set([...s.matchAll(/\{(\d+)(?:\|[^{}]*)?\}/g)].map((m) => m[1]))].sort().join();
for (const l of LANGS) {
  const have = read(file(l));
  const missing = [...texts.keys()].filter((k) => !have[k]);
  const bad = Object.entries(have).filter(([k, v]) => holes(k) !== holes(v)).map(([k]) => k);
  console.log(`${l} : ${missing.length} à traduire, ${bad.length} avec des trous différents${bad.length ? ` : ${bad.slice(0, 5).join(' | ')}` : ''}`);
  if (args[0] === '--ecrire') {
    mkdirSync(out, { recursive: true });
    writeFileSync(resolve(out, 'textes.json'), JSON.stringify(keys));
    let from = '';
    const rows = missing.flatMap((k) => {
      const f = texts.get(k)?.[0] ?? '';
      const head = f === from ? [] : [`## ${f}`];
      from = f;
      return [...head, `${keys.indexOf(k)}\t${k.replaceAll('\n', '\\n')}`];
    });
    writeFileSync(resolve(out, `manque-${l}.tsv`), `${rows.join('\n')}\n`);
  }
}
if (args.includes('--inconnus')) for (const u of unknown) console.log(u);
