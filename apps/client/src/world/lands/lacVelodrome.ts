import * as THREE from 'three/webgpu';
import { Color, IcosahedronGeometry } from 'three/webgpu';
import { rng } from '../../engine/noise.ts';
import { dernyTemplate } from '../derny.ts';
import { box, MeshBuilder, part, prism, template, type Template } from '../lowPolyKit.ts';
import type { SiteContext } from '../polySites.ts';
import { apart, casting, FAN_STRIDE, fanMaterial, fanTemplate, highTable, outfits, ribbon, SHORTS, stall } from './verriereHall.ts';
import { commentaryBooth, FLAGS, flagParts, liveScreen, podium, sponsorAtlas, teamBox } from './verriereInfield.ts';
import { bikeStand, figure, limb, seatedRider, trackBike } from './verrierePeople.ts';
import { LAC_APRON, LAC_AVENUE, LAC_FENCE, LAC_FLOOR, LAC_INNER, LAC_OUTER, LAC_RING, lacContour, lacHeight, TRACK_VENUES } from './velodromes.ts';

/**
 * Vélodrome du Lac (333,33 m, en plein air, au bord de la plaine de Port-Verrier) : piste en béton peint bleu ciel aux lignes
 * réglementaires, grande tribune sud à toit blanc suspendu, gradins ouverts au nord, talus de bois dans les virages,
 * pylônes d'éclairage, tableau d'affichage en direct, tour des juges, quartier des équipes et podium sur la pelouse,
 * puis le parvis : portique d'entrée, guichets, buvettes, parking, cars d'équipe et allée de platanes jusqu'à la rue.
 */

const WHITE = new Color(0xffffff);
const { x: X, z: Z, half, radius } = LAC_RING;
const G = LAC_FLOOR;
const DECK = G + 0.06;
const BLUE = '#2f7f9c', SAND = '#d9cdb4', TIMBER = '#b07f4c', STEEL = '#e6eaec', DARK = '#2b3a44';

type V3 = readonly [number, number, number];

/** Quadrilatère vu des deux côtés. */
function wall(m: MeshBuilder, a: V3, b: V3, c: V3, d: V3, col: Color): void {
  m.quad2(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2], col);
}

/** Dalle horizontale (repère du site). */
function slab(m: MeshBuilder, x0: number, z0: number, x1: number, z1: number, y: number, col: string): void {
  const k = new Color(col);
  m.triUp(X + x0, y, Z + z0, X + x1, y, Z + z0, X + x0, y, Z + z1, k);
  m.triUp(X + x1, y, Z + z0, X + x1, y, Z + z1, X + x0, y, Z + z1, k);
}

/** Vers l'intérieur de la piste depuis (px, pz). */
function inward(px: number, pz: number): [number, number] {
  const cx = Math.max(X - half, Math.min(X + half, px));
  const dx = cx - px, dz = Z - pz, L = Math.hypot(dx, dz) || 1;
  return [dx / L, dz / L];
}

// ————————————————————————————————————————————— Piste

function* track(c: SiteContext): Generator<void> {
  // Béton peint bleu ciel en lés, côte d'azur bleu profond (elle reste lisible), lignes noire (mesure), rouge (sprinteurs) et bleue (stayers).
  const strips: ReadonlyArray<readonly [number, string]> = [
    [LAC_APRON, '#1f6fb0'], [LAC_INNER, '#8fcbe8'], [-3.0, '#252521'], [-2.95, '#8ac7e5'], [-2.4, '#b3382c'], [-2.35, '#92cdea'],
    [-1.6, '#8bc8e6'], [-0.8, '#163f86'], [-0.75, '#90cce9'], [0.2, '#88c5e4'], [1.2, '#93ceea'], [2.2, '#8ac7e5'], [3.2, '#90cbe8'],
    [3.82, '#f1efe8'], [3.92, '#a9a294'], [LAC_OUTER, '#a9a294'],
  ];
  for (let i = 0; i < strips.length - 1; i++) {
    const [a, shade] = strips[i]!, b = strips[i + 1]![0];
    const inner = lacContour(a), outer = lacContour(b);
    const ink = new Color(shade), joint = ink.clone().multiplyScalar(0.94);
    for (let j = 0; j < inner.length - 1; j++) {
      const [ax, az] = inner[j]!, [bx, bz] = inner[j + 1]!, [cx, cz] = outer[j]!, [dx, dz] = outer[j + 1]!;
      // Dalles coulées : un joint à peine plus sombre de loin en loin.
      const col = a >= LAC_INNER && j % 6 === 0 ? joint : ink;
      c.mesh.triUp(ax, lacHeight(ax, a), az, bx, lacHeight(bx, a), bz, cx, lacHeight(cx, b), cz, col);
      c.mesh.triUp(bx, lacHeight(bx, a), bz, dx, lacHeight(dx, b), dz, cx, lacHeight(cx, b), cz, col);
    }
    if (i % 4 === 3) yield;
  }
  // Ligne d'arrivée, et ligne de poursuite en face (milieu de la ligne opposée).
  const line = (px: number, side: 1 | -1, w: number, col: string, lift = 0.016) => {
    const k = new Color(col);
    const q = (o: number) => Z + side * (radius + o), h = (o: number) => lacHeight(px, o) + lift;
    const i0 = LAC_INNER, o1 = LAC_OUTER - 0.2;
    c.mesh.triUp(px - w, h(i0), q(i0), px + w, h(i0), q(i0), px - w, h(o1), q(o1), k);
    c.mesh.triUp(px + w, h(i0), q(i0), px + w, h(o1), q(o1), px - w, h(o1), q(o1), k);
  };
  line(X - 1, 1, 0.36, '#f7f6f1');
  line(X - 1, 1, 0.05, '#1d1f22', 0.026);
  line(X + 1, -1, 0.04, '#c8372d');
  yield;
  // Muret extérieur blanc, structure dessous, main courante et barrière de la pelouse.
  const edge = lacContour(LAC_OUTER), back = lacContour(LAC_OUTER + 0.18);
  const ivory = new Color('#f0ece1'), under = new Color('#a8a090'), rail = new Color(STEEL), cap = new Color(BLUE);
  const top = edge.map(([px]) => lacHeight(px, LAC_OUTER) + 0.9);
  for (let j = 0; j < edge.length - 1; j++) {
    const [ax, az] = edge[j]!, [bx, bz] = edge[j + 1]!, [cx, cz] = back[j]!, [dx, dz] = back[j + 1]!;
    const ta = top[j]!, tb = top[j + 1]!;
    wall(c.mesh, [ax, ta - 0.9, az], [bx, tb - 0.9, bz], [bx, tb, bz], [ax, ta, az], ivory);
    c.mesh.triUp(ax, ta, az, bx, tb, bz, cx, ta, cz, cap);
    c.mesh.triUp(bx, tb, bz, dx, tb, dz, cx, ta, cz, cap);
    wall(c.mesh, [cx, G - 0.2, cz], [dx, G - 0.2, dz], [dx, tb, dz], [cx, ta, cz], j % 8 === 0 ? cap : under);
    wall(c.mesh, [ax, ta + 0.3, az], [bx, tb + 0.3, bz], [bx, tb + 0.36, bz], [ax, ta + 0.36, az], rail);
  }
  const fence = lacContour(LAC_FENCE);
  for (let j = 0; j < fence.length - 1; j++) {
    const [ax, az] = fence[j]!, [bx, bz] = fence[j + 1]!;
    for (const [y0, y1] of [[0.66, 0.7], [0.94, 1.0]] as const) wall(c.mesh, [ax, DECK + y0, az], [bx, DECK + y0, bz], [bx, DECK + y1, bz], [ax, DECK + y1, az], rail);
  }
  const post = template([part(box(0.06, 1, 0.06, 0, 0.5), STEEL)]);
  for (let j = 0; j < fence.length - 1; j += 2) c.mesh.put(post, fence[j]![0], DECK, fence[j]![1], 0, 1, 1, 1, WHITE);
  for (let j = 0; j < edge.length - 1; j += 2) c.mesh.put(post, edge[j]![0], top[j]!, edge[j]![1], 0, 0.8, 0.36, 0.8, WHITE);
  c.flush();
}

