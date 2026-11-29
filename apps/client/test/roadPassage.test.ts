import { describe, expect, it } from 'vitest';
import { buildingsOnRoads, dropBuildingsOnRoads } from '../src/world/roadPassage.ts';
import { emptyFeatures } from '../src/world/types.ts';

const square = (x: number, z: number, s: number) => [x, z, x + s, z, x + s, z + s, x, z + s];
const road = (kind: string, pts: number[]) => ({ id: 'w1', kind, width: 5, pts }) as never;

describe('bâtiments traversés par une route', () => {
  it('une rue qui entre dans un bâtiment le retire, une façade qui affleure reste', () => {
    const f = emptyFeatures();
    f.buildings = [{ pts: square(10, -5, 10) }, { pts: square(30, 0.4, 10) }] as never;
    f.roads = [road('residential', [0, 0, 50, 0])];
    expect([...buildingsOnRoads(f)]).toEqual([0]);
    expect(dropBuildingsOnRoads(f)).toBe(1);
    expect(f.buildings.length).toBe(1);
  });
  it('route en tunnel : bâtiment gardé', () => {
    const f = emptyFeatures();
    f.buildings = [{ pts: square(10, -5, 10) }] as never;
    f.roads = [{ id: 'w2', kind: 'primary', width: 7, pts: [0, 0, 50, 0], tunnel: true } as never];
    expect(buildingsOnRoads(f).size).toBe(0);
  });
  it('allée de service, rue piétonne et autoroute en tunnel : bâtiment gardé', () => {
    const f = emptyFeatures();
    f.buildings = [{ pts: square(10, -5, 10) }] as never;
    for (const kind of ['service', 'pedestrian', 'motorway', 'footway']) {
      f.roads = [road(kind, [0, 0, 50, 0])];
      expect(buildingsOnRoads(f).size).toBe(0);
    }
  });
});
