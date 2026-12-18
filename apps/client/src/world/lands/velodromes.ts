/**
 * Les vélodromes du Val des Lanternes : la salle de la Verrière (250 m, bois) et le vélodrome du Lac, en plein air
 * (333,33 m, béton). Calcul pur : contour, dévers et hauteur de la piste, emprise interdite aux arbres et à l'herbe.
 * Le tracé des deux pistes a la même coupe (lignes noire, rouge et bleue aux mêmes places), seul le dévers change.
 */
import { inVerriere, isVerriereRoute, VERRIERE_RING, VERRIERE_ROUTE, VERRIERE_WORLD, verriereSurfaceAt } from './verriereTrack.ts';

export const TRACK_WORLD = VERRIERE_WORLD;
export const LAC_ROUTE = 'velodrome-du-lac';
export const LAC_RING = { x: -11100, z: 1370, half: 36, radius: (1000 / 3 - 144) / (2 * Math.PI) };
/** Plaine du bord du lac, parfaitement plate ici (5,6 m). */
export const LAC_FLOOR = 5.62;
export const LAC_INNER = -3.2;
export const LAC_OUTER = 4;
export const LAC_APRON = -5.8;
export const LAC_FENCE = -6.4;
/** Rectangle du site (tribunes, parking, entrée) autour du centre de la piste. */
export const LAC_SITE = { minX: -104, maxX: 104, minZ: -100, maxZ: 72 };

export interface TrackVenue {
  id: 'verriere' | 'lac';
  route: string;
  name: { fr: string; en: string };
  indoor: boolean;
  lapM: number;
  ring: { x: number; z: number; half: number; radius: number };
  /** Niveau du centre (m). */
  deck: number;
  /** Podium : place et cap (local +z = vers le public et la caméra). */
  podium: { x: number; z: number; yaw: number };
}

export const TRACK_VENUES: readonly TrackVenue[] = [
  { id: 'verriere', route: VERRIERE_ROUTE, name: { fr: 'Vélodrome de la Verrière', en: 'Glasshouse Velodrome' }, indoor: true, lapM: 250, ring: VERRIERE_RING, deck: 12.63, podium: { x: VERRIERE_RING.x + 33, z: VERRIERE_RING.z + 1.5, yaw: -Math.PI / 2 } },
  { id: 'lac', route: LAC_ROUTE, name: { fr: 'Vélodrome du Lac', en: 'Lakeside Velodrome' }, indoor: false, lapM: 1000 / 3, ring: LAC_RING, deck: LAC_FLOOR + 0.06, podium: { x: LAC_RING.x + 14, z: LAC_RING.z + 13, yaw: 0 } },
];

export function isLacRoute(id: string): boolean {
  return id === LAC_ROUTE || id.startsWith(LAC_ROUTE + '-depart-') || id.startsWith(LAC_ROUTE + '-inverse');
}

/** Itinéraire d'un vélodrome (n'importe lequel). */
export function isTrackRoute(id: string): boolean {
  return isVerriereRoute(id) || isLacRoute(id);
}

export function trackVenue(routeId: string): TrackVenue | null {
  return isVerriereRoute(routeId) ? TRACK_VENUES[0]! : isLacRoute(routeId) ? TRACK_VENUES[1]! : null;
}

export function lacOffset(x: number, z: number): number {
  return Math.hypot(Math.max(0, Math.abs(x - LAC_RING.x) - LAC_RING.half), z - LAC_RING.z) - LAC_RING.radius;
}

/** Dévers : 7° au milieu des lignes droites, 30° au cœur des virages. */
export function lacBank(x: number): number {
  const t = Math.max(0, Math.min(1, (Math.abs(x - LAC_RING.x) - LAC_RING.half + 12) / 24));
  return Math.tan(((7 + 23 * t * t * (3 - 2 * t)) * Math.PI) / 180);
}

export function lacHeight(x: number, offset: number): number {
  return LAC_FLOOR + 0.12 + Math.max(0, offset - LAC_INNER) * lacBank(x);
}

/** Contour à `offset` m de l'axe : mêmes indices d'un anneau à l'autre. */
export function lacContour(offset: number): Array<[number, number]> {
  const { x, z, half, radius } = LAC_RING;
  const r = radius + offset;
  const points: Array<[number, number]> = [];
  for (const side of [1, -1]) {
    for (let i = 0; i <= 72; i++) {
      const a = Math.PI / 2 - (Math.PI * i) / 72 + (side < 0 ? Math.PI : 0);
      points.push([x + side * half + r * Math.cos(a), z + r * Math.sin(a)]);
    }
    for (let i = 1; i < 36; i++) points.push([x + side * (half - 2 * i), z - side * r]);
  }
  points.push(points[0]!);
  return points;
}

/** Allée d'entrée, de la Rue des Ombles (z ≈ 1190) au parvis : centre (dx) et demi-largeur. */
export const LAC_AVENUE = { dx: -18, half: 10, minZ: -177 };

/** Emprise du vélodrome du Lac : ni arbre, ni herbe folle, ni barrière de pré. */
export function inLac(x: number, z: number): boolean {
  const dx = x - LAC_RING.x, dz = z - LAC_RING.z;
  return dx > LAC_SITE.minX && dx < LAC_SITE.maxX && dz > LAC_SITE.minZ && dz < LAC_SITE.maxZ
    || Math.abs(dx - LAC_AVENUE.dx) < LAC_AVENUE.half && dz > LAC_AVENUE.minZ && dz < LAC_SITE.minZ + 1;
}

/** Emprise d'un vélodrome, salle ou plein air. */
export function inVelodrome(x: number, z: number): boolean {
  return inVerriere(x, z) || inLac(x, z);
}

/** Hauteur de la piste sous les roues (NaN hors des pistes). */
export function velodromeSurfaceAt(x: number, z: number): number {
  const indoor = verriereSurfaceAt(x, z);
  if (!Number.isNaN(indoor)) return indoor;
  const offset = lacOffset(x, z);
  return offset >= LAC_APRON && offset <= LAC_OUTER ? lacHeight(x, offset) : Number.NaN;
}
