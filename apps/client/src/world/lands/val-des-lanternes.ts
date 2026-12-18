/**
 * Le Val des Lanternes (mode Poly) : données du monde pour le client (généré par tools/val-des-lanternes, voir
 * docs/VAL_DES_LANTERNES.md). Grande vallée alpine du Lac de Verre au glacier, val de la Sorne au nord, Val Clair au
 * sud, Col des Lanternes bordé de lanternes, station de Pralune, vélodrome de la Verrière près de Saint-Avel.
 */
import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three/webgpu';
import { box, part, template } from '../lowPolyKit.ts';
import type { Site, SiteContext } from '../polySites.ts';
import type { PolyGround, PolyLand } from './types.ts';
import { VERRIERE_RING as velodrome } from './verriereTrack.ts';
import { inVelodrome, LAC_RING as lac, LAC_ROUTE } from './velodromes.ts';
import { buildLac } from './lacVelodrome.ts';
import { buildVerriere } from './verriere.ts';

const white = new Color(0xffffff);
const block = (x: number, y: number, z: number, colour: string) => template([part(box(x, y, z), colour)]);
const lanternPaint = new MeshBasicMaterial({
  vertexColors: true, transparent: true, opacity: 0.63, blending: AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
});

/** Grand-Rue de Saint-Avel (rue principale du générateur : centre, direction, demi-longueur décorée). */
const SAINT_AVEL = { x: -8200, z: 200, angle: 0.08, half: 420 };

/** Guirlandes de lanternes en travers de la Grand-Rue de Saint-Avel, tous les 31 m. */
function* village(c: SiteContext): Generator<void> {
  const mast = block(0.14, 5.9, 0.14, '#4d564c');
  const colours = ['#d98c45', '#336866', '#a44846', '#f4dbae'].map((value) => new Color(value));
  const ux = Math.cos(SAINT_AVEL.angle);
  const uz = Math.sin(SAINT_AVEL.angle);
  for (let s = -SAINT_AVEL.half, k = 0; s <= SAINT_AVEL.half; s += 31, k++) {
    const cx = SAINT_AVEL.x + ux * s;
    const cz = SAINT_AVEL.z + uz * s;
    const y = c.probe.heightAt(cx, cz);
    // Mâts de part et d'autre de la rue (à 6 m de l'axe), guirlande de dix lanternes entre les deux.
    for (const side of [-1, 1]) c.mesh.put(mast, cx - uz * 6 * side, y + 2.81, cz + ux * 6 * side, 0, 1, 1, 1, white);
    for (let i = 0; i < 10; i++) {
      const t = -5.5 + 1.1 * i;
      const x = cx - uz * t;
      const z = cz + ux * t;
      const h = y + 5.65 - Math.sin((Math.PI * i) / 9) * 0.52;
      const colour = colours[(i + k) % colours.length]!;
      const mx = x - uz * 0.29 - ux * 0.17;
      const mz = z + ux * 0.29 - uz * 0.17;
      c.mesh.tri(x, h, z, x - uz * 0.58, h, z + ux * 0.58, mx, h - 0.49, mz, colour);
      c.mesh.tri(x - uz * 0.58, h, z + ux * 0.58, x, h, z, mx, h - 0.49, mz, colour);
    }
    yield;
  }
}

/**
 * Montée sud du Col des Lanternes, un point tous les 60 m (x, z, direction de la route en rad), relevé sur le
 * générateur (tools/val-des-lanternes/src/lanterns.ts, à relancer si le col change).
 */
