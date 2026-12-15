/**
 * Meneur d'allure : un coureur seul, à puissance constante choisie par le joueur, sur la même route et avec la même
 * physique (poids, vélo, pente). Il part à côté du joueur ; on le suit ou on le lâche. Il est gardé comme un écart en
 * mètres par rapport au joueur, si bien qu'un demi-tour ou une téléportation le ramène avec lui. Il attend quand la
 * sortie est en pause. (Idée reprise de Golden Hour Ride, MIT, Jamie Marsland.)
 */
import { tx } from '../i18n/index.ts';
import * as THREE from 'three/webgpu';
import type { AvatarLook, RouteTrack } from '@allezrobert/shared';
import { steadyStateSpeed, type RiderPhysicsParams } from '@allezrobert/physics';
import { createAvatar, GltfRiderAvatar, type RiderAvatarLike } from '../rider/gltfAvatar.ts';
import { REAL_V3, V3_RIDERS } from '../engine/style.ts';
import { V3Visual } from '../v3/visuals.ts';
import { BIKE_FRONT_M, BIKE_REAR_M, roadPose, type RoadPose } from '../world/roadHeight.ts';

const _pose: RoadPose = { y: 0, pitch: 0 };
/** Vitesse plafonnée en descente (m/s) : il freine avant de dévaler. */
const MAX_SPEED_MS = 60 / 3.6;
/** Au-delà de cet écart (m), devant ou derrière, il n'est plus dessiné (et il est rappelé à 2 km). */
const VISIBLE_M = 600;

/** Vitesse visée par le meneur à cette puissance sur cette pente (m/s). */
export function pacerTargetSpeed(watts: number, gradePercent: number, params: RiderPhysicsParams): number {
  return Math.min(MAX_SPEED_MS, Math.max(1, steadyStateSpeed(watts, gradePercent, params)));
}

export class Pacer {
  readonly avatar: RiderAvatarLike;
  v3?: V3Visual;
  /** Écart avec le joueur, en mètres le long de la route : positif = devant. */
  gapM = 0;
  private v = 0;
  private d = 0;
  private readonly sample = { x: 0, y: 0, z: 0, dirX: 1, dirZ: 0, grade: 0, d: 0 };

  constructor(
    scene: THREE.Scene,
    private readonly track: RouteTrack,
    readonly watts: number,
    private readonly params: RiderPhysicsParams,
    look: AvatarLook,
    /** Meneur de la semaine (game/pacerWeek.ts) : nommé ainsi dans le bilan. */
    private readonly weekly = false,
  ) {
    this.avatar = createAvatar(look);
    scene.add(this.avatar.root);
    if (V3_RIDERS && this.avatar instanceof GltfRiderAvatar) {
      this.v3 = new V3Visual(this.avatar.v3Mount(), () => undefined, (error) => console.warn('[V3] meneur', error), REAL_V3);
      this.v3.set(look);
    }
  }

  /** Avance de dt. `playerD` : distance du joueur ; `playerDelta` : son avance depuis l'image précédente (m). */
  update(dt: number, playerD: number, playerDelta: number, dir: 1 | -1, paused: boolean): void {
    if (!paused) {
      const here = playerD + this.gapM * dir;
      const grade = this.track.sample(here, this.sample).grade * dir;
      const target = pacerTargetSpeed(this.watts, grade, this.params);
      // Élan : rejoint sa vitesse d'équilibre en quelques secondes, comme un vrai coureur.
      this.v += (target - this.v) * Math.min(1, dt / 4);
      this.gapM += this.v * dt - Math.abs(playerDelta);
      if (Math.abs(this.gapM) > 2000) this.gapM = 0;
      // Fin d'un aller simple : il s'arrête à l'arrivée.
      if (!this.track.route.loop) this.gapM = Math.min(this.gapM, (dir > 0 ? this.track.length - playerD : playerD) - 0.5);
    }
    this.d = playerD + this.gapM * dir;
    const shown = Math.abs(this.gapM) < VISIBLE_M;
    this.avatar.root.visible = shown;
    if (!shown) return;
    // Un peu à droite du joueur, pour ne pas le traverser quand ils roulent ensemble.
    const p = this.track.positionAt(this.d, 0.9 * dir, this.sample);
    const dx = p.dirX * dir;
    const dz = p.dirZ * dir;
    roadPose(p.x, p.z, dx, dz, p.y + 0.06, Math.atan((p.grade * dir) / 100), BIKE_FRONT_M, BIKE_REAR_M, _pose);
    this.avatar.root.position.set(p.x, _pose.y, p.z);
    this.avatar.root.rotation.set(0, Math.atan2(dx, dz), 0);
    this.avatar.root.rotateX(-_pose.pitch);
    const speed = paused ? 0 : this.v;
    const pose = p.grade * dir > 7 && speed > 2 ? 'standing' : 'seated';
    this.avatar.update(dt, speed > 0.5 ? 86 : 0, speed, pose);
    this.v3?.update(dt, speed > 0.5 ? 86 : 0, speed, pose);
  }

  /** Bilan en fin de sortie : « Le meneur (200 W) termine 340 m devant toi ». */
  verdict(fr: boolean): string {
    const m = Math.round(Math.abs(this.gapM));
    const who = fr ? `meneur${this.weekly ? ' de la semaine' : ''} (${this.watts} W)` : tx`${this.weekly ? tx('weekly ') : ''}pacer (${this.watts} W)`;
    if (m < 20) return fr ? `Tu termines avec le ${who}` : tx`You finish with the ${who}`;
    const amount = m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', fr ? ',' : tx('.'))} km` : `${m} m`;
    if (this.gapM > 0) return fr ? `Le ${who} termine ${amount} devant toi` : tx`The ${who} finishes ${amount} ahead of you`;
    return fr ? `Tu termines ${amount} devant le ${who}` : tx`You finish ${amount} ahead of the ${who}`;
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.avatar.root);
  }
}
