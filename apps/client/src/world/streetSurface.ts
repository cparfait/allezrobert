import { ClipType, EndType, FillRule, JoinType, PolyTree64, area as signedArea, booleanOp, booleanOpWithPolyTree, inflatePaths, simplifyPaths, type Path64 as Path, type Paths64 as Paths, type PolyPath64 } from 'clipper2-ts';
import { CURB_W, builtCells, isBuiltUp } from './sidewalks.ts';

/**
 * Rues de ville fusionnées. Chaque voie OSM reste dessinée par son ruban (même tracé, même largeur, même marquage) ;
 * ce module calcule ce qui manque entre les rubans, à partir de leur réunion en plan :
 * - la chaussée des carrefours : angles arrondis, fentes et trous minuscules bouchés (`asphalt`) ;
 * - les trottoirs que les profils d'une seule rue ne savent pas faire : angles de rue, rues étroites, pointes et
 *   îlots entre deux chaussées (`walk`).
 * Les trottoirs dessinés le long d'une rue (sidewalks.ts) sont donnés en entrée et gardés tels quels. Calcul par
 * cases (CELL_M). Pur : ni DOM ni three.js (exécuté dans un Web Worker, streetWorker.ts) ; le
 * maillage est fait par streetMesh.ts.
 */

/** Côté d'une case et marge lue autour (m) : la marge dépasse la portée des fermetures, d'où un raccord exact. */
export const CELL_M = 200;
const MARGIN_M = 18;
/** Rayons d'arrondi des angles, du plus large au plus serré (m). */
const RADII = [3.5, 2, 1];
/** Un angle n'est arrondi au rayon R que s'il prend moins de ceci × R² : 0,21 à 90°, 0,68 à 60° ; un îlot en prend bien plus. */
const FILL_SHARE = 0.7;
/** Fente entre deux chaussées bouchée d'office (demi-largeur, m), et trou bouché en dessous de cette surface (m²). */
const SLIT_M = 0.35;
const HOLE_M2 = 2;
/** Distance au plus entre la bordure et un mur (m), pour un trottoir calculé ici ; largeur devant un angle ouvert. */
const REACH_M = 7;
const OPEN_M = 2.2;
/** Rayon autour d'un carrefour où l'on raccorde deux trottoirs sans mur (m). */
const CORNER_M = 12;
/** Bas-côté d'un ruban que le shader découpe pour laisser voir le sol (m). */
const SHOULDER_M = 0.46;
/** Demi-largeur minimale d'un trottoir (m) : plus étroit, il n'est pas dessiné. */
const MIN_HALF_M = 0.35;
/** Creux entouré de trottoirs dallé d'office, et plus petit trottoir sans voisin (m²). */
const POCKET_M2 = 200;
const ALONE_M2 = 6;

/** Écart toléré entre un arc et ses cordes (m) : un angle de 3,5 m de rayon en quatre ou cinq côtés. */
const ARC_TOL_M = 0.06;
/** Le même pour les zones de recherche, qui ne sont jamais dessinées. */
const ROUGH_M = 0.4;
/** Écart toléré en simplifiant un contour (m). */
const TIDY_M = 0.015;

/** Unités par mètre : coordonnées entières en millimètres. */
export const S = 1000;

/** Polygone à trous (coordonnées en millimètres). */
export interface ExPolygon {
  outer: Path;
  holes: Paths;
}

/** Bande de chaussée : bords gauche et droit (x, y, z par profil). */
export interface Band {
  left: readonly number[];
  right: readonly number[];
  /** Demi-chaussée et demi-ruban (bas-côté compris) : les bords sont à `o` de l'axe. */
  half: number;
  o: number;
  /** street : fusionnée, avec trottoirs ; road : fusionnée, sans trottoir calculé ; other : seulement évitée. */
  role: 'street' | 'road' | 'other';
  /** Revêtement (roadInfo.z) repris par la chaussée de carrefour. */
  surface: number;
  /** Pont : jamais recouvert par une rue qui passe dessous ou à côté. */
  bridge?: boolean;
  /** Par profil, comme les sommets du ruban : abscisse, marquage à gauche et à droite, lampadaires. */
  along?: readonly number[];
  marks?: readonly number[];
  lamp?: ArrayLike<number>;
}

