/**
 * Type de coureur d'après les records de puissance (idée reprise d'icTrainer, qui demande les puissances tenues
 * 5 s, 1 min, 5 min et 20 min pour mieux doser les séances qu'avec la seule FTP).
 *
 * Chaque durée est rapportée au poids (W/kg) puis placée entre un niveau « débutant » et un niveau « élite »
 * (bornes du tableau de profil de puissance de Coggan, hommes ; 20 min = FTP / 0,95). La durée la mieux placée
 * donne le type : 5 s sprinteur, 1 min puncheur, 5 min grimpeur, 20 min rouleur. Si les quatre scores sont
 * proches, le coureur est « complet ». La durée la moins bien placée donne le point à travailler.
 */
import type { WorkoutType } from './workout/library.ts';

export type RiderTypeId = 'sprinteur' | 'puncheur' | 'grimpeur' | 'rouleur' | 'complet';

/** Durées du profil (s). */
export const RIDER_TYPE_DURATIONS = [5, 60, 300, 1200] as const;
export type RiderTypeDuration = (typeof RIDER_TYPE_DURATIONS)[number];

/** Bornes W/kg par durée : [débutant, élite]. */
export const RIDER_TYPE_WKG: Record<RiderTypeDuration, readonly [number, number]> = {
  5: [10.17, 25.18],
  60: [5.64, 11.5],
  300: [2.33, 7.6],
  1200: [1.96, 6.74],
};

/** Écart des scores sous lequel le coureur est dit complet. */
export const RIDER_TYPE_FLAT_SPREAD = 0.1;

const DOMINANT: Record<RiderTypeDuration, Exclude<RiderTypeId, 'complet'>> = { 5: 'sprinteur', 60: 'puncheur', 300: 'grimpeur', 1200: 'rouleur' };

/** Famille de séances qui travaille chaque durée. */
const FOCUS: Record<RiderTypeDuration, WorkoutType> = { 5: 'anaerobic', 60: 'anaerobic', 300: 'vo2max', 1200: 'threshold' };

export const RIDER_TYPE_LABELS: Record<RiderTypeId, { fr: string; en: string }> = {
  sprinteur: { fr: 'Sprinteur', en: 'Sprinter' },
  puncheur: { fr: 'Puncheur', en: 'Puncheur' },
  grimpeur: { fr: 'Grimpeur', en: 'Climber' },
  rouleur: { fr: 'Rouleur', en: 'Time trialist' },
  complet: { fr: 'Complet', en: 'All-rounder' },
};

export const RIDER_TYPE_HINTS: Record<RiderTypeId, { fr: string; en: string }> = {
  sprinteur: { fr: 'Ta force : les efforts très courts. Les arrivées groupées sont pour toi.', en: 'Your strength: very short efforts. Bunch finishes suit you.' },
  puncheur: { fr: 'Ta force : les efforts d’une minute. Les côtes courtes et raides sont pour toi.', en: 'Your strength: one-minute efforts. Short, steep climbs suit you.' },
  grimpeur: { fr: 'Ta force : les efforts de quelques minutes. Les montées et les cols sont pour toi.', en: 'Your strength: efforts of a few minutes. Climbs and passes suit you.' },
  rouleur: { fr: 'Ta force : les longs efforts réguliers. Le plat, le vent et les chronos sont pour toi.', en: 'Your strength: long steady efforts. Flat roads, wind and time trials suit you.' },
  complet: { fr: 'Aucun point faible marqué : tu passes partout.', en: 'No marked weakness: you can ride anywhere.' },
};

export interface RiderTypeInput {
  /** Records de puissance (durée en s → W). */
  records: Readonly<Record<number, number>>;
  massKg: number;
  /** FTP réglée : sert pour les 20 min quand ce record manque (FTP / 0,95). */
  ftpWatts?: number;
}

export interface RiderTypeScore {
  durationS: RiderTypeDuration;
  watts: number;
  wkg: number;
  /** Place entre débutant (0) et élite (1). */
  score: number;
  /** Valeur tirée de la FTP faute de record. */
  fromFtp: boolean;
}

export interface RiderTypeResult {
  type: RiderTypeId;
  scores: RiderTypeScore[];
  /** Durée la mieux placée et la moins bien placée. */
  strongest: RiderTypeDuration;
  weakest: RiderTypeDuration;
  /** Famille de séances pour travailler le point faible. */
  focus: WorkoutType;
  /** Durées sans record (au plus une, sinon pas de résultat). */
  missing: RiderTypeDuration[];
}

/** Type de coureur, ou null s'il manque plus d'une des quatre durées (ou poids invalide). */
export function riderType(input: RiderTypeInput): RiderTypeResult | null {
  const mass = input.massKg;
  if (!(mass > 20)) return null;
  const scores: RiderTypeScore[] = [];
  const missing: RiderTypeDuration[] = [];
  for (const d of RIDER_TYPE_DURATIONS) {
    let watts = input.records[d];
    let fromFtp = false;
    if (!(watts !== undefined && watts > 0) && d === 1200 && input.ftpWatts && input.ftpWatts > 0) {
      watts = input.ftpWatts / 0.95;
      fromFtp = true;
    }
    if (!(watts !== undefined && watts > 0)) {
      missing.push(d);
      continue;
    }
    const wkg = watts / mass;
    const [lo, hi] = RIDER_TYPE_WKG[d];
    scores.push({ durationS: d, watts: Math.round(watts), wkg: Math.round(wkg * 100) / 100, score: Math.min(1, Math.max(0, (wkg - lo) / (hi - lo))), fromFtp });
  }
  if (missing.length > 1 || scores.length < 3) return null;
  let strong = scores[0] as RiderTypeScore;
  let weak = scores[0] as RiderTypeScore;
  for (const s of scores) {
    if (s.score > strong.score) strong = s;
    if (s.score < weak.score) weak = s;
  }
  const type: RiderTypeId = strong.score - weak.score < RIDER_TYPE_FLAT_SPREAD ? 'complet' : DOMINANT[strong.durationS];
  return { type, scores, strongest: strong.durationS, weakest: weak.durationS, focus: FOCUS[weak.durationS], missing };
}
