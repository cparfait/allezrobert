import * as THREE from 'three/webgpu';
import { cullAfterWarmup } from './cullWarmup.ts';
import { attribute, uv, vec3, float, uniform, mix, smoothstep, step, fract, abs, mx_noise_float, positionWorld, max, fwidth, positionLocal, sign } from 'three/tsl';
import type { QualitySettings } from '../engine/quality.ts';
import { LOW_POLY } from '../engine/style.ts';
import type { LoadedTile } from './types.ts';
import { assembleLines, pointAt, RER, trainsAt, type RailLine, type RailPiece } from './railgeom.ts';
import { railColor } from './railLivery.ts';
import { fillDips, pinEnd, RAIL_DIP_WINDOW_M } from './railProfile.ts';

/** Écartement des rails (m, entre axes des files de rails). */
const GAUGE = 1.505;
/** Sol plus bas que ceci sous la voie (m) : tablier au lieu du talus de ballast jusqu’au sol (passage creusé dessous). */
const RAIL_DECK_GAP_M = 2.5;
const CAR_LEN = 25.6;
const CAR_PITCH = 26;
const CARS = 8;
const MAX_TRAINS = 6;

/** Ajoute une boîte (non indexée) à un tampon position / uv / kind. */
function pushBox(pos: number[], uvs: number[], kinds: number[], kind: number, c: THREE.Vector3, ux: THREE.Vector3, uy: THREE.Vector3, uz: THREE.Vector3, hx: number, hy: number, hz: number): void {
  const corner = (sx: number, sy: number, sz: number) => c.clone().addScaledVector(ux, sx * hx).addScaledVector(uy, sy * hy).addScaledVector(uz, sz * hz);
  const faces: Array<[number, number, number][]> = [
    [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]],
    [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]],
    [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]],
    [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
    [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]],
  ];
  for (const f of faces) {
    const v = f.map(([a, b, d]) => corner(a, b, d));
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const p = v[k] as THREE.Vector3;
      pos.push(p.x, p.y, p.z);
      uvs.push(k === 1 || k === 2 ? 1 : 0, k >= 2 ? 1 : 0);
      kinds.push(kind);
    }
  }
}

/**
 * Voiture de RER générique (sans logo ni livrée d'exploitant) : caisse extrudée à toit bombé,
 * bogies, équipements de toiture. Repère : +z vers l'avant, y = 0 au niveau du rail.
 * Attribut `part` : 0 caisse, 1 bogie / châssis, 2 toiture.
 */
function carGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const w = 1.45;
  shape.moveTo(-w, 1.1);
  shape.lineTo(w, 1.1);
  shape.lineTo(w, 3.55);
  shape.quadraticCurveTo(w, 4.05, w - 0.6, 4.1);
  shape.lineTo(-w + 0.6, 4.1);
  shape.quadraticCurveTo(-w, 4.05, -w, 3.55);
  shape.lineTo(-w, 1.1);
  const body = new THREE.ExtrudeGeometry(shape, { depth: CAR_LEN, bevelEnabled: false, curveSegments: 3 }).translate(0, 0, -CAR_LEN / 2).toNonIndexed();
  body.deleteAttribute('uv');
  const n = body.getAttribute('position').count;
  body.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(n), 1));
  const pos: number[] = [];
  const uvs: number[] = [];
  const kinds: number[] = [];
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3(0, 0, 1);
  for (const z of [-9.4, 9.4]) pushBox(pos, uvs, kinds, 1, new THREE.Vector3(0, 0.62, z), X, Y, Z, 1.25, 0.45, 1.5);
  pushBox(pos, uvs, kinds, 1, new THREE.Vector3(0, 1.0, 0), X, Y, Z, 1.3, 0.14, CAR_LEN / 2 - 0.4);
  pushBox(pos, uvs, kinds, 2, new THREE.Vector3(0, 4.25, 3), X, Y, Z, 0.7, 0.18, 2.2);
  const extra = new THREE.BufferGeometry();
  extra.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  extra.setAttribute('part', new THREE.Float32BufferAttribute(kinds, 1));
  extra.computeVertexNormals();
  body.computeVertexNormals();
  const merged = new THREE.BufferGeometry();
  const p1 = body.getAttribute('position').array as Float32Array;
  const n1 = body.getAttribute('normal').array as Float32Array;
  const k1 = body.getAttribute('part').array as Float32Array;
  merged.setAttribute('position', new THREE.Float32BufferAttribute([...p1, ...pos], 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute([...n1, ...(extra.getAttribute('normal').array as Float32Array)], 3));
  merged.setAttribute('part', new THREE.Float32BufferAttribute([...k1, ...kinds], 1));
  return merged;
}

interface TileRails {
  mesh: THREE.Mesh | null;
  pieces: RailPiece[];
}

/**
 * Voies ferrées OSM (ballast, traverses, rails, caténaire) et trains de banlieue cadencés.
 * Les voies sont posées sur un profil lissé du terrain (ponts : interpolés entre culées) ; les
 * lignes continues sont reconstituées à travers les tuiles chargées, et des rames de 8 voitures
 * y circulent selon un horaire plausible (railgeom.ts) : terminus avec arrêt à quai et
 * rebroussement, ou passage à 90 km/h. Un appel de dessin par tuile pour les voies, un seul
 * (instancié) pour toutes les voitures.
 */
