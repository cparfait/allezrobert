import * as THREE from 'three/webgpu';
import { float, hash, instancedBufferAttribute, instanceIndex, mix, smoothstep, time, uniform, uv, vec3 } from 'three/tsl';
import { LOW_POLY } from '../engine/style.ts';

/**
 * Fumée des cheminées : quelques souches proches fument (une sur trois environ, toujours les mêmes), l'automne et
 * l'hiver, et les matins et soirs frais du printemps. Chaque cheminée porte une colonne de bouffées qui montent,
 * grossissent, s'inclinent au vent et s'effacent, entièrement sur le GPU ; le processeur ne choisit les cheminées
 * qu'une fois par seconde. (Idée reprise de Golden Hour Ride, MIT, Jamie Marsland.)
 */
const MAX_CHIMNEYS = 40;
const PUFFS = 7;
const LIFE = 7;
const RANGE_M = 420;

/** Une cheminée fume-t-elle ? Tirage fixe d'après sa position (la même d'une visite à l'autre). */
export function chimneySmokes(x: number, z: number): boolean {
  const h = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return h - Math.floor(h) < 0.33;
}

/** Saison et heure où l'on chauffe : intensité 0–1. */
export function heatingAmount(season: string, hour: number): number {
  if (season === 'winter') return 1;
  if (season === 'autumn') return 0.75;
  if (season === 'spring') return hour < 9 || hour > 19 ? 0.5 : 0;
  return 0;
}

export class ChimneySmoke {
  readonly mesh: THREE.Sprite;
  readonly windDir = uniform(new THREE.Vector2(0.6, 0.8));
  readonly windMs = uniform(2);
  readonly amount = uniform(0);
  private readonly base: THREE.InstancedBufferAttribute;
  private acc = 1;
  private readonly picked: Array<{ x: number; y: number; z: number; d: number }> = [];

  constructor() {
    this.base = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CHIMNEYS * PUFFS * 4), 4);
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    const B = instancedBufferAttribute(this.base) as unknown as THREE.Node<'vec4'>;
    const id = instanceIndex.toFloat();
    const puff = id.mod(PUFFS);
    const h = hash(B.w);
    // Âge de la bouffée : décalé par cheminée et par rang, cycle de LIFE secondes.
    const age = time.add(h.mul(LIFE)).add(puff.mul(LIFE / PUFFS)).mod(LIFE);
    const k = age.div(LIFE);
    const rise = vec3(0, age.mul(0.9).sub(age.mul(age).mul(0.03)), 0);
    const drift = vec3(this.windDir.x, 0, this.windDir.y).mul(this.windMs.mul(0.25).add(0.1)).mul(age.mul(age).mul(0.12).add(age.mul(0.3)));
    const wobble = vec3(age.mul(1.3).add(h.mul(20)).sin().mul(0.25), 0, age.mul(1.1).add(h.mul(9)).cos().mul(0.25));
    m.positionNode = B.xyz.add(rise).add(drift).add(wobble.mul(k));
    m.scaleNode = float(0.35).add(k.mul(LOW_POLY ? 2.6 : 2.2));
    const c = uv().sub(0.5);
    const soft = float(1).sub(smoothstep(0.15, 0.5, c.length()));
    const fade = smoothstep(0, 0.1, k).mul(float(1).sub(smoothstep(0.45, 1, k)));
    m.colorNode = mix(vec3(0.82, 0.82, 0.84), vec3(0.62, 0.62, 0.66), h);
    const alpha = soft.mul(fade).mul(LOW_POLY ? 0.5 : 0.32).mul(this.amount).mul(B.w.greaterThan(0).select(float(1), float(0)));
    m.opacityNode = alpha;
    m.maskNode = alpha.greaterThan(0.004);
    this.mesh = new THREE.Sprite(m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'chimney-smoke';
    // Toujours visible (donc compilé au départ) ; rien n'est dessiné tant que count vaut 0.
    this.mesh.count = 0;
  }

  /** Une fois par seconde : les cheminées fumantes les plus proches de (x, z). */
  update(dt: number, x: number, z: number, chimneys: Iterable<Float32Array>, amount: number, windMs: number, windFrom: number): void {
    this.amount.value = amount;
    this.windMs.value = windMs;
    (this.windDir.value as THREE.Vector2).set(-Math.sin(windFrom), Math.cos(windFrom));
    this.acc += dt;
    if (this.acc < 1) return;
    this.acc = 0;
    const list = this.picked;
    list.length = 0;
    if (amount > 0.01) {
      for (const tops of chimneys) {
        for (let i = 0; i < tops.length; i += 3) {
          const cx = tops[i] as number;
          const cz = tops[i + 2] as number;
          const d = Math.hypot(cx - x, cz - z);
          if (d > RANGE_M || !chimneySmokes(cx, cz)) continue;
          list.push({ x: cx, y: tops[i + 1] as number, z: cz, d });
        }
      }
      list.sort((a, b) => a.d - b.d);
    }
    const n = Math.min(MAX_CHIMNEYS, list.length);
    const arr = this.base.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const p = list[i] as (typeof list)[number];
      for (let j = 0; j < PUFFS; j++) {
        const o = (i * PUFFS + j) * 4;
        arr[o] = p.x;
        arr[o + 1] = p.y;
        arr[o + 2] = p.z;
        // Graine de la cheminée (> 0) : le même départ de bouffées pour toutes celles de la colonne.
        arr[o + 3] = 1 + ((Math.abs(p.x * 7.13 + p.z * 3.71) % 997) | 0);
      }
    }
    this.base.needsUpdate = true;
    this.mesh.count = n * PUFFS;
  }
}
