import * as THREE from 'three/webgpu';
import { Fn, attribute, float, instancedDynamicBufferAttribute, ivec2, mix, normalLocal, textureLoad, vec2, vec3, vertexIndex } from 'three/tsl';
import { LOW_POLY, V3_STYLE } from '../engine/style.ts';
import { loadSpectators, zoneColour, type SpectatorAsset } from './crowdRealistic.ts';
import { Walkers, type Walker } from './passersPlan.ts';
import { POSE_ROWS, STAND_ROW, STRIDE_M, WALK_FRAMES, WAVE_ROW, bakeWalk } from './walkCycle.ts';

/**
 * Passants des trottoirs en style Réel (chemins et marche : passersPlan.ts ; pas : walkCycle.ts), avec les personnages
 * du public de course. Deux maillages instanciés par personnage (complet de près, allégé au-delà), quel que soit le nombre
 * de passants. Le style Poly a déjà les siens (roadsidePeople.ts).
 */

const FX = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
/** `?passants=0` les coupe. */
export const PASSERS = !LOW_POLY && !V3_STYLE && FX.get('passants') !== '0';

/** Maillage complet en deçà (m). */
const NEAR_M = 16;
const MAX = 70;

/** Vêtements de ville : plus sobres que ceux du public. */
const TOPS = ['#2b2f38', '#e8e4da', '#5a6b7c', '#7b3b36', '#3f4f3c', '#a88a5f', '#8fa3b5', '#1c1d20', '#b9b4aa', '#c46a3a'];
const BOTTOMS = ['#2f3f5c', '#3a3c42', '#1f2024', '#5b4632', '#8d8169', '#46536b'];

type V3 = ReturnType<typeof vec3>;
type V4 = ReturnType<typeof attribute<'vec4'>>;
type F = ReturnType<typeof float>;

interface Figure {
  /** Complet, allégé. */
  meshes: THREE.Mesh[];
  /** Par maillage : place (x, y, z, taille) et pose (lacet, image, salut, tirage des couleurs). */
  place: THREE.InstancedBufferAttribute[];
  pose: THREE.InstancedBufferAttribute[];
}

