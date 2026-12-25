import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sharedKtx2Loader } from '../engine/textures.ts';
import { LOW_POLY, V3_STYLE } from '../engine/style.ts';
import { buildLowPolyVehicle, type LowPolyVariant } from './lowPolyVehicles.ts';
import { STREET_CARS, paintedMaterial, pickPaint, type StreetCar } from './vehiclePaint.ts';
import type { ParkedSpot, ParkingMarks } from './parkedPlan.ts';

/**
 * Voitures garées le long des rues (places : parkedPlan.ts). Un maillage instancié par modèle et par matière pour tout
 * le monde : le nombre d'appels de dessin ne dépend pas du nombre de voitures. Seules les plus proches du coureur sont
 * envoyées au GPU, avec le modèle léger de la circulation (`<nom>.far.glb`, ≈ 3 000 triangles) jusqu'à NEAR_M, puis une
 * silhouette à facettes (quelques centaines de triangles, couleurs par sommet, un seul maillage par forme).
 */

interface CarModel {
  file: string;
  weight: number;
  /** Silhouette de loin. */
  far: LowPolyVariant;
}

/** Voitures de tous les jours seulement : pas de supercar ni de tracteur au bord du trottoir. */
const MODELS: readonly CarModel[] = [
  { file: 'citadine', weight: 4, far: 'citadine' },
  { file: 'berline', weight: 2.5, far: 'berline' },
  { file: 'suv', weight: 2.5, far: 'suv' },
  { file: 'mercedes-c230', weight: 1, far: 'berline' },
  { file: 'utilitaire', weight: 1.2, far: 'fourgon' },
  // Anciennes et récentes en même nombre : chaque voiture est moins fréquente que les cinq premières, plus détaillées.
  ...(Object.keys(STREET_CARS) as StreetCar[]).map((file) => ({ file, weight: Number(file.slice(-4)) < 1990 ? 0.7 : 1.3, far: STREET_CARS[file] })),
];
const TOTAL = MODELS.reduce((s, m) => s + m.weight, 0);

/** Distance du modèle détaillé, portée des silhouettes (m), multipliées par le préréglage graphique. */
const NEAR_M = 55;
const FAR_M = 260;
const MAX_NEAR = 96;
const MAX_FAR = 700;
/** Recalcul quand le coureur a avancé d'autant (m), ou quand une tuile change. */
const REFRESH_M = 8;

const FX = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
/** Ni en style Beta (V3), réservé aux cyclistes comme pour la circulation (demande du 17/11/2026). `?garees=0` les coupe. */
export const PARKED_CARS = !V3_STYLE && FX.get('garees') !== '0';

/** Modèle et tirage de teinte d'une place. */
export function parkedModel(seed: number): number {
  let x = seed * TOTAL;
  for (let i = 0; i < MODELS.length; i++) if ((x -= (MODELS[i] as CarModel).weight) < 0) return i;
  return MODELS.length - 1;
}

/** Pièces d'un modèle, attributs en flottants et repère de la voiture, prêtes à fusionner. */
function pieces(root: THREE.Object3D, names: readonly string[]): Map<THREE.Material, THREE.BufferGeometry[]> {
  root.updateMatrixWorld(true);
  const out = new Map<THREE.Material, THREE.BufferGeometry[]>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const src = mesh.geometry;
    const groups = src.groups.length && mats.length > 1 ? src.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
    for (const gr of groups) {
      const mat = mats[gr.materialIndex ?? 0] as THREE.Material;
      const total = src.index ? src.index.count : src.getAttribute('position').count;
      const end = Math.min(total, gr.start + gr.count);
      const g = new THREE.BufferGeometry();
      const ids: number[] = [];
      for (let i = gr.start; i < end; i++) ids.push(src.index ? src.index.getX(i) : i);
      for (const name of names) {
        const a = src.getAttribute(name);
        const size = name === 'uv' ? 2 : 3;
        const f = new Float32Array(ids.length * size);
        // Attributs quantifiés (entiers normalisés) : lus par getComponent, qui les ramène à leur valeur.
        if (a) ids.forEach((k, i) => { for (let c = 0; c < size; c++) f[i * size + c] = a.getComponent(k, c); });
        g.setAttribute(name, new THREE.BufferAttribute(f, size));
      }
      g.applyMatrix4(mesh.matrixWorld);
      const list = out.get(mat);
      if (list) list.push(g);
      else out.set(mat, [g]);
    }
  });
  return out;
}

