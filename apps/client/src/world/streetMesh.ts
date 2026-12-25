import type { Path64 as Path, Paths64 as Paths } from 'clipper2-ts';
import { ShapeUtils } from 'three/src/extras/ShapeUtils.js';
import { Vector2 } from 'three/src/math/Vector2.js';
import { CURB_H, CURB_W, type MeshSink } from './sidewalks.ts';
import { CELL_M, S, flat, streetCells, type Band, type CellSurface, type ExPolygon, type StreetInput } from './streetSurface.ts';

/**
 * Maillage des surfaces de carrefour calculées par streetSurface.ts. En deux temps : `cellMesh`, dans le Web Worker
 * (triangles, altitude de la chaussée voisine, faces verticales utiles), puis `pushPart`, sur le fil principal (altitude
 * du terrain, écriture dans le maillage de la voirie).
 */

/** Pas des sommets le long des bords (m) : la surface suit la pente de la rue. */
const STEP_M = 3;

/** Point (m) dans une réunion de contours (extérieurs et trous : parité). Côtés rangés par tranches de z. */
export class PathIndex {
  private readonly rows = new Map<number, number[]>();
  private static readonly ROW = 2 * S;

  constructor(paths: Paths) {
    const H = PathIndex.ROW;
    for (const p of paths)
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const a = p[i] as { x: number; y: number };
        const b = p[j] as { x: number; y: number };
        if (a.y === b.y) continue;
        for (let r = Math.floor(Math.min(a.y, b.y) / H); r <= Math.floor(Math.max(a.y, b.y) / H); r++) {
          const l = this.rows.get(r);
          if (l) l.push(a.x, a.y, b.x, b.y);
          else this.rows.set(r, [a.x, a.y, b.x, b.y]);
        }
      }
  }

  has(x: number, z: number): boolean {
    const X = x * S;
    const Y = z * S;
    const l = this.rows.get(Math.floor(Y / PathIndex.ROW));
    let c = false;
    if (l)
      for (let o = 0; o < l.length; o += 4) {
        const ay = l[o + 1] as number;
        const by = l[o + 3] as number;
        if (ay > Y !== by > Y && X < (((l[o + 2] as number) - (l[o] as number)) * (Y - ay)) / (by - ay) + (l[o] as number)) c = !c;
      }
    return c;
  }
}

/** Rive la plus proche : altitude de la chaussée, distance (m) et rang de la rue. */
export class EdgeHeights {
  private readonly cells = new Map<number, number[]>();
  private readonly seg: number[] = [];
  private static readonly C = 8;

  constructor(bands: readonly Band[]) {
    const C = EdgeHeights.C;
    for (const [bi, b] of bands.entries()) {
      if (b.role === 'other') continue;
      // Bords du ruban, et de la chaussée où s'arrête l'enrobé ajouté : chacun y retrouve la hauteur de sa rue.
      const k = 0.5 - (b.half - 0.05) / (2 * b.o);
      const mix = (from: readonly number[], to: readonly number[]) => from.map((v, i) => v + ((to[i] as number) - v) * k);
      for (const e of [b.left, b.right, mix(b.left, b.right), mix(b.right, b.left)])
        for (let i = 0; i + 5 < e.length; i += 3) {
          const o = this.seg.length;
          this.seg.push(e[i] as number, e[i + 1] as number, e[i + 2] as number, e[i + 3] as number, e[i + 4] as number, e[i + 5] as number, bi);
          const [ax, az, bx, bz] = [e[i], e[i + 2], e[i + 3], e[i + 5]] as [number, number, number, number];
          for (let cx = Math.floor(Math.min(ax, bx) / C); cx <= Math.floor(Math.max(ax, bx) / C); cx++)
            for (let cz = Math.floor(Math.min(az, bz) / C); cz <= Math.floor(Math.max(az, bz) / C); cz++) {
              const k = cx * 100003 + cz;
              const l = this.cells.get(k);
              if (l) l.push(o);
              else this.cells.set(k, [o]);
            }
        }
    }
  }

