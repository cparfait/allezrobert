import { describe, expect, it } from 'vitest';
import { CUL_DE_SAC_M, RoadNet, snapToRoad, type RoadGraphData, type RoadGraphEdge } from '../src/index.ts';

const line = (a: number, b: number, from: [number, number], to: [number, number], kind = 'residential'): RoadGraphEdge => ({
  a, b, kind, width: 5, surface: 'asphalt', oneway: 0, len: Math.hypot(to[0] - from[0], to[1] - from[1]), pts: [from[0], 0, from[1], to[0], 0, to[1]],
});

/**
 * Boucle carrée 0-1-2-3 (côté 500 m) ; au nœud 1, une impasse de 200 m (1 → 4) ; au nœud 2, une route de vallée sans
 * issue de 3 km (2 → 5), avec à mi-chemin (nœud 6) une impasse de 100 m (6 → 7).
 */
const data: RoadGraphData = {
  formatVersion: 1,
  nodes: [0, 0, 0, 500, 0, 0, 500, 0, 500, 0, 0, 500, 700, 0, 0, 500, 0, 3500, 500, 0, 2000, 600, 0, 2000],
  edges: [
    line(0, 1, [0, 0], [500, 0]),
    line(1, 2, [500, 0], [500, 500]),
    line(2, 3, [500, 500], [0, 500]),
    line(3, 0, [0, 500], [0, 0]),
    line(1, 4, [500, 0], [700, 0]), // 4 : impasse de 200 m
    line(2, 6, [500, 500], [500, 2000], 'tertiary'), // 5 : vallée, 1re moitié
    line(6, 5, [500, 2000], [500, 3500], 'tertiary'), // 6 : vallée, 2e moitié
    line(6, 7, [500, 2000], [600, 2000]), // 7 : impasse de 100 m dans la vallée
  ],
  attribution: [],
};

describe('culs-de-sac', () => {
  const net = new RoadNet(data);
  it('mesure ce qu’on engage en entrant', () => {
    expect(net.deadEndLength(0)).toBe(0);
    expect(net.deadEndLength(4)).toBeCloseTo(200);
    expect(net.deadEndLength(5)).toBeCloseTo(1500 + 1500 + 100);
    expect(net.deadEndLength(7)).toBeCloseTo(100);
    expect(net.isCulDeSac(4)).toBe(true);
    expect(net.isCulDeSac(5)).toBe(false);
    expect(net.isCulDeSac(7)).toBe(true);
    expect(CUL_DE_SAC_M).toBe(1500);
  });
  it('carrefour : l’impasse n’est pas proposée, la longue vallée oui', () => {
    const at1 = net.choices({ edge: 0, forward: true }).map((c) => c.step.edge);
    expect(at1).not.toContain(4);
    expect(at1).toContain(1);
    const at2 = net.choices({ edge: 1, forward: true }).map((c) => c.step.edge);
    expect(at2).toContain(5);
    const at6 = net.choices({ edge: 5, forward: true }).map((c) => c.step.edge);
    expect(at6).not.toContain(7);
    expect(at6).toContain(6);
  });
  it('déjà dans l’impasse : on peut en ressortir', () => {
    const back = net.choices({ edge: 4, forward: true }).map((c) => c.step.edge);
    expect(back).toContain(4);
  });
  it('un point au fond d’une impasse se rattache à la vraie route', () => {
    const s = snapToRoad(net, 690, 5);
    expect(s?.edge).not.toBe(4);
  });
});
