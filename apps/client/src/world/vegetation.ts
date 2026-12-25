import * as THREE from 'three/webgpu';
import { attribute, positionLocal, positionWorld, time, sin, cos, vec2, vec3, vec4, float, uniform, mix, instanceIndex, hash, color, smoothstep, varying, floor, step, dot, fract, select, Fn, If, cameraPosition, mx_noise_float, positionPrevious, positionView, normalView, faceDirection, varyingProperty } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { QualitySettings } from '../engine/quality.ts';
import { colorUniform, type Vec3Node } from '../engine/tsl.ts';
import { backlitOutput } from './sunlight.ts';
import { fbm, rng } from '../engine/noise.ts';
import type { LoadedTile } from './types.ts';
import { splatAt } from './splat.ts';
import type { Season } from './environment.ts';
import { drawnRoads, roadAvoidance, roadClearance, type AvoidRoad } from './roadAvoid.ts';
import { shrubGeometry, shrubMaterial } from './trees.ts';
import { alpineProfile, coniferBiasAt, larchShareAt, treeDensityAt, treeScaleAt } from './alpine.ts';
import { CONIF_CROWN_BASE, CONIF_RADIUS, CONIF_TOP, DECID_FRAC, DECID_TOP, coniferRadius, coniferShare, crownFit, edgeAt, insideShare, neighbourCounts, openSkirt, openness, skirtFrac } from './treeShape.ts';
import { LOW_POLY } from '../engine/style.ts';
import { polyLand } from './lands/index.ts';
import { activePolyWorld } from './polyWorlds.ts';
import { EZ_IMPOSTOR_M, FAR_BAND, EzTreeNear, ezDither, ezFarWeight } from './ezTreeNear.ts';

/**
 * Houppiers plus crédibles en style réaliste (P2.3d) : ombre interne et normales par amas cuites dans la géométrie
 * des feuillus (aucun calcul de plus dans le shader), grain de feuillage sous 45 m, automne moins saturé et mêlé
 * d'arbres encore verts ou déjà bruns. `?crownlook=0` revient à l'état d'avant.
 */
const CROWN_LOOK = (() => {
  try {
    return typeof location === 'undefined' || new URLSearchParams(location.search).get('crownlook') !== '0';
  } catch {
    return true;
  }
})();

/**
 * Lisières (P2.3e) : fûts d'épaisseur, de courbure et d'écorce propres à chaque arbre, bas de couronne à hauteur
 * variable (plus de colonnade régulière). Style réaliste, matériau des arbres LiDAR ; `?treeedge=0` revient à l'état
 * d'avant. Essayé puis retiré : découper le bord des houppiers (trous ou contour festonné) ; sur des houppiers faits
 * de boules fermées, toute découpe laisse des éclats d'amas flottant dans le vide.
 */
const TREE_EDGE = (() => {
  try {
    return typeof location === 'undefined' || new URLSearchParams(location.search).get('treeedge') !== '0';
  } catch {
    return true;
  }
})();

/**
 * Feuillage proche (P2.3f) : cartes de feuilles croisées sur les amas des feuillus au LOD0 (≈ 160-250 m autour du
 * coureur), feuilles découpées dans le shader (leafCard), forme pleine au-delà de 80 m. Style réaliste.
 * COUPÉ PAR DÉFAUT (16/11/2026) : vu en jeu, ce duvet de feuilles autour des amas lisses ne fait pas réaliste ; les
 * houppiers restent en amas. `?leafcards=1` le remet pour comparer.
 */
const LEAF_CARDS = (() => {
  try {
    return typeof location !== 'undefined' && new URLSearchParams(location.search).get('leafcards') === '1';
  } catch {
    return false;
  }
})();

/**
 * Carte de feuilles (P2.3f) : alpha (x) et teinte de la feuille (y, 0-1). Trois grilles de feuilles ovales, chacune
 * tournée, décalée et à son pas (≈ 8, 10,5 et 13 feuilles par carte) : aucune grille ne se lit. Chaque feuille est
 * décalée, tournée et de taille propres (0,7 à 1,15), plus clairsemée vers le bord de la carte (son contour ne se voit
 * pas). La teinte varie d'une feuille à l'autre, quelques-unes plus claires (au soleil). Au-delà de 50-80 m, les
 * feuilles deviennent plus petites qu'un pixel : la carte passe à une tache pleine au bord irrégulier, teinte moyenne,
 * sans scintillement. Hors des cartes : (1, 0,5).
 */
function leafCard(cardUv: THREE.Node<'vec2'>, card: THREE.Node<'float'>, camDist: THREE.Node<'float'>): THREE.Node<'vec2'> {
  const isCard = step(0.5, card);
  const id = fract(card.mul(97.31));
  const q = cardUv.sub(0.5);
  const r = q.length().mul(2);
  const density = float(1).sub(smoothstep(0.55, 1.0, r));
  const layer = (scale: number, rot: number, shift: number) => {
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const uvr = vec2(q.x.mul(cr).sub(q.y.mul(sr)), q.x.mul(sr).add(q.y.mul(cr)));
    const pp = uvr.mul(scale).add(vec2(id.mul(17.3).add(shift), id.mul(29.1).add(shift * 1.7)));
    const c = floor(pp);
    const h = fract(sin(dot(c, vec2(127.1, 311.7))).mul(43758.5453));
    const h2 = fract(h.mul(13.37));
    const h3 = fract(h.mul(7.71).add(0.3));
    const size = h2.mul(0.45).add(0.7);
    const fr = fract(pp).sub(0.5).sub(vec2(h2.sub(0.5), h3.sub(0.5)).mul(float(0.5).sub(size.mul(0.3))));
    const ang = h.mul(6.283);
    const ca = cos(ang);
    const sa = sin(ang);
    const lx = fr.x.mul(ca).add(fr.y.mul(sa));
    const ly = fr.y.mul(ca).sub(fr.x.mul(sa));
    const inLeaf = step(vec2(lx.mul(2.1), ly).length(), size.mul(0.4)).mul(step(h3, density.mul(1.1)));
    return vec2(inLeaf, fract(h.mul(3.17).add(0.11)));
  };
  const l1 = layer(8, 0.4, 0);
  const l2 = layer(10.5, 1.7, 0.5);
  const l3 = layer(13, 2.9, 0.25);
  // feuille du dessus : première grille qui couvre le pixel
  const tone = mix(mix(l3.y, l2.y, l2.x), l1.y, l1.x);
  const near = l1.x.max(l2.x).max(l3.x);
  const far = step(r, float(0.7).add(fract(sin(dot(floor(cardUv.mul(5)), vec2(12.9898, 78.233))).mul(43758.5453)).mul(0.18)));
  const farK = smoothstep(50, 80, camDist);
  const a = mix(near, far, farK);
  const t = mix(tone, float(0.5), farK);
  return mix(vec2(1, 0.5), vec2(a, t), isCard) as unknown as THREE.Node<'vec2'>;
}

/** Teinte d'une feuille (P2.3f) : ± 15 %, une feuille sur huit plus claire (au soleil). 1 pour une teinte de 0,5. */
function leafTone(t: THREE.Node<'float'>): THREE.Node<'float'> {
  return t.mul(0.3).add(0.85).add(smoothstep(0.86, 0.95, t).mul(0.22)).div(float(0.5 * 0.3 + 0.85)) as unknown as THREE.Node<'float'>;
}

/** Vrais arbres EZ-Tree autour du coureur (P2.5, voir ezTreeNear.ts) : actifs par défaut depuis le 16/11/2026 (validés en
 *  jeu) ; `?eztree=0` les coupe. */
const EZ_TREES = (() => {
  try {
    return typeof location !== 'undefined' && new URLSearchParams(location.search).get('eztree') !== '0';
  } catch {
    return false;
  }
})();

/** Vrais arbres : un feuillu LiDAR marqué « conifère » (paramètre d'instance ≥ 250) n'est pas remplacé. */
function ezIsConifer(mesh: THREE.InstancedMesh, i: number): boolean {
  return !!mesh.instanceColor && ((mesh.instanceColor.array as Float32Array)[i * 3] as number) >= 250;
}

/** Vrais arbres : hauteur (m) du feuillu LiDAR `i` du bloc, d'après l'échelle verticale de son instance. */
function ezTopOf(mesh: THREE.InstancedMesh, i: number): number {
  const a = mesh.instanceMatrix.array as Float32Array;
  return Math.hypot(a[i * 16 + 4] as number, a[i * 16 + 5] as number, a[i * 16 + 6] as number) * DECID_TOP;
}

/** Couleurs de feuillage par saison (feuillus) — palettes de ART_DIRECTION.md. */
const LEAVES: Record<Season, [string, string, string]> = {
  // Printemps (idée NCT Ride) : une partie des feuillus en fleurs (teinte C, blanc rosé des pommiers et cerisiers).
  spring: ['#7fb24a', '#a9cf6a', '#f0d6df'],
  summer: ['#4f7a32', '#6b8e3a', '#3f6a2b'],
  // Automne (P2.3d) : rouille et or rabattus, un arbre sur cinq environ encore vert olive (teinte C).
  autumn: CROWN_LOOK ? ['#a8642c', '#c39a45', '#66702f'] : ['#c8762c', '#e0a33a', '#9b3d1f'],
  winter: ['#6e5d4f', '#6e5d4f', '#6e5d4f'],
};

/** Style jeu vidéo : feuillages plus vifs et plus clairs (vert pomme). */
const LEAVES_LOWPOLY: Record<Season, [string, string, string]> = {
  spring: ['#8cc84b', '#a6d65a', '#f6c9da'],
  summer: ['#6fae3f', '#86c04e', '#5d9a36'],
  autumn: ['#d98b2b', '#e8b23a', '#86b043'],
  winter: ['#6e5d4f', '#6e5d4f', '#6e5d4f'],
};
/** Style jeu vidéo : pommes et cerises sur une partie des feuillus (valeur 2 de l'attribut `leaf`). */
const FRUIT = '#d8322a';

/** Mélèzes : vert tendre au printemps, doré à l'automne, nus (gris-brun) en hiver. */
const LARCH: Record<Season, [string, string]> = {
  spring: ['#86a85a', '#9cbb68'],
  summer: ['#5f8240', '#6f9048'],
  autumn: ['#d39a35', '#e2b14a'],
  winter: ['#76685a', '#6c5f52'],
};

/**
 * Penchant régional pour les conifères, propre à un monde (en plus de l'altitude et des forêts
 * de résineux OSM) : Chevreuse, pinèdes de la forêt de Rambouillet à l'ouest.
 */
const REGIONAL_CONIFERS: Record<string, (x: number, z: number) => number> = {
  chevreuse: (x) => (x < -6000 ? 0.4 : 0),
};

/** Taille des blocs d'instanciation (m) : compromis entre appels de dessin et élimination hors champ. */
const CHUNK = 500;
/** Distances de bascule des niveaux de détail (m). */
const LOD_NEAR = 300;
/** Blocs d'arbres qui changent de niveau de détail par image (voir `pendingLod`). */
const LOD_PER_FRAME = 2;
const LOD_MID = 1100;
/** Blocs plus petits pour la végétation réelle (LiDAR) : beaucoup plus dense, détail proche. */
const REAL_CHUNK = 125;
/** Végétation réelle : arbres détaillés et ombres jusqu'à REAL_NEAR, silhouettes au-delà, buissons masqués après REAL_MID. */
const REAL_NEAR = 160;
const REAL_MID = 700;

/**
 * Arbres LiDAR plus crédibles (P2.3b-1, expérimental) : amas de feuillage proches (A), proportions des houppiers (B),
 * conifères selon les forêts de résineux OSM (C). Actif par défaut ; `?trees=0` le coupe. Il ne vaut qu'en style réaliste, dans
 * tous les mondes. `?treesteps=abc` conserve P2.3b-1 pour les comparaisons,
 * tandis que `abcd` ajoute les houppiers bas de lisière (P2.3b-2b).
 * Coupé, la végétation est exactement celle d'avant (mêmes objets, matériaux et matrices).
 */
