/**
 * Échauffement avant une sortie (idée reprise d'icTrainer) : quelques minutes en mode ERG, la puissance montant
 * doucement de 50 à 75 % de la FTP, puis un court palier à 60 % ; ensuite la route reprend la main (mode
 * simulation). Les messages disent où on en est.
 */
import { tx } from '@allezrobert/shared';
import type { Workout, WorkoutStep } from './model.ts';

/** Durées proposées (minutes) ; 0 = pas d'échauffement. */
export const WARMUP_CHOICES = [0, 5, 10, 15] as const;
export type WarmupMinutes = (typeof WARMUP_CHOICES)[number];

/** Durée valide (minutes) ; toute autre valeur donne 0. */
export function warmupMinutesOf(v: unknown): WarmupMinutes {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return (WARMUP_CHOICES as readonly number[]).includes(n) ? (n as WarmupMinutes) : 0;
}

/** Séance d'échauffement de `minutes` minutes (au moins 1), messages en français ou en anglais. */
export function warmupWorkout(minutes: number, lang: 'fr' | 'en' = 'fr'): Workout {
  const total = Math.max(60, Math.round(minutes * 60));
  // Dernier quart en palier stable (au plus 2 min), le reste en rampe.
  const steadyS = Math.min(120, Math.round(total / 4));
  const rampS = total - steadyS;
  const fr = lang === 'fr';
  const ramp: WorkoutStep = {
    kind: 'warmup',
    mode: 'erg',
    durationS: rampS,
    powerStart: 0.5,
    powerEnd: 0.75,
    powerUnit: 'ftp',
    textEvents: [{ offsetS: 0, message: fr ? `Échauffement ${Math.round(total / 60)} min : la résistance monte doucement` : tx`${Math.round(total / 60)} min warm-up: the resistance rises gently`, durationS: 8 }],
  };
  const steady: WorkoutStep = {
    kind: 'steady',
    mode: 'erg',
    durationS: steadyS,
    powerStart: 0.6,
    powerEnd: 0.6,
    powerUnit: 'ftp',
    textEvents: [
      { offsetS: 0, message: fr ? 'Fin de l’échauffement, souffle un peu' : tx('End of the warm-up, ease off a little'), durationS: 6 },
      ...(steadyS > 20 ? [{ offsetS: steadyS - 15, message: fr ? 'Dans 15 s, la route reprend la main' : tx('In 15 s, the road takes over'), durationS: 8 }] : []),
    ],
  };
  return { name: fr ? 'Échauffement' : tx('Warm-up'), steps: [ramp, steady] };
}
