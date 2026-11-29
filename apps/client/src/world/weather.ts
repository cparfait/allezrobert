import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { instanceIndex, hash, time, vec3, float, uniform, positionLocal, mod, mix, color, cameraPosition } from 'three/tsl';

const BOX = 60; // côté du volume de pluie centré sur la caméra (m)
const COUNT = 24000;

/**
 * Pluie : gouttes étirées animées entièrement sur le GPU (TSL), dans un volume qui suit la
 * caméra ; densité et inclinaison selon l'intensité et le vent. Aucune allocation par image.
 */
export class Rain {
  readonly mesh: THREE.InstancedMesh;
  readonly intensity = uniform(0);
  readonly wind = uniform(new THREE.Vector2(0, 0));

  constructor() {
    // Deux quads croisés : la goutte reste visible sous tous les angles.
    const a = new THREE.PlaneGeometry(0.012, 0.55);
    const b = new THREE.PlaneGeometry(0.012, 0.55).rotateY(Math.PI / 2);
    const geo = mergeGeometries([a, b]) as THREE.BufferGeometry;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const id = instanceIndex.toFloat();
    const hx = hash(id);
    const hy = hash(id.add(13.1));
    const hz = hash(id.add(71.7));
    const speed = float(9).add(hash(id.add(3.3)).mul(3));
    // Gouttes fixes dans le monde, repliées (mod) dans un volume centré sur la caméra : elles
    // défilent quand on avance, et tombent en boucle infinie.
    const cam = cameraPosition;
    const wrap = (v: THREE.Node<'float'>, c: THREE.Node<'float'>) => c.add(mod(v.sub(c), BOX)).sub(BOX / 2);
    const fall = mod(hy.mul(BOX).sub(time.mul(speed)).sub(cam.y), BOX);
    const world = vec3(wrap(hx.mul(1000), cam.x), cam.y.add(fall).sub(BOX / 3), wrap(hz.mul(1000), cam.z));
    const tilt = vec3(this.wind.x.mul(positionLocal.y).mul(0.08), 0, this.wind.y.mul(positionLocal.y).mul(0.08));
    m.positionNode = positionLocal.add(tilt).add(world);
    m.colorNode = mix(color('#c9d6e3'), color('#ffffff'), hx);
    m.opacityNode = float(0.32);
    this.mesh = new THREE.InstancedMesh(geo, m, COUNT);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'rain';
    this.mesh.visible = false;
    // Précompilée au départ même masquée (engine/renderer.ts, withAllLevels) : la pluie peut tomber en cours de sortie.
    this.mesh.userData.precompile = true;
  }

  update(rain: number, windMs: number, windFrom: number): void {
    this.intensity.value = rain;
    this.mesh.visible = rain > 0.02;
    // Seules les gouttes de l'intensité courante sont dessinées (avant : toutes, les autres repliées hors champ).
    this.mesh.count = Math.ceil(COUNT * Math.min(1, Math.max(0, rain)));
    (this.wind.value as THREE.Vector2).set(-Math.sin(windFrom) * windMs, Math.cos(windFrom) * windMs);
  }
}

/**
 * Neige : flocons qui tombent lentement en dérivant, même principe que la pluie (volume qui suit la caméra, tout sur le
 * GPU). L'hiver, la pluie réglée tombe en neige. (Idée reprise de Golden Hour Ride, MIT, Jamie Marsland.)
 */
const SNOW_BOX = 40;
const SNOW_COUNT = 9000;
export class Snow {
  readonly mesh: THREE.InstancedMesh;
  readonly wind = uniform(new THREE.Vector2(0, 0));

