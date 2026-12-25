import { BAY_FROM_CURB, BAY_W } from './parkedPlan.ts';
import { CURB_H, CURB_W } from './sidewalks.ts';

/**
 * Passants des trottoirs, sans dépendance à Three.js (testé dans test/passers.test.ts) : leurs chemins, tirés des
 * trottoirs d'une tuile, et leur marche. Ils ne traversent jamais la chaussée : au bout d'un trottoir, ils passent à
 * celui qui le prolonge à l'angle de la rue, ou font demi-tour.
 */

/** Marge au mur (le trottoir y entre de 30 cm) et à la bordure (m). */
const WALL_M = 0.75;
const CURB_CLEAR_M = 1.05;
/** Trottoir plus étroit : personne. */
export const MIN_LANE_W = CURB_CLEAR_M + WALL_M;
const MIN_LANE_LEN = 14;
/** Écart entre deux bouts de trottoir reliés à un angle de rue (m). */
const LINK_M = 9;

export interface LaneInput {
  edge: readonly number[];
  along: readonly number[];
  widths: readonly number[];
  shop: ReadonlyArray<boolean>;
  ux: readonly number[];
  uz: readonly number[];
  sign: number;
  /** Rangées de voitures garées (abscisses de la rue). */
  rows: ReadonlyArray<readonly [number, number]>;
  groundAt: (x: number, z: number) => number;
  /** Mur ou chaussée en ce point (angle de bâtiment, rue qui croise). */
  blocked: (x: number, z: number) => boolean;
}

/** Chemin le long d'un trottoir : points [x, y, z], abscisses cumulées. */
export interface Lane {
  pts: number[];
  at: number[];
  length: number;
  /** Part du chemin devant des vitrines (0–1) : plus de monde. */
  shops: number;
  /** Trottoir suivant à chaque bout (0 : début, 1 : fin) : [chemin, bout], ou null. */
  next: [LaneEnd | null, LaneEnd | null];
}
export interface LaneEnd {
  lane: Lane;
  end: 0 | 1;
}

/** Chemins d'un côté de rue : au milieu de ce que laissent la bordure, les voitures garées et le mur. */
export function lanesOf(p: LaneInput): Lane[] {
  const n = p.along.length;
  const across: number[] = [];
  /** Point du trottoir à `c` mètres de la bordure, au profil `k`. */
  const spot = (k: number, c: number): [number, number] => [(p.edge[k * 3] as number) + (p.ux[k] as number) * p.sign * c, (p.edge[k * 3 + 2] as number) + (p.uz[k] as number) * p.sign * c];
  for (let i = 0; i < n; i++) {
    const w = p.widths[i] as number;
    const a = p.along[i] as number;
    const parked = p.rows.some(([a0, a1]) => a > a0 - 2 && a < a1 + 2);
    const from = parked ? BAY_FROM_CURB + BAY_W + 0.4 : CURB_CLEAR_M;
    const to = w - WALL_M;
    // Devant une vitrine : du côté de la rue, la terrasse est contre le mur.
    const c = Math.max(from, Math.min(from + (to - from) * (p.shop[i] ? 0.15 : 0.45), 3.4));
    across.push(w > 0 && to >= from - 0.1 && !p.blocked(...spot(i, c)) && !p.blocked(...spot(i, c + 0.35)) ? c : Number.NaN);
  }
  const out: Lane[] = [];
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(across[i] as number)) continue;
    let j = i;
    while (j + 1 < n && !Number.isNaN(across[j + 1] as number)) j++;
    if (Math.abs((p.along[j] as number) - (p.along[i] as number)) >= MIN_LANE_LEN) {
      const pts: number[] = [];
      let shops = 0;
      for (let k = i; k <= j; k++) {
        // Écart lissé sur trois profils, jamais plus près des voitures ou du mur que permis.
        const c0 = across[k] as number;
        const mean = ((across[Math.max(i, k - 1)] as number) + c0 + (across[Math.min(j, k + 1)] as number)) / 3;
        const c = p.rows.length ? Math.max(c0, Math.min(mean, (p.widths[k] as number) - WALL_M + 0.1)) : mean;
        const ux = (p.ux[k] as number) * p.sign;
        const uz = (p.uz[k] as number) * p.sign;
        const x = p.edge[k * 3] as number;
        const z = p.edge[k * 3 + 2] as number;
        const w = p.widths[k] as number;
        const top = (p.edge[k * 3 + 1] as number) + CURB_H;
        const g = p.groundAt(x + ux * w, z + uz * w);
        const outer = Number.isFinite(g) && g > top && g - top < 1.5 ? g + 0.02 : top;
        pts.push(x + ux * c, top + (outer - top) * Math.min(1, Math.max(0, (c - CURB_W) / Math.max(w - CURB_W, 0.1))), z + uz * c);
        if (p.shop[k]) shops++;
      }
      out.push(laneFrom(pts, shops / (j - i + 1)));
    }
    i = j;
  }
  return out;
}

