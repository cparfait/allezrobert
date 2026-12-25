import { wgs84ToWorld, type WorldPlace } from '@allezrobert/shared';
import type { IslandPlace } from './islandDiscover.ts';

/**
 * Lieux à découvrir des vrais mondes (la médaille est celle des mondes Poly, islandDiscover.ts) : grands monuments et lieux
 * du cyclisme, puis les villes et villages traversés. Une seule liste de découvertes pour tous les mondes : Versailles
 * trouvée dans une zone l'est aussi dans la voisine.
 */
export const REAL_FOUND_KEY = 'ar.placesFound';

/** [identifiant, nom, latitude, longitude, rayon (m)] */
const LANDMARKS: ReadonlyArray<readonly [string, string, number, number, number]> = [
  ['tour-eiffel', 'La Tour Eiffel', 48.8584, 2.2945, 260],
  ['arc-de-triomphe', "L'Arc de Triomphe", 48.8738, 2.295, 180],
  ['sacre-coeur', 'Le Sacré-Cœur', 48.8867, 2.3431, 200],
  ['place-du-tertre', 'La place du Tertre', 48.8865, 2.3408, 90],
  ['moulin-rouge', 'Le Moulin Rouge', 48.8841, 2.3323, 110],
  ['notre-dame', 'Notre-Dame de Paris', 48.853, 2.3499, 200],
  ['louvre', 'Le Louvre', 48.8611, 2.3358, 260],
  ['concorde', 'La place de la Concorde', 48.8656, 2.3212, 180],
  ['invalides', 'Les Invalides', 48.855, 2.3125, 260],
  ['pantheon', 'Le Panthéon', 48.8462, 2.3464, 150],
  ['opera', "L'Opéra Garnier", 48.872, 2.3316, 150],
  ['bastille', 'La place de la Bastille', 48.8532, 2.3691, 150],
  ['republique', 'La place de la République', 48.8675, 2.3638, 150],
  ['nation', 'La place de la Nation', 48.8484, 2.3959, 180],
  ['vosges', 'La place des Vosges', 48.8555, 2.3656, 130],
  ['vendome', 'La place Vendôme', 48.8675, 2.3295, 120],
  ['hotel-de-ville', "L'Hôtel de Ville de Paris", 48.8564, 2.3525, 150],
  ['pompidou', 'Le Centre Pompidou', 48.8607, 2.3522, 150],
  ['pont-alexandre', 'Le pont Alexandre-III', 48.8639, 2.3136, 130],
  ['pont-neuf', 'Le Pont-Neuf', 48.857, 2.3414, 130],
  ['trocadero', 'Le Trocadéro', 48.8629, 2.2876, 180],
  ['luxembourg', 'Le jardin du Luxembourg', 48.8462, 2.3372, 330],
  ['montparnasse', 'La tour Montparnasse', 48.8421, 2.322, 180],
  ['buttes-chaumont', 'Les Buttes-Chaumont', 48.8809, 2.3828, 380],
  ['pere-lachaise', 'Le Père-Lachaise', 48.8614, 2.3933, 480],
  ['roland-garros', 'Roland-Garros', 48.847, 2.2492, 300],
  ['grande-arche', 'La Grande Arche de la Défense', 48.8926, 2.2361, 260],
  ['chateau-vincennes', 'Le château de Vincennes', 48.8426, 2.4358, 260],
  ['chateau-versailles', 'Le château de Versailles', 48.8049, 2.1204, 380],
  ['basilique-saint-denis', 'La basilique de Saint-Denis', 48.9354, 2.3598, 180],
  ['stade-de-france', 'Le Stade de France', 48.9245, 2.3601, 330],
  ['chateau-fontainebleau', 'Le château de Fontainebleau', 48.4021, 2.6998, 320],
  ['chateau-rambouillet', 'Le château de Rambouillet', 48.6466, 1.8183, 320],
  ['vaux-le-vicomte', 'Le château de Vaux-le-Vicomte', 48.5657, 2.7141, 450],
  ['velodrome-roubaix', 'Le vélodrome de Roubaix', 50.6787, 3.2052, 200],
  ['arenberg', "La trouée d'Arenberg", 50.399, 3.4125, 350],
  ['ventoux', 'Le sommet du mont Ventoux', 44.1741, 5.2786, 220],
  ['tourmalet', 'Le col du Tourmalet', 42.9083, 0.1453, 160],
  ['etretat', "La falaise d'Étretat", 49.7069, 0.1936, 450],
  ['puy-de-dome', 'Le Puy de Dôme', 45.7722, 2.9644, 350],
];

const RADIUS: Record<string, number> = { city: 600, town: 450, village: 300 };

interface Frame {
  originL93: { x: number; y: number };
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
}

/** Lieux du monde, monuments d'abord : la médaille d'un monument passe avant celle de sa ville. */
export function realPlaces({ originL93: o, bounds: b }: Frame, places: readonly WorldPlace[] = []): IslandPlace[] {
  const inside = (p: { x: number; z: number }) => p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ;
  const out: IslandPlace[] = [];
  for (const [id, name, lat, lon, r] of LANDMARKS) {
    const p = wgs84ToWorld(lon, lat, o);
    if (inside(p)) out.push({ id, name: { fr: name, en: name }, x: p.x, z: p.z, r });
  }
  for (const p of places) {
    const r = RADIUS[p.kind];
    if (!r || !inside(p)) continue;
    // Homonymes de deux régions distingués par leur place en France (à 5 km près).
    const id = `${p.name}@${Math.round((p.x + o.x) / 5000)}/${Math.round((o.y - p.z) / 5000)}`;
    out.push({ id, name: { fr: p.name, en: p.name }, x: p.x, z: p.z, r });
  }
  return out;
}
