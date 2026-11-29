import type { TileFeatures } from './types.ts';

/**
 * Bâtiments traversés par une route praticable : passages sous un immeuble (porche, « building_passage » d'OSM) ou léger
 * décalage entre les routes OSM et les emprises de la BD TOPO. En jeu, le coureur passait à travers le mur (29/11/2026,
 * Saint-Jean-de-Luz, rue Saint-Jacques). Sur les 91 zones : environ 1 500 bâtiments pour ces rues (0,03 %). Ces bâtiments ne sont plus dessinés : un trou
 * dans la rangée de façades vaut mieux qu'un mur au milieu de la chaussée.
 *
 * Seul l'axe compte (échantillonné tous les `STEP_M`), et il doit entrer d'au moins `DEPTH_M` dans l'emprise : une façade
 * qui affleure la chaussée reste en place.
 */

/**
 * Rues où l'on roule vraiment. Les allées de service (75 % des cas sur les 91 zones : porches vers une cour, parkings,
 * cours de ferme), les rues piétonnes sous arcades et les autoroutes en tunnel sont laissées de côté : retirer
 * l'immeuble au-dessus d'un porche trouait les rangées de façades pour une voie où l'on ne passe presque jamais.
 */
const RIDDEN = new Set(['primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'trunk', 'trunk_link', 'unclassified', 'residential', 'living_street', 'road', 'track', 'cycleway', 'busway']);
const STEP_M = 1.5;
const DEPTH_M = 0.8;
const CELL = 16;

function inside(x: number, z: number, p: number[]): boolean {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i] as number;
    const zi = p[i + 1] as number;
    const xj = p[j] as number;
    const zj = p[j + 1] as number;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** Distance d'un point au contour du polygone. */
function edgeDistance(x: number, z: number, p: number[]): number {
  let best = Infinity;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const ax = p[j] as number;
    const az = p[j + 1] as number;
    const dx = (p[i] as number) - ax;
    const dz = (p[i + 1] as number) - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** Indices des bâtiments traversés par l'axe d'une route praticable de la tuile. */
export function buildingsOnRoads(features: Pick<TileFeatures, 'roads' | 'buildings'>): Set<number> {
  const hit = new Set<number>();
  const { roads, buildings } = features;
  if (!roads.length || !buildings.length) return hit;
  // Grille des boîtes englobantes : chaque point de route ne teste que les bâtiments de sa case.
  const grid = new Map<string, number[]>();
  buildings.forEach((b, k) => {
    const p = b.pts;
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      x0 = Math.min(x0, p[i] as number);
      x1 = Math.max(x1, p[i] as number);
      z0 = Math.min(z0, p[i + 1] as number);
      z1 = Math.max(z1, p[i + 1] as number);
    }
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const key = `${cx},${cz}`;
        const list = grid.get(key);
        if (list) list.push(k);
        else grid.set(key, [k]);
      }
  });
  for (const r of roads) {
    // Routes en tunnel : elles passent sous les bâtiments, rien à retirer.
    if (!RIDDEN.has(r.kind) || r.tunnel) continue;
    // Polyligne plate x, z (TileRoad.pts).
    const p = r.pts;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i] as number;
      const az = p[i + 1] as number;
      const dx = (p[i + 2] as number) - ax;
      const dz = (p[i + 3] as number) - az;
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / STEP_M));
      for (let s = 0; s <= n; s++) {
        const x = ax + (dx * s) / n;
        const z = az + (dz * s) / n;
        for (const k of grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) {
          if (hit.has(k)) continue;
          const bp = (buildings[k] as { pts: number[] }).pts;
          if (inside(x, z, bp) && edgeDistance(x, z, bp) >= DEPTH_M) hit.add(k);
        }
      }
    }
  }
  return hit;
}

/** Retire de la tuile les bâtiments traversés par une route (?passages=0 pour les garder, comparaison). */
export function dropBuildingsOnRoads(features: TileFeatures): number {
  if (new URLSearchParams(globalThis.location?.search ?? '').get('passages') === '0') return 0;
  const hit = buildingsOnRoads(features);
  if (hit.size) features.buildings = features.buildings.filter((_, k) => !hit.has(k));
  return hit.size;
}