export function laneFrom(pts: number[], shops = 0): Lane {
  const at = [0];
  for (let i = 3; i < pts.length; i += 3)
    at.push((at[at.length - 1] as number) + Math.hypot((pts[i] as number) - (pts[i - 3] as number), (pts[i + 2] as number) - (pts[i - 1] as number)));
  return { pts, at, length: at[at.length - 1] as number, shops, next: [null, null] };
}

/** Relie les bouts de trottoir voisins (angle de rue), si le passage de l'un à l'autre reste hors chaussée et hors mur. */
export function linkLanes(lanes: readonly Lane[], blocked: (x: number, z: number) => boolean): void {
  const ends = lanes.flatMap((lane) =>
    ([0, 1] as const).map((end) => {
      const o = end ? lane.pts.length - 3 : 0;
      return { lane, end, x: lane.pts[o] as number, z: lane.pts[o + 2] as number };
    }),
  );
  const pairs: Array<[number, number, number]> = [];
  for (let i = 0; i < ends.length; i++)
    for (let j = i + 1; j < ends.length; j++) {
      const a = ends[i] as (typeof ends)[number];
      const b = ends[j] as (typeof ends)[number];
      if (a.lane === b.lane) continue;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d < LINK_M) pairs.push([d, i, j]);
    }
  pairs.sort((a, b) => a[0] - b[0]);
  for (const [, i, j] of pairs) {
    const a = ends[i] as (typeof ends)[number];
    const b = ends[j] as (typeof ends)[number];
    if (a.lane.next[a.end] || b.lane.next[b.end]) continue;
    if ([0.2, 0.4, 0.6, 0.8].some((t) => blocked(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t))) continue;
    a.lane.next[a.end] = { lane: b.lane, end: b.end };
    b.lane.next[b.end] = { lane: a.lane, end: a.end };
  }
}

/** Passage des piétons : point à moins de `r` mètres d'un chemin (les terrasses s'arrêtent avant). */
export function laneIndex(lanes: readonly Lane[], r = 0.5): (x: number, z: number) => boolean {
  const cells = new Map<string, number[]>();
  for (const { pts } of lanes)
    for (let i = 3; i < pts.length; i += 3) {
      const [ax, az, bx, bz] = [pts[i - 3], pts[i - 1], pts[i], pts[i + 2]] as [number, number, number, number];
      for (let cx = Math.floor((Math.min(ax, bx) - r) / 8); cx <= Math.floor((Math.max(ax, bx) + r) / 8); cx++)
        for (let cz = Math.floor((Math.min(az, bz) - r) / 8); cz <= Math.floor((Math.max(az, bz) + r) / 8); cz++) {
          const k = `${cx},${cz}`;
          const l = cells.get(k);
          if (l) l.push(ax, az, bx, bz);
          else cells.set(k, [ax, az, bx, bz]);
        }
    }
  return (x, z) => {
    const l = cells.get(`${Math.floor(x / 8)},${Math.floor(z / 8)}`);
    if (!l) return false;
    for (let i = 0; i < l.length; i += 4) {
      const [ax, az, bx, bz] = l.slice(i, i + 4) as [number, number, number, number];
      const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1)));
      if (Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z) < r) return true;
    }
    return false;
  };
}

