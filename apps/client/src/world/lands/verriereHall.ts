import * as THREE from 'three/webgpu';
import { Color, IcosahedronGeometry } from 'three/webgpu';
import { attribute, cos, exp, float, positionLocal, sin, smoothstep, step, time, uniform, vec3 } from 'three/tsl';
import { rng } from '../../engine/noise.ts';
import { box, MeshBuilder, part, prism, template, type Template } from '../lowPolyKit.ts';
import type { SiteContext } from '../polySites.ts';
import { flagParts, SPONSORS, sponsorAtlas } from './verriereInfield.ts';
import { figure, type Pose } from './verrierePeople.ts';
import { VERRIERE_FENCE, VERRIERE_FLOOR, VERRIERE_OUTER, VERRIERE_RING, verriereContour, verriereHeight } from './verriereTrack.ts';

/**
 * Salle couverte du vélodrome de la Verrière : gradins sur tout le tour (plus hauts dans les virages, au-dessus du bois
 * relevé), public sur chaque rang, mur et toit à charpente, panneaux lumineux, projecteurs qui balaient la piste,
 * drapeaux accrochés en haut des gradins, guirlandes et zone de fête (stands, tables hautes, foule) dans le virage ouest.
 *
 * Mur, toit et public ne portent pas d'ombre : la salle reste éclairée comme par ses lampes, quel que soit le soleil.
 */

const WHITE = new Color(0xffffff);
const { x, z, half, radius } = VERRIERE_RING;
const DECK = VERRIERE_FLOOR + 0.13;
/** Rangs des gradins (le premier est l'allée au ras de la balustrade), profondeur et hauteur d'un rang. */
const ROWS = 12;
const ROW_D = 0.95;
const ROW_H = 0.5;
const BACK = VERRIERE_OUTER + ROWS * ROW_D;
/** Hauteur du plafond (au-dessus du haut des gradins des virages). */
const ROOF = DECK + 16.5;
const SEATS = ['#e2a23b', '#f0c24a', '#e2a23b', '#2f6db5'].map((c) => new Color(c));
const AISLE = new Color('#9aa3a6');
const RISER = new Color('#4b5560');
const WALL_IN = new Color('#d3d8dc');
const WALL_OUT = new Color('#86aebe');
const CEILING = new Color('#c4cad0');
const ROOF_TOP = new Color('#55636f');

type V3 = readonly [number, number, number];

/** Triangle tourné vers `n` (la face visible est celle que regarde `n`). */
function face(m: MeshBuilder, a: V3, b: V3, c: V3, n: V3, col: Color): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
  if (dot >= 0) m.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], col);
  else m.tri(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2], col);
}

function quad(m: MeshBuilder, a: V3, b: V3, c: V3, d: V3, n: V3, col: Color): void {
  face(m, a, b, c, n, col);
  face(m, a, c, d, n, col);
}

/** Direction horizontale vers la corde (l'intérieur de la salle) depuis (px, pz). */
function inward(px: number, pz: number): [number, number] {
  const cx = Math.max(x - half, Math.min(x + half, px));
  const dx = cx - px, dz = z - pz;
  const L = Math.hypot(dx, dz) || 1;
  return [dx / L, dz / L];
}

/** Hauteur du bord extérieur du bois au point j des contours (les rangs la suivent : plus hauts dans les virages). */
const EDGE = verriereContour(VERRIERE_OUTER);
const edgeY = (j: number): number => verriereHeight(EDGE[j]![0], VERRIERE_OUTER);
const rowY = (j: number, r: number): number => edgeY(j) + 0.82 + r * ROW_H;

// ————————————————————————————————————————————— Gradins, mur, toit