/** Croisement de deux revêtements : la rue `band` repasse, entière, au-dessus des rues `under`. */
export interface Crossing {
  band: number;
  under: number[];
  area: ExPolygon[];
}

export interface StreetInput {
  x0: number;
  z0: number;
  size: number;
  bands: readonly Band[];
  buildings: ReadonlyArray<{ pts: ArrayLike<number> }>;
  /** Trottoirs dessinés le long des rues : contours fermés x, z. */
  walks: ReadonlyArray<readonly number[]>;
  /** Les mêmes avant d'être raccourcis aux carrefours : ce qui en manque est dessiné ici, autour de l'arrondi. */
  wanted: ReadonlyArray<readonly number[]>;
  /** Carrefours (x, z). */
  junctions: ReadonlyArray<readonly [number, number]>;
}

export interface CellSurface {
  /** Chaussée à ajouter (sous les rubans), et rue dont elle prend le revêtement (−1 : la plus proche). */
  asphalt: ExPolygon[];
  asphaltOf: number[];
  /** Trottoir à ajouter : bordure de pierre, puis dalle. */
  curb: ExPolygon[];
  slab: ExPolygon[];
  /** Croisements de revêtements différents. */
  over: Crossing[];
  /** Emprises utiles aux contrôles de bord : chaussée arrondie, trottoirs existants, bâtiments. */
  road: Paths;
  walks: Paths;
  buildings: Paths;
}

const toPath = (p: ArrayLike<number>): Path => {
  const out: Path = [];
  for (let i = 0; i + 1 < p.length; i += 2) out.push({ x: Math.round((p[i] as number) * S), y: Math.round((p[i + 1] as number) * S) });
  // même sens pour tous : la réunion « non nulle » additionne au lieu d'annuler
  return signedArea(out) < 0 ? out.reverse() : out;
};

/** Contour sans ses points alignés à TIDY_M près : les profils tous les 3 m d'une rue droite ne coûtent rien. */
const tidy = (p: Paths): Paths => simplifyPaths(p, TIDY_M * S);
const union = (a: Paths, b: Paths = []): Paths => booleanOp(ClipType.Union, b.length ? [...a, ...b] : a, null, FillRule.NonZero);
const minus = (a: Paths, b: Paths): Paths => (a.length && b.length ? booleanOp(ClipType.Difference, a, b, FillRule.NonZero) : a);
const inter = (a: Paths, b: Paths): Paths => (a.length && b.length ? booleanOp(ClipType.Intersection, a, b, FillRule.NonZero) : []);
const grow = (a: Paths, m: number, join = JoinType.Round, tol = ARC_TOL_M): Paths => (a.length ? inflatePaths(a, m * S, join, EndType.Polygon, 2, tol * S) : a);
const close = (a: Paths, r: number) => grow(grow(a, r), -r);
const open = (a: Paths, r: number) => grow(grow(a, -r), r);
function polygons(a: Paths): ExPolygon[] {
  if (!a.length) return [];
  const t = new PolyTree64();
  booleanOpWithPolyTree(ClipType.Union, a, null, t, FillRule.NonZero);
  const out: ExPolygon[] = [];
  const walk = (outer: PolyPath64) => {
    const holes: Paths = [];
    for (let i = 0; i < outer.count; i++) {
      const h = outer.child(i);
      holes.push(h.poly as Path);
      for (let j = 0; j < h.count; j++) walk(h.child(j));
    }
    out.push({ outer: outer.poly as Path, holes });
  };
  for (let i = 0; i < t.count; i++) walk(t.child(i));
  return out;
}
const toOuter = (p: Path): Path => (signedArea(p) < 0 ? p.slice().reverse() : p);
const areaOf = (p: Path) => Math.abs(signedArea(p)) / (S * S);
const area = (e: ExPolygon) => areaOf(e.outer) - e.holes.reduce((s, h) => s + areaOf(h), 0);
export const flat = (e: ExPolygon[]): Paths => e.flatMap((p) => [p.outer, ...p.holes]);

