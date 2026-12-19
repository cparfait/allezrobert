import type { LoadedTile, TileRoad } from './types.ts';

/**
 * Hauteur de la chaussée dessinée par le réseau des tuiles (network.ts) en un point du plan.
 *
 * Monde ouvert : le ruban de l'itinéraire est masqué, la chaussée visible est celle du réseau, posée sur les
 * polylignes `pts3` des tuiles (coudes arrondis, roadCorners.ts) à LIFT au-dessus. Le coureur, lui, suit le profil
 * d'altitude de l'itinéraire : dans les virages arrondis, les épingles et en pente les deux s'écartent de ±10 cm
 * (jusqu'à 28 cm dans l'épingle à −15 % du Tour de Neuville, Limagne) et le vélo s'enfonçait dans la route. Le jeu
 * pose donc les roues sur cette surface-ci (main.ts).
 */

/** Levée du ruban du réseau au-dessus de sa polyligne (network.ts : sideRoadStrips(…, 0.05, …)). */
export const NETWORK_ROAD_LIFT = 0.05;
/** Même filtre que RoadNetwork.addTile en monde ouvert (chemins, escaliers… non dessinés). */
const SKIP = new Set(['footway', 'path', 'steps', 'cycleway', 'bridleway', 'pedestrian', 'corridor', 'platform']);
const CELL = 16;
/** Écart vertical toléré avec l'altitude de référence (pont au-dessus, route en contrebas : ignorés). */
const MAX_DY = 1.5;
/** Routes à égalité de distance (m). */
const TIE = 0.15;
/** À égalité, une route plus haute que cela au-dessus de la plus proche n'est pas la chaussée roulée (allée qui grimpe au carrefour). */
const TIE_DY = 0.25;

/** Segment d'une polyligne ; `open0` / `open1` : extrémité libre de la route (la chaussée s'y arrête, pas de prolongement). */
type Seg = {
  ax: number; ay: number; az: number; bx: number; by: number; bz: number; reach: number; open0: boolean; open1: boolean;
  /** Tangente moyenne aux deux bouts (celle des deux segments voisins) : le profil en travers du ruban lui est perpendiculaire. */
  tax: number; taz: number; tbx: number; tbz: number;
  /** Route d'origine. */
  road: TileRoad;
};

/** Meilleur point d'une route pour `surfaceAt` (objets réutilisés : appelé pour chaque roue à chaque image). */
type Hit = { road: TileRoad | null; d: number; y: number; inside: boolean };

const drawn = (r: TileRoad): boolean =>
  !!r.pts3 && r.pts3.length >= 6 && !r.tunnel && (!SKIP.has(r.kind) || r.kind === 'cycleway' || (!!r.route && r.kind !== 'steps'));

export class RoadHeightField {
  private readonly tiles = new Map<string, Map<number, Seg[]>>();

  constructor(private readonly customSurface?: (x: number, z: number) => number) {}

  addTile(tile: LoadedTile): void {
    const grid = new Map<number, Seg[]>();
    for (const r of tile.features.roads) {
      if (!drawn(r)) continue;
      const p = r.pts3 as number[];
      // chaussée + 0,6 m de bas-côté (largeur du ruban du réseau)
      const reach = Math.max(r.width, 2.5) / 2 + 0.6;
      /** Direction unitaire du segment qui commence au point `i` (indice ×3). */
      const dir = (i: number): [number, number] => {
        const dx = (p[i + 3] as number) - (p[i] as number);
        const dz = (p[i + 5] as number) - (p[i + 2] as number);
        const l = Math.hypot(dx, dz) || 1;
        return [dx / l, dz / l];
      };
      for (let i = 0; i + 5 < p.length; i += 3) {
        const own = dir(i);
        const prev = i > 0 ? dir(i - 3) : own;
        const next = i + 8 < p.length ? dir(i + 3) : own;
        const s: Seg = { ax: p[i] as number, ay: p[i + 1] as number, az: p[i + 2] as number, bx: p[i + 3] as number, by: p[i + 4] as number, bz: p[i + 5] as number, reach, open0: i === 0, open1: i + 6 >= p.length, tax: own[0] + prev[0], taz: own[1] + prev[1], tbx: own[0] + next[0], tbz: own[1] + next[1], road: r };
        const x0 = Math.floor((Math.min(s.ax, s.bx) - reach) / CELL);
        const x1 = Math.floor((Math.max(s.ax, s.bx) + reach) / CELL);
        const z0 = Math.floor((Math.min(s.az, s.bz) - reach) / CELL);
        const z1 = Math.floor((Math.max(s.az, s.bz) + reach) / CELL);
        for (let x = x0; x <= x1; x++)
          for (let z = z0; z <= z1; z++) {
            const k = key(x, z);
            const cell = grid.get(k);
            if (cell) cell.push(s);
            else grid.set(k, [s]);
          }
      }
    }
    this.tiles.set(tile.id, grid);
  }