function* stands(m: MeshBuilder): Generator<void> {
  const rings = Array.from({ length: ROWS + 1 }, (_, r) => verriereContour(VERRIERE_OUTER + r * ROW_D));
  const n = EDGE.length - 1;
  for (let r = 0; r < ROWS; r++) {
    const a = rings[r]!, b = rings[r + 1]!;
    for (let j = 0; j < n; j++) {
      const ya = rowY(j, r), yb = rowY(j + 1, r);
      // Allée du bas en béton, puis sièges par secteurs de couleur ; escaliers tous les 24 points.
      const col = r === 0 || j % 24 < 2 ? AISLE : SEATS[Math.floor(j / 24) % SEATS.length]!;
      const [ax, az] = a[j]!, [bx, bz] = a[j + 1]!, [cx, cz] = b[j]!, [dx, dz] = b[j + 1]!;
      m.triUp(ax, ya, az, bx, yb, bz, cx, ya, cz, col);
      m.triUp(bx, yb, bz, dx, yb, dz, cx, ya, cz, col);
      if (r > 0) {
        const [ix, iz] = inward(ax, az);
        quad(m, [ax, ya - ROW_H, az], [bx, yb - ROW_H, bz], [bx, yb, bz], [ax, ya, az], [ix, 0, iz], RISER);
      }
    }
    yield;
  }
  // Mur du fond, du sol au plafond : sombre dedans, vitré dehors (la « verrière »).
  const back = rings[ROWS]!;
  for (let j = 0; j < n; j++) {
    const [ax, az] = back[j]!, [bx, bz] = back[j + 1]!;
    const [ix, iz] = inward(ax, az);
    quad(m, [ax, rowY(j, ROWS - 1), az], [bx, rowY(j + 1, ROWS - 1), bz], [bx, ROOF, bz], [ax, ROOF, az], [ix, 0, iz], WALL_IN);
    quad(m, [ax, DECK - 4, az], [bx, DECK - 4, bz], [bx, ROOF + 0.6, bz], [ax, ROOF + 0.6, az], [-ix, 0, -iz], j % 6 === 0 ? ROOF_TOP : WALL_OUT);
  }
  // Plafond (vu d'en bas) et toit (vu d'en haut), en éventail depuis le centre : le contour est convexe.
  for (let j = 0; j < n; j++) {
    const [ax, az] = back[j]!, [bx, bz] = back[j + 1]!;
    face(m, [x, ROOF + 3, z], [ax, ROOF, az], [bx, ROOF, bz], [0, -1, 0], CEILING);
    face(m, [x, ROOF + 3.6, z], [ax, ROOF + 0.6, az], [bx, ROOF + 0.6, bz], [0, 1, 0], ROOF_TOP);
  }
  yield;
}

/**
 * Charpente apparente en acier blanc (fermes en treillis en travers de la salle, pannes en long), lampes cloches sous
 * les fermes et drapeaux du monde entier suspendus au-dessus de la piste et du centre.
 */
function trusses(m: MeshBuilder, lights: MeshBuilder): void {
  const STEEL = '#e4e7ea';
  const TOP = ROOF - 0.15, DEPTH = 1.5, BOTTOM = TOP - DEPTH;
  const R = radius + BACK;
  const span = (dx: number): number => {
    const e = Math.max(0, Math.abs(dx) - half);
    return 2 * Math.sqrt(Math.max(0, R * R - e * e)) - 0.6;
  };
  const housing = template([part(prism(0.42, 0.16, -0.5, 0, 8), '#59626b'), part(box(0.04, 0.8, 0.04, 0, 0.4, 0), '#59626b')]);
  const glow = template([part(prism(0.4, 0.4, -0.54, -0.49, 8), '#fff4d8')]);
  const codes = ['FR', 'BE', 'NL', 'IT', 'DE', 'ES', 'DK', 'CO', 'IE', 'AT', 'PL', 'UA', 'AR', 'PE', 'HU', 'RO', 'EE', 'LU', 'CH', 'SE'];
  const flags = codes.map((code) => template(flagParts(code, 1.7, 1.05, -0.62, 0)));
  const random = rng(77);
  let f = 0;
  for (let dx = -half - R + 5; dx <= half + R - 5; dx += 6) {
    const L = span(dx);
    if (L < 8) continue;
    // Ferme : membrures haute et basse, montants et diagonales alternées tous les 2 m.
    const n = Math.max(2, Math.round(L / 2));
    const step = L / n;
    const diag = Math.hypot(step, DEPTH);
    const pieces: THREE.BufferGeometry[] = [
      part(box(0.22, 0.22, L, 0, TOP, 0), STEEL),
      part(box(0.22, 0.22, L, 0, BOTTOM, 0), STEEL),
    ];
    for (let i = 0; i <= n; i++) {
      const zz = -L / 2 + i * step;
      pieces.push(part(box(0.1, DEPTH, 0.1, 0, (TOP + BOTTOM) / 2, zz), STEEL));
      if (i < n) pieces.push(part(box(0.08, diag, 0.08).rotateX((i % 2 ? 1 : -1) * Math.atan2(step, DEPTH)).translate(0, (TOP + BOTTOM) / 2, zz + step / 2), STEEL));
    }
    m.put(template(pieces), x + dx, 0, z, 0, 1, 1, 1, WHITE);
    // Lampes cloches tous les 4 à 5 m, drapeaux entre elles.
    for (let s = -L / 2 + 2.5; s <= L / 2 - 2.5; s += 4.4) {
      m.put(housing, x + dx, BOTTOM, z + s, 0, 1, 1, 1, WHITE);
      lights.put(glow, x + dx, BOTTOM, z + s, 0, 1, 1, 1, WHITE);
      const fz = z + s + 2.2;
      if (fz < z + L / 2 - 1.5 && random() < 0.7) m.put(flags[f++ % flags.length]!, x + dx, BOTTOM - 0.05, fz, Math.PI / 2 + (random() < 0.5 ? 0 : Math.PI), 1, 1, 1, WHITE);
    }
  }
  // Pannes en long, tous les 5 m, posées sur les fermes.
  for (let dz = -R + 3; dz <= R - 3; dz += 5) {
    const L = 2 * (half + Math.sqrt(Math.max(0, R * R - dz * dz))) - 1;
    m.put(template([part(box(L, 0.16, 0.16, 0, TOP + 0.19, 0), STEEL)]), x, 0, z + dz, 0, 1, 1, 1, WHITE);
  }
}