export interface Walker {
  lane: Lane;
  /** Abscisse sur le chemin, sens (+1 / −1). */
  s: number;
  dir: 1 | -1;
  /** Vitesse de marche (m/s) ; 0 : arrêté (vitrine, conversation). */
  speed: number;
  /** Distance marchée (m) : phase des jambes, sans glissement des pieds. */
  walked: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Personnage et tenue. */
  seed: number;
  /** Bras levé (0–1), pour saluer le coureur. */
  wave: number;
  /** Salue-t-il ? Décidé une fois par rencontre. */
  greet: 0 | 1 | 2;
}

/** Au-delà, un passant est replacé ailleurs (m) ; en deçà, on ne le fait pas apparaître. */
export const FAR_M = 120;
const SPAWN_MIN_M = 60;
/** Mètres de trottoir par passant (rue calme, rue commerçante). */
const QUIET_M = 40;
const SHOPS_M = 11;

/** Longueur pondérée : ce que vaut un chemin en passants. */
const worth = (l: Lane) => l.length / QUIET_M + (l.length * l.shops) / SHOPS_M;

function place(w: Walker): void {
  const { pts, at } = w.lane;
  let lo = 0;
  let hi = at.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if ((at[m] as number) <= w.s) lo = m;
    else hi = m;
  }
  const f = Math.min(1, Math.max(0, (w.s - (at[lo] as number)) / ((at[hi] as number) - (at[lo] as number) || 1)));
  const v = (c: number) => (pts[lo * 3 + c] as number) + ((pts[hi * 3 + c] as number) - (pts[lo * 3 + c] as number)) * f;
  w.x = v(0);
  w.y = v(1);
  w.z = v(2);
}

const heading = (w: Walker): number => {
  const { pts, at } = w.lane;
  let i = 0;
  while (i < at.length - 2 && (at[i + 1] as number) < w.s) i++;
  return Math.atan2(((pts[i * 3 + 3] as number) - (pts[i * 3] as number)) * w.dir, ((pts[i * 3 + 5] as number) - (pts[i * 3 + 2] as number)) * w.dir);
};

/** Passants autour du coureur : un nombre borné, qui le suit de rue en rue. */
export class Walkers {
  readonly list: Walker[] = [];
  private readonly tiles = new Map<string, readonly Lane[]>();
  private readonly rand: () => number;
  /** Passage d'un trottoir au suivant en cours : point de départ et d'arrivée. */
  private readonly turning = new Map<Walker, { from: [number, number, number]; to: LaneEnd; t: number; len: number }>();
  /** Il vient de saluer le coureur (voix), à cette distance et de ce côté (−1 gauche, +1 droite). */
  onGreet: ((w: Walker) => void) | null = null;

  constructor(rand: () => number = Math.random) {
    this.rand = rand;
  }

  set(tileId: string, lanes: readonly Lane[]): void {
    if (lanes.length) this.tiles.set(tileId, lanes);
  }