/** Objets de travail de `Railways.update` (une dizaine étaient créés à chaque image, même sans voie ferrée). */
const CAR_M = new THREE.Matrix4();
const CAR_Q = new THREE.Quaternion();
const CAR_ONE = new THREE.Vector3(1, 1, 1);
const CAR_PA = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };
const CAR_PB = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };
const CAR_FWD = new THREE.Vector3();
const CAR_F = new THREE.Vector3();
const CAR_MID = new THREE.Vector3();
const CAR_LOOK = new THREE.Matrix4();
const CAR_ZERO = new THREE.Vector3();
const CAR_UP = new THREE.Vector3(0, 1, 0);
/** Demi-tour autour de la verticale (lookAt oriente −z vers la cible). */
const CAR_HALF_TURN = new THREE.Quaternion().setFromAxisAngle(CAR_UP, Math.PI);

export class Railways {
  readonly group = new THREE.Group();
  /** 1 la nuit : fenêtres éclairées. */
  readonly night = uniform(0);
  private readonly trackMat: THREE.MeshStandardNodeMaterial;
  private readonly cars: THREE.InstancedMesh;
  private readonly carEnds: THREE.InstancedBufferAttribute;
  /** Couleur de la ligne desservie (RER, Transilien ; railLivery.ts) de chaque voiture, en linéaire. */
  private readonly carLine: THREE.InstancedBufferAttribute;
  /** Couleur de chaque ligne assemblée (même ordre que `lines`). */
  private lineColors: THREE.Color[] = [];
  /** Style jeu vidéo : axe avant de chaque voiture (repère du monde), pour biseauter les cabines dans le shader. */
  private readonly carFwd: THREE.InstancedBufferAttribute | null = null;
  private readonly tiles = new Map<string, TileRails>();
  private lines: RailLine[] = [];
  private anchors: Array<{ x: number; z: number }> = [];
  /** Abscisse de l'ancre de chaque ligne (fixe jusqu'au prochain assemblage) : plus cherchée à chaque image. */
  private anchorS: number[] = [];
  private dirty = false;
  /** Hauteur retenue aux extrémités des tronçons déjà construits (clé : x, z au demi-mètre) : raccords sans marche entre tronçons et tuiles. */
  private readonly nodeY = new Map<string, number>();
  private readonly groundAt: (x: number, z: number) => number;
  private props: number;
  /** Horloge du jeu (s depuis minuit). */
  clock = 10 * 3600;
  /** Rames en marche de l'image (son) : centres des voitures de queue et de tête, vitesse le long de la voie. */
  private rakes: Array<{ id: number; li: number; s0: number; ax: number; az: number; bx: number; bz: number; v: number }> = [];
  private rakeIds = 0;

  constructor(q: QualitySettings, groundAt: (x: number, z: number) => number) {
    this.groundAt = groundAt;
    this.props = q.propDensity;
    this.group.name = 'railways';
    this.trackMat = this.createTrackMaterial();
    const geo = carGeometry();
    this.carEnds = new THREE.InstancedBufferAttribute(new Float32Array(MAX_TRAINS * CARS * 2), 2);
    geo.setAttribute('ends', this.carEnds);
    this.carLine = new THREE.InstancedBufferAttribute(new Float32Array(MAX_TRAINS * CARS * 3), 3);
    geo.setAttribute('lineCol', this.carLine);
    if (LOW_POLY) {
      this.carFwd = new THREE.InstancedBufferAttribute(new Float32Array(MAX_TRAINS * CARS * 3), 3);
      geo.setAttribute('fwd', this.carFwd);
    }
    this.cars = new THREE.InstancedMesh(geo, this.createCarMaterial(), MAX_TRAINS * CARS);
    this.cars.count = 0;
    // Écarté hors champ par la sphère des voitures, refaite à chaque image (`update`) : sans train, le maillage
    // n'est plus préparé à chaque passe. Il reste « visible » (la précompilation du départ saute les objets masqués),
    // et le culling ne commence qu'après les premières images (cullAfterWarmup).
    this.cars.boundingSphere = new THREE.Sphere();
    cullAfterWarmup(this.cars);
    this.cars.castShadow = true;
    this.cars.receiveShadow = true;
    this.cars.name = 'trains';
    this.group.add(this.cars);
  }