/** Drapeaux accrochés en haut des gradins, face à la piste. */
function hangingFlags(m: MeshBuilder): void {
  const codes = ['FR', 'BE', 'NL', 'IT', 'DE', 'ES', 'DK', 'CO'];
  const ring = verriereContour(BACK - 0.25);
  const flags = codes.map((code) => template(flagParts(code, 2.2, 1.4, 0, 0)));
  let k = 0;
  for (let j = 6; j < ring.length - 1; j += 13) {
    const [px, pz] = ring[j]!;
    const [ix, iz] = inward(px, pz);
    m.put(flags[k++ % flags.length]!, px, ROOF - 2.0, pz, Math.atan2(ix, iz), 1, 1, 1, WHITE);
  }
}

// ————————————————————————————————————————————— Bandeaux lumineux

/** Points tous les `step` m le long d'une polyligne (les multiples de `step` tombent juste) ; f = indice fractionnaire. */
function resample(points: ReadonlyArray<readonly [number, number]>, step: number): Array<{ x: number; z: number; f: number; s: number }> {
  const out: Array<{ x: number; z: number; f: number; s: number }> = [];
  let s = 0, next = 0;
  for (let j = 0; j < points.length - 1; j++) {
    const [ax, az] = points[j]!, [bx, bz] = points[j + 1]!;
    const L = Math.hypot(bx - ax, bz - az);
    while (next <= s + L) {
      const k = L ? (next - s) / L : 0;
      out.push({ x: ax + (bx - ax) * k, z: az + (bz - az) * k, f: j + k, s: next });
      next += step;
    }
    s += L;
  }
  return out;
}

const PANEL_M = 6;

/**
 * Bandeau de publicités (atlas des sponsors, un panneau tous les 6 m) le long de `points`, de y0 à y1, tourné vers
 * `normal` (côté de qui le lit) ; le texte se lit de gauche à droite.
 */
export function ribbon(pos: number[], uv: number[], points: ReadonlyArray<readonly [number, number]>, y0: (f: number) => number, y1: (f: number) => number, normal: (px: number, pz: number) => [number, number], first = 0): void {
  const pts = resample(points, 0.5);
  const n = SPONSORS.length;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!, b = pts[i + 1]!;
    const panel = Math.floor((a.s + 1e-6) / PANEL_M);
    const ua = (a.s - panel * PANEL_M) / PANEL_M, ub = Math.min(1, (b.s - panel * PANEL_M) / PANEL_M);
    const [nx, nz] = normal(a.x, a.z);
    // Droite du lecteur (il regarde vers −normale) : le texte avance dans ce sens.
    const forward = (b.x - a.x) * nz - (b.z - a.z) * nx > 0;
    const [u0, u1] = forward ? [ua, ub] : [1 - ua, 1 - ub];
    const slot = (panel + first) % n;
    const v1 = 1 - slot / n, v0 = 1 - (slot + 1) / n;
    const A = [a.x, y0(a.f), a.z], B = [b.x, y0(b.f), b.z], C = [b.x, y1(b.f), b.z], D = [a.x, y1(a.f), a.z];
    const quadUv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    // Ordre des sommets pour que la face visible regarde `normal`.
    const ex = B[0]! - A[0]!, ez = B[2]! - A[2]!;
    // (B − A) × (D − A) est horizontal et vaut (−ez, ex) × hauteur.
    const facing = ex * nz - ez * nx;
    const order = facing > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    const vs = [A, B, C, D];
    for (const k of order) {
      pos.push(...vs[k]!);
      uv.push(...quadUv[k]!);
    }
  }
}

function lerpRowY(f: number, r: number): number {
  const j = Math.min(EDGE.length - 2, Math.floor(f)), k = f - j;
  return rowY(j, r) * (1 - k) + rowY(j + 1, r) * k;
}