  removeTile(tile: LoadedTile): void {
    this.tiles.delete(tile.id);
  }

  /**
   * Dessus de la chaussée en (x, z) : la plus haute des routes dessinées qui couvrent ce point à moins de MAX_DY de
   * `nearY` (altitude attendue). NaN hors de toute route dessinée.
   */
  surfaceAt(x: number, z: number, nearY: number): number {
    const custom = this.customSurface?.(x, z);
    if (custom !== undefined && Number.isFinite(custom)) return custom;
    const n = this.hitsAt(x, z, nearY);
    // La route la plus proche dans le plan (épingle : l'autre branche, plus haute ou plus basse, est souvent à portée) ;
    // à égalité entre deux routes (TIE m près : carrefour, tronçons qui se chevauchent), la plus haute, pour que rien ne
    // dépasse du pneu.
    let minD = Infinity;
    let y = Number.NaN;
    for (let i = 0; i < n; i++) {
      const h = this.hits[i] as Hit;
      if (h.d < minD) {
        minD = h.d;
        y = h.y;
      }
    }
    const top = y + TIE_DY;
    for (let i = 0; i < n; i++) {
      const h = this.hits[i] as Hit;
      if (h.d <= minD + TIE && h.y <= top && h.y > y) y = h.y;
    }
    return y;
  }

  /** Point le plus proche de (x, z) sur l'axe d'une route dessinée, à moins de `maxD` m ; faux s'il n'y en a pas. */
  axisAt(x: number, z: number, nearY: number, maxD: number, out: { x: number; y: number; z: number }): boolean {
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
    let best = maxD;
    let found = false;
    for (const grid of this.tiles.values()) {
      const cell = grid.get(k);
      if (!cell) continue;
      for (const s of cell) {
        const dx = s.bx - s.ax;
        const dz = s.bz - s.az;
        const l2 = dx * dx + dz * dz;
        const t = l2 > 1e-9 ? Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / l2)) : 0;
        const d = Math.hypot(s.ax + t * dx - x, s.az + t * dz - z);
        const y = s.ay + t * (s.by - s.ay) + NETWORK_ROAD_LIFT;
        if (d >= best || Math.abs(y - nearY) > MAX_DY) continue;
        best = d;
        found = true;
        out.x = s.ax + t * dx;
        out.y = y;
        out.z = s.az + t * dz;
      }
    }
    return found;
  }

  private readonly hits: Hit[] = [];

  /**
   * Routes dessinées qui couvrent (x, z), un seul point par route (dans `hits`, renvoie leur nombre) : celui du segment
   * le plus proche. L'altitude suit les profils en travers du ruban, perpendiculaires à la tangente moyenne de chaque
   * sommet : elle est donc continue d'un segment au suivant. Avant, les deux segments d'un même coude étaient départagés
   * « au plus haut » : en montée, à côté de l'axe, voitures et vélos sautaient de 5 à 10 cm à chaque sommet du tracé.
   */
  private hitsAt(x: number, z: number, nearY: number): number {
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
    let n = 0;
    for (const grid of this.tiles.values()) {
      const cell = grid.get(k);
      if (!cell) continue;
      for (const s of cell) {
        const dx = s.bx - s.ax;
        const dz = s.bz - s.az;
        const l2 = dx * dx + dz * dz;
        const u = l2 > 1e-9 ? ((x - s.ax) * dx + (z - s.az) * dz) / l2 : 0;
        // au-delà du bout de la route : pas de chaussée (le ruban du réseau s'arrête au dernier point)
        if ((u < 0 && s.open0) || (u > 1 && s.open1)) continue;
        const c = Math.min(1, Math.max(0, u));
        const d = Math.hypot(s.ax + c * dx - x, s.az + c * dz - z);
        if (d > s.reach) continue;
        // Distances signées aux profils en travers des deux bouts.
        const da = ((x - s.ax) * s.tax + (z - s.az) * s.taz) / (Math.hypot(s.tax, s.taz) || 1);
        const db = ((s.bx - x) * s.tbx + (s.bz - z) * s.tbz) / (Math.hypot(s.tbx, s.tbz) || 1);
        const inside = da >= 0 && db >= 0;
        const t = da <= 0 ? 0 : db <= 0 ? 1 : da / (da + db);
        const y = s.ay + t * (s.by - s.ay) + NETWORK_ROAD_LIFT;
        if (Math.abs(y - nearY) > MAX_DY) continue;
        let h: Hit | undefined;
        for (let i = 0; i < n && !h; i++) if ((this.hits[i] as Hit).road === s.road) h = this.hits[i];
        if (!h) {
          h = this.hits[n] ??= { road: null, d: 0, y: 0, inside: false };
          n++;
        } else if (Math.abs(d - h.d) < 1e-6 ? h.inside || !inside : d > h.d) continue;
        // (à égale distance, à l'extérieur d'un coude : le segment dont les profils encadrent le point)
        h.road = s.road;
        h.d = d;
        h.y = y;
        h.inside = inside;
      }
    }
    return n;
  }
}

