import * as THREE from 'three/webgpu';
import type { LoadedTile, TileRoad } from './types.ts';
import { LOW_POLY } from '../engine/style.ts';

/**
 * Glissières : posées au bord des vraies routes, du côté où le terrain chute, et des deux côtés des voies rapides et
 * des longues lignes droites des grandes routes, hors des villages. Même lisse en acier
 * dans tous les styles ; facettes en aplats, sans reflet, en style Poly.
 * Essai du 15/12/2026, coupé par défaut : `?glissieres=1`.
 *
 * La chute se lit sur le relief brut de la tuile (`tile.heights`), pas sur le sol affiché : celui-ci reçoit des talus
 * adoucis à 1 pour 2,5 sur 14 m (clampUnderRoads), qui effacent les ravins au bord des routes.
 */
export const GUARD_RAILS = (() => {
  try {
    return typeof location !== 'undefined' && new URLSearchParams(location.search).get('glissieres') === '1';
  } catch {
    return false;
  }
})();

const KINDS = /^(motorway|trunk|primary|secondary|tertiary|unclassified)(_link)?$/;
/** Voies rapides : glissières des deux côtés sur toute la longueur ; grandes routes : sur leurs longues lignes droites. */
const EXPRESS = /^(motorway|trunk)(_link)?$/;
const MAIN = /^(primary|secondary)$/;
/** Ligne droite : au moins STRAIGHT_M de long, sans s'écarter de plus de STRAIGHT_RAD de sa direction. */
const STRAIGHT_M = 400;
const STRAIGHT_RAD = 0.1;
/** Pas de glissière de ligne droite à moins de ceci d'une maison : village, hameau (m). */
const TOWN_M = 30;
/** Du bord de la chaussée au rail (m) : sur l'accotement dessiné (au-delà, le sol affiché peut tomber à pic : poteaux dans le vide). */
const OFFSET_M = 0.7;
/** Un rail reste au moins à cette distance du bord de toute chaussée (carrefour, autre branche d'un lacet). */
const CLEAR_M = 0.5;
const STEP_M = 4;
/** Chute sous la route exigée à 5 m et à 12 m du rail : plus raide que 1 pour 2, et qui continue. */
/** Style Poly : un peu moins, les lacets y sont posés sur des remblais à 1 pour 1,6 (tools/grand-nord/src/refill.ts). */
const DROP_NEAR_M = LOW_POLY ? 1.1 : 2.5;
const DROP_FAR_M = LOW_POLY ? 5 : 6;
/** Trou comblé entre deux tronçons, et longueur minimale d'un tronçon (m). */
const GAP_M = 24;
const MIN_RUN_M = 28;
/** Pas de glissière au pied d'une maison (m). */
const HOUSE_M = 6;

/** Profil en W de la lisse : [vers la route (m), hauteur (m)], de bas en haut. */
const PROFILE: ReadonlyArray<readonly [number, number]> = [[0, 0.44], [0.08, 0.5], [0, 0.6], [0.08, 0.7], [0, 0.76]];
const POST_W = 0.1;
/** Le talus descend dès le bord de la route : les poteaux vont le chercher. */
const POST_DOWN_M = 1.5;

/** Point d'un rail ; `nx, nz` : vers l'extérieur de la route. */
export interface RailPoint {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
}

type Segment = readonly [ax: number, az: number, bx: number, bz: number, reach: number];

function segDist2(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return (ax + dx * t - px) ** 2 + (az + dz * t - pz) ** 2;
}

/** Segments rangés par case de 16 m : « un obstacle est-il trop près de (x, z) ? ». */
class Obstacles {
  private readonly cells = new Map<string, Segment[]>();

  add(ax: number, az: number, bx: number, bz: number, reach: number): void {
    const s: Segment = [ax, az, bx, bz, reach];
    for (let i = Math.floor((Math.min(ax, bx) - reach) / 16); i <= Math.floor((Math.max(ax, bx) + reach) / 16); i++)
      for (let j = Math.floor((Math.min(az, bz) - reach) / 16); j <= Math.floor((Math.max(az, bz) + reach) / 16); j++) {
        const k = `${i}_${j}`;
        const l = this.cells.get(k);
        if (l) l.push(s);
        else this.cells.set(k, [s]);
      }
  }