const TREES_PARAMS = (() => {
  try {
    if (typeof location === 'undefined') return null;
    const u = new URLSearchParams(location.search);
    if (u.get('trees') === '0') return null;
    // Sans A par défaut (13/11/2026) : les amas de feuillage bosselés faisaient peu réaliste ; `?treesteps=abcd` les remet.
    const st = (u.get('treesteps') ?? 'bcd').toLowerCase();
    return { a: st.includes('a'), b: st.includes('b'), c: st.includes('c'), d: st.includes('d') };
  } catch {
    return null;
  }
})();
/**
 * Mode arbres : chaque instance de feuillu (blocs et silhouettes) porte trois paramètres dans `instanceColor` (le
 * matériau annule la multiplication de couleur de three.js) : x = 200 + A (descente du houppier, voir treeShape.ts) ou
 * 300 + échelle verticale pour un conifère des silhouettes lointaines ; y, z = position du pied + TREE_POS_OFFSET
 * (toujours positive : jamais de division par zéro).
 */
const TREE_POS_OFFSET = 20000;

/** Rapport hauteur / rayon de houppier au-delà duquel un arbre réel est élancé (peuplier, jeune arbre). */
const SLENDER = 4.2;
/** Houppier dessiné un peu plus large que le rayon mesuré au LiDAR. */
const CROWN_EXTENT = 1.15;
/** Arbre réel : hauteur (m) prêtée au feuillu semé à l'échelle 1, mis à la hauteur mesurée. */
const REAL_TREE_H = 10;
/** Rayon horizontal des houppiers semés à l'échelle 1 (feuillu, conifère) et du buisson nominal (m). */
/** Avancée du houppier d'un arbre de rue au-dessus de la chaussée (m). */
const STREET_OVERHANG = 1;
const SEEDED_CROWN = { decid: 4.6, conif: 2.9 };
const SHRUB_R = 1.2;
/** Écart minimal entre le bord d'un houppier et le bord de chaussée (m), tronc compris. */
const CROWN_GAP = 0.3;
const TRUNK_GAP = 1;
/** Déplacement maximal d'un arbre réel pour dégager la route (m). */
const MAX_SHIFT = 1.5;

type Clearance = (x: number, z: number) => { d: number; nx: number; nz: number } | null;

/** Dégagement le plus faible de deux index de routes (tuile, itinéraire actif). */
function nearestClearance(a: Clearance, b: Clearance | null): Clearance {
  if (!b) return a;
  return (x, z) => {
    const ca = a(x, z);
    const cb = b(x, z);
    return !ca ? cb : !cb ? ca : ca.d <= cb.d ? ca : cb;
  };
}

/**
 * Place un houppier de rayon `r` centré en (x, z) hors des routes : décalé d'au plus `maxShift` m
 * en s'éloignant de la route la plus proche, puis rayon réduit à la place restante. Renvoie
 * [x, z, rayon] ou null si le tronc serait au bord de la chaussée.
 */
function fitCrown(clear: Clearance, x: number, z: number, r: number, maxShift: number): [number, number, number] | null {
  const c = clear(x, z);
  if (!c || c.d >= r + CROWN_GAP) return [x, z, r];
  const s = Math.min(r + CROWN_GAP - c.d, maxShift);
  const nx = x + c.nx * s;
  const nz = z + c.nz * s;
  const c1 = clear(nx, nz);
  if (!c1) return [nx, nz, r];
  if (c1.d < TRUNK_GAP) return null;
  return [nx, nz, Math.min(r, c1.d - CROWN_GAP)];
}

type Kind = 'decid' | 'conif' | 'larch' | 'shrub';

/** Marque chaque sommet : 0 = bois, 1 = feuillage (pour l'animation et la saison). */
function tag(geo: THREE.BufferGeometry, leaf: number, shade: number, center?: THREE.Vector3, blob?: { center: THREE.Vector3; outer: number }): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.getAttribute('position');
  const n = pos.count;
  g.setAttribute('leaf', new THREE.BufferAttribute(new Float32Array(n).fill(leaf), 1));
  // Ombrage interne : le bas du houppier est plus sombre.
  const sh = new Float32Array(n);
  for (let i = 0; i < n; i++) sh[i] = shade * (0.72 + 0.28 * Math.min(1, pos.getY(i) / 10));
  if (center) {
    // Normales sphériques : feuillage doux, sans facettes, malgré très peu de triangles.
    const nrm = new Float32Array(n * 3);
    const v = new THREE.Vector3();
    const w = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.set(pos.getX(i) - center.x, (pos.getY(i) - center.y) * 0.8, pos.getZ(i) - center.z);
      const dist = v.length();
      v.normalize();
      if (blob) {
        // P2.3d : normale à mi-chemin entre celle du houppier et celle de l'amas (chaque amas prend sa lumière, au
        // lieu d'une seule boule lisse), et ombre de ciel dans les creux entre amas, proches du cœur du houppier,
        // ainsi que sous le houppier.
        w.set(pos.getX(i) - blob.center.x, (pos.getY(i) - blob.center.y) * 0.8, pos.getZ(i) - blob.center.z).normalize();
        v.lerp(w, 0.5).normalize();
        const occ = 0.62 + 0.38 * Math.min(1, Math.max(0, (dist / blob.outer - 0.45) / 0.5));
        const under = 0.82 + 0.18 * Math.min(1, Math.max(0, (v.y + 0.7) / 1));
        sh[i] = (sh[i] as number) * occ * under;
      }
      nrm[i * 3] = v.x;
      nrm[i * 3 + 1] = v.y;
      nrm[i * 3 + 2] = v.z;
    }
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  } else if (!g.getAttribute('normal')) g.computeVertexNormals();
  g.setAttribute('shade', new THREE.BufferAttribute(sh, 1));
  g.deleteAttribute('uv');
  // Cartes de feuilles (P2.3f) : 0 hors des cartes (attribut commun à toutes les pièces fusionnées). Un seul attribut
  // (u, v, identifiant) : WebGPU limite un objet instancié à 8 tampons de sommets.
  if (!g.getAttribute('cardData')) g.setAttribute('cardData', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  return g;
}

/**
 * Feuillage proche (P2.3f) : cartes de feuilles croisées posées sur les amas du houppier (LOD0 seulement). Chaque carte
 * est un carré de 1,9 à 2,7 m (dix par amas), doublé en sens inverse (visible des deux côtés sans rendre double tout le matériau),
 * orienté au hasard autour de la normale de l'amas : jamais toutes vues par la tranche. Le shader y découpe des feuilles
 * (leafCard) ; les normales sont celles du houppier (lumière douce, comme le reste du feuillage). Attribut
 * `cardData` : coordonnées dans la carte (x, y) et 1 + identifiant aléatoire de la carte (z, 0 hors des cartes).
 */
function leafCards(blobs: Array<{ c: THREE.Vector3; s: number }>, crown: THREE.Vector3, perBlob: number): THREE.BufferGeometry {
  const r = rng(13);
  const pos: number[] = [];
  const nrm: number[] = [];
  const data: number[] = [];
  const shade: number[] = [];
  const d = new THREE.Vector3();
  const t = new THREE.Vector3();
  const b = new THREE.Vector3();
  const nq = new THREE.Vector3();
  const corner = new THREE.Vector3();
  const nn = new THREE.Vector3();
  const corners: Array<[number, number]> = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
  for (const blob of blobs) {
    for (let k = 0; k < perBlob; k++) {
      // Direction sur l'amas, un peu plus souvent vers le haut et le côté (le dessous est caché par l'ombre).
      const u = r() * 2 - 0.6;
      const phi = r() * Math.PI * 2;
      const cy = Math.max(-1, Math.min(1, u));
      const sy = Math.sqrt(1 - cy * cy);
      d.set(Math.cos(phi) * sy, cy, Math.sin(phi) * sy);
      const center = blob.c.clone().add(new THREE.Vector3(d.x * blob.s * 1.02, d.y * blob.s * 1.02 * 0.82, d.z * blob.s * 1.02));
      // Plan de la carte : normale entre la direction de l'amas et une direction au hasard.
      nq.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize().lerp(d, 0.45).normalize();
      t.set(0, 1, 0).cross(nq);
      if (t.lengthSq() < 1e-4) t.set(1, 0, 0);
      t.normalize();
      b.copy(nq).cross(t).normalize();
      const rot = r() * Math.PI * 2;
      const ct = Math.cos(rot);
      const st = Math.sin(rot);
      const tx = t.clone().multiplyScalar(ct).addScaledVector(b, st);
      const bx = b.clone().multiplyScalar(ct).addScaledVector(t, -st);
      const size = 1.9 + r() * 0.8;
      const id = 1 + r() * 0.99;
      for (const side of [0, 1]) {
        const order = side === 0 ? corners : corners.slice().reverse();
        for (const [cu, cv] of order) {
          corner.copy(center).addScaledVector(tx, (cu - 0.5) * size).addScaledVector(bx, (cv - 0.5) * size);
          pos.push(corner.x, corner.y, corner.z);
          nn.set(corner.x - crown.x, (corner.y - crown.y) * 0.8, corner.z - crown.z).normalize();
          nrm.push(nn.x, nn.y, nn.z);
          data.push(cu, cv, id);
          // Feuillage extérieur : bien éclairé, plus sombre vers le bas du houppier.
          shade.push(0.86 * (0.72 + 0.28 * Math.min(1, corner.y / 10)) * (0.8 + 0.2 * Math.min(1, Math.max(0, nn.y + 0.7))));
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  const n = pos.length / 3;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3));
  g.setAttribute('leaf', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
  g.setAttribute('shade', new THREE.BufferAttribute(new Float32Array(shade), 1));
  g.setAttribute('cardData', new THREE.BufferAttribute(new Float32Array(data), 3));
  return g;
}

/** Feuillu : tronc et houppier en sphères déformées. lod 0 ≈ 190 tri, 1 ≈ 50 tri, 2 ≈ 28 tri. */
function deciduousGeometry(lod: number): THREE.BufferGeometry {
  const r = rng(7);
  const parts: THREE.BufferGeometry[] = [];
  parts.push(tag(new THREE.CylinderGeometry(0.18, 0.32, 5.5, lod === 0 ? 7 : 4, 1, true).translate(0, 2.75, 0), 0, 1));
  if (lod === 0) {
    for (let b = 0; b < 3; b++) {
      const br = new THREE.CylinderGeometry(0.05, 0.11, 3, 4, 1, true).translate(0, 1.5, 0);
      br.rotateZ(0.7 + r() * 0.3).rotateY((b / 3) * Math.PI * 2 + r()).translate(0, 4 + b * 0.6, 0);
      parts.push(tag(br, 0, 1));
    }
  }
  const blobs = lod === 0 ? 7 : lod === 1 ? 2 : 1;
  const crown = new THREE.Vector3(0, 7.6, 0);
  const cards = lod === 0 && LEAF_CARDS && !LOW_POLY;
  const placed: Array<{ c: THREE.Vector3; s: number }> = [];
  for (let i = 0; i < blobs; i++) {
    const s = lod === 0 ? 2.3 + r() * 1.3 : lod === 1 ? 3.4 : 4.2;
    const blob = new THREE.IcosahedronGeometry(s, lod === 0 ? 1 : 0);
    const p = blob.getAttribute('position');
    // Déformation fonction de la direction du sommet (et non aléatoire par sommet) : les faces
    // restent jointives, le houppier est bosselé sans se déchirer.
    const seed = r() * 10;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k);
      const y = p.getY(k);
      const z = p.getZ(k);
      // P2.3f : avec les cartes de feuilles, l'amas plein rétrécit un peu (les cartes débordent autour).
      const f = (0.86 + 0.14 * Math.sin((x * 3.1 + seed) / s) * Math.cos((z * 2.7 - y * 1.3 + seed) / s) + 0.08 * Math.sin((y * 4.2 + seed) / s)) * (cards ? 0.82 : 1);
      p.setXYZ(k, x * f, y * f * 0.82, z * f);
    }
    const a = (i / blobs) * Math.PI * 2;
    const rad = lod === 0 ? 1.7 + r() * 0.7 : lod === 1 ? 1.1 : 0;
    const y = lod === 0 ? (i === blobs - 1 ? 9.2 : 6.6 + r() * 2) : lod === 1 ? 7 + i * 1.2 : 7.6;
    const top = i === blobs - 1 && lod === 0;
    const bc = new THREE.Vector3(top ? 0 : Math.cos(a) * rad, y, top ? 0 : Math.sin(a) * rad);
    blob.translate(bc.x, bc.y, bc.z);
    parts.push(tag(blob, 1, 0.82 + r() * 0.3, crown, CROWN_LOOK && !LOW_POLY ? { center: bc, outer: 4.6 } : undefined));
    placed.push({ c: bc, s: s * 0.82 });
  }
  if (cards) parts.push(leafCards(placed, crown, 10));
  return mergeGeometries(parts, false) as THREE.BufferGeometry;
}

/**
 * Style jeu vidéo : tronc à 5 pans et houppier en gros icosaèdres à facettes (un principal, un plus
 * petit décalé), fruits en petits octaèdres posés sur le houppier (montrés sur une partie des arbres).
 * lod 0 ≈ 200 tri, 1 ≈ 90 tri, 2 ≈ 24 tri.
 */
function lowPolyDeciduousGeometry(lod: number): THREE.BufferGeometry {
  const r = rng(11);
  const parts: THREE.BufferGeometry[] = [];
  parts.push(tag(new THREE.CylinderGeometry(0.22, 0.34, 5.6, lod === 2 ? 4 : 5, 1, false).translate(0, 2.8, 0), 0, 1));
  const main = new THREE.IcosahedronGeometry(4.3, lod === 2 ? 0 : 1);
  const p = main.getAttribute('position');
  for (let k = 0; k < p.count; k++) {
    const f = 0.9 + 0.1 * Math.sin(p.getX(k) * 1.3 + p.getZ(k) * 0.7);
    p.setXYZ(k, p.getX(k) * f, p.getY(k) * f * 0.9, p.getZ(k) * f);
  }
  parts.push(tag(main.translate(0, 8.2, 0), 1, 0.95));
  if (lod === 0) {
    parts.push(tag(new THREE.IcosahedronGeometry(2.4, 0).translate(1.9, 10.6, -0.8), 1, 1.05));
    // Fruits : posés sur la vraie surface du houppier (même déformation que lui, facettes comprises :
    // un peu en retrait du rayon), à moitié enfoncés ; sur une sphère fixe, ils flottaient par endroits.
    for (let i = 0; i < 12; i++) {
      const a = r() * Math.PI * 2;
      const el = -0.3 + r() * 1.1;
      const q = new THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)).multiplyScalar(4.3);
      const f = (0.9 + 0.1 * Math.sin(q.x * 1.3 + q.z * 0.7)) * 0.92;
      parts.push(tag(new THREE.OctahedronGeometry(0.26, 0).translate(q.x * f, 8.2 + q.y * f * 0.9, q.z * f), 2, 1));
    }
  }
  return mergeGeometries(parts, false) as THREE.BufferGeometry;
}