/** Silhouette d'un seul tenant : couleur de chaque matière dans les sommets (blanc pour la caisse, teintée par voiture). */
function silhouette(variant: LowPolyVariant): THREE.BufferGeometry {
  const PAINT = '#ffffff';
  const parts: THREE.BufferGeometry[] = [];
  const body = buildLowPolyVehicle(variant, PAINT, () => 0.5).group;
  // Personne au volant d'une voiture garée.
  for (const c of [...body.children]) if (!(c as THREE.Mesh).isMesh) body.remove(c);
  for (const [mat, list] of pieces(body, ['position', 'normal'])) {
    const c = (mat as THREE.MeshStandardMaterial).color ?? new THREE.Color(0.5, 0.5, 0.5);
    const glass = mat.transparent;
    for (const g of list) {
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set(glass ? [0.03, 0.04, 0.05] : [c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      parts.push(g);
    }
  }
  return mergeGeometries(parts, false) as THREE.BufferGeometry;
}

/** Une matière d'un modèle, dessinée pour toutes les voitures de ce modèle. */
interface Layer {
  mesh: THREE.InstancedMesh;
  /** Teinte propre à chaque voiture (carrosserie). */
  tinted: boolean;
}

function layer(group: THREE.Group, name: string, g: THREE.BufferGeometry, m: THREE.Material, max: number, tinted: boolean, shadow: boolean): Layer {
  const mesh = new THREE.InstancedMesh(g, m, max);
  mesh.name = name;
  mesh.count = 0;
  mesh.visible = false;
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  // Les voitures entourent la caméra : la sphère englobante de l'ensemble serait toujours visible.
  mesh.frustumCulled = false;
  if (tinted) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
  group.add(mesh);
  return { mesh, tinted };
}

/** Sol des places : enrobé un peu plus clair que la chaussée et traits blancs, un maillage par tuile. */
export function parkingMarksGeometry(marks: readonly ParkingMarks[]): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const col: number[] = [];
  const push = (q: readonly number[], c: readonly [number, number, number]) => {
    for (let i = 0; i + 11 < q.length; i += 12) {
      const v = (k: number) => q.slice(i + k * 3, i + k * 3 + 3);
      const [a, b, d] = [v(0), v(1), v(3)] as [number[], number[], number[]];
      // Vers le haut quel que soit le côté de la rue.
      const up = ((b[2] as number) - (a[2] as number)) * ((d[0] as number) - (a[0] as number)) - ((b[0] as number) - (a[0] as number)) * ((d[2] as number) - (a[2] as number)) > 0;
      for (const k of up ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
        pos.push(...v(k));
        col.push(...c);
      }
    }
  };
  for (const m of marks) {
    push(m.quads, [0.075, 0.07, 0.063]);
    push(m.line, [0.52, 0.52, 0.5]);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export function createParkingMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true });
  m.roughness = 0.92;
  // Devant la voirie (network.ts), elle-même décalée de −2.
  m.polygonOffset = true;
  m.polygonOffsetFactor = -3;
  m.polygonOffsetUnits = -4;
  return m;
}

export class ParkedCars {
  readonly group = new THREE.Group();
  private readonly byTile = new Map<string, readonly ParkedSpot[]>();
  private readonly near: Layer[][] = [];
  /** Silhouettes : un maillage par forme, partagé par les modèles qui lui ressemblent. */
  private readonly far = new Map<LowPolyVariant, Layer>();
  private started = false;
  private dirty = false;
  private readonly at = new THREE.Vector3(Infinity, 0, 0);
  /** Facteur des distances (préréglage graphique). */
  reach = 1;

  constructor() {
    this.group.name = 'parked-cars';
  }

  get count(): number {
    let n = 0;
    for (const s of this.byTile.values()) n += s.length;
    return n;
  }

  of(tileId: string): readonly ParkedSpot[] {
    return this.byTile.get(tileId) ?? [];
  }

  set(tileId: string, spots: readonly ParkedSpot[]): void {
    if (spots.length) this.byTile.set(tileId, spots);
    else if (!this.byTile.delete(tileId)) return;
    this.dirty = true;
  }

  remove(tileId: string): void {
    if (this.byTile.delete(tileId)) this.dirty = true;
  }