  blocks(x: number, z: number): boolean {
    return !!this.cells.get(`${Math.floor(x / 16)}_${Math.floor(z / 16)}`)?.some(([ax, az, bx, bz, r]) => segDist2(x, z, ax, az, bx, bz) < r * r);
  }
}

/** Relief brut de la tuile en (x, z), NaN dehors. */
function rawHeight(t: LoadedTile, x: number, z: number): number {
  const fx = ((x - t.x0) / t.size) * t.n, fz = ((z - t.z0) / t.size) * t.n;
  if (fx < 0 || fz < 0 || fx > t.n || fz > t.n) return Number.NaN;
  const i = Math.min(Math.floor(fx), t.n - 1), j = Math.min(Math.floor(fz), t.n - 1);
  const u = fx - i, v = fz - j, w = t.n + 1, h = t.heights;
  const at = (a: number, b: number) => h[b * w + a] as number;
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}

const osmId = (r: TileRoad) => (r.id ?? '').slice((r.id ?? '').lastIndexOf(':') + 1);

/** Polyligne rééchantillonnée tous les STEP_M environ, extrémités comprises : x, y, z à la suite. */
function resample(p: readonly number[]): number[] {
  const at: number[] = [0];
  for (let i = 3; i < p.length; i += 3) at.push((at[at.length - 1] as number) + Math.hypot((p[i] as number) - (p[i - 3] as number), (p[i + 2] as number) - (p[i - 1] as number)));
  const L = at[at.length - 1] as number;
  const n = Math.max(1, Math.round(L / STEP_M));
  const out: number[] = [];
  let s = 0;
  for (let k = 0; k <= n; k++) {
    const d = (L * k) / n;
    while (s < at.length - 2 && (at[s + 1] as number) < d) s++;
    const t = (d - (at[s] as number)) / ((at[s + 1] as number) - (at[s] as number) || 1);
    for (let c = 0; c < 3; c++) out.push((p[s * 3 + c] as number) * (1 - t) + (p[s * 3 + 3 + c] as number) * t);
  }
  return out;
}

/** Tronçons [début, fin] (indices compris) : trous courts comblés sauf aux points interdits, tronçons courts retirés. */
export function railRuns(wanted: readonly boolean[], blocked: readonly boolean[], stepM: number): Array<[number, number]> {
  const on = wanted.map((w, i) => w && !blocked[i]);
  const runs: Array<[number, number]> = [];
  for (let i = 0; i < on.length; i++) {
    if (!on[i]) continue;
    const last = runs[runs.length - 1];
    if (last && (i - last[1]) * stepM <= GAP_M && !blocked.slice(last[1], i).includes(true)) last[1] = i;
    else runs.push([i, i]);
  }
  return runs.filter(([a, b]) => (b - a) * stepM >= MIN_RUN_M);
}

/** Points d'une polyligne rééchantillonnée (x, y, z) qui sont sur une longue ligne droite. */
export function straightPoints(p: readonly number[], minM = STRAIGHT_M): boolean[] {
  const n = p.length / 3;
  const out = new Array<boolean>(n).fill(false);
  const heading = (i: number) => Math.atan2((p[i * 3 + 5] as number) - (p[i * 3 + 2] as number), (p[i * 3 + 3] as number) - (p[i * 3] as number));
  const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  for (let a = 0; a < n - 1; ) {
    const h = heading(a);
    let b = a;
    let len = 0;
    while (b < n - 1 && turn(heading(b), h) <= STRAIGHT_RAD) {
      len += Math.hypot((p[b * 3 + 3] as number) - (p[b * 3] as number), (p[b * 3 + 5] as number) - (p[b * 3 + 2] as number));
      b++;
    }
    if (len >= minM) out.fill(true, a, b + 1);
    a = Math.max(b, a + 1);
  }
  return out;
}