/** Bandeaux lumineux : devant le premier rang, sous le plafond, et anneau d'écrans suspendu au-dessus du centre. */
function ledRibbons(): { object: THREE.Object3D; step: () => void; dispose: () => void } | null {
  const map = sponsorAtlas();
  if (!map) return null;
  const pos: number[] = [], uv: number[] = [];
  const toTrack = (px: number, pz: number) => inward(px, pz);
  ribbon(pos, uv, verriereContour(VERRIERE_OUTER + ROW_D - 0.02), (f) => lerpRowY(f, 0) + 0.02, (f) => lerpRowY(f, 1) - 0.03, toTrack);
  ribbon(pos, uv, verriereContour(BACK - 0.03), () => ROOF - 0.85, () => ROOF - 0.2, toTrack, 3);
  // Panneaux au bas de la barrière du centre, lus depuis la piste : simples panneaux peints, sans lumière propre.
  const fencePos: number[] = [], fenceUv: number[] = [];
  ribbon(fencePos, fenceUv, verriereContour(VERRIERE_FENCE + 0.04), () => DECK + 0.05, () => DECK + 0.6, (px, pz) => { const [ix, iz] = inward(px, pz); return [-ix, -iz]; }, 2);
  // Anneau ovale suspendu autour de l'écran géant, lisible depuis la piste.
  const ring: Array<[number, number]> = [];
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    ring.push([x + 15 * Math.cos(a), z - 1.5 + 9 * Math.sin(a)]);
  }
  const outward = (px: number, pz: number): [number, number] => {
    const dx = (px - x) / 225, dz = (pz - z + 1.5) / 81;
    const L = Math.hypot(dx, dz) || 1;
    return [dx / L, dz / L];
  };
  ribbon(pos, uv, ring, () => ROOF - 4.6, () => ROOF - 3.6, outward, 5);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const fenceGeo = new THREE.BufferGeometry();
  fenceGeo.setAttribute('position', new THREE.Float32BufferAttribute(fencePos, 3));
  fenceGeo.setAttribute('uv', new THREE.Float32BufferAttribute(fenceUv, 2));
  fenceGeo.computeVertexNormals();
  const fence = new THREE.Mesh(fenceGeo, new THREE.MeshStandardNodeMaterial({ map, color: 0xd2d2d2, roughness: 0.85 }));
  fence.name = 'verriere-panneaux';
  fence.receiveShadow = true;
  // Écrans : surtout leur propre lumière (peu de celle de la salle), assez basse pour garder des couleurs franches.
  const mat = new THREE.MeshStandardNodeMaterial({ map, color: 0x6a6a6a, emissiveMap: map, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.14, roughness: 0.8 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'verriere-bandeaux';
  mesh.receiveShadow = false;
  // Dos de l'anneau et câbles : un ruban sombre, un peu en retrait.
  const back = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.1, 48, 1, true), new THREE.MeshStandardNodeMaterial({ color: 0x1a222c, roughness: 0.8, side: THREE.BackSide }));
  back.scale.set(14.9, 1, 8.9);
  back.position.set(x, ROOF - 4.1, z - 1.5);
  const cableGeo = new THREE.BoxGeometry(0.05, 3.6, 0.05);
  const group = new THREE.Group();
  group.add(mesh, back, fence);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const cable = new THREE.Mesh(cableGeo, back.material);
    cable.position.set(x + 14.9 * Math.cos(a), ROOF - 1.8, z - 1.5 + 8.9 * Math.sin(a));
    group.add(cable);
  }
  return {
    object: group,
    step: () => {},
    dispose: () => {
      g.dispose();
      map.dispose();
      mat.dispose();
      fenceGeo.dispose();
      (fence.material as THREE.Material).dispose();
      back.geometry.dispose();
      (back.material as THREE.Material).dispose();
      cableGeo.dispose();
    },
  };
}

// ————————————————————————————————————————————— Public

/** Teintes de pantalons et de shorts : jean, beige, gris, noir, kaki, marron, blanc cassé. */
const PANTS = ['#3b5b8c', '#2a3f66', '#5d7fae', '#c9b48a', '#7d7f80', '#1f2328', '#6b6a3f', '#5a4232', '#e3ddd0'];
const SKINS = ['#eac39d', '#cc966f', '#9c694d', '#684936'];
/** Une part du public est en short. */
export const SHORTS = 0.3;

/** Toutes les tenues (peau × bas × short) d'un gabarit, tirées au hasard ensuite. */
export function outfits<T>(make: (skin: string, pants: string, shorts: boolean) => T): { long: T[]; short: T[] } {
  const long: T[] = [], short: T[] = [];
  for (const s of SKINS) for (const p of PANTS) {
    long.push(make(s, p, false));
    short.push(make(s, p, true));
  }
  return { long, short };
}

