/**
 * Plan d'entraînement suivi (idée reprise d'icTrainer) : quel plan, depuis quand, quelles séances sont faites.
 * Gardé dans le navigateur (comme les records de puissance) ; la logique du calendrier est dans
 * `@allezrobert/physics` (workout/plans.ts).
 */
import {
  TRAINING_PLANS,
  WORKOUT_LIBRARY,
  dayKey,
  markPlanWorkout,
  planToday,
  resolvePlan,
  riderType,
  startPlan,
  togglePlanSlot,
  type PlanProgress,
  type ResolvedSlot,
  type RiderTypeResult,
  type TodayInfo,
  type TrainingPlan,
} from '@allezrobert/physics';
import { readPowerRecords } from './stats.ts';

const KEY = 'ar.trainingPlan';

function read(): PlanProgress | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as PlanProgress;
    if (!p || typeof p.planId !== 'string' || typeof p.weekStart !== 'string' || !Array.isArray(p.done)) return null;
    return TRAINING_PLANS.some((x) => x.id === p.planId) ? p : null;
  } catch {
    return null;
  }
}

function write(p: PlanProgress | null): void {
  try {
    if (p) localStorage.setItem(KEY, JSON.stringify(p));
    else localStorage.removeItem(KEY);
  } catch {
    // Stockage indisponible (navigation privée) : le plan ne survit pas au rechargement.
  }
}

export interface ActivePlan {
  plan: TrainingPlan;
  progress: PlanProgress;
  slots: ResolvedSlot[];
  today: TodayInfo;
}

/** Plan suivi et séance du jour, ou null sans plan. `now` : pour les essais. */
export function activePlan(now = new Date()): ActivePlan | null {
  const progress = read();
  if (!progress) return null;
  const plan = TRAINING_PLANS.find((p) => p.id === progress.planId) as TrainingPlan;
  const slots = resolvePlan(plan, WORKOUT_LIBRARY);
  return { plan, progress, slots, today: planToday(progress, slots, plan.weeks, dayKey(now)) };
}

/** Lance un plan aujourd'hui (remplace celui en cours). */
export function beginPlan(planId: string, now = new Date()): void {
  if (!TRAINING_PLANS.some((p) => p.id === planId)) return;
  write(startPlan(planId, dayKey(now)));
}

export function stopPlan(): void {
  write(null);
}

/** Coche ou décoche une case (« semaine-jour ») à la main. */
export function togglePlanDay(key: string): void {
  const p = read();
  if (p) write(togglePlanSlot(p, key));
}

/**
 * Séance de la bibliothèque terminée : coche la case du plan qui la porte cette semaine. Renvoie vrai si une
 * case a été cochée (pour le dire au coureur).
 */
export function recordPlanWorkout(workoutId: string, now = new Date()): boolean {
  const a = activePlan(now);
  if (!a) return false;
  const next = markPlanWorkout(a.progress, a.slots, workoutId, dayKey(now));
  if (next === a.progress) return false;
  write(next);
  return true;
}

/** Type de coureur d'après les records de puissance enregistrés, le poids et la FTP. */
export function currentRiderType(massKg: number, ftpWatts: number): RiderTypeResult | null {
  return riderType({ records: readPowerRecords(), massKg, ftpWatts });
}
