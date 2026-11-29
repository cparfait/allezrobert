import { describe, expect, it } from 'vitest';
import type { RouteData, RoutePoint } from '@allezrobert/shared';
import { findSpurs, removeSpurs } from '../src/remove-spurs.ts';

/** 1 km vers l'est, impasse de 200 m vers le nord (aller et retour), puis 1 km vers l'est ; un point tous les 5 m. */
function route(): RouteData {
  const pts: Array<[number, number]> = [];
  for (let x = 0; x < 1000; x += 5) pts.push([x, 0]);
  for (let z = 0; z < 200; z += 5) pts.push([1000, -z]);
  for (let z = 200; z > 0; z -= 5) pts.push([1000, -z]);
  for (let x = 1000; x <= 2000; x += 5) pts.push([x, 0]);
  const points: RoutePoint[] = pts.map(([x, z], i) => ({ x, y: 10, z, d: i * 5 }));
  const len = (points[points.length - 1] as RoutePoint).d;
  return {
    id: 't', name: 't', loop: false, lengthM: len, elevationGainM: 0, points, roadWidthM: 5, attribution: [], stepM: 5,
    segments: [
      { id: 'avant', kind: 'kom', name: 'avant', startM: 200, endM: 800, avgGrade: 3 },
      { id: 'dedans', kind: 'kom', name: 'dedans', startM: 1050, endM: 1350, avgGrade: 3 },
      { id: 'apres', kind: 'kom', name: 'apres', startM: 1600, endM: 2200, avgGrade: 3 },
    ],
    landmarks: [{ name: 'Bourg', d: 2000 }],
  };
}

describe('allers-retours dans une impasse', () => {
  it('repère l’impasse et la retire, distances recalées', () => {
    const r = route();
    const spurs = findSpurs(r.points);
    expect(spurs.length).toBe(1);
    expect((spurs[0]!.toD - spurs[0]!.fromD)).toBeGreaterThan(350);
    const f = removeSpurs(r, spurs);
    expect(f.lengthM).toBeLessThan(r.lengthM - 350);
    expect(findSpurs(f.points)).toEqual([]);
    // pas de saut : deux points voisins à moins de 15 m
    for (let i = 1; i < f.points.length; i++) expect(Math.hypot(f.points[i]!.x - f.points[i - 1]!.x, f.points[i]!.z - f.points[i - 1]!.z)).toBeLessThan(15);
    expect(f.segments.map((s) => s.id)).toEqual(['avant', 'apres']);
    expect(f.segments[0]!.startM).toBe(200);
    expect(f.segments[1]!.startM).toBeLessThan(1600 - 350);
    expect(f.landmarks![0]!.d).toBeLessThan(2000 - 350);
  });
  it('un long aller-retour (col) n’est pas touché', () => {
    expect(findSpurs(route().points, 300)).toEqual([]);
  });
});
