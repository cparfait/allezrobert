/**
 * Essai de l'overlay sans sortie (bouton « Tester » des Réglages) : une séance de la bibliothèque jouée en accéléré,
 * avec une puissance, une FC et une cadence simulées, pour voir l'affichage avant de rouler.
 */
import { tx } from '../i18n/index.ts';
import { WORKOUT_LIBRARY } from '@allezrobert/physics';
import { WorkoutController } from '../game/workout.ts';
import { overlayWorkout, powerTrace, workoutRows, type OverlayLang, type OverlayProfile, type OverlayState } from './overlayModel.ts';

/** Secondes de séance par seconde réelle : on voit défiler les étapes. */
const SPEED = 12;

export interface OverlayDemo {
  state(): OverlayState;
  profile(): OverlayProfile;
}

export function overlayDemo(lang: OverlayLang, ftp = 250, hidden: string[] = [], now: () => number = () => performance.now()): OverlayDemo {
  const preset = WORKOUT_LIBRARY.find((w) => w.build().steps.some((s) => s.kind === 'intervalOn')) ?? WORKOUT_LIBRARY[0]!;
  const ctl = new WorkoutController('library', ftp, undefined, preset.id, 1);
  const t0 = now();
  const samples: number[] = [];
  const title = `${lang === 'fr' ? 'Essai' : tx('Test')} · ${ctl.workout.name}`;
  const at = (): number => ((now() - t0) / 1000) * SPEED;
  // Puissance simulée : la cible, avec une petite houle (un peu sous la cible de temps en temps).
  const watts = (t: number, target: number | null): number => Math.max(0, Math.round((target ?? ftp * 0.6) + 9 * Math.sin(t / 7) - 6 * Math.sin(t / 23)));
  return {
    state(): OverlayState {
      const t = at() % ctl.durationS;
      ctl.update(t, 0);
      const target = ctl.position.targetWatts;
      const w = watts(t, target);
      // Une valeur par seconde de séance (trace de puissance réelle sous le graphique).
      if (t < samples.length) samples.length = 0;
      while (samples.length < Math.floor(t)) samples.push(watts(samples.length, ctl.runner.at(samples.length).targetWatts));
      return {
        phase: 'ride',
        lang,
        title,
        watts: w,
        hr: Math.round(105 + 55 * Math.min(1, w / ftp) + 4 * Math.sin(t / 11)),
        cadence: Math.round(88 + 4 * Math.sin(t / 5)),
        speedKmh: 22 + 12 * Math.min(1.3, w / ftp),
        elapsedS: t,
        distM: t * 8.5,
        ftp,
        workout: overlayWorkout({ name: ctl.workout.name, steps: ctl.workout.steps, position: ctl.position, durationS: ctl.durationS, ftp, intensity: 1 }, lang),
        route: null,
        hidden,
      };
    },
    profile(): OverlayProfile {
      return { key: title, workout: workoutRows(ctl.profile(ftp), ctl.workout.steps), trace: powerTrace(samples, 5), traceStepS: 5 };
    },
  };
}