const key = (x: number, z: number): number => x * 1_000_003 + z;

/**
 * Surface de la chaussée du monde en cours (World la tient à jour ; null hors monde ouvert ou avec ?roadsnap=0).
 * Les coureurs du peloton, en ligne et fantômes, les cyclistes croisés et les voitures s'y posent comme le coureur.
 */
let current: RoadHeightField | null = null;
export function setCurrentRoadHeight(f: RoadHeightField | null): void {
  current = f;
}

export const currentRoadHeight = (): RoadHeightField | null => current;

/** Pose sur la chaussée : y de l'origine (au sol) et tangage (rad, > 0 : avant plus haut). */
export interface RoadPose {
  y: number;
  pitch: number;
}

/**
 * Pose un véhicule sur la chaussée dessinée, d'après ses points de contact à `front` m devant et `rear` m derrière
 * l'origine (x, z), le long de (fwdX, fwdZ) (sens de marche, unitaire). `nearY` et `pitch0` : altitude et tangage
 * du profil de l'itinéraire, gardés là où il n'y a pas de route dessinée. Renvoie false sans surface.
 */
export function roadPose(x: number, z: number, fwdX: number, fwdZ: number, nearY: number, pitch0: number, front: number, rear: number, out: RoadPose, field: RoadHeightField | null = current): boolean {
  out.y = nearY;
  out.pitch = pitch0;
  if (!field) return false;
  const slope = Math.tan(pitch0);
  const yF = field.surfaceAt(x + fwdX * front, z + fwdZ * front, nearY + slope * front);
  const yR = field.surfaceAt(x - fwdX * rear, z - fwdZ * rear, nearY - slope * rear);
  if (Number.isFinite(yF) && Number.isFinite(yR)) {
    out.y = yR + ((yF - yR) * rear) / (front + rear);
    out.pitch = Math.atan((yF - yR) / (front + rear));
  } else if (Number.isFinite(yF)) out.y = yF - slope * front;
  else if (Number.isFinite(yR)) out.y = yR + slope * rear;
  else return false;
  return true;
}

/** Points de contact des roues d'un vélo de route devant / derrière l'origine du coureur (m). */
export const BIKE_FRONT_M = 0.6;
export const BIKE_REAR_M = 0.417;
/** Voiture : demi-empattement moyen (m). */
export const CAR_AXLE_M = 1.3;