/**
 * Style jeu vidéo : buisson en touffe de 4 boules à facettes, plus large que haut, à base plate posée au
 * sol (une boule seule touchait le sol par sa pointe et semblait flotter). Hauteur unité (l'instance la met
 * à la hauteur mesurée), rayon horizontal ≈ SHRUB_R ; baies (leaf = 2) montrées sur une partie des buissons.
 */
function lowPolyShrubGeometry(): THREE.BufferGeometry {
  const r = rng(23);
  const parts: THREE.BufferGeometry[] = [];
  // [x, z, rayon horizontal (m), centre et rayon vertical (hauteur unité)]
  const blobs: Array<[number, number, number, number, number]> = [
    [0, 0, 0.85, 0.5, 0.5],
    [0.62, 0.2, 0.6, 0.34, 0.36],
    [-0.58, -0.18, 0.6, 0.33, 0.34],
    [0.08, -0.62, 0.5, 0.3, 0.3],
  ];
  for (const [x, z, rx, cy, ry] of blobs) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const p = g.getAttribute('position');
    for (let k = 0; k < p.count; k++) {
      const f = 0.9 + 0.1 * Math.sin(p.getX(k) * 3.1 + p.getZ(k) * 2.3);
      // base plate : rien sous le sol
      p.setXYZ(k, x + p.getX(k) * rx * f, Math.max(0, cy + p.getY(k) * ry * f), z + p.getZ(k) * rx * f);
    }
    parts.push(tag(g, 1, 0.82 + r() * 0.2));
  }
  for (let i = 0; i < 7; i++) {
    const a = r() * Math.PI * 2;
    const el = 0.2 + r() * 0.9;
    parts.push(tag(new THREE.OctahedronGeometry(0.07, 0).scale(1, 0.7, 1).translate(Math.cos(a) * Math.cos(el) * 0.8, 0.5 + Math.sin(el) * 0.48, Math.sin(a) * Math.cos(el) * 0.8), 2, 1));
  }
  return mergeGeometries(parts, false) as THREE.BufferGeometry;
}

/** Conifère (pin sylvestre / épicéa) : étages de cônes. */
function coniferGeometry(lod: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(tag(new THREE.CylinderGeometry(0.15, 0.28, 7, lod === 0 ? 6 : 4, 1, true).translate(0, 3.5, 0), 0, 1));
  const tiers = lod === 0 ? 4 : lod === 1 ? 2 : 1;
  for (let i = 0; i < tiers; i++) {
    const rad = 2.8 - i * (2.0 / tiers);
    const h = tiers === 1 ? 9 : 4 - i * 0.4;
    const cone = new THREE.ConeGeometry(rad, h, lod === 0 ? 8 : 5, 1, true).translate(0, 5 + i * (6 / tiers) + h / 2, 0);
    parts.push(tag(cone, 1, 0.75 + i * 0.12, new THREE.Vector3(0, 5 + i * (6 / tiers), 0)));
  }
  return mergeGeometries(parts, false) as THREE.BufferGeometry;
}

/*
 * Biomes des mondes Poly (world/lands/, PolyBiome) : essences qui remplacent les feuillus et les sapins. Mêmes
 * conventions que les arbres ci-dessus (feuille = 1, bois = 0, fruit = 2) et à peu près les mêmes hauteurs, pour que
 * le semis et l'échelle des instances restent valables. Peu de triangles : ce sont les arbres de tout un monde.
 */
function leafBlob(rx: number, ry: number, rz: number, detail: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.getAttribute('position');
  for (let k = 0; k < p.count; k++) {
    const f = 0.9 + 0.1 * Math.sin(p.getX(k) * 2.3 + p.getZ(k) * 1.7);
    p.setXYZ(k, p.getX(k) * rx * f, p.getY(k) * ry * f, p.getZ(k) * rz * f);
  }
  return g;
}

/** Palmier : stipe courbé en tronçons, palmes retombantes, noix de coco. */
function palmGeometry(lod: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const seg = lod === 2 ? 2 : 4;
  let x = 0;
  for (let i = 0; i < seg; i++) {
    const h = 10 / seg;
    const dx = 0.35 * (i + 1) * (4 / seg);
    const c = new THREE.CylinderGeometry(0.2, 0.26, h, lod === 0 ? 6 : 4, 1, true);
    c.rotateZ(-Math.atan2(dx - x, h)).translate((x + dx) / 2, i * h + h / 2, 0);
    parts.push(tag(c, 0, 1));
    x = dx;
  }
  const fronds = lod === 0 ? 8 : lod === 1 ? 6 : 4;
  for (let i = 0; i < fronds; i++) {
    const frond = new THREE.ConeGeometry(0.75, 4.6, 3, 1, true);
    frond.scale(1, 1, 0.22).rotateZ(-Math.PI / 2 - 0.35).translate(2.1, 0, 0).rotateY((i / fronds) * Math.PI * 2).translate(x, 10.1, 0);
    parts.push(tag(frond, 1, 0.92));
  }
  if (lod === 0) for (let i = 0; i < 4; i++) parts.push(tag(new THREE.OctahedronGeometry(0.22, 0).translate(x + Math.cos(i * 1.6) * 0.45, 9.55, Math.sin(i * 1.6) * 0.45), 2, 1));
  return mergeGeometries(parts, false) as THREE.BufferGeometry;
}

/** Arbre de jungle : haut fût nu, large couronne plate en deux étages, contreforts au pied. */
function jungleGeometry(lod: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(tag(new THREE.CylinderGeometry(0.3, 0.55, 9, lod === 2 ? 4 : 6, 1, true).translate(0, 4.5, 0), 0, 1));
  parts.push(tag(leafBlob(5.2, 1.7, 4.6, lod === 2 ? 0 : 1).translate(0, 10, 0), 1, 0.95));
  if (lod < 2) parts.push(tag(leafBlob(3.2, 1.2, 3.4, 0).translate(1.6, 7.6, -1.2), 1, 0.85));
  if (lod === 0) for (let i = 0; i < 3; i++) parts.push(tag(new THREE.BoxGeometry(0.12, 1.6, 1.1).translate(0, 0.8, 0.55).rotateY(i * 2.1), 0, 0.9));
  return mergeGeometries(parts, false) as THREE.BufferGeometry;
}

/** Bouleau : fût mince, houppier étroit et haut. */
function birchGeometry(lod: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(tag(new THREE.CylinderGeometry(0.12, 0.2, 9, lod === 2 ? 4 : 5, 1, true).translate(0, 4.5, 0), 0, 1.25));
  parts.push(tag(leafBlob(2.1, 3.6, 2.1, lod === 2 ? 0 : 1).translate(0, 8.4, 0), 1, 1));
  if (lod === 0) parts.push(tag(leafBlob(1.3, 1.8, 1.3, 0).translate(0.8, 6, 0.4), 1, 0.9));
  return mergeGeometries(parts, false) as THREE.BufferGeometry;
}

/** Acacia : tronc penché fourchu, couronne en parasol. */
function acaciaGeometry(lod: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(tag(new THREE.CylinderGeometry(0.16, 0.3, 4.4, lod === 2 ? 4 : 5, 1, true).rotateZ(0.12).translate(-0.25, 2.2, 0), 0, 1));
  if (lod < 2) for (const k of [-1, 1]) parts.push(tag(new THREE.CylinderGeometry(0.08, 0.14, 3.4, 4, 1, true).rotateZ(k * 0.55).translate(k * 0.9, 5.4, 0), 0, 1));
  parts.push(tag(leafBlob(4.8, 0.85, 4.2, lod === 2 ? 0 : 1).translate(0, 7.3, 0), 1, 0.95));
  return mergeGeometries(parts, false) as THREE.BufferGeometry;
}

/** Cactus candélabre : colonne et deux bras, à la teinte du feuillage. */
function cactusGeometry(lod: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const sides = lod === 2 ? 5 : 7;
  parts.push(tag(new THREE.CylinderGeometry(0.42, 0.48, 6.5, sides).translate(0, 3.25, 0), 1, 0.9));
  if (lod < 2) {
    for (const [k, y, h] of [[1, 2.6, 2.4], [-1, 3.4, 1.8]] as const) {
      parts.push(tag(new THREE.CylinderGeometry(0.28, 0.3, 1.2, sides).rotateZ(Math.PI / 2).translate(k * 0.9, y, 0), 1, 0.85));
      parts.push(tag(new THREE.CylinderGeometry(0.26, 0.3, h, sides).translate(k * 1.45, y + h / 2 - 0.1, 0), 1, 0.9));
    }
  }
  return mergeGeometries(parts, false) as THREE.BufferGeometry;
}

