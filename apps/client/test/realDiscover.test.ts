import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WorldMeta, WorldPlace } from '@allezrobert/shared';
import { newlyFound } from '../src/world/islandDiscover.ts';
import { realPlaces } from '../src/world/realDiscover.ts';

const read = <T>(f: string) => JSON.parse(readFileSync(new URL(`../public/worlds/${f}`, import.meta.url), 'utf8')) as T;
const placesIn = (id: string) => realPlaces(read<WorldMeta>(`${id}/world.json`), read<WorldPlace[]>(`${id}/places.json`));

describe('lieux à découvrir des vrais mondes', () => {
  it.each([
    ['idf-paris', ['tour-eiffel', 'arc-de-triomphe', 'sacre-coeur', 'notre-dame']],
    ['montmartre', ['sacre-coeur', 'moulin-rouge']],
    ['idf-versailles', ['chateau-versailles']],
    ['alsace', []],
  ])('%s', (id, monuments) => {
    const list = placesIn(id);
    expect(list.length).toBeGreaterThan(monuments.length);
    expect(new Set(list.map((p) => p.id)).size).toBe(list.length);
    for (const m of monuments) expect(list.map((p) => p.id)).toContain(m);
  });

  /** Un lieu se découvre à vélo : une rue ou une route passe dans son cercle. */
  it.each(['idf-paris', 'montmartre', 'idf-versailles', 'roubaix', 'etretat'])('%s : tous atteignables par la route', (id) => {
    const { edges } = read<{ edges: Array<{ pts: number[] }> }>(`${id}/graph.json`);
    const far = placesIn(id).filter((p) => !edges.some(({ pts }) => {
      for (let i = 0; i < pts.length; i += 3) if (Math.hypot((pts[i] as number) - p.x, (pts[i + 2] as number) - p.z) < p.r) return true;
      return false;
    }));
    expect(far.map((p) => p.name.fr)).toEqual([]);
  });

  it('une ville commune à deux zones porte le même identifiant ; le monument passe avant la ville', () => {
    const at = { x: 100, z: 200, kind: 'town', name: 'Ville' };
    const a = realPlaces({ originL93: { x: 650000, y: 6860000 }, bounds: { minX: -9e3, minZ: -9e3, maxX: 9e3, maxZ: 9e3 } }, [at]);
    const b = realPlaces({ originL93: { x: 646000, y: 6861000 }, bounds: { minX: -9e3, minZ: -9e3, maxX: 9e3, maxZ: 9e3 } }, [{ ...at, x: 4100, z: 1200 }]);
    expect(a.at(-1)?.id).toBe(b.at(-1)?.id);
    const eiffel = a.find((p) => p.id === 'tour-eiffel');
    expect(newlyFound(eiffel?.x ?? 0, eiffel?.z ?? 0, new Set(), a)?.id).toBe('tour-eiffel');
  });
});
