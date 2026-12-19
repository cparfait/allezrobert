import { describe, expect, it } from 'vitest';
import { NETWORK_ROAD_LIFT, RoadHeightField, roadPose } from '../src/world/roadHeight.ts';
import type { LoadedTile, TileRoad } from '../src/world/types.ts';

const tile = (id: string, roads: Partial<TileRoad>[]): LoadedTile => ({ id, features: { roads: roads.map((r) => ({ kind: 'residential', width: 4, pts: [], surface: 'asphalt', ...r })) } }) as unknown as LoadedTile;

describe('RoadHeightField', () => {
  it('interpole la polyligne de la route, avec la levée du ruban du réseau', () => {
    const f = new RoadHeightField();
    f.addTile(tile('a', [{ pts3: [0, 100, 0, 100, 110, 0] }]));
    expect(f.surfaceAt(50, 1, 105)).toBeCloseTo(105 + NETWORK_ROAD_LIFT, 6);
    // hors de la chaussée + bas-côté (2 + 0,6 m)
    expect(f.surfaceAt(50, 3, 105)).toBeNaN();
  });

  it('ignore un pont au-dessus et garde la plus haute des routes qui se croisent au même niveau', () => {
    const f = new RoadHeightField();
    f.addTile(tile('a', [{ pts3: [0, 100, 0, 100, 100, 0] }, { pts3: [50, 107, -50, 50, 107, 50] }, { pts3: [0, 100.2, 1, 100, 100.2, 1] }]));
    expect(f.surfaceAt(50, 0.5, 100)).toBeCloseTo(100.2 + NETWORK_ROAD_LIFT, 6);
    expect(f.surfaceAt(50, 0.5, 107)).toBeCloseTo(107 + NETWORK_ROAD_LIFT, 6);
  });

  it('ne compte ni les tunnels ni les chemins, et oublie une tuile déchargée', () => {
    const f = new RoadHeightField();
    const t = tile('a', [{ pts3: [0, 100, 0, 100, 100, 0], tunnel: true }, { kind: 'footway', pts3: [0, 100, 0, 100, 100, 0] }]);
    f.addTile(t);
    expect(f.surfaceAt(50, 0, 100)).toBeNaN();
    const u = tile('b', [{ pts3: [0, 100, 0, 100, 100, 0] }]);
    f.addTile(u);
    expect(f.surfaceAt(50, 0, 100)).toBeCloseTo(100 + NETWORK_ROAD_LIFT, 6);
    f.removeTile(u);
    expect(f.surfaceAt(50, 0, 100)).toBeNaN();
  });
});

describe('RoadHeightField, épingle', () => {
  it("garde la branche la plus proche quand l'autre, plus haute, est à portée", () => {
    const f = new RoadHeightField();
    f.addTile(tile('a', [{ pts3: [0, 100, 0, 100, 100, 0] }, { pts3: [0, 101, 3.5, 100, 101, 3.5] }]));
    expect(f.surfaceAt(50, 1, 100.5)).toBeCloseTo(100 + NETWORK_ROAD_LIFT, 6);
    expect(f.surfaceAt(50, 2.6, 100.5)).toBeCloseTo(101 + NETWORK_ROAD_LIFT, 6);
  });
});

describe('RoadHeightField, coudes en montée', () => {
  it('à côté de l’axe, la hauteur reste continue d’un segment au suivant (voitures qui sautillaient)', () => {
    // Route à 10 % qui tourne de 8° tous les 12 m, à droite puis à gauche.
    const pts3: number[] = [];
    let x = 0, z = 0, a = 0;
    for (let i = 0; i < 30; i++) {
      pts3.push(x, 100 + i * 1.2, z);
      x += 12 * Math.cos(a);
      z += 12 * Math.sin(a);
      a += ((i < 15 ? 8 : -8) * Math.PI) / 180;
    }
    const f = new RoadHeightField();
    f.addTile(tile('a', [{ width: 6.5, pts3 }]));
    for (const lat of [-1.6, 1.6]) {
      let prev = Number.NaN;
      for (let i = 1; i < 28; i++)
        for (let k = 0; k < 60; k++) {
          const t = k / 60, j = i * 3;
          const ax = pts3[j]!, ay = pts3[j + 1]!, az = pts3[j + 2]!, bx = pts3[j + 3]!, bz = pts3[j + 5]!;
          // décalage le long de la normale moyenne des sommets : trajectoire continue
          const n = (m: number) => {
            const dx = pts3[m + 3]! - pts3[m - 3]!, dz = pts3[m + 5]! - pts3[m - 1]!, l = Math.hypot(dx, dz);
            return [-dz / l, dx / l];
          };
          const [n0, n1] = [n(j), n(j + 3)];
          const y = f.surfaceAt(ax + (bx - ax) * t + (n0[0]! * (1 - t) + n1[0]! * t) * lat, az + (bz - az) * t + (n0[1]! * (1 - t) + n1[1]! * t) * lat, ay + 1.2 * t);
          if (Number.isFinite(prev)) expect(Math.abs(y - prev)).toBeLessThan(0.03); // pas de 20 cm à 10 % : 2 cm
          prev = y;
        }
    }
  });

  it('au carrefour, une allée bien plus haute ne prend pas le dessus à égalité de distance', () => {
    const f = new RoadHeightField();
    f.addTile(tile('a', [{ pts3: [0, 100, 0, 100, 100, 0] }, { pts3: [0, 100.7, 2.1, 100, 100.7, 2.1] }]));
    expect(f.surfaceAt(50, 1, 100)).toBeCloseTo(100 + NETWORK_ROAD_LIFT, 6);
  });
});

describe('roadPose', () => {
  it('pose les deux roues sur la chaussée, tangage compris ; garde le profil hors des routes', () => {
    const f = new RoadHeightField();
    // route en pente de 10 % vers +x
    f.addTile(tile('a', [{ pts3: [0, 100, 0, 100, 110, 0] }]));
    const out = { y: 0, pitch: 0 };
    expect(roadPose(50, 0, 1, 0, 105.3, 0, 0.6, 0.4, out, f)).toBe(true);
    expect(out.y).toBeCloseTo(105 + NETWORK_ROAD_LIFT, 6);
    expect(out.pitch).toBeCloseTo(Math.atan(0.1), 6);
    // hors route : profil donné gardé
    expect(roadPose(50, 30, 1, 0, 105.3, 0.02, 0.6, 0.4, out, f)).toBe(false);
    expect(out.y).toBe(105.3);
    expect(out.pitch).toBe(0.02);
    // sans surface (monde à itinéraire) : rien ne change
    expect(roadPose(50, 0, 1, 0, 105.3, 0.02, 0.6, 0.4, out, null)).toBe(false);
  });
});