/** Touffe de bambous : tiges hautes et fines, feuilles en petits amas au sommet. */
function bambooGeometry(lod: number): THREE.BufferGeometry {
  const r = rng(31);
  const parts: THREE.BufferGeometry[] = [];
  const stems = lod === 0 ? 9 : lod === 1 ? 5 : 3;
  for (let i = 0; i < stems; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * 1.1;
    const h = 8 + r() * 4;
    const tilt = 0.06 + r() * 0.12;
    const stem = new THREE.CylinderGeometry(0.07, 0.1, h, 4, 1, true).translate(0, h / 2, 0).rotateZ(tilt).rotateY(a);
    parts.push(tag(stem.translate(Math.cos(a) * d, 0, Math.sin(a) * d), 1, 1.1));
    const off = d + h * tilt * 0.8;
    if (lod < 2) parts.push(tag(leafBlob(1.3, 2.2, 1.3, 0).translate(Math.cos(a) * off, h - 1.2, Math.sin(a) * off), 1, 0.9));
  }
  return mergeGeometries(parts, false) as THREE.BufferGeometry;
}

const BIOME_TREE = { palm: palmGeometry, jungle: jungleGeometry, birch: birchGeometry, acacia: acaciaGeometry } as const;
const BIOME_CONIFER = { cactus: cactusGeometry, bamboo: bambooGeometry } as const;

/**
 * Mode arbres : conifère existant recalé pour les arbres LiDAR — même sommet (CONIF_TOP) à tous les niveaux de
 * détail (le LOD2 montait à 14 m, le LOD1 à 11,6 m : saut de hauteur à la bascule) et houppier descendu à
 * CONIF_CROWN_BASE (fût nu de 30 % au lieu de 40 %). Mêmes triangles, simple déplacement des sommets.
 */
function treesConiferGeometry(lod: number): THREE.BufferGeometry {
  const g = coniferGeometry(lod);
  const pos = g.getAttribute('position');
  const leaf = g.getAttribute('leaf');
  let top = 0;
  for (let i = 0; i < pos.count; i++) top = Math.max(top, pos.getY(i));
  const base = 5;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (leaf.getX(i) > 0.5) pos.setY(i, CONIF_TOP - ((top - y) * (CONIF_TOP - CONIF_CROWN_BASE)) / (top - base));
    else pos.setY(i, (y * (CONIF_CROWN_BASE + 2)) / 7);
  }
  pos.needsUpdate = true;
  g.computeBoundingSphere();
  return g;
}

interface Chunk {
  key: string;
  tileId: string;
  cx: number;
  cz: number;
  /** Côté du bloc (m). */
  size: number;
  real: boolean;
  meshes: Array<{ kind: Kind; mesh: THREE.InstancedMesh }>;
  lod: number;
}

/**
 * Végétation instanciée par blocs de 250 m : feuillus et conifères placés selon le raster
 * de forêt, haies et arbres isolés dans les prés, animés par le vent (TSL).
 * Trois niveaux de détail selon la distance ; seuls les arbres proches projettent une ombre.
 */
export class Vegetation {
  readonly group = new THREE.Group();
  readonly windStrength = uniform(0.3);
  /** Direction vers laquelle souffle le vent (x, z), unitaire : les arbres ploient sous le vent. */
  readonly windDir = uniform(new THREE.Vector2(0.6, 0.8));
  private readonly leafA = colorUniform();
  private readonly leafB = colorUniform();
  private readonly leafC = colorUniform();
  private readonly larchA = colorUniform();
  private readonly larchB = colorUniform();
  /** 1 = feuillage complet, 0 = arbres nus (hiver). */
  private readonly leafAmount = uniform(1);
  private geos: Record<Kind, Array<THREE.BufferGeometry | null>>;
  private readonly mats: Record<'decid' | 'conif' | 'larch', THREE.MeshStandardNodeMaterial>;
  /** Haies et buissons réels (cartes de feuillage). */
  private readonly shrubMat: THREE.MeshStandardNodeMaterial;
  private readonly chunks = new Map<string, Chunk>();
  /**
   * Végétation réelle lointaine : au-delà de REAL_MID, une tuile dessine tous ses arbres en un seul
   * appel (silhouettes) au lieu d'une soixantaine de blocs de 125 m ; ses blocs sont alors masqués.
   */
  private readonly realFar = new Map<string, { mesh: THREE.InstancedMesh; x0: number; z0: number; size: number; far: boolean }>();
  /**
   * Changements de niveau de détail en attente, appliqués quelques-uns par image : chacun oblige three.js
   * à reconstruire le graphe de nœuds du bloc à l'image suivante (≈ 10 ms), et une tuile qui passe de
   * « loin » à « près » en bascule une centaine d'un coup (plus d'une demi-seconde figée).
   */
  private readonly pendingLod = new Map<THREE.InstancedMesh, { kind: Kind; lod: number; tileId: string }>();
  private q: QualitySettings;
  private readonly heightAt: (x: number, z: number) => number;
  /** Zones interdites (route principale). */
  private readonly avoid: (x: number, z: number) => boolean;
  /** Arbres réels : seulement la chaussée et son bord immédiat (les haies de bord de route restent). */
  private readonly avoidReal: (x: number, z: number) => boolean;
  /** Dégagement par rapport au ruban de l'itinéraire actif (absent en monde ouvert). */
  private readonly routeClear: Clearance | null;
  private readonly focus = new THREE.Vector3(1e9, 0, 1e9);
  /** Monde : penchant régional pour les conifères et limite des arbres (voir alpine.ts). */
  private regional: (x: number, z: number) => number = () => 0;
  private treelineM = alpineProfile('').treelineM;
  /** Biome du monde Poly : part d'arbres gardés (0–1) ; cactus ou bambous semés aussi hors des forêts. */
  private treeAmount = 1;
  private biomeConifer = false;
  /** Mode arbres (P2.3b-1) : étapes actives, null = coupé (rendu d'origine). */
  readonly trees: { a: boolean; b: boolean; c: boolean; d: boolean } | null = null;
  /** Mode arbres : matériau des feuillus LiDAR (paramètres par instance) et conifères recalés. */
  private treesMat: THREE.MeshStandardNodeMaterial | null = null;
  private treesConif: THREE.BufferGeometry[] | null = null;
  /** Chargement des tuiles réelles (mesures) : nombre, temps total et maximal (ms), arbres posés par espèce. */
  readonly realStats = { tiles: 0, ms: 0, maxMs: 0, decid: 0, conif: 0, edge: 0, young: 0 };

  /** Règles propres au monde chargé (à fixer avant le chargement des tuiles). */
  setWorld(id: string): void {
    this.regional = REGIONAL_CONIFERS[id] ?? (() => 0);
    this.treelineM = alpineProfile(id).treelineM;
    // Biome d'un monde Poly : autres essences (géométries des feuillus et des sapins), moins d'arbres.
    const biome = LOW_POLY ? polyLand(id)?.biome : undefined;
    this.treeAmount = biome?.trees ?? 1;
    this.biomeConifer = !!biome?.conifer;
    if (LOW_POLY) {
      const decid = biome?.tree ? [0, 1, 2].map(BIOME_TREE[biome.tree]) : [0, 1, 2].map(lowPolyDeciduousGeometry);
      const conif = biome?.conifer ? [0, 1, 2].map(BIOME_CONIFER[biome.conifer]) : [0, 1, 2].map(coniferGeometry);
      this.geos = { ...this.geos, decid, conif, larch: conif };
    }
    const trees = TREES_PARAMS && !LOW_POLY ? TREES_PARAMS : null;
    (this as { trees: typeof trees }).trees = trees;
    if (trees && !this.treesMat) {
      this.treesMat = this.treesMaterial(trees);
      this.treesConif = [0, 1, 2].map(treesConiferGeometry);
    }
  }

  constructor(q: QualitySettings, season: Season, heightAt: (x: number, z: number) => number, avoid: (x: number, z: number) => boolean, avoidReal: (x: number, z: number) => boolean = avoid, routeRoads: AvoidRoad[] = []) {
    this.q = q;
    this.heightAt = heightAt;
    this.avoid = avoid;
    this.avoidReal = avoidReal;
    this.routeClear = routeRoads.length ? roadClearance(routeRoads) : null;
    this.group.name = 'vegetation';
    const decid = [0, 1, 2].map(LOW_POLY ? lowPolyDeciduousGeometry : deciduousGeometry);
    const conif = [0, 1, 2].map(coniferGeometry);
    const shrub = LOW_POLY ? lowPolyShrubGeometry() : shrubGeometry();
    this.geos = {
      decid,
      conif,
      larch: conif,
      shrub: [shrub, shrub, null],
    };
    this.mats = { decid: this.material('decid'), conif: this.material('conif'), larch: this.material('larch') };
    this.shrubMat = shrubMaterial({ a: this.leafA.node, b: this.leafB.node, c: this.leafC.node, wind: this.windStrength });
    this.setSeason(season);
  }

  private materialFor(kind: Kind, mesh?: THREE.InstancedMesh): THREE.MeshStandardNodeMaterial {
    // Style jeu vidéo : les buissons sont des feuillus à facettes (même matériau, pas de cartes de feuilles).
    if (kind === 'shrub') return LOW_POLY ? this.mats.decid : this.shrubMat;
    // Mode arbres : feuillus LiDAR porteurs de paramètres par instance.
    if (kind === 'decid' && mesh?.instanceColor && this.treesMat) return this.treesMat;
    return this.mats[kind];
  }

  /** Géométrie et matériau d'un bloc selon le niveau de détail (null = masqué). */
  private applyLod(kind: Kind, mesh: THREE.InstancedMesh, lod: number): void {
    const conifNear = !!mesh.userData.treesConif;
    const geo = (conifNear && this.treesConif ? this.treesConif : this.geos[kind])[lod] ?? null;
    // Mode arbres : le modèle de conifère ne sert qu'au LOD0 ; plus loin, le bloc feuillu dessine ses conifères en
    // cônes (paramètre x : 300 + échelle = cône, 600 + échelle = masqué).
    mesh.visible = geo !== null && (!conifNear || lod === 0);
    const conifIdx = mesh.userData.conifIdx as number[] | undefined;
    if (conifIdx && mesh.instanceColor) {
      const a = mesh.instanceColor.array as Float32Array;
      for (const k of conifIdx) a[k * 3] = (((a[k * 3] as number) - 300) % 300) + (lod === 0 ? 600 : 300);
      mesh.instanceColor.needsUpdate = true;
    }
    if (geo) mesh.geometry = geo;
    mesh.material = this.materialFor(kind, mesh);
    mesh.castShadow = lod === 0;
    mesh.receiveShadow = lod === 0;
    mesh.computeBoundingSphere();
  }

  setSeason(season: Season): void {
    const themed = LOW_POLY ? polyLand(activePolyWorld())?.theme.leaves : undefined;
    const [a, b, c] = themed ? themed[season] : (LOW_POLY ? LEAVES_LOWPOLY : LEAVES)[season];
    this.leafA.set(a);
    this.leafB.set(b);
    this.leafC.set(c);
    this.leafAmount.value = season === 'winter' ? 0 : 1;
    this.larchA.set(LARCH[season][0]);
    this.larchB.set(LARCH[season][1]);
    this.ezNear?.markDirty();
  }

  setQuality(q: QualitySettings): void {
    this.q = q;
  }