/**
 * Contours d'une bande à `h` de l'axe (`o` : bande entière), un par passage dans la case. Un contour qui se replie
 * (épingle) reste juste : la réunion « non nulle » le remplit. Coupé tous les RUN profils, où une boucle s'annulerait.
 */
const RUN = 24;
function bandRuns(b: Band, h: number, hit: (x0: number, z0: number, x1: number, z1: number) => boolean): Paths {
  const out: Paths = [];
  const k = 0.5 - h / (2 * b.o);
  const L = b.left;
  const R = b.right;
  let l: number[] = [];
  let r: number[] = [];
  const flush = () => {
    if (l.length >= 4) {
      const p = l.slice();
      for (let i = r.length - 2; i >= 0; i -= 2) p.push(r[i] as number, r[i + 1] as number);
      out.push(toPath(p));
    }
    l = [];
    r = [];
  };
  const add = (i: number) => {
    const dx = (R[i] as number) - (L[i] as number);
    const dz = (R[i + 2] as number) - (L[i + 2] as number);
    l.push((L[i] as number) + dx * k, (L[i + 2] as number) + dz * k);
    r.push((R[i] as number) - dx * k, (R[i + 2] as number) - dz * k);
  };
  for (let i = 0; i + 5 < L.length; i += 3) {
    const xs = [L[i], R[i], L[i + 3], R[i + 3]] as number[];
    const zs = [L[i + 2], R[i + 2], L[i + 5], R[i + 5]] as number[];
    if (!hit(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs))) {
      flush();
      continue;
    }
    if (!l.length) add(i);
    add(i + 3);
    if (l.length >= RUN * 2) flush();
  }
  flush();
  return tidy(out);
}

/**
 * Chaussée réunie, angles arrondis. Le comblement d'un angle est gardé s'il est petit devant R² ; un îlot, un
 * terre-plein ou une pointe très aiguë en demanderait bien plus : on réessaie plus serré, et ils restent.
 */
export function roundedRoad(road: Paths): Paths {
  let base = close(union(road), SLIT_M);
  for (const R of RADII) {
    const fill = polygons(minus(close(base, R), base)).filter((p) => area(p) <= FILL_SHARE * R * R);
    // (chevauchement d'un millimètre, sinon la réunion garde une fente entre l'angle et la chaussée)
    if (fill.length) base = union(base, grow(flat(fill), 0.002, JoinType.Miter));
  }
  return flat(
    polygons(base).map((p) => ({ outer: p.outer, holes: p.holes.filter((h) => areaOf(h) >= HOLE_M2) })),
  );
}

/** Famille de revêtement : enrobé, terre, pavés, planches. */
const family = (b: Band) => Math.floor(b.surface);
const EPS_M = 0.02;

/** Point (x, z) à moins de `h` de l'axe d'une bande ? */
function onBand(b: Band, x: number, z: number, h: number): boolean {
  for (let i = 0; i + 5 < b.left.length; i += 3) {
    const ax = ((b.left[i] as number) + (b.right[i] as number)) / 2;
    const az = ((b.left[i + 2] as number) + (b.right[i + 2] as number)) / 2;
    const dx = ((b.left[i + 3] as number) + (b.right[i + 3] as number)) / 2 - ax;
    const dz = ((b.left[i + 5] as number) + (b.right[i + 5] as number)) / 2 - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(ax + dx * t - x, az + dz * t - z) < h) return true;
  }
  return false;
}

/** Une des deux rues s'arrête-t-elle sur l'autre (carrefour en T) ? */
function endsOn(a: Band, b: Band): boolean {
  const n = a.left.length - 3;
  return [0, n].some((i) => onBand(b, ((a.left[i] as number) + (a.right[i] as number)) / 2, ((a.left[i + 2] as number) + (a.right[i + 2] as number)) / 2, b.half + 0.3));
}

