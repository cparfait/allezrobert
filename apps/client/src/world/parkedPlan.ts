import type { LampSpot } from './streetLamps.ts';
import { CURB_H, CURB_W } from './sidewalks.ts';

/**
 * Stationnement en ville, sans dépendance à Three.js (testé dans test/parkedCars.test.ts) : où garer les voitures le
 * long d'une rue. Les places sont prises sur le trottoir, contre la bordure, quand il est assez large pour laisser
 * passer les piétons : jamais sur la chaussée, où roulent les cyclistes (ils vont jusqu'à 40 cm du bord).
 */

/** Largeur d'une place (m), écart à la bordure, et passage laissé aux piétons. */
export const BAY_W = 2.05;
export const BAY_FROM_CURB = 0.12;
export const WALKWAY_M = 1.2;
/** Largeur de trottoir à partir de laquelle on y range des voitures ; un peu plus devant une vitrine (store, étal). */
export const MIN_WALK_M = BAY_FROM_CURB + BAY_W + WALKWAY_M;
export const MIN_SHOP_WALK_M = MIN_WALK_M + 0.5;
/** Longueur d'une place (m) et recul aux passages piétons, aux carrefours et aux bouts de rue. */
const SLOT_M = 5.5;
const CROSSING_CLEAR_M = 5;
const END_CLEAR_M = 7;
/** Part des rues (et de leurs côtés) où l'on se gare, part des places occupées. */
const SIDE_RATE = 0.82;
const FULL_RATE = 0.8;
const MAX_ROLL = 0.13;

export interface ParkedSpot {
  /** Milieu de la voiture au sol. */
  x: number;
  y: number;
  z: number;
  /** Cap (0 = +z), tangage et roulis (rad). */
  yaw: number;
  pitch: number;
  roll: number;
  /** Tirage propre à la place (0–1) : modèle et teinte. */
  seed: number;
}

export interface ParkingInput {
  /** Bord de chaussée (face de la bordure) : [x, y, z] par profil. */
  edge: readonly number[];
  along: readonly number[];
  widths: readonly number[];
  /** Vitrine en face, par profil. */
  shop: ReadonlyArray<boolean>;
  /** Sens du travers, de la gauche vers la droite de la voie, par profil. */
  ux: readonly number[];
  uz: readonly number[];
  /** −1 à gauche, +1 à droite. */
  sign: number;
  /** Profils sur ou contre un carrefour. */
  junction: ArrayLike<number>;
  crossings: ReadonlyArray<{ a0: number; a1: number }>;
  lamps: readonly LampSpot[];
  seed: number;
  /** Hauteur du terrain au bord extérieur (le trottoir monte vers le mur). */
  groundAt: (x: number, z: number) => number;
}

/** Emplacements peints au sol : quatre coins (x, y, z) par morceau, et `line` pour un trait blanc. */
export interface ParkingMarks {
  quads: number[];
  line: number[];
}

