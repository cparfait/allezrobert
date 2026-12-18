import { describe, expect, it } from 'vitest';
import { ANNOUNCES, announcerLines } from '../src/audio/announcerLines.ts';
import { dsLines } from '../src/audio/dsLines.ts';
import { coachLines } from '../src/audio/coachLines.ts';
import { DirecteurSportif, type DsInput, type DsLine } from '../src/game/directeur.ts';
import { pickFresh } from '../src/game/variety.ts';

describe('textes sans redite', () => {
  it('jamais deux fois de suite la même variante, et toutes finissent par sortir', () => {
    const got = Array.from({ length: 200 }, () => pickFresh('essai', 5));
    for (let i = 1; i < got.length; i++) expect(got[i]).not.toBe(got[i - 1]);
    expect(new Set(got).size).toBe(5);
  });
  it('speaker : chaque variante est faite de morceaux enregistrés', () => {
    const bank = announcerLines('fr');
    for (const list of Object.values(ANNOUNCES)) for (const keys of list) for (const k of keys) expect(bank[k], k).toBeTruthy();
  });
  it('directeur sportif : textes variés, voix toujours enregistrée et identique au texte affiché', () => {
    const base: DsInput = { watts3s: 200, ftpWatts: 280, gradePercent: 0, timeTrial: false, gapAheadM: 2, gapBehindM: 2, speedMs: 11, remainingM: null, attacks: [], cracks: [] };
    const plain = (s: string) => s.toLocaleLowerCase('fr').replace(/[^\p{L}]/gu, '');
    const cases: Array<Partial<DsInput>> = [{ attacks: ['Inconnu'] }, { attacks: ['Inconnu'], gapAheadM: null }, { cracks: ['Inconnu'] }, { remainingM: 180 }, { remainingM: 950 }, { gapAheadM: 60 }, { gapAheadM: null, gapBehindM: 60 }];
    for (const c of cases) {
      const seen = new Set<string>();
      for (let i = 0; i < 40; i++) {
        const l = new DirecteurSportif().update(0.1, { ...base, ...c })[0] as DsLine;
        seen.add(l.fr);
        for (const lang of ['fr', 'en'] as const) {
          const bank = { ...coachLines(lang), ...dsLines(lang) } as Record<string, string>;
          for (const k of l.keys![lang]) expect(bank[k], k).toBeTruthy();
          // Nom absent de la banque ou nombre : la voix le dit autrement, on ne compare que les phrases fixes.
          if (!c.attacks && !c.cracks && c.gapBehindM === undefined) expect(plain(l.keys![lang].map((k) => bank[k]).join(''))).toBe(plain(l[lang]));
        }
      }
      expect(seen.size, JSON.stringify(c)).toBeGreaterThanOrEqual(3);
    }
  });
});
