import { insidePolygon } from './footprints.ts';

/**
 * Murs mitoyens, sans dépendance à Three.js (testé dans test/partyWalls.test.ts). En ville, deux immeubles collés se
 * touchent par des murs que personne ne voit : ils ne sont plus construits. Si l'un dépasse l'autre, seul le haut du
 * mur reste, sans fenêtre quand le voisin en cache la plus grande part (pignon aveugle).
 */

/** Un mur posé par `walls()` (buildings.ts) : sommets `start` à `start + count`, dont les six premiers sont son rectangle. */
export interface WallSpan {
  start: number;
  count: number;
  /** Pied du mur, l'extérieur à droite de a → b. */
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Haut du mur à chaque bout. */
  topA: number;
  topB: number;
}

const CELL = 24;
/** Écart toléré entre les deux emprises (m) : au-delà, on verrait entre les murs. */
const GAP_M = 0.18;
/** Points du mur vérifiés (part de sa longueur). */
const SAMPLES = [0.06, 0.25, 0.5, 0.75, 0.94];
/** Marge sous l'égout du voisin (m) : son toit peut être posé quelques centimètres plus bas. */
const MARGIN_M = 0.12;
/** Part du mur cachée à partir de laquelle le reste est un pignon sans fenêtre. */
const BLIND = 0.5;

interface Solid {
  pts: number[];
  top: number;
}

/** Bâtiments dessinés d'une tuile et hauteur de leurs murs. */
export class PartyWalls {
  private readonly cells = new Map<number, Solid[]>();

  add(pts: number[], top: number): void {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      minX = Math.min(minX, pts[i] as number);
      maxX = Math.max(maxX, pts[i] as number);
      minZ = Math.min(minZ, pts[i + 1] as number);
      maxZ = Math.max(maxZ, pts[i + 1] as number);
    }
    const s: Solid = { pts, top };
    for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
      for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
        const k = cx * 65536 + cz;
        const c = this.cells.get(k);
        if (c) c.push(s);
        else this.cells.set(k, [s]);
      }
  }

  /** Hauteur jusqu'à laquelle un voisin cache tout le mur, ou −Infinity. */
  hiddenTo(w: WallSpan, self: number[]): number {
    const dx = w.bx - w.ax;
    const dz = w.bz - w.az;
    const len = Math.hypot(dx, dz) || 1;
    let low = Infinity;
    for (const t of SAMPLES) {
      const x = w.ax + dx * t + (dz / len) * GAP_M;
      const z = w.az + dz * t - (dx / len) * GAP_M;
      let top = -Infinity;
      for (const s of this.cells.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL)) ?? []) if (s.pts !== self && s.top > top && insidePolygon(s.pts, x, z)) top = s.top;
      if (top === -Infinity) return top;
      low = Math.min(low, top);
    }
    return low - MARGIN_M;
  }
}

export interface WallCut {
  span: WallSpan;
  /** Tout le mur est caché. */
  gone: boolean;
  /** Nouveau pied du mur. */
  from: number;
  blind: boolean;
}

/** Murs à retirer ou à raccourcir, `base` étant le pied du bâtiment. */
export function cutWalls(spans: readonly WallSpan[], self: number[], base: number, party: PartyWalls): WallCut[] {
  const out: WallCut[] = [];
  for (const span of spans) {
    const to = party.hiddenTo(span, self);
    if (to < base + 1.5) continue;
    const gone = to >= Math.max(span.topA, span.topB) - 0.01;
    const lowest = Math.min(span.topA, span.topB);
    // Haut en pente (monopente) : le mur garde au moins 10 cm à son bout le plus bas.
    const from = Math.min(to, lowest - 0.1);
    if (!gone && from < base + 1.5) continue;
    out.push({ span, gone, from, blind: (from - base) / (lowest - base) >= BLIND });
  }
  return out;
}
