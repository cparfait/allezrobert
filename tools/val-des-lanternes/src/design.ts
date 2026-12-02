/**
 * Le Val des Lanternes — conception (voir docs/VAL_DES_LANTERNES.md). Grande vallée alpine qui descend d'un glacier, à
 * l'est, jusqu'au Lac de Verre, à l'ouest ; deux vallées parallèles (val de la Sorne au nord, Val Clair au sud),
 * séparées d'elle par de hautes chaînes ; le Col des Lanternes franchit la chaîne du nord, le col de Clairval celle du
 * sud ; station de Pralune sur le versant sud. Repère : x vers l'est, z vers le sud, mètres, origine au centre du pays.
 * Le « niveau de la mer » (0 m) est celui du Lac de Verre. Tout est déterministe.
 */
import { chaikin, resample } from './geom.ts';
import { clamp, fbm, lerp, noise2, ridged, smoothstep } from './noise.ts';
import { VERRIERE_FLOOR, VERRIERE_RING } from '../../../apps/client/src/world/lands/verriereTrack.ts';

export type Vec2 = [number, number];

export const ISLAND = {
  id: 'val-des-lanternes',
  name: 'Le Val des Lanternes',
  minX: -19000,
  maxX: 19000,
  minZ: -13000,
  maxZ: 13000,
  tileSizeM: 1000,
};

// ── Rivage du Lac de Verre : le lac occupe l'ouest du pays ; ailleurs la terre déborde du cadre ──

/** Direction (rad) de Port-Verrier, au fond du lac, de Port-Sorne (rive nord) et de Port-Clair (rive sud). */
const VERRIER_ANG = 3.07;
export const SORNE_ANG = -2.4416;
export const CLAIR_ANG = 2.4416;

const angDiff = (a: number, b: number) => {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};
const norm = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Pas de strandflat ici (compatibilité avec le générateur commun). */
export function strandWeight(_ang: number): number {
  return 0;
}

// Le rivage ne dépend que de la direction : tables de 16 384 directions, interpolées.
const NA = 16384;
let radiusTab: Float64Array | null = null;
let cliffTab: Float64Array | null = null;
function tables(): void {
  radiusTab = new Float64Array(NA + 1);
  cliffTab = new Float64Array(NA + 1);
  for (let k = 0; k <= NA; k++) {
    const a = -Math.PI + (k / NA) * 2 * Math.PI;
    radiusTab[k] = coastRadiusExact(a);
    cliffTab[k] = cliffinessExact(a);
  }
}
function tab(t: Float64Array, ang: number): number {
  const f = ((norm(ang) + Math.PI) / (2 * Math.PI)) * NA;
  const k = Math.max(0, Math.min(NA - 1, Math.floor(f)));
  const u = f - k;
  return t[k]! * (1 - u) + t[k + 1]! * u;
}

/** Rayon du rivage (m) dans la direction `ang`. */
export function coastRadius(ang: number): number {
  if (!radiusTab) tables();
  return tab(radiusTab!, ang);
}

/** Falaises (0 … 1) dans la direction `ang`. */
export function cliffiness(ang: number): number {
  if (!cliffTab) tables();
  return tab(cliffTab!, ang);
}

/** Poids du lac (1 au fond du lac, 0 hors de son secteur). */
function lakeWeight(ang: number): number {
  return Math.exp(-((angDiff(ang, Math.PI) / 0.82) ** 16));
}

function coastRadiusExact(ang: number): number {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const calm = Math.max(...[VERRIER_ANG, SORNE_ANG, CLAIR_ANG].map((a) => Math.exp(-((angDiff(ang, a) / 0.05) ** 2))));
  // Fond du lac en arc régulier devant Port-Verrier ; anses et pointes ailleurs.
  const arc = Math.exp(-((angDiff(ang, VERRIER_ANG + 0.045) / 0.17) ** 4));
  const w = 1 + (0.045 * fbm(c * 3 + 5, s * 3 + 5, 3, 1) + 0.02 * noise2(c * 22, s * 22, 3) + 0.008 * noise2(c * 70 + 2, s * 70 - 1, 4)) * (1 - calm) * (1 - arc);
  const lake = 11800 * w;
  return lerp(34000, lake, lakeWeight(ang));
}

function cliffinessExact(ang: number): number {
  // Rives rocheuses où la montagne tombe dans le lac ; grèves basses devant les trois ports.
  const front = Math.exp(-((angDiff(ang, VERRIER_ANG + 0.045) / 0.16) ** 6));
  const calm = Math.max(front, ...[SORNE_ANG, CLAIR_ANG].map((a) => Math.exp(-((angDiff(ang, a) / 0.09) ** 2))));
  const cove = Math.max(0, noise2(Math.cos(ang) * 9, Math.sin(ang) * 9, 6));
  return smoothstep(0.25, 0.75, (0.85 - 0.45 * cove) * (1 - calm));
}

/** Distance au rivage du lac (m, comptée le long du rayon) : > 0 à terre, < 0 dans le lac. */
export function shoreDist(x: number, z: number): number {
  return coastRadius(Math.atan2(z, x)) - Math.hypot(x, z);
}

export function coast(x: number, z: number): number {
  return shoreDist(x, z) / 11000;
}

/** Point à `inset` m à l'intérieur des terres dans la direction `ang` (négatif : dans le lac). */
export function coastPoint(ang: number, inset: number): Vec2 {
  const r = coastRadius(ang) - inset;
  return [Math.cos(ang) * r, Math.sin(ang) * r];
}

