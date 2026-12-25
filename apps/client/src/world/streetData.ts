import { TRADES, type RealShop, type Trade } from './shopPlan.ts';
import type { TileFeatures } from './types.ts';

/** Fichier `street/<tuile>.json` (tools/terrain/src/street-data.ts). */
interface StreetFile {
  shops?: Array<[number, number, string, string]>;
  trees?: number[];
}

/** Arbre de rue de taille inconnue : 8 à 13 m, tiré de sa place. */
const unknownHeight = (x: number, z: number) => 8 + (Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * 5;

/**
 * Boutiques et arbres de rue d'OpenStreetMap, ajoutés aux entités d'une tuile. Les arbres seulement où aucun n'a été
 * mesuré au LiDAR (sinon chacun y serait deux fois).
 */
export function withStreetData(f: TileFeatures, data: StreetFile | null): TileFeatures {
  if (!data) return f;
  const shops: RealShop[] = (data.shops ?? []).map(([x, z, trade, name]) => ({ x, z, trade: (trade in TRADES ? trade : 'shop') as Trade, name }));
  const streetTrees = f.realVegetation ? [] : [...(data.trees ?? [])];
  for (let i = 0; i + 3 < streetTrees.length; i += 4) {
    const h = streetTrees[i + 2] || unknownHeight(streetTrees[i] as number, streetTrees[i + 1] as number);
    streetTrees[i + 2] = h;
    streetTrees[i + 3] ||= h * 0.27;
  }
  return { ...f, shops, ...(streetTrees.length ? { streetTrees } : {}) };
}

/** Données de rue d'une tuile, ou null (fichier absent, page d'accueil servie à la place). */
export async function loadStreetData(url: string): Promise<StreetFile | null> {
  try {
    const r = await fetch(url);
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return null;
    return (await r.json()) as StreetFile;
  } catch {
    return null;
  }
}