  private material(kind: 'decid' | 'conif' | 'larch'): THREE.MeshStandardNodeMaterial {
    const conifer = kind !== 'decid';
    const m = new THREE.MeshStandardNodeMaterial();
    // Style jeu vidéo : facettes visibles (normales de face, les normales sphériques sont ignorées).
    m.flatShading = LOW_POLY;
    const fruitAttr = attribute<'float'>('leaf');
    // Fruits (leaf = 2) : feuillage ailleurs que sur les arbres fruitiers.
    const leaf = fruitAttr.min(1);
    const shade = attribute<'float'>('shade');
    const h = hash(instanceIndex);
    const h2 = hash(instanceIndex.add(7));
    // Attention : dans un InstancedMesh, positionLocal contient déjà la transformation d'instance
    // (position monde de l'arbre). Les calculs « locaux » partent donc de l'attribut brut.
    const raw = attribute<'vec3'>('position');
    // Balancement : proportionnel au carré de la hauteur propre de l'arbre (0 au pied), phase
    // aléatoire par arbre, rafales lentes ; quelques centimètres en tête d'arbre.
    const y = raw.y.max(0);
    const gust = sin(time.mul(0.35).add(h.mul(6.28))).mul(0.5).add(0.5);
    // Flexion sous le vent (moyenne non nulle, dans le sens du vent) + oscillation autour, plus un
    // léger balancement transversal ; le feuillage frémit en plus (haute fréquence).
    const bend = y.mul(y).mul(0.0012).mul(this.windStrength);
    const osc = sin(time.mul(float(1.3).add(h2.mul(0.6))).add(h.mul(40)));
    const along = bend.mul(gust.mul(0.7).add(0.3)).mul(osc.mul(0.45).add(0.75));
    const across = bend.mul(sin(time.mul(0.9).add(h.mul(17)))).mul(0.25);
    const flutter = sin(time.mul(7).add(raw.x.mul(3)).add(raw.z.mul(2))).mul(0.03).mul(leaf).mul(this.windStrength);
    const wd = this.windDir;
    const offset: THREE.Node<'vec3'> = vec3(wd.x.mul(along).sub(wd.y.mul(across)).add(flutter), 0, wd.y.mul(along).add(wd.x.mul(across)).add(flutter.mul(0.5)));
    m.positionNode = positionLocal.add(offset);
    let cardTone: THREE.Node<'float'> = float(1);
    if (!conifer) {
      // Hiver : le houppier devient une masse de rameaux nus, gris-brun et ajourée (motif fixe
      // dans l'espace, un peu plus d'un tiers écarté). Le rétracter vers le tronc ne marche pas :
      // l'échelle propre à chaque arbre (houppier mesuré, souvent large et bas) n'est pas connue
      // ici, et l'arbre devenait un disque plat.
      // Coordonnées monde (grandes valeurs) : hash classique, celui de TSL y dégénère.
      const cellW = floor(positionWorld.mul(5)).mod(1024);
      const twig = step(0.38, fract(sin(dot(cellW, vec3(12.9898, 78.233, 37.719))).mul(43758.5453)));
      // Cartes de feuilles (P2.3f) : feuilles découpées, cartes absentes en hiver.
      const cardD = varying(attribute<'vec3'>('cardData'));
      const cardV = cardD.z;
      const lc = leafCard(cardD.xy, cardV, positionWorld.sub(cameraPosition).length());
      const cardA = lc.x.mul(mix(float(1), this.leafAmount, step(0.5, cardV)));
      m.opacityNode = mix(float(1), mix(twig, float(1), this.leafAmount), leaf).mul(cardA);
      cardTone = leafTone(lc.y);
      m.alphaTest = 0.5;
    }
    const wood = color('#4a3a2c');
    const leafCol =
      kind === 'larch'
        ? mix(this.larchA.node, this.larchB.node, h)
        : conifer
          ? LOW_POLY
            ? mix(color('#3c7a3a'), color('#4c8c42'), h)
            : mix(color('#2f4a2c'), color('#3d5a33'), h)
          : mix(mix(this.leafA.node, this.leafB.node, smoothstep(0.2, 0.8, h)), this.leafC.node, smoothstep(0.65, 0.95, h2));
    let col = mix(wood, leafCol, leaf).mul(shade).mul(h2.mul(LOW_POLY ? 0.12 : 0.25).add(LOW_POLY ? 0.94 : 0.85));
    if (LOW_POLY && !conifer) col = mix(col, color(FRUIT), step(1.5, fruitAttr).mul(step(0.62, h)).mul(this.leafAmount));
    m.colorNode = varying(col).mul(cardTone);
    m.roughnessNode = float(0.9);
    m.metalnessNode = float(0);
    // Contre-jour : les feuilles s'illuminent quand le soleil est derrière elles.
    if (!LOW_POLY) m.outputNode = backlitOutput(varying(leafCol.mul(shade)) as unknown as Vec3Node, varying(leaf));
    return m;
  }

  /**
   * Mode arbres (P2.3b-1) : matériau des feuillus LiDAR, blocs et silhouettes de tuile. Mêmes vent, saisons, rameaux
   * d'hiver et contre-jour que `material('decid')`, plus, selon les étapes :
   * - B : houppier descendu vers le sol (sommet fixe : hauteur LiDAR conservée), bosses et léger penché propres à
   *   chaque arbre, tronc aminci (il grossissait avec la largeur du houppier) ;
   * - C : conifères des silhouettes lointaines (le feuillu LOD2 prend la forme d'un cône, couleurs persistantes) ;
   * - A : amas de feuillage sous 150 m (relief par la normale, creux plus sombres, nuances de teinte), en coordonnées
   *   du modèle : le motif suit l'arbre, sans grésillement quand la caméra bouge. Au-delà, rien n'est évalué.
   * Les paramètres par arbre viennent d'`instanceColor` (voir TREE_POS_OFFSET) ; la couleur est divisée par
   * `instanceColor` pour annuler la multiplication automatique de three.js. La teinte de chaque arbre est tirée de sa
   * position (et non de son rang dans le bloc) : elle ne change plus entre bloc et silhouette ni au rechargement.
   */
  private treesMaterial(steps: { a: boolean; b: boolean; c: boolean }): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial();
    const leaf = attribute<'float'>('leaf').min(1);
    const shade = attribute<'float'>('shade');
    const raw = attribute<'vec3'>('position');
    // Paramètres de l'instance (attribut d'instance, assigné par three.js avant positionNode).
    const ic = varyingProperty('vec3', 'vInstanceColor') as unknown as THREE.Node<'vec3'>;
    const tx = ic.y.sub(TREE_POS_OFFSET);
    const tz = ic.z.sub(TREE_POS_OFFSET);
    const isCon = steps.c ? step(250, ic.x) : float(0);
    // Graine de l'arbre tirée de sa position (petites valeurs : le hash TSL dégénère sur les grandes coordonnées).
    const cellT = floor(vec2(tx, tz)).mod(1024);
    const seed = fract(sin(dot(cellT, vec2(12.9898, 78.233))).mul(43758.5453));
    const seed2 = fract(seed.mul(7.13).add(0.37));

    // Vent : identique au matériau d'origine (phase par arbre tirée de la graine stable).
    const y = raw.y.max(0);
    const gust = sin(time.mul(0.35).add(seed.mul(6.28))).mul(0.5).add(0.5);
    const bend = y.mul(y).mul(0.0012).mul(this.windStrength);
    const osc = sin(time.mul(float(1.3).add(seed2.mul(0.6))).add(seed.mul(40)));
    const along = bend.mul(gust.mul(0.7).add(0.3)).mul(osc.mul(0.45).add(0.75));
    const across = bend.mul(sin(time.mul(0.9).add(seed.mul(17)))).mul(0.25);
    const flutter = sin(time.mul(7).add(raw.x.mul(3)).add(raw.z.mul(2))).mul(0.03).mul(leaf).mul(this.windStrength);
    const wd = this.windDir;
    let offset: THREE.Node<'vec3'> = vec3(wd.x.mul(along).sub(wd.y.mul(across)).add(flutter), 0, wd.y.mul(along).add(wd.x.mul(across)).add(flutter.mul(0.5)));

    let staticDec: THREE.Node<'vec3'> | null = null;
    if (steps.b || steps.c) {
      // Vecteur horizontal pied → sommet du gabarit, en mètres monde (rotation et échelle de l'instance comprises).
      const rel = positionLocal.xz.sub(vec2(tx, tz));
      const rawR = raw.xz.length().max(0.04);
      const sxz = rel.length().div(rawR);
      let dec: THREE.Node<'vec3'> = vec3(0, 0, 0);
      if (steps.b) {
        // Houppier : y' = haut − (haut − y)·k, en mètres monde A·(haut − y) avec A = échelle verticale × (1 − k).
        const a = ic.x.sub(200);
        let dy: THREE.Node<'float'> = a.mul(float(DECID_TOP).sub(raw.y)).mul(leaf);
        if (TREE_EDGE) {
          // P2.3e : bas de couronne plus ou moins haut selon l'arbre (± ≈ 0,5 m par mètre d'échelle, sommet fixe), au lieu
          // d'une ligne de houppiers régulière au-dessus d'une colonnade de fûts.
          dy = dy.add(sxz.mul(float(DECID_TOP).sub(raw.y)).mul(leaf).mul(seed2.sub(0.45).mul(0.34)));
        }
        // Bosses (± 10 % du rayon, propres à l'arbre) et léger penché du houppier (≤ 0,35 m), feuillage seulement.
        const lobe = sin(raw.x.mul(0.55).add(seed.mul(31))).mul(cos(raw.z.mul(0.5).sub(seed.mul(17)))).mul(0.09).add(sin(raw.y.mul(0.7).add(seed2.mul(9))).mul(0.04));
        const lean = smoothstep(DECID_TOP * 0.38, DECID_TOP, raw.y).mul(0.35).mul(seed2);
        const leanDir = vec2(cos(seed.mul(18.85)), sin(seed.mul(18.85)));
        // Tronc : rayon ramené vers ≈ 0,9 / √(échelle horizontale) (il grossissait avec la largeur du houppier).
        let tf: THREE.Node<'float'> = float(0.9).div(sxz.max(0.2).sqrt()).clamp(0.5, 1.1);
        let dxz = rel.mul(lobe.mul(leaf)).add(leanDir.mul(lean.mul(leaf)));
        if (TREE_EDGE) {
          // P2.3e : fût plus ou moins épais selon l'arbre, courbé vers le penché du houppier, légère ondulation.
          tf = tf.mul(seed.mul(0.55).add(0.75));
          const ty = raw.y.div(5.5).clamp(0, 1.4);
          const perp = vec2(leanDir.y.negate(), leanDir.x);
          const curve = leanDir.mul(ty.mul(ty).mul(seed2.mul(0.35).add(0.1))).add(perp.mul(sin(raw.y.mul(0.9).add(seed.mul(6.28))).mul(0.07)));
          dxz = dxz.add(curve.mul(float(1).sub(leaf)));
        }
        dxz = dxz.add(rel.mul(tf.sub(1)).mul(float(1).sub(leaf)));
        dec = vec3(dxz.x, dy, dxz.y);
      }
      if (steps.c) {
        // Conifère des silhouettes (gabarit feuillu LOD2 : boule de centre 7,6 m, rayon 4,2 m, aplatie à 0,82) remis en
        // cône : moitié basse → disque de base, moitié haute → flanc ; tronc ramené sous le houppier.
        const hidden = step(550, ic.x);
        const syc = ic.x.sub(300).sub(hidden.mul(300));
        const d = vec3(raw.x, raw.y.sub(7.6).div(0.82), raw.z).normalize();
        const up = d.y.max(0);
        const yNew = select(d.y.lessThan(0), float(CONIF_CROWN_BASE).add(d.y.mul(0.5)), float(CONIF_CROWN_BASE).add(up.mul(CONIF_TOP - CONIF_CROWN_BASE)));
        const rNew = select(d.y.lessThan(0), d.xz.length().mul(CONIF_RADIUS), float(1).sub(up).mul(CONIF_RADIUS)).add(0.15);
        const yWood = raw.y.mul((CONIF_CROWN_BASE + 1) / 5.5);
        const yC = mix(yWood, yNew, leaf);
        const rFactor = mix(float(0.7), rNew.div(rawR), leaf);
        const con = mix(vec3(rel.x.mul(rFactor.sub(1)), syc.mul(yC.sub(raw.y)), rel.y.mul(rFactor.sub(1))), vec3(rel.x.negate(), syc.mul(raw.y).negate(), rel.y.negate()), hidden);
        dec = mix(dec, con, isCon) as unknown as THREE.Node<'vec3'>;
      }
      offset = offset.add(dec);
      // Déformation fixe : reportée sur la position de l'image précédente, sinon les vecteurs de mouvement (TRAA)
      // voient bouger un arbre immobile et le feuillage grésille caméra arrêtée.
      staticDec = dec;
    }
    const finalOffset = offset;
    const prevDec = staticDec;
    // Vrais arbres (`?eztree=0` pour couper) : feuillus remplacés par ezTreeNear.ts (position réelle du coureur `ezFocus`) ;
    // repliés en un point sous le sol en deçà de la bande de fondu lointaine, tramés dans la bande ; conifères gardés.
    const ezDist = EZ_TREES ? vec2(tx, tz).sub(this.ezFocus.xz).length() : null;
    const ezHidden = ezDist ? step(ezDist, float(EZ_IMPOSTOR_M - FAR_BAND - 1)).mul(float(1).sub(isCon)) : null;
    m.positionNode = Fn((builder: THREE.NodeBuilder) => {
      if (prevDec && (builder as unknown as { needsPreviousData(): boolean }).needsPreviousData()) positionPrevious.addAssign(prevDec);
      const pos = positionLocal.add(finalOffset);
      return ezHidden ? mix(pos, vec3(tx, -10000, tz), ezHidden) : pos;
    })();

