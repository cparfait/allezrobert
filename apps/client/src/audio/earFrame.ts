/**
 * Repère d'écoute des sons du décor, sans WebAudio (testé sous Node, voir test/earFrame.test.ts).
 *
 * L'écouteur Web Audio reste à l'origine, tourné vers −z (valeurs par défaut) ; chaque source reçoit sa position
 * dans le repère de la caméra active, recalculée à chaque image : x à droite, −z devant. On garde ainsi des nombres
 * petits (pas de coordonnées du monde à plusieurs kilomètres dans les AudioParam) et une source fixe (vache, église)
 * reste à sa place quand la caméra tourne ou avance pendant qu'elle sonne.
 *
 * Le cap est horizontal : une caméra qui plonge (drone, vue du dessus) ne fait pas monter les sons « au-dessus de la
 * tête » ; si elle regarde presque à la verticale, on garde le cap du coureur.
 */
export interface Ear {
  x: number;
  z: number;
  /** Direction horizontale du regard (unitaire). */
  fx: number;
  fz: number;
}

/**
 * Repère de l'écouteur : position et direction du regard de la caméra (repère du monde : x est, z sud), ou à défaut
 * le cap du coureur (`heading` = atan2(dirX, dirZ)).
 */
export function earFrom(x: number, z: number, lookX: number, lookZ: number, heading: number): Ear {
  const h = Math.hypot(lookX, lookZ);
  if (h > 0.2 && Number.isFinite(h)) return { x, z, fx: lookX / h, fz: lookZ / h };
  return { x, z, fx: Math.sin(heading), fz: Math.cos(heading) };
}

/**
 * Position d'un point du monde dans le repère de l'écouteur (PannerNode) : droite = (−fz, fx) dans le repère
 * x est / y haut / z sud (direct), devant = −z.
 */
export function toEar(ear: Ear, wx: number, wz: number, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
  const rx = wx - ear.x;
  const rz = wz - ear.z;
  out.x = rx * -ear.fz + rz * ear.fx;
  out.z = -(rx * ear.fx + rz * ear.fz);
  return out;
}

/** Indices des `max` valeurs les plus petites (sources les plus proches), dans l'ordre croissant. */
export function nearestIndices(dist: readonly number[], max: number): number[] {
  const idx: number[] = [];
  for (let i = 0; i < dist.length; i++) if (Number.isFinite(dist[i])) idx.push(i);
  idx.sort((a, b) => (dist[a] as number) - (dist[b] as number));
  return idx.slice(0, Math.max(0, max));
}
