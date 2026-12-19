import { describe, expect, it } from 'vitest';
import { buildGuardRails, guardRailLines, railRuns, straightPoints } from '../src/world/guardRails.ts';
import type { LoadedTile, TileRoad } from '../src/world/types.ts';

/** Tuile de 200 m, maille de 2 m ; route droite à x = 100, y = 50. */
function tile(height: (x: number, z: number) => number, more: TileRoad[] = [], buildings: LoadedTile['features']['buildings'] = [], main: Partial<TileRoad> = {}): LoadedTile {
  const n = 100;
  const heights = new Float32Array((n + 1) ** 2);
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) heights[j * (n + 1) + i] = height(i * 2, j * 2);
  const road: TileRoad = { id: '1', kind: 'secondary', width: 6, pts: [100, 0, 100, 200], pts3: [100, 50, 0, 100, 50, 200], ...main };
  return { id: '0_0', tx: 0, tz: 0, x0: 0, z0: 0, size: 200, n, heights, features: { roads: [road, ...more], buildings } } as unknown as LoadedTile;
}
/** Plat jusqu'à 4 m de l'axe, puis chute de `slope` m par mètre côté x > 100. */
const cliff = (slope: number) => (x: number) => 50 - Math.max(0, x - 104) * slope;

describe('glissières', () => {
  it('seulement du côté de la chute, hors de la chaussée', () => {
    const lines = guardRailLines(tile(cliff(0.9)));
    expect(lines).toHaveLength(1);
    for (const p of lines[0]!) expect(p.x).toBeCloseTo(103.7, 5);
  });

  it('rien sur le plat ni sur un talus doux (1 pour 2,5)', () => {
    expect(guardRailLines(tile(() => 50))).toHaveLength(0);
    expect(guardRailLines(tile(cliff(0.4)))).toHaveLength(0);
    expect(buildGuardRails(tile(() => 50))).toBeNull();
  });

  it('ouverte au débouché d’un chemin', () => {
    const track: TileRoad = { id: '2', kind: 'track', width: 3, pts: [100, 100, 200, 100], pts3: [100, 50, 100, 200, 20, 100] };
    const lines = guardRailLines(tile(cliff(0.9), [track]));
    expect(lines).toHaveLength(2);
    for (const p of lines.flat()) expect(Math.abs(p.z - 100)).toBeGreaterThanOrEqual(2);
  });

  it('pas au pied d’une maison, ni sur un pont, ni sur un chemin', () => {
    const house = { pts: [106, 0, 114, 0, 114, 200, 106, 200], height: 6, kind: 'house' };
    expect(guardRailLines(tile(cliff(0.9), [], [house]))).toHaveLength(0);
    expect(guardRailLines(tile(cliff(0.9), [], [], { bridge: true }))).toHaveLength(0);
    expect(guardRailLines(tile(cliff(0.9), [], [], { kind: 'track' }))).toHaveLength(0);
  });

  it('voie partagée par deux itinéraires : une seule glissière', () => {
    const copy: TileRoad = { id: 'route:b:1', route: 'b', kind: 'secondary', width: 6, pts: [100, 0, 100, 200], pts3: [100, 50, 0, 100, 50, 200] };
    expect(guardRailLines(tile(cliff(0.9), [copy], [], { id: 'route:a:1', route: 'a' }), 'a', 3)).toHaveLength(1);
  });

  it('trous courts comblés, pas les ouvertures ; tronçons courts retirés', () => {
    const w = (s: string) => [...s].map((c) => c === '1');
    expect(railRuns(w('11111000111111'), w('00000000000000'), 4)).toEqual([[0, 13]]);
    expect(railRuns(w('11111111100011111111'), w('00000000001000000000'), 4)).toEqual([[0, 8], [12, 19]]);
    expect(railRuns(w('0011100'), w('0000000'), 4)).toEqual([]);
  });

  it('géométrie valide', () => {
    const g = buildGuardRails(tile(cliff(0.9)))!;
    const p = g.getAttribute('position');
    expect([...(p.array as Float32Array)].every(Number.isFinite)).toBe(true);
    expect(Math.max(...(g.index!.array as Uint16Array))).toBeLessThan(p.count);
  });

  it('voie rapide : des deux côtés, même à plat, sauf près des maisons', () => {
    const flat = () => 50;
    expect(guardRailLines(tile(flat, [], [], { kind: 'trunk' }))).toHaveLength(2);
    const house = { pts: [130, 0, 138, 0, 138, 200, 130, 200], height: 6, kind: 'house' };
    expect(guardRailLines(tile(flat, [], [house], { kind: 'trunk' }))).toHaveLength(1);
    // Ligne droite de 200 m seulement : rien sur une route secondaire.
    expect(guardRailLines(tile(flat))).toHaveLength(0);
  });

  it('longue ligne droite : 400 m au moins, sans virage', () => {
    const line = (n: number, bend: number) => Array.from({ length: n }, (_, i) => [bend * i * i, 0, i * 4]).flat();
    expect(straightPoints(line(120, 0)).every(Boolean)).toBe(true);
    expect(straightPoints(line(90, 0)).some(Boolean)).toBe(false);
    expect(straightPoints(line(120, 0.01)).some(Boolean)).toBe(false);
  });
});