/** Panneaux de sponsors peints : au bas de la barrière de la pelouse et sur le muret, lus depuis la piste. */
function boards(): { object: THREE.Object3D; step: () => void; dispose: () => void } | null {
  const map = sponsorAtlas();
  if (!map) return null;
  const pos: number[] = [], uv: number[] = [];
  const out = (px: number, pz: number): [number, number] => {
    const [a, b] = inward(px, pz);
    return [-a, -b];
  };
  ribbon(pos, uv, lacContour(LAC_FENCE + 0.04), () => DECK + 0.04, () => DECK + 0.6, out, 2);
  const edge = lacContour(LAC_OUTER - 0.03);
  const y = (f: number) => {
    const j = Math.min(edge.length - 2, Math.floor(f)), k = f - j;
    return lacHeight(edge[j]![0], LAC_OUTER) * (1 - k) + lacHeight(edge[j + 1]![0], LAC_OUTER) * k;
  };
  ribbon(pos, uv, edge, (f) => y(f) + 0.12, (f) => y(f) + 0.74, inward, 4);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardNodeMaterial({ map, color: 0xd2d2d2, roughness: 0.85 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'lac-panneaux';
  mesh.receiveShadow = true;
  return { object: mesh, step: () => {}, dispose: () => { g.dispose(); mat.dispose(); map.dispose(); } };
}

// ————————————————————————————————————————————— Sols

function grounds(m: MeshBuilder, season: string): void {
  // Pelouse tondue en bandes (enneigée l'hiver), allée centrale en stabilisé.
  const tones = (season === 'winter' ? ['#dfe6e8', '#e9eef0'] : season === 'autumn' ? ['#8f9c4e', '#9ba859'] : ['#6fa548', '#7db355']).map((s) => new Color(s));
  const R = radius + LAC_APRON - 0.02;
  const h = (v: number) => Math.sqrt(Math.max(0, R * R - Math.max(0, Math.abs(v) - half) ** 2));
  const n = 4;
  for (let dx = -half - R, k = 0; dx < half + R - 0.01; dx += 4, k++) {
    const x1 = Math.min(half + R, dx + 4);
    for (let i = 0; i < n; i++) {
      const a = dx + ((x1 - dx) * i) / n, b = dx + ((x1 - dx) * (i + 1)) / n, y = DECK - 0.02, col = tones[k % 2]!;
      m.triUp(X + a, y, Z - h(a), X + b, y, Z - h(b), X + a, y, Z + h(a), col);
      m.triUp(X + b, y, Z - h(b), X + b, y, Z + h(b), X + a, y, Z + h(a), col);
    }
  }
  slab(m, -40, -19.5, 40, -8, DECK + 0.01, '#cfc3a8');
  slab(m, -8, 8, 24, 20.5, DECK + 0.01, '#cfc3a8');
  slab(m, 3, -8, 7, 8, DECK + 0.01, '#cfc3a8');
  // Promenade autour de la piste, parvis pavé au nord, parking, allée.
  const a = lacContour(LAC_OUTER + 0.18), b = lacContour(LAC_OUTER + 7), pave = new Color(SAND), pave2 = new Color('#d1c4a9');
  for (let j = 0; j < a.length - 1; j++) {
    const k = j % 4 < 2 ? pave : pave2;
    m.triUp(a[j]![0], DECK, a[j]![1], a[j + 1]![0], DECK, a[j + 1]![1], b[j]![0], DECK, b[j]![1], k);
    m.triUp(a[j + 1]![0], DECK, a[j + 1]![1], b[j + 1]![0], DECK, b[j + 1]![1], b[j]![0], DECK, b[j]![1], k);
  }
  slab(m, -60, -68, 60, -40.8, DECK - 0.01, SAND);
  for (let i = -60; i < 60; i += 6) slab(m, i, -68, i + 0.14, -40.8, DECK + 0.005, '#bfb195');
  slab(m, -50, 40.8, 50, 62, DECK - 0.01, SAND);
  slab(m, 22, -98, 100, -70, DECK - 0.01, '#6d7175');
  slab(m, -96, -98, -34, -70, DECK - 0.01, '#6d7175');
  slab(m, -34, -94, 22, -86, DECK - 0.012, '#777b7f');
  const ax = LAC_AVENUE.dx, z0 = LAC_AVENUE.minZ;
  slab(m, ax - 4, z0 - 1, ax + 4, -68, DECK - 0.015, '#777b7f');
  slab(m, ax - 7, z0 + 4, ax - 4, -68, DECK - 0.005, SAND);
  slab(m, ax + 4, z0 + 4, ax + 7, -68, DECK - 0.005, SAND);
  for (let z = z0 + 5; z < -100; z += 6) slab(m, ax - 0.08, z, ax + 0.08, z + 3, DECK, '#f2f2ee');
  for (let i = 0; i <= 26; i++) for (const p of [-97, -78]) slab(m, 24 + i * 2.8, p, 24.1 + i * 2.8, p + 6, DECK + 0.005, '#eceeec');
}

// ————————————————————————————————————————————— Tribunes

interface Stand {
  halfL: number;
  rows: number;
  /** Profondeur et hauteur d'un rang, recul du premier rang depuis l'axe, hauteur du premier rang. */
  d: number;
  h: number;
  front: number;
  base: number;
}
const MAIN: Stand = { halfL: 43, rows: 15, d: 0.86, h: 0.46, front: radius + LAC_OUTER + 2.6, base: 1.5 };
const NORTH: Stand = { halfL: 36, rows: 7, d: 0.95, h: 0.42, front: radius + LAC_OUTER + 2.6, base: 0.7 };
const SEATS = ['#2f7f9c', '#3f93ae', '#f4f2ea'].map((s) => new Color(s));
const BLOCK = 10.75;

const rowZ = (t: Stand, r: number): number => t.front + r * t.d;
const rowY = (t: Stand, r: number): number => G + t.base + r * t.h;
/** Escaliers : un tous les 10,75 m. */
const stairs = (dx: number): boolean => Math.abs(((dx + 20 * BLOCK) % BLOCK) - BLOCK / 2) > 4.75;

function terrace(m: MeshBuilder, t: Stand, side: 1 | -1, benches: boolean): void {
  const step = new Color('#c9c5ba'), riser = new Color('#a39f94'), front = new Color(side > 0 ? '#f0ece1' : '#d8d2c4');
  for (let r = 0; r < t.rows; r++) {
    const y = rowY(t, r), z0 = Z + side * rowZ(t, r), z1 = Z + side * rowZ(t, r + 1), drop = r ? t.h : t.base;
    m.triUp(X - t.halfL, y, z0, X + t.halfL, y, z0, X - t.halfL, y, z1, step);
    m.triUp(X + t.halfL, y, z0, X + t.halfL, y, z1, X - t.halfL, y, z1, step);
    wall(m, [X - t.halfL, y - drop, z0], [X + t.halfL, y - drop, z0], [X + t.halfL, y, z0], [X - t.halfL, y, z0], r ? riser : front);
    for (const s of [-1, 1]) wall(m, [X + s * t.halfL, G, z0], [X + s * t.halfL, G, z1], [X + s * t.halfL, y, z1], [X + s * t.halfL, y, z0], riser);
  }
  if (!benches) return;
  const bench = template([part(box(9.2, 0.07, 0.36, 0, 0.4, 0), TIMBER), ...[-4, 0, 4].map((dx) => part(box(0.12, 0.38, 0.3, dx, 0.19, 0), '#8d8a80'))]);
  for (let r = 0; r < t.rows; r++) for (let k = -3; k <= 3; k++) m.put(bench, X + (k * BLOCK * 72) / 75.25, rowY(t, r), Z + side * (rowZ(t, r) + 0.5), 0, 1, 1, 1, WHITE);
}

function mainStand(m: MeshBuilder, c: SiteContext): void {
  terrace(m, MAIN, 1, false);
  const back = rowZ(MAIN, MAIN.rows), topY = rowY(MAIN, MAIN.rows - 1), L = MAIN.halfL;
  const roofFront = MAIN.front - 1.8, roofBack = back + 4.2, yF = topY + 5.9, yB = topY + 3.7;
  // Gabarits en repère du site, hauteurs absolues.
  const put = (g: THREE.BufferGeometry[]) => c.mesh.put(template(g), X, 0, Z, 0, 1, 1, 1, WHITE);
  const bays: THREE.BufferGeometry[] = [
    part(box(2 * L, 3.4, 0.3, 0, G + 1.7, back + 0.2), '#efe9da'),
    part(box(2 * L, topY - G - 3.2, 0.2, 0, (topY + G + 3.4) / 2, back + 0.2), '#8fbccb'),
    part(box(2 * L + 0.4, 0.35, 0.8, 0, G + 3.5, back + 0.4), BLUE),
    part(box(2 * L + 0.2, 1.1, 0.16, 0, topY + 0.55, back), STEEL),
  ];
  for (let i = 0; i <= 8; i++) {
    const dx = -L + (i * L) / 4;
    // Poteaux en lamellé-collé et console du toit.
    bays.push(
      limb([dx, G, back + 1.5], [dx, topY + 1.2, back + 0.7], 0.24, 0.2, TIMBER, 0, 6),
      limb([dx, topY + 1.2, back + 0.7], [dx, (yF + yB) / 2 - 0.1, (roofFront + roofBack) / 2 + 2.2], 0.2, 0.16, TIMBER, 0, 6),
      limb([dx, yB - 0.4, roofBack - 0.2], [dx, yF - 0.4, roofFront + 0.4], 0.16, 0.1, TIMBER, 0, 6),
      part(box(0.34, topY - G, 0.34, dx, (topY + G) / 2, back + 0.36), '#f4f2ea'),
    );
    if (i < 8) bays.push(part(box(2.6, 2.3, 0.1, dx + L / 8, G + 1.2, back + 0.38), i % 3 === 1 ? DARK : '#6b98a8'), part(box(2.9, 0.16, 0.9, dx + L / 8, G + 2.5, back + 0.7), BLUE));
  }
  put(bays);
  // Toit suspendu blanc, légèrement voûté, sous-face en bois, bandeau bleu.
  const tiles = 24, white = new Color('#f6f5f0'), white2 = new Color('#e8ebea'), wood = new Color('#c79a63'), fascia = new Color(BLUE);
  const arch = (dx: number) => 1.1 * (1 - (dx / (L + 1)) ** 2);
  for (let i = 0; i < tiles; i++) {
    const a = -L - 1 + ((2 * L + 2) * i) / tiles, b = -L - 1 + ((2 * L + 2) * (i + 1)) / tiles;
    const ya = arch(a), yb = arch(b), col = i % 2 ? white : white2, u = 0.3;
    m.triUp(X + a, yF + ya, Z + roofFront, X + b, yF + yb, Z + roofFront, X + a, yB + ya, Z + roofBack, col);
    m.triUp(X + b, yF + yb, Z + roofFront, X + b, yB + yb, Z + roofBack, X + a, yB + ya, Z + roofBack, col);
    wall(m, [X + a, yF + ya - u, Z + roofFront], [X + b, yF + yb - u, Z + roofFront], [X + b, yB + yb - u, Z + roofBack], [X + a, yB + ya - u, Z + roofBack], wood);
    wall(m, [X + a, yF + ya - 0.75, Z + roofFront], [X + b, yF + yb - 0.75, Z + roofFront], [X + b, yF + yb + 0.1, Z + roofFront], [X + a, yF + ya + 0.1, Z + roofFront], fascia);
    wall(m, [X + a, yB + ya - 0.5, Z + roofBack], [X + b, yB + yb - 0.5, Z + roofBack], [X + b, yB + yb + 0.06, Z + roofBack], [X + a, yB + ya + 0.06, Z + roofBack], fascia);
  }
  // Mâts et haubans.
  const stays: THREE.BufferGeometry[] = [];
  for (const dx of [-32.25, -10.75, 10.75, 32.25]) {
    const tip: V3 = [dx, yF + 8, roofBack + 0.8];
    stays.push(limb([dx, G, roofBack + 0.8], tip, 0.24, 0.12, STEEL, 0, 8), part(new IcosahedronGeometry(0.22, 0).translate(tip[0], tip[1], tip[2]), BLUE));
    for (const [ex, ez] of [[-8, roofFront + 2], [8, roofFront + 2], [-4, roofFront + 7], [4, roofFront + 7]] as const) stays.push(limb(tip, [dx + ex, yF + arch(dx + ex) - 0.3 - ((ez - roofFront) / (roofBack - roofFront)) * (yF - yB), ez], 0.035, 0.035, '#c6ccd0', 0, 4));
  }
  put(stays);
  // Drapeaux sur le bord du toit, cabine des commentateurs au centre.
  Object.keys(FLAGS).slice(0, 15).forEach((code, i) => {
    const dx = -L + 4 + i * ((2 * L - 8) / 14);
    c.mesh.put(template([part(prism(0.04, 0.03, 0, 2.6, 5), STEEL), ...flagParts(code, 1.3, 0.85, 2.1, 0).map((g) => g.translate(0.67, 0, 0))]), X + dx, yF + arch(dx), Z + roofFront + 0.3, 0, 1, 1, 1, WHITE);
  });
  c.mesh.put(commentaryBooth(), X - 1, topY + 0.3, Z + back - 2.2, Math.PI, 1, 1, 1, WHITE);
}

/** Talus des virages : premier rang à hauteur du bord relevé de la piste (4,3 m), pente d'herbe derrière. */
const BERM = { rows: 5, d: 1.15, h: 0.48, first: LAC_OUTER + 1.6, base: 4.15, slope: 9 };

/** Gradins de bois sur talus d'herbe, derrière les virages. */
function berms(m: MeshBuilder): void {
  const { rows, d, h, first, base } = BERM;
  const rings = Array.from({ length: rows + 1 }, (_, r) => lacContour(first + r * d)), foot = lacContour(first + rows * d + BERM.slope);
  const planks = [new Color(TIMBER), new Color('#a37342')], riser = new Color('#8a5f37'), turf = [new Color('#7ba653'), new Color('#739d4c')], end = new Color('#c9c5ba');
  const inBend = (j: number) => Math.abs((rings[0]![j]![0] + rings[0]![j + 1]![0]) / 2 - X) >= half + 6;
  const n = rings[0]!.length - 1, yTop = G + base + (rows - 1) * h;
  for (let j = 0; j < n; j++) {
    if (!inBend(j)) continue;
    for (let r = 0; r < rows; r++) {
      const a = rings[r]!, b = rings[r + 1]!, y = G + base + r * h, col = r ? planks[(j + r) % 2]! : end, drop = r ? h : base;
      m.triUp(a[j]![0], y, a[j]![1], a[j + 1]![0], y, a[j + 1]![1], b[j]![0], y, b[j]![1], col);
      m.triUp(a[j + 1]![0], y, a[j + 1]![1], b[j + 1]![0], y, b[j + 1]![1], b[j]![0], y, b[j]![1], col);
      wall(m, [a[j]![0], y - drop, a[j]![1]], [a[j + 1]![0], y - drop, a[j + 1]![1]], [a[j + 1]![0], y, a[j + 1]![1]], [a[j]![0], y, a[j]![1]], r ? riser : end);
    }
    const a = rings[rows]!;
    m.triUp(a[j]![0], yTop, a[j]![1], a[j + 1]![0], yTop, a[j + 1]![1], foot[j]![0], G, foot[j]![1], turf[j % 2]!);
    m.triUp(a[j + 1]![0], yTop, a[j + 1]![1], foot[j + 1]![0], G, foot[j + 1]![1], foot[j]![0], G, foot[j]![1], turf[j % 2]!);
    // Murs de bout, là où le talus s'arrête.
    for (const [k, next] of [[j, inBend((j + n - 1) % n)], [j + 1, inBend((j + 1) % n)]] as const) {
      if (next) continue;
      for (let r = 0; r < rows; r++) wall(m, [rings[r]![k]![0], G, rings[r]![k]![1]], [rings[r + 1]![k]![0], G, rings[r + 1]![k]![1]], [rings[r + 1]![k]![0], G + base + r * h, rings[r + 1]![k]![1]], [rings[r]![k]![0], G + base + r * h, rings[r]![k]![1]], end);
      m.tri(a[k]![0], G, a[k]![1], a[k]![0], yTop, a[k]![1], foot[k]![0], G, foot[k]![1], end);
      m.tri(a[k]![0], G, a[k]![1], foot[k]![0], G, foot[k]![1], a[k]![0], yTop, a[k]![1], end);
    }
  }
}

// ————————————————————————————————————————————— Public

function* crowd(fans: MeshBuilder, seats: MeshBuilder, density: number): Generator<void> {
  const random = rng(3331);
  const sitting = outfits((s, p, sh) => fanTemplate(s, p, sh, false)), cheering = outfits((s, p, sh) => fanTemplate(s, p, sh, true));
  const shirts = ['#d93b2f', '#f2c230', '#2f6db5', '#ffffff', '#1f9a52', '#f08a24', '#7a3fa0', '#111827', '#e8e3d3', '#8ec9dd'].map((s) => new Color(s));
  const seat = template([part(box(0.44, 0.06, 0.36, 0, 0.3, 0.02), '#ffffff', 1), part(box(0.44, 0.4, 0.06, 0, 0.5, -0.17), '#ffffff', 1)]);
  const person = (px: number, y: number, pz: number, facing: number) => {
    const kind = random() < 0.4 ? cheering : sitting, pool = random() < SHORTS ? kind.short : kind.long;
    const sc = 0.9 + random() * 0.2, yaw = facing + (random() - 0.5) * 0.4;
    fans.put(pool[Math.floor(random() * pool.length)]!, px, y, pz, yaw, sc, sc, sc, shirts[Math.floor(random() * shirts.length)]!, [random() * 0.99, y, 1, yaw]);
  };
  const full = Math.min(1, density + 0.35);
  for (let r = 1; r < MAIN.rows; r++) {
    const y = rowY(MAIN, r), pz = Z + rowZ(MAIN, r) + 0.46;
    for (let dx = -MAIN.halfL + 0.6; dx < MAIN.halfL - 0.4; dx += 0.62) {
      if (stairs(dx) || (r >= MAIN.rows - 5 && Math.abs(dx + 1) < 3.3)) continue;
      // Une vague blanche dans les sièges bleus.
      if (random() < 0.66 * full) person(X + dx, y, pz, Math.PI);
      else seats.put(seat, X + dx, y, pz, Math.PI, 1, 1, 1, SEATS[Math.sin(dx * 0.16 + r * 0.5) > 0.72 ? 2 : r % 2]!);
    }
    if (r % 3 === 0) yield;
  }
  for (let r = 0; r < NORTH.rows; r++) {
    for (let dx = -NORTH.halfL + 1; dx < NORTH.halfL - 1; dx += 0.72) if (random() < 0.4 * full) person(X + dx, rowY(NORTH, r), Z - rowZ(NORTH, r) - 0.42, 0);
  }
  yield;
  for (let r = 1; r < BERM.rows; r++) {
    const ring = lacContour(BERM.first + r * BERM.d + 0.7);
    for (let j = 0; j < ring.length - 1; j++) {
      const [ax, az] = ring[j]!, [bx, bz] = ring[j + 1]!;
      if (Math.abs((ax + bx) / 2 - X) < half + 7) continue;
      const L = Math.hypot(bx - ax, bz - az);
      for (let s = random() * 0.7; s < L; s += 0.85) {
        if (random() > 0.34 * full) continue;
        const px = ax + ((bx - ax) * s) / L, pz = az + ((bz - az) * s) / L, [ix, iz] = inward(px, pz);
        person(px, G + BERM.base + r * BERM.h, pz, Math.atan2(ix, iz));
      }
    }
  }
}

// ————————————————————————————————————————————— Pelouse

function* infield(c: SiteContext, guests: MeshBuilder): Generator<void> {
  const random = rng(4102);
  const put = (t: Template, dx: number, dz: number, yaw = 0) => c.mesh.put(t, X + dx, DECK, Z + dz, yaw, 1, 1, 1, WHITE);
  // Quartier des équipes : stands sous toile blanche, ouverts vers la ligne opposée.
  const tent = (col: string) => template([
    ...[-3.3, 3.3].flatMap((dx) => [-1.9, 1.9].map((dz) => part(prism(0.05, 0.05, 0, 2.75, 6, dx, dz), STEEL))),
    part(new THREE.CylinderGeometry(0.08, 4.95, 1.25, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.6).translate(0, 3.45, 0), '#fbfaf5'),
    part(box(7.0, 0.34, 4.2, 0, 2.68, 0), col),
  ]);
  ['FR', 'BE', 'NL', 'IT', 'CH', 'ES'].forEach((code, i) => {
    const dx = i < 3 ? -33 + i * 11 : 14 + (i - 3) * 11;
    const strong = FLAGS[code]!.bands.filter((b) => b !== '#ffffff' && b !== '#1d1d1b');
    put(teamBox(code, i + 2), dx, -15.6, Math.PI);
    put(tent(strong[0] ?? BLUE), dx, -15.6);
  });
  yield;
  // Podium au bord de la pelouse, face à la grande tribune ; dernys sous leur abri.
  const v = TRACK_VENUES[1]!.podium;
  c.mesh.put(podium(), v.x, DECK, v.z, v.yaw, 1, 1, 1, WHITE);
  put(template([...[-2, 2].flatMap((dx) => [-1.5, 1.5].map((dz) => part(box(0.12, 2.3, 0.12, dx, 1.15, dz), TIMBER))), part(box(4.8, 0.14, 3.8, 0, 2.4, 0).rotateX(0.07), BLUE)]), -26, 13);
  put(dernyTemplate(false), -26.9, 13, 0.2);
  put(dernyTemplate(false), -25.2, 13.1, 0.2);
  // Tour des juges, en face de la ligne : deux niveaux ajourés, chronométreurs, caméra de photo-finish.
  put(template([
    ...[-1.5, 1.5].flatMap((dx) => [-1.3, 1.3].map((dz) => part(box(0.18, 7.9, 0.18, dx, 3.95, dz), TIMBER))),
    ...[2.5, 5].flatMap((y) => [part(box(3.4, 0.14, 3.0, 0, y, 0), '#c79a63'), part(box(3.3, 0.07, 0.07, 0, y + 1.0, 1.4), STEEL), part(box(3.3, 0.5, 0.05, 0, y + 0.45, 1.4), BLUE), ...[-1, 1].map((s) => part(box(0.07, 0.07, 2.8, s * 1.62, y + 1.0, 0), STEEL))]),
    part(box(4.2, 0.2, 3.9, 0, 7.95, 0.1).rotateX(0.02), '#f6f5f0'),
    part(box(4.0, 0.95, 0.14, 0, 7.2, 1.45), DARK),
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => part(box(0.9, 0.06, 0.34, 2.1, 0.28 * i + 0.25, -1.2 + i * 0.28), TIMBER)),
    ...figure({ skin: '#eac39d', pants: '#2c3340', top: '#f4f2ea', hair: '#7a5230', cap: '#f4f2ea', pose: 'watch' }).map((g) => g.translate(-0.7, 2.57, 0.8)),
    ...figure({ skin: '#9c694d', pants: '#2c3340', top: BLUE, hair: '#1d1a18', pose: 'work' }).map((g) => g.translate(0.7, 2.57, 0.75)),
    ...figure({ skin: '#cc966f', pants: '#3a4a52', top: '#f4f2ea', hair: '#3a2a1e', pose: 'watch' }).map((g) => g.translate(-0.4, 5.07, 0.8)),
    part(box(0.3, 0.24, 0.5, 0.8, 6.35, 1.25), '#1b1f23'), limb([0.8, 5.05, 1.1], [0.8, 6.25, 1.15], 0.04, 0.04, DARK),
  ]), -4, 20.2);
  yield;
  // Échauffement : rouleaux, vélos sur pied, parasols, coureurs assis.
  const roller = template([part(box(0.6, 0.1, 1.7, 0, 0.1, 0), '#39444c'), ...[-0.62, 0.45, 0.62].map((z) => part(new THREE.CylinderGeometry(0.09, 0.09, 0.56, 8).rotateZ(Math.PI / 2).translate(0, 0.16, z), '#c9ced1'))]);
  for (let i = 0; i < 4; i++) {
    const dx = -19 + i * 3.4;
    put(roller, dx, 2.5);
    put(template([...trackBike(['#c43a2c', '#2f6db5', '#f2c230', '#1f9a52'][i]!, '#f4f2ea', 0.42), ...bikeStand(0.42)]), dx + 0.2, -2.6, 0.5);
    put(highTable(i % 2 ? BLUE : '#f6f5f0'), dx + 1.6, 2.6);
  }
  for (const [dx, j] of [[20, '#c43a2c'], [22, '#2f6db5'], [24, '#f2c230']] as const) put(template(seatedRider(j, '#ffffff', '#cc966f', '#3a2a1e')), dx, -3, Math.PI);
  // Officiels et accompagnateurs au bord de la piste, public devant le podium.
  const people = { rail: casting(random, 'rail', 10), rest: casting(random, 'rest', 10), watch: casting(random, 'watch', 6) };
  const shirts = ['#d93b2f', '#f2c230', '#2f6db5', '#ffffff', '#1f9a52', '#f08a24'].map((s) => new Color(s));
  const guest = (pose: keyof typeof people, px: number, pz: number, yaw: number) =>
    guests.put(people[pose][Math.floor(random() * people[pose].length)]!, px, DECK, pz, yaw, 1, 1, 1, shirts[Math.floor(random() * shirts.length)]!, [random() * 0.99, DECK, 0, yaw]);
  const ring = lacContour(LAC_FENCE - 0.5);
  for (let j = 0; j < ring.length - 1; j++) {
    const [px, pz] = ring[j]!, [ix, iz] = inward(px, pz);
    if (random() > 0.3 * c.density + 0.16 || (Math.abs(px - X + 4) < 3 && pz > Z)) continue;
    guest(random() < 0.6 ? 'rail' : random() < 0.5 ? 'watch' : 'rest', px, pz, Math.atan2(-ix, -iz));
  }
  for (let i = 0; i < 12; i++) guest('rest', v.x - 4 + random() * 8, v.z + 5 + random() * 2.2, Math.PI);
}

// ————————————————————————————————————————————— Équipements

function equipment(c: SiteContext, lamps: MeshBuilder): void {
  // Quatre pylônes d'éclairage tournés vers la piste.
  const ladder = Array.from({ length: 12 }, (_, i) => limb([i % 2 ? -0.5 : 0.5, 1 + i * 2, 0.1], [i % 2 ? 0.5 : -0.5, 3 + i * 2, 0.1], 0.05, 0.05, STEEL, 0, 4));
  const pylon = template([
    limb([-0.8, 0, 0], [-0.4, 26, 0.6], 0.16, 0.1, STEEL), limb([0.8, 0, 0], [0.4, 26, 0.6], 0.16, 0.1, STEEL), limb([0, 0, -1.4], [0, 26, 0.5], 0.16, 0.1, STEEL), ...ladder,
    part(box(6.2, 3.8, 0.3, 0, 27.2, 0.7), DARK), part(box(2.6, 0.5, 2.6, 0, 0.25, -0.4), '#a8a090'),
  ]);
  const cell = template([part(prism(0.42, 0.42, 0, 0.12, 10).rotateX(Math.PI / 2), '#fff6dc')]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const px = X + sx * 84, pz = Z + sz * 48, yaw = Math.atan2(X - px, Z - pz);
    c.mesh.put(pylon, px, G, pz, yaw, 1, 1, 1, WHITE);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
      const lx = -2.4 + i * 1.2, lz = 0.86;
      lamps.put(cell, px + lx * Math.cos(yaw) + lz * Math.sin(yaw), G + 26 + j * 1.2, pz - lx * Math.sin(yaw) + lz * Math.cos(yaw), yaw, 1, 1, 1, WHITE);
    }
  }
  // Platanes de l'allée, du parvis et du pourtour.
  const random = rng(812);
  const leaf = c.season === 'autumn' ? ['#c98a34', '#b8742c', '#d6a544'] : c.season === 'winter' ? null : ['#5f9442', '#6ea54c', '#83b65a'];
  const crown = [[0, 5.3, 0, 1.75], [1.15, 4.7, 0.5, 1.2], [-1.1, 4.8, -0.5, 1.25], [0.2, 4.6, -1.1, 1.1], [-0.3, 6.3, 0.3, 1.1]] as const;
  const trees = Array.from({ length: 3 }, (_, k) => template([
    part(prism(0.2, 0.14, 0, 3.2, 7), '#b7ab93'), limb([0, 2.8, 0], [0.9, 4.4, 0.3], 0.11, 0.06, '#a89b82'), limb([0, 2.8, 0], [-0.8, 4.5, -0.4], 0.11, 0.06, '#a89b82'), limb([0, 3, 0], [0.1, 5, -0.2], 0.12, 0.06, '#a89b82'),
    ...(leaf ? crown.map(([a, b, d, r], i) => part(new IcosahedronGeometry(r, 1).rotateY(k + i).scale(1, 0.82, 1).translate(a, b, d), leaf[(i + k) % 3]!)) : []),
  ]));
  const plant = (dx: number, dz: number) => {
    const s = 0.9 + random() * 0.35;
    c.mesh.put(trees[Math.floor(random() * 3)]!, X + dx, G, Z + dz, random() * 6.28, s, s, s, WHITE);
  };
  for (let z = LAC_AVENUE.minZ + 8; z < -100; z += 9) for (const s of [-1, 1]) plant(LAC_AVENUE.dx + s * 8, z);
  for (const dx of [-56, -47, -34, 2, 14, 38, 47, 56]) plant(dx, -66.5);
  for (let i = 0; i < 46; i++) {
    // Bosquets clairs autour du site.
    const side = i % 3, dx = side === 0 ? -101 + random() * 8 : side === 1 ? 95 + random() * 7 : -92 + random() * 184, dz = side === 2 ? 64 + random() * 7 : -64 + random() * 134;
    if (Math.abs(dx - 93) < 8 && dz < -2 && dz > -24) continue;
    plant(dx, dz);
  }
}