  nearest(x: number, z: number): { y: number; d: number; band: number } | null {
    const C = EdgeHeights.C;
    const g = this.seg;
    const cx = Math.floor(x / C);
    const cz = Math.floor(z / C);
    let best = Infinity;
    // Entre deux rues de hauteurs différentes, la surface passe de l'une à l'autre au lieu d'une marche : moyenne des
    // rives proches, où la plus proche compte presque seule.
    let sum = 0;
    let y = 0;
    let band = 0;
    for (let r = 0; r <= 2; r++) {
      for (let i = -r; i <= r; i++)
        for (let j = -r; j <= r; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          for (const o of this.cells.get((cx + i) * 100003 + cz + j) ?? []) {
            const ax = g[o] as number;
            const az = g[o + 2] as number;
            const dx = (g[o + 3] as number) - ax;
            const dz = (g[o + 5] as number) - az;
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
            const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
            const w = 1 / (d ** 4 + 1e-7);
            sum += w;
            y += w * ((g[o + 1] as number) + ((g[o + 4] as number) - (g[o + 1] as number)) * t);
            if (d < best) {
              best = d;
              band = g[o + 6] as number;
            }
          }
        }
      // (une case plus loin ne peut plus être plus proche)
      if (best <= r * C) break;
    }
    return best < Infinity ? { y: y / sum, d: best, band } : null;
  }
}

/** Sommets et triangles d'un polygone, bords recoupés tous les `step` m. */
function meshPolygon(e: ExPolygon, step = STEP_M): { x: number[]; z: number[]; tris: number[][]; rings: number[][] } {
  const split = (p: Path): Vector2[] => {
    const out: Vector2[] = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i] as { x: number; y: number };
      const b = p[(i + 1) % p.length] as { x: number; y: number };
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / S / step));
      for (let k = 0; k < n; k++) out.push(new Vector2((a.x + ((b.x - a.x) * k) / n) / S, (a.y + ((b.y - a.y) * k) / n) / S));
    }
    return out;
  };
  const outer = split(e.outer);
  const holes = e.holes.map(split);
  const tris = ShapeUtils.triangulateShape(outer, holes);
  const all = [outer, ...holes];
  const rings: number[][] = [];
  let base = 0;
  for (const r of all) {
    rings.push(r.map((_, i) => base + i));
    base += r.length;
  }
  const pts = all.flat();
  return { x: pts.map((p) => p.x), z: pts.map((p) => p.y), tris, rings };
}

export type PartKind = 'asphalt' | 'curb' | 'slab' | 'over';

/** Morceau de maillage d'une case, prêt à poser : le terrain seul reste à lire. */
export interface MeshPart {
  kind: PartKind;
  x: Float32Array;
  z: Float32Array;
  /** Altitude de la rive la plus proche, sa distance (m) et le revêtement de sa chaussée. */
  y: Float32Array;
  d: Float32Array;
  surface: Float32Array;
  /** Triangles, tournés vers le haut. */
  tris: Uint32Array;
  /** Faces verticales : sommets a et b, 1 si la chaussée est devant ; normale (x, z) vers l'extérieur. */
  walls: Uint32Array;
  normals: Float32Array;
  /** Croisement (`over`) : attributs du ruban de la rue du dessus (u, v, demi-chaussée, marquage, lampadaires) × sommet. */
  ribbon?: Float32Array;
}

export interface CellMesh {
  parts: MeshPart[];
  /** Chaussée arrondie de la case : un lampadaire n'y tient pas. */
  road: Paths;
}

/** Distance des contrôles de part et d'autre d'un bord (m). */
const EPS = 0.04;

/** Point d'une bande : écart à l'axe (signé), abscisse, altitude et attributs du ruban ; `off` : distance hors du ruban. */
interface BandPoint { u: number; v: number; y: number; half: number; mark: number; lamp: number; off: number }