/** Falaises (0 … 1) au point : celles du rivage dans cette direction. */
export function cliffAt(x: number, z: number): number {
  return cliffiness(Math.atan2(z, x));
}

/** Pas de fjords ici (compatibilité). */
export function fjordEdge(_x: number, _z: number): number {
  return 1e5;
}

// ── Grands traits du relief ──

/** Glacier des Lanternes : dôme de névés au fond de la vallée (est), d'où descend la langue du glacier. */
export const CAP = { x: 17200, z: -2600, rx: 2600, rz: 3200, top: 2150, rim: 1650 };

export function capE(x: number, z: number): number {
  const e = Math.hypot((x - CAP.x) / CAP.rx, (z - CAP.z) / CAP.rz);
  return e * (1 + 0.07 * fbm(x / 1400, z / 1400, 2, 33));
}

/** Langue du glacier : de la bordure des névés jusqu'au front, au-dessus de Pont-du-Glacier. */
export const GLACIER = { from: [15000, -2700] as Vec2, to: [13300, -2900] as Vec2, head: [12900, -2700] as Vec2, half: 230, top: 1500, low: 780 };

/**
 * Chaîne du nord autour du Col des Lanternes : Pic des Lanternes (`phare`, belvédère au bout de sa route) à l'ouest
 * du col, Mont Verrier (`mont`) à l'est.
 */
const P1: Vec2 = [1300, -5100];
const P2: Vec2 = [5700, -5300];
export const MASSIF = { phare: P1, mont: P2, h1: 430, h2: 900, spread: 2100 };

/** Pas de haut-plateau ici (compatibilité). */
export const PLATEAU = { x: 0, z: 0, rx: 1, rz: 1, h: 0 };
export function plateauE(_x: number, _z: number): number {
  return 99;
}

/** Circuit des Lanternes (boucle plate dans le fond de la vallée, départ devant les tribunes). */
export const ANNEAU = { cx: -5400, cz: 560, half: 560, radius: 215, level: 0, widthM: 8 };

/** Vélodrome de la Verrière : plate-forme aplanie près de Saint-Avel (le client y bâtit la piste). */
export const VERRIERE = { x: VERRIERE_RING.x, z: VERRIERE_RING.z, r0: 140, r1: 340, level: VERRIERE_FLOOR };

export interface Valley {
  id: string;
  pts: Vec2[];
  h: number[];
  w: number;
}

export interface Town {
  id: string;
  name: string;
  x: number;
  z: number;
  r: number;
  angle: number;
  size: 'ville' | 'bourg' | 'village' | 'hameau';
  seaside?: boolean;
  port?: boolean;
  level: number;
}

const town = (id: string, name: string, p: Vec2, r: number, angle: number, size: Town['size'], extra: Partial<Town> = {}): Town => ({ id, name, x: p[0], z: p[1], r, angle, size, level: 0, ...extra });

export const TOWNS: Town[] = [
  town('saint-avel', 'Saint-Avel', [-8200, 200], 620, 0.08, 'bourg'),
  town('port-verrier', 'Port-Verrier', coastPoint(VERRIER_ANG, 520), 900, 0, 'ville', { seaside: true, port: true }),
  town('ormeval', 'Ormeval', [-2700, 450], 400, 0.05, 'village'),
  town('les-lanternes', 'Les Lanternes', [2700, -250], 430, -0.12, 'village'),
  town('valcombe', 'Valcombe', [7400, -800], 380, -0.1, 'village'),
  town('pont-du-glacier', 'Pont-du-Glacier', [11500, -1750], 300, -0.3, 'hameau'),
  town('port-sorne', 'Port-Sorne', coastPoint(SORNE_ANG, 420), 380, SORNE_ANG + Math.PI / 2, 'village', { port: true }),
  town('sorne-dessus', 'Sorne-Dessus', [3300, -8750], 360, 0.05, 'village'),
  town('haut-sorne', 'Le Haut-Sorne', [7600, -9450], 260, -0.15, 'hameau'),
  town('clairval', 'Clairval', [-2600, 7900], 400, -0.05, 'village'),
  town('port-clair', 'Port-Clair', coastPoint(CLAIR_ANG, 360), 300, CLAIR_ANG + Math.PI / 2, 'hameau', { port: true }),
  town('pralune', 'Pralune', [700, 6150], 330, 0.5, 'village'),
];

/** Lieux remarquables hors des villages (générateur et décor du client). */
export const SPOTS = {
  refuge: [14900, -2250] as Vec2,
  bikePark: [1100, 6950] as Vec2,
  cycloCross: [-1300, -650] as Vec2,
  chapelle: [-500, -1150] as Vec2,
  belvedere: P1,
  moulin: [-5200, 8450] as Vec2,
  fromagerie: [9300, -1450] as Vec2,
  telecabine: [1150, 5700] as Vec2,
};

const T = (id: string): Vec2 => {
  const t = TOWNS.find((q) => q.id === id)!;
  return [t.x, t.z];
};

/** Le long du rivage, de la direction `a0` à `a1` (sans passer par l'est), à `inset` m de l'eau. */
function shoreLine(a0: number, a1: number, inset: number, n: number): Vec2[] {
  return Array.from({ length: n + 1 }, (_, k) => coastPoint(a0 + ((a1 - a0) * k) / n, inset));
}