/** Rails d'une tuile. `activeHalf` : demi-largeur du ruban de l'itinéraire actif, parfois plus large que la voie OSM. */
export function guardRailLines(tile: LoadedTile, activeRoute = '', activeHalf = 0): RailPoint[][] {
  const halfOf = (r: TileRoad) => Math.max(r.width / 2, r.route && r.route === activeRoute ? activeHalf : 0);
  // Une voie partagée figure une fois par itinéraire : la copie de l'itinéraire actif d'abord, les autres ignorées.
  const rank = (r: TileRoad) => (r.route && r.route === activeRoute ? 0 : r.route ? 1 : 2);
  const ways = new Map<string, string>();
  const roads = tile.features.roads
    .filter((r) => r.pts3 && r.pts3.length >= 6 && !r.tunnel)
    .sort((a, b) => rank(a) - rank(b))
    .filter((r) => {
      const id = osmId(r);
      if (!id) return true;
      const owner = r.route ?? '';
      if (!ways.has(id)) ways.set(id, owner);
      return ways.get(id) === owner;
    });
  const candidates = roads.filter((r) => KINDS.test(r.kind) && !r.bridge);
  if (!candidates.length) return [];
  const obstacles = new Obstacles();
  for (const r of roads) {
    const p = r.pts3 as number[];
    for (let i = 3; i < p.length; i += 3) obstacles.add(p[i - 3] as number, p[i - 1] as number, p[i] as number, p[i + 2] as number, halfOf(r) + CLEAR_M);
  }
  for (const b of tile.features.buildings) {
    const p = b.pts;
    for (let i = 0; i < p.length; i += 2) obstacles.add(p[i] as number, p[i + 1] as number, p[(i + 2) % p.length] as number, p[(i + 3) % p.length] as number, HOUSE_M);
  }
  // Villages et hameaux : maisons proches des voies rapides et des grandes routes.
  const town = new Obstacles();
  if (candidates.some((r) => EXPRESS.test(r.kind) || MAIN.test(r.kind)))
    for (const b of tile.features.buildings) {
      const p = b.pts;
      for (let i = 0; i < p.length; i += 2) town.add(p[i] as number, p[i + 1] as number, p[(i + 2) % p.length] as number, p[(i + 3) % p.length] as number, TOWN_M);
    }
  const lines: RailPoint[][] = [];
  for (const r of candidates) {
    const p = resample(r.pts3 as number[]);
    const n = p.length / 3;
    const off = halfOf(r) + OFFSET_M;
    const fast = EXPRESS.test(r.kind) ? new Array<boolean>(n).fill(true) : MAIN.test(r.kind) ? straightPoints(p) : null;
    for (const sd of [-1, 1]) {
      const pts: RailPoint[] = [];
      const dropped: boolean[] = [];
      const wanted: boolean[] = [];
      const blocked: boolean[] = [];
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3;
        const dx = (p[b] as number) - (p[a] as number), dz = (p[b + 2] as number) - (p[a + 2] as number);
        const l = Math.hypot(dx, dz) || 1;
        const nx = (-dz / l) * sd, nz = (dx / l) * sd;
        const y = p[i * 3 + 1] as number;
        const x = (p[i * 3] as number) + nx * off, z = (p[i * 3 + 2] as number) + nz * off;
        pts.push({ x, y, z, nx, nz });
        const near = y - rawHeight(tile, x + nx * 5, z + nz * 5), far = y - rawHeight(tile, x + nx * 12, z + nz * 12);
        // Relief hors de la tuile (route qui en sort) : même réponse que le point d'avant.
        const drop = Number.isNaN(near) || Number.isNaN(far) ? (dropped[i - 1] ?? false) : near >= DROP_NEAR_M && far >= DROP_FAR_M;
        dropped.push(drop);
        wanted.push(drop || (!!fast?.[i] && !town.blocks(x, z)));
        blocked.push(obstacles.blocks(x, z));
      }
      for (const [a, b] of railRuns(wanted, blocked, STEP_M)) lines.push(pts.slice(a, b + 1));
    }
  }
  return lines;
}

const tileLines = new WeakMap<LoadedTile, RailPoint[][]>();

/** Rails d'une tuile en monde ouvert (aucun itinéraire actif), calculés une seule fois par tuile. */
function linesOf(tile: LoadedTile): RailPoint[][] {
  let l = tileLines.get(tile);
  if (!l) tileLines.set(tile, (l = guardRailLines(tile)));
  return l;
}

/** Une glissière passe à moins de `reach` m de (x, z) : ni clôture, ni muret, ni haie à cet endroit (roadsideLife.ts). */
export function guardRailNear(tile: LoadedTile | null | undefined, x: number, z: number, reach: number): boolean {
  if (!GUARD_RAILS || !tile) return false;
  const r2 = reach * reach;
  return linesOf(tile).some((l) => l.some((q, i) => i > 0 && segDist2(x, z, (l[i - 1] as RailPoint).x, (l[i - 1] as RailPoint).z, q.x, q.z) < r2));
}

