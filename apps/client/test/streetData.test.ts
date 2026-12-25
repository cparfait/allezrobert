import { describe, expect, it } from 'vitest';
import { withStreetData } from '../src/world/streetData.ts';
import { emptyFeatures } from '../src/world/types.ts';

describe('données de rue', () => {
  it('boutiques et arbres ajoutés ; sans fichier, rien ne change', () => {
    const f = emptyFeatures();
    expect(withStreetData(f, null)).toBe(f);
    const g = withStreetData(f, { shops: [[1, 2, 'bakery', 'Poilâne'], [3, 4, 'inconnu', 'Bazar']], trees: [10, 20, 12, 3, 30, 40, 0, 0] });
    expect(g.shops).toEqual([{ x: 1, z: 2, trade: 'bakery', name: 'Poilâne' }, { x: 3, z: 4, trade: 'shop', name: 'Bazar' }]);
    expect(g.streetTrees?.slice(0, 4)).toEqual([10, 20, 12, 3]);
    expect(g.streetTrees?.[6]).toBeGreaterThanOrEqual(8);
    expect(g.streetTrees?.[7]).toBeGreaterThan(2);
  });

  it('arbres mesurés au LiDAR : ceux d’OpenStreetMap ne les doublent pas', () => {
    const f = { ...emptyFeatures(), trees: [1, 1, 9, 2], realVegetation: true };
    expect(withStreetData(f, { trees: [1, 1, 0, 0] }).streetTrees).toBeUndefined();
  });
});