export const VALLEYS: Valley[] = [
  // Vallée principale : du Lac de Verre (Port-Verrier) au front du glacier.
  { id: 'val-des-lanternes', pts: [T('port-verrier'), [-9200, 300], [-5600, 560], [-2200, 400], [1500, 0], [4600, -450], [7800, -850], [10500, -1500], [12600, -2200]], h: [4, 14, 34, 62, 110, 165, 250, 380, 540], w: 720 },
  // Val de la Sorne (nord) : du port de la rive nord au Haut-Sorne.
  { id: 'val-de-la-sorne', pts: [T('port-sorne'), [-6200, -8700], [-1800, -9100], [3300, -8750], [7600, -9450], [9800, -10100]], h: [4, 60, 150, 290, 420, 520], w: 480 },
  // Val Clair (sud) : du port de la rive sud à l'est du val.
  { id: 'val-clair', pts: [T('port-clair'), [-6000, 8300], [-2600, 7900], [1500, 8800], [5200, 9500]], h: [4, 55, 115, 220, 360], w: 450 },
  // Col de Clairval : d'Ormeval (vallée principale) à Clairval, par un pas bas.
  { id: 'col-de-clairval', pts: [[-2900, 1000], [-3500, 2500], [-3900, 4100], [-3500, 5900], [-2700, 7500]], h: [60, 175, 300, 200, 112], w: 300 },
  // Vallon de Pralune : de Clairval à la station, en lacets larges sur le versant.
  { id: 'vallon-de-pralune', pts: [[-2300, 7450], [-1500, 6950], [-500, 6600], [700, 6150]], h: [125, 190, 285, 390], w: 520 },
  // Embouchure de la vallée : fond large devant Port-Verrier.
  { id: 'embouchure', pts: [[-12300, 350], [-10800, 330], [-9300, 300]], h: [3, 8, 14], w: 1350 },
  // Vallon du glacier : de Pont-du-Glacier au refuge, au bord des névés.
  { id: 'vallon-du-glacier', pts: [[11800, -1500], [12900, -900], [14000, -1250], [14700, -1900], [14900, -2250]], h: [470, 565, 665, 770, 830], w: 420 },
  // Vallons du Col des Lanternes : pente régulière des deux versants jusqu'à la selle.
  { id: 'vallon-des-lanternes', pts: [[2900, -1300], [3100, -2600], [3300, -3900], [3420, -5000]], h: [190, 370, 560, 760], w: 650 },
  { id: 'vallon-de-la-sorne', pts: [[3700, -8700], [3600, -7600], [3500, -6400], [3440, -5350]], h: [310, 460, 620, 760], w: 600 },
  // Rives du lac : de Port-Verrier à Port-Sorne (nord) et à Port-Clair (sud).
  { id: 'rive-nord-du-lac', pts: [T('port-verrier'), ...shoreLine(VERRIER_ANG + 0.08, SORNE_ANG + 2 * Math.PI - 0.06, 300, 8), T('port-sorne')], h: [4, 5, 6, 6, 7, 7, 7, 6, 6, 5, 4], w: 160 },
  { id: 'rive-sud-du-lac', pts: [T('port-verrier'), ...shoreLine(VERRIER_ANG - 0.07, CLAIR_ANG + 0.06, 300, 6), T('port-clair')], h: [4, 5, 6, 6, 6, 6, 5, 5, 4], w: 160 },
];

// ── Rivières ──

export interface River {
  id: string;
  name: string;
  pts: Vec2[];
  w0: number;
  w1: number;
  v0: number;
  v1: number;
}

export const RIVERS: River[] = [
  // La Lanterne : du front du glacier au Lac de Verre, au sud du fond de la vallée.
  { id: 'la-lanterne', name: 'La Lanterne', pts: [[12900, -2600], [10600, -1250], [7800, -550], [4600, -150], [1500, 300], [-2200, 750], [-5600, 1250], [-8800, 1050], [-10300, 2400], [-11000, 3200], coastPoint(VERRIER_ANG - 0.27, -400)], w0: 4, w1: 20, v0: 140, v1: 420 },
  // La Sorne : du Haut-Sorne au lac, rive nord.
  { id: 'la-sorne', name: 'La Sorne', pts: [[9600, -9800], [7500, -9150], [3300, -9100], [-1800, -8850], [-6200, -8450], coastPoint(SORNE_ANG - 0.04, -400)], w0: 3, w1: 14, v0: 120, v1: 340 },
  // Le Clairet : du fond du Val Clair au lac, rive sud.
  { id: 'le-clairet', name: 'Le Clairet', pts: [[5000, 9200], [1500, 9100], [-2600, 8250], [-6000, 8600], coastPoint(CLAIR_ANG + 0.04, -400)], w0: 3, w1: 12, v0: 120, v1: 320 },
];

// ── Lacs de montagne ──

export interface Lake {
  id: string;
  name?: string;
  kind: 'lake' | 'pond';
  x: number;
  z: number;
  rx: number;
  rz: number;
  rot: number;
  level: number;
  depth: number;
}

