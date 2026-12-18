import * as THREE from 'three/webgpu';
import type { RouteTrack } from '@allezrobert/shared';
import { box, flatVertexMaterial, MeshBuilder, part, prism, template, type Template } from './lowPolyKit.ts';

/**
 * Derny du keirin (game/trackEvent.ts) : petite moto à pédales et son pilote en noir, dessinés en volumes simples
 * (style Poly du vélodrome de la Verrière). Elle roule devant les coureurs sur la ligne de course, puis s'écarte vers
 * le bas de la piste et quitte l'anneau. Une seule pièce de maillage, sans ombre portée propre (coût).
 */
const WHITE = new THREE.Color(0xffffff);

/** Gabarit de la derny et de son pilote (aussi garée au centre de la piste, world/lands/verriereInfield.ts). */
export function dernyTemplate(withPilot = true): Template {
  const wheel = (z: number) => part(new THREE.CylinderGeometry(0.33, 0.33, 0.06, 12).rotateZ(Math.PI / 2).translate(0, 0.33, z), '#1b1b1d');
  const hub = (z: number) => part(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 6).rotateZ(Math.PI / 2).translate(0, 0.33, z), '#b9bcc0');
  return template([
    wheel(0.62), wheel(-0.62), hub(0.62), hub(-0.62),
    // Cadre, réservoir, moteur et selle.
    part(box(0.09, 0.09, 1.1, 0, 0.62, 0), '#c43a2c'),
    part(box(0.26, 0.2, 0.42, 0, 0.78, 0.18), '#c43a2c'),
    part(box(0.24, 0.24, 0.3, 0, 0.46, -0.05), '#55595f'),
    part(box(0.2, 0.06, 0.34, 0, 0.86, -0.32), '#202022'),
    // Fourche et guidon haut, carénage arrière plat (le coureur s'abrite derrière).
    part(box(0.06, 0.55, 0.06, 0, 0.62, 0.58), '#8e9195'),
    part(box(0.62, 0.04, 0.04, 0, 1.0, 0.5), '#202022'),
    part(box(0.5, 0.36, 0.05, 0, 0.78, -0.72), '#e9e4d6'),
    // Pilote : assis droit, buste large, coudes écartés, casque noir.
    ...(withPilot ? [part(box(0.18, 0.5, 0.22, 0, 1.12, -0.28), '#18181a'),
    part(box(0.46, 0.3, 0.26, 0, 1.28, -0.24), '#18181a'),
    ...[-1, 1].flatMap((s) => [
      part(box(0.1, 0.36, 0.1, s * 0.27, 1.17, 0.02).rotateX(-0.9), '#18181a'),
      part(box(0.11, 0.42, 0.12, s * 0.13, 0.82, -0.1).rotateX(0.5), '#18181a'),
      part(box(0.1, 0.38, 0.1, s * 0.15, 0.48, 0.06), '#18181a'),
    ]),
    part(prism(0.13, 0.1, 1.46, 1.7, 8, 0, -0.22), '#0d0d0f'),
    part(box(0.16, 0.06, 0.04, 0, 1.6, -0.08), '#2c3c4a')] : []),
  ]);
}

function dernyGeometry(): THREE.BufferGeometry {
  const t = dernyTemplate();
  const b = new MeshBuilder(t.count);
  b.put(t, 0, 0, 0, 0, 1, 1, 1, WHITE);
  return b.geometry()!;
}

export class Derny {
  readonly root: THREE.Mesh;
  private readonly sample = { x: 0, y: 0, z: 0, dirX: 1, dirZ: 0, grade: 0, d: 0 };
  private lateral: number;
  private bank = 0;
  /** Après sa sortie : roule vers le bas de la piste en ralentissant, puis disparaît. */
  private leaving = false;
  private leaveSpeed = 0;
  private dist = 0;

  constructor(scene: THREE.Scene, private readonly track: RouteTrack, lateral = 0.6) {
    this.lateral = lateral;
    this.root = new THREE.Mesh(dernyGeometry(), flatVertexMaterial(0.7));
    this.root.name = 'derny';
    this.root.castShadow = true;
    scene.add(this.root);
  }

  /** Position (distance sur l'itinéraire, m) et vitesse ; `on` faux = elle s'écarte. */
  update(dt: number, distM: number, speedMs: number, on: boolean): void {
    if (on) {
      this.dist = distM;
      this.leaveSpeed = speedMs;
    } else {
      if (!this.leaving) this.leaving = true;
      // Elle descend vers le bas de la piste (côté intérieur) et lève la main des gaz.
      this.leaveSpeed = Math.max(6, this.leaveSpeed - 1.5 * dt);
      this.dist += this.leaveSpeed * dt;
      this.lateral = Math.max(-2.6, this.lateral - 0.6 * dt);
    }
    const p = this.track.linePositionAt(this.dist, this.lateral, this.leaveSpeed, this.sample);
    const yaw = Math.atan2(p.dirX, p.dirZ);
    const lean = this.track.leanAt(this.dist, this.leaveSpeed);
    this.bank += (lean - this.bank) * Math.min(1, dt * 3);
    this.root.position.set(p.x, p.y + 0.02, p.z);
    this.root.rotation.set(0, 0, 0);
    this.root.rotateY(yaw);
    // Local +Z = avant, −X = droite : une rotation positive autour de Z penche à droite.
    this.root.rotateZ(this.bank);
  }

  /** Sortie finie : la derny ne se voit plus (côté intérieur, assez loin derrière la tête). */
  get gone(): boolean {
    return this.leaving && this.lateral <= -2.6;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.geometry.dispose();
    (this.root.material as THREE.Material).dispose();
  }
}