  remove(tileId: string): void {
    const gone = this.tiles.get(tileId);
    if (!gone) return;
    this.tiles.delete(tileId);
    const set = new Set(gone);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const w = this.list[i] as Walker;
      const t = this.turning.get(w);
      if (!set.has(w.lane) && !(t && set.has(t.to.lane))) continue;
      this.list.splice(i, 1);
      this.turning.delete(w);
    }
  }

  private waited = 0;
  private first = true;

  /** @param max nombre de passants voulu au plus. */
  update(dt: number, fx: number, fz: number, max: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const w = this.list[i] as Walker;
      if (Math.hypot(w.x - fx, w.z - fz) > FAR_M) {
        this.list.splice(i, 1);
        this.turning.delete(w);
      } else this.walk(w, dt, fx, fz);
    }
    // Rues proches relevées deux fois par seconde.
    this.waited -= dt;
    if (this.waited > 0) return;
    this.waited = 0.5;
    const near: Array<{ lane: Lane; worth: number }> = [];
    let total = 0;
    for (const lanes of this.tiles.values())
      for (const lane of lanes) {
        const k = Math.floor(lane.at.length / 2) * 3;
        const away = Math.max(0, Math.hypot((lane.pts[k] as number) - fx, (lane.pts[k + 2] as number) - fz) - lane.length / 2);
        if (away > FAR_M) continue;
        // La rue du coureur d'abord : les autres sont souvent cachées par les immeubles.
        const v = worth(lane) * (away < 25 ? 1 : 0.35);
        total += v;
        near.push({ lane, worth: v });
      }
    const want = Math.min(max, Math.round(total));
    while (this.list.length > want) this.turning.delete(this.list.pop() as Walker);
    // Un essai par passant manquant : un point trop proche (il surgirait sous les yeux) attend le tour suivant.
    for (let miss = want - this.list.length; miss > 0; miss--) {
      let x = this.rand() * total;
      const lane = (near.find((l) => (x -= l.worth) < 0) ?? near[near.length - 1])?.lane;
      if (!lane) break;
      const still = this.rand() < 0.12;
      const w: Walker = { lane, s: this.rand() * lane.length, dir: this.rand() < 0.5 ? 1 : -1, speed: still ? 0 : 1.05 + this.rand() * 0.5, walked: this.rand() * 3, x: 0, y: 0, z: 0, yaw: 0, seed: Math.floor(this.rand() * 4096), wave: 0, greet: 0 };
      place(w);
      w.yaw = heading(w) + (still ? (this.rand() - 0.5) * 2.4 : 0);
      const d = Math.hypot(w.x - fx, w.z - fz);
      if (d < FAR_M - 10 && (this.first || d > SPAWN_MIN_M)) this.list.push(w);
    }
    if (near.length) this.first = false;
  }

  private walk(w: Walker, dt: number, fx: number, fz: number): void {
    const step = w.speed * dt;
    w.walked += step;
    const turn = this.turning.get(w);
    let want: number;
    if (turn) {
      turn.t += step;
      const o = turn.to.end ? turn.to.lane.pts.length - 3 : 0;
      const p = turn.to.lane.pts;
      const f = Math.min(1, turn.t / turn.len);
      const [x, y, z] = turn.from;
      w.x = x + ((p[o] as number) - x) * f;
      w.y = y + ((p[o + 1] as number) - y) * f;
      w.z = z + ((p[o + 2] as number) - z) * f;
      want = Math.atan2((p[o] as number) - x, (p[o + 2] as number) - z);
      if (f >= 1) {
        this.turning.delete(w);
        w.lane = turn.to.lane;
        w.dir = turn.to.end ? -1 : 1;
        w.s = turn.to.end ? w.lane.length : 0;
      }
    } else if (w.speed > 0) {
      w.s += w.dir * step;
      if (w.s <= 0 || w.s >= w.lane.length) {
        w.s = Math.min(w.lane.length, Math.max(0, w.s));
        const to = w.lane.next[w.dir > 0 ? 1 : 0];
        place(w);
        if (to) {
          const o = to.end ? to.lane.pts.length - 3 : 0;
          const len = Math.hypot((to.lane.pts[o] as number) - w.x, (to.lane.pts[o + 2] as number) - w.z);
          this.turning.set(w, { from: [w.x, w.y, w.z], to, t: 0, len: Math.max(len, 0.01) });
        } else w.dir = w.dir > 0 ? -1 : 1;
      } else place(w);
      want = heading(w);
    } else want = w.yaw;
    // Il se tourne en marchant : jamais de volte-face d'une image à l'autre.
    const d = Math.atan2(Math.sin(want - w.yaw), Math.cos(want - w.yaw));
    w.yaw += d * Math.min(1, dt * 5);
    // Salut au coureur qui passe : un passant sur cinq, une fois par rencontre.
    const dist = Math.hypot(w.x - fx, w.z - fz);
    if (dist > 30) w.greet = 0;
    else if (dist < 13 && w.greet === 0) {
      w.greet = this.rand() < 0.2 ? 2 : 1;
      if (w.greet === 2) this.onGreet?.(w);
    }
    const up = w.greet === 2 && dist < 16 ? 1 : 0;
    w.wave += (up - w.wave) * Math.min(1, dt * 4);
  }
}
