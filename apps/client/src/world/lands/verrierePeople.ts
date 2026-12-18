import * as THREE from 'three/webgpu';
import { box, part, prism } from '../lowPolyKit.ts';

/** Personnages et vélos du centre de la Verrière (stands d'équipe, bord de piste, zone de fête), en primitives. */

type P3 = readonly [number, number, number];
const UP = new THREE.Vector3(0, 1, 0);

/** Barre ronde de `a` à `b` (rayons r0 en a, r1 en b). */
export function limb(a: P3, b: P3, r0: number, r1: number, col: THREE.ColorRepresentation, tint = 0, sides = 6): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A);
  const L = d.length() || 1e-3;
  const g = new THREE.CylinderGeometry(r1, r0, L, sides, 1).translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.divideScalar(L)));
  return part(g.translate(A.x, A.y, A.z), col, tint);
}

const ball = (r: number, x: number, y: number, z: number, col: string, sy = 1, detail = 0) =>
  part(new THREE.IcosahedronGeometry(r, detail).scale(1, sy, 1).translate(x, y, z), col);

export type Pose = 'rest' | 'crossed' | 'rail' | 'watch' | 'cheer' | 'work' | 'drink';

/** Coude et main droite (côté +x) de chaque geste ; la gauche en miroir, sauf geste à une main. */
const ARMS: Record<Pose, { r: [P3, P3]; l?: [P3, P3] }> = {
  rest: { r: [[0.27, 1.13, -0.03], [0.26, 0.88, 0.06]] },
  crossed: { r: [[0.27, 1.14, 0.04], [-0.08, 1.16, 0.2]] },
  rail: { r: [[0.28, 1.17, 0.16], [0.21, 1.03, 0.4]] },
  watch: { r: [[0.27, 1.12, 0.06], [0.1, 1.24, 0.31]], l: [[-0.27, 1.13, -0.03], [-0.26, 0.88, 0.06]] },
  cheer: { r: [[0.31, 1.6, 0.04], [0.27, 1.88, 0.08]] },
  work: { r: [[0.26, 1.16, 0.2], [0.17, 1.04, 0.45]] },
  drink: { r: [[0.27, 1.13, 0.05], [0.13, 1.28, 0.28]], l: [[-0.27, 1.13, -0.03], [-0.26, 0.88, 0.06]] },
};

export interface Figure {
  skin: string;
  pants: string;
  /** Haut ; absent : teinté à la pose (couleur donnée à `put`). */
  top?: string;
  hair: string;
  shorts?: boolean;
  cap?: string;
  pose: Pose;
}

