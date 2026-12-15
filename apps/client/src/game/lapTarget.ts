/**
 * Cible de tour : un temps de tour contre lequel rouler sur une boucle, sans lancer de course. « Facile », « Soutenu »
 * et « Fort » sont des coureurs à puissance constante (fraction de la FTP du joueur) dont le tour est calculé en roulant
 * la boucle avec la même physique que le joueur ; « Mon record » est son meilleur tour enregistré (fantôme).
 * Volontairement discret : une ligne à chaque quart du tour, dorée quand on est devant, jamais de rouge ; au-delà d'une
 * minute de retard, plus rien n'est annoncé. (Idée reprise de Golden Hour Ride, MIT, Jamie Marsland.)
 */
import { tx } from '../i18n/index.ts';
import { steadyStateSpeed, type Environment, type RiderPhysicsParams } from '@allezrobert/physics';

export type LapTargetKind = 'off' | 'easy' | 'steady' | 'strong' | 'best';

/** Puissance des cibles à allure fixe, en fraction de la FTP. */
export const LAP_TARGET_FTP: Record<'easy' | 'steady' | 'strong', number> = { easy: 0.55, steady: 0.75, strong: 0.95 };

/** Pas des tables de temps (m). */
export const LAP_TABLE_STEP_M = 25;
/** Vitesse plafonnée en descente (m/s) : la cible freine comme un coureur prudent, elle ne dévale pas à 90 km/h. */
const MAX_SPEED_MS = 60 / 3.6;
/** Retard au-delà duquel la cible se tait (s). */
export const LAP_TARGET_SILENT_S = 60;

/**
 * Temps cumulé (s) tous les 25 m d'un tour à puissance constante, depuis la ligne (0 m). Vitesse d'équilibre sur chaque
 * pas, rapprochée de la précédente (inertie : 2 passes, la seconde part lancée).
 */
export function steadyLapTable(gradeAt: (d: number) => number, lengthM: number, watts: number, params: RiderPhysicsParams, env?: Readonly<Environment>): Float32Array {
  const n = Math.max(1, Math.ceil(lengthM / LAP_TABLE_STEP_M));
  const step = lengthM / n;
  const table = new Float32Array(n + 1);
  let v = 6;
  for (let pass = 0; pass < 2; pass++) {
    let t = 0;
    for (let i = 0; i < n; i++) {
      table[i] = t;
      const target = Math.min(MAX_SPEED_MS, Math.max(1, steadyStateSpeed(watts, gradeAt((i + 0.5) * step), params, env)));
      // L'élan : la vitesse rejoint l'équilibre en une centaine de mètres, pas d'un coup au pied de la bosse.
      v += (target - v) * Math.min(1, step / 100);
      t += step / v;
    }
    table[n] = t;
  }
  return table;
}

/** Table de temps tous les 25 m à partir d'un tour enregistré (distance parcourue à chaque seconde). */
export function recordedLapTable(dist: readonly number[], lapTimeS: number, lengthM: number): Float32Array {
  const n = Math.max(1, Math.ceil(lengthM / LAP_TABLE_STEP_M));
  const step = lengthM / n;
  const table = new Float32Array(n + 1);
  let k = 0;
  for (let i = 0; i <= n; i++) {
    const d = i * step;
    while (k < dist.length - 1 && (dist[k + 1] as number) < d) k++;
    const a = dist[k] ?? 0;
    const b = dist[k + 1];
    table[i] = b === undefined || b <= a ? Math.min(k, lapTimeS) : Math.min(lapTimeS, k + (d - a) / (b - a));
  }
  table[n] = lapTimeS;
  return table;
}

export interface LapTargetCall {
  /** Quart franchi (1 à 3), ou 4 à la ligne. */
  quarter: 1 | 2 | 3 | 4;
  /** Écart en secondes : négatif = en avance sur la cible. */
  deltaS: number;
}

/** Suit un tour contre une table de temps et annonce l'écart à chaque quart. */
export class LapTarget {
  private startT = 0;
  /** Position sur la boucle où ce tour a commencé (0 = la ligne). */
  private startD = 0;
  private said = 0;
  private live = false;