function bandPoint(b: Band, x: number, z: number): BandPoint | null {
  const { left: L, right: R } = b;
  let best: BandPoint | null = null;
  for (let i = 0; i + 5 < L.length; i += 3) {
    const at = (k: number) => [((L[k] as number) + (R[k] as number)) / 2, ((L[k + 2] as number) + (R[k + 2] as number)) / 2] as const;
    const [ax, az] = at(i);
    const [bx, bz] = at(i + 3);
    const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
    if (l2 < 1e-9) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2));
    const mix = (p: number, q: number) => p + (q - p) * t;
    const e = [0, 1, 2].map((k) => mix(L[i + k] as number, L[i + 3 + k] as number)) as [number, number, number];
    const f = [0, 1, 2].map((k) => mix(R[i + k] as number, R[i + 3 + k] as number)) as [number, number, number];
    const w = Math.hypot(f[0] - e[0], f[2] - e[2]) || 1;
    const nx = (f[0] - e[0]) / w;
    const nz = (f[2] - e[2]) / w;
    const px = x - (e[0] + f[0]) / 2;
    const pz = z - (e[2] + f[2]) / 2;
    const u = px * nx + pz * nz;
    const off = Math.abs(px * nz - pz * nx) + Math.max(0, Math.abs(u) - w / 2);
    if (best && off >= best.off) continue;
    const s = Math.max(0, Math.min(1, u / w + 0.5));
    const k = i / 3;
    const m = (o: number) => mix(b.marks?.[k * 2 + o] ?? -1, b.marks?.[k * 2 + 2 + o] ?? -1);
    best = { u, v: mix(b.along?.[k] ?? 0, b.along?.[k + 1] ?? 0), y: e[1] + (f[1] - e[1]) * s, half: w / 2 - 0.6, mark: m(0) + (m(1) - m(0)) * s, lamp: mix(b.lamp?.[k] ?? 0, b.lamp?.[k + 1] ?? 0), off };
  }
  return best;
}

/** Hauteur d'un croisement au-dessus du plus haut des deux rubans (m) : sous les décalques, au-dessus du scintillement. */
const OVER_M = 0.008;
/** Écart de hauteur au-delà duquel deux rues ne se croisent pas : passage inférieur mal étiqueté (m). */
const LEVEL_M = 1.2;

/** Croisements d'une case : la rue du dessus, avec ses propres coordonnées de ruban, posée sur le plus haut des deux. */
function crossingPart(c: CellSurface, bands: readonly Band[]): MeshPart | null {
  const out = { x: [] as number[], z: [] as number[], y: [] as number[], surface: [] as number[], ribbon: [] as number[], tris: [] as number[] };
  for (const o of c.over) {
    const top = bands[o.band] as Band;
    const under = o.under.map((k) => bands[k] as Band);
    for (const e of o.area) {
      const m = meshPolygon(e, 1.5);
      const pts = m.x.map((x, i) => bandPoint(top, x, m.z[i] as number));
      if (pts.some((p) => !p)) continue;
      let apart = false;
      const ys = pts.map((p, i) => {
        let y = (p as BandPoint).y;
        const own = y;
        for (const b of under) {
          const q = bandPoint(b, m.x[i] as number, m.z[i] as number);
          if (!q || q.off > 0.35) continue;
          if (Math.abs(q.y - own) > LEVEL_M) apart = true;
          y = Math.max(y, q.y);
        }
        return y + OVER_M;
      });
      if (apart) continue;
      const base = out.x.length;
      m.x.forEach((x, i) => {
        const p = pts[i] as BandPoint;
        out.x.push(x);
        out.z.push(m.z[i] as number);
        out.y.push(ys[i] as number);
        out.surface.push(top.surface);
        out.ribbon.push(p.u, p.v, p.half, p.mark, p.lamp);
      });
      pushUp(out.tris, m, base);
    }
  }
  if (!out.tris.length) return null;
  return { kind: 'over', x: Float32Array.from(out.x), z: Float32Array.from(out.z), y: Float32Array.from(out.y), d: new Float32Array(out.x.length), surface: Float32Array.from(out.surface), ribbon: Float32Array.from(out.ribbon), tris: Uint32Array.from(out.tris), walls: new Uint32Array(0), normals: new Float32Array(0) };
}

/** Triangles d'un polygone, tournés vers le haut. */
function pushUp(tris: number[], m: { x: number[]; z: number[]; tris: number[][] }, base: number): void {
  for (const [a, b, d] of m.tris as Array<[number, number, number]>) {
    const [ax, az] = [m.x[a] as number, m.z[a] as number];
    const up = ((m.z[b] as number) - az) * ((m.x[d] as number) - ax) - ((m.x[b] as number) - ax) * ((m.z[d] as number) - az);
    if (up >= 0) tris.push(base + a, base + b, base + d);
    else tris.push(base + a, base + d, base + b);
  }
}