  private createTrackMaterial(): THREE.MeshStandardNodeMaterial {
    if (LOW_POLY) return lowPolyTrackMaterial();
    const m = new THREE.MeshStandardNodeMaterial();
    const kind = attribute<'float'>('rk'); // 0 ballast, 1 rail, 2 caténaire / poteau
    const across = uv().x;
    const along = uv().y;
    const n = mx_noise_float(positionWorld.mul(3.1)).mul(0.5).add(0.5);
    const n2 = mx_noise_float(positionWorld.mul(0.4)).mul(0.5).add(0.5);
    const ballast = mix(vec3(0.42, 0.4, 0.37), vec3(0.33, 0.27, 0.22), n2.mul(0.6)).mul(n.mul(0.35).add(0.75));
    // Traverses béton tous les 60 cm sous les rails.
    const sleeper = step(fract(along.div(0.6)), float(0.38)).mul(step(abs(across), float(1.25)));
    const concrete = vec3(0.55, 0.54, 0.5).mul(n.mul(0.15).add(0.9));
    let col = mix(ballast, concrete, sleeper);
    const isRail = step(float(0.5), kind).mul(step(kind, float(1.5)));
    const isMetal = step(float(1.5), kind);
    col = mix(col, vec3(0.36, 0.3, 0.26), isRail);
    col = mix(col, vec3(0.32, 0.33, 0.34), isMetal);
    m.colorNode = col;
    // Dessus de rail poli (brillant), côtés rouillés.
    const railTop = isRail.mul(smoothstep(0.6, 0.9, attribute<'vec3'>('normal').y));
    m.roughnessNode = mix(mix(float(0.95), float(0.55), isRail), float(0.25), railTop).sub(isMetal.mul(0.3));
    m.metalnessNode = max(railTop.mul(0.9), isMetal.mul(0.6));
    return m;
  }

  private createCarMaterial(): THREE.MeshStandardNodeMaterial {
    if (LOW_POLY) return this.createLowPolyCarMaterial();
    const m = new THREE.MeshStandardNodeMaterial();
    const part = attribute<'float'>('part');
    const raw = attribute<'vec3'>('position');
    const ends = attribute<'vec2'>('ends');
    const y = raw.y;
    const z = raw.z;
    const side = smoothstep(1.3, 1.44, abs(raw.x)); // faces latérales
    const half = CAR_LEN / 2;
    // Portes : 3 par face (2 baies de 1,3 m), fenêtres en bandeau entre 2,0 et 3,0 m, montants tous les 1,6 m.
    const dz = abs(z);
    const door = max(step(abs(z.sub(6.5)), float(0.7)), max(step(abs(z), float(0.7)), step(abs(z.add(6.5)), float(0.7)))).mul(side).mul(step(y, float(3.3)));
    const winBand = step(float(2.0), y).mul(step(y, float(3.0))).mul(side);
    const pillar = step(fract(z.div(1.6)), float(0.12));
    const window = winBand.mul(float(1).sub(pillar)).mul(step(dz, float(half - 1.2)));
    // Livrée Île-de-France Mobilités : caisse blanche, bandeau bas et portes à la couleur de la ligne desservie
    // (railLivery.ts), filet gris anthracite sous les vitres.
    const lower = step(y, float(1.55)).mul(step(float(1.12), y));
    const sill = step(y, float(1.95)).mul(step(float(1.8), y)).mul(side);
    const white = vec3(0.86, 0.87, 0.85);
    const blue = attribute<'vec3'>('lineCol');
    const glass = vec3(0.05, 0.07, 0.09);
    const doorCol = blue;
    let col: THREE.Node<'vec3'> = white;
    col = mix(col, blue, lower);
    col = mix(col, vec3(0.16, 0.17, 0.19), sill);
    col = mix(col, doorCol, door);
    col = mix(col, glass, max(window, door.mul(step(float(1.7), y)).mul(step(y, float(2.9)))));
    // Faces d'extrémité : cabine (grand pare-brise sombre) si l'extrémité est une tête ou une queue.
    const atEnd = smoothstep(half - 0.05, half, dz);
    const endKind = mix(ends.x, ends.y, step(float(0), z)); // 0 intercirculation, 1 tête, 2 queue
    const cab = atEnd.mul(step(float(0.5), endKind));
    col = mix(col, glass, cab.mul(step(float(2.3), y)).mul(step(y, float(3.4))).mul(step(abs(raw.x), float(1.2))));
    col = mix(col, vec3(0.12, 0.12, 0.13), step(float(0.5), part).mul(step(part, float(1.5))));
    col = mix(col, vec3(0.45, 0.46, 0.48), step(float(1.5), part));
    // Calculée par pixel : la caisse n'a de sommets qu'aux extrémités, une couleur par sommet effaçait portes,
    // vitres et bandeaux (trains uniformément blancs).
    m.colorNode = col;
    // Feux : deux phares blancs en tête, deux feux rouges en queue.
    const lamp = cab.mul(step(abs(abs(raw.x).sub(0.95)), float(0.17))).mul(step(abs(y.sub(1.55)), float(0.13)));
    const head = step(abs(endKind.sub(1)), float(0.5));
    const lampCol = mix(vec3(3.0, 0.15, 0.1), vec3(4.0, 3.8, 3.4), head);
    const lit = window.mul(this.night).mul(float(1).sub(part.min(1)));
    m.emissiveNode = lampCol.mul(lamp).add(vec3(1.0, 0.92, 0.75).mul(lit.mul(0.9)));
    m.roughnessNode = mix(float(0.45), float(0.12), window);
    m.metalnessNode = mix(float(0.1), float(0.5), step(float(0.5), part));
    return m;
  }

