import type * as THREE from 'three/webgpu';
import { aiIdentity, DEFAULT_LOOK, type AvatarLook, type RouteTrack } from '@allezrobert/shared';
import { createAvatar, type RiderAvatarLike } from '../rider/gltfAvatar.ts';
import { BIKE_FRONT_M, BIKE_REAR_M, roadPose, type RoadPose } from '../world/roadHeight.ts';
import { ghostify } from './ghost.ts';

const _pose: RoadPose = { y: 0, pitch: 0 };

/** Identité et tenue d'un coureur de piste tiré au hasard (adversaire, coéquipier). */
export interface TrackCast {
  name: string;
  nationality: string;
  look: AvatarLook;
}

const SKINS = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];

export function castRider(seed: number, jersey: string, jerseyAccent: string): TrackCast {
  const id = aiIdentity(seed % 997, seed % 2 === 1);
  return {
    name: id.name,
    nationality: id.nationality,
    look: {
      ...DEFAULT_LOOK,
      nationality: id.nationality,
      jersey,
      jerseyAccent,
      helmet: jerseyAccent === '#d71920' ? '#f4f4f4' : jerseyAccent,
      bike: ['#1d1d1f', '#f4f4f4', '#2c3e50', '#16a085'][seed % 4]!,
      skin: SKINS[seed % SKINS.length]!,
      heightCm: 168 + (seed % 5) * 5,
    },
  };
}

/**
 * Coureur de piste placé par l'épreuve (adversaire de poursuite, fantôme d'un record, coéquipier) : on lui donne sa
 * distance, il se pose sur la piste, s'incline et pédale à la bonne cadence.
 */
export class TrackFigure {
  readonly avatar: RiderAvatarLike;
  lateral: number;
  distM = 0;
  speedMs = 0;
  private bank = 0;
  private readonly sample = { x: 0, y: 0, z: 0, dirX: 1, dirZ: 0, grade: 0, d: 0 };

  constructor(private readonly scene: THREE.Scene, private readonly track: RouteTrack, look: AvatarLook, opts: { ghost?: boolean; lateral?: number } = {}) {
    this.avatar = createAvatar(look);
    this.lateral = opts.lateral ?? -2.5;
    if (opts.ghost) ghostify(this.avatar.root);
    scene.add(this.avatar.root);
  }

  setVisible(on: boolean): void {
    this.avatar.root.visible = on;
  }

  /** @param distM distance sur l'itinéraire (m), dépliée ; @param lateral place visée sur la largeur (rejointe en douceur) */
  place(dt: number, distM: number, speedMs: number, lateral = this.lateral): void {
    this.distM = distM;
    this.speedMs = speedMs;
    this.lateral += Math.max(-1.6 * dt, Math.min(1.6 * dt, lateral - this.lateral));
    const p = this.track.linePositionAt(distM, this.lateral, speedMs, this.sample);
    roadPose(p.x, p.z, p.dirX, p.dirZ, p.y + 0.06, 0, BIKE_FRONT_M, BIKE_REAR_M, _pose);
    const root = this.avatar.root;
    root.position.set(p.x, _pose.y, p.z);
    root.rotation.set(0, 0, 0);
    root.rotateY(Math.atan2(p.dirX, p.dirZ));
    root.rotateX(-_pose.pitch);
    const lean = this.track.leanAt(distM, speedMs);
    this.bank += (lean - this.bank) * Math.min(1, dt * 3);
    // Pignon fixe : la cadence suit la vitesse (50 × 14, 2,1 m de développement par tour de roue).
    this.avatar.update(dt, speedMs > 0.4 ? Math.min(128, (speedMs / 7.5) * 60) : 0, speedMs, speedMs < 8 && speedMs > 0.4 ? 'standing' : 'seated', this.bank);
  }

  dispose(): void {
    this.scene.remove(this.avatar.root);
    this.avatar.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.userData.ghostOwn) for (const k of Array.isArray(m.material) ? m.material : [m.material]) k.dispose();
    });
  }
}
