import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { atelierPostures, clipForBike, transitionClip } from '../src/v3/visuals.ts';

const clips = new Set([
  'cyclistSeatedHoods', 'cyclistSeatedDrops', 'cyclistStandingHoods', 'cyclistSprint', 'cyclistSuperAero',
  'cyclistSeatedDrops_TT', 'cyclistStandingHoods_TT', 'CyclistSeatedHoodsMountain', 'CyclistSeatedDropsMountain',
  'CyclistSeatedHoodsRecumbent', 'cyclistFootDownIdle', 'CyclistFootDownIdleMountain', 'cyclistClipIn', 'cyclistClipOut',
  'cyclist_clipIn_TT', 'CyclistIdleRecumbent',
]);
const exists = (name: string) => clips.has(name);

describe('postures de l’Atelier Réel', () => {
  it('propose des animations existantes pour les deux silhouettes et le type de vélo', () => {
    const catalogue = JSON.parse(readFileSync(new URL('../public/models/avatar/v3/clips.json', import.meta.url), 'utf8')) as Array<{ name: string; rig: string }>;
    const expected = {
      route: 'cyclistSeatedDrops', gravel: 'cyclistSeatedDrops',
      chrono: 'cyclistSeatedDrops_TT', vtt: 'CyclistSeatedHoodsMountain',
    };
    for (const [type, first] of Object.entries(expected)) {
      const poses = atelierPostures(type);
      expect(poses[0]?.clip).toBe(first);
      for (const rig of ['Male', 'Female']) {
        const names = new Set(catalogue.filter(clip => clip.rig === rig).map(clip => clip.name));
        for (const { clip } of poses) {
          expect(names.has(clipForBike(clip, type, name => names.has(name))), `${type} ${rig} ${clip}`).toBe(true);
        }
      }
    }
    expect(atelierPostures('chrono').map(pose => pose.clip)).toContain('cyclistSeatedHoods_TT');
    expect(atelierPostures('vtt').map(pose => pose.clip)).toContain('CyclistSeatedDropsMountain');
    expect(atelierPostures('vtt').map(pose => pose.clip)).not.toContain('cyclistSuperAero');
  });
});

describe('postures V3 en sortie', () => {
  it('adapte la posture au type de vélo', () => {
    expect(clipForBike('cyclistSeatedHoods', 'chrono', exists)).toBe('cyclistSeatedDrops_TT');
    expect(clipForBike('cyclistSeatedDrops', 'vtt', exists)).toBe('CyclistSeatedDropsMountain');
    expect(clipForBike('cyclistSeatedHoods', 'couché', exists)).toBe('CyclistSeatedHoodsRecumbent');
    expect(clipForBike('cyclistSprint', 'route', exists)).toBe('cyclistSprint');
  });

  it('garde la pose debout à l\'arrêt quel que soit le vélo (portrait du départ)', () => {
    const withStanding = (name: string) => exists(name) || /StandingHoodsMountain|SprintRecumbent|SprintHandcycle/.test(name);
    for (const type of ['vtt', 'couché', 'handbike', 'chrono', 'route']) {
      expect(clipForBike('CyclistStandingIdle01', type, withStanding)).toBe('CyclistStandingIdle01');
    }
  });

  it('pied à terre, départ et arrivée selon le vélo', () => {
    expect(transitionClip('idle', 'vtt', exists)).toBe('CyclistFootDownIdleMountain');
    expect(transitionClip('idle', 'chrono', exists)).toBe('cyclistFootDownIdle');
    expect(transitionClip('clipIn', 'chrono', exists)).toBe('cyclist_clipIn_TT');
    expect(transitionClip('clipOut', 'route', exists)).toBe('cyclistClipOut');
    expect(transitionClip('idle', 'couché', exists)).toBe('CyclistIdleRecumbent');
    expect(transitionClip('clipIn', 'couché', exists)).toBeUndefined();
  });
});