    // Rameaux d'hiver ajourés (feuillus seulement), comme le matériau d'origine.
    const cellW = floor(positionWorld.mul(5)).mod(1024);
    const twig = step(0.38, fract(sin(dot(cellW, vec3(12.9898, 78.233, 37.719))).mul(43758.5453)));
    const leafV = varying(leaf);
    const isConV = varying(isCon);
    // Cartes de feuilles (P2.3f) : feuilles découpées, cartes absentes en hiver.
    const cardD = varying(attribute<'vec3'>('cardData'));
    const cardV = cardD.z;
    const lc = leafCard(cardD.xy, cardV, positionWorld.sub(cameraPosition).length());
    const cardA = lc.x.mul(mix(float(1), this.leafAmount, step(0.5, cardV)));
    // vrais arbres : dans la bande de fondu lointaine, part tramée des arbres du jeu (complète celle des imposteurs)
    const ezShow = ezDist ? mix(step(float(1).sub(ezFarWeight(varying(ezDist))), ezDither()), float(1), isConV) : float(1);
    m.opacityNode = mix(float(1), mix(twig, float(1), this.leafAmount), leafV.mul(float(1).sub(isConV))).mul(cardA).mul(ezShow);
    m.alphaTest = 0.5;

    // Couleur par arbre (graine stable), écorce gris-brun un peu plus claire que l'ancien brun presque noir ; P2.3e :
    // écorce propre à chaque arbre (gris clair à brun), pied plus sombre.
    const wood = TREE_EDGE ? mix(color('#4a3d31'), color('#6b5b4b'), seed2).mul(smoothstep(0, 1.6, raw.y).mul(0.22).add(0.78)) : color('#574b40');
    const decidCol = mix(mix(this.leafA.node, this.leafB.node, smoothstep(0.2, 0.8, seed)), this.leafC.node, smoothstep(0.65, 0.95, seed2));
    const conifCol = mix(color('#2f4a2c'), color('#3d5a33'), seed);
    const leafCol = mix(decidCol, conifCol, isCon);
    const col = mix(wood, leafCol, leaf).mul(shade).mul(seed2.mul(0.25).add(0.85));