/** Spectateur assis (t-shirt teinté par la couleur de pose), bras en bas ou levés. */
export function fanTemplate(skin: string, pants: string, shorts: boolean, armsUp: boolean): Template {
  return template([
    // En short : jambes nues sous le genou.
    part(box(0.3, 0.42, 0.12, 0, 0.21, 0.32), shorts ? skin : pants),
    part(box(0.32, 0.14, 0.42, 0, 0.47, 0.14), pants),
    part(box(0.36, 0.5, 0.24, 0, 0.78, -0.04), '#ffffff', 1),
    ...(armsUp ? [-1, 1].map((s) => part(box(0.1, 0.5, 0.11).rotateZ(s * -0.1).translate(s * 0.235, 1.22, -0.02), '#ffffff', 1, 1)) : []),
    part(new IcosahedronGeometry(0.13, 0).translate(0, 1.18, -0.03), skin),
  ]);
}

/** Public animé : excitation des gradins (0–1) et passage des coureurs, réglés à chaque image (hallCheer). */
const cheerLevel = uniform(0);
const cheerAt = uniform(new THREE.Vector2(1e6, 1e6));

/** Excitation des gradins et endroit où passent les coureurs : les spectateurs proches se lèvent les premiers. */
export function hallCheer(level: number, px: number, pz: number): void {
  cheerLevel.value = level;
  cheerAt.value.set(px, pz);
}

/** Flottants d'animation d'une personne : hasard (+ 1 pour les bras), hauteur des pieds, assis, orientation. */
export const FAN_STRIDE = 4;

/**
 * Matériau du public, animé sur la carte graphique (un seul maillage) : chacun se balance, et selon l'excitation se
 * lève, sautille et agite les bras (le long du corps quand c'est calme).
 */
export function fanMaterial(base: THREE.Material): THREE.MeshStandardNodeMaterial {
  const mat = (base as THREE.MeshStandardNodeMaterial).clone();
  const a = attribute<'vec4'>('anim', 'vec4');
  const arm = step(1, a.x);
  const seed = a.x.fract();
  const shy = seed.mul(17.31).fract();
  const h = positionLocal.y.sub(a.y);
  const dx = positionLocal.x.sub(cheerAt.x), dz = positionLocal.z.sub(cheerAt.y);
  const near = exp(dx.mul(dx).add(dz.mul(dz)).div(-700));
  const heat = cheerLevel.mul(0.6).add(near.mul(cheerLevel.mul(0.5).add(0.4)));
  // Les plus enthousiastes d'abord ; les timides seulement au plus fort.
  const on = smoothstep(shy.mul(0.85).add(0.05), shy.mul(0.85).add(0.3), heat);
  const rise = on.mul(0.34).mul(a.z).mul(smoothstep(0.02, 0.4, h));
  const body = a.z.mul(smoothstep(0.02, 0.4, h)).add(float(1).sub(a.z));
  const hop = sin(time.mul(seed.mul(2).add(5)).add(seed.mul(40))).abs().mul(on).mul(0.1).mul(body);
  const raised = on.max(step(shy, 0.12));
  const drop = arm.mul(float(1).sub(raised)).mul(0.5);
  const sway = sin(time.mul(seed.add(0.7)).add(seed.mul(50))).mul(on.mul(0.04).add(0.025)).mul(h.max(0));
  const wave = sin(time.mul(seed.mul(3).add(6)).add(seed.mul(30))).mul(arm).mul(raised).mul(h.sub(0.95).max(0)).mul(0.3);
  const side = sway.add(wave);
  mat.positionNode = positionLocal.add(vec3(side.mul(cos(a.w)), rise.add(hop).sub(drop), side.mul(sin(a.w)).negate()));
  return mat;
}

function* crowd(m: MeshBuilder, seats: MeshBuilder, density: number): Generator<void> {
  const random = rng(9364);
  const sitting = outfits((s, p, sh) => fanTemplate(s, p, sh, false));
  const cheering = outfits((s, p, sh) => fanTemplate(s, p, sh, true));
  const shirts = ['#d93b2f', '#f2c230', '#2f6db5', '#ffffff', '#1f9a52', '#f08a24', '#7a3fa0', '#111827', '#e8e3d3', '#ffd23f'].map((c) => new Color(c));
  const fill = 0.7 * Math.min(1, density + 0.35);
  // Siège vide : assise et dossier à la couleur du secteur.
  const seat = template([part(box(0.42, 0.06, 0.34, 0, 0.3, 0.02), '#ffffff', 1), part(box(0.42, 0.4, 0.06, 0, 0.5, -0.16), '#ffffff', 1)]);
  for (let r = 1; r < ROWS; r++) {
    const ring = verriereContour(VERRIERE_OUTER + r * ROW_D + 0.6);
    for (let j = 0; j < ring.length - 1; j++) {
      if (j % 24 < 2) continue;
      const [ax, az] = ring[j]!, [bx, bz] = ring[j + 1]!;
      const L = Math.hypot(bx - ax, bz - az);
      for (let s = random() * 0.3; s < L; s += 0.7) {
        const t = s / L;
        const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
        if (random() > fill) {
          const [ix, iz] = inward(px, pz);
          seats.put(seat, px, rowY(j, r) * (1 - t) + rowY(j + 1, r) * t, pz, Math.atan2(ix, iz), 1, 1, 1, SEATS[Math.floor(j / 24) % SEATS.length]!);
          continue;
        }
        // La cabine des commentateurs occupe le haut de la tribune d'arrivée.
        if (r >= 8 && pz > z && Math.abs(px - (x - 1)) < 3.2) continue;
        const y = rowY(j, r) * (1 - t) + rowY(j + 1, r) * t;
        const [ix, iz] = inward(px, pz);
        const kind = random() < 0.45 ? cheering : sitting;
        const pool = random() < SHORTS ? kind.short : kind.long;
        const sc = 0.9 + random() * 0.2;
        const yaw = Math.atan2(ix, iz) + (random() - 0.5) * 0.4;
        m.put(pool[Math.floor(random() * pool.length)]!, px, y, pz, yaw, sc, sc, sc, shirts[Math.floor(random() * shirts.length)]!, [random() * 0.99, y, 1, yaw]);
      }
    }
    yield;
  }
}

