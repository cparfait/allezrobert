export const VERRIERE_WORLD = 'val-des-lanternes';
export const VERRIERE_ROUTE = 'velodrome-de-la-verriere';
export const VERRIERE_RING = { x: -9900, z: 750, half: 27, radius: (250 - 108) / (2 * Math.PI) };
export const VERRIERE_FLOOR = 12.5;
export const VERRIERE_INNER = -3.2;
export const VERRIERE_OUTER = 4;
export const VERRIERE_APRON = -5.3;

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