/** Prépare une case. `x0`, `z0` : coin de la tuile. */
export function cellMesh(c: CellSurface, bands: readonly Band[], edges: EdgeHeights, x0: number, z0: number): CellMesh {
  const road = new PathIndex(c.road);
  // Rien à fermer contre un mur, un trottoir de rue, ou de l'autre côté du joint entre bordure et dalle.
  const beyond = [c.walks, c.buildings, flat(c.curb), flat(c.slab)].map((p) => new PathIndex(p));
  const parts: MeshPart[] = [];
  for (const kind of ['asphalt', 'curb', 'slab'] as const) {
    const xs: number[] = [];
    const zs: number[] = [];
    const ys: number[] = [];
    const ds: number[] = [];
    const ss: number[] = [];
    const tris: number[] = [];
    const walls: number[] = [];
    const normals: number[] = [];
    for (const [ei, e] of c[kind].entries()) {
      const m = meshPolygon(e);
      const h = m.x.map((x, i) => edges.nearest(x, m.z[i] as number));
      if (h.some((v) => !v)) continue;
      const base = xs.length;
      // Revêtement : celui de la rue désignée, sinon de la rive la plus présente autour du morceau.
      const votes = new Map<number, number>();
      for (const v of h) votes.set((v as { band: number }).band, (votes.get((v as { band: number }).band) ?? 0) + 1);
      const named = kind === 'asphalt' ? (c.asphaltOf[ei] as number) : -1;
      const own = named >= 0 ? named : ([...votes].sort((p, q) => q[1] - p[1])[0] as [number, number])[0];
      const surface = (bands[own] as Band).surface;
      m.x.forEach((x, i) => {
        const v = h[i] as { y: number; d: number };
        xs.push(x);
        zs.push(m.z[i] as number);
        ys.push(v.y);
        ds.push(v.d);
        ss.push(surface);
      });
      pushUp(tris, m, base);
      if (kind === 'asphalt') continue;
      const self = new PathIndex(flat([e]));
      for (const ring of m.rings)
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i] as number;
          const b = ring[(i + 1) % ring.length] as number;
          const ax = m.x[a] as number;
          const az = m.z[a] as number;
          const bx = m.x[b] as number;
          const bz = m.z[b] as number;
          const L = Math.hypot(bx - ax, bz - az);
          if (L < 1e-4) continue;
          const mx = (ax + bx) / 2;
          const mz = (az + bz) / 2;
          let nx = (bz - az) / L;
          let nz = -(bx - ax) / L;
          if (self.has(mx + nx * 0.01, mz + nz * 0.01)) {
            nx = -nx;
            nz = -nz;
          }
          const px = mx + nx * EPS;
          const pz = mz + nz * EPS;
          const atRoad = road.has(px, pz);
          if (!atRoad) {
            if (beyond.some((o) => o.has(px, pz))) continue;
            // (bord de case : la suite est dans la case voisine)
            if (Math.min(Math.abs(mx - Math.round((mx - x0) / CELL_M) * CELL_M - x0), Math.abs(mz - Math.round((mz - z0) / CELL_M) * CELL_M - z0)) < 0.01) continue;
          }
          walls.push(base + a, base + b, atRoad ? 1 : 0);
          normals.push(nx, nz);
        }
    }
    if (tris.length)
      parts.push({ kind, x: Float32Array.from(xs), z: Float32Array.from(zs), y: Float32Array.from(ys), d: Float32Array.from(ds), surface: Float32Array.from(ss), tris: Uint32Array.from(tris), walls: Uint32Array.from(walls), normals: Float32Array.from(normals) });
  }
  const over = crossingPart(c, bands);
  if (over) parts.push(over);
  return { parts, road: c.road };
}

/** Toutes les cases d'une tuile, par clé `colonne,ligne`. */
export function* streetMeshes(input: StreetInput): Generator<[string, CellMesh]> {
  const edges = new EdgeHeights(input.bands);
  for (const [key, c] of streetCells(input)) yield [key, cellMesh(c, input.bands, edges, input.x0, input.z0)];
}

/** Retrait de la chaussée ajoutée sous les rubans (m) : ils passent dessus sans scintiller. */
const UNDER_M = 0.012;
/** Demi-chaussée fictive des trottoirs ajoutés : le shader lit la distance à la bordure, pas à l'axe. */
const HALF = 1;