  private async load(base = '/models/vehicles/'): Promise<void> {
    const flat = new THREE.MeshStandardNodeMaterial({ vertexColors: true });
    flat.roughness = 0.45;
    flat.metalness = 0.1;
    for (const m of MODELS) {
      if (!this.far.has(m.far)) this.far.set(m.far, layer(this.group, `parked-far-${m.far}`, silhouette(m.far), flat, MAX_FAR, true, true));
      this.near.push([]);
    }
    this.dirty = true;
    if (LOW_POLY) return;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const ktx2 = await sharedKtx2Loader();
    if (ktx2) loader.setKTX2Loader(ktx2);
    const results = await Promise.allSettled(
      MODELS.map(async (m, i) => {
        const root = (await loader.loadAsync(`${base}${m.file}.far.glb`)).scene;
        const layers: Layer[] = [];
        for (const [mat, list] of pieces(root, ['position', 'normal', 'uv'])) {
          // Écussons et plaques : quelques triangles transparents, invisibles à cette taille.
          if (/badge|numberplate/i.test(mat.name)) continue;
          const paint = /paint|body|carros/i.test(mat.name);
          const g = mergeGeometries(list, false) as THREE.BufferGeometry;
          // Utilitaire : sa teinte est dans la texture ; en blanc, la couleur de chaque voiture la multiplie.
          const painted = paint ? paintedMaterial(m.file, mat, '#ffffff', true) : mat;
          layers.push(layer(this.group, `parked-${m.file}-${mat.name}`, g, painted, MAX_NEAR, paint, !mat.transparent));
        }
        this.near[i] = layers;
        this.dirty = true;
      }),
    );
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) console.warn('Voitures garées : modèle indisponible, silhouette à la place', failed.reason);
  }

  /** Répartit les voitures proches entre les deux niveaux de détail (après un déplacement ou un changement de tuile). */
  update(focus: THREE.Vector3): void {
    if (!this.group.visible || !this.byTile.size) return;
    // Modèles demandés à la première voiture : rien à télécharger pour une sortie à la campagne.
    if (!this.started) {
      this.started = true;
      void this.load().catch((err) => console.warn('Voitures garées indisponibles', err));
    }
    if (!this.far.size) return;
    if (!this.dirty && Math.hypot(focus.x - this.at.x, focus.z - this.at.z) < REFRESH_M) return;
    this.dirty = false;
    this.at.copy(focus);
    const farM = FAR_M * this.reach;
    const nearM = NEAR_M * this.reach;
    const list: Array<{ s: ParkedSpot; d: number }> = [];
    for (const spots of this.byTile.values())
      for (const s of spots) {
        const d = Math.hypot(s.x - focus.x, s.z - focus.z);
        if (d < farM) list.push({ s, d });
      }
    list.sort((a, b) => a.d - b.d);
    for (const l of [...this.far.values(), ...this.near.flat()]) l.mesh.count = 0;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    const c = new THREE.Color();
    for (const { s, d } of list) {
      const k = parkedModel(s.seed);
      const model = this.near[k] as Layer[];
      const detail = d < nearM && model.length > 0 && (model[0] as Layer).mesh.count < MAX_NEAR;
      const layers = detail ? model : [this.far.get((MODELS[k] as CarModel).far) as Layer];
      e.set(-s.pitch, s.yaw, s.roll, 'YXZ');
      m.compose(p.set(s.x, s.y, s.z), q.setFromEuler(e), one);
      // Teinte tirée de la place : la même à chaque passage, de près comme de loin.
      const t = (s.seed * 7919) % 1;
      c.set(pickPaint((MODELS[k] as CarModel).file, () => t));
      for (const l of layers) {
        const i = l.mesh.count;
        if (i >= (l.mesh.instanceMatrix.count as number)) continue;
        l.mesh.setMatrixAt(i, m);
        if (l.tinted) l.mesh.setColorAt(i, c);
        l.mesh.count = i + 1;
      }
    }
    for (const l of [...this.far.values(), ...this.near.flat()]) {
      l.mesh.visible = l.mesh.count > 0;
      if (!l.mesh.count) continue;
      l.mesh.instanceMatrix.needsUpdate = true;
      if (l.tinted && l.mesh.instanceColor) l.mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const l of [...this.far.values(), ...this.near.flat()]) l.mesh.dispose();
  }
}
