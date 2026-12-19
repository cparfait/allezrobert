import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cyclingV3Gear, zwiftMarkedV3Gear } from '../src/v3Equipment.ts';

const item = (variant: string, name = '') => ({ id: 1, type: 'HEAD_GEAR', variant, name, sex: 'tous' });

describe('articles à marquage Zwift', () => {
  it('reconnaît Watopia, ZA, ZRL, ZC, Makuri, Neokyo, Big Spin, Scotty et les maillots Originals', () => {
    for (const [variant, name] of <[string, string][]>[
      ['CyclingCapTourOfWatopia2023', 'Tour of Watopia 2023'], ['SpecializedZATri2021', 'Casque contre-la-montre ZA Tri 2021'],
      ['ZRL2021', 'Gagnant•e de ZRL'], ['BackwardsCapZCTraining2022', "Casquette d'entraînement ZC"],
      ['VisorTourOfMakuri2022', 'Tour of Makuri Islands'], ['NeokyoHelmet2021', 'Casque Neokyo Dream 2021'],
      ['BigSpin2024', 'Casque bleu ciel'], ['ScottyTheSquirrel', "Scotty l'écureuil"],
      ['VisorZwiftCampInsideOut2025', 'Inside Out'], ['Originals_Jersey01', 'Maillot'],
    ]) expect(zwiftMarkedV3Gear(item(variant, name)), variant).toBe(true);
  });

  it('garde les articles de marque ou génériques', () => {
    for (const variant of ['AdidasTempoBOA2024L', 'CyclingCapTdFFaZ2023', 'VisorBold01', 'SpecializedEvade2024'])
      expect(zwiftMarkedV3Gear(item(variant)), variant).toBe(false);
  });

  it('cyclingV3Gear les écarte du catalogue Bêta', () => {
    const items = [item('BigSpin2024'), { ...item('VisorBold01'), id: 2 }];
    expect(cyclingV3Gear(items).map(row => row.id)).toEqual([2]);
  });

  it('le catalogue Réel livré n’en contient plus', () => {
    const url = new URL('../../../apps/client/public/models/avatar/v3/base-gear.json', import.meta.url);
    const gear = JSON.parse(readFileSync(url, 'utf8')) as { id: number; name: string; variant: string }[];
    expect(gear.filter(zwiftMarkedV3Gear).map(row => row.id)).toEqual([]);
  });
});
