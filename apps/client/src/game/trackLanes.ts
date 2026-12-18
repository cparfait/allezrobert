/**
 * Vélodrome : se placer sur la largeur de la piste depuis le compagnon (page Piste). Les places visées suivent les lignes
 * peintes de la Verrière (world/lands/verriere.ts, décalage latéral = distance au tracé, positive vers le haut du
 * virage) : à la corde au-dessus de la ligne noire, sur la ligne rouge des sprinteurs, au-dessus de la ligne bleue des
 * stayers, en haut du virage. Le relais monte en haut puis redescend tout seul sur la ligne rouge.
 */
import type { PairTrack, PairTrackLane } from '@allezrobert/shared';

export const TRACK_LANES = { black: -2.65, red: -2.05, blue: -0.45, top: 2.6 } as const;
export type TrackLine = keyof typeof TRACK_LANES;
const ORDER: readonly TrackLine[] = ['black', 'red', 'blue', 'top'];
/** Durée passée en haut pendant un relais avant de redescendre (s). */
export const SWING_S = 4.5;

/** Ligne la plus proche d'une place sur la largeur (m). */
export function nearestLine(m: number): TrackLine {
  let best: TrackLine = 'black';
  for (const l of ORDER) if (Math.abs(TRACK_LANES[l] - m) < Math.abs(TRACK_LANES[best] - m)) best = l;
  return best;
}

/** Place visée après un ordre : une ligne, ou un cran au-dessus / au-dessous de la ligne la plus proche de la consigne. */
export function laneTarget(lane: Exclude<PairTrackLane, 'swing'>, intent: number): number {
  if (lane !== 'up' && lane !== 'down') return TRACK_LANES[lane];
  const i = ORDER.indexOf(nearestLine(intent));
  return TRACK_LANES[ORDER[Math.min(ORDER.length - 1, Math.max(0, i + (lane === 'up' ? 1 : -1)))]!];
}

/** 0 à la corde, 1 en haut du virage. */
export function lanePos(m: number): number {
  return Math.min(1, Math.max(0, (m - TRACK_LANES.black) / (TRACK_LANES.top - TRACK_LANES.black)));
}

export interface LaneRide {
  laneIntent: number;
  setLaneIntent(m: number): void;
}

export class TrackLanes {
  private swingS = 0;
  constructor(private readonly ride: LaneRide) {}

  command(lane: PairTrackLane): void {
    if (lane === 'swing') {
      this.swingS = SWING_S;
      this.ride.setLaneIntent(TRACK_LANES.top);
      return;
    }
    this.swingS = 0;
    this.ride.setLaneIntent(laneTarget(lane, this.ride.laneIntent));
  }

  update(dt: number): void {
    if (this.swingS <= 0) return;
    this.swingS -= dt;
    if (this.swingS <= 0) this.ride.setLaneIntent(TRACK_LANES.red);
  }

  state(lateral: number): Omit<PairTrack, 'event'> {
    return { pos: Math.round(lanePos(lateral) * 100) / 100, lane: nearestLine(this.ride.laneIntent), ...(this.swingS > 0 ? { swing: true } : {}) };
  }
}