/** Personnage debout de 1,75 m, face à +z : chaussures, jambes, buste évasé, cou, tête coiffée, bras pliés et mains. */
export function figure(f: Figure): THREE.BufferGeometry[] {
  const top = f.top ?? '#ffffff', tint = f.top ? 0 : 1;
  const out: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    out.push(part(box(0.1, 0.08, 0.25, s * 0.11, 0.04, 0.04), '#2b2d31'));
    out.push(limb([s * 0.11, 0.07, 0], [s * 0.1, 0.46, 0.02], 0.048, 0.062, f.shorts ? f.skin : f.pants));
    out.push(limb([s * 0.1, 0.46, 0.02], [s * 0.085, 0.86, 0], 0.07, 0.092, f.pants));
    const arm = ARMS[f.pose];
    const [elbow, hand] = s > 0 || !arm.l ? arm.r : arm.l;
    const m = s > 0 || !arm.l ? s : 1;
    const e: P3 = [elbow[0] * m, elbow[1], elbow[2]], h: P3 = [hand[0] * m, hand[1] + (f.pose === 'crossed' && s < 0 ? -0.05 : 0), hand[2]];
    const sh: P3 = [s * 0.2, 1.39, 0];
    const mid: P3 = [(sh[0] + e[0] * 2) / 3, (sh[1] + e[1] * 2) / 3, (sh[2] + e[2] * 2) / 3];
    out.push(limb(sh, mid, 0.06, 0.056, top, tint), limb(mid, e, 0.042, 0.04, f.skin), limb(e, h, 0.04, 0.031, f.skin), ball(0.042, h[0], h[1], h[2], f.skin));
  }
  out.push(part(prism(0.16, 0.165, 0.8, 0.96, 8).scale(1, 1, 0.7), f.pants));
  out.push(part(prism(0.165, 0.22, 0.94, 1.36, 8).scale(1, 1, 0.62), top, tint), part(prism(0.22, 0.09, 1.36, 1.46, 8).scale(1, 1, 0.62), top, tint));
  out.push(part(prism(0.05, 0.048, 1.42, 1.54, 6), f.skin), ball(0.105, 0, 1.62, 0.01, f.skin, 1.18, 1));
  out.push(part(box(0.03, 0.035, 0.035, 0, 1.61, 0.115), f.skin));
  if (f.cap) out.push(part(prism(0.115, 0.085, 1.665, 1.765, 8), f.cap), part(box(0.15, 0.015, 0.11, 0, 1.675, 0.14), f.cap));
  else out.push(ball(0.115, 0, 1.665, -0.025, f.hair, 0.95, 1));
  if (f.pose === 'watch') out.push(part(box(0.06, 0.07, 0.03, 0.1, 1.28, 0.34), '#f2c230'));
  if (f.pose === 'drink') out.push(part(prism(0.03, 0.036, 1.27, 1.4, 6, 0.13, 0.32), '#f0b53a'));
  return out;
}

/** Coureur assis sur une chaise (assise à 0,45 m), serviette sur les épaules, face à +z. */
export function seatedRider(jersey: string, trim: string, skin: string, hair: string): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    out.push(part(box(0.09, 0.08, 0.26, s * 0.13, 0.04, 0.5), '#f2f2f0'));
    out.push(limb([s * 0.13, 0.07, 0.46], [s * 0.13, 0.5, 0.44], 0.045, 0.06, skin), limb([s * 0.13, 0.5, 0.44], [s * 0.09, 0.54, 0.02], 0.068, 0.09, '#1b1e24'));
    out.push(limb([s * 0.2, 1.02, 0.05], [s * 0.26, 0.78, 0.16], 0.058, 0.05, jersey), limb([s * 0.26, 0.78, 0.16], [s * 0.12, 0.62, 0.38], 0.04, 0.032, skin), ball(0.042, s * 0.12, 0.62, 0.38, skin));
    out.push(part(box(0.07, 0.3, 0.02, s * 0.085, 0.94, 0.2).rotateX(0.04), '#ffffff'));
  }
  out.push(part(prism(0.17, 0.22, 0.5, 1.0, 8).scale(1, 1, 0.62).translate(0, 0, 0.04), jersey), part(prism(0.225, 0.225, 0.74, 0.82, 8).scale(1, 1, 0.64).translate(0, 0, 0.04), trim));
  out.push(part(prism(0.22, 0.09, 1.0, 1.1, 8).scale(1, 1, 0.62).translate(0, 0, 0.04), jersey));
  out.push(part(prism(0.05, 0.048, 1.06, 1.18, 6, 0, 0.05), skin), ball(0.105, 0, 1.26, 0.07, skin, 1.18, 1), ball(0.115, 0, 1.305, 0.035, hair, 0.95, 1));
  // Chaise pliante.
  out.push(part(box(0.44, 0.04, 0.42, 0, 0.43, 0.05), '#2c3640'), part(box(0.44, 0.34, 0.03, 0, 0.78, -0.18), '#2c3640'));
  for (const sx of [-0.2, 0.2]) out.push(limb([sx, 0, 0.26], [sx, 0.95, -0.2], 0.014, 0.014, '#aab2b8', 0, 4), limb([sx, 0, -0.2], [sx, 0.43, 0.22], 0.014, 0.014, '#aab2b8', 0, 4));
  return out;
}

