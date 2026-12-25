import { describe, expect, it } from 'vitest';
import { RoadNetwork } from '../src/world/network.ts';
import { PathIndex, streetMeshes, type CellMesh } from '../src/world/streetMesh.ts';
import { roundedRoad, streetCells, type Band, type ExPolygon, type StreetInput } from '../src/world/streetSurface.ts';
import { CURB_H } from '../src/world/sidewalks.ts';
import type { LoadedTile } from '../src/world/types.ts';

const S = 1000;
const rect = (x0: number, z0: number, x1: number, z1: number) => [x0, z0, x1, z0, x1, z1, x0, z1];
const path = (p: number[]) => Array.from({ length: p.length / 2 }, (_, i) => ({ x: (p[i * 2] as number) * S, y: (p[i * 2 + 1] as number) * S }));
const inside = (list: ExPolygon[], x: number, z: number) => new PathIndex(list.flatMap((e) => [e.outer, ...e.holes])).has(x, z);
/** Rue droite : demi-chaussée `half`, bas-côté de 0,6 m. */
const band = (ax: number, az: number, bx: number, bz: number, half: number, y = 0): Band => {
  const l = Math.hypot(bx - ax, bz - az);
  const [nx, nz] = [-(bz - az) / l, (bx - ax) / l];
  const o = half + 0.6;
  const side = (s: number) => [ax + nx * s, y, az + nz * s, bx + nx * s, y, bz + nz * s];
  return { left: side(-o), right: side(o), half, o, role: 'street', surface: 0 };
};
const input = (over: Partial<StreetInput>): StreetInput => ({ x0: 0, z0: 0, size: 100, bands: [], buildings: [], walks: [], wanted: [], junctions: [], ...over });
/** Carrefour en croix au milieu de la tuile, quatre immeubles à `gap` m des chaussées, rues de 3 m (trop étroites avant). */
const cross = (gap: number) => {
  const a = 50 - 2.1 - gap;
  const b = 50 + 2.1 + gap;
  return input({
    bands: [band(0, 50, 100, 50, 1.5), band(50, 0, 50, 100, 1.5)],
    buildings: [rect(2, 2, a, a), rect(b, 2, 98, a), rect(2, b, a, 98), rect(b, b, 98, 98)].map((pts) => ({ pts })),
    junctions: [[50, 50]],
  });
};

describe('chaussée réunie', () => {
  it('arrondit un angle de rue sans toucher au tracé', () => {
    const road = new PathIndex(roundedRoad([path(rect(0, 46, 100, 54)), path(rect(46, 0, 54, 100))]));
    // angle à (54, 54) : comblé tout près, libre au-delà de l'arrondi de 3,5 m
    expect(road.has(54.3, 54.3)).toBe(true);
    expect(road.has(55.6, 55.6)).toBe(false);
    // le long des rues, la largeur ne change pas
    expect(road.has(80, 53.9)).toBe(true);
    expect(road.has(80, 54.1)).toBe(false);
  });

  it('garde un îlot entre deux chaussées', () => {
    const ring = [rect(0, 0, 30, 5), rect(0, 12, 30, 17), rect(0, 0, 5, 17), rect(25, 0, 30, 17)].map(path);
    const road = new PathIndex(roundedRoad(ring));
    expect(road.has(15, 8.5)).toBe(false);
    expect(road.has(15, 2)).toBe(true);
  });

  it('bouche une fente entre deux rubans', () => {
    const road = new PathIndex(roundedRoad([path(rect(0, 0, 40, 5)), path(rect(0, 5.4, 40, 10))]));
    expect(road.has(20, 5.2)).toBe(true);
  });
});

describe('trottoirs des rues fusionnées', () => {
  it('borde une rue étroite et tourne à l angle, jusqu au mur', () => {
    const [, c] = [...streetCells(cross(2))][0] as [string, ReturnType<typeof streetCells> extends Generator<[string, infer C]> ? C : never];
    const walk = [...c.curb, ...c.slab];
    expect(inside(walk, 20, 53.2)).toBe(true);
    expect(inside(walk, 53.4, 53.4)).toBe(true);
    expect(inside(c.curb, 20, 52.2)).toBe(true);
    // jamais sur la chaussée ni dans un bâtiment
    expect(inside(walk, 20, 51)).toBe(false);
    expect(inside(walk, 60, 60)).toBe(false);
  });

  it('ne pose rien en rase campagne', () => {
    const c = [...streetCells({ ...cross(2), buildings: [] })];
    expect(c.flatMap(([, s]) => [...s.curb, ...s.slab])).toHaveLength(0);
  });

  it('passe d une rue à l autre sans marche quand leurs hauteurs diffèrent', () => {
    const s = cross(2);
    const [, m] = [...streetMeshes({ ...s, bands: [band(0, 50, 100, 50, 1.5, 0), band(50, 0, 50, 100, 1.5, 0.4)] })][0] as [string, CellMesh];
    for (const p of m.parts) for (const y of p.y) expect(y >= -1e-6 && y <= 0.4 + 1e-6).toBe(true);
    const slab = m.parts.find((p) => p.kind === 'slab');
    expect(slab).toBeDefined();
    expect([...(slab as { y: Float32Array }).y].some((y) => y > 0.05 && y < 0.35)).toBe(true);
  });
});