/** Rue qui garde son revêtement au croisement : jamais un chemin de terre, puis celle qui traverse, puis la plus large. */
function wins(a: Band, b: Band, ia: number, ib: number): boolean {
  if ((a.role === 'other') !== (b.role === 'other')) return b.role === 'other';
  const ea = endsOn(a, b);
  if (ea !== endsOn(b, a)) return !ea;
  if (a.half !== b.half) return a.half > b.half;
  if (family(a) !== family(b)) return family(a) < family(b);
  return ia < ib;
}

/**
 * Au croisement de deux rues de revêtements différents (ou pavées, dont les rangs se contrarient), les deux rubans se
 * traversaient selon la pente : limite en dents de scie. Une seule des deux y est redessinée, entière, par-dessus.
 */
function crossings(list: ReadonlyArray<readonly [number, Band]>, runs: (b: Band, h: number) => Paths, cell: Paths): Crossing[] {
  const items = list.filter(([, b]) => !b.bridge).map(([i, b]) => {
    const p = runs(b, b.half + 0.1);
    const xs = p.flatMap((q) => q.map((v) => v.x));
    const zs = p.flatMap((q) => q.map((v) => v.y));
    return { i, b, p, box: xs.length ? [xs.reduce((u, v) => Math.min(u, v)), zs.reduce((u, v) => Math.min(u, v)), xs.reduce((u, v) => Math.max(u, v)), zs.reduce((u, v) => Math.max(u, v))] as const : null };
  });
  const under = new Map<number, number[]>();
  const above = new Map<number, number[]>();
  const put = (m: Map<number, number[]>, k: number, v: number) => m.set(k, [...(m.get(k) ?? []), v]);
  const beats = (a: number, b: number) => {
    put(under, a, b);
    put(above, b, a);
  };
  const ties: Array<[number, number]> = [];
  items.forEach((u, a) => {
    for (let c = a + 1; c < items.length; c++) {
      const v = items[c] as typeof u;
      if (!u.box || !v.box || u.box[0] > v.box[2] || v.box[0] > u.box[2] || u.box[1] > v.box[3] || v.box[1] > u.box[3]) continue;
      if (family(u.b) === family(v.b) && family(u.b) !== 2) continue;
      if (!inter(u.p, v.p).length) continue;
      if (u.b.role === v.b.role && endsOn(u.b, v.b) && endsOn(v.b, u.b)) ties.push([a, c]);
      else if (wins(u.b, v.b, u.i, v.i)) beats(a, c);
      else beats(c, a);
    }
  });
  // Deux rues qui finissent sur une troisième : celle qui a le même revêtement qu'elle la prolonge.
  for (const [a, c] of ties) {
    const [u, v] = [items[a] as (typeof items)[number], items[c] as (typeof items)[number]];
    const through = (above.get(a) ?? []).concat(above.get(c) ?? []).map((k) => family((items[k] as typeof u).b));
    const [fu, fv] = [through.includes(family(u.b)), through.includes(family(v.b))];
    if (fu !== fv ? fu : wins(u.b, v.b, u.i, v.i)) beats(a, c);
    else beats(c, a);
  }
  const out: Crossing[] = [];
  for (const [a, list] of under) {
    const me = items[a] as (typeof items)[number];
    if (me.b.role === 'other') continue;
    const all = (l: readonly number[]) => union(l.flatMap((k) => (items[k] as (typeof items)[number]).p));
    const zone = minus(inter(union(me.p), grow(all(list), 0.65, JoinType.Miter)), all(above.get(a) ?? []));
    const area = polygons(inter(tidy(zone), cell)).filter((e) => areaOf(e.outer) > EPS_M);
    if (area.length) out.push({ band: me.i, under: list.map((k) => (items[k] as (typeof items)[number]).i), area });
  }
  return out;
}

