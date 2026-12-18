import { describe, expect, it } from 'vitest';
import { RoadHeightField } from '../src/world/roadHeight.ts';
import {
  inVerriere, isVerriereRoute, VERRIERE_APRON, VERRIERE_FENCE, VERRIERE_INNER, VERRIERE_OUTER, VERRIERE_RING,
  verriereBank, verriereSurfaceAt,
} from '../src/world/lands/verriereTrack.ts';
import { figure } from '../src/world/lands/verrierePeople.ts';
import { template } from '../src/world/lowPolyKit.ts';

const { x, z, half, radius } = VERRIERE_RING;

describe('piste de la Verrière', () => {
  it('passe progressivement du dévers de la ligne droite à celui du virage', () => {
    expect(Math.atan(verriereBank(x)) * 180 / Math.PI).toBeCloseTo(12);
    expect(Math.atan(verriereBank(x + half + radius)) * 180 / Math.PI).toBeCloseTo(42);
    expect(verriereBank(x + half - 1)).toBeLessThan(verriereBank(x + half + 1));
    expect(verriereBank(x - half - 3)).toBeCloseTo(verriereBank(x + half + 3));
  });

  it('garde la côte bleue à niveau et pose les roues sur les planches relevées', () => {
    const height = new RoadHeightField(verriereSurfaceAt);
    const inner = height.surfaceAt(x, z + radius + VERRIERE_INNER + 0.001, 264);
    expect(height.surfaceAt(x, z + radius + VERRIERE_APRON + 0.01, 264)).toBeCloseTo(inner, 3);
    const cornerX = x + half + radius;
    const low = height.surfaceAt(cornerX + VERRIERE_INNER + 0.01, z, 264);
    const high = height.surfaceAt(cornerX + VERRIERE_OUTER - 0.01, z, 264);
    expect(high - low).toBeCloseTo((VERRIERE_OUTER - VERRIERE_INNER - 0.02) * Math.tan(42 * Math.PI / 180), 4);
    expect(height.surfaceAt(x, z, 264)).toBeNaN();
  });

  it('réserve le centre et identifie un départ décalé sans affecter le reste du Val', () => {
    expect(inVerriere(x, z)).toBe(true);
    expect(inVerriere(x, z + radius + 40)).toBe(false);
    expect(isVerriereRoute('velodrome-de-la-verriere-depart-50')).toBe(true);
    expect(isVerriereRoute('criterium-de-saint-avel')).toBe(false);
  });
});

describe('centre de la Verrière', () => {
  it('pose la barrière entre la côte bleue et les stands d’équipe', () => {
    expect(VERRIERE_FENCE).toBeLessThan(VERRIERE_APRON);
    // Stands : 3,4 m de profondeur, centrés à 13,4 m de l'axe.
    expect(radius + VERRIERE_FENCE).toBeGreaterThan(13.4 + 1.7 + 0.5);
  });

  it('dessine des personnages debout, à taille humaine, gestes devant eux', () => {
    for (const pose of ['rest', 'crossed', 'rail', 'watch', 'cheer', 'work', 'drink'] as const) {
      const t = template(figure({ skin: '#eac39d', pants: '#2c3340', hair: '#3a2a1e', pose }));
      const ys = t.pos.filter((_, i) => i % 3 === 1), zs = t.pos.filter((_, i) => i % 3 === 2);
      expect(Math.min(...ys)).toBeCloseTo(0, 2);
      expect(Math.max(...ys)).toBeGreaterThan(1.7);
      expect(Math.max(...ys)).toBeLessThan(2);
      if (pose === 'rail' || pose === 'work') expect(Math.max(...zs)).toBeGreaterThan(0.35);
    }
  });
});