// ————————————————————————————————————————————— Zone de fête (virage ouest)

const HAIRS = ['#3a2a1e', '#1d1a18', '#7a5230', '#c79a55', '#8d8a86'];

/** Quelques dizaines de silhouettes par geste (peau, bas, coiffure au hasard), t-shirt teinté à la pose. */
export function casting(random: () => number, pose: Pose, n: number): Template[] {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  return Array.from({ length: n }, () => template(figure({
    skin: pick(SKINS), pants: pick(PANTS), hair: pick(HAIRS), shorts: random() < SHORTS, pose, ...(random() < 0.2 ? { cap: pick(['#d93b2f', '#ffffff', '#1f6fb2', '#ffd23f']) } : {}),
  })));
}

/** Stand de nourriture ouvert vers +z : comptoir garni, vendeur, étagères au fond, auvent rayé à la couleur `canopy`. */
export function stall(canopy: string, k: number): Template {
  return template([
    part(box(2.6, 1.0, 0.9, 0, 0.5, 0.4), '#e9e2d0'),
    part(box(2.6, 0.08, 1.0, 0, 1.04, 0.4), '#8a5a3a'),
    part(box(2.6, 0.2, 0.02, 0, 0.75, 0.86), canopy),
    // Trois parois en bois peint, étagères et bocaux, bande de couleur au dos.
    part(box(2.8, 2.4, 0.08, 0, 1.2, -1.3), '#c9b48f'),
    part(box(2.84, 0.5, 0.1, 0, 1.75, -1.32), canopy),
    ...[-1, 1].map((s) => part(box(0.08, 2.4, 1.5, s * 1.38, 1.2, -0.6), '#b99f76')),
    ...[1.2, 1.65].flatMap((y, r) => [part(box(2.5, 0.04, 0.26, 0, y, -1.12), '#8a5a3a'), ...[-1, -0.6, -0.2, 0.2, 0.6, 1].map((dx, i) => part(prism(0.07, 0.06, y + 0.02, y + 0.22, 6, dx, -1.12), ['#d93b2f', '#f2c230', '#1f9a52', '#e8e2d2'][(i + r + k) % 4]!))]),
    // Vendeur et ce qu'il vend.
    ...figure({ skin: SKINS[k % SKINS.length]!, pants: '#2c3340', top: '#f2efe6', hair: HAIRS[k % HAIRS.length]!, cap: canopy, pose: 'work' }).map((g) => g.translate((k % 3 - 1) * 0.45, 0, -0.45)),
    part(box(0.5, 0.16, 0.34, -0.85, 1.16, 0.45), '#b5763c'),
    ...[0, 1, 2, 3].map((i) => part(prism(0.045, 0.055, 1.08, 1.24, 6, 0.6 + i * 0.16, 0.5), '#f0b53a')),
    ...[-1.35, 1.35].map((dx) => part(box(0.08, 2.6, 0.08, dx, 1.3, 0.85), '#3a3f44')),
    ...[0, 1, 2, 3].map((i) => part(box(0.7, 0.14, 2.0, -1.05 + i * 0.7, 2.66, -0.05).rotateX(0.12), i % 2 ? '#ffffff' : canopy)),
    part(box(2.4, 0.5, 0.08, 0, 3.05, 0.9), canopy),
  ]);
}

/** Table haute, avec ou sans parasol. */
export function highTable(parasol: string | null): Template {
  return template([
    part(prism(0.06, 0.06, 0, 1.05, 6), '#3a3f44'),
    part(prism(0.42, 0.42, 1.05, 1.1, 10), '#b48a5e'),
    part(prism(0.3, 0.3, 0, 0.04, 8), '#3a3f44'),
    ...(parasol ? [part(prism(0.03, 0.03, 1.1, 2.5, 5), '#e8e8e8'), part(prism(1.4, 0.05, 2.3, 2.75, 8), parasol)] : []),
  ]);
}