function walkTexture(a: SpectatorAsset): THREE.DataTexture {
  const g = a.geometry;
  const n = a.meta.vertexCount;
  const baked = bakeWalk(g.getAttribute('position').array, g.getAttribute('normal').array, (g.index as THREE.BufferAttribute).array);
  const half = new Uint16Array(n * 4 * POSE_ROWS * 2);
  const put = (src: Float32Array, at: number) => {
    for (let i = 0; i < src.length; i++) half[at + i] = THREE.DataUtils.toHalfFloat(src[i] as number);
  };
  put(baked.position, 0);
  put(baked.normal, n * 4 * POSE_ROWS);
  const t = new THREE.DataTexture(half, n, POSE_ROWS * 2, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

function figure(a: SpectatorAsset, k: number): Figure {
  const walk = walkTexture(a);
  const out: Figure = { meshes: [], place: [], pose: [] };
  const material = (place: THREE.InstancedBufferAttribute, pose: THREE.InstancedBufferAttribute) => {
    // Deux faces : comme le public (petits trous des maillages simplifiés).
    const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
    const at = instancedDynamicBufferAttribute(place, 'vec4') as unknown as V4;
    const p = instancedDynamicBufferAttribute(pose, 'vec4') as unknown as V4;
    mat.positionNode = Fn(() => {
      const vi = float(vertexIndex);
      const read = (row: F) => textureLoad(walk, ivec2(vec2(vi, row))).xyz;
      const standing = p.y.greaterThanEqual(STAND_ROW);
      const f0 = p.y.floor() as unknown as F;
      const f1 = standing.select(f0, f0.add(1).mod(WALK_FRAMES)) as unknown as F;
      const wave = standing.select(float(1), float(WAVE_ROW)) as unknown as F;
      const sample = (off: number) => {
        const a0 = mix(read(f0.add(off) as unknown as F), read(f1.add(off) as unknown as F), p.y.fract());
        const a1 = mix(read(f0.add(wave).add(off) as unknown as F), read(f1.add(wave).add(off) as unknown as F), p.y.fract());
        return mix(a0, a1, p.z) as unknown as V3;
      };
      const cs = p.x.cos();
      const sn = p.x.sin();
      const turn = (v: V3) => vec3(v.x.mul(cs).add(v.z.mul(sn)), v.y, v.z.mul(cs).sub(v.x.mul(sn)));
      normalLocal.assign(turn(sample(POSE_ROWS).normalize() as unknown as V3));
      return turn(sample(0)).mul(at.w).add(at.xyz);
    })();
    mat.colorNode = zoneColour(a, p.w.toVarying() as unknown as F, k * 1000, { tops: TOPS, bottoms: BOTTOMS });
    mat.roughness = 0.85;
    return mat;
  };
  for (const index of [a.geometry.index, a.lodIndex ?? a.geometry.index]) {
    const g = new THREE.InstancedBufferGeometry();
    for (const [name, attr] of Object.entries(a.geometry.attributes)) g.setAttribute(name, attr);
    g.setIndex(index);
    g.instanceCount = 0;
    const place = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    const pose = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    const mesh = new THREE.Mesh(g, material(place, pose));
    mesh.name = `passers-${a.name}-${out.meshes.length ? 'far' : 'near'}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Placés par le nuanceur, tout autour du coureur : la sphère englobante du maillage ne dit rien.
    mesh.frustumCulled = false;
    mesh.visible = false;
    out.meshes.push(mesh);
    out.place.push(place);
    out.pose.push(pose);
  }
  return out;
}

export class Passers {
  readonly group = new THREE.Group();
  readonly walkers = new Walkers();
  /** Nombre au plus (préréglage graphique). */
  max = 40;
  private figures: Figure[] = [];
  private started = false;

  constructor() {
    this.group.name = 'passers';
    // Allumés par la sortie (main.ts) : rien à charger pour le fond du menu.
    this.group.visible = false;
  }

  private async load(): Promise<void> {
    // Personnages de tous les jours : pas les supporters déguisés.
    const assets = (await loadSpectators()).filter((a) => a.name.startsWith('mpfb_'));
    for (const [k, a] of assets.entries()) {
      const f = figure(a, k);
      this.figures.push(f);
      this.group.add(...f.meshes);
      // Un personnage par image : le calcul de sa marche prend quelques dizaines de millisecondes.
      await new Promise((r) => setTimeout(r, 30));
    }
  }

  update(dt: number, focus: THREE.Vector3): void {
    if (!PASSERS || !this.group.visible) return;
    this.walkers.update(dt, focus.x, focus.z, Math.min(MAX, this.max));
    const list = this.walkers.list;
    if (list.length && !this.started) {
      this.started = true;
      void this.load().catch((err) => console.warn('Passants indisponibles', err));
    }
    const figures = this.figures;
    if (!figures.length) return;
    for (const f of figures) for (const m of f.meshes) (m.geometry as THREE.InstancedBufferGeometry).instanceCount = 0;
    for (const w of list) this.draw(figures[w.seed % figures.length] as Figure, w, Math.hypot(w.x - focus.x, w.z - focus.z) < NEAR_M ? 0 : 1);
    for (const f of figures)
      f.meshes.forEach((m, l) => {
        m.visible = (m.geometry as THREE.InstancedBufferGeometry).instanceCount > 0;
        if (!m.visible) return;
        (f.place[l] as THREE.InstancedBufferAttribute).needsUpdate = true;
        (f.pose[l] as THREE.InstancedBufferAttribute).needsUpdate = true;
      });
  }

  private draw(f: Figure, w: Walker, level: number): void {
    const g = (f.meshes[level] as THREE.Mesh).geometry as THREE.InstancedBufferGeometry;
    const i = g.instanceCount;
    if (i >= MAX) return;
    g.instanceCount = i + 1;
    // Taille : ±5 %.
    const size = 0.97 + ((w.seed * 37) % 100) / 1000;
    (f.place[level] as THREE.InstancedBufferAttribute).setXYZW(i, w.x, w.y, w.z, size);
    const frame = w.speed > 0 ? ((w.walked / (STRIDE_M * size)) % 1) * WALK_FRAMES : STAND_ROW;
    // Le personnage regarde vers −z au repos.
    (f.pose[level] as THREE.InstancedBufferAttribute).setXYZW(i, w.yaw + Math.PI, Math.min(frame, w.speed > 0 ? WALK_FRAMES - 1e-3 : STAND_ROW), w.wave, w.seed);
  }

  dispose(): void {
    for (const f of this.figures) for (const m of f.meshes) (m.material as THREE.Material).dispose();
  }
}
