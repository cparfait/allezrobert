import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { type BodyJoints, type BodyLook, SweptBody } from '../src/rider/sweptBody';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const joints = (): BodyJoints => ({
  seat: v(0, 0.95, -0.2),
  hip: v(0, 1.02, -0.18),
  mid: v(0, 1.2, 0),
  shoulder: v(0, 1.38, 0.22),
  neck: v(0, 1.44, 0.28),
  legs: [1, -1].map((s) => ({ hip: v(0.09 * s, 0.98, -0.15), knee: v(0.09 * s, 0.72, 0.2), ankle: v(0.09 * s, 0.3, 0.02) })),
  arms: [1, -1].map((s) => ({ sh: v(0.18 * s, 1.36, 0.22), el: v(0.21 * s, 1.14, 0.38), wr: v(0.21 * s, 1.0, 0.58) })),
});
const look = (pattern?: BodyLook['pattern']): BodyLook => ({
  jersey: new THREE.Color('#0b3d91'),
  accent: new THREE.Color('#f58220'),
  shorts: new THREE.Color('#17191e'),
  skin: new THREE.Color('#e0b48f'),
  sock: new THREE.Color('#f2f2f0'),
  bands: [],
  lowerHalf: false,
  accentSleeves: true,
  longLegs: false,
  longSleeves: false,
  sockLen: 0.1,
  build: 1.04,
  female: false,
  pattern,
});

describe('corps Poly', () => {
  // WebGPU : 8 tampons de sommets par défaut. Un de plus et le corps n'est plus dessiné (maillots des équipes pro).
  it('tient dans 8 attributs de sommets, maillot uni ou à motif', () => {
    const base = { skin: '#e0b48f', hair: '#3b2a1e', hairStyle: 0, jersey: '#0b3d91', jerseyAccent: '#f58220', helmet: '#f4f4f4', bike: '#c0392b', build: 0.4 };
    for (const p of [undefined, { ...base, jerseyStyle: 'pois' }, { ...base, jerseyStyle: 'chevrons' }] as Array<BodyLook['pattern']>) {
      const g = new SweptBody(joints(), look(p)).mesh.geometry;
      expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
    }
  });
});
