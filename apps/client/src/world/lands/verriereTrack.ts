export const VERRIERE_WORLD = 'val-des-lanternes';
export const VERRIERE_ROUTE = 'velodrome-de-la-verriere';
export const VERRIERE_RING = { x: -9900, z: 750, half: 27, radius: (250 - 108) / (2 * Math.PI) };
export const VERRIERE_FLOOR = 12.5;
export const VERRIERE_INNER = -3.2;
export const VERRIERE_OUTER = 4;
export const VERRIERE_APRON = -5.3;
/** Barrière autour du centre, en retrait de la côte bleue. */
export const VERRIERE_FENCE = -5.75;

export function isVerriereRoute(id: string): boolean {
  return id === VERRIERE_ROUTE || id.startsWith(VERRIERE_ROUTE + '-depart-') || id.startsWith(VERRIERE_ROUTE + '-inverse');
}

export function verriereOffset(x: number, z: number): number {
  const ring = VERRIERE_RING;
  return Math.hypot(Math.max(0, Math.abs(x - ring.x) - ring.half), z - ring.z) - ring.radius;
}

export function inVerriere(x: number, z: number): boolean {
  return verriereOffset(x, z) < 21;
}

/** Dévers transversal : 12° au milieu des lignes droites, 42° au cœur des virages. */
export function verriereBank(x: number): number {
  const { x: center, half } = VERRIERE_RING;
  const t = Math.max(0, Math.min(1, (Math.abs(x - center) - half + 8) / 17));
  return Math.tan((12 + 30 * t * t * (3 - 2 * t)) * Math.PI / 180);
}

/** Même profil pour le bois et le contact des roues. Le bord intérieur reste de niveau. */
export function verriereHeight(x: number, offset: number): number {
  return VERRIERE_FLOOR + 0.17 + Math.max(0, offset - VERRIERE_INNER) * verriereBank(x);
}

export function verriereSurfaceAt(x: number, z: number): number {
  const offset = verriereOffset(x, z);
  return offset >= VERRIERE_APRON && offset <= VERRIERE_OUTER ? verriereHeight(x, offset) : Number.NaN;
}

/**
 * Contour du vélodrome à `offset` m de la corde (bois, balustrade, gradins, mur) : 81 points par virage et 53 par
 * ligne droite, assortis d'un anneau à l'autre (le point j de chaque anneau est en face du point j des autres).
 */
export function verriereContour(offset: number): Array<[number, number]> {
  const { x, z, half, radius } = VERRIERE_RING;
  const r = radius + offset;
  const points: Array<[number, number]> = [];
  for (const side of [1, -1]) {
    for (let i = 0; i <= 80; i++) {
      const a = Math.PI / 2 - Math.PI * i / 80 + (side < 0 ? Math.PI : 0);
      points.push([x + side * half + r * Math.cos(a), z + r * Math.sin(a)]);
    }
    for (let i = 1; i < 54; i++) points.push([x + side * (half - i), z - side * r]);
  }
  points.push(points[0]!);
  return points;
}