/** Pose un morceau dans le maillage de la voirie. `tri` reçoit les triangles de trottoir (x, y, z × 3), pour y marcher, et `ids` leurs sommets. */
export function pushPart(sink: MeshSink, p: MeshPart, groundAt: (x: number, z: number) => number, x0: number, z0: number, tri: number[], ids: number[]): void {
  const vert = (x: number, y: number, z: number, u: number, v: number, half: number, mark: number, surf: number, wall: number) => {
    sink.pos.push(x, y, z);
    sink.uvs.push(u, v);
    sink.info.push(half, mark, surf);
    sink.lit.push(0);
    sink.decal.push(0, 0, 0, 0);
    sink.dsize.push(0, 0);
    sink.side.push(wall, 0);
  };
  const base = sink.pos.length / 3;
  const n = p.x.length;
  for (const t of p.tris) sink.index.push(base + t);
  if (p.kind === 'over') {
    const q = p.ribbon as Float32Array;
    for (let i = 0; i < n; i++) {
      vert(p.x[i] as number, p.y[i] as number, p.z[i] as number, q[i * 5] as number, q[i * 5 + 1] as number, q[i * 5 + 2] as number, q[i * 5 + 3] as number, p.surface[i] as number, 0);
      sink.lit[sink.lit.length - 1] = q[i * 5 + 4] as number;
    }
    return;
  }
  if (p.kind === 'asphalt') {
    // Demi-chaussée fictive très large : enrobé uni, sans rive ni ornière. Marquage −1 : carrefour.
    for (let i = 0; i < n; i++) vert(p.x[i] as number, (p.y[i] as number) - UNDER_M, p.z[i] as number, (p.x[i] as number) - x0, (p.z[i] as number) - z0, 1e4, -1, p.surface[i] as number, 0);
    return;
  }
  const stone = p.kind === 'curb';
  const top = new Float64Array(n);
  // Ni joints de dalle ni blocs de bordure : autour d'un angle, une abscisse commune les tracerait de travers.
  const along = stone ? 0.5 : 1.05;
  for (let i = 0; i < n; i++) {
    const x = p.x[i] as number;
    const z = p.z[i] as number;
    const d = p.d[i] as number;
    let y = (p.y[i] as number) + CURB_H;
    if (!stone && d > CURB_W + EPS) {
      // La dalle rejoint le terrain qui monte vers le mur, comme le long de la rue (pushSidewalk).
      const g = groundAt(x, z);
      if (Number.isFinite(g) && g > y && g - y < 1.5) y = g + 0.02;
    }
    top[i] = y;
    vert(x, y, z, HALF + 0.6 + (stone ? 0.05 : CURB_W + 0.05 + d), along, HALF, 0, 3, 99);
  }
  for (const t of p.tris) {
    tri.push(p.x[t] as number, top[t] as number, p.z[t] as number);
    ids.push(base + t);
  }
  // Faces verticales : bordure côté chaussée, retombée jusqu'au sol côté libre.
  for (let w = 0; w * 3 < p.walls.length; w++) {
    const a = p.walls[w * 3] as number;
    const b = p.walls[w * 3 + 1] as number;
    const atRoad = p.walls[w * 3 + 2] === 1;
    const foot = (k: number) => {
      if (atRoad) return (p.y[k] as number) - 0.02;
      const g = groundAt(p.x[k] as number, p.z[k] as number);
      return Number.isFinite(g) ? Math.max(Math.min(g - 0.05, top[k] as number), (top[k] as number) - 3) : (p.y[k] as number);
    };
    const fa = foot(a);
    const fb = foot(b);
    if ((top[a] as number) - fa < 0.01 && (top[b] as number) - fb < 0.01) continue;
    const o = sink.pos.length / 3;
    for (const [k, y] of [[a, top[a]], [a, fa], [b, top[b]], [b, fb]] as Array<[number, number]>) vert(p.x[k] as number, y, p.z[k] as number, HALF + 0.65, along, HALF, 0, 3, 99);
    // sens des triangles : vers la normale
    const out = ((p.z[b] as number) - (p.z[a] as number)) * (p.normals[w * 2] as number) - ((p.x[b] as number) - (p.x[a] as number)) * (p.normals[w * 2 + 1] as number) > 0;
    if (out) sink.index.push(o, o + 2, o + 1, o + 2, o + 3, o + 1);
    else sink.index.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
  }
}
