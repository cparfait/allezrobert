import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { announcerLines } from '../src/audio/announcerLines.ts';
import { coachLines } from '../src/audio/coachLines.ts';
import { dsLines } from '../src/audio/dsLines.ts';
import { VOICE_LANGS, bankOf, getVoiceLang, keysLang, loneHundred, setVoiceLang } from '../src/audio/voiceLang.ts';
import { ONBOARDING_SCRIPT } from '../src/onboarding/script.ts';

afterEach(() => setVoiceLang('auto'));

describe('langue des voix', () => {
  it('suit les menus par défaut, sinon le choix du joueur', () => {
    expect(getVoiceLang()).toBe('fr');
    setVoiceLang('es');
    expect(getVoiceLang()).toBe('es');
    setVoiceLang('xx');
    expect(getVoiceLang()).toBe('fr');
    setVoiceLang(undefined);
    expect(getVoiceLang()).toBe('fr');
  });

  it('prend le découpage anglais des phrases hors du français', () => {
    expect(VOICE_LANGS.map(keysLang)).toEqual(['fr', 'en', 'en', 'en', 'en', 'en', 'en']);
  });

  it('prend la banque anglaise quand la langue n’est pas enregistrée', () => {
    expect(bankOf({ fr: 1, en: 2 }, 'es')).toBe(2);
    expect(bankOf({ fr: 1, en: 2, es: 3 }, 'es')).toBe(3);
    expect(bankOf({ en: 2 }, 'fr')).toBeUndefined();
  });

  it('dit « cien » seul et « ciento » devant un autre nombre', () => {
    const has = () => true;
    expect(loneHundred(['c1', 'watts'], has)).toEqual(['cs1', 'watts']);
    expect(loneHundred(['c1'], has)).toEqual(['cs1']);
    expect(loneHundred(['c1', 'n20', 'watts'], has)).toEqual(['c1', 'n20', 'watts']);
    expect(loneHundred(['c1', 'watts'], () => false)).toEqual(['c1', 'watts']);
  });

  it('une langue enregistrée a toutes ses phrases, fichiers compris', () => {
    const root = resolve(import.meta.dirname, '../public/voice');
    const tutorial = Object.entries(ONBOARDING_SCRIPT).flatMap(([k, l]) => l.map((_, i) => `${k}-${i}`));
    const banks = { announcer: Object.keys(announcerLines('en')), coach: [...Object.keys(coachLines('en')), 'cs1'], ds: Object.keys(dsLines('en')), tutorial };
    for (const [bank, keys] of Object.entries(banks)) {
      const file = resolve(root, bank, `${bank}.json`);
      if (bank === 'tutorial' && !existsSync(file)) continue; // voix ajoutées pas encore livrées
      const table = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Record<string, string>>;
      if (bank !== 'tutorial') expect(Object.keys(table)).toEqual(expect.arrayContaining(['fr', 'en']));
      for (const lang of VOICE_LANGS.filter((l) => l !== 'fr' && l !== 'en' && table[l]))
        expect(keys.filter((k) => !table[lang]?.[k] || !existsSync(resolve(root, bank, table[lang][k] as string))), `${bank} ${lang}`).toEqual([]);
    }
  });
});