export const LAKES: Lake[] = [
  { id: 'lac-des-lanternes', name: 'Lac des Lanternes', kind: 'lake', x: 2000, z: -6700, rx: 260, rz: 150, rot: 0.3, level: NaN, depth: 7 },
  { id: 'lac-bleu', name: 'Lac Bleu', kind: 'lake', x: 2500, z: 5000, rx: 200, rz: 120, rot: 0.9, level: NaN, depth: 6 },
  { id: 'lac-du-verrier', name: 'Lac du Verrier', kind: 'pond', x: 7300, z: -4300, rx: 150, rz: 95, rot: 1.4, level: NaN, depth: 4 },
  { id: 'lac-noir', name: 'Lac Noir', kind: 'pond', x: -6400, z: -4700, rx: 170, rz: 110, rot: 0.2, level: NaN, depth: 5 },
  { id: 'lac-de-la-dent', name: 'Lac de la Dent', kind: 'pond', x: -1500, z: 4300, rx: 150, rz: 90, rot: 2.1, level: NaN, depth: 4 },
  { id: 'etang-du-moulin', name: 'Étang du Moulin', kind: 'pond', x: -6600, z: 7350, rx: 140, rz: 80, rot: 0.1, level: NaN, depth: 2 },
];

// ── Ports ──

export interface Harbour {
  id: string;
  name: string;
  x: number;
  z: number;
  dir: number;
  halfLen: number;
  halfWid: number;
  reach?: number;
}

function harbourAt(id: string, name: string, ang: number, halfLen: number, halfWid: number): Harbour {
  const [x, z] = coastPoint(ang, halfLen * 0.55);
  return { id, name, x, z, dir: ang, halfLen, halfWid };
}

export const HARBOURS: Harbour[] = [
  harbourAt('port-verrier', 'Port de Port-Verrier', VERRIER_ANG - 0.1, 220, 90),
  harbourAt('port-sorne', 'Port de Port-Sorne', SORNE_ANG + 0.03, 120, 55),
  harbourAt('port-clair', 'Port de Port-Clair', CLAIR_ANG - 0.03, 100, 45),
];

// ── Relief ──

const gauss = (x: number, z: number, cx: number, cz: number, sx: number, sz: number) => Math.exp(-(((x - cx) / sx) ** 2 + ((z - cz) / sz) ** 2));

const RELIEF = { mountains: 1, ...(JSON.parse(process.env.ISLAND_RELIEF ?? '{}') as Record<string, number>) };

/** Étendue des versants d'une vallée (en demi-largeurs du fond) avant le relief de montagne. */
const SIDE_K = 4.2;

interface ValleyLine {
  v: Valley;
  pts: Vec2[];
  h: number[];
  box: [number, number, number, number];
}
let valleyLines: ValleyLine[] | null = null;
function vlines(): ValleyLine[] {
  if (valleyLines) return valleyLines;
  valleyLines = VALLEYS.map((v) => {
    const s = [0];
    for (let i = 1; i < v.pts.length; i++) s.push(s[i - 1]! + Math.hypot(v.pts[i]![0] - v.pts[i - 1]![0], v.pts[i]![1] - v.pts[i - 1]![1]));
    const pts = resample(chaikin(v.pts, 3), 25);
    const h: number[] = [];
    const total = accTotal(pts) || 1;
    let acc = 0;
    pts.forEach((p, i) => {
      if (i) acc += Math.hypot(p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1]);
      const f = (acc / total) * s[s.length - 1]!;
      let k = 0;
      while (k + 2 < s.length && s[k + 1]! < f) k++;
      const t = clamp((f - s[k]!) / (s[k + 1]! - s[k]! || 1), 0, 1);
      h.push(lerp(v.h[k]!, v.h[k + 1]!, t));
    });
    const xs = pts.map((p) => p[0]);
    const zs = pts.map((p) => p[1]);
    const m = v.w * (SIDE_K + 0.4);
    return { v, pts, h, box: [Math.min(...xs) - m, Math.min(...zs) - m, Math.max(...xs) + m, Math.max(...zs) + m] as [number, number, number, number] };
  });
  return valleyLines;
}
function accTotal(pts: Vec2[]): number {
  let a = 0;
  for (let i = 1; i < pts.length; i++) a += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  return a;
}

/** Fond de vallée le plus proche : distance (m), altitude du fond, demi-largeur. */
export function valleyAt(x: number, z: number): { d: number; h: number; w: number } | null {
  let best: { d: number; h: number; w: number } | null = null;
  for (const L of vlines()) {
    if (x < L.box[0] || z < L.box[1] || x > L.box[2] || z > L.box[3]) continue;
    const P = L.pts;
    for (let i = 0; i + 1 < P.length; i++) {
      const [ax, az] = P[i]!;
      const [bx, bz] = P[i + 1]!;
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (!best || d / L.v.w < best.d / best.w) best = { d, h: lerp(L.h[i]!, L.h[i + 1]!, t), w: L.v.w };
    }
  }
  return best;
}

