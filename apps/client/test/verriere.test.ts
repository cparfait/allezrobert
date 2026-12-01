import { describe, expect, it } from 'vitest';
import { RoadHeightField } from '../src/world/roadHeight.ts';
import {
  inVerriere, isVerriereRoute, VERRIERE_APRON, VERRIERE_INNER, VERRIERE_OUTER, VERRIERE_RING,
  verriereBank, verriereSurfaceAt,
} from '../src/world/lands/verriereTrack.ts';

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