export interface Parking {
  cars: ParkedSpot[];
  marks: ParkingMarks;
  /** Intervalles occupés [a0, a1] le long de la rue (pas de potelets devant). */
  rows: Array<[number, number]>;
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Places de stationnement d'un côté de rue. */
export function planParking(p: ParkingInput): Parking {
  const out: Parking = { cars: [], marks: { quads: [], line: [] }, rows: [] };
  const n = p.along.length;
  const r = rng(p.seed ^ (p.sign > 0 ? 0x5bd1e995 : 0));
  if (n < 4 || r() > SIDE_RATE) return out;
  const flip = (p.along[n - 1] as number) < (p.along[0] as number);
  const A = (i: number) => p.along[flip ? n - 1 - i : i] as number;
  const K = (i: number) => (flip ? n - 1 - i : i);
  const start = A(0);
  const end = A(n - 1);
  const at = (a: number, across: number): [number, number, number] => {
    let i = 0;
    while (i < n - 2 && A(i + 1) < a) i++;
    const f = Math.min(1, Math.max(0, (a - A(i)) / (A(i + 1) - A(i) || 1)));
    const lerp = (v: readonly number[], stride = 1, c = 0) => {
      const u = v[K(i) * stride + c] as number;
      return u + ((v[K(i + 1) * stride + c] as number) - u) * f;
    };
    let dx = lerp(p.ux) * p.sign;
    let dz = lerp(p.uz) * p.sign;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const x = lerp(p.edge, 3, 0);
    const z = lerp(p.edge, 3, 2);
    const top = lerp(p.edge, 3, 1) + CURB_H;
    // Même pente en travers que la dalle du trottoir (sidewalks.ts, pushSidewalk).
    const w = lerp(p.widths);
    const g = p.groundAt(x + dx * w, z + dz * w);
    const outer = Number.isFinite(g) && g > top && g - top < 1.5 ? g + 0.02 : top;
    const k = Math.min(1, Math.max(0, (across - CURB_W) / Math.max(w - CURB_W, 0.1)));
    return [x + dx * across, top + (outer - top) * k, z + dz * across];
  };
  const lampAt = p.lamps.flatMap((l) => {
    // Lampadaires de ce côté : abscisse du profil le plus proche.
    let best = 3;
    let a = Number.NaN;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot((p.edge[i * 3] as number) - l.x, (p.edge[i * 3 + 2] as number) - l.z);
      if (d < best) {
        best = d;
        a = p.along[i] as number;
      }
    }
    return Number.isNaN(a) ? [] : [a];
  });
  const free = (i: number) => {
    const k = K(i);
    const a = A(i);
    if (!((p.widths[k] as number) >= (p.shop[k] ? MIN_SHOP_WALK_M : MIN_WALK_M)) || p.junction[k]) return false;
    if (a - start < END_CLEAR_M || end - a < END_CLEAR_M) return false;
    return !p.crossings.some((c) => a > Math.min(c.a0, c.a1) - CROSSING_CLEAR_M && a < Math.max(c.a0, c.a1) + CROSSING_CLEAR_M) && !lampAt.some((l) => Math.abs(l - a) < 2.4);
  };
  for (let i = 0; i < n; i++) {
    if (!free(i)) continue;
    let j = i;
    while (j + 1 < n && free(j + 1)) j++;
    const slots = Math.floor((A(j) - A(i)) / SLOT_M);
    if (slots > 0) {
      const a0 = A(i) + (A(j) - A(i) - slots * SLOT_M) / 2;
      const a1 = a0 + slots * SLOT_M;
      out.rows.push([a0, a1]);
      const inner = BAY_FROM_CURB + CURB_W;
      const outer = BAY_FROM_CURB + BAY_W;
      const quad = (list: number[], s0: number, s1: number, c0: number, c1: number, lift: number) => {
        for (const [s, c] of [[s0, c0], [s1, c0], [s1, c1], [s0, c1]] as const) {
          const q = at(s, c);
          list.push(q[0], q[1] + lift, q[2]);
        }
      };
      // Sol de la rangée par pas de 1,4 m : il suit la courbe et la pente de la rue.
      const steps = Math.max(1, Math.round((a1 - a0) / 1.4));
      for (let s = 0; s < steps; s++) {
        const s0 = a0 + ((a1 - a0) * s) / steps;
        const s1 = a0 + ((a1 - a0) * (s + 1)) / steps;
        quad(out.marks.quads, s0, s1, inner, outer, 0.012);
        quad(out.marks.line, s0, s1, outer - 0.1, outer, 0.02);
      }
      for (let s = 0; s <= slots; s++) quad(out.marks.line, a0 + s * SLOT_M - 0.05, a0 + s * SLOT_M + 0.05, outer - 0.55, outer - 0.1, 0.02);
      for (const e of [a0, a1]) quad(out.marks.line, e - 0.05, e + 0.05, inner, outer - 0.55, 0.02);
      // Sens de la marche, plus une voiture sur douze garée à l'envers.
      const forward = (p.sign > 0) !== flip;
      for (let s = 0; s < slots; s++) {
        const seed = r();
        const turn = r();
        const shift = (r() - 0.5) * 0.35;
        const inset = (r() - 0.5) * 0.12;
        if (r() > FULL_RATE) continue;
        const mid = a0 + (s + 0.5) * SLOT_M + shift;
        const c = BAY_FROM_CURB + BAY_W / 2 + inset;
        const front = at(mid + 1.3, c);
        const back = at(mid - 1.3, c);
        const left = at(mid, c - 0.7);
        const right = at(mid, c + 0.7);
        const heading = Math.atan2(front[0] - back[0], front[2] - back[2]);
        const ahead = forward !== turn < 0.08;
        const pitch = Math.atan2(front[1] - back[1], 2.6);
        // Roulis positif : côté +x de la voiture plus haut. Sur un trottoir trop penché vers le mur, pas de voiture.
        const across = Math.atan2(right[1] - left[1], 1.4);
        if (Math.abs(across) > MAX_ROLL) continue;
        const nx = right[0] - left[0];
        const nz = right[2] - left[2];
        // Axe x local de la voiture (cap 0 : +x monde) comparé au travers de la rue.
        const yaw = ahead ? heading : heading + Math.PI;
        const local = Math.cos(yaw) * nx - Math.sin(yaw) * nz >= 0 ? 1 : -1;
        out.cars.push({
          x: (front[0] + back[0]) / 2,
          y: (front[1] + back[1]) / 2 + 0.012,
          z: (front[2] + back[2]) / 2,
          yaw,
          pitch: ahead ? pitch : -pitch,
          roll: across * local,
          seed,
        });
      }
    }
    i = j;
  }
  return out;
}

/** Le point est-il sur une place (à `margin` m près) ? Index par cases des morceaux de `marks.quads`. */
export function parkingIndex(marks: readonly ParkingMarks[]): (x: number, z: number, margin?: number) => boolean {
  const cells = new Map<string, Array<[number, number]>>();
  for (const { quads: q } of marks)
    for (let i = 0; i + 11 < q.length; i += 12) {
      const x = ((q[i] as number) + (q[i + 6] as number)) / 2;
      const z = ((q[i + 2] as number) + (q[i + 8] as number)) / 2;
      const k = `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
      const c = cells.get(k);
      if (c) c.push([x, z]);
      else cells.set(k, [[x, z]]);
    }
  // Morceau de 1,4 × 1,9 m : un disque de 1,05 m autour de son milieu couvre la rangée sans trou.
  return (x, z, margin = 0) => {
    const r = 1.05 + margin;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const [cx, cz] of cells.get(`${Math.floor(x / 4) + a},${Math.floor(z / 4) + b}`) ?? []) if ((cx - x) ** 2 + (cz - z) ** 2 < r * r) return true;
    return false;
  };
}
