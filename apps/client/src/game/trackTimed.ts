/**
 * Épreuves de piste contre la montre : chronos (tour lancé, 500 m, kilomètre, heure) et poursuites (3 et 4 km).
 * Calcul pur, sans DOM ni Three.js (testé dans apps/client/test/trackTimed.test.ts).
 * - Tour lancé : deux tours d'élan, puis un tour chronométré.
 * - 500 m, kilomètre, heure et poursuites : départ arrêté, sur la ligne.
 * - Écarts relevés à chaque demi-tour ; l'heure se joue à la distance.
 * - Poursuite : deux adversaires partent à un demi-tour l'un de l'autre ; on gagne au temps, ou en rattrapant l'autre.
 */
import { stepRider, createRiderState, type Environment, type RiderPhysicsParams } from '@allezrobert/physics';

export type TimedKind = 'flyinglap' | 'tt500' | 'kilo' | 'hour';
export type PursuitKind = 'pursuit3' | 'pursuit4';
export type SoloKind = TimedKind | PursuitKind;

export const TIMED_KINDS: readonly TimedKind[] = ['flyinglap', 'tt500', 'kilo', 'hour'];
export const PURSUIT_KINDS: readonly PursuitKind[] = ['pursuit3', 'pursuit4'];

export interface SoloSpec {
  standing: boolean;
  /** Élan avant le chronomètre (m). */
  launchM: number;
  /** Distance chronométrée (m), ou durée (s) pour l'heure. */
  distM?: number;
  durationS?: number;
}

export function soloSpec(kind: SoloKind, lapM: number): SoloSpec {
  switch (kind) {
    case 'flyinglap': return { standing: false, launchM: 2 * lapM, distM: lapM };
    case 'tt500': return { standing: true, launchM: 0, distM: 500 };
    case 'kilo': return { standing: true, launchM: 0, distM: 1000 };
    case 'hour': return { standing: true, launchM: 0, durationS: 3600 };
    case 'pursuit3': return { standing: true, launchM: 0, distM: 3000 };
    case 'pursuit4': return { standing: true, launchM: 0, distM: 4000 };
  }
}

/** Passage d'un demi-tour : numéro (1, 2…), distance et temps depuis le départ du chronomètre. */
export interface Split {
  k: number;
  distM: number;
  t: number;
}

export type TimedEvent = { type: 'go' } | { type: 'split'; split: Split } | { type: 'bell' } | { type: 'done'; timeS: number; distM: number };

/** Suit un coureur contre la montre, à partir de sa distance depuis la ligne de départ. */
export class TimedRun {
  readonly splits: Split[] = [];
  /** Distance chronométrée à chaque seconde (pour le fantôme). */
  readonly table: number[] = [0];
  started = false;
  done = false;
  timeS = 0;
  distM = 0;
  private t0 = 0;
  private prevT = 0;
  private prevD = 0;
  private belled = false;

  constructor(readonly spec: SoloSpec, readonly lapM: number) {}

  /** Distance depuis la ligne de départ au dernier pas (m). */
  get position(): number {
    return this.prevD;
  }

  /** Chronomètre en cours (s). */
  clock(t: number): number {
    return this.done ? this.timeS : this.started ? t - this.t0 : 0;
  }

  /** @param t horloge (s) ; @param d distance depuis la ligne de départ (m) */
  update(t: number, d: number): TimedEvent[] {
    const out: TimedEvent[] = [];
    if (this.done) return out;
    const { launchM, distM, durationS } = this.spec;
    const at = (goal: number) => (d > this.prevD ? this.prevT + ((goal - this.prevD) / (d - this.prevD)) * (t - this.prevT) : t);
    if (!this.started && d >= launchM) {
      this.started = true;
      // Départ arrêté : le chronomètre part au coup de feu ; lancé : au passage exact de la ligne.
      this.t0 = this.spec.standing ? this.prevT : at(launchM);
      out.push({ type: 'go' });
    }
    if (this.started) {
      const half = this.lapM / 2;
      const end = distM ?? Infinity;
      for (;;) {
        const k = this.splits.length + 1;
        const goal = k * half;
        if (goal >= end - 1 || d < launchM + goal) break;
        const split = { k, distM: goal, t: at(launchM + goal) - this.t0 };
        if (durationS && split.t > durationS) break;
        this.splits.push(split);
        out.push({ type: 'split', split });
      }
      const clock = t - this.t0;
      while (this.table.length <= Math.floor(clock)) this.table.push(Math.max(this.table.at(-1) ?? 0, d - launchM));
      const left = distM !== undefined ? distM - (d - launchM) : Infinity;
      // Cloche : dernier tour des épreuves assez longues, dernière minute de l'heure.
      if (!this.belled && ((distM !== undefined && distM >= 1000 && left <= this.lapM) || (durationS !== undefined && clock >= durationS - 60))) {
        this.belled = true;
        out.push({ type: 'bell' });
      }
      if (distM !== undefined && d >= launchM + distM) {
        this.done = true;
        this.distM = distM;
        this.timeS = at(launchM + distM) - this.t0;
      } else if (durationS !== undefined && clock >= durationS) {
        this.done = true;
        this.timeS = durationS;
        const f = t > this.prevT ? (this.t0 + durationS - this.prevT) / (t - this.prevT) : 1;
        this.distM = this.prevD + (d - this.prevD) * f - launchM;
      }
      if (this.done) out.push({ type: 'done', timeS: this.timeS, distM: this.distM });
    }
    this.prevT = t;
    this.prevD = d;
    return out;
  }
}