// Vallées tamponnées une fois sur une grille de 20 m : distance relative au fond (d / w, ≤ 9) et altitude du fond.
const VC = 20;
let vgrid: { n: number; m: number; k: Float32Array; h: Float32Array } | null = null;
function valleyGrid() {
  if (vgrid) return vgrid;
  const n = Math.ceil((ISLAND.maxX - ISLAND.minX) / VC) + 1;
  const m = Math.ceil((ISLAND.maxZ - ISLAND.minZ) / VC) + 1;
  const k = new Float32Array(n * m).fill(9);
  const h = new Float32Array(n * m);
  for (const L of vlines()) {
    const P = L.pts;
    const R = L.v.w * (SIDE_K + 0.4);
    for (let s = 0; s + 1 < P.length; s++) {
      const [ax, az] = P[s]!;
      const [bx, bz] = P[s + 1]!;
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz || 1;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - R - ISLAND.minX) / VC));
      const i1 = Math.min(n - 1, Math.ceil((Math.max(ax, bx) + R - ISLAND.minX) / VC));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - R - ISLAND.minZ) / VC));
      const j1 = Math.min(m - 1, Math.ceil((Math.max(az, bz) + R - ISLAND.minZ) / VC));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const x = ISLAND.minX + i * VC;
          const z = ISLAND.minZ + j * VC;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
          const q = Math.hypot(x - ax - dx * t, z - az - dz * t) / L.v.w;
          const o = j * n + i;
          if (q < k[o]!) {
            k[o] = q;
            h[o] = lerp(L.h[s]!, L.h[s + 1]!, t);
          }
        }
    }
  }
  vgrid = { n, m, k, h };
  return vgrid;
}
function valleyCached(x: number, z: number): { k: number; h: number } {
  const g = valleyGrid();
  const fx = (x - ISLAND.minX) / VC;
  const fz = (z - ISLAND.minZ) / VC;
  if (fx < 0 || fz < 0 || fx >= g.n - 1 || fz >= g.m - 1) return { k: 9, h: 0 };
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const u = fx - i;
  const w = fz - j;
  const o = j * g.n + i;
  const L = (a: Float32Array) => (a[o]! * (1 - u) + a[o + 1]! * u) * (1 - w) + (a[o + g.n]! * (1 - u) + a[o + g.n + 1]! * u) * w;
  return { k: L(g.k), h: L(g.h) };
}

/** Montagne (0 … 1) : hors des fonds de vallée, des rives et des villes. */
export function mountainous(x: number, z: number): number {
  const d = shoreDist(x, z);
  const v = valleyCached(x, z);
  return smoothstep(150, 1200, d) * smoothstep(1.4, 3.2, v.k);
}

/** Îles du lac (centre, rayon, sommet). */
export const ISLES: Array<{ name: string; x: number; z: number; r: number; h: number }> = [
  { name: 'Île aux Lanternes', x: -15200, z: 1600, r: 620, h: 28 },
];

function isles(x: number, z: number): number {
  let best = -99;
  for (const I of ISLES) {
    const d = Math.hypot(x - I.x, z - I.z) * (1 + 0.18 * fbm(x / 700, z / 700, 2, 95));
    if (d > I.r * 1.3) continue;
    const t = Math.max(0, 1 - d / I.r);
    best = Math.max(best, I.h * t ** 1.3 * (0.75 + 0.5 * ridged(x / 600, z / 600, 3, 96)) - 6 + 6 * t);
  }
  return best;
}

/** Relief naturel sans les rivières, lacs, ports ni plateaux aplanis. */
function natural(x: number, z: number): number {
  const ang = Math.atan2(z, x);
  const d = shoreDist(x, z);
  const cliff = cliffAt(x, z);
  // Lac : fond qui plonge doucement devant les grèves, vite au pied des parois.
  if (d < 0) {
    const sea = Math.max(-45, 0.25 + d * lerp(0.02, 0.16, cliff));
    return Math.max(sea, isles(x, z));
  }
  const beach = 0.25 + Math.min(d, 160) * 0.012 + 12 * smoothstep(160, 1800, d);
  const wall = 0.25 + 60 * smoothstep(4, 70, d) + 40 * smoothstep(70, 1500, d);
  let h = beach + (wall - beach) * cliff * (1 - smoothstep(1500, 4000, d)) * lakeWeight(ang);
  // Montagnes : crêtes et combes (bruit en crêtes), plus hautes vers les bords du pays (chaînes frontières). Devant
  // Port-Verrier, elles ne se relèvent qu'à 400 m du rivage (front de lac bas).
  const frontW = Math.exp(-((angDiff(ang, VERRIER_ANG + 0.045) / 0.22) ** 6));
  const fade = lerp(smoothstep(40, 900, d), smoothstep(400, 2800, d), frontW);
  const rim = Math.min(1, smoothstep(9500, 12800, Math.abs(z)) + smoothstep(14500, 18800, x));
  const env = 1050 + 380 * fbm(x / 7000, z / 7000, 2, 11) + 650 * rim;
  // Versants des routes de montagne (Col des Lanternes des deux côtés, route du Pic) : réguliers.
  const even = Math.max(gauss(x, z, 3300, -2900, 1500, 1500), gauss(x, z, 3600, -7000, 1300, 1100), gauss(x, z, 1900, -3700, 900, 900));
  const rough = lerp(0.55 + 0.72 * (ridged(x / 2600, z / 2600, 4, 81) - 0.45) + 0.12 * fbm(x / 650, z / 650, 2, 82), 0.78, 0.8 * even);
  h += fade * RELIEF.mountains * env * rough;
  // Chaîne du nord : Pic des Lanternes et Mont Verrier, Col des Lanternes entre les deux.
  const M = MASSIF;
  const cone = (px: number, pz: number, H: number) => H * Math.exp(-((Math.hypot(x - px, z - pz) / M.spread) ** 1.7));
  const massif = (cone(M.phare[0], M.phare[1], M.h1) ** 8 + cone(M.mont[0], M.mont[1], M.h2) ** 8) ** (1 / 8);
  if (massif > 0.05) h += fade * (massif + (1 - even) * massif * 0.1 * (ridged(x / 1600, z / 1600, 3, 31) - 0.45));
  // Selle du col, large et creusée : la route y arrive en pente régulière.
  h -= fade * 100 * gauss(x, z, 3450, -5150, 950, 1500);
  // Névés du glacier.
  const ce = capE(x, z);
  if (ce < 1.4) {
    const dome = CAP.rim + (CAP.top - CAP.rim) * Math.sqrt(Math.max(0, 1 - Math.min(1, ce) ** 2));
    h = lerp(h, Math.max(h, dome), 1 - smoothstep(0.95, 1.4, ce));
  }
  // Langue du glacier : auge en U de la bordure des névés jusqu'au front.
  {
    const G = GLACIER;
    const [ax, az] = G.from;
    const [bx, bz] = G.head;
    const dx = bx - ax;
    const dz = bz - az;
    const t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
    if (t > -0.15 && t < 1.1) {
      const tc = Math.max(0, Math.min(1, t));
      const dist = Math.hypot(x - ax - dx * tc, z - az - dz * tc);
      if (dist < G.half * 2.8) {
        const floor = G.low + (G.top - G.low) * (1 - tc) ** 1.3 + (dist / G.half) ** 2 * 45;
        const edge = smoothstep(G.half * 1.3, G.half * 2.8, dist) + (1 - smoothstep(-0.15, 0.05, t));
        h = lerp(Math.min(h, floor), h, Math.min(1, edge));
      }
    }
  }
  // Vallées : fond régulier, versants qui remontent jusqu'au relief (jamais au-dessus de lui).
  const v = valleyCached(x, z);
  if (v.k < SIDE_K) {
    const floor = v.h + Math.max(0, v.k - 0.35) * 40 + 3 * fbm(x / 300, z / 300, 2, 25);
    // Près de l'axe, le fond est remblayé s'il le faut (creux du relief sous une route de vallon).
    const base = lerp(Math.max(Math.min(h, floor), v.h), Math.min(h, floor), smoothstep(0.9, 1.3, v.k));
    h = lerp(base, h, smoothstep(1, SIDE_K, v.k));
  }
  // Villes du bord du lac : arrière-pays en pente douce sur 1,4 km.
  for (const t of COAST_TOWNS) {
    const dt = Math.hypot(x - t.x, z - t.z);
    if (dt < 1800) h = lerp(Math.min(h, 6 + dt * 0.05), h, smoothstep(700, 1800, dt));
  }
  return h;
}
const COAST_TOWNS = TOWNS.filter((t) => t.seaside || t.port);

