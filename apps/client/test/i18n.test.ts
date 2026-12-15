import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { UI_LANGS } from '@allezrobert/shared';
import { describe, expect, it } from 'vitest';
import { collectTexts, ROUTES_FILE } from '../scripts/i18n-extract.ts';

const repo = resolve(import.meta.dirname, '../../..');
const read = (f: string) => JSON.parse(readFileSync(resolve(repo, f), 'utf8')) as Record<string, string>;
const holes = (s: string) => [...new Set([...s.matchAll(/\{(\w+)(?:\|[^{}]*)?\}/g)].map((m) => m[1]))].sort().join();
/** Balises d'affichage ; celles de la voix (<emotion>, <break>…) ne servent qu'au tutoriel parlé français et anglais. */
const tags = (s: string) => (s.match(/<(?!emotion|break|speed|volume)[^>]+>/g) ?? []).map((t) => t.replace(/ (title|aria-label|alt|placeholder)="[^"]*"/g, '')).sort().join();
const { texts } = collectTexts(repo);

// Un texte ajouté au jeu sans traduction s'affiche en anglais : `pnpm -s i18n --ecrire` liste ce qui manque.
describe.each(UI_LANGS.filter((l) => l !== 'fr' && l !== 'en'))('catalogue %s', (l) => {
  const game = read(`apps/client/src/i18n/locales/${l}.json`);
  it('traduit tous les textes du jeu et du compagnon', () => {
    // Les noms de parcours des zones ajoutées après coup restent en anglais sans faire échouer le test.
    expect([...texts].filter(([k, f]) => !game[k] && f.some((x) => x !== ROUTES_FILE)).map(([k]) => k)).toEqual([]);
  });
  it('garde les trous et les balises', () => {
    expect(Object.entries(game).filter(([k, v]) => holes(k) !== holes(v) || tags(k) !== tags(v)).map(([k, v]) => `${k} → ${v}`)).toEqual([]);
  });
  it('donne au téléphone les textes du compagnon', () => {
    const phone = read(`apps/companion/src/locales/${l}.json`);
    const own = [...texts].filter(([, f]) => f.some((x) => x.startsWith('apps/companion/'))).map(([k]) => k);
    expect(own.filter((k) => phone[k] !== game[k])).toEqual([]);
  });
  it('traduit le site de présentation', () => {
    expect(Object.keys(read('deploy/site/i18n/en.json')).filter((k) => !read(`deploy/site/i18n/${l}.json`)[k])).toEqual([]);
  });
});
