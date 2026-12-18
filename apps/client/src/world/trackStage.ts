import * as THREE from 'three/webgpu';
import type { AvatarLook, RouteTrack } from '@allezrobert/shared';
import { rng } from '../engine/noise.ts';
import { box, MeshBuilder, part, prism, template } from './lowPolyKit.ts';
import { figure, limb } from './lands/verrierePeople.ts';
import type { TrackVenue } from './lands/velodromes.ts';

/**
 * Mise en scène des épreuves de piste (vélodromes) : porte de départ, commissaire et son panneau des tours restants,
 * présentation des coureurs dans le noir sous la poursuite avant le départ (salle couverte), puis podium au centre de la
 * piste avec les trois premiers, confettis et caméra qui tourne autour.
 */

export interface PodiumGuest {
  name: string;
  value: string;
  me: boolean;
  look: Pick<AvatarLook, 'jersey' | 'jerseyAccent' | 'skin' | 'hair'>;
}

export interface Presented {
  name: string;
  root: THREE.Object3D;
}

const WHITE = new THREE.Color(0xffffff);
/** Durée de la présentation de chaque coureur et de la scène du podium (s). */
const PRESENT_S = 2.6;
const PODIUM_S = 10.5;
/** Marches : place à gauche ou à droite et hauteur (gabarit podium() de verriereInfield.ts). */
const STEPS = [[0, 0.95], [-1.65, 0.67], [1.65, 0.49]] as const;
const CONFETTI = 150;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _look = new THREE.Vector3();