  /**
   * Style jeu vidéo : mêmes zones que le matériau réaliste (portes, bandeau de vitres, bandeau bas, cabines,
   * feux) mais calculées par pixel en aplats francs (blanc, bleu vif, vitres bleu nuit), facettes ; cabines
   * de tête et de queue biseautées (haut de la face d'extrémité ramené de 1,1 m vers l'intérieur).
   */
  private createLowPolyCarMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial();
    m.flatShading = true;
    const part = attribute<'float'>('part');
    const raw = attribute<'vec3'>('position');
    const ends = attribute<'vec2'>('ends');
    const fwd = attribute<'vec3'>('fwd');
    const y = raw.y;
    const z = raw.z;
    const half = CAR_LEN / 2;
    const dz = abs(z);
    const endKind = mix(ends.x, ends.y, step(float(0), z)); // 0 intercirculation, 1 tête, 2 queue
    // Biseau : sommets de la caisse à une extrémité de tête ou de queue, au-dessus de 1,6 m.
    const bevel = step(float(0.5), endKind).mul(step(half - 0.01, dz)).mul(step(part, float(0.5))).mul(smoothstep(1.6, 4.1, y).mul(1.1));
    m.positionNode = positionLocal.sub(fwd.mul(sign(z).mul(bevel)));
    const side = smoothstep(1.3, 1.44, abs(raw.x));
    const door = max(step(abs(z.sub(6.5)), float(0.7)), max(step(abs(z), float(0.7)), step(abs(z.add(6.5)), float(0.7)))).mul(side).mul(step(y, float(3.3)));
    const winBand = step(float(2.0), y).mul(step(y, float(3.0))).mul(side);
    // Montants plus larges qu'en réaliste (30 cm) : ils restent lisibles sans scintiller au loin.
    const pillar = step(fract(z.div(1.6)), float(0.19)).mul(float(1).sub(smoothstep(0.08, 0.2, fwidth(z))));
    const window = winBand.mul(float(1).sub(pillar)).mul(step(dz, float(half - 1.2)));
    const lower = step(y, float(1.6)).mul(step(float(1.12), y));
    const white = vec3(0.88, 0.88, 0.85);
    const blue = attribute<'vec3'>('lineCol');
    const glass = vec3(0.025, 0.05, 0.12);
    let col: THREE.Node<'vec3'> = white;
    col = mix(col, blue, lower);
    col = mix(col, blue, door);
    col = mix(col, glass, max(window, door.mul(step(float(1.7), y)).mul(step(y, float(2.9)))));
    const atEnd = smoothstep(half - 0.05, half, dz);
    const cab = atEnd.mul(step(float(0.5), endKind));
    // Cabine : face d'extrémité bleue, grand pare-brise sombre.
    col = mix(col, blue, cab.mul(step(y, float(2.3))));
    col = mix(col, glass, cab.mul(step(float(2.3), y)).mul(step(y, float(3.6))).mul(step(abs(raw.x), float(1.25))));
    col = mix(col, vec3(0.08, 0.08, 0.09), step(float(0.5), part).mul(step(part, float(1.5))));
    col = mix(col, vec3(0.5, 0.52, 0.55), step(float(1.5), part));
    m.colorNode = col;
    const lamp = cab.mul(step(abs(abs(raw.x).sub(0.95)), float(0.17))).mul(step(abs(y.sub(1.55)), float(0.13)));
    const head = step(abs(endKind.sub(1)), float(0.5));
    const lampCol = mix(vec3(3.0, 0.15, 0.1), vec3(4.0, 3.8, 3.4), head);
    const lit = window.mul(this.night).mul(float(1).sub(part.min(1)));
    m.emissiveNode = lampCol.mul(lamp).add(vec3(1.0, 0.92, 0.75).mul(lit.mul(0.9)));
    m.roughnessNode = mix(float(0.6), float(0.25), window);
    m.metalnessNode = float(0);
    return m;
  }

  /** Hauteur du haut du rail : sol moyen sur un disque de 10 m (gomme les talus du MNT) + ballast. */
  private railY(x: number, z: number): number {
    let sum = 0;
    let n = 0;
    for (const [ox, oz] of [
      [0, 0],
      [10, 0],
      [-10, 0],
      [0, 10],
      [0, -10],
      [7, 7],
      [-7, 7],
      [7, -7],
      [-7, -7],
    ] as const) {
      const g = this.groundAt(x + ox, z + oz);
      if (Number.isFinite(g)) {
        sum += g;
        n++;
      }
    }
    return n ? sum / n + 0.55 : Number.NaN;
  }

  addTile(tile: LoadedTile): void {
    if (this.tiles.has(tile.id)) return;
    const pieces: RailPiece[] = [];
    const pos: number[] = [];
    const uvs: number[] = [];
    const kinds: number[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const nodeKey = (x: number, z: number) => `${Math.round(x * 2)}_${Math.round(z * 2)}`;
    // Tronçons rééchantillonnés tous les 4 m ; ponts OSM traités après les autres (leurs culées prennent la hauteur
    // retenue par les voies voisines).
    const todo: Array<{ r: (typeof tile.features.railways & {})[number]; pts: number[] }> = [];
    for (const r of tile.features.railways ?? []) {
      if (r.tunnel || r.pts.length < 4) continue;
      const src = r.pts;
      const pts: number[] = [];
      for (let i = 0; i < src.length / 2 - 1; i++) {
        const ax = src[i * 2] as number;
        const az = src[i * 2 + 1] as number;
        const bx = src[i * 2 + 2] as number;
        const bz = src[i * 2 + 3] as number;
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
        for (let k = 0; k < steps; k++) pts.push(ax + ((bx - ax) * k) / steps, 0, az + ((bz - az) * k) / steps);
      }
      pts.push(src[src.length - 2] as number, 0, src[src.length - 1] as number);
      todo.push({ r, pts });
    }
    todo.sort((a, b) => Number(a.r.bridge === true) - Number(b.r.bridge === true));
    for (const { r, pts } of todo) {
      const np = pts.length / 3;
      const sAt: number[] = [0];
      for (let i = 1; i < np; i++) sAt.push((sAt[i - 1] as number) + Math.hypot((pts[i * 3] as number) - (pts[i * 3 - 3] as number), (pts[i * 3 + 2] as number) - (pts[i * 3 - 1] as number)));
      const k0 = nodeKey(pts[0] as number, pts[2] as number);
      const k1 = nodeKey(pts[(np - 1) * 3] as number, pts[(np - 1) * 3 + 2] as number);
      const raw: number[] = [];
      for (let i = 0; i < np; i++) raw.push(this.railY(pts[i * 3] as number, pts[i * 3 + 2] as number));
      if (raw.some((v) => !Number.isFinite(v))) continue;
      let y: number[];
      if (r.bridge) {
        // Pont OSM : droite entre les culées (hauteur des voies voisines si elles sont déjà là).
        const y0 = this.nodeY.get(k0) ?? (raw[0] as number);
        const y1 = this.nodeY.get(k1) ?? (raw[np - 1] as number);
        y = raw.map((_, i) => y0 + ((y1 - y0) * i) / Math.max(np - 1, 1));
      } else {
        // Creux plus raides qu'une voie (route sous un pont ferroviaire que le MNT ne voit pas) : comblés.
        // Prolongé de RAIL_DIP_WINDOW_M de chaque côté (sol mesuré dans l'axe) : un creux en bout de tronçon — souvent
        // contre un pont OSM, où les voies sont coupées — est vu avec ses deux rives.
        const G = Math.ceil(RAIL_DIP_WINDOW_M / 4);
        const ext = (from: number, to: number) => {
          const dx = (pts[from * 3] as number) - (pts[to * 3] as number);
          const dz = (pts[from * 3 + 2] as number) - (pts[to * 3 + 2] as number);
          const l = Math.hypot(dx, dz) || 1;
          const out: number[] = [];
          for (let k = 1; k <= G; k++) {
            const v = this.railY((pts[from * 3] as number) + (dx / l) * 4 * k, (pts[from * 3 + 2] as number) + (dz / l) * 4 * k);
            out.push(Number.isFinite(v) ? v : (raw[from] as number));
          }
          return out;
        };
        const before = ext(0, 1).reverse();
        const after = ext(np - 1, np - 2);
        const sExt = [...before.map((_, k) => -4 * (G - k)), ...sAt, ...after.map((_, k) => (sAt[np - 1] as number) + 4 * (k + 1))];
        y = fillDips(sExt, [...before, ...raw, ...after]).slice(G, G + np);
        const p0 = this.nodeY.get(k0);
        const p1 = this.nodeY.get(k1);
        if (p0 !== undefined) pinEnd(sAt, y, p0, false);
        if (p1 !== undefined) pinEnd(sAt, y, p1, true);
      }
      for (let i = 0; i < np; i++) pts[i * 3 + 1] = y[i] as number;
      if (!this.nodeY.has(k0)) this.nodeY.set(k0, y[0] as number);
      if (!this.nodeY.has(k1)) this.nodeY.set(k1, y[np - 1] as number);
      // Tablier (sans talus jusqu'au sol) sur les ponts OSM et là où la voie passe à plus de 1,5 m au-dessus du sol lissé.
      const deck = r.bridge ? true : y.map((v, i) => v - (raw[i] as number) > 1.5);
      pieces.push({ pts, ...(r.name ? { name: r.name } : {}) });
      this.buildTrack(pts, deck, (r.name ?? '') !== '' && np * 4 > 120, pos, uvs, kinds, up);
    }
    let mesh: THREE.Mesh | null = null;
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setAttribute('rk', new THREE.Float32BufferAttribute(kinds, 1));
      g.computeVertexNormals();
      g.computeBoundingSphere();
      mesh = new THREE.Mesh(g, this.trackMat);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      mesh.name = `rails_${tile.id}`;
      this.group.add(mesh);
    }
    this.tiles.set(tile.id, { mesh, pieces });
    if (pieces.length) this.dirty = true;
  }

  /** Ballast trapézoïdal, deux files de rails, et (lignes principales) poteaux et fil de contact. */
  private buildTrack(pts: number[], bridge: boolean | boolean[], catenary: boolean, pos: number[], uvs: number[], kinds: number[], up: THREE.Vector3): void {
    const n = pts.length / 3;
    const P = (i: number) => new THREE.Vector3(pts[i * 3] as number, pts[i * 3 + 1] as number, pts[i * 3 + 2] as number);
    const tan = (i: number) => P(Math.min(i + 1, n - 1)).sub(P(Math.max(i - 1, 0))).setY(0).normalize();
    // Profil en travers (décalage latéral, décalage vertical, kind) : ballast puis rails.
    const ballast: Array<[number, number | 'ground']> = [
      [-2.7, 'ground'],
      [-1.7, -0.32],
      [1.7, -0.32],
      [2.7, 'ground'],
    ];
    let along = 0;
    const rows: THREE.Vector3[][] = [];
    const alongs: number[] = [];
    for (let i = 0; i < n; i++) {
      const p = P(i);
      if (i > 0) along += p.distanceTo(P(i - 1));
      const side = new THREE.Vector3().crossVectors(up, tan(i)).normalize(); // vers la gauche
      rows.push(
        ballast.map(([o, h]) => {
          const q = p.clone().addScaledVector(side, o);
          const g = this.groundAt(q.x, q.z);
          // Sol à plus de 2,5 m sous la voie (route creusée sous un pont ferroviaire, au-delà du court tronçon OSM
          // « pont ») : tablier, sans talus jusqu'au sol, qui fermait le passage comme un mur.
          const deck = (typeof bridge === 'boolean' ? bridge : bridge[i] === true) || (Number.isFinite(g) && g < p.y - RAIL_DECK_GAP_M);
          q.y = h === 'ground' ? (deck || !Number.isFinite(g) ? p.y - 1.2 : Math.min(g, p.y - 0.32) - 0.25) : p.y + h;
          return q;
        }),
      );
      alongs.push(along);
    }
    const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, ua: [number, number], ub: [number, number], uc: [number, number], ud: [number, number], kind: number) => {
      for (const [v, u] of [
        [a, ua],
        [b, ub],
        [c, uc],
        [a, ua],
        [c, uc],
        [d, ud],
      ] as Array<[THREE.Vector3, [number, number]]>) {
        pos.push(v.x, v.y, v.z);
        uvs.push(u[0], u[1]);
        kinds.push(kind);
      }
    };
    const offs = [-2.7, -1.7, 1.7, 2.7];
    for (let i = 1; i < n; i++) {
      const r0 = rows[i - 1] as THREE.Vector3[];
      const r1 = rows[i] as THREE.Vector3[];
      for (let k = 0; k < 3; k++) {
        // Face vers le haut : de la gauche (+side) vers la droite, le long de la voie.
        quad(r0[k + 1] as THREE.Vector3, r1[k + 1] as THREE.Vector3, r1[k] as THREE.Vector3, r0[k] as THREE.Vector3, [-(offs[k + 1] as number), alongs[i - 1] as number], [-(offs[k + 1] as number), alongs[i] as number], [-(offs[k] as number), alongs[i] as number], [-(offs[k] as number), alongs[i - 1] as number], 0);
      }
      // Rails : dessus (7 cm) et deux flancs (17 cm).
      const a = P(i - 1);
      const b = P(i);
      const s0 = new THREE.Vector3().crossVectors(up, tan(i - 1)).normalize();
      const s1 = new THREE.Vector3().crossVectors(up, tan(i)).normalize();
      for (const rs of [-GAUGE / 2, GAUGE / 2]) {
        const at = (p: THREE.Vector3, s: THREE.Vector3, lat: number, dy: number) => p.clone().addScaledVector(s, rs + lat).add(new THREE.Vector3(0, dy, 0));
        const u0: [number, number] = [0, 0];
        quad(at(a, s0, 0.035, 0), at(b, s1, 0.035, 0), at(b, s1, -0.035, 0), at(a, s0, -0.035, 0), u0, u0, u0, u0, 1);
        quad(at(a, s0, 0.035, -0.17), at(b, s1, 0.035, -0.17), at(b, s1, 0.035, 0), at(a, s0, 0.035, 0), u0, u0, u0, u0, 1);
        quad(at(a, s0, -0.035, 0), at(b, s1, -0.035, 0), at(b, s1, -0.035, -0.17), at(a, s0, -0.035, -0.17), u0, u0, u0, u0, 1);
      }
      if (catenary && this.props > 0.5) {
        // Fil de contact (bande verticale de 4 cm) à 5,3 m au-dessus du rail.
        const w0 = a.clone().add(new THREE.Vector3(0, 5.3, 0));
        const w1 = b.clone().add(new THREE.Vector3(0, 5.3, 0));
        const zero: [number, number] = [0, 0];
        quad(w0, w1, w1.clone().setY(w1.y + 0.04), w0.clone().setY(w0.y + 0.04), zero, zero, zero, zero, 2);
        quad(w0.clone().setY(w0.y + 0.04), w1.clone().setY(w1.y + 0.04), w1, w0, zero, zero, zero, zero, 2);
      }
    }
    if (catenary && this.props > 0.5) {
      // Poteaux tous les ~56 m, à 3,2 m de l'axe, avec console au-dessus de la voie.
      const kinds2: number[] = [];
      const p2: number[] = [];
      const u2: number[] = [];
      for (let i = 0; i < n; i += 14) {
        const p = P(i);
        const t = tan(i);
        const s = new THREE.Vector3().crossVectors(up, t).normalize();
        const base = p.clone().addScaledVector(s, 3.2);
        pushBox(p2, u2, kinds2, 2, base.clone().add(new THREE.Vector3(0, 3.0, 0)), s, up, t, 0.12, 3.6, 0.12);
        pushBox(p2, u2, kinds2, 2, p.clone().addScaledVector(s, 1.6).add(new THREE.Vector3(0, 5.75, 0)), s, up, t, 1.7, 0.05, 0.05);
      }
      pos.push(...p2);
      uvs.push(...u2);
      kinds.push(...kinds2);
    }
  }

  removeTile(tile: LoadedTile): void {
    const t = this.tiles.get(tile.id);
    if (!t) return;
    if (t.mesh) {
      this.group.remove(t.mesh);
      t.mesh.geometry.dispose();
    }
    this.tiles.delete(tile.id);
    if (t.pieces.length) this.dirty = true;
  }

  /** Lignes ferroviaires assemblées (pour le contrôle du monde et les statistiques). */
  get railLines(): readonly RailLine[] {
    return this.lines;
  }

  private rebuildLines(): void {
    this.dirty = false;
    const all: RailPiece[] = [];
    for (const t of this.tiles.values()) all.push(...t.pieces);
    const near = (v: number) => Math.abs(v - Math.round(v / 1000) * 1000) < 0.6;
    const loaded = (x: number, z: number) => this.tiles.has(`${Math.floor(x / 1000)}_${Math.floor(z / 1000)}`);
    // Bord de tuile dont la voisine n'est pas chargée : la ligne continue au-delà.
    const onBoundary = (x: number, z: number) => (near(x) && !(loaded(x + 1, z) && loaded(x - 1, z))) || (near(z) && !(loaded(x, z + 1) && loaded(x, z - 1)));
    this.lines = assembleLines(all, onBoundary, 800);
    // Ancres : un point fixe du monde par ligne (le premier calcul), pour des horaires stables.
    this.anchors = this.lines.map((l) => {
      const prev = this.anchors.find((a) => nearestS(l, a.x, a.z).d < 30);
      return prev ?? { x: l.pts[Math.floor(l.pts.length / 6) * 3] as number, z: l.pts[Math.floor(l.pts.length / 6) * 3 + 2] as number };
    });
    this.anchorS = this.lines.map((l, i) => {
      const a = this.anchors[i];
      return a ? nearestS(l, a.x, a.z).s : 0;
    });
    this.lineColors = this.lines.map((l) => new THREE.Color(railColor(l.name)));
  }

  update(dt: number): void {
    this.clock += dt;
    if (this.dirty) this.rebuildLines();
    // Aucune voie ferrée chargée et aucune voiture affichée : rien à calculer ni à renvoyer au GPU.
    if (!this.lines.length && this.cars.count === 0) return;
    const m = CAR_M;
    const q = CAR_Q;
    const one = CAR_ONE;
    const pa = CAR_PA;
    const pb = CAR_PB;
    const fwd = CAR_FWD;
    const look = CAR_LOOK;
    const zero = CAR_ZERO;
    const upV = CAR_UP;
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    let count = 0;
    const prevRakes = this.rakes;
    const rakes: typeof this.rakes = [];
    this.lines.forEach((line, li) => {
      const s = this.anchorS[li] ?? 0;
      for (const tr of trainsAt(line, this.clock, RER, (li % 2) * 450 + 120, li % 2 === 0 ? 1 : -1, s)) {
        if (count + CARS > MAX_TRAINS * CARS) break;
        // Son : extrémités de la rame et vitesse (écart à la même rame de l'image précédente).
        pointAt(line, tr.s0 + CAR_LEN / 2, pa);
        pointAt(line, tr.s0 + (CARS - 1) * CAR_PITCH + CAR_LEN / 2, pb);
        const prev = prevRakes.find((r) => r.li === li && Math.abs(r.s0 - tr.s0) < 40);
        const v = prev && dt > 0 ? Math.max(-45, Math.min(45, (tr.s0 - prev.s0) / dt)) : 0;
        rakes.push({ id: prev?.id ?? ++this.rakeIds, li, s0: tr.s0, ax: pa.x, az: pa.z, bx: pb.x, bz: pb.z, v });
        for (let c = 0; c < CARS; c++) {
          const s0 = tr.s0 + c * CAR_PITCH;
          pointAt(line, s0 + 3.4, pa);
          pointAt(line, s0 + CAR_LEN - 3.4, pb);
          fwd.set(pb.x - pa.x, pb.y - pa.y, pb.z - pa.z);
          if (fwd.lengthSq() < 1e-6) fwd.set(pa.dx, 0, pa.dz);
          look.lookAt(zero, fwd, upV);
          q.setFromRotationMatrix(look);
          // lookAt oriente −z vers la cible : demi-tour pour que +z (avant de la voiture) suive la voie.
          q.multiply(CAR_HALF_TURN);
          const cx = (pa.x + pb.x) / 2;
          const cy = (pa.y + pb.y) / 2;
          const cz = (pa.z + pb.z) / 2;
          m.compose(CAR_MID.set(cx, cy, cz), q, one);
          this.cars.setMatrixAt(count, m);
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;
          if (cz < minZ) minZ = cz;
          if (cz > maxZ) maxZ = cz;
          // Extrémités : tête (1) dans le sens de marche, queue (2) à l'autre bout de la rame.
          const headHigh = tr.dir !== -1;
          const lowEnd = c === 0 ? (headHigh ? 2 : 1) : 0;
          const highEnd = c === CARS - 1 ? (headHigh ? 1 : 2) : 0;
          this.carEnds.setXY(count, lowEnd, highEnd);
          const lc = this.lineColors[li];
          if (lc) this.carLine.setXYZ(count, lc.r, lc.g, lc.b);
          if (this.carFwd) {
            const f = CAR_F.copy(fwd).normalize();
            this.carFwd.setXYZ(count, f.x, f.y, f.z);
          }
          count++;
        }
      }
    });
    this.rakes = rakes;
    this.cars.count = count;
    const sphere = this.cars.boundingSphere as THREE.Sphere;
    if (count === 0) {
      // Plus aucune voiture : sphère vide, tampons inchangés (rien n'est renvoyé au GPU).
      sphere.center.set(0, 0, 0);
      sphere.radius = 0;
      return;
    }
    // Centres des voitures, plus une voiture entière de marge (25,6 m de long, caténaire comprise en hauteur).
    sphere.center.set((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
    sphere.radius = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2 + CAR_LEN;
    this.cars.instanceMatrix.needsUpdate = true;
    this.carEnds.needsUpdate = true;
    this.carLine.needsUpdate = true;
    if (this.carFwd) this.carFwd.needsUpdate = true;
  }

  /**
   * Rames pour le son : point de chaque rame le plus proche de (x, z) et sa vitesse (m/s, repère du monde) ;
   * `id` stable tant que la rame roule.
   */
  audible(x: number, z: number): Array<{ id: number; x: number; z: number; vx: number; vz: number }> {
    return this.rakes.map((r) => {
      const dx = r.bx - r.ax;
      const dz = r.bz - r.az;
      const L2 = dx * dx + dz * dz;
      const t = L2 > 0 ? Math.min(1, Math.max(0, ((x - r.ax) * dx + (z - r.az) * dz) / L2)) : 0;
      const L = Math.sqrt(L2) || 1;
      return { id: r.id, x: r.ax + dx * t, z: r.az + dz * t, vx: (dx / L) * r.v, vz: (dz / L) * r.v };
    });
  }

  /** Nombre de voitures visibles (statistiques). */
  get visibleCars(): number {
    return this.cars.count;
  }
}

/**
 * Style jeu vidéo : voie en aplats (ballast gris clair, traverses en bois brun, rails gris), sans bruit ;
 * traverses fondues dans le ballast au loin (avant qu'elles ne scintillent), facettes.
 */
function lowPolyTrackMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  m.flatShading = true;
  const kind = attribute<'float'>('rk'); // 0 ballast, 1 rail, 2 caténaire / poteau
  const across = uv().x;
  const along = uv().y;
  const ballast = vec3(0.4, 0.37, 0.33);
  const sleeper = step(fract(along.div(0.6)), float(0.38)).mul(step(abs(across), float(1.25)));
  const wood = vec3(0.25, 0.14, 0.07);
  // Au loin (une traverse plus fine que 2 pixels) : teinte moyenne ballast / bois.
  const far = smoothstep(0.15, 0.35, fwidth(along));
  let col: THREE.Node<'vec3'> = mix(mix(ballast, wood, sleeper), mix(ballast, wood, 0.38), far.mul(step(abs(across), float(1.25))));
  const isRail = step(float(0.5), kind).mul(step(kind, float(1.5)));
  const isMetal = step(float(1.5), kind);
  col = mix(col, vec3(0.32, 0.33, 0.36), isRail);
  col = mix(col, vec3(0.28, 0.29, 0.31), isMetal);
  m.colorNode = col;
  m.roughnessNode = mix(float(0.95), float(0.5), isRail.max(isMetal));
  m.metalnessNode = isRail.max(isMetal).mul(0.3);
  return m;
}

/** Abscisse du point d'une ligne le plus proche de (x, z). */
function nearestS(line: RailLine, x: number, z: number): { s: number; d: number } {
  let best = { s: 0, d: Infinity };
  for (let i = 0; i < line.pts.length / 3; i++) {
    const d = Math.hypot((line.pts[i * 3] as number) - x, (line.pts[i * 3 + 2] as number) - z);
    if (d < best.d) best = { s: line.s[i] as number, d };
  }
  return best;
}