/** Vélo de piste, avant vers +z, roues au niveau `lift` : cadre en tubes, roue pleine derrière, guidon de piste. */
export function trackBike(frame: string, accent: string, lift: number): THREE.BufferGeometry[] {
  const R = 0.335, y = lift + R;
  const rear: P3 = [0, y, -0.49], front: P3 = [0, y, 0.49], bb: P3 = [0, y - 0.06, -0.09];
  const seat: P3 = [0, y + 0.43, -0.24], headT: P3 = [0, y + 0.43, 0.32], headB: P3 = [0, y + 0.3, 0.365];
  const disc = (r: number, w: number, zz: number, col: string, n = 18) => part(new THREE.CylinderGeometry(r, r, w, n).rotateZ(Math.PI / 2).translate(0, y, zz), col);
  const rim = (zz: number) => part(new THREE.TorusGeometry(R - 0.02, 0.022, 4, 20).rotateY(Math.PI / 2).translate(0, y, zz), '#17191c');
  return [
    rim(-0.49), rim(0.49), disc(R - 0.02, 0.03, -0.49, '#2a2f35'), disc(0.1, 0.034, -0.49, accent, 10), disc(0.03, 0.08, 0.49, '#c8cdd1', 8),
    ...[0, 1, 2, 3, 4].map((i) => limb([0, y, 0.49], [0, y + Math.sin(i * 1.2566) * 0.31, 0.49 + Math.cos(i * 1.2566) * 0.31], 0.016, 0.012, '#2a2f35', 0, 4)),
    limb(bb, seat, 0.02, 0.018, frame), limb(seat, headT, 0.02, 0.02, frame), limb(bb, headB, 0.026, 0.024, frame), limb(headB, headT, 0.024, 0.024, accent),
    ...[-0.035, 0.035].flatMap((dx) => [
      limb([dx, rear[1], rear[2]], bb, 0.011, 0.013, frame, 0, 5), limb([dx, rear[1], rear[2]], seat, 0.01, 0.012, frame, 0, 5), limb([dx, front[1], front[2]], headB, 0.012, 0.017, frame, 0, 5),
    ]),
    limb(seat, [0, y + 0.6, -0.295], 0.014, 0.014, '#1a1c1f'), part(box(0.12, 0.035, 0.26, 0, y + 0.62, -0.28), '#1a1c1f'),
    limb(headT, [0, y + 0.47, 0.42], 0.018, 0.016, '#1a1c1f'), limb([-0.18, y + 0.47, 0.42], [0.18, y + 0.47, 0.42], 0.014, 0.014, '#1a1c1f'),
    ...[-0.18, 0.18].flatMap((dx) => [limb([dx, y + 0.47, 0.42], [dx, y + 0.42, 0.54], 0.015, 0.015, '#1a1c1f'), limb([dx, y + 0.42, 0.54], [dx, y + 0.31, 0.42], 0.015, 0.015, '#1a1c1f')]),
    part(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 14).rotateZ(Math.PI / 2).translate(0.05, bb[1], bb[2]), '#c8cdd1'),
    limb([0.07, bb[1], bb[2]], [0.07, bb[1] - 0.12, bb[2] + 0.12], 0.013, 0.011, '#1a1c1f'), limb([-0.07, bb[1], bb[2]], [-0.07, bb[1] + 0.12, bb[2] - 0.12], 0.013, 0.011, '#1a1c1f'),
  ];
}

/** Pied d'atelier sous le boîtier d'un vélo levé de `lift`. */
export function bikeStand(lift: number): THREE.BufferGeometry[] {
  const top = lift + 0.25;
  return [limb([0, 0.02, -0.09], [0, top, -0.09], 0.022, 0.022, '#8e979d'), ...[0, 2.094, 4.189].map((a) => limb([0, 0.16, -0.09], [Math.sin(a) * 0.34, 0.02, -0.09 + Math.cos(a) * 0.34], 0.015, 0.015, '#59636a', 0, 4))];
}
