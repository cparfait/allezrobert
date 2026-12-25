import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { worldToWgs84, type WorldMeta } from '@allezrobert/shared';
import { STREET_DIR, streetTiles, writeStreet } from '../src/street-data.ts';

const meta = {
  id: 'essai', originL93: { x: 652000, y: 6866000 }, tileSizeM: 1000,
  tiles: [{ id: '0_0', tx: 0, tz: 0 }, { id: '-1_0', tx: -1, tz: 0 }],
} as unknown as WorldMeta;
const at = (x: number, z: number) => worldToWgs84(x, z, meta.originL93);

describe('données de rue', () => {
  const tiles = streetTiles([
    { type: 'node', id: 1, ...at(120, 300), tags: { shop: 'bakery', name: ' Le Grenier à Pain ' } },
    { type: 'way', id: 1, center: at(-40, 300), tags: { amenity: 'cafe', name: 'Café des Deux Moulins' } },
    { type: 'node', id: 2, ...at(130, 300), tags: { shop: 'vacant', name: 'Ancienne mercerie' } },
    { type: 'node', id: 3, ...at(140, 300), tags: { shop: 'music', name: 'Partitions' } },
    { type: 'node', id: 4, ...at(150, 310), tags: { natural: 'tree', height: '12 m', diameter_crown: '7' } },
    { type: 'node', id: 4, ...at(150, 310), tags: { natural: 'tree' } },
    { type: 'node', id: 5, ...at(5000, 310), tags: { natural: 'tree' } },
  ], meta);

  it('rangées par tuile, métier reconnu, doublons et hors-monde écartés', () => {
    expect(tiles.get('0_0')).toEqual({ shops: [[120, 300, 'bakery', 'Le Grenier à Pain'], [140, 300, 'shop', 'Partitions']], trees: [150, 310, 12, 3.5] });
    expect(tiles.get('-1_0')?.shops).toEqual([[-40, 300, 'cafe', 'Café des Deux Moulins']]);
    expect(tiles.size).toBe(2);
  });

  it('un fichier par tuile, même vide, et le monde le déclare', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'street-'));
    writeStreet(dir, meta, new Map([['0_0', { shops: [], trees: [1, 2, 0, 0] }]]));
    expect(JSON.parse(fs.readFileSync(path.join(dir, STREET_DIR, '-1_0.json'), 'utf8'))).toEqual({ shops: [], trees: [] });
    expect((JSON.parse(fs.readFileSync(path.join(dir, 'world.json'), 'utf8')) as WorldMeta).street).toBe(true);
    fs.rmSync(dir, { recursive: true });
  });
});