export class TrackStage {
  private readonly root = new THREE.Group();
  private readonly mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, flatShading: true, roughness: 0.85 });
  private readonly gates = new Map<number, { mesh: THREE.Mesh; left: number }>();
  private readonly holders: Array<{ mesh: THREE.Mesh; left: number }> = [];
  private gateGeo: THREE.BufferGeometry | null = null;
  private readonly panel: { g: CanvasRenderingContext2D; tex: THREE.CanvasTexture; shown: string } | null = null;
  private people: Array<{ mesh: THREE.Mesh; y: number; hop: number }> = [];
  private confetti: THREE.InstancedMesh | null = null;
  private podiumT = -1;
  private readonly spot: THREE.SpotLight | null = null;
  private readonly beam: THREE.Mesh | null = null;
  /** Vélodrome en plein air : projecteurs des pylônes, allumés la nuit (sans ombre). */
  private readonly floods: THREE.SpotLight[] = [];
  /** 0 : salle éclairée ; 1 : dans le noir, poursuite allumée. */
  private dark = 0;
  private presenting: Presented | null = null;
  private presentT = 0;
  private presentI = -1;
  private readonly sample = { x: 0, y: 0, z: 0, dirX: 1, dirZ: 0, grade: 0, d: 0 };
  /** Coureur présenté (nom à l'écran), ou null à la fin. */
  onPresent?: (name: string | null) => void;

  constructor(private readonly scene: THREE.Scene, private readonly track: RouteTrack, private readonly venue: TrackVenue) {
    this.root.name = 'piste-scene';
    scene.add(this.root);
    const { ring, deck } = venue;
    // Commissaire au bord de la pelouse, juste après la ligne, panneau tourné vers ceux qui arrivent.
    const x = ring.x + 3, z = ring.z + ring.radius - 7.6, yaw = -Math.PI / 2;
    const stand = this.mesh([
      part(box(1.9, 0.34, 1.5, 0, 0.17, 0), '#3b4650'),
      limb([0.42, 0.3, 0.1], [0.42, 2.0, 0.1], 0.04, 0.035, '#d9dee2'),
      part(box(1.02, 0.94, 0.1, 0.42, 2.42, 0.1), '#14191f'),
      ...figure({ skin: '#eac39d', pants: '#39424c', top: '#f4f2ea', hair: '#7a5230', cap: '#2f6db5', pose: 'work' }).map((g) => g.translate(-0.4, 0.34, 0)),
    ]);
    stand.position.set(x, deck, z);
    stand.rotation.y = yaw;
    this.root.add(stand);
    if (typeof document !== 'undefined') {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      const g = cv.getContext('2d');
      if (g) {
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        this.panel = { g, tex, shown: '' };
        const face = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.84), new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.9, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.22 }));
        face.position.set(0.42, 2.42, 0.156);
        stand.add(face);
        this.laps(null);
      }
    }
    if (venue.indoor) {
      // Poursuite : vraie lumière (éteinte le reste du temps, pour ne pas recompiler les matériaux en route) et faisceau.
      this.spot = new THREE.SpotLight(0xfff2d8, 0, 30, 0.24, 0.45, 0);
      this.beam = new THREE.Mesh(
        new THREE.ConeGeometry(2.1, 9, 28, 1, true).translate(0, 4.5, 0),
        new THREE.MeshBasicNodeMaterial({ color: 0xfff0cf, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      this.beam.visible = false;
      this.root.add(this.spot, this.spot.target, this.beam);
    } else
      for (const side of [1, -1]) {
        const flood = new THREE.SpotLight(0xfff6e2, 0, 0, 0.98, 0.35, 0);
        flood.position.set(ring.x + side * 70, deck + 62, ring.z + side * 46);
        flood.target.position.set(ring.x, deck, ring.z);
        this.floods.push(flood);
        this.root.add(flood, flood.target);
      }
  }

  /** Nuit (0 à 1) : éclairage de la piste en plein air. */
  night(k: number): void {
    for (const f of this.floods) f.intensity = k * 1.7;
  }

  private mesh(parts: THREE.BufferGeometry[], size = 4096): THREE.Mesh {
    const b = new MeshBuilder(size);
    b.put(template(parts), 0, 0, 0, 0, 1, 1, 1, WHITE);
    const m = new THREE.Mesh(b.geometry()!, this.mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  /** Porte de départ derrière la roue arrière : posée (`on`), puis ouverte et retirée quelques secondes après le signal. */
  gate(distM: number, on: boolean, slot = 0): void {
    const old = this.gates.get(slot);
    if (!on) {
      if (old && !Number.isFinite(old.left)) old.left = 4;
      return;
    }
    if (old) this.root.remove(old.mesh);
    const mesh = this.gateGeo ? new THREE.Mesh(this.gateGeo, this.mat) : this.mesh([
      part(box(1.3, 0.08, 1.1, 0, 0.04, -0.55), '#2b3139'),
      ...[-0.34, 0.34].flatMap((dx) => [limb([dx, 0.05, -0.95], [dx * 0.62, 0.92, -0.42], 0.045, 0.04, '#f2c230'), limb([dx, 0.05, -0.2], [dx * 0.62, 0.92, -0.42], 0.035, 0.035, '#f2c230')]),
      ...[-0.16, 0.16].map((dx) => part(box(0.12, 0.2, 0.34, dx, 0.92, -0.36), '#c8372d')),
      part(box(0.34, 0.5, 0.2, 0.55, 0.3, -0.95), '#39424c'), part(box(0.1, 0.1, 0.04, 0.55, 0.45, -0.84), '#5fe08a'),
    ]);
    this.gateGeo = mesh.geometry;
    const p = this.track.linePositionAt(distM, -2.5, 0, this.sample);
    mesh.position.set(p.x, p.y + 0.05, p.z);
    mesh.rotation.y = Math.atan2(p.dirX, p.dirZ);
    // Le centre du coureur est entre ses roues : la porte tient la roue arrière.
    mesh.translateZ(-0.62);
    this.root.add(mesh);
    this.gates.set(slot, { mesh, left: Infinity });
  }

  /** Assistant qui tient le coureur par la selle, juste à côté et en retrait. */
  holder(distM: number, lateral: number): void {
    const i = this.holders.length;
    const mesh = this.mesh(figure({ skin: ['#eac39d', '#9c694d', '#cc966f'][i % 3]!, pants: '#2c3340', top: ['#f4f2ea', '#2f6db5'][i % 2]!, hair: ['#3a2a1e', '#7a5230', '#1d1a18'][i % 3]!, ...(i % 4 === 1 ? { cap: '#2f6db5' } : {}), pose: 'work' }));
    const p = this.track.linePositionAt(distM - 0.62, lateral + 0.42, 0, this.sample);
    mesh.position.set(p.x, p.y, p.z);
    // Côté du coureur dans le repère du personnage : il se tourne vers la selle.
    const q = this.track.linePositionAt(distM - 0.25, lateral, 0);
    mesh.rotation.y = Math.atan2(q.x - p.x, q.z - p.z);
    this.root.add(mesh);
    this.holders.push({ mesh, left: Infinity });
  }

  /** Départ donné : les assistants lâchent, puis quittent la piste. */
  releaseHolders(): void {
    for (const h of this.holders) if (h.left === Infinity) h.left = 5;
  }

  /** Départ arrêté pas encore donné : le coureur est tenu, les deux pieds sur les pédales (avec ou sans porte). */
  gated = false;

  /** Panneau du commissaire : tours restants (cloche au dernier), ou rien. */
  laps(left: number | null): void {
    const p = this.panel;
    const text = left === null ? '–' : String(Math.max(0, left));
    if (!p || text === p.shown) return;
    p.shown = text;
    const { g } = p;
    g.fillStyle = text === '1' ? '#c8372d' : '#f7f5ee';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = text === '1' ? '#ffffff' : '#14191f';
    g.font = `800 ${text.length > 2 ? 62 : 98}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 64, 70, 120);
    p.tex.needsUpdate = true;
  }

  /** Avant le premier coup de pédale : les coureurs présentés un à un sous la poursuite (salle couverte). */
  present(dt: number, waiting: boolean, field: readonly Presented[]): void {
    const on = waiting && !!this.spot && field.length > 0;
    this.dark += ((on ? 1 : 0) - this.dark) * (1 - Math.exp(-dt * (on ? 2.5 : 4)));
    if (this.dark < 0.004) this.dark = 0;
    if (on) {
      this.presentT -= dt;
      if (this.presentT <= 0 || !this.presenting) {
        this.presentT = PRESENT_S;
        this.presentI = (this.presentI + 1) % field.length;
        this.presenting = field[this.presentI]!;
        this.onPresent?.(this.presenting.name);
      }
    } else if (this.presenting) {
      this.presenting = null;
      this.onPresent?.(null);
    }
    const { spot, beam } = this;
    if (!spot || !beam) return;
    const at = this.presenting?.root.position;
    if (at) {
      spot.position.set(at.x, at.y + 9, at.z - 1.2);
      spot.target.position.set(at.x, at.y + 0.6, at.z);
      beam.position.set(at.x, at.y, at.z);
    }
    spot.intensity = this.dark * 18;
    beam.visible = this.dark > 0.02;
    (beam.material as THREE.MeshBasicNodeMaterial).opacity = this.dark * 0.07;
  }

  /** Facteur d'exposition de l'image (noir pendant la présentation). */
  get exposure(): number {
    return 1 - 0.78 * this.dark;
  }

  /** Les trois premiers montent sur le podium. */
  podium(rows: readonly PodiumGuest[]): void {
    this.clearPodium();
    const { podium: at, deck } = this.venue;
    rows.slice(0, 3).forEach((r, i) => {
      const [dx, y] = STEPS[i]!;
      const { jersey, jerseyAccent, skin, hair } = r.look;
      const medal = ['#f2c230', '#d7dce3', '#d59a5f'][i]!;
      const mesh = this.mesh([
        ...figure({ skin, pants: '#171a20', top: jersey, hair, shorts: true, pose: i === 0 ? 'cheer' : 'rest' }),
        part(prism(0.196, 0.212, 1.1, 1.22, 8).scale(1, 1, 0.64), jerseyAccent),
        limb([-0.09, 1.44, 0.07], [0, 1.16, 0.155], 0.012, 0.012, '#2f6db5', 0, 4), limb([0.09, 1.44, 0.07], [0, 1.16, 0.155], 0.012, 0.012, '#2f6db5', 0, 4),
        part(new THREE.CylinderGeometry(0.052, 0.052, 0.02, 12).rotateX(Math.PI / 2).translate(0, 1.13, 0.165), medal),
        // Bouquet.
        ...(i === 0 ? [limb([0.27, 1.8, 0.1], [0.27, 2.02, 0.12], 0.02, 0.07, '#4f9a4a'), ...[[0.22, '#d93b2f'], [0.27, '#f2c230'], [0.32, '#f4f2ea']].map(([bx, c]) => part(new THREE.IcosahedronGeometry(0.05, 0).translate(bx as number, 2.06, 0.12), c as string))] : []),
      ]);
      mesh.position.set(at.x + dx * Math.cos(at.yaw), deck + y, at.z - dx * Math.sin(at.yaw));
      mesh.rotation.y = at.yaw;
      this.root.add(mesh);
      this.people.push({ mesh, y: deck + y, hop: i === 0 ? 0.09 : 0.02 });
    });
    const rand = rng(Math.floor(Math.random() * 1e6));
    const c = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.09, 0.06), new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), CONFETTI);
    const tints = ['#f2c230', '#d93b2f', '#2f6db5', '#5fd08a', '#ffffff', '#f08a24'].map((k) => new THREE.Color(k));
    for (let i = 0; i < CONFETTI; i++) c.setColorAt(i, tints[Math.floor(rand() * tints.length)]!);
    c.frustumCulled = false;
    this.confetti = c;
    this.root.add(c);
    this.podiumT = 0;
    this.stepPodium(0);
  }

  private stepPodium(dt: number): void {
    this.podiumT += dt;
    const t = this.podiumT;
    for (const [i, p] of this.people.entries()) p.mesh.position.y = p.y + Math.abs(Math.sin(t * 4.6 + i * 1.3)) * p.hop;
    const { podium: at, deck } = this.venue;
    const c = this.confetti;
    if (!c) return;
    for (let i = 0; i < CONFETTI; i++) {
      // Chute régulière, position tirée du numéro : rien à mémoriser.
      const a = (i * 0.618034) % 1, b = (i * 0.754878) % 1, fall = (t * (0.7 + a * 0.5) + b * 4.6) % 4.6;
      const dx = (a - 0.5) * 7 + Math.sin(t * 2 + i) * 0.15, dz = (b - 0.35) * 4.5;
      _v.set(at.x + dx * Math.cos(at.yaw) + dz * Math.sin(at.yaw), deck + 4.6 - fall, at.z - dx * Math.sin(at.yaw) + dz * Math.cos(at.yaw));
      _q.setFromEuler(_e.set(t * (2 + a * 3) + i, t * 2 + i * 2, 0));
      c.setMatrixAt(i, _m.compose(_v, _q, _s.setScalar(t > 0.4 ? 1 : 0)));
    }
    c.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    for (const [slot, g] of this.gates) {
      if (!Number.isFinite(g.left)) continue;
      g.left -= dt;
      if (g.left > 0) continue;
      this.root.remove(g.mesh);
      this.gates.delete(slot);
    }
    for (let i = this.holders.length - 1; i >= 0; i--) {
      const h = this.holders[i]!;
      if (!Number.isFinite(h.left) || (h.left -= dt) > 0) continue;
      this.root.remove(h.mesh);
      h.mesh.geometry.dispose();
      this.holders.splice(i, 1);
    }
    if (this.podiumT >= 0) this.stepPodium(dt);
  }

  /** La caméra est prise par la scène (présentation ou podium) : elle est placée ici, après la caméra du jeu. */
  camera(cam: THREE.PerspectiveCamera): boolean {
    if (this.podiumT >= 0 && this.podiumT < PODIUM_S) {
      const { podium: at, deck } = this.venue;
      const a = at.yaw + 0.5 - this.podiumT * 0.1, r = 6.6 - this.podiumT * 0.14;
      cam.position.set(at.x + Math.sin(a) * r, deck + 2.1, at.z + Math.cos(a) * r);
      cam.lookAt(_look.set(at.x, deck + 1.55, at.z));
      return true;
    }
    const who = this.presenting;
    if (who) {
      // Trois quarts avant, au ras de la piste, en léger mouvement.
      const dir = _v.set(0, 0, 1).applyQuaternion(who.root.quaternion);
      const yaw = Math.atan2(dir.x, dir.z) + 0.55 - (PRESENT_S - this.presentT) * 0.06;
      const p = who.root.position;
      cam.position.set(p.x + Math.sin(yaw) * 4.1, p.y + 1.25, p.z + Math.cos(yaw) * 4.1);
      cam.lookAt(_look.set(p.x, p.y + 0.95, p.z));
      return true;
    }
    return false;
  }

  private clearPodium(): void {
    for (const p of this.people) {
      this.root.remove(p.mesh);
      p.mesh.geometry.dispose();
    }
    this.people = [];
    if (this.confetti) {
      this.root.remove(this.confetti);
      this.confetti.geometry.dispose();
      (this.confetti.material as THREE.Material).dispose();
      this.confetti.dispose();
      this.confetti = null;
    }
    this.podiumT = -1;
  }

  dispose(): void {
    this.clearPodium();
    this.scene.remove(this.root);
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      if (m.material !== this.mat) (m.material as THREE.Material).dispose();
    });
    this.panel?.tex.dispose();
    this.spot?.dispose();
    this.mat.dispose();
  }
}