describe('croisement de deux revêtements', () => {
  const over = (bands: Band[]) => {
    const [, m] = [...streetMeshes({ ...cross(2), bands })][0] as [string, CellMesh];
    return m.parts.find((p) => p.kind === 'over');
  };
  const paved = (b: Band): Band => ({ ...b, surface: 2 });

  it('garde la rue qui traverse, posée au-dessus des deux rubans', () => {
    // rue pavée qui traverse, rue enrobée qui s'arrête dessus, 20 cm plus haut
    const p = over([paved(band(0, 50, 100, 50, 1.5)), band(50, 50, 50, 100, 1.5, 0.2)]) as NonNullable<ReturnType<typeof over>>;
    expect(new Set(p.surface)).toEqual(new Set([2]));
    for (let i = 0; i < p.x.length; i++) {
      expect(Math.abs((p.z[i] as number) - 50)).toBeLessThan(1.7);
      expect(Math.abs((p.x[i] as number) - 50)).toBeLessThan(2.5);
    }
    expect(Math.max(...p.y)).toBeGreaterThan(0.2);
  });

  it('fait passer la route sur le chemin de terre', () => {
    const track: Band = { ...band(50, 0, 50, 100, 3), role: 'other', surface: 1 };
    const p = over([track, band(0, 50, 100, 50, 1.5)]);
    expect(new Set(p?.surface)).toEqual(new Set([0]));
  });

  it('ne touche ni à deux rues enrobées, ni à un pont', () => {
    expect(over([band(0, 50, 100, 50, 1.5), band(50, 0, 50, 100, 1.5)])).toBeUndefined();
    expect(over([paved(band(0, 50, 100, 50, 1.5)), { ...band(50, 0, 50, 100, 1.5, 6), role: 'other', bridge: true, surface: 0.25 }])).toBeUndefined();
  });
});

describe('RoadNetwork, rues fusionnées', () => {
  const tile = () => {
    const s = cross(2);
    const road = (id: string, pts3: number[], width: number, extra = {}) => ({ id, kind: 'residential', width, pts: [], pts3, ...extra });
    return {
      id: 't', tx: 0, tz: 0, x0: 0, z0: 0, size: 100,
      features: {
        roads: [road('a', [1, 5, 50, 50, 5, 50], 3), road('b', [50, 5, 50, 99, 5, 50], 3), road('c', [50, 5, 1, 50, 5, 50], 3), road('d', [50, 5, 50, 50, 5, 99], 3)],
        buildings: s.buildings.map((b) => ({ kind: 'house', height: 9, pts: b.pts })), areas: [], waterways: [], railways: [], pois: [],
      },
    } as unknown as LoadedTile;
  };
  const build = (reply: boolean) => {
    const net = new RoadNetwork('', () => 4.8, null, true);
    net.fuse = (job) => { if (reply) job.done(new Map(streetMeshes(job.input))); };
    for (const _ of net.addTileSteps(tile()));
    return net;
  };

  it('on marche sur le trottoir de l angle, une bordure au-dessus de la chaussée', () => {
    expect(build(false).walkHeightAt(53.4, 53.4)).toBeNaN();
    const y = build(true).walkHeightAt(53.4, 53.4);
    expect(y).toBeGreaterThan(5 + CURB_H - 0.05);
    expect(y).toBeLessThan(5 + CURB_H + 0.15);
  });

  it('laisse les ponts en dehors de la fusion', () => {
    const net = new RoadNetwork('', () => 4.8, null, true);
    const roles: string[] = [];
    net.fuse = (job) => { roles.push(...job.input.bands.map((b) => b.role)); };
    const t = tile();
    Object.assign(t.features.roads[0] as object, { bridge: true });
    for (const _ of net.addTileSteps(t));
    expect(roles.filter((r) => r === 'other').length).toBe(1);
    expect(roles).toContain('street');
  });

  it('oublie une tuile retirée pendant le calcul', () => {
    const net = new RoadNetwork('', () => 4.8, null, true);
    let done: () => void = () => {};
    let alive: () => boolean = () => true;
    net.fuse = (job) => {
      done = () => job.done(new Map(streetMeshes(job.input)));
      alive = job.alive;
    };
    const t = tile();
    for (const _ of net.addTileSteps(t));
    net.removeTile(t);
    expect(alive()).toBe(false);
    expect(() => done()).not.toThrow();
    expect(net.walkHeightAt(53.4, 53.4)).toBeNaN();
  });
});