/** Enseigne peinte (texture) de w × h, centrée sur l'origine, face vers +z. */
function sign(text: string, w: number, h: number, bg: string, fg: string): { mesh: THREE.Mesh; dispose: () => void } | null {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = Math.round((1024 * h) / w);
  const g = cv.getContext('2d');
  if (!g) return null;
  g.fillStyle = bg;
  g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = fg;
  g.font = `800 ${Math.round(cv.height * 0.66)}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 512, cv.height * 0.54, 980);
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mat = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.8, color: 0xe4e4e4 });
  const geo = new THREE.PlaneGeometry(w, h);
  return { mesh: new THREE.Mesh(geo, mat), dispose: () => { geo.dispose(); mat.dispose(); map.dispose(); } };
}

function signs(c: SiteContext): void {
  const add = (text: string, w: number, h: number, dx: number, y: number, dz: number, yaw: number, bg = BLUE, fg = '#ffffff') => {
    const s = sign(text, w, h, bg, fg);
    if (!s) return;
    s.mesh.position.set(X + dx, y, Z + dz);
    s.mesh.rotation.y = yaw;
    c.moving.push({ object: s.mesh, step: () => {}, dispose: s.dispose });
  };
  const name = 'VÉLODROME DU LAC', top = rowY(MAIN, MAIN.rows - 1);
  add(name, 22, 1.5, 0, top + 8.1, MAIN.front - 2, Math.PI);
  add(name, 20, 1.6, 0, G + 5.4, rowZ(MAIN, MAIN.rows) + 1.85, 0);
  add(name, 13, 1.15, LAC_AVENUE.dx, DECK + 6.2, -68.5 - 0.37, Math.PI);
  add('ARRIVÉE', 3.8, 0.75, -4, DECK + 7.2, 20.2 + 1.54, 0, '#1b2730', '#ffd23f');
  // Tableau d'affichage en direct au bout de l'anneau, tourné vers la tribune et la piste.
  const live = liveScreen();
  if (!live) return;
  const yaw = -Math.PI / 2 + 0.28;
  const frame = new THREE.MeshStandardNodeMaterial({ color: 0x24323b, roughness: 0.7 });
  const geo = new THREE.BoxGeometry(11, 6.45, 0.7);
  const panel = new THREE.Mesh(geo, [frame, frame, frame, frame, live.material, frame]);
  panel.position.set(X + 93, G + 11.4, Z - 12);
  panel.rotation.y = yaw;
  panel.castShadow = true;
  c.moving.push({ object: panel, step: live.step, dispose: () => { geo.dispose(); frame.dispose(); live.dispose(); } });
  c.mesh.put(template([-3.6, 3.6].map((dx) => limb([dx, 0, -0.5], [dx, 14.4, -0.5], 0.22, 0.18, STEEL, 0, 8))), X + 93, G, Z - 12, yaw, 1, 1, 1, WHITE);
}

// ————————————————————————————————————————————— Parvis

const wheels = (list: ReadonlyArray<readonly [number, number]>, r: number, w: number): THREE.BufferGeometry[] =>
  list.map(([dx, dz]) => part(new THREE.CylinderGeometry(r, r, w, 12).rotateZ(Math.PI / 2).translate(dx, r, dz), '#1c1f22'));

function forecourt(c: SiteContext, guests: MeshBuilder): void {
  const random = rng(77);
  const put = (t: Template, dx: number, dz: number, yaw = 0) => c.mesh.put(t, X + dx, DECK, Z + dz, yaw, 1, 1, 1, WHITE);
  // Portique d'entrée : deux piles de pierre, linteau bleu, roue de vélo, tourniquets et guichets.
  const ax = LAC_AVENUE.dx;
  put(template([
    ...[-7, 7].flatMap((dx) => [part(box(1.3, 5.6, 1.3, dx, 2.8, 0), '#e9e1cf'), part(box(1.6, 0.3, 1.6, dx, 5.7, 0), '#f6f3ea')]),
    part(box(15.6, 1.5, 0.7, 0, 6.2, 0), BLUE),
    part(new THREE.TorusGeometry(1.25, 0.12, 6, 28).translate(0, 8.2, 0), STEEL),
    ...Array.from({ length: 8 }, (_, i) => limb([0, 8.2, 0], [Math.cos(i * 0.785) * 1.2, 8.2 + Math.sin(i * 0.785) * 1.2, 0], 0.03, 0.03, STEEL, 0, 4)),
    ...[-4.5, -1.5, 1.5, 4.5].flatMap((dx) => [part(box(0.3, 1.05, 1.2, dx, 0.52, 0), DARK), limb([dx, 0.95, 0.2], [dx + 1.2, 0.95, 0.2], 0.035, 0.035, STEEL)]),
  ]), ax, -68.5);
  const kiosk = template([
    part(box(2.6, 2.4, 2.2, 0, 1.2, 0), '#f2ede0'), part(box(3.1, 0.2, 2.8, 0, 2.5, 0), BLUE), part(box(1.7, 0.9, 0.06, 0, 1.5, -1.1), '#7fb0c0'), part(box(2.0, 0.08, 0.5, 0, 1.02, -1.25), TIMBER),
  ]);
  put(kiosk, ax - 10.5, -66.5);
  put(kiosk, ax + 10.5, -66.5);
  // Buvettes et tables hautes, le long des gradins nord.
  ['#d93b2f', '#2f7f9c', '#f2c230', '#1f9a52'].forEach((col, i) => {
    put(stall(col, i), 14 + i * 8.5, -50, Math.PI);
    put(highTable(i % 2 ? col : '#f6f5f0'), 13 + i * 8.5, -55.5);
    put(highTable(i % 2 ? null : col), 17.4 + i * 8.5, -57);
  });
  // Dessous des gradins nord : mur peint, accès à la pelouse par le tunnel ; sa sortie sur la pelouse.
  const nb = rowZ(NORTH, NORTH.rows);
  put(template([
    part(box(72, 3.6, 0.2, 0, 1.75, -nb - 0.1), '#efe9da'), part(box(72.3, 0.3, 0.5, 0, 3.5, -nb - 0.2), BLUE), part(box(72, 1.0, 0.08, 0, 4.1, -nb), STEEL),
    part(box(5, 2.7, 0.2, 5, 1.35, -nb - 0.2), '#20282e'), part(box(5.6, 0.36, 0.5, 5, 2.85, -nb - 0.3), '#ffd23f'),
    ...[-30, -20, -10, 18, 28].map((dx) => part(box(3.2, 1.2, 0.1, dx, 1.8, -nb - 0.22), '#8fbccb')),
  ]), 0, 0);
  put(template([part(box(5, 2.2, 2.6, 0, 1.1, 0), '#e9e1cf'), part(box(3.6, 1.8, 0.1, 0, 0.95, 1.3), '#20282e'), part(box(5.2, 0.16, 2.9, 0, 2.28, 0), BLUE)]), 5, -20.6);
  // Drapeaux du parvis.
  ['FR', 'BE', 'NL', 'IT', 'DE', 'ES', 'DK', 'CH', 'CO', 'PL'].forEach((code, i) =>
    put(template([part(prism(0.06, 0.04, 0, 7.6, 6), STEEL), ...flagParts(code, 1.9, 1.25, 6.8, 0).map((g) => g.translate(0.98, 0, 0))]), -54 + i * 4 + (i >= 5 ? 36 : 0), -62.5));
  // Arceaux à vélos.
  const rack = template([limb([0, 0, -0.35], [0, 0.8, -0.35], 0.03, 0.03, STEEL), limb([0, 0, 0.35], [0, 0.8, 0.35], 0.03, 0.03, STEEL), limb([0, 0.8, -0.35], [0, 0.8, 0.35], 0.03, 0.03, STEEL)]);
  const bikes = ['#c43a2c', '#2f6db5', '#f2c230', '#1d1f22', '#1f9a52', '#f4f2ea'].map((col) => template(trackBike(col, '#dfe3e6', 0)));
  for (let i = 0; i < 14; i++) {
    put(rack, -54 + i * 1.1, -50);
    if (random() < 0.75) put(bikes[i % 6]!, -53.6 + i * 1.1, -50);
  }
  // Parking : voitures, cars d'équipe, camion de la télévision.
  const car = (col: string) => template([
    part(box(1.75, 0.62, 4.1, 0, 0.62, 0), col), part(box(1.55, 0.55, 2.1, 0, 1.18, -0.2), '#33454f'), part(box(1.5, 0.08, 1.9, 0, 1.48, -0.2), col),
    ...wheels([[-0.8, -1.3], [0.8, -1.3], [-0.8, 1.3], [0.8, 1.3]], 0.32, 0.2),
    part(box(1.4, 0.14, 0.05, 0, 0.72, 2.06), '#fff3cf'), part(box(1.4, 0.12, 0.05, 0, 0.75, -2.06), '#b3261e'),
  ]);
  const paints = ['#b9c2c8', '#2f3b45', '#c43a2c', '#f4f3ee', '#2f6db5', '#6f8f5a', '#e0b23c'].map(car);
  for (let i = 0; i < 26; i++) for (const dz of [-94, -75]) if (random() < 0.62) put(paints[Math.floor(random() * paints.length)]!, 25.4 + i * 2.8, dz, random() < 0.5 ? 0 : Math.PI);
  const coach = (a: string, b: string) => template([
    part(box(2.5, 2.9, 11.5, 0, 1.95, 0), a), part(box(2.53, 0.95, 9.6, 0, 2.5, -0.4), '#24323b'), part(box(2.54, 0.4, 11.52, 0, 1.2, 0), b), part(box(2.2, 1.4, 0.08, 0, 2.3, 5.76), '#24323b'), part(box(2.3, 0.2, 9, 0, 3.5, -0.4), '#e6eaec'),
    ...wheels([[-1.12, -3.6], [1.12, -3.6], [-1.12, 3.6], [1.12, 3.6]], 0.5, 0.3),
    // Store déplié et vélos de l'équipe.
    part(box(2.6, 0.07, 7, 0, 0, 0).rotateZ(-0.05).translate(2.5, 2.85, 0), b), ...[-3.3, 3.3].map((dz) => part(prism(0.03, 0.03, 0, 2.75, 5, 3.7, dz), STEEL)),
    ...trackBike(b, a, 0).map((g) => g.translate(2.8, 0, 1.5)), ...trackBike(b, a, 0).map((g) => g.translate(2.8, 0, -1.5)),
    ...figure({ skin: '#cc966f', pants: '#2c3340', top: b, hair: '#3a2a1e', pose: 'work' }).map((g) => g.rotateY(-1.6).translate(3.4, 0, 0)),
  ]);
  ([['#f4f3ee', '#c43a2c'], ['#1f3f6d', '#f2c230'], ['#f2c230', '#1d1f22'], ['#1f9a52', '#f4f3ee']] as const).forEach(([a, b], i) => put(coach(a, b), -88 + i * 12, -84));
  put(template([
    part(box(2.5, 3.1, 8, 0, 2.1, 0), '#f4f3ee'), part(box(2.3, 1.9, 1.8, 0, 1.4, 5), '#f4f3ee'), part(box(2.54, 0.6, 8.02, 0, 1.5, 0), BLUE), limb([0, 3.6, -2], [0, 4.8, -2], 0.12, 0.1, STEEL),
    part(prism(0.25, 1.15, 0, 0.6, 14).rotateX(0.7).translate(0, 4.8, -2), '#f0f2f2'), ...wheels([[-1.12, -2.6], [1.12, -2.6], [-1.12, 4.6], [1.12, 4.6]], 0.48, 0.3),
  ]), 62, 56, Math.PI / 2);
  // Visiteurs du parvis et de l'allée.
  const people = { rest: casting(random, 'rest', 14), drink: casting(random, 'drink', 8), crossed: casting(random, 'crossed', 6) };
  const shirts = ['#d93b2f', '#f2c230', '#2f6db5', '#ffffff', '#1f9a52', '#f08a24', '#7a3fa0'].map((s) => new Color(s));
  const visitor = (pose: keyof typeof people, dx: number, dz: number, yaw: number) =>
    guests.put(people[pose][Math.floor(random() * people[pose].length)]!, X + dx, DECK, Z + dz, yaw, 1, 0.95 + random() * 0.1, 1, shirts[Math.floor(random() * shirts.length)]!, [random() * 0.99, DECK, 0, yaw]);
  for (let i = 0; i < 46 * Math.min(1, c.density + 0.35); i++) {
    const near = random() < 0.65;
    visitor(near && random() < 0.5 ? 'drink' : random() < 0.7 ? 'rest' : 'crossed', near ? 10 + random() * 36 : -50 + random() * 60, near ? -59 + random() * 6 : -62 + random() * 10, random() * 6.28);
  }
  for (let i = 0; i < 10; i++) visitor('rest', ax + (random() < 0.5 ? -5.6 : 5.6) + random() - 0.5, -75 - random() * 80, random() < 0.8 ? (random() - 0.5) * 0.6 : Math.PI);
}

// ————————————————————————————————————————————— Construction

export function* buildLac(c: SiteContext): Generator<void> {
  yield* track(c);
  grounds(c.mesh, c.season);
  c.flush();
  yield;
  const stands = new MeshBuilder(65536), lamps = new MeshBuilder(8192);
  mainStand(stands, c);
  terrace(stands, NORTH, -1, true);
  berms(stands);
  c.flush();
  yield;
  const people = new MeshBuilder(196608, FAN_STRIDE);
  yield* crowd(people, stands, c.density);
  const shell = apart(stands, c.mat, 'lac-tribunes');
  if (shell) {
    shell.object.castShadow = true;
    c.moving.push(shell);
  }
  const guests = new MeshBuilder(32768, FAN_STRIDE);
  yield* infield(c, guests);
  c.flush();
  yield;
  equipment(c, lamps);
  c.flush();
  yield;
  forecourt(c, guests);
  signs(c);
  c.flush();
  const fanMat = fanMaterial(c.mat);
  const fans = apart(people, fanMat, 'lac-public');
  if (fans) c.moving.push({ ...fans, dispose: () => { fans.dispose(); fanMat.dispose(); } });
  const visitors = apart(guests, fanMat, 'lac-visiteurs');
  if (visitors) {
    visitors.object.castShadow = true;
    c.moving.push(visitors);
  }
  const lampMat = new THREE.MeshBasicNodeMaterial();
  lampMat.vertexColors = true;
  const heads = apart(lamps, lampMat, 'lac-projecteurs');
  if (heads) c.moving.push({ ...heads, dispose: () => { heads.dispose(); lampMat.dispose(); } });
  const b = boards();
  if (b) c.moving.push(b);
}
