/**
 * Vélodrome du Lac (333,33 m, en plein air, près de Port-Verrier) : écrit son itinéraire et l'inscrit au monde, sans
 * refaire les tuiles (le terrain est déjà plat à cet endroit ; piste, tribunes et parking sont dessinés par le client,
 * apps/client/src/world/lands/lacVelodrome.ts). À relancer après une reconstruction complète du Val :
 *   pnpm exec tsx tools/val-des-lanternes/src/lac.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAC_RING, LAC_ROUTE, lacHeight } from '../../../apps/client/src/world/lands/velodromes.ts';

const worlds = join(dirname(fileURLToPath(import.meta.url)), '../../../apps/client/public/worlds');
const world = join(worlds, 'val-des-lanternes');
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Axe de la piste, dans le sens de course (la corde à gauche), départ au milieu de la ligne droite sud (x − 1). */
const { x, z, half, radius } = LAC_RING;
const straight = 2 * half, bend = Math.PI * radius;
const total = 2 * (straight + bend);
const at = (s: number): [number, number] => {
  let d = (s + half - 1 + total) % total;
  if (d < straight) return [x - half + d, z + radius];
  d -= straight;
  if (d < bend) {
    const a = Math.PI / 2 - d / radius;
    return [x + half + radius * Math.cos(a), z + radius * Math.sin(a)];
  }
  d -= bend;
  if (d < straight) return [x + half - d, z - radius];
  d -= straight;
  const a = -Math.PI / 2 - d / radius;
  return [x - half + radius * Math.cos(a), z + radius * Math.sin(a)];
};

const n = Math.round(total / 2);
const y = r2(lacHeight(x, 0));
const data: number[] = [];
let d = 0;
let prev = at(0);
for (let i = 0; i < n; i++) {
  const p = at((i * total) / n);
  d += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
  data.push(r2(p[0]), y, r2(p[1]), r2(d));
  prev = p;
}
const first = at(0);
const lengthM = r2(d + Math.hypot(first[0] - prev[0], first[1] - prev[1]));
const verriere = JSON.parse(readFileSync(join(world, 'routes/velodrome-de-la-verriere.json'), 'utf8')) as Record<string, unknown>;
const name = 'Vélodrome du Lac', nameEn = 'Lakeside Velodrome';
const route = {
  ...verriere, id: LAC_ROUTE, name, nameEn, lengthM,
  pointsFlat: { v: 1, stride: 4, data },
  roadWidths: [{ startM: 0, endM: lengthM, widthM: 6 }],
  surfaces: [{ startM: 0, endM: lengthM, surface: 'concrete' }],
  landmarks: [{ name, d: 0 }], minElevationM: y, maxElevationM: y,
};
writeFileSync(join(world, `routes/${LAC_ROUTE}.json`), JSON.stringify(route));

/** Insère l'itinéraire après celui de la Verrière, sans toucher au reste du fichier ni à sa mise en forme. */
function insert(file: string, ref: Record<string, unknown>): void {
  let text = readFileSync(file, 'utf8');
  if (text.includes(`"${LAC_ROUTE}"`)) return;
  const i = text.indexOf('"id": "velodrome-de-la-verriere"');
  if (i < 0) throw new Error(`Verrière introuvable dans ${file}`);
  const end = text.indexOf('}', i);
  const open = text.lastIndexOf('{', i);
  const pad = text.slice(text.lastIndexOf('\n', open) + 1, open);
  const body = JSON.stringify(ref, null, 1).split('\n').map((l, k) => (k ? pad + l : l)).join('\n');
  text = `${text.slice(0, end + 1)},\n${pad}${body}${text.slice(end + 1)}`;
  JSON.parse(text);
  writeFileSync(file, text);
}
insert(join(world, 'world.json'), { id: LAC_ROUTE, file: `routes/${LAC_ROUTE}.json`, name, nameEn, lengthM, elevationGainM: 0, loop: true, main: false });
insert(join(worlds, 'index.json'), { id: LAC_ROUTE, name, nameEn, lengthM, elevationGainM: 0, loop: true });
console.log(LAC_ROUTE, lengthM, 'm,', n, 'points');
