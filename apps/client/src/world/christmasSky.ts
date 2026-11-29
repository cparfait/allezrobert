import * as THREE from 'three/webgpu';
import { float, instancedBufferAttribute, smoothstep, uv, vec3 } from 'three/tsl';

/**
 * Noël, du 1er décembre au 6 janvier (`?noel=1` pour l'essayer un autre jour, `?noel=0` pour le couper) : une étoile
 * plus brillante qu'une étoile ne devrait l'être, basse sur l'horizon, et de temps en temps le traîneau du père Noël
 * qui traverse le ciel au loin, une étincelle suivie d'une traînée de paillettes. Seulement au crépuscule et la nuit.
 * (Idée reprise de Golden Hour Ride, MIT, Jamie Marsland.)
 */
export function isChristmasTime(now = new Date(), params = new URLSearchParams(globalThis.location?.search ?? '')): boolean {
  const q = params.get('noel');
  if (q === '1') return true;
  if (q === '0') return false;
  const m = now.getMonth();
  return m === 11 || (m === 0 && now.getDate() <= 6);
}

const TRAIL = 48;
/** Le traîneau passe toutes les 3 à 5 minutes, et traverse le ciel en 26 s. */
const PASS_S = 26;
const DIST = 2600;

export class ChristmasSky {
  readonly group = new THREE.Group();
  private readonly star: THREE.Sprite;
  private readonly trail: THREE.Sprite;
  private readonly pts: THREE.InstancedBufferAttribute;
  private readonly starMat: THREE.SpriteNodeMaterial;
  private next = 40;
  private t = -1;
  private clock = 0;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly hist: number[] = [];

  constructor() {
    const glow = (core: number) => {
      const c = uv().sub(0.5);
      const r = c.length();
      // Cœur blanc et halo, plus quatre branches pour l'étoile.
      const rays = float(1).sub(smoothstep(0, 0.04, c.x.abs().min(c.y.abs()))).mul(float(1).sub(smoothstep(0.1, 0.5, r)));
      return float(1).sub(smoothstep(0, core, r)).add(float(1).sub(smoothstep(0.05, 0.5, r)).mul(0.35)).add(rays.mul(0.8));
    };
    this.starMat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.starMat.colorNode = vec3(1.6, 1.45, 1.1);
    this.starMat.opacityNode = glow(0.12);
    this.star = new THREE.Sprite(this.starMat);
    this.star.scale.setScalar(150);
    this.star.frustumCulled = false;
    this.star.renderOrder = -1;
    this.group.add(this.star);

    this.pts = new THREE.InstancedBufferAttribute(new Float32Array(TRAIL * 4), 4);
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const P = instancedBufferAttribute(this.pts) as unknown as THREE.Node<'vec4'>;
    m.positionNode = P.xyz;
    m.scaleNode = float(9).add(P.w.mul(16));
    m.colorNode = vec3(1.5, 1.25, 0.8);
    const c = uv().sub(0.5).length();
    m.opacityNode = float(1).sub(smoothstep(0, 0.5, c)).mul(P.w);
    this.trail = new THREE.Sprite(m);
    this.trail.count = TRAIL;
    this.trail.frustumCulled = false;
    this.group.add(this.trail);
    this.trail.visible = false;
  }

  /** `dark` 0–1 : 0 en plein jour, 1 la nuit. `camera` : position de la caméra (le ciel la suit). */
  update(dt: number, camera: THREE.Vector3, dark: number): void {
    this.clock += dt;
    this.group.visible = dark > 0.05;
    // L'étoile reste au même point du ciel (sud-est, 9° au-dessus de l'horizon), à distance fixe de la caméra.
    this.star.position.set(camera.x + DIST * 0.62, camera.y + DIST * 0.16, camera.z + DIST * 0.77);
    this.starMat.opacity = dark;
    this.star.scale.setScalar(130 + 25 * Math.sin(this.clock * 1.7) * Math.sin(this.clock * 0.6));
    if (this.t < 0) {
      this.next -= dt;
      this.trail.visible = false;
      if (this.next > 0 || dark < 0.3) return;
      // Nouveau passage : d'un bord à l'autre du ciel, haut au-dessus de l'horizon.
      const a = Math.random() * Math.PI * 2;
      this.from.set(Math.cos(a) * DIST, DIST * (0.22 + Math.random() * 0.1), Math.sin(a) * DIST);
      this.to.set(Math.cos(a + 1.6) * DIST, DIST * (0.26 + Math.random() * 0.1), Math.sin(a + 1.6) * DIST);
      this.t = 0;
      this.hist.length = 0;
    }
    this.t += dt / PASS_S;
    if (this.t >= 1.15) {
      this.t = -1;
      this.next = 180 + Math.random() * 120;
      return;
    }
    this.trail.visible = true;
    const k = Math.min(this.t, 1);
    this.tmp.lerpVectors(this.from, this.to, k).add(camera);
    this.tmp.y += Math.sin(k * Math.PI) * DIST * 0.04;
    if (this.t <= 1) this.hist.unshift(this.tmp.x, this.tmp.y, this.tmp.z);
    if (this.hist.length > TRAIL * 3) this.hist.length = TRAIL * 3;
    const arr = this.pts.array as Float32Array;
    for (let i = 0; i < TRAIL; i++) {
      const o = i * 4;
      const j = Math.min(i, this.hist.length / 3 - 1) * 3;
      // Paillettes : elles tombent un peu et scintillent en s'éloignant de l'étincelle.
      arr[o] = (this.hist[j] ?? 0) + (i ? Math.sin(i * 12.9 + this.clock * 9) * 3 : 0);
      arr[o + 1] = (this.hist[j + 1] ?? 0) - i * 0.6;
      arr[o + 2] = this.hist[j + 2] ?? 0;
      const life = 1 - i / TRAIL;
      arr[o + 3] = i === 0 ? (this.t <= 1 ? 1.4 : 0) : life * life * (0.5 + 0.5 * Math.sin(i * 7.3 + this.clock * 14)) * dark * (this.t > 1 ? (1.15 - this.t) / 0.15 : 1);
    }
    this.pts.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
  }
}
