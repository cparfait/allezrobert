import type * as THREE from 'three/webgpu';
import { DEFAULT_LOOK, type RouteTrack } from '@allezrobert/shared';
import { rng } from '../engine/noise.ts';
import type { Peloton, PelotonRider } from './peloton.ts';
import { castRider, TrackFigure } from './trackFigure.ts';
import type { TrackHold } from './trackGame.ts';
import { TRACK_LANES } from './trackLanes.ts';

/** Allure de récupération en haut de la piste, en part de celle de la course (bornée, m/s) : un relais dure ~3 tours. */
export const REST_SHARE = 0.68;
const REST_MIN_MS = 5.2;
const REST_MAX_MS = 9.5;
/** Le relais peut être demandé à cette distance de son équipier (m) : élan plus fort. */
export const SLING_WINDOW_M = 45;

/**
 * Qui court et qui récupère dans une équipe, et quand ils se retrouvent. Calcul pur (test/madison.test.ts). Le coureur en
 * course tourne vite en bas, l'autre doucement en haut : il lui reprend un tour au bout de ~3 tours, et c'est l'échange.
 */
export function toMeetM(racingM: number, restingM: number, lapM: number): number {
  return Math.max(0, lapM - (racingM - restingM));
}

interface Foe {
  fig: TrackFigure;
  name: string;
  d: number;
  v: number;
}

export interface MadisonDeps {
  scene: THREE.Scene;
  track: RouteTrack;
  peloton: Peloton;
  startD: number;
  lane: (m: number) => void;
}

/**
 * L'américaine autour du joueur : son équipier est un coureur du groupe, les autres équipes ont leur second coureur
 * dessiné en haut de la piste. Les distances des IA sont rabattues d'un tour à chaque retour du joueur en course (il
 * roule moins qu'elles) ; `offsetM` garde la distance réelle de course de son équipe.
 */
export class Madison {
  readonly partner: PelotonRider;
  racing: 'me' | 'partner' = 'me';
  offsetM = 0;
  onExchange?: (who: 'me' | 'partner', good: boolean) => void;
  private readonly foes = new Map<string, Foe>();
  private readonly lapM: number;
  private myD: number;
  private pressed = false;
  private glideM = 0;
  private glideV = 0;
  private boost = 0;
  /** Allure de la course, lissée (m/s), et celle de la récupération qui en découle. */
  private raceMs = 9;
  private restMs = 9 * REST_SHARE;

  constructor(private readonly d: MadisonDeps) {
    const { peloton, track, scene, startD } = d;
    this.lapM = track.length;
    this.myD = startD;
    this.partner = peloton.riders[0]!;
    const random = rng(Math.floor(Math.random() * 1e6));
    // L'équipier récupère d'abord : il part un demi-tour derrière (rangé un tour plus bas, voir `park`).
    this.partner.state.distM = startD - this.lapM * 1.45;
    for (const [i, r] of peloton.riders.slice(1).entries()) {
      const cast = castRider(Math.floor(random() * 900) + i, r.color, '#f4f4f4');
      const fig = new TrackFigure(scene, track, { ...DEFAULT_LOOK, ...cast.look }, { lateral: TRACK_LANES.top });
      this.foes.set(r.id, { fig, name: cast.name, d: startD - this.lapM * (0.25 + random() * 0.6), v: this.restMs });
    }
  }

  mateName(id: string): string {
    return this.foes.get(id)?.name ?? '';
  }

  /** Distance de course d'une IA, ou de mon équipe (celui qui court), depuis le départ (m). */
  distOf(r: PelotonRider): number {
    return r.state.distM - this.d.startD + this.offsetM;
  }

  get teamM(): number {
    return (this.racing === 'me' ? this.myD : this.partner.state.distM) - this.d.startD + this.offsetM;
  }

  /** Distance avant de retrouver son équipier (m). */
  get meetM(): number {
    return this.racing === 'me' ? toMeetM(this.myD, this.partner.state.distM + this.lapM, this.lapM) : toMeetM(this.partner.state.distM, this.myD, this.lapM);
  }

  /** Relais demandé : vrai s'il sera donné avec élan au prochain contact. */
  press(): boolean {
    if (this.meetM > SLING_WINDOW_M) return false;
    this.pressed = true;
    return true;
  }

