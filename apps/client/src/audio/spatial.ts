import type { LoadedTile } from '../world/types.ts';

/** Source sonore positionnée, dérivée des tags OSM d'une tuile. */
export interface SoundSource {
  kind: 'bells' | 'cows' | 'sheep' | 'horses' | 'water' | 'stream' | 'fountain' | 'village' | 'surf';
  x: number;
  z: number;
  /** Portée audible (m). */
  range: number;
  /** Troupeau visible au bord de la route (style jeu vidéo) : premiers cris plus tôt, plus fréquents de près. */
  herd?: boolean;
}

function centroid(ring: number[]): [number, number] {
  let x = 0;
  let z = 0;
  const n = ring.length / 2;
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i] as number;
    z += ring[i + 1] as number;
  }
  return [x / n, z / n];
}

/** Distance minimale (m) entre un point d'eau qui coule et un lac ou un étang : au bord d'un plan d'eau, silence. */
export const STILL_WATER_CLEAR_M = 30;

/** Vrai si (x, z) est dans un plan d'eau (lac, étang) ou à moins de `margin` m de sa rive. */
export function nearStillWater(rings: readonly number[][], x: number, z: number, margin = STILL_WATER_CLEAR_M): boolean {
  const m2 = margin * margin;
  for (const ring of rings) {
    let inside = false;
    const n = ring.length;
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
      const ax = ring[i] as number;
      const az = ring[i + 1] as number;
      const bx = ring[j] as number;
      const bz = ring[j + 1] as number;
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
      if (dist2(x, z, ax, az, bx, bz) < m2) return true;
    }
    if (inside) return true;
  }
  return false;
}

function dist2(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const L = dx * dx + dz * dz;
  const t = L > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / L)) : 0;
  const ex = ax + t * dx - px;
  const ez = az + t * dz - pz;
  return ex * ex + ez * ez;
}

/**
 * Ressac : bords de mer de la tuile (altitude au niveau de la mer à côté d'une terre émergée), un point tous les
 * 60 m environ, entendu à 260 m. Rien dans les tuiles sans mer (le relief ne descend pas à 0 m).
 */
export function surfSources(tile: Pick<LoadedTile, 'n' | 'heights' | 'x0' | 'z0' | 'size'>): SoundSource[] {
  const { n, heights: h } = tile;
  const out: SoundSource[] = [];
  if (!n || h.length < (n + 1) * (n + 1)) return out;
  const cell = tile.size / n;
  const step = Math.max(1, Math.round(60 / cell));
  const at = (i: number, j: number) => h[Math.min(n, Math.max(0, j)) * (n + 1) + Math.min(n, Math.max(0, i))] as number;
  for (let j = 0; j <= n; j += step)
    for (let i = 0; i <= n; i += step) {
      if (at(i, j) > 0.3) continue;
      const land = [[step, 0], [-step, 0], [0, step], [0, -step]].some(([di, dj]) => at(i + di!, j + dj!) > 1.2);
      if (land) out.push({ kind: 'surf', x: tile.x0 + i * cell, z: tile.z0 + j * cell, range: 260 });
    }
  return out;
}

/**
 * Sources sonores d'une tuile : églises → cloches, prés → vaches, étangs et rivières → eau,
 * villages → rumeur. Une source par entité, avec une portée adaptée.
 */
export function soundSourcesForTile(tile: LoadedTile): SoundSource[] {
  const out: SoundSource[] = [];
  const f = tile.features;
  for (const b of f.buildings) {
    if (b.kind !== 'church' && b.kind !== 'chapel') continue;
    const [x, z] = centroid(b.pts);
    out.push({ kind: 'bells', x, z, range: b.kind === 'church' ? 900 : 500 });
  }
  // Vaches : seulement les prés (« meadow »), jamais les pelouses (« grass » : parcs, hippodromes, ronds-points) ni une
  // tuile bâtie (un pré de banlieue entre deux lotissements n'a pas de troupeau).
  const town = f.buildings.length > 120;
  for (const m of f.fields) {
    if (m.kind !== 'meadow' || town) continue;
    const ring = m.rings[0];
    // Seuls les grands prés accueillent un troupeau (≈ un sur trois).
    if (!ring || ring.length < 16 || (Math.abs((ring[0] as number) * 13 + (ring[1] as number) * 7) | 0) % 3 !== 0) continue;
    const [x, z] = centroid(ring);
    out.push({ kind: 'cows', x, z, range: 220 });
  }
  for (const w of f.water) {
    const ring = w.rings[0];
    if (!ring) continue;
    const [x, z] = centroid(ring);
    out.push({ kind: 'water', x, z, range: 120 });
  }
  // Ruisseaux (pas les rivières ni les canaux, qui ne gargouillent pas) : un point tous les 30 m le long du lit, de
  // courte portée, pour qu'on ne l'entende qu'en le croisant ou en le longeant de près. Rien au bord d'un lac ou d'un
  // étang (un ruisseau qui s'y jette ou en sort) : un plan d'eau ne fait pas de bruit.
  const still = f.water.map((w) => w.rings[0]).filter((r): r is number[] => !!r && r.length >= 6);
  for (const w of f.waterways) {
    if (w.tunnel || w.pts.length < 4 || (w.kind !== undefined && w.kind !== 'stream' && w.kind !== 'brook')) continue;
    // `next` : distance le long du lit où tombe le prochain point (le premier à 15 m du début).
    let walked = 0;
    let next = 15;
    for (let i = 2; i < w.pts.length; i += 2) {
      const ax = w.pts[i - 2] as number;
      const az = w.pts[i - 1] as number;
      const dx = (w.pts[i] as number) - ax;
      const dz = (w.pts[i + 1] as number) - az;
      const len = Math.hypot(dx, dz);
      while (len > 0 && next <= walked + len) {
        const t = (next - walked) / len;
        const sx = ax + dx * t;
        const sz = az + dz * t;
        if (!nearStillWater(still, sx, sz)) out.push({ kind: 'stream', x: sx, z: sz, range: 40 });
        next += 30;
      }
      walked += len;
    }
  }
  for (const p of f.pois) if (p.kind === 'village' || p.kind === 'hamlet') out.push({ kind: 'village', x: p.x, z: p.z, range: 350 });
  out.push(...surfSources(tile));
  return out;
}