  constructor(
    readonly kind: Exclude<LapTargetKind, 'off'>,
    private readonly table: Float32Array,
    private readonly lengthM: number,
  ) {}

  /** Temps de tour de la cible (s). */
  get lapTimeS(): number {
    return this.table[this.table.length - 1] as number;
  }

  /** Temps de la cible entre la ligne et la position `d` de la boucle. */
  timeAt(d: number): number {
    const n = this.table.length - 1;
    const x = (Math.min(Math.max(d, 0), this.lengthM) / this.lengthM) * n;
    const i = Math.min(n - 1, Math.floor(x));
    const a = this.table[i] as number;
    return a + ((this.table[i + 1] as number) - a) * (x - i);
  }

  /** Début d'un tour, à la position `trackD` de la boucle (0 à la ligne ; ailleurs pour un départ déplacé). */
  begin(elapsedS: number, trackD: number): void {
    this.startT = elapsedS;
    this.startD = trackD;
    // Les quarts déjà derrière le départ ne sont pas annoncés.
    this.said = Math.floor((trackD / this.lengthM) * 4 + 1e-6);
    // « Mon record » part de la ligne : un tour entamé ailleurs ne se compare pas.
    this.live = this.kind !== 'best' || trackD < 1;
  }

  /** Écart en direct (s, négatif = en avance), ou null si ce tour ne se compare pas. */
  deltaAt(elapsedS: number, trackD: number): number | null {
    if (!this.live) return null;
    return elapsedS - this.startT - (this.timeAt(trackD) - this.timeAt(this.startD));
  }

  /** À appeler à chaque image : rend l'annonce du quart qui vient d'être franchi, sinon null. */
  update(elapsedS: number, trackD: number): LapTargetCall | null {
    if (!this.live) return null;
    const q = Math.floor((trackD / this.lengthM) * 4 + 1e-6);
    if (q <= this.said || q > 3) return null;
    this.said = q;
    // Pas d'annonce à moins de 200 m du départ du tour (départ déplacé juste avant un quart).
    if (trackD - this.startD < 200) return null;
    const deltaS = this.deltaAt(elapsedS, trackD) as number;
    return deltaS > LAP_TARGET_SILENT_S ? null : { quarter: q as 1 | 2 | 3, deltaS };
  }

  /** Ligne franchie : écart du tour terminé (null s'il ne se comparait pas), et le tour suivant commence. */
  lap(elapsedS: number): LapTargetCall | null {
    const d = this.live ? elapsedS - this.startT - (this.lapTimeS - this.timeAt(this.startD)) : null;
    this.begin(elapsedS, 0);
    return d === null || d > LAP_TARGET_SILENT_S ? null : { quarter: 4, deltaS: d };
  }
}

/** « 12 s d'avance », « 1:05 de retard ». */
export function lapTargetText(call: LapTargetCall, name: string, fr: boolean): string {
  const s = Math.round(Math.abs(call.deltaS));
  const amount = s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`;
  const where = call.quarter === 4 ? '' : fr ? `${['¼', '½', '¾'][call.quarter - 1]} du tour · ` : tx`${['¼', '½', '¾'][call.quarter - 1]} lap · `;
  if (s === 0) return `${where}${fr ? `à égalité avec ${name}` : tx`level with ${name}`}`;
  const ahead = call.deltaS < 0;
  return `${where}${amount} ${fr ? (ahead ? `d’avance sur ${name}` : `de retard sur ${name}`) : ahead ? tx`ahead of ${name}` : tx`behind ${name}`}`;
}

export function lapTargetName(kind: Exclude<LapTargetKind, 'off'>, fr: boolean): string {
  const names = fr ? { easy: 'Facile', steady: 'Soutenu', strong: 'Fort', best: 'ton record' } : { easy: tx('Easy'), steady: tx('Steady'), strong: tx('Strong'), best: tx('your best') };
  return names[kind];
}