// Vallées des rivières : distance au lit, altitude du lit et largeurs, sur une grille de 20 m.
interface RiverGrid {
  n: number;
  m: number;
  cell: number;
  x0: number;
  z0: number;
  dist: Float32Array;
  bed: Float32Array;
  chan: Float32Array;
  width: Float32Array;
}
let valley: RiverGrid | null = null;

export interface RiverBed {
  river: River;
  pts: Vec2[];
  bed: number[];
  chan: number[];
  width: number[];
}
let beds: RiverBed[] | null = null;

export function riverBeds(): RiverBed[] {
  if (beds) return beds;
  beds = RIVERS.map((river) => {
    const base = resample(chaikin(river.pts, 4), 10);
    const pts: Vec2[] = base.map(([x, z], i) => {
      const a = base[Math.max(0, i - 1)]!;
      const b2 = base[Math.min(base.length - 1, i + 1)]!;
      const dx = b2[0] - a[0];
      const dz = b2[1] - a[1];
      const l = Math.hypot(dx, dz) || 1;
      const t = i / (base.length - 1);
      const off = (25 + 70 * t) * noise2(i / 45, 0.5, 71) * Math.min(1, i / 30, (base.length - 1 - i) / 30);
      return [x - (dz / l) * off, z + (dx / l) * off];
    });
    const n = pts.length;
    const raw = pts.map(([x, z]) => natural(x, z) - 2.5);
    const bed = raw.slice();
    for (let i = 1; i < n; i++) bed[i] = Math.min(bed[i]!, bed[i - 1]! - 0.015);
    const mouth = pts.findIndex(([x, z]) => shoreDist(x, z) < 0);
    const end = mouth < 0 ? n - 1 : mouth;
    for (let i = 0; i < n; i++) {
      const t = smoothstep(Math.max(0, end - 150), end, i);
      bed[i] = Math.max(-1.5, lerp(bed[i]!, Math.min(bed[i]!, -0.6), t));
    }
    const sm = bed.map((_, i) => {
      let s = 0;
      let c = 0;
      for (let j = Math.max(0, i - 20); j <= Math.min(n - 1, i + 20); j++) {
        s += bed[j]!;
        c++;
      }
      return s / c;
    });
    for (let i = 1; i < n; i++) sm[i] = Math.min(sm[i]!, sm[i - 1]! - 0.01);
    const chan = pts.map((_, i) => lerp(river.w0, river.w1, i / (n - 1)) / 2);
    const width = pts.map((_, i) => lerp(river.v0, river.v1, i / (n - 1)));
    return { river, pts, bed: sm, chan, width };
  });
  return beds;
}

