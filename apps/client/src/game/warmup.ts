/**
 * Échauffement avant la sortie (idée reprise d'icTrainer) : choisi sur l'écran « Prêt à rouler ? » (Non, 5, 10 ou
 * 15 min), gardé pour les sorties suivantes. Pendant l'échauffement, le home trainer impose une puissance douce
 * (ERG) tandis que le coureur roule déjà sur la route ; à la fin, la résistance suit de nouveau la pente.
 *
 * Seulement pour les sorties libres et le monde ouvert : une séance ou un test FTP a déjà son échauffement, et une
 * course, une sortie de groupe ou un chrono de montée ne peuvent pas attendre le coureur.
 */
import { warmupMinutesOf, warmupWorkout, type WarmupMinutes } from '@allezrobert/physics';
import type { RideMode } from '@allezrobert/shared';
import { WorkoutController } from './workout.ts';

const KEY = 'ar.warmup.minutes';

/** Durée d'échauffement choisie (minutes, 0 = aucun). */
export function warmupPref(): WarmupMinutes {
  try {
    return warmupMinutesOf(localStorage.getItem(KEY));
  } catch {
    return 0;
  }
}

export function setWarmupPref(minutes: number): void {
  try {
    localStorage.setItem(KEY, String(warmupMinutesOf(minutes)));
  } catch {
    // Stockage indisponible : le choix vaut pour cette sortie seulement (lu au départ).
  }
}

/** L'échauffement a-t-il sa place dans ce mode de sortie ? */
export function warmupEligible(mode: RideMode, joining = false): boolean {
  return !joining && (mode === 'free' || mode === 'open');
}

/** Contrôleur de l'échauffement (même mécanique qu'une séance), ou null pour 0 min. */
export function createWarmup(minutes: number, ftpWatts: number, lang: 'fr' | 'en'): WorkoutController | null {
  const m = warmupMinutesOf(minutes);
  if (!m) return null;
  const w = warmupWorkout(m, lang);
  return new WorkoutController('file', ftpWatts, { name: 'warmup.json', content: JSON.stringify(w) });
}
