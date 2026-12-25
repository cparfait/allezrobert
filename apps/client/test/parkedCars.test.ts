import { describe, expect, it } from 'vitest';
import { BAY_FROM_CURB, BAY_W, MIN_WALK_M, parkingIndex, planParking, type ParkingInput } from '../src/world/parkedPlan.ts';

/** Rue droite vers +z, trottoir de droite (+x) de largeur `w`, bordure en x = 3. */
function street(w: number, o: Partial<ParkingInput> = {}): ParkingInput {
  const n = 41;
  const along = Array.from({ length: n }, (_, i) => i * 3);
  return {
    edge: along.flatMap((a) => [3, 10, a]),
    along,
    widths: along.map(() => w),
    shop: along.map(() => false),
    ux: along.map(() => 1),
    uz: along.map(() => 0),
    sign: 1,
    junction: new Uint8Array(n),
    crossings: [],
    lamps: [],
    seed: 4,
    groundAt: () => Number.NaN,
    ...o,
  };
}
/** Une graine sur cinq n'a pas de stationnement : on en prend plusieurs. */
const many = (f: (seed: number) => ParkingInput) => Array.from({ length: 30 }, (_, s) => planParking(f(s * 977 + 1)));

describe('voitures garées', () => {
  it('sur le trottoir, jamais sur la chaussée ni contre le mur', () => {
    const cars = many((seed) => street(4.2, { seed })).flatMap((p) => p.cars);
    expect(cars.length).toBeGreaterThan(200);
    for (const c of cars) {
      // 1,8 m de large au plus : le flanc reste derrière la bordure, le passage des piétons est libre.
      expect(c.x - 0.9).toBeGreaterThan(3);
      expect(c.x + 0.9).toBeLessThan(3 + BAY_FROM_CURB + BAY_W + 0.05);
      expect(c.y).toBeCloseTo(10.132, 2);
    }
  });

  it('aucune sur un trottoir étroit, contre un carrefour, un passage piéton ou un lampadaire', () => {
    expect(many((seed) => street(MIN_WALK_M - 0.1, { seed })).every((p) => !p.cars.length && !p.marks.quads.length)).toBe(true);
    expect(many((seed) => street(5, { seed, junction: new Uint8Array(41).fill(1) })).every((p) => !p.cars.length)).toBe(true);
    const cars = many((seed) => street(5, { seed, crossings: [{ a0: 58, a1: 62 }], lamps: [{ x: 3.6, y: 10, z: 30 }] })).flatMap((p) => p.cars);
    expect(cars.length).toBeGreaterThan(100);
    for (const c of cars) {
      expect(Math.abs(c.z - 60)).toBeGreaterThan(6);
      expect(Math.abs(c.z - 30)).toBeGreaterThan(2.4);
    }
  });

  it('deux voitures ne se touchent pas', () => {
    for (const p of many((seed) => street(5, { seed }))) {
      const z = p.cars.map((c) => c.z).sort((a, b) => a - b);
      for (let i = 1; i < z.length; i++) expect((z[i] as number) - (z[i - 1] as number)).toBeGreaterThan(5);
    }
  });

  it('même décor à chaque chargement', () => {
    expect(planParking(street(5))).toEqual(planParking(street(5)));
  });

  it('index des places : dessus oui, passage piéton non', () => {
    const p = many((seed) => street(5, { seed })).find((q) => q.cars.length) as ReturnType<typeof planParking>;
    const taken = parkingIndex([p.marks]);
    const c = p.cars[0] as (typeof p.cars)[number];
    expect(taken(c.x, c.z)).toBe(true);
    expect(taken(c.x + 2.4, c.z)).toBe(false);
  });
});