function getValley(): RiverGrid {
  if (valley) return valley;
  const cell = 20;
  const x0 = ISLAND.minX;
  const z0 = ISLAND.minZ;
  const n = Math.ceil((ISLAND.maxX - x0) / cell) + 1;
  const m = Math.ceil((ISLAND.maxZ - z0) / cell) + 1;
  const dist = new Float32Array(n * m).fill(1e9);
  const bed = new Float32Array(n * m);
  const chan = new Float32Array(n * m);
  const width = new Float32Array(n * m);
  for (const b of riverBeds()) {
    for (let k = 0; k < b.pts.length; k++) {
      const [px, pz] = b.pts[k]!;
      const W = b.width[k]! + 40;
      const i0 = Math.max(0, Math.floor((px - W - x0) / cell));
      const i1 = Math.min(n - 1, Math.ceil((px + W - x0) / cell));
      const j0 = Math.max(0, Math.floor((pz - W - z0) / cell));
      const j1 = Math.min(m - 1, Math.ceil((pz + W - z0) / cell));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const dd = Math.hypot(x0 + i * cell - px, z0 + j * cell - pz);
          const o = j * n + i;
          if (dd < dist[o]!) {
            dist[o] = dd;
            bed[o] = b.bed[k]!;
            chan[o] = b.chan[k]!;
            width[o] = b.width[k]!;
          }
        }
    }
  }
  valley = { n, m, cell, x0, z0, dist, bed, chan, width };
  return valley;
}

function riverAt(x: number, z: number): { dist: number; bed: number; chan: number; width: number } | null {
  const v = getValley();
  const fx = (x - v.x0) / v.cell;
  const fz = (z - v.z0) / v.cell;
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= v.n - 1 || j >= v.m - 1) return null;
  const o = j * v.n + i;
  const u = fx - i;
  const w = fz - j;
  const lerp4 = (a: Float32Array) => (a[o]! * (1 - u) + a[o + 1]! * u) * (1 - w) + (a[o + v.n]! * (1 - u) + a[o + v.n + 1]! * u) * w;
  const dist = lerp4(v.dist);
  if (dist > 1e8 || v.dist[o]! > 1e8 || v.dist[o + 1]! > 1e8 || v.dist[o + v.n]! > 1e8 || v.dist[o + v.n + 1]! > 1e8) {
    const d0 = v.dist[o]!;
    if (d0 > 1e8) return null;
    return { dist: d0, bed: v.bed[o]!, chan: v.chan[o]!, width: v.width[o]! };
  }
  return { dist, bed: lerp4(v.bed), chan: lerp4(v.chan), width: lerp4(v.width) };
}

/** Plateaux aplanis : Circuit, vélodrome et villes (niveau pris au relief naturel du centre). */
interface Flat {
  x: number;
  z: number;
  dist: (x: number, z: number) => number;
  r0: number;
  r1: number;
  level: number;
}
let flats: Flat[] | null = null;

function anneauDist(x: number, z: number): number {
  const dx = Math.max(0, Math.abs(x - ANNEAU.cx) - ANNEAU.half);
  return Math.hypot(dx, z - ANNEAU.cz);
}

function getFlats(): Flat[] {
  if (flats) return flats;
  const carved = (x: number, z: number) => carve(natural(x, z), x, z);
  ANNEAU.level = Math.round(carved(ANNEAU.cx, ANNEAU.cz) * 2) / 2;
  flats = [
    { x: ANNEAU.cx, z: ANNEAU.cz, dist: anneauDist, r0: ANNEAU.radius + 120, r1: ANNEAU.radius + 520, level: ANNEAU.level },
    { x: VERRIERE.x, z: VERRIERE.z, dist: (x, z) => Math.hypot(x - VERRIERE.x, z - VERRIERE.z), r0: VERRIERE.r0, r1: VERRIERE.r1, level: VERRIERE.level },
  ];
  for (const t of TOWNS) {
    let s = 0;
    let c = 0;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      s += carved(t.x + Math.cos(a) * t.r * 0.5, t.z + Math.sin(a) * t.r * 0.5);
      c++;
    }
    t.level = Math.max(t.seaside || t.port ? 3.5 : 2, (s / c + carved(t.x, t.z)) / 2);
    flats.push({ x: t.x, z: t.z, dist: (x, z) => Math.hypot(x - t.x, z - t.z), r0: t.r * (t.seaside ? 1.0 : 0.55), r1: t.r * (t.seaside ? 1.6 : 1.4) + (t.seaside ? 0 : 260), level: t.level });
  }
  return flats;
}

/** Rivières creusées dans un relief. */
function carve(h0: number, x: number, z: number): number {
  let h = h0;
  const v = riverAt(x, z);
  if (v && v.dist < v.width) {
    const t = smoothstep(v.chan + 2, v.width, v.dist);
    if (h > v.bed) h = v.bed + (h - v.bed) * t;
    if (v.dist < v.chan + 2) h = Math.min(h, v.bed - 1.2 * (1 - smoothstep(v.chan * 0.6, v.chan + 2, v.dist)));
  }
  return h;
}

function lakeLevels(): void {
  for (const l of LAKES) {
    if (!Number.isNaN(l.level)) continue;
    let lo = Infinity;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const [px, pz] = lakeEdge(l, a, 1.2);
      lo = Math.min(lo, preLake(px, pz));
    }
    l.level = Math.round((lo - 0.6) * 10) / 10;
  }
}

function lakeEdge(l: Lake, a: number, s: number): Vec2 {
  const ex = Math.cos(a) * l.rx * s;
  const ez = Math.sin(a) * l.rz * s;
  return [l.x + ex * Math.cos(l.rot) - ez * Math.sin(l.rot), l.z + ex * Math.sin(l.rot) + ez * Math.cos(l.rot)];
}

