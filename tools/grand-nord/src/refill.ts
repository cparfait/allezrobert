/**
 * Remblais sous les routes qui flottent : remonte le sol d'un monde Poly déjà construit là où une route passe bien
 * au-dessus (lacets superposés : `RoadIndex.lowest` garde le sol le plus bas des routes voisines, et un lacet
 * creusait donc sous celui du dessus, jusqu'à 45 m de vide).
 *
 * Ne touche que les grilles d'altitude (.hi/.lo.u16) et `maxM` de world.json : tracés, pentes et décor inchangés. Le
 * sol n'est jamais abaissé, et jamais remonté au-dessus d'une chaussée.
 *
 *   tsx tools/grand-nord/src/refill.ts <dossier du monde> [--write]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deltaDecodeU16, deltaEncodeU16 } from '../../../packages/shared/src/heights.ts';

/**
 * Un tronçon est remblayé s'il passe quelque part à plus de RUN_M du sol (en dessous, le jeu fait lui-même le talus :
 * clampUnderRoads ; quais et pontons restent ainsi sur l'eau) ; il s'étend tant que le vide dépasse GAP_M. Les
 * tronçons voisins à plus de JOIN_M (même route coupée au bord d'une tuile, lacet d'à côté) suivent.
 */
const RUN_M = 8;
const JOIN_M = 2;
const JOIN_NEAR_M = 60;
const GAP_M = 0.4;
/** Pente du remblai sous la route, et du talus qui remonte depuis une route en contrebas (m par m). */
const FILL_SLOPE = 0.625;
const CUT_SLOPE = 1.2;
/** Le sol reste à 10 cm sous la chaussée, sur l'accotement et une case de grille (comme finalHeight). */
const UNDER_M = 0.1;
const SHELF_M = 2.2;
const RES = 2;
const CELL = 32;

interface Road {
  id: string;
  name: string;
  kind: string;
  width: number;
  flat: number;
  bridge: boolean;
  pts: number[];
}
interface Grid {
  n: number;
  res: number;
  file: string;
  h: Float32Array;
  touched: boolean;
}
interface Tile {
  minX: number;
  minZ: number;
  baseM: number;
  stepM: number;
  hi: Grid | null;
  lo: Grid;
  id: string;
}
interface Seg {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  flat: number;
  half: number;
}

export interface RefillReport {
  runs: Array<{ name: string; kind: string; lengthM: number; maxGapM: number; x: number; z: number }>;
  nodes: number;
  maxRaiseM: number;
  tiles: string[];
  /** Bâtiments dont le sol a monté de plus de 30 cm. */
  buildings: Array<{ id: string; kind: string; x: number; z: number; raiseM: number }>;
  water: number;
}

function project(s: Seg, x: number, z: number): { d: number; y: number } {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const t = Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
  return { d: Math.hypot(s.ax + dx * t - x, s.az + dz * t - z), y: s.ay + (s.by - s.ay) * t };
}