/** Distance à l'instant t d'un tableau « une valeur par seconde » (interpolée ; au bout, il continue à la même allure). */
export function tableAt(table: readonly number[], t: number): number {
  if (t <= 0 || table.length < 2) return table[0] ?? 0;
  const n = table.length - 1;
  if (t >= n) return table[n]! + (table[n]! - table[n - 1]!) * (t - n);
  const i = Math.floor(t);
  // Interpolation cubique monotone (Hermite, pentes centrées) : pas d'à-coup de vitesse à chaque seconde.
  const a = table[i]!, b = table[i + 1]!;
  const before = i > 0 ? table[i - 1]! : a, after = table[i + 2] ?? b + (b - a);
  const d = b - a, f = t - i;
  const m0 = Math.max(0, Math.min(3 * d, (b - before) / (i > 0 ? 2 : 1) * (i > 0 ? 1 : 0))), m1 = Math.max(0, Math.min(3 * d, (after - a) / 2));
  const f2 = f * f, f3 = f2 * f;
  return a * (2 * f3 - 3 * f2 + 1) + m0 * (f3 - 2 * f2 + f) + b * (3 * f2 - 2 * f3) + m1 * (f3 - f2);
}

/** Temps (s) où un tableau atteint `distM`, ou null s'il n'y arrive pas. */
export function tableTimeAt(table: readonly number[], distM: number): number | null {
  for (let i = 1; i < table.length; i++) {
    const a = table[i - 1]!, b = table[i]!;
    if (b >= distM) return b > a ? i - 1 + (distM - a) / (b - a) : i;
  }
  return null;
}

/**
 * Course contre la montre d'une IA : départ arrêté en force, puis puissance `watts` tenue, dernier tour un peu plus
 * vif. Même physique que le joueur. Rend une distance par seconde, jusqu'à `distM` m (ou `maxS` s).
 */
export function simulateRun(watts: number, params: RiderPhysicsParams, distM: number, opt: { maxS?: number; env?: Readonly<Environment>; cdaFactor?: number; wobble?: () => number } = {}): number[] {
  const state = createRiderState();
  const out = [0];
  const dt = 0.1;
  let form = 1;
  for (let i = 1; i <= (opt.maxS ?? 3700) / dt; i++) {
    const t = i * dt;
    if (opt.wobble && i % 150 === 0) form = 1 + (opt.wobble() - 0.5) * 0.06;
    const surge = 1 + 1.1 * Math.exp(-t / 7);
    const last = distM - state.distM < 250 ? 1.08 : 1;
    stepRider(state, { watts: watts * surge * last * form, gradePercent: 0, params, env: opt.env, cdaFactor: opt.cdaFactor ?? 1 }, dt);
    if (i % 10 === 0) out.push(state.distM);
    if (state.distM > distM + 60) break;
  }
  return out;
}

/** État d'une poursuite : avance (m, positive si je mène), rattrapage. */
export interface PursuitState {
  leadM: number;
  /** Distance à gagner pour le rattraper (m). */
  toCatchM: number;
  caught: 'me' | 'rival' | null;
}

export function pursuitState(myM: number, rivalM: number, lapM: number): PursuitState {
  const leadM = myM - rivalM;
  const half = lapM / 2;
  return { leadM, toCatchM: Math.max(0, half - leadM), caught: leadM >= half - 1 ? 'me' : leadM <= -(half - 1) ? 'rival' : null };
}

/** « 1:02,4 » (ou « 32,41 » sous la minute, au centième). */
export function fmtClock(s: number, digits = 2, comma = true): string {
  const neg = s < 0;
  const k = 10 ** digits;
  const r = Math.round(Math.abs(s) * k) / k;
  const m = Math.floor(r / 60);
  const sec = (r - m * 60).toFixed(digits).padStart(m ? 3 + digits : 0, '0');
  const txt = m ? `${m}:${sec}` : sec;
  return `${neg ? '−' : ''}${comma ? txt.replace('.', ',') : txt}`;
}

export function fmtGap(s: number, comma = true): string {
  return `${s > 0 ? '+' : s < 0 ? '−' : '±'}${fmtClock(Math.abs(s), 2, comma)}`;
}