const COL_LANTERNS: ReadonlyArray<readonly [number, number, number]> = [
  [2666, -594, -1.64], [2663, -656, -1.4], [2673, -715, -1.4], [2688, -775, -1.13], [2743, -795, 0], [2805, -794, 0], [2865, -794, 0], [2927, -794, 0],
  [2989, -794, 0], [3049, -804, -0.12], [3110, -811, -0.48], [3123, -869, -1.5], [3128, -928, -1.5], [3133, -990, -1.5], [3137, -1050, -1.5], [3111, -1101, -2.51],
  [3089, -1155, -1.51], [3093, -1215, -1.51], [3094, -1277, -2], [3049, -1318, -2.54], [2998, -1353, -2.54], [2946, -1387, -2.59], [2895, -1419, -2.59], [2843, -1452, -2.59],
  [2792, -1487, -2.49], [2743, -1525, -2.49], [2693, -1562, -2.84], [2633, -1577, -2.89], [2575, -1592, -2.89], [2515, -1608, -2.89], [2455, -1623, -2.89], [2412, -1654, -1.28],
  [2452, -1699, -0.75], [2499, -1740, -0.64], [2549, -1776, -0.64], [2599, -1813, -0.64], [2646, -1853, -0.76], [2690, -1895, -0.76], [2738, -1934, -0.68], [2789, -1967, -0.3],
  [2848, -1985, -0.3], [2906, -2003, -0.3], [2965, -2021, -0.3], [3024, -2039, -0.3], [3084, -2057, -0.3], [3143, -2075, -0.3], [3200, -2092, -0.3], [3261, -2106, 0.05],
  [3321, -2103, 0.05], [3339, -2144, -2.14], [3305, -2196, -2.14], [3271, -2248, -2.2], [3220, -2283, -2.55], [3169, -2317, -2.55], [3117, -2352, -2.55], [3066, -2387, -2.52],
  [3018, -2422, -2.52], [2967, -2458, -2.52], [2918, -2493, -2.52], [2867, -2528, -2.6], [2810, -2550, -2.89], [2750, -2566, -2.89], [2690, -2582, -2.84], [2633, -2600, -2.84],
  [2581, -2627, -1.61], [2622, -2670, -0.61], [2671, -2705, -0.61], [2722, -2740, -0.61], [2773, -2776, -0.67], [2819, -2814, -0.69], [2865, -2852, -0.69], [2916, -2888, -0.54],
  [2975, -2905, -0.27], [3035, -2921, -0.27], [3093, -2937, -0.27], [3153, -2953, -0.27], [3211, -2969, -0.27], [3271, -2985, -0.22], [3331, -2998, -0.22], [3392, -3011, -0.12],
  [3454, -3012, -0.01], [3500, -3034, -1.6], [3467, -3085, -2.25], [3428, -3133, -2.25], [3381, -3173, -2.55], [3332, -3207, -2.55], [3282, -3240, -2.55], [3230, -3275, -2.55],
  [3179, -3309, -2.57], [3128, -3341, -2.57], [3077, -3373, -2.57], [3025, -3407, -2.57], [2969, -3433, -2.84], [2910, -3451, -2.84], [2851, -3470, -2.76], [2794, -3493, -2.76],
  [2737, -3518, -2.24], [2768, -3567, -0.7], [2816, -3605, -0.64], [2866, -3642, -0.64], [2916, -3679, -0.64], [2966, -3716, -0.64], [3019, -3747, -0.51], [3076, -3771, -0.27],
  [3134, -3787, -0.27], [3193, -3807, -0.34], [3251, -3828, -0.34], [3310, -3847, -0.29], [3369, -3865, -0.29], [3429, -3882, -0.21], [3490, -3895, -0.21], [3551, -3905, -0.12],
  [3610, -3913, -0.12], [3657, -3937, -1.75], [3620, -3985, -2.34], [3579, -4028, -2.34], [3531, -4067, -2.66], [3476, -4095, -2.75], [3420, -4118, -2.75], [3366, -4147, -2.63],
  [3311, -4176, -2.69], [3255, -4203, -2.69], [3199, -4230, -2.69], [3143, -4255, -2.72], [3088, -4279, -2.72], [3031, -4305, -2.72], [2977, -4335, -2.61], [2930, -4373, -2.11],
  [2951, -4429, -0.95], [2987, -4479, -0.95], [3022, -4528, -0.95], [3058, -4578, -0.95], [3093, -4627, -0.95], [3129, -4677, -0.95], [3164, -4728, -1.22], [3167, -4789, -1.3],
  [3174, -4849, -1.19], [3181, -4909, -1], [3230, -4948, -0.66], [3279, -4985, -0.66], [3328, -5023, -0.66], [3375, -5060, -0.66], [3424, -5098, -0.66], [3447, -5152, -1.38],
];