/** Surfaces à ajouter dans la case dont le coin est (cx, cz), ou null s'il n'y a pas de rue de ville. */
function cellSurface(s: StreetInput, urban: (x: number, z: number) => boolean, cx: number, cz: number): CellSurface | null {
  const x1 = Math.min(cx + CELL_M, s.x0 + s.size);
  const z1 = Math.min(cz + CELL_M, s.z0 + s.size);
  const hit = (ax: number, az: number, bx: number, bz: number) => bx > cx - MARGIN_M && ax < x1 + MARGIN_M && bz > cz - MARGIN_M && az < z1 + MARGIN_M;
  const hitPts = (p: ArrayLike<number>) => {
    let ax = Infinity;
    let az = Infinity;
    let bx = -Infinity;
    let bz = -Infinity;
    for (let i = 0; i + 1 < p.length; i += 2) {
      ax = Math.min(ax, p[i] as number);
      bx = Math.max(bx, p[i] as number);
      az = Math.min(az, p[i + 1] as number);
      bz = Math.max(bz, p[i + 1] as number);
    }
    return hit(ax, az, bx, bz);
  };
  const full: Paths = [];
  const inner: Paths = [];
  const street: Paths = [];
  const others: Paths = [];
  const near: Array<[number, Band]> = [];
  for (const [i, b] of s.bands.entries()) {
    if (b.role === 'other') {
      const q = bandRuns(b, b.half + 0.1, hit);
      others.push(...q);
      if (q.length) near.push([i, b]);
      continue;
    }
    const q = bandRuns(b, b.o, hit);
    if (!q.length) continue;
    near.push([i, b]);
    full.push(...q);
    inner.push(...bandRuns(b, b.half - 0.05, hit));
    if (b.role === 'street') street.push(...q);
  }
  const cell: Paths = [toPath([cx, cz, x1, cz, x1, z1, cx, z1])];
  const over = crossings(near, (b, h) => bandRuns(b, h, hit), cell);
  if (!street.length) return over.length ? { asphalt: [], asphaltOf: [], curb: [], slab: [], over, road: [], walks: [], buildings: [] } : null;
  const buildings = tidy(union(s.buildings.filter((b) => b.pts.length >= 6 && hitPts(b.pts)).map((b) => toPath(b.pts))));
  const walks = union(tidy(s.walks.filter((w) => w.length >= 6 && hitPts(w)).map((w) => toPath(w))));
  const wanted = union(tidy(s.wanted.filter((w) => w.length >= 6 && hitPts(w)).map((w) => toPath(w))));

  const roadAll = tidy(union(full));
  const road = tidy(minus(roundedRoad(roadAll), minus(buildings, roadAll)));
  // Chaussée ajoutée : les angles, débordant un peu sous les rubans voisins (leur bas-côté y est découpé).
  const added = minus(road, roadAll);

  // Trottoirs : ce qui sépare une rue d'un mur ou d'une autre chaussée proche (rues étroites, angles bâtis, îlots)…
  const reach = grow(union(street), REACH_M, JoinType.Round, ROUGH_M);
  const solid = union(road, buildings);
  let want = inter(tidy(close(solid, REACH_M / 2)), reach);
  // … et le raccord des trottoirs autour d'un carrefour sans mur.
  const nodes = s.junctions.filter(([x, z]) => hit(x - CORNER_M, z - CORNER_M, x + CORNER_M, z + CORNER_M));
  const blocked = union(solid, others);
  const discs = union(nodes.map(([x, z]) => toPath(Array.from({ length: 24 }, (_, i) => (i % 2 ? z + Math.sin(((i - 1) * Math.PI) / 12) * CORNER_M : x + Math.cos((i * Math.PI) / 12) * CORNER_M)))));
  if (nodes.length && wanted.length) {
    const ring = polygons(minus(inter(grow(road, OPEN_M), discs), blocked));
    const touch = grow(wanted, 0.05);
    want = union(want, flat(ring.filter((p) => inter(flat([p]), touch).length > 0)));
  }
  let walk = open(minus(union(want, wanted), blocked), MIN_HALF_M);
  // Petite place entourée de rues et de trottoirs, pointe trop fine entre deux rues : dallées, pas un bout de terre au
  // milieu du carrefour.
  const at = (p: { x: number; y: number }) => p.x * 1e7 + p.y;
  const rim = new Set(walk.flatMap((p) => p.map(at)));
  const pockets = polygons(union(blocked, walk)).flatMap((p) => p.holes.filter((h) => areaOf(h) <= POCKET_M2 && (areaOf(h) <= ALONE_M2 || h.some((q) => rim.has(at(q))))).map(toOuter));
  if (pockets.length) walk = union(walk, grow(pockets, 0.005, JoinType.Miter));
  // (recouvrement d'un centimètre avec les trottoirs des rues, sinon un filet de sol au joint)
  // Seulement ce qui borde une rue, en ville (une cour ou une ruelle isolée derrière les murs n'en est pas).
  const kerbSide = grow(road, 0.05);
  const wantedNear = grow(wanted, 0.05);
  const extra = flat(
    polygons(open(minus(walk, grow(walks, -0.01, JoinType.Miter)), 0.03)).filter((p) => {
      if (area(p) < 0.15) return false;
      const m = p.outer[0] as { x: number; y: number };
      // (petit morceau qui ne prolonge aucun trottoir : entrée de cour, recoin)
      if (area(p) < ALONE_M2 && !inter(flat([p]), wantedNear).length) return false;
      return urban(m.x / S, m.y / S) && inter(flat([p]), kerbSide).length > 0;
    }),
  );
  const mine = inter(tidy(extra), cell);
  // Enrobé ajouté : les angles, et le bas-côté des rubans aux carrefours, que le shader découpe. Le long d'un terrain
  // libre, il s'arrête comme eux un peu avant le bord, sinon une marche.
  // (Fissures d'un arrondi à l'autre refermées d'abord : chacune y ferait une encoche.)
  const firm = grow(grow(union(solid, walk), 0.06, JoinType.Miter), -SHOULDER_M - 0.06, JoinType.Miter);
  const patch = inter(inter(union(inter(grow(open(added, 0.02), 0.9), road), inter(road, union(discs, grow(extra, 1.2, JoinType.Miter)))), firm), road);
  let rest = inter(minus(patch, union(inner)), cell);
  const asphalt: ExPolygon[] = [];
  const asphaltOf: number[] = [];
  const lay = (p: Paths, band: number) => {
    for (const e of polygons(p))
      if (area(e) > 0.02) {
        asphalt.push(e);
        asphaltOf.push(band);
      }
  };
  // Une rue qui débouche sur une autre garde son revêtement dans l'évasement de ses angles.
  for (const k of new Set(over.flatMap((o) => o.under))) {
    const b = s.bands[k] as Band;
    if (b.role === 'other' || !rest.length) continue;
    const mouth = grow(union(bandRuns(b, b.o, hit)), RADII[0] as number, JoinType.Miter);
    // (seulement du côté où elle arrive, pas sur l'autre rive de la rue qui passe)
    const across = over.filter((o) => o.under.includes(k)).flatMap((o) => bandRuns(s.bands[o.band] as Band, (s.bands[o.band] as Band).o, hit));
    const own = grow(minus(union(bandRuns(b, b.o, hit)), union(across)), 0.05);
    const mine = flat(polygons(inter(rest, mouth)).filter((e) => inter(flat([e]), own).length > 0));
    lay(mine, k);
    rest = minus(rest, mine);
  }
  lay(rest, -1);
  const stone = grow(union(road, others), CURB_W);
  return { asphalt, asphaltOf, curb: polygons(inter(mine, stone)), slab: polygons(minus(mine, stone)), over, road: union(road, others), walks, buildings };
}

/** Toutes les cases d'une tuile qui ont quelque chose à ajouter, par clé `colonne,ligne`. */
export function* streetCells(s: StreetInput): Generator<[string, CellSurface]> {
  const built = builtCells(s.buildings);
  const urban = (x: number, z: number) => isBuiltUp(built, x, z);
  for (let i = 0; i * CELL_M < s.size; i++)
    for (let j = 0; j * CELL_M < s.size; j++) {
      const c = cellSurface(s, urban, s.x0 + i * CELL_M, s.z0 + j * CELL_M);
      if (c) yield [`${i},${j}`, c];
    }
}