    let tint: THREE.Node<'vec3'> = vec3(1, 1, 1);
    if (CROWN_LOOK) {
      // Grain de feuillage (P2.3d) : touffes de ≈ 12 cm plus ou moins éclairées, en coordonnées du modèle (le motif suit
      // l'arbre, sans grésillement) ; sous 35 m seulement, une teinte unie au-delà. Un hash, aucun bruit. (Des cellules
      // de 30 cm se lisaient comme des pixels carrés en gros plan.)
      const camD = positionWorld.sub(cameraPosition).length();
      const grainK = float(1).sub(smoothstep(18, 35, camD)).mul(leafV).mul(float(1).sub(isConV));
      const cg = floor(varying(raw).mul(8)).mod(1024);
      const gh = fract(sin(dot(cg, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
      tint = vec3(1, 1, 1).mul(mix(float(1), gh.mul(0.22).add(0.89), grainK)) as unknown as THREE.Node<'vec3'>;
    }
    if (steps.a) {
      const rawV = varying(raw);
      const seedV = varying(seed);
      const camDist = positionWorld.sub(cameraPosition).length();
      const nearK = float(1).sub(smoothstep(110, 150, camDist));
      const fineK = float(1).sub(smoothstep(15, 40, camDist));
      const packed = Fn(() => {
        const out = vec4(1, 1, 1, 0).toVar();
        If(nearK.greaterThan(0.001).and(leafV.greaterThan(0.5)).and(isConV.lessThan(0.5)), () => {
          // Amas (≈ 1,2 m) : bruit de gradient seuillé, en dômes arrondis séparés de creux ; sous-amas (≈ 0,6 m)
          // évalués sous 40 m seulement. Deux bruits par pixel (les cellules de Worley 3D en coûtaient 54).
          const q = rawV.mul(1.0).add(seedV.mul(37));
          const n1 = mx_noise_float(q);
          const n2 = float(0).toVar();
          If(fineK.greaterThan(0.001), () => {
            n2.assign(mx_noise_float(q.mul(2.3).add(5.3)).mul(fineK));
          });
          const clump = smoothstep(-0.25, 0.3, n1.mul(0.8).add(n2.mul(0.35)));
          // Creux plus sombres, cœurs d'amas un peu plus clairs et plus chauds (moyenne ≈ 1 : pas de saut au fondu).
          const cav = clump.sub(0.5).mul(0.55).add(1);
          const hue = vec3(n1.mul(0.04).add(1), n1.mul(0.015).add(1), n1.mul(-0.05).add(1));
          out.assign(vec4(mix(vec3(1, 1, 1), hue.mul(cav), nearK), clump.mul(0.3).mul(nearK)));
        });
        return out;
      })();
      tint = tint.mul(packed.xyz) as unknown as THREE.Node<'vec3'>;
      // Normale par les dérivées écran de la hauteur des amas (comme le sol proche, hors du bloc conditionnel).
      const h = packed.w;
      const sx = positionView.dFdx();
      const sy = positionView.dFdy();
      const r1 = sy.cross(normalView);
      const r2 = normalView.cross(sx);
      const det = sx.dot(r1).mul(faceDirection);
      const grad = det.sign().mul(r1.mul(h.dFdx()).add(r2.mul(h.dFdy())));
      m.normalNode = det.abs().mul(normalView).sub(grad).normalize();
    }
    // three.js multiplie la couleur par instanceColor (nos paramètres) : on l'annule.
    m.colorNode = varying(col).mul(tint).mul(leafTone(lc.y)).div(ic);
    m.roughnessNode = float(0.9);
    m.metalnessNode = float(0);
    m.outputNode = backlitOutput(varying(leafCol.mul(shade)) as unknown as Vec3Node, leafV);
    return m;
  }

  /** Distance (m) jusqu'à laquelle la végétation réelle est détaillée (préréglage graphique). */
  private get realMid(): number {
    return this.q.vegDetailM || REAL_MID;
  }

  private lodFor(c: Pick<Chunk, 'cx' | 'cz' | 'size' | 'real'>): number {
    const x = (c.cx + 0.5) * c.size;
    const z = (c.cz + 0.5) * c.size;
    const d = Math.hypot(x - this.focus.x, z - this.focus.z) - c.size * 0.7;
    if (c.real) return d < REAL_NEAR ? 0 : d < this.realMid ? 1 : 2;
    return d < LOD_NEAR ? 0 : d < LOD_MID ? 1 : 2;
  }

  /**
   * Végétation réelle (tuile enrichie au LiDAR HD) : un arbre par sommet mesuré, à sa hauteur et
   * à la largeur de son houppier, haies et buissons ; aucun semis aléatoire.
   */
  private *addRealTileSteps(tile: LoadedTile): Generator<void> {
    const t0 = performance.now();
    const f = tile.features;
    const T = this.trees;
    // Les arbres mesurés au LiDAR peuvent surplomber n'importe quelle route : aucun tronc sur la chaussée
    // d'une route ou d'une piste dessinée (l'itinéraire actif est déjà exclu par avoidReal).
    const onRoad = roadAvoidance(drawnRoads(f.roads ?? []));
    // ni houppier ni buisson au-dessus de la chaussée : arbre écarté de la route, houppier rétréci au besoin
    const clear = nearestClearance(roadClearance(drawnRoads(f.roads ?? [])), this.routeClear);
    // Taille des blocs d'instanciation selon la qualité : plus grands, moins d'appels de dessin.
    const chunkM = this.q.realChunk || REAL_CHUNK;
    const per = new Map<string, Map<Kind, THREE.Matrix4[]>>();
    // Mode arbres : paramètres par instance des feuillus (blocs) et des silhouettes, dans l'ordre des matrices.
    const perParams = new Map<string, number[]>();
    const farParams: number[] = [];
    const m = new THREE.Matrix4();
    const qn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const sc = new THREE.Vector3();
    const p = new THREE.Vector3();
    const push = (kind: Kind, x: number, z: number) => {
      if (this.treeAmount < 1 && seedAt(x + 0.37, z - 0.91) > this.treeAmount) return;
      const key = `${Math.floor(x / chunkM)}_${Math.floor(z / chunkM)}`;
      let b = per.get(key);
      if (!b) per.set(key, (b = new Map()));
      let list = b.get(kind);
      if (!list) b.set(kind, (list = []));
      list.push(m.clone());
    };
    const pushParams = (x: number, z: number, a: number, x1: number, z1: number) => {
      const key = `${Math.floor(x / chunkM)}_${Math.floor(z / chunkM)}`;
      let list = perParams.get(key);
      if (!list) perParams.set(key, (list = []));
      list.push(a, x1 + TREE_POS_OFFSET, z1 + TREE_POS_OFFSET);
    };
    const farTrees: THREE.Matrix4[] = [];
    // pseudo-aléa stable par position (même arbre à chaque chargement)
    const seedAt = (x: number, z: number) => Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
    const trees = f.trees ?? [];
    // Mode arbres, étape B : voisins de chaque arbre mesuré (dégagement : lisière, haie, arbre isolé).
    const counts = T?.b ? neighbourCounts(trees) : null;
    // P2.3b-2b : rasters forêt (canal 0) et voies (canal 5) pour reconnaître les lisières
    const forestAt = (x: number, z: number) => splatAt(tile, 0, x, z);
    const roadAt = (x: number, z: number) => splatAt(tile, 5, x, z);
    // P2.3e : jeunes pousses devant les arbres de lisière, côté ouvert (pente du masque forestier), houppier jusqu'au
    // sol : elles masquent la colonnade de fûts. Ajoutées aux feuillus du même bloc (aucun objet ni appel de dessin de
    // plus), absentes des silhouettes lointaines.
    const youngM = new THREE.Matrix4();
    const youngP = new THREE.Vector3();
    const youngQ = new THREE.Quaternion();
    const youngS = new THREE.Vector3();
    const youngAt = (x: number, z: number, radius: number, strength: number, s: number) => {
      // lisières franches seulement, une pousse pour deux arbres environ (103 000 pousses pour 178 000 feuillus à Billom
      // sans cette limite : trop de triangles)
      const count = strength > 0.6 && s < 0.5 ? 1 : 0;
      let gx = forestAt(x - 6, z) - forestAt(x + 6, z);
      let gz = forestAt(x, z - 6) - forestAt(x, z + 6);
      const gl = Math.hypot(gx, gz);
      if (gl < 0.05) {
        gx = Math.cos(s * 6.283);
        gz = Math.sin(s * 6.283);
      } else {
        gx /= gl;
        gz /= gl;
      }
      for (let k = 0; k < count; k++) {
        const sk = (s * 7.31 + k * 0.37) % 1;
        const ang = Math.atan2(gz, gx) + (sk - 0.5) * 1.6;
        const dist = radius * (0.9 + 0.6 * sk);
        const yr = 1.1 + 0.9 * sk;
        const fit = fitCrown(clear, x + Math.cos(ang) * dist, z + Math.sin(ang) * dist, yr, MAX_SHIFT);
        if (!fit || this.avoidReal(fit[0], fit[1]) || onRoad(fit[0], fit[1], 0.6)) continue;
        const [yx, yz, yroom] = fit;
        const yy = this.heightAt(yx, yz);
        if (!Number.isFinite(yy)) continue;
        const yh = 2.6 + 2.2 * ((sk * 3.7) % 1);
        const ysy = yh / DECID_TOP;
        // vecteurs propres : p, qn et sc portent encore l'arbre de lisière en cours
        youngP.set(yx, yy - 0.1, yz);
        youngQ.setFromAxisAngle(up, sk * Math.PI * 2);
        youngS.set(yroom / SEEDED_CROWN.decid, ysy, yroom / SEEDED_CROWN.decid);
        youngM.compose(youngP, youngQ, youngS);
        m.copy(youngM);
        push('decid', yx, yz);
        pushParams(yx, yz, 200 + ysy * (1 - 0.92 / DECID_FRAC), yx, yz);
        this.realStats.young++;
      }
    };
    for (let i = 0; i + 3 < trees.length; i += 4) {
      // Placement découpé (file de travail du monde) : 256 arbres par pas ; les blocs ne sont créés qu'au dernier.
      if ((i & 1023) === 0) yield;
      const x0 = trees[i] as number;
      const z0 = trees[i + 1] as number;
      const h0 = trees[i + 2] as number;
      const cr = trees[i + 3] as number;
      if (this.avoidReal(x0, z0) || onRoad(x0, z0, 0.6)) continue;
      // houppier mesuré ; un arbre élancé (peuplier, jeune arbre) reste un feuillus étroit, borné
      // pour ne pas devenir une aiguille
      const crown = Math.max(cr, 0.8, h0 / SLENDER / 1.6) * CROWN_EXTENT;
      const fit = fitCrown(clear, x0, z0, crown, MAX_SHIFT);
      // houppier réduit de plus de moitié : l'arbre serait une perche, on ne le garde pas
      if (!fit || fit[2] < Math.max(0.8, crown * 0.45)) continue;
      const [x, z, room] = fit;
      // houppier rétréci : arbre un peu moins haut, pour garder une silhouette d'arbre
      const h = h0 * (0.6 + 0.4 * (room / crown));
      const y = this.heightAt(x, z);
      if (!Number.isFinite(y)) continue;
      const seed = seedAt(x0, z0);
      p.set(x, y - 0.15, z);
      qn.setFromAxisAngle(up, seed * Math.PI * 2);
      if (!T) {
        const sxz = room / SEEDED_CROWN.decid;
        sc.set(sxz, h / REAL_TREE_H, sxz);
        m.compose(p, qn, sc);
        push('decid', x, z);
        farTrees.push(m.clone());
        continue;
      }
      // Mode arbres. Étape C : conifère si la carte des résineux OSM l'indique (part déterministe par arbre).
      let conifer = false;
      if (T.c) {
        const resinous = splatAt(tile, 8, x0, z0);
        if (resinous >= 0.3) conifer = seedAt(z0 + 0.71, x0 - 0.13) < coniferShare(resinous, fbm(x0 / 70 + 11, z0 / 70 - 7, 2), h0 / Math.max(cr, 0.8));
      }
      if (conifer) {
        const sxz = coniferRadius(h, room) / CONIF_RADIUS;
        const sy = h / CONIF_TOP;
        sc.set(sxz, sy, sxz);
        m.compose(p, qn, sc);
        // modèle de conifère existant au LOD0 ; au-delà, cône tiré du gabarit feuillu dans le bloc feuillu
        // (aucun objet ni appel de dessin de plus quand le bloc n'est pas proche)
        push('conif', x, z);
        push('decid', x, z);
        pushParams(x, z, 300 + sy, x, z);
        farTrees.push(m.clone());
        farParams.push(300 + sy, x + TREE_POS_OFFSET, z + TREE_POS_OFFSET);
        this.realStats.conif++;
        continue;
      }
      // Étape B : sommet du gabarit à la hauteur mesurée (il la dépassait de 10 à 18 %), houppier plus profond
      // quand l'arbre est dégagé ou très large, galettes bornées (voir treeShape.ts).
      let radius = room;
      let sy = h / REAL_TREE_H;
      let a = 0;
      if (T.b && counts) {
        const open = openness(counts[i / 4] as number, insideShare(x0, z0, tile.x0, tile.z0, tile.size));
        const fitC = crownFit(h, room, open, seedAt(x0 + 3.1, z0 - 1.7));
        radius = fitC.radius;
        sy = h / DECID_TOP;
        let frac = fitC.frac;
        // P2.3b-2b : arbre de lisière (forêt OSM qui s'ouvre sur un champ, une route ou un chemin) → jupe
        if (T.d) {
          const edge = edgeAt(forestAt, roadAt, x0, z0);
          // Le voisinage LiDAR complète le masque forestier hors des alignements routiers.
          const partial = openSkirt(open);
          const clearance = partial > edge ? clear(x, z) : null;
          const strength = clearance && clearance.d < 8 ? edge : Math.max(edge, partial);
          if (strength > 0) {
            frac = skirtFrac(frac, h, strength);
            this.realStats.edge++;
            if (TREE_EDGE) youngAt(x, z, radius, strength, seedAt(x0 - 5.3, z0 + 2.9));
          }
        }
        a = sy * (1 - frac / DECID_FRAC);
      }
      const sxz = radius / SEEDED_CROWN.decid;
      sc.set(sxz, sy, sxz);
      m.compose(p, qn, sc);
      push('decid', x, z);
      pushParams(x, z, 200 + a, x, z);
      farTrees.push(m.clone());
      farParams.push(200 + a, x + TREE_POS_OFFSET, z + TREE_POS_OFFSET);
      this.realStats.decid++;
    }
    const shrubs = f.shrubs ?? [];
    for (let i = 0; i + 2 < shrubs.length; i += 3) {
      if (i % 768 === 0) yield;
      const x0 = shrubs[i] as number;
      const z0 = shrubs[i + 1] as number;
      const h = shrubs[i + 2] as number;
      if (this.avoidReal(x0, z0) || onRoad(x0, z0, 0.3)) continue;
      const seed = seedAt(x0 + 0.37, z0);
      const w = 0.95 + seed * 0.35;
      // haie de bord de route : reculée d'au plus 1 m, sinon écartée si elle mord la chaussée
      const fit = fitCrown(clear, x0 + (seed - 0.5) * 0.6, z0 + (seed - 0.5) * 0.6, SHRUB_R * w, 1);
      if (!fit || fit[2] < SHRUB_R * w * 0.8) continue;
      const [x, z] = fit;
      const y = this.heightAt(x, z);
      if (!Number.isFinite(y)) continue;
      p.set(x, y - 0.05, z);
      qn.setFromAxisAngle(up, seed * Math.PI * 2);
      sc.set(w, h, w);
      m.compose(p, qn, sc);
      push('shrub', x, z);
    }
    for (const [key, bucket] of per) {
      const [cx, cz] = key.split('_').map(Number) as [number, number];
      const chunk: Chunk = { key: `${tile.id}:r${key}`, tileId: tile.id, cx, cz, size: chunkM, real: true, meshes: [], lod: 0 };
      chunk.lod = this.lodFor(chunk);
      for (const [kind, list] of bucket) {
        const im = new THREE.InstancedMesh(this.geos[kind][0] as THREE.BufferGeometry, this.materialFor(kind), list.length);
        list.forEach((mat, k) => im.setMatrixAt(k, mat));
        im.instanceMatrix.needsUpdate = true;
        if (T && kind === 'decid') {
          const params = new Float32Array(perParams.get(key) as number[]);
          im.instanceColor = new THREE.InstancedBufferAttribute(params, 3);
          // conifères du bloc : basculés entre cône (LOD1-2) et masqué (LOD0, modèle de conifère) par applyLod
          const conifIdx: number[] = [];
          for (let k = 0; k < list.length; k++) if ((params[k * 3] as number) > 250) conifIdx.push(k);
          if (conifIdx.length) im.userData.conifIdx = conifIdx;
        }
        if (T && kind === 'conif') im.userData.treesConif = true;
        this.applyLod(kind, im, chunk.lod);
        this.group.add(im);
        chunk.meshes.push({ kind, mesh: im });
      }
      this.chunks.set(chunk.key, chunk);
    }
    // silhouettes de toute la tuile, pour le lointain (un seul appel de dessin)
    if (farTrees.length) {
      const im = new THREE.InstancedMesh(this.geos.decid[2] as THREE.BufferGeometry, this.mats.decid, farTrees.length);
      farTrees.forEach((mat, k) => im.setMatrixAt(k, mat));
      im.instanceMatrix.needsUpdate = true;
      if (T && this.treesMat) {
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(farParams), 3);
        im.material = this.treesMat;
      }
      im.computeBoundingSphere();
      this.group.add(im);
      this.realFar.set(tile.id, { mesh: im, x0: tile.x0, z0: tile.z0, size: tile.size, far: false });
      this.setTileFar(tile.id, this.isFar(tile.x0, tile.z0, tile.size), true);
    }
    const ms = performance.now() - t0;
    this.realStats.tiles++;
    this.realStats.ms += ms;
    this.realStats.maxMs = Math.max(this.realStats.maxMs, ms);
  }

  /** Tuile entièrement à plus de REAL_MID du coureur. */
  private isFar(x0: number, z0: number, size: number): boolean {
    const dx = Math.max(x0 - this.focus.x, 0, this.focus.x - (x0 + size));
    const dz = Math.max(z0 - this.focus.z, 0, this.focus.z - (z0 + size));
    return Math.hypot(dx, dz) > this.realMid;
  }

  /**
   * Bascule une tuile réelle entre silhouettes d'ensemble (loin) et blocs détaillés (près). Vers « près »,
   * les blocs apparaissent par étapes (voir `pendingLod`) et les silhouettes restent jusqu'au dernier ;
   * `now` : tout de suite (tuile construite au chargement).
   */
  private setTileFar(tileId: string, far: boolean, now = false): void {
    const t = this.realFar.get(tileId);
    if (!t) return;
    t.far = far;
    if (far || now) t.mesh.visible = far;
    for (const c of this.chunks.values()) {
      if (c.tileId !== tileId) continue;
      for (const { kind, mesh } of c.meshes) {
        if (far) {
          mesh.visible = false;
          this.pendingLod.delete(mesh);
        } else if (now) this.applyLod(kind, mesh, c.lod);
        else this.pendingLod.set(mesh, { kind, lod: c.lod, tileId });
      }
    }
  }

  /** Applique quelques changements de niveau de détail en attente ; masque les silhouettes des tuiles prêtes. */
  private drainLod(): void {
    if (!this.pendingLod.size) return;
    let n = 0;
    for (const [mesh, p] of this.pendingLod) {
      if (n >= LOD_PER_FRAME) break;
      this.pendingLod.delete(mesh);
      // Bloc déchargé, ou tuile repassée au loin entre-temps.
      if (!mesh.parent || this.realFar.get(p.tileId)?.far) continue;
      this.applyLod(p.kind, mesh, p.lod);
      n++;
    }
    const waiting = new Set<string>();
    for (const p of this.pendingLod.values()) waiting.add(p.tileId);
    for (const [id, t] of this.realFar) if (!t.far && t.mesh.visible && !waiting.has(id)) t.mesh.visible = false;
  }

  /** Place les arbres d'une tuile (déterministe) et crée ses blocs instanciés. */
  addTile(tile: LoadedTile): void {
    for (const _ of this.addTileSteps(tile));
  }

  /** Comme `addTile`, en plusieurs pas pour la file de travail du monde (arbres mesurés seulement : les plus lourds). */
  *addTileSteps(tile: LoadedTile): Generator<void> {
    if (tile.features.realVegetation) yield* this.addRealTileSteps(tile);
    else this.addSeededTile(tile);
  }

  /** Arbres semés (tuile sans végétation mesurée). */
  private addSeededTile(tile: LoadedTile): void {
    const r = rng(tile.tx * 73856093 + tile.tz * 19349663);
    const tries = Math.floor(((tile.size * tile.size) / 100) * this.q.treeDensity * 0.45);
    const per = new Map<string, { decid: THREE.Matrix4[]; conif: THREE.Matrix4[]; larch: THREE.Matrix4[] }>();
    // Pas d'arbre sur une route ou une piste dessinée, en plus du masque de route rastérisé (peu précis).
    const onRoad = roadAvoidance(drawnRoads(tile.features.roads ?? []));
    const clear = nearestClearance(roadClearance(drawnRoads(tile.features.roads ?? [])), this.routeClear);
    // Ni tronc ni houppier sur un toit : arbres des jardins écartés des emprises bâties.
    const onBuilding = buildingAvoidance(tile.features.buildings ?? [], SEEDED_CROWN.decid);
    // pseudo-aléa stable par position, pour les règles d'altitude (la suite r() reste inchangée en plaine)
    const seedAt = (x: number, z: number) => Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
    const m = new THREE.Matrix4();
    const qn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const sc = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i < tries; i++) {
      const x = tile.x0 + r() * tile.size;
      const z = tile.z0 + r() * tile.size;
      const rr = r();
      const forest = splatAt(tile, 0, x, z);
      const field = splatAt(tile, 1, x, z);
      const meadow = splatAt(tile, 2, x, z);
      const water = splatAt(tile, 3, x, z);
      const urban = splatAt(tile, 4, x, z);
      const road = splatAt(tile, 5, x, z);
      // Rien sur l'eau, la route, les éboulis, la roche nue ni les glaciers.
      if (water > 0.2 || road > 0.05 || splatAt(tile, 7, x, z) > 0.2 || splatAt(tile, 9, x, z) > 0.3) continue;
      // Forêt dense ; arbres isolés et haies (bruit filaire) dans les prés ; jardins en zone bâtie.
      const hedge = Math.abs(fbm(x / 90, z / 90, 3)) < 0.03 ? 0.5 : 0;
      const prob = forest + meadow * (0.012 + hedge) + field * hedge * 0.6 + urban * 0.05;
      if (rr > prob) continue;
      if (this.avoid(x, z) || onRoad(x, z, 1.2) || onBuilding(x, z)) continue;
      const y = this.heightAt(x, z);
      if (!Number.isFinite(y)) continue;
      // Altitude : forêt éclaircie à l'approche de la limite des arbres, rien au-delà ; ni arbre
      // sur les parois (pente > 50°).
      const seed = seedAt(x, z);
      if (y > 1000) {
        if (seed > treeDensityAt(y, this.treelineM)) continue;
        const gx = this.heightAt(x + 3, z) - this.heightAt(x - 3, z);
        const gz = this.heightAt(x, z + 3) - this.heightAt(x, z - 3);
        if (Math.hypot(gx, gz) / 6 > 1.2) continue;
      }
      // Conifères : bruit régional, forêts de résineux OSM, règle propre au monde et étage
      // montagnard (épicéas au-dessus de 1 200 m, arbres isolés des alpages compris).
      const coniferBias = fbm(x / 1500 + 40, z / 1500, 3) + this.regional(x, z) + splatAt(tile, 8, x, z) * 0.9 + coniferBiasAt(y);
      const isConifer = this.biomeConifer ? seedAt(z + 1.7, x - 2.3) < 0.45 : (forest > 0.5 || y > 1200) && r() < 0.15 + Math.max(0, coniferBias) * 0.8;
      if (this.treeAmount < 1 && seedAt(x + 0.37, z - 0.91) > this.treeAmount) continue;
      const isLarch = isConifer && seedAt(z, x) < larchShareAt(y, this.treelineM);
      const s = (0.85 + r() * 0.65) * treeScaleAt(y, this.treelineM);
      p.set(x, y - 0.2, z);
      qn.setFromAxisAngle(up, r() * Math.PI * 2);
      // mélèze : plus élancé et plus clair que l'épicéa
      const slim = isLarch ? 0.72 : 1;
      sc.set(s * slim, s * (0.85 + r() * 0.35), s * slim);
      // Houppier entier hors de la chaussée (après les tirages : le reste du semis ne change pas).
      const cl = clear(x, z);
      if (cl && cl.d < (isConifer ? SEEDED_CROWN.conif : SEEDED_CROWN.decid) * sc.x + CROWN_GAP) continue;
      m.compose(p, qn, sc);
      const key = `${Math.floor(x / CHUNK)}_${Math.floor(z / CHUNK)}`;
      let bucket = per.get(key);
      if (!bucket) per.set(key, (bucket = { decid: [], conif: [], larch: [] }));
      (isLarch ? bucket.larch : isConifer ? bucket.conif : bucket.decid).push(m.clone());
    }
    // Arbres de rue relevés (OpenStreetMap) : à leur place exacte, houppier à peine au-dessus de la chaussée.
    const street = tile.features.streetTrees ?? [];
    for (let i = 0; i + 3 < street.length; i += 4) {
      const [x, z, h, crown] = street.slice(i, i + 4) as [number, number, number, number];
      if (this.avoidReal(x, z) || onRoad(x, z, 0.3)) continue;
      const y = this.heightAt(x, z);
      if (!Number.isFinite(y)) continue;
      const room = Math.max(1.4, Math.min(crown, (clear(x, z)?.d ?? Infinity) + STREET_OVERHANG));
      const sxz = room / SEEDED_CROWN.decid;
      m.compose(p.set(x, y - 0.1, z), qn.setFromAxisAngle(up, seedAt(x, z) * Math.PI * 2), sc.set(sxz, h / REAL_TREE_H, sxz));
      const key = `${Math.floor(x / CHUNK)}_${Math.floor(z / CHUNK)}`;
      let bucket = per.get(key);
      if (!bucket) per.set(key, (bucket = { decid: [], conif: [], larch: [] }));
      bucket.decid.push(m.clone());
    }
    for (const [key, bucket] of per) {
      const [cx, cz] = key.split('_').map(Number) as [number, number];
      const lod = this.lodFor({ cx, cz, size: CHUNK, real: false });
      const chunk: Chunk = { key: `${tile.id}:${key}`, tileId: tile.id, cx, cz, size: CHUNK, real: false, meshes: [], lod };
      for (const kind of ['decid', 'conif', 'larch'] as const) {
        const list = bucket[kind];
        if (!list.length) continue;
        const im = new THREE.InstancedMesh(this.geos[kind][lod] as THREE.BufferGeometry, this.mats[kind], list.length);
        list.forEach((mat, k) => im.setMatrixAt(k, mat));
        im.instanceMatrix.needsUpdate = true;
        im.castShadow = lod === 0;
        im.receiveShadow = lod === 0;
        im.computeBoundingSphere();
        this.group.add(im);
        chunk.meshes.push({ kind, mesh: im });
      }
      this.chunks.set(chunk.key, chunk);
    }
  }