export function lakeE(l: Lake, x: number, z: number): number {
  const dx = x - l.x;
  const dz = z - l.z;
  const u = dx * Math.cos(l.rot) + dz * Math.sin(l.rot);
  const w = -dx * Math.sin(l.rot) + dz * Math.cos(l.rot);
  return Math.hypot(u / l.rx, w / l.rz);
}

function preLake(x: number, z: number): number {
  let h = carve(natural(x, z), x, z);
  const shore = smoothstep(150, 330, shoreDist(x, z));
  for (const f of getFlats()) {
    if (Math.abs(x - f.x) > f.r1 + 600 || Math.abs(z - f.z) > f.r1 + 600) continue;
    const t = (1 - smoothstep(f.r0, f.r1, f.dist(x, z))) * shore;
    if (t > 0) h = lerp(h, f.level, t);
  }
  return h;
}

let lakesReady = false;

/** Altitude du terrain (avant arasement sous les routes). */
export function terrain(x: number, z: number): number {
  if (!lakesReady) {
    lakesReady = true;
    lakeLevels();
  }
  let h = preLake(x, z);
  for (const l of LAKES) {
    if (Math.abs(x - l.x) > l.rx * 1.7 + l.rz * 1.7 || Math.abs(z - l.z) > l.rx * 1.7 + l.rz * 1.7) continue;
    const e = lakeE(l, x, z);
    if (e >= 1.6) continue;
    if (e < 1) h = Math.min(h, l.level - l.depth * (1 - e * e) - 0.2);
    else h = h >= l.level + 0.3 ? lerp(l.level + 0.3, h, smoothstep(1, 1.6, e)) : lerp(l.level + 0.3, h, smoothstep(1.2, 1.6, e));
  }
  for (const p of HARBOURS) {
    const dx = x - p.x;
    const dz = z - p.z;
    if (Math.abs(dx) > 800 || Math.abs(dz) > 800) continue;
    const u = dx * Math.cos(p.dir) + dz * Math.sin(p.dir);
    const w = -dx * Math.sin(p.dir) + dz * Math.cos(p.dir);
    const out = Math.max(Math.abs(w) - p.halfWid, -u - p.halfLen, 0);
    if (Math.abs(w) < p.halfWid && u > -p.halfLen && u < p.halfLen + (p.reach ?? 300)) h = Math.min(h, -3);
    else if (out < 30 && u < p.halfLen + 40) h = Math.max(2.5, Math.min(h, 2.5));
    else if (out < 90 && u < p.halfLen + 40) h = lerp(2.5, h, smoothstep(30, 90, out));
  }
  return h;
}

// ── Le Circuit ──

export function anneauLoop(step = 4): Vec2[] {
  const { cx, cz, half, radius } = ANNEAU;
  const pts: Vec2[] = [];
  const straight = Math.round((2 * half) / step);
  const arc = Math.round((Math.PI * radius) / step);
  for (let i = 0; i < straight; i++) {
    const t = i / straight;
    pts.push([cx - half + 2 * half * t, cz - radius - 18 * Math.sin(Math.PI * t)]);
  }
  for (let i = 0; i < arc; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / arc;
    pts.push([cx + half + radius * Math.cos(a), cz + radius * Math.sin(a)]);
  }
  for (let i = 0; i < straight; i++) {
    const t = i / straight;
    pts.push([cx + half - 2 * half * t, cz + radius + 10 * Math.sin(Math.PI * t)]);
  }
  for (let i = 0; i < arc; i++) {
    const a = Math.PI / 2 + (Math.PI * i) / arc;
    pts.push([cx - half + radius * Math.cos(a), cz + radius * Math.sin(a)]);
  }
  return pts;
}

export function inRiver(x: number, z: number, margin = 0): boolean {
  const v = riverAt(x, z);
  return !!v && v.dist < v.chan + margin;
}

export function inLake(x: number, z: number, margin = 1): boolean {
  return LAKES.some((l) => lakeE(l, x, z) < margin);
}

/** Point sur la glace (névés ou langue du glacier), élargi de `margin` m. */
export function inGlacier(x: number, z: number, margin = 0): boolean {
  if (capE(x, z) < 1 + margin / 2500) return true;
  const [ax, az] = GLACIER.from;
  const [bx, bz] = GLACIER.to;
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t) < GLACIER.half * (1 - 0.35 * t) + margin;
}

export function inHarbour(x: number, z: number, margin = 0): boolean {
  return HARBOURS.some((p) => {
    const dx = x - p.x;
    const dz = z - p.z;
    const u = dx * Math.cos(p.dir) + dz * Math.sin(p.dir);
    const w = -dx * Math.sin(p.dir) + dz * Math.cos(p.dir);
    return Math.abs(w) < p.halfWid + margin && u > -p.halfLen - margin && u < p.halfLen + (p.reach ?? 1e9) + margin;
  });
}

export { clamp };

/** Mise au point : étapes du relief en un point. */
export function terrainSteps(x: number, z: number) {
  const n = natural(x, z);
  const c = carve(n, x, z);
  return { natural: n, carved: c, preLake: preLake(x, z), final: terrain(x, z), flats: getFlats().map((f) => ({ x: Math.round(f.x), z: Math.round(f.z), level: f.level, d: Math.round(f.dist(x, z)), r0: f.r0, r1: f.r1 })).filter((f) => f.d < f.r1 + 100) };
}