  /** Après `peloton.update`. Rend la retenue ou l'élan du joueur. */
  update(dt: number, myDistM: number, mySpeedMs: number, finished: boolean): TrackHold | null {
    const { peloton } = this.d;
    const L = this.lapM;
    this.myD = myDistM;
    const p = this.partner;
    let sum = this.racing === 'me' ? mySpeedMs : p.state.speedMs;
    for (const r of peloton.riders) if (r !== p) sum += r.state.speedMs;
    this.raceMs += (sum / peloton.riders.length - this.raceMs) * Math.min(1, dt / 8);
    this.restMs = Math.max(REST_MIN_MS, Math.min(REST_MAX_MS, this.raceMs * REST_SHARE));
    for (const r of peloton.riders) {
      const f = this.foes.get(r.id);
      if (!f) continue;
      f.v += Math.max(-1.3 * dt, Math.min(1.3 * dt, this.restMs - f.v));
      f.d += f.v * dt;
      if (!finished && r.state.distM - f.d >= L) {
        // Échange : énergie refaite, petit élan ; l'autre remonte récupérer.
        f.d = r.state.distM;
        f.v = r.state.speedMs;
        f.fig.lateral = r.lateral;
        r.ai.wPrime.reset();
        r.state.speedMs += 0.7;
      }
      f.fig.place(dt, f.d, f.v, TRACK_LANES.top);
    }
    let hold: TrackHold | null = null;
    if (this.racing === 'me') {
      this.park(dt, p);
      if (!finished && this.meetM <= 0.5) this.toPartner(mySpeedMs);
      else if (this.boost > 0) {
        hold = { maxDistM: Infinity, speedMs: Infinity, boostMs: this.boost };
        this.boost = 0;
      }
    } else if (!finished && this.meetM <= 0.5) this.toMe();
    if (this.racing === 'partner') {
      this.glideV = Math.max(this.restMs, this.glideV - 1.1 * dt);
      this.glideM = Math.min(this.glideM + this.glideV * dt, myDistM + this.glideV * dt + 0.5);
      hold = { maxDistM: this.glideM, speedMs: this.glideV, boostMs: this.glideV };
    }
    peloton.trackPlayerShiftM = this.racing === 'partner' ? L : 0;
    return hold;
  }

  /**
   * Équipier au repos : il tourne en haut, rangé un tour plus bas que sa place (même endroit sur l'anneau) pour que
   * personne dans le groupe ne le prenne pour une roue à suivre.
   */
  private restV = 9 * REST_SHARE;
  private restD: number | null = null;
  private park(dt: number, p: PelotonRider): void {
    this.restD ??= p.state.distM;
    this.restV += Math.max(-1.3 * dt, Math.min(1.3 * dt, this.restMs - this.restV));
    this.restD += this.restV * dt;
    p.state.distM = this.restD;
    p.state.speedMs = this.restV;
    p.lateral += Math.max(-1.6 * dt, Math.min(1.6 * dt, TRACK_LANES.top - p.lateral));
  }

  private toPartner(mySpeedMs: number): void {
    const p = this.partner;
    const good = this.pressed;
    p.state.distM = this.myD + 0.6;
    p.state.speedMs = mySpeedMs + (good ? 1.4 : 0.5);
    p.lateral = 1;
    p.ai.wPrime.reset();
    this.pressed = false;
    this.restD = null;
    this.racing = 'partner';
    this.glideM = this.myD;
    this.glideV = mySpeedMs;
    this.d.lane(TRACK_LANES.top);
    this.onExchange?.('partner', good);
  }

  private toMe(): void {
    const p = this.partner;
    const good = this.pressed;
    const L = this.lapM;
    for (const r of this.d.peloton.riders) r.state.distM -= L;
    for (const f of this.foes.values()) f.d -= L;
    this.offsetM += L;
    this.boost = p.state.speedMs + (good ? 1.4 : 0.4);
    this.restD = p.state.distM - L;
    this.restV = p.state.speedMs;
    this.pressed = false;
    this.racing = 'me';
    this.d.lane(TRACK_LANES.red);
    this.onExchange?.('me', good);
  }

  dispose(): void {
    for (const f of this.foes.values()) f.fig.dispose();
    this.d.peloton.trackPlayerShiftM = 0;
  }
}