function* fanZone(c: SiteContext, bulbs: MeshBuilder, guests: MeshBuilder): Generator<void> {
  const random = rng(5120);
  const cx = x - half - 2, cz = z;
  const canopies = ['#d93b2f', '#1f6fb2', '#f2c230', '#1f9a52', '#f08a24'];
  // Buvettes en arc de cercle, ouvertes vers la piste.
  canopies.forEach((col, i) => {
    const a = Math.PI / 2 + 0.45 + i * ((Math.PI - 0.9) / (canopies.length - 1));
    const px = cx + 10.6 * Math.cos(a), pz = cz + 10.6 * Math.sin(a);
    c.mesh.put(stall(col, i), px, DECK, pz, Math.atan2(px - cx, pz - cz), 1, 1, 1, WHITE);
  });
  yield;
  const tables: Array<[number, number]> = [];
  for (let i = 0; i < 9; i++) {
    const a = Math.PI / 2 + 0.3 + random() * (Math.PI - 0.6), d = 2.5 + random() * 5;
    const px = cx + d * Math.cos(a), pz = cz + d * Math.sin(a);
    tables.push([px, pz]);
    c.mesh.put(highTable(i % 3 === 0 ? canopies[i % canopies.length]! : null), px, DECK, pz, 0, 1, 1, 1, WHITE);
  }
  // Foule tournée vers la piste : accoudée à la barrière, autour des tables, entre les stands.
  const people = { rest: casting(random, 'rest', 14), drink: casting(random, 'drink', 10), rail: casting(random, 'rail', 12), cheer: casting(random, 'cheer', 8), crossed: casting(random, 'crossed', 6) };
  const shirts = ['#d93b2f', '#f2c230', '#2f6db5', '#ffffff', '#1f9a52', '#f08a24', '#7a3fa0', '#111827'].map((s) => new Color(s));
  const shirt = () => shirts[Math.floor(random() * shirts.length)]!;
  const stand = (pose: keyof typeof people, px: number, pz: number, yaw: number, tall: number) =>
    guests.put(people[pose][Math.floor(random() * people[pose].length)]!, px, DECK, pz, yaw, 1, 0.95 + random() * tall, 1, shirt(), [random() * 0.99, DECK, 0, yaw]);
  /** Cap vers la piste la plus proche. */
  const toTrack = (px: number, pz: number) => {
    const [ix, iz] = inward(px, pz);
    return Math.atan2(-ix, -iz);
  };
  const many = Math.min(1, c.density + 0.35);
  for (const [tx, tz] of tables)
    for (let k = 0; k < 3; k++) {
      // Derrière et sur les côtés de la table : on boit un verre en regardant la piste.
      const a = toTrack(tx, tz) + Math.PI + (k - 1) * 1.25 + (random() - 0.5) * 0.4;
      const px = tx + Math.sin(a) * 0.72, pz = tz + Math.cos(a) * 0.72;
      stand(random() < 0.7 ? 'drink' : 'rest', px, pz, toTrack(px, pz) + (random() - 0.5) * 0.5, 0.1);
    }
  for (let i = 0; i < 40 * many; i++) {
    const a = Math.PI / 2 + 0.15 + random() * (Math.PI - 0.3), d = 2 + random() * 6.2;
    const px = cx + d * Math.cos(a), pz = cz + d * Math.sin(a);
    if (tables.some(([tx, tz]) => Math.hypot(px - tx, pz - tz) < 1.2)) continue;
    stand(random() < 0.6 ? 'rest' : random() < 0.5 ? 'crossed' : 'cheer', px, pz, toTrack(px, pz) + (random() - 0.5) * 0.7, 0.12);
  }
  // Accoudés à la barrière, sur tout le tour sauf devant les stands d'équipe.
  const fence = verriereContour(VERRIERE_FENCE - 0.42);
  for (let j = 0, gone = 0; j < fence.length - 1; j++) {
    const [px, pz] = fence[j]!, [qx, qz] = fence[j + 1]!;
    gone += Math.hypot(qx - px, qz - pz);
    if (gone < 1.05) continue;
    gone = 0;
    if (pz < z && Math.abs(px - x) < half + 4 || random() > 0.62 * many) continue;
    stand(random() < 0.72 ? 'rail' : random() < 0.6 ? 'cheer' : 'crossed', px, pz, toTrack(px, pz) + (random() - 0.5) * 0.3, 0.12);
  }
  // Public devant le podium (virage est), tourné vers lui.
  for (let i = 0; i < 14 * many; i++) stand('rest', x + half - 2.5 + random() * 3, z - 1 + random() * 6, Math.PI / 2 + (random() - 0.5) * 0.6, 0.12);
  // Mât central et guirlandes en étoile jusqu'aux stands.
  c.mesh.put(template([part(prism(0.09, 0.07, 0, 6.2, 6), '#3a3f44')]), cx, DECK, cz, 0, 1, 1, 1, WHITE);
  const bulb = template([part(box(0.14, 0.14, 0.14), '#fff0b8')]);
  for (let i = 0; i < 9; i++) {
    const a = Math.PI / 2 + 0.2 + i * ((Math.PI - 0.4) / 8);
    const ex = cx + 13 * Math.cos(a), ez = cz + 13 * Math.sin(a);
    for (let t = 0.06; t < 1; t += 0.06) {
      const y = DECK + 6.1 + (3.4 - 6.1) * t - 1.1 * Math.sin(Math.PI * t);
      bulbs.put(bulb, cx + (ex - cx) * t, y, cz + (ez - cz) * t, 0, 1, 1, 1, WHITE);
    }
  }
  c.flush();
}

