import { describe, expect, it } from 'vitest';
import { soundSourcesForTile } from '../src/audio/spatial.ts';
import type { LoadedTile } from '../src/world/types.ts';

const tile = (waterways: LoadedTile['features']['waterways'], fields: LoadedTile['features']['fields'] = []) =>
  ({ n: 2, heights: new Float32Array(4), x0: 0, z0: 0, size: 1000, features: { roads: [], buildings: [], forests: [], water: [], fields, landuse: [], waterways, railways: [], pois: [] } }) as unknown as LoadedTile;

describe('ruisseaux', () => {
  it('un point tous les 30 m le long du lit, de courte portée', () => {
    const s = soundSourcesForTile(tile([{ width: 2, kind: 'stream', pts: [0, 0, 100, 0, 100, 50] }])).filter((x) => x.kind === 'stream');
    expect(s.map((p) => [Math.round(p.x), Math.round(p.z)])).toEqual([[15, 0], [45, 0], [75, 0], [100, 5], [100, 35]]);
    expect(s.every((p) => p.range === 40)).toBe(true);
  });
  it('ni rivière, ni canal, ni ruisseau busé', () => {
    const s = soundSourcesForTile(tile([
      { width: 20, kind: 'river', pts: [0, 0, 300, 0] },
      { width: 8, kind: 'canal', pts: [0, 10, 300, 10] },
      { width: 2, kind: 'stream', tunnel: true, pts: [0, 20, 300, 20] },
    ]));
    expect(s.filter((x) => x.kind === 'stream' || x.kind === 'water')).toEqual([]);
  });
  it('pas de vaches sur les pelouses', () => {
    const ring = Array.from({ length: 20 }, (_, i) => [Math.cos(i) * 50, Math.sin(i) * 50]).flat();
    const s = soundSourcesForTile(tile([], [{ kind: 'grass', rings: [ring] } as never]));
    expect(s.filter((x) => x.kind === 'cows')).toEqual([]);
  });
});