/** Toutes les glissières de la tuile en un seul maillage (un appel de dessin), null s'il n'y en a pas. */
export function buildGuardRails(tile: LoadedTile, activeRoute = '', activeHalf = 0): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const quad = (a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], n0: readonly number[], n1: readonly number[]) => {
    const o = pos.length / 3;
    pos.push(...(a as number[]), ...(b as number[]), ...(c as number[]), ...(d as number[]));
    nor.push(...(n0 as number[]), ...(n1 as number[]), ...(n1 as number[]), ...(n0 as number[]));
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  for (const line of guardRailLines(tile, activeRoute, activeHalf)) {
    const last = line.length - 1;
    // Bouts plongés dans le sol, comme les vraies extrémités enterrées.
    const sink = (i: number) => (i === 0 || i === last ? 0.8 : 0);
    const point = (i: number, k: number): number[] => {
      const q = line[i] as RailPoint, [out, h] = PROFILE[k] as readonly [number, number];
      return [q.x - q.nx * out, q.y + h - sink(i), q.z - q.nz * out];
    };
    for (let i = 0; i < last; i++) {
      for (let k = 0; k < PROFILE.length - 1; k++) {
        const [o0, h0] = PROFILE[k] as readonly [number, number], [o1, h1] = PROFILE[k + 1] as readonly [number, number];
        const l = Math.hypot(o1 - o0, h1 - h0);
        // Normale de la facette, tournée vers la route.
        const side = (h1 - h0) / l, up = -(o1 - o0) / l;
        const normal = (q: RailPoint) => [-q.nx * side, up, -q.nz * side];
        quad(point(i, k), point(i + 1, k), point(i + 1, k + 1), point(i, k + 1), normal(line[i] as RailPoint), normal(line[i + 1] as RailPoint));
      }
    }
    // Poteaux derrière la lisse, un par point (tous les 4 m environ).
    for (let i = 1; i < last; i++) {
      const q = line[i] as RailPoint;
      const tx = -q.nz, tz = q.nx;
      const c = (t: number, o: number, h: number) => [q.x + tx * t + q.nx * o, q.y + h, q.z + tz * t + q.nz * o];
      const w = POST_W / 2, lo = -POST_DOWN_M, hi = 0.72;
      const out = [q.nx, 0, q.nz], inn = [-q.nx, 0, -q.nz], fwd = [tx, 0, tz], back = [-tx, 0, -tz], top = [0, 1, 0];
      quad(c(-w, 0.01, lo), c(w, 0.01, lo), c(w, 0.01, hi), c(-w, 0.01, hi), inn, inn);
      quad(c(-w, POST_W, lo), c(w, POST_W, lo), c(w, POST_W, hi), c(-w, POST_W, hi), out, out);
      quad(c(w, 0.01, lo), c(w, POST_W, lo), c(w, POST_W, hi), c(w, 0.01, hi), fwd, fwd);
      quad(c(-w, 0.01, lo), c(-w, POST_W, lo), c(-w, POST_W, hi), c(-w, 0.01, hi), back, back);
      quad(c(-w, 0.01, hi), c(w, 0.01, hi), c(w, POST_W, hi), c(-w, POST_W, hi), top, top);
    }
  }
  if (!idx.length) return null;
  // Triangles tournés dans le sens de leur normale : en double face, une normale à l'envers s'éclairerait à contre-jour.
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t]! * 3, idx[t + 1]! * 3, idx[t + 2]! * 3];
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
    const vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
    if ((uy * vz - uz * vy) * nor[a]! + (uz * vx - ux * vz) * nor[a + 1]! + (ux * vy - uy * vx) * nor[a + 2]! < 0) [idx[t + 1], idx[t + 2]] = [idx[t + 2]!, idx[t + 1]!];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/** Acier galvanisé, visible des deux côtés (la lisse est une tôle sans épaisseur). */
export function createGuardRailMaterial(): THREE.MeshStandardNodeMaterial {
  if (LOW_POLY) return new THREE.MeshStandardNodeMaterial({ color: '#b3babd', metalness: 0, roughness: 0.9, flatShading: true, side: THREE.DoubleSide });
  return new THREE.MeshStandardNodeMaterial({ color: '#a3a9ab', metalness: 0.35, roughness: 0.55, side: THREE.DoubleSide });
}