  removeTile(tile: LoadedTile): void {
    const far = this.realFar.get(tile.id);
    if (far) {
      this.group.remove(far.mesh);
      far.mesh.dispose();
      this.realFar.delete(tile.id);
    }
    for (const [key, c] of this.chunks) {
      if (c.tileId !== tile.id) continue;
      c.meshes.forEach(({ mesh }) => {
        this.group.remove(mesh);
        mesh.dispose();
      });
      this.chunks.delete(key);
    }
  }

  /** Met à jour les niveaux de détail quand le coureur s'est déplacé de plus de 40 m. */
  /** Vrais arbres EZ-Tree (`?eztree=0` pour couper, voir ezTreeNear.ts) ; feuillus du jeu masqués à moins de `ezHideR` de `ezFocus`. */
  private ezNear: EzTreeNear | null = null;
  private readonly ezNearMeshes: THREE.InstancedMesh[] = [];
  private readonly ezFocus = uniform(new THREE.Vector3(1e9, 0, 1e9));

  update(focus: THREE.Vector3): void {
    this.drainLod();
    if (EZ_TREES && !LOW_POLY) {
      if (!this.ezNear) {
        this.ezNear = new EzTreeNear(this.leafA.node as unknown as THREE.Node<'vec3'>, this.leafB.node as unknown as THREE.Node<'vec3'>, this.leafAmount, this.ezFocus, {
          nearM: this.q.ezNearM,
          nearShadows: this.q.ezNearShadows,
          crownRefM: SEEDED_CROWN.decid,
        });
        this.group.add(this.ezNear.group);
      }
      // Les listes ne sont refaites que tous les 5 m : les blocs proches ne sont rassemblés que ces images-là.
      if (this.ezNear.tick(focus)) {
        // feuillus des blocs LiDAR qui touchent le rayon des imposteurs
        const near = this.ezNearMeshes;
        near.length = 0;
        const R = EZ_IMPOSTOR_M + FAR_BAND + 6;
        for (const c of this.chunks.values()) {
          if (!c.real) continue;
          const x0 = c.cx * c.size;
          const z0 = c.cz * c.size;
          const dx = Math.max(x0 - focus.x, 0, focus.x - (x0 + c.size));
          const dz = Math.max(z0 - focus.z, 0, focus.z - (z0 + c.size));
          if (dx * dx + dz * dz > R * R) continue;
          for (const { kind, mesh } of c.meshes) if (kind === 'decid') near.push(mesh);
        }
        this.ezNear.rebuild(focus, near, ezIsConifer, ezTopOf);
        near.length = 0;
      }
    }
    if (Math.hypot(focus.x - this.focus.x, focus.z - this.focus.z) < 40) return;
    this.focus.copy(focus);
    for (const c of this.chunks.values()) {
      const lod = this.lodFor(c);
      if (lod === c.lod) continue;
      c.lod = lod;
      if (c.real && this.realFar.get(c.tileId)?.far) continue;
      for (const { kind, mesh } of c.meshes) this.pendingLod.set(mesh, { kind, lod, tileId: c.tileId });
    }
    for (const [id, t] of this.realFar) {
      const far = this.isFar(t.x0, t.z0, t.size);
      if (far !== t.far) this.setTileFar(id, far);
    }
  }
}

/** Point à moins de `margin` m d'un bâtiment (boîte englobante de l'emprise, grille de 32 m). */
function buildingAvoidance(buildings: ReadonlyArray<{ pts: number[] }>, margin: number): (x: number, z: number) => boolean {
  if (!buildings.length) return () => false;
  const CELL = 32;
  const cells = new Map<number, number[]>();
  const boxes: number[] = [];
  buildings.forEach((b) => {
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let i = 0; i + 1 < b.pts.length; i += 2) {
      x0 = Math.min(x0, b.pts[i] as number);
      x1 = Math.max(x1, b.pts[i] as number);
      z0 = Math.min(z0, b.pts[i + 1] as number);
      z1 = Math.max(z1, b.pts[i + 1] as number);
    }
    const k = boxes.length / 4;
    boxes.push(x0 - margin, z0 - margin, x1 + margin, z1 + margin);
    for (let cx = Math.floor((x0 - margin) / CELL); cx <= Math.floor((x1 + margin) / CELL); cx++)
      for (let cz = Math.floor((z0 - margin) / CELL); cz <= Math.floor((z1 + margin) / CELL); cz++) {
        const key = cx * 100003 + cz;
        let l = cells.get(key);
        if (!l) cells.set(key, (l = []));
        l.push(k);
      }
  });
  return (x, z) => {
    for (const k of cells.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)) ?? []) {
      const o = k * 4;
      if (x >= (boxes[o] as number) && x <= (boxes[o + 2] as number) && z >= (boxes[o + 1] as number) && z <= (boxes[o + 3] as number)) return true;
    }
    return false;
  };
}