// ————————————————————————————————————————————— Projecteurs

function beams(): { object: THREE.Object3D; step: (t: number) => void; dispose: () => void } {
  const geo = new THREE.CylinderGeometry(0.3, 2.1, 1, 18, 1, true).translate(0, -0.5, 0);
  const group = new THREE.Group();
  group.name = 'verriere-projecteurs';
  const mats = ['#9fd4ff', '#ffe2a8'].map((col) => new THREE.MeshBasicNodeMaterial({ color: col, transparent: true, opacity: 0.055, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  // Ils balaient le centre de la salle (jamais la piste : un faisceau devant la caméra la voilerait).
  const track = verriereContour(-10);
  const n = track.length - 1;
  const items = Array.from({ length: 8 }, (_, i) => {
    const cone = new THREE.Mesh(geo, mats[i % 2]!);
    cone.frustumCulled = false;
    cone.castShadow = cone.receiveShadow = false;
    cone.position.set(x + (i - 3.5) * 7, ROOF - 0.9, z + (i % 2 ? 5 : -5));
    group.add(cone);
    return cone;
  });
  const down = new THREE.Vector3(0, -1, 0);
  const dir = new THREE.Vector3();
  return {
    object: group,
    // Chaque projecteur fait lentement le tour du centre, décalé des autres.
    step: (t) => {
      items.forEach((cone, i) => {
        const f = ((t * 0.018 + i / items.length) % 1) * n;
        const j = Math.floor(f), k = f - j;
        const [ax, az] = track[j]!, [bx, bz] = track[j + 1]!;
        const tx = ax + (bx - ax) * k, tz = az + (bz - az) * k;
        dir.set(tx - cone.position.x, DECK - cone.position.y, tz - cone.position.z);
        const L = dir.length();
        cone.quaternion.setFromUnitVectors(down, dir.divideScalar(L));
        cone.scale.set(1, L, 1);
      });
    },
    dispose: () => {
      geo.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

// ————————————————————————————————————————————— Construction

/** Maillage à part, sans ombre portée (mur, toit, public) ou sans éclairage (lampes). */
export function apart(b: MeshBuilder, mat: THREE.Material, name: string): { object: THREE.Mesh; step: () => void; dispose: () => void } | null {
  const g = b.geometry();
  if (!g) return null;
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return { object: mesh, step: () => {}, dispose: () => g.dispose() };
}

export function* verriereHall(c: SiteContext): Generator<void> {
  const hall = new MeshBuilder(65536);
  const lights = new MeshBuilder(4096);
  yield* stands(hall);
  trusses(hall, lights);
  hangingFlags(hall);
  yield;
  const people = new MeshBuilder(262144, FAN_STRIDE);
  yield* crowd(people, hall, c.density);
  const shell = apart(hall, c.mat, 'verriere-salle');
  if (shell) c.moving.push(shell);
  yield;
  const fanMat = fanMaterial(c.mat);
  const fans = apart(people, fanMat, 'verriere-public');
  if (fans) c.moving.push({ ...fans, dispose: () => { fans.dispose(); fanMat.dispose(); } });
  yield;
  const guests = new MeshBuilder(32768, FAN_STRIDE);
  yield* fanZone(c, lights, guests);
  const party = apart(guests, fanMat, 'verriere-fete');
  if (party) {
    party.object.castShadow = true;
    c.moving.push(party);
  }
  const lampMat = new THREE.MeshBasicNodeMaterial();
  lampMat.vertexColors = true;
  const lamps = apart(lights, lampMat, 'verriere-lampes');
  if (lamps) {
    lamps.object.receiveShadow = false;
    c.moving.push({ ...lamps, dispose: () => { lamps.dispose(); lampMat.dispose(); } });
  }
  c.moving.push(beams());
  const leds = ledRibbons();
  if (leds) c.moving.push(leds);
}