export function refill(dir: string, write: boolean): RefillReport {
  const metaFile = join(dir, 'world.json');
  const meta = JSON.parse(readFileSync(metaFile, 'utf8'));
  const T: number = meta.tileSizeM;
  const tiles = new Map<string, Tile>();
  const roads: Road[] = [];
  const buildings: Array<{ id: string; kind: string; x: number; z: number }> = [];
  for (const { id } of meta.tiles as Array<{ id: string }>) {
    const t = JSON.parse(readFileSync(join(dir, 'tiles', `${id}.json`), 'utf8'));
    const read = (g: { n: number; resolutionM: number; file: string }): Grid => {
      const b = readFileSync(join(dir, 'tiles', g.file));
      const q = new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
      if (t.heights.delta) deltaDecodeU16(q, g.n);
      return { n: g.n, res: g.resolutionM, file: g.file, h: Float32Array.from(q, (v) => t.heights.baseM + v * t.heights.stepM), touched: false };
    };
    tiles.set(id, { id, minX: t.bounds.minX, minZ: t.bounds.minZ, baseM: t.heights.baseM, stepM: t.heights.stepM, hi: t.heights.hi ? read(t.heights.hi) : null, lo: read(t.heights.lo) });
    for (const r of t.roads) if (!r.tunnel) roads.push({ id: r.id, name: r.name ?? '', kind: r.kind, width: r.width, flat: r.flatten?.[0] ?? r.width / 2 + 1.5, bridge: !!r.bridge, pts: r.pts });
    for (const b of t.buildings) {
      let x = 0;
      let z = 0;
      for (let i = 0; i < b.pts.length; i += 2) {
        x += b.pts[i];
        z += b.pts[i + 1];
      }
      buildings.push({ id: b.id, kind: b.kind, x: (x * 2) / b.pts.length, z: (z * 2) / b.pts.length });
    }
  }
  const tileOf = (x: number, z: number) => tiles.get(`${Math.floor(x / T)}_${Math.floor(z / T)}`);
  const ground = (x: number, z: number): number => {
    const t = tileOf(x, z);
    if (!t) return Number.NaN;
    const g = t.hi ?? t.lo;
    const fx = (x - t.minX) / g.res;
    const fz = (z - t.minZ) / g.res;
    const i = Math.min(Math.floor(fx), g.n - 1);
    const j = Math.min(Math.floor(fz), g.n - 1);
    const u = fx - i;
    const v = fz - j;
    const k = j * (g.n + 1) + i;
    return g.h[k]! * (1 - u) * (1 - v) + g.h[k + 1]! * u * (1 - v) + g.h[k + g.n + 1]! * (1 - u) * v + g.h[k + g.n + 2]! * u * v;
  };

  // Toutes les routes par case, et les tronçons qui flottent.
  const cells = new Map<string, Seg[]>();
  const floating: Array<{ s: Seg; gap: number }> = [];
  const candidates: Array<{ run: Array<{ s: Seg; gap: number }>; max: number; info: RefillReport['runs'][number] }> = [];
  const report: RefillReport = { runs: [], nodes: 0, maxRaiseM: 0, tiles: [], buildings: [], water: 0 };
  for (const r of roads) {
    const p = r.pts;
    let run: Array<{ s: Seg; gap: number }> = [];
    let len = 0;
    const close = () => {
      const top = run.reduce((a, b) => (b.gap > a.gap ? b : a), run[0] ?? { gap: 0 } as { s: Seg; gap: number });
      if (top.gap > JOIN_M) {
        candidates.push({ run, max: top.gap, info: { name: r.name || r.id, kind: r.kind, lengthM: Math.round(len), maxGapM: +top.gap.toFixed(1), x: Math.round(top.s.ax), z: Math.round(top.s.az) } });
      }
      run = [];
      len = 0;
    };
    for (let k = 0; k + 5 < p.length; k += 3) {
      const s: Seg = { ax: p[k]!, ay: p[k + 1]!, az: p[k + 2]!, bx: p[k + 3]!, by: p[k + 4]!, bz: p[k + 5]!, flat: r.flat + SHELF_M, half: r.width / 2 };
      const l = Math.hypot(s.bx - s.ax, s.bz - s.az);
      for (let cx = Math.floor(Math.min(s.ax, s.bx) / CELL); cx <= Math.floor(Math.max(s.ax, s.bx) / CELL); cx++)
        for (let cz = Math.floor(Math.min(s.az, s.bz) / CELL); cz <= Math.floor(Math.max(s.az, s.bz) / CELL); cz++) {
          const key = `${cx}_${cz}`;
          const list = cells.get(key);
          if (list) list.push(s);
          else cells.set(key, [s]);
        }
      const gap = r.bridge ? 0 : (s.ay + s.by) / 2 - UNDER_M - ground((s.ax + s.bx) / 2, (s.az + s.bz) / 2);
      if (gap > GAP_M) {
        run.push({ s, gap });
        len += l;
      } else close();
    }
    close();
  }

  const near = (a: (typeof candidates)[number], b: (typeof candidates)[number]) =>
    a.run.some(({ s }) => b.run.some((o) => Math.hypot(o.s.ax - s.ax, o.s.az - s.az) < JOIN_NEAR_M));
  const taken = new Set(candidates.filter((c) => c.max > RUN_M));
  for (let grown = true; grown; ) {
    grown = false;
    for (const c of candidates) {
      if (taken.has(c) || ![...taken].some((t) => near(t, c))) continue;
      taken.add(c);
      grown = true;
    }
  }
  for (const c of taken) {
    for (const f of c.run) floating.push(f);
    report.runs.push(c.info);
  }

  // Niveau voulu par les remblais, nœud par nœud de la grille de 2 m.
  const fill = new Map<number, number>();
  const W = 1 << 20;
  const keyOf = (i: number, j: number) => (i + W / 2) * W + (j + W / 2);
  for (const { s, gap } of floating) {
    const R = s.flat + (gap + 12) / FILL_SLOPE;
    for (let i = Math.ceil((Math.min(s.ax, s.bx) - R) / RES); i <= (Math.max(s.ax, s.bx) + R) / RES; i++)
      for (let j = Math.ceil((Math.min(s.az, s.bz) - R) / RES); j <= (Math.max(s.az, s.bz) + R) / RES; j++) {
        const q = project(s, i * RES, j * RES);
        if (q.d > R) continue;
        const y = q.y - UNDER_M - Math.max(0, q.d - s.flat) * FILL_SLOPE;
        const key = keyOf(i, j);
        const old = fill.get(key);
        if (old === undefined || y > old) fill.set(key, y);
      }
  }
  /** Routes proches : niveau à ne pas dépasser (jamais de terre sur une chaussée), et sommet de la grille de 8 m. */
  const limits = (x: number, z: number) => {
    let cap = Infinity;
    let near = Infinity;
    let nearY = 0;
    const c0 = Math.floor(x / CELL);
    const c1 = Math.floor(z / CELL);
    for (let a = c0 - 2; a <= c0 + 2; a++)
      for (let b = c1 - 2; b <= c1 + 2; b++)
        for (const s of cells.get(`${a}_${b}`) ?? []) {
          const q = project(s, x, z);
          cap = Math.min(cap, q.y - UNDER_M + Math.max(0, q.d - s.flat) * CUT_SLOPE);
          const e = q.d - s.half;
          if (e < near) {
            near = e;
            nearY = q.y;
          }
        }
    return { cap, near, nearY };
  };
  const raised = new Map<number, number>();
  for (const [key, y] of fill) {
    const i = Math.floor(key / W) - W / 2;
    const j = (key % W) - W / 2;
    const x = i * RES;
    const z = j * RES;
    const lim = limits(x, z);
    const v = Math.min(y, lim.cap);
    // Un nœud du bord appartient à deux ou quatre tuiles : même niveau dans toutes.
    for (const tx of x % T === 0 ? [x / T - 1, x / T] : [Math.floor(x / T)])
      for (const tz of z % T === 0 ? [z / T - 1, z / T] : [Math.floor(z / T)]) {
        const t = tiles.get(`${tx}_${tz}`);
        if (!t) continue;
        for (const g of t.hi ? [t.hi, t.lo] : [t.lo]) {
          const c = (x - t.minX) / g.res;
          const r = (z - t.minZ) / g.res;
          if (!Number.isInteger(c) || !Number.isInteger(r)) continue;
          const at = r * (g.n + 1) + c;
          const want = g.res > 2 && lim.near <= g.res ? Math.min(v, lim.nearY - UNDER_M) : v;
          const up = want - g.h[at]!;
          if (up <= 0.02) continue;
          if (g === (t.hi ?? t.lo)) {
            raised.set(key, up);
            if (g.h[at]! < 0.2) report.water++;
            report.maxRaiseM = Math.max(report.maxRaiseM, up);
          }
          g.h[at] = want;
          g.touched = true;
        }
      }
  }
  report.nodes = raised.size;
  for (const b of buildings) {
    const up = raised.get(keyOf(Math.round(b.x / RES), Math.round(b.z / RES))) ?? 0;
    if (up > 0.3) report.buildings.push({ ...b, x: Math.round(b.x), z: Math.round(b.z), raiseM: +up.toFixed(1) });
  }
  for (const t of tiles.values()) {
    const grids = [t.hi, t.lo].filter((g): g is Grid => !!g?.touched);
    if (!grids.length) continue;
    report.tiles.push(t.id);
    const entry = meta.tiles.find((m: { id: string }) => m.id === t.id);
    for (const g of grids) {
      const q = new Uint16Array(g.h.length);
      for (let k = 0; k < q.length; k++) {
        const v = Math.round((g.h[k]! - t.baseM) / t.stepM);
        if (v < 0 || v > 65535) throw new Error(`${g.file} : altitude hors de la plage codée`);
        q[k] = v;
        if (g.h[k]! > entry.maxM) entry.maxM = Math.round(g.h[k]! * 100) / 100;
      }
      if (write) writeFileSync(join(dir, 'tiles', g.file), Buffer.from(deltaEncodeU16(q, g.n).buffer));
    }
  }
  if (write && report.tiles.length) writeFileSync(metaFile, JSON.stringify(meta, null, 1));
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  if (!dir || !existsSync(join(dir, 'world.json'))) throw new Error('usage : refill.ts <dossier du monde> [--write]');
  const write = process.argv.includes('--write');
  const r = refill(dir, write);
  for (const x of r.runs) console.log(`${x.name} (${x.kind}) ${x.lengthM} m, vide max ${x.maxGapM} m, vers ${x.x}, ${x.z}`);
  console.log(`${write ? 'écrit' : 'à blanc'} : ${r.nodes} nœuds remontés (max ${r.maxRaiseM.toFixed(1)} m), tuiles ${r.tiles.join(' ')}, ${r.water} nœuds au niveau de l'eau`);
  for (const b of r.buildings) console.log(`bâtiment ${b.id} (${b.kind}) ${b.x}, ${b.z} : sol +${b.raiseM} m`);
}
