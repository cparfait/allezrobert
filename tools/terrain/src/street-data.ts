/**
 * Boutiques et arbres de rue d'un monde déjà construit, pris dans OpenStreetMap sans reconstruire les tuiles :
 *   pnpm --filter @allezrobert/terrain street-data -- --world idf-paris [--world montmartre …]
 * Écrit `street/<tx>_<tz>.json` à côté de world.json (et `street: true` dans celui-ci) : ces fichiers partent avec le jeu,
 * pas avec les tuiles. Réponses Overpass en cache (data/cache/terrain/osm).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { wgs84ToWorld, worldToWgs84, type WorldMeta } from '@allezrobert/shared';
import { overpassOnce, splitBBox, type BBox } from './overpass.ts';
import { cachePath, hashKey } from './net.ts';
import { writeAtomic } from './safe-fs.ts';

export const STREET_DIR = 'street';

/** Métiers connus du jeu (apps/client/src/world/shopPlan.ts), par valeur des clés OSM. */
const TRADES: Record<string, string> = {
  bakery: 'bakery', pastry: 'bakery', cafe: 'cafe', bar: 'cafe', pub: 'cafe', restaurant: 'restaurant', fast_food: 'restaurant',
  pharmacy: 'pharmacy', chemist: 'pharmacy', butcher: 'butcher', greengrocer: 'greengrocer', cheese: 'cheese', dairy: 'cheese',
  seafood: 'fish', tobacco: 'tobacco', newsagent: 'tobacco', bank: 'bank', florist: 'florist', hairdresser: 'hairdresser',
  books: 'books', stationery: 'books', wine: 'wine', alcohol: 'wine', convenience: 'grocery', supermarket: 'grocery', deli: 'grocery',
  clothes: 'clothes', shoes: 'clothes', boutique: 'clothes', optician: 'optician', bicycle: 'bicycle',
};
const AMENITY = /^(cafe|bar|pub|restaurant|fast_food|pharmacy|bank)$/;

export interface StreetTile {
  /** [x, z, métier, nom] */
  shops: Array<[number, number, string, string]>;
  /** [x, z, hauteur, rayon du houppier, …] ; 0 : inconnu. */
  trees: number[];
}

interface Element {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export function streetQuery(b: BBox): string {
  const bb = `${b.south},${b.west},${b.north},${b.east}`;
  return `[out:json][timeout:180];
(
  nwr["shop"]["name"](${bb});
  nwr["amenity"~"^(cafe|bar|pub|restaurant|fast_food|pharmacy|bank)$"]["name"](${bb});
  node["natural"="tree"](${bb});
);
out center qt;`;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const metres = (s: string | undefined): number => {
  const v = Number.parseFloat((s ?? '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 && v < 60 ? r1(v) : 0;
};

/** Range les éléments par tuile du monde ; ce qui tombe hors des tuiles est ignoré. */
export function streetTiles(elements: readonly Element[], meta: Pick<WorldMeta, 'originL93' | 'tileSizeM' | 'tiles'>): Map<string, StreetTile> {
  const known = new Set(meta.tiles.map((t) => `${t.tx}_${t.tz}`));
  const out = new Map<string, StreetTile>();
  const seen = new Set<string>();
  for (const el of elements) {
    const id = `${el.type}/${el.id}`;
    const lon = el.lon ?? el.center?.lon;
    const lat = el.lat ?? el.center?.lat;
    const tags = el.tags ?? {};
    if (lon === undefined || lat === undefined || seen.has(id)) continue;
    seen.add(id);
    const p = wgs84ToWorld(lon, lat, meta.originL93);
    const key = `${Math.floor(p.x / meta.tileSizeM)}_${Math.floor(p.z / meta.tileSizeM)}`;
    if (!known.has(key)) continue;
    let t = out.get(key);
    if (!t) out.set(key, (t = { shops: [], trees: [] }));
    if (tags.natural === 'tree') {
      t.trees.push(r1(p.x), r1(p.z), metres(tags.height), r1(metres(tags.diameter_crown) / 2));
      continue;
    }
    // Commerce fermé : la vitrine reste, sans nom.
    const kind = tags.shop && tags.shop !== 'vacant' ? tags.shop : AMENITY.test(tags.amenity ?? '') ? (tags.amenity as string) : null;
    const name = tags.name?.trim();
    if (kind && name) t.shops.push([r1(p.x), r1(p.z), TRADES[kind] ?? 'shop', name.slice(0, 40)]);
  }
  return out;
}

export function writeStreet(worldDir: string, meta: WorldMeta, tiles: ReadonlyMap<string, StreetTile>): void {
  const dir = path.join(worldDir, STREET_DIR);
  fs.mkdirSync(dir, { recursive: true });
  // Une tuile vide est écrite aussi : « aucune boutique ici » n'est pas « on ne sait pas ».
  for (const t of meta.tiles) {
    const key = `${t.tx}_${t.tz}`;
    writeAtomic(path.join(dir, `${key}.json`), JSON.stringify(tiles.get(key) ?? { shops: [], trees: [] }));
  }
  if (!meta.street) writeAtomic(path.join(worldDir, 'world.json'), JSON.stringify({ ...meta, street: true }, null, 1));
}

async function run(worldDir: string): Promise<void> {
  const meta = JSON.parse(fs.readFileSync(path.join(worldDir, 'world.json'), 'utf8')) as WorldMeta;
  if (meta.fictional) throw new Error(`${meta.id} : monde inventé, rien à prendre dans OpenStreetMap`);
  const { minX, minZ, maxX, maxZ } = meta.bounds;
  const corners = [[minX, minZ], [maxX, minZ], [minX, maxZ], [maxX, maxZ]].map(([x, z]) => worldToWgs84(x as number, z as number, meta.originL93));
  const lon = corners.map((c) => c.lon);
  const lat = corners.map((c) => c.lat);
  const chunks = splitBBox({ west: Math.min(...lon), south: Math.min(...lat), east: Math.max(...lon), north: Math.max(...lat) }, 0.06, 0.04);
  const elements: Element[] = [];
  for (const [i, c] of chunks.entries()) {
    const q = streetQuery(c);
    const file = cachePath('osm', `street-${hashKey(q)}`, '.json');
    let buf: Buffer;
    if (fs.existsSync(file)) buf = fs.readFileSync(file);
    else {
      buf = await overpassOnce(q, `rues ${i + 1}/${chunks.length}`);
      writeAtomic(file, buf);
    }
    elements.push(...(JSON.parse(buf.toString('utf8')) as { elements: Element[] }).elements);
  }
  const tiles = streetTiles(elements, meta);
  writeStreet(worldDir, meta, tiles);
  let shops = 0;
  let trees = 0;
  for (const t of tiles.values()) {
    shops += t.shops.length;
    trees += t.trees.length / 4;
  }
  console.log(`${meta.id} : ${shops} boutiques, ${trees} arbres`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ids = process.argv.flatMap((a, i) => (process.argv[i - 1] === '--world' ? [a] : []));
  if (!ids.length) throw new Error('--world <id> attendu (répétable)');
  for (const id of ids) await run(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../apps/client/public/worlds', id));
}