  constructor() {
    const a = new THREE.PlaneGeometry(0.035, 0.035);
    const b = new THREE.PlaneGeometry(0.035, 0.035).rotateY(Math.PI / 2);
    const geo = mergeGeometries([a, b]) as THREE.BufferGeometry;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const id = instanceIndex.toFloat();
    const hx = hash(id);
    const hy = hash(id.add(13.1));
    const hz = hash(id.add(71.7));
    const speed = float(0.8).add(hash(id.add(3.3)).mul(0.6));
    const cam = cameraPosition;
    const wrap = (v: THREE.Node<'float'>, c: THREE.Node<'float'>) => c.add(mod(v.sub(c), SNOW_BOX)).sub(SNOW_BOX / 2);
    const fall = mod(hy.mul(SNOW_BOX).sub(time.mul(speed)).sub(cam.y), SNOW_BOX);
    // Dérive : le vent pousse, et chaque flocon se balance un peu.
    const sway = time.mul(float(0.7).add(hx)).add(hz.mul(30)).sin().mul(0.35);
    const drift = vec3(this.wind.x.mul(time).mul(0.25).add(sway), 0, this.wind.y.mul(time).mul(0.25).add(sway.mul(0.6)));
    const world = vec3(wrap(hx.mul(1000).add(drift.x), cam.x), cam.y.add(fall).sub(SNOW_BOX / 3), wrap(hz.mul(1000).add(drift.z), cam.z));
    m.positionNode = positionLocal.mul(float(0.6).add(hy.mul(0.8))).add(world);
    m.colorNode = color('#ffffff');
    m.opacityNode = float(0.85);
    this.mesh = new THREE.InstancedMesh(geo, m, SNOW_COUNT);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'snow';
    this.mesh.visible = false;
    this.mesh.userData.precompile = true;
  }

  update(snow: number, windMs: number, windFrom: number): void {
    this.mesh.visible = snow > 0.02;
    this.mesh.count = Math.ceil(SNOW_COUNT * Math.min(1, Math.max(0, snow)));
    (this.wind.value as THREE.Vector2).set(-Math.sin(windFrom) * windMs, Math.cos(windFrom) * windMs);
  }
}

/**
 * Feuilles mortes qui tombent en tournoyant, l'automne : peu nombreuses, autour de la caméra, plus nombreuses par vent
 * fort et sous les arbres.
 */
const LEAF_BOX = 34;
const LEAF_COUNT = 900;
export class FallingLeaves {
  readonly mesh: THREE.InstancedMesh;
  readonly wind = uniform(new THREE.Vector2(0, 0));

  constructor() {
    const geo = new THREE.PlaneGeometry(0.07, 0.05);
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
    const id = instanceIndex.toFloat();
    const hx = hash(id);
    const hy = hash(id.add(13.1));
    const hz = hash(id.add(71.7));
    const speed = float(0.6).add(hash(id.add(3.3)).mul(0.5));
    const cam = cameraPosition;
    const wrap = (v: THREE.Node<'float'>, c: THREE.Node<'float'>) => c.add(mod(v.sub(c), LEAF_BOX)).sub(LEAF_BOX / 2);
    const fall = mod(hy.mul(LEAF_BOX).sub(time.mul(speed)).sub(cam.y), LEAF_BOX * 0.5);
    // Tournoiement : la feuille pivote sur elle-même et oscille en tombant.
    const ph = time.mul(float(1.5).add(hx.mul(2))).add(hz.mul(40));
    const c = ph.cos();
    const s = ph.sin();
    const p = positionLocal;
    const spun = vec3(p.x.mul(c), p.y.mul(s.mul(0.6).add(0.4)).add(p.x.mul(s).mul(0.5)), p.y.mul(c.mul(0.5)));
    const swing = vec3(ph.mul(0.5).sin().mul(0.6), 0, ph.mul(0.43).cos().mul(0.6));
    const drift = vec3(this.wind.x.mul(time).mul(0.3), 0, this.wind.y.mul(time).mul(0.3));
    const world = vec3(wrap(hx.mul(1000).add(drift.x), cam.x), cam.y.add(fall).sub(2), wrap(hz.mul(1000).add(drift.z), cam.z));
    m.positionNode = spun.add(swing).add(world);
    // Teintes d'automne : jaune, orange, roux, brun.
    m.colorNode = mix(mix(color('#d9a521'), color('#c4561c'), hy), color('#7a4a22'), hz.mul(0.6));
    m.opacityNode = float(0.95);
    this.mesh = new THREE.InstancedMesh(geo, m, LEAF_COUNT);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'falling-leaves';
    this.mesh.visible = false;
    this.mesh.userData.precompile = true;
  }

  /** `amount` : 0 hors automne ; ≈ 0,3 par temps calme, jusqu'à 1 par vent fort sous les arbres. */
  update(amount: number, windMs: number, windFrom: number): void {
    this.mesh.visible = amount > 0.02;
    this.mesh.count = Math.ceil(LEAF_COUNT * Math.min(1, Math.max(0, amount)));
    (this.wind.value as THREE.Vector2).set(-Math.sin(windFrom) * windMs, Math.cos(windFrom) * windMs);
  }
}