/** Lanternes de part et d'autre de la route du col (points `from` à `to`), halo au sol bien visible la nuit. */
function colLanterns(from: number, to: number) {
  return function* (c: SiteContext): Generator<void> {
    const post = block(0.13, 2.64, 0.13, '#3f413b');
    const lamp = block(0.28, 0.32, 0.28, '#ffbe63');
    const cap = block(0.36, 0.13, 0.36, '#493d32');
    const pos: number[] = [];
    const colours: number[] = [];
    const tint = new Color('#e09653');
    for (const [px, pz, dir] of COL_LANTERNS.slice(from, to)) {
      for (const side of [-1, 1]) {
        const x = px - Math.sin(dir) * 4.65 * side;
        const z = pz + Math.cos(dir) * 4.65 * side;
        const base = c.probe.heightAt(x, z);
        c.mesh.put(post, x, base + 1.24, z, 0, 1, 1, 1, white);
        c.mesh.put(lamp, x, base + 2.53, z, 0, 1, 1, 1, white);
        c.mesh.put(cap, x, base + 2.74, z, 0, 1, 1, 1, white);
        const vertex = (i: number, j: number) => {
          const dx = i * 0.7;
          const dz = j * 0.85;
          const opacity = Math.max(0, 1 - Math.hypot(i, j) / 5) ** 2 * 0.42;
          pos.push(x + dx, c.probe.heightAt(x + dx, z + dz) + 0.13, z + dz);
          colours.push(tint.r * opacity, tint.g * opacity, tint.b * opacity);
        };
        for (let j = -5; j < 5; j++)
          for (let i = -5; i < 5; i++) {
            vertex(i, j); vertex(i, j + 1); vertex(i + 1, j);
            vertex(i + 1, j); vertex(i, j + 1); vertex(i + 1, j + 1);
          }
      }
      yield;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
    c.moving.push({ object: new Mesh(geometry, lanternPaint), step: () => undefined });
  };
}

/** Lanternes du col en tronçons de 16 points (≈ 1 km) : chacun ne se bâtit que près du coureur. */
function colSites(): Site[] {
  const out: Site[] = [];
  for (let k = 0; k < COL_LANTERNS.length; k += 16) {
    const piece = COL_LANTERNS.slice(k, k + 16);
    const xs = piece.map((p) => p[0]);
    const zs = piece.map((p) => p[1]);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const z = (Math.min(...zs) + Math.max(...zs)) / 2;
    const reach = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2 + 60;
    const a = piece[0]!;
    const b = piece[piece.length - 1]!;
    out.push({ id: `lanternes-du-col-${k / 16}`, x, z, reach, needs: [[a[0], a[1]], [b[0], b[1]]], build: colLanterns(k, k + 16) });
  }
  return out;
}

function ground(forest: string, field: string, field2: string, meadow: string): PolyGround {
  return { forest, field, field2, meadow, urban: '#b2a58f', dirt: '#a8977a' };
}

/** Col des Lanternes (sommet de la route dessinée). */
const COL: [number, number] = [3456, -5198];

export const VAL_DES_LANTERNES: PolyLand = {
  world: {
    id: 'val-des-lanternes',
    title: { fr: 'Le Val des Lanternes', en: 'Lantern Valley' },
    hint: { fr: 'Vallée alpine, col et vélodrome', en: 'Alpine valley, pass and velodrome' },
    map: { fr: 'Carte topographique — Le Val des Lanternes', en: 'Topographic map — Lantern Valley' },
    priority: [
      'decouverte-du-val', 'velodrome-de-la-verriere', LAC_ROUTE, 'classique-des-lanternes', 'classique-gravel-du-val', 'chrono-de-la-rive', 'chrono-du-val', 'lanternes-de-nuit', 'col-des-lanternes', 'col-des-lanternes-par-la-sorne',
      'anneau', 'criterium-de-saint-avel', 'promenade-de-port-verrier', 'montee-de-pralune', 'montee-du-glacier', 'grand-tour-du-col', 'tour-du-val', 'boucle-des-trois-vallees',
      'rives-du-lac', 'haute-vallee', 'route-de-la-sorne', 'val-clair', 'col-de-clairval', 'gravel-des-vignes', 'chemin-du-glacier', 'cyclo-cross-des-lanternes', 'bike-park-de-pralune', 'descente-des-lanternes', 'vtt-de-la-sorne',
    ],
    places: [
      { x: -8200, z: 200, label: 'Saint-Avel', labelEn: 'Saint-Avel', route: 'criterium-de-saint-avel', gravel: 'gravel-des-vignes' },
      { x: velodrome.x, z: velodrome.z, label: 'Vélodrome', labelEn: 'Velodrome', route: 'velodrome-de-la-verriere' },
      { x: lac.x, z: lac.z, label: 'Vélodrome du Lac', labelEn: 'Lake velodrome', route: LAC_ROUTE },
      { x: -11251, z: 807, label: 'Port-Verrier', labelEn: 'Port-Verrier', route: 'promenade-de-port-verrier', gravel: 'gravel-des-vergers' },
      { x: -5400, z: 560, label: 'Le Circuit', labelEn: 'The Circuit', route: 'anneau', gravel: 'classique-gravel-du-val' },
      { x: -2700, z: 450, label: 'Ormeval', labelEn: 'Ormeval', route: 'decouverte-du-val', gravel: 'cyclo-cross-des-lanternes' },
      { x: 2700, z: -250, label: 'Les Lanternes', labelEn: 'Les Lanternes', route: 'lanternes-de-nuit', mtb: 'descente-des-lanternes' },
      { x: COL[0], z: COL[1], label: 'Col des Lanternes', labelEn: 'Lantern Pass', route: 'col-des-lanternes', mtb: 'descente-des-lanternes' },
      { x: 7400, z: -800, label: 'Valcombe', labelEn: 'Valcombe', route: 'haute-vallee', mtb: 'vtt-des-melezes' },
      { x: 11500, z: -1750, label: 'Pont-du-Glacier', labelEn: 'Pont-du-Glacier', route: 'montee-du-glacier', gravel: 'chemin-du-glacier', mtb: 'vtt-des-moraines' },
      { x: 3300, z: -8750, label: 'Sorne-Dessus', labelEn: 'Sorne-Dessus', route: 'col-des-lanternes-par-la-sorne', gravel: 'chemin-de-la-sorne', mtb: 'vtt-de-la-sorne' },
      { x: -10002, z: -8424, label: 'Port-Sorne', labelEn: 'Port-Sorne', route: 'route-de-la-sorne', gravel: 'chemin-de-la-sorne' },
      { x: -2600, z: 7900, label: 'Clairval', labelEn: 'Clairval', route: 'col-de-clairval', gravel: 'chemin-du-val-clair', mtb: 'vtt-de-la-dent' },
      { x: 700, z: 6150, label: 'Pralune', labelEn: 'Pralune', route: 'montee-de-pralune', mtb: 'bike-park-de-pralune' },
      { x: -10048, z: 8463, label: 'Port-Clair', labelEn: 'Port-Clair', route: 'val-clair', gravel: 'chemin-du-val-clair' },
      { x: -13500, z: -3000, label: 'Lac de Verre', labelEn: 'Glass Lake', route: 'rives-du-lac' },
    ],
    discover: [
      { id: 'saint-avel', name: { fr: 'La Grand-Rue de Saint-Avel', en: 'Saint-Avel High Street' }, x: -8200, z: 200, r: 160 },
      { id: 'col', name: { fr: 'Le Col des Lanternes', en: 'Lantern Pass' }, x: COL[0], z: COL[1], r: 170 },
      { id: 'verriere', name: { fr: 'Le Vélodrome de la Verrière', en: 'Glasshouse Velodrome' }, x: velodrome.x, z: velodrome.z, r: 120 },
      { id: 'velodrome-du-lac', name: { fr: 'Le Vélodrome du Lac', en: 'Lakeside Velodrome' }, x: lac.x, z: lac.z, r: 130 },
      { id: 'promenade', name: { fr: 'La Promenade de Port-Verrier', en: 'Port-Verrier promenade' }, x: -11700, z: 300, r: 500 },
      { id: 'circuit', name: { fr: 'Le Circuit des Lanternes', en: 'Lantern circuit' }, x: -5400, z: 560, r: 420 },
      { id: 'glacier', name: { fr: 'Le Front du glacier', en: 'Glacier snout' }, x: 13300, z: -2900, r: 450 },
      { id: 'refuge', name: { fr: 'Le Refuge du Glacier', en: 'Glacier hut' }, x: 14900, z: -2250, r: 300 },
      { id: 'pralune', name: { fr: 'La station de Pralune', en: 'Pralune resort' }, x: 700, z: 6150, r: 300 },
      { id: 'lac-bleu', name: { fr: 'Le Lac Bleu', en: 'Blue Lake' }, x: 2500, z: 5000, r: 350 },
      { id: 'fromagerie', name: { fr: 'La Fromagerie de Valcombe', en: 'Valcombe cheese dairy' }, x: 9300, z: -1450, r: 300 },
      { id: 'moulin', name: { fr: 'Le Moulin du Clairet', en: 'Clairet mill' }, x: -5200, z: 8450, r: 300 },
      { id: 'chapelle', name: { fr: 'La Chapelle Saint-Avel', en: 'Saint-Avel chapel' }, x: -500, z: -1150, r: 300 },
      { id: 'lac-des-lanternes', name: { fr: 'Le Lac des Lanternes', en: 'Lantern Lake' }, x: 2000, z: -6700, r: 400 },
      { id: 'port-sorne', name: { fr: 'Le Port de Port-Sorne', en: 'Port-Sorne harbour' }, x: -10002, z: -8424, r: 400 },
      { id: 'col-de-clairval', name: { fr: 'Le Col de Clairval', en: 'Clairval pass' }, x: -3900, z: 4100, r: 300 },
      { id: 'vignes', name: { fr: 'Les Vignes de Saint-Avel', en: 'Saint-Avel vineyards' }, x: -5600, z: -500, r: 500 },
    ],
    foundKey: 'ar.found.val-des-lanternes',
    tour: { fr: 'Tour du Val', en: 'Tour of the Valley' },
    tags: { coast: 'promenade-de-port-verrier', ring: 'anneau', climb: 'col-des-lanternes' },
  },
  theme: {
    ground: {
      spring: ground('#3f5f3a', '#8fa651', '#a7ad66', '#7f9f4a'),
      summer: ground('#3a5733', '#9ea456', '#b3aa68', '#76933f'),
      autumn: ground('#5b5d38', '#a89561', '#af9e6d', '#8e8f4e'),
      winter: ground('#3c4f3c', '#d9dee0', '#e3e6e8', '#d5dbde'),
    },
    sand: ['#8e877a', '#b5ab98'],
    rock: '#8b8780',
    snowLine: { spring: 1350, summer: 1750, autumn: 1450, winter: 450 },
    frost: { spring: 0.15, summer: 0, autumn: 0.08, winter: 0.85 },
    treelineM: 1500,
    // Lac glaciaire : bleu-vert laiteux.
    water: '#3f8796',
    // Air de montagne : horizon bleuté et clair, lumière franche.
    light: { horizon: '#b9c9d6', horizonMix: 0.4, haze: 0.4, warmth: 0.05, saturation: 1.05 },
  },
  biome: {
    grass: 0.9,
    grassColours: {
      spring: ['#4f6e30', '#86a04a'],
      summer: ['#4d672e', '#7f9744'],
      autumn: ['#5f6536', '#8f8a52'],
      winter: ['#677151', '#939878'],
    },
  },
  ring: { x: -5400, z: 560, half: 560, radius: 215 },
  sites: (): Site[] => [
    { id: 'saint-avel', x: SAINT_AVEL.x, z: SAINT_AVEL.z, reach: SAINT_AVEL.half + 120, needs: [[SAINT_AVEL.x - SAINT_AVEL.half, SAINT_AVEL.z], [SAINT_AVEL.x + SAINT_AVEL.half, SAINT_AVEL.z]], build: village },
    ...colSites(),
    { id: 'verriere', atStart: true, x: velodrome.x, z: velodrome.z, reach: 145, needs: [[velodrome.x - 55, velodrome.z], [velodrome.x + 55, velodrome.z]], build: buildVerriere },
    { id: 'velodrome-du-lac', atStart: true, x: lac.x, z: lac.z, reach: 190, needs: [[lac.x - 70, lac.z], [lac.x + 101, lac.z]], build: buildLac },
  ],
  noFence: (x, z) => inVelodrome(x, z),
};
