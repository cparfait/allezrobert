/**
 * Meneur de la semaine : chaque lundi, un parcours et une allure mis en avant, les mêmes pour tous (même zone, même type
 * de vélo), tirés de la date, sans serveur. L'allure est une fraction de la FTP : le même effort pour chacun.
 * Les parcours passent à tour de rôle : aucun ne revient avant que tous soient passés. (Idée de TrainingPeaks Virtual.)
 */

/** Allures de la semaine (fraction de la FTP), de l'endurance au tempo soutenu. */
export const WEEK_PACES = [0.65, 0.75, 0.7, 0.8] as const;
/** Longueur des parcours retenus (m) : une sortie complète, sans y passer l'après-midi. */
const MIN_M = 4_000;
const MAX_M = 40_000;

export interface PacerWeek<R> {
  route: R;
  /** Allure, en fraction de la FTP. */
  pace: number;
  /** Choix à garder dans les réglages (`pacerWeek`) : il ne vaut que cette semaine, sur ce parcours. */
  key: string;
}

/** Numéro de la semaine en cours, à la date de l'ordinateur (change le lundi à minuit). */
export function weekNumber(date = new Date()): number {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
  // Le jour 0 (1er janvier 1970) était un jeudi.
  return Math.floor((day + 3) / 7);
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** Parcours et allure de la semaine, ou null si aucun parcours ne convient. `routes` : ceux du vélo équipé. */
export function pacerOfWeek<R extends { id: string; lengthM: number }>(world: string, routes: readonly R[], date = new Date()): PacerWeek<R> | null {
  const pool = routes.filter((r) => r.lengthM >= MIN_M && r.lengthM <= MAX_M).sort((a, b) => (a.id < b.id ? -1 : 1));
  if (!pool.length) return null;
  const week = weekNumber(date);
  // Pas premier avec le nombre de parcours : on passe par tous, sans suivre l'ordre alphabétique.
  let step = Math.max(1, Math.round(pool.length * 0.618));
  while (gcd(step, pool.length) !== 1) step++;
  const route = pool[(week * step) % pool.length]!;
  return { route, pace: weekPace(week), key: weekKey(world, route.id, date) };
}

function weekPace(week: number): number {
  return WEEK_PACES[week % WEEK_PACES.length]!;
}

function weekKey(world: string, routeId: string, date: Date): string {
  return `${weekNumber(date)}|${world}|${routeId}`;
}

/** Puissance du meneur à cette allure (W), arrondie à 5 W. */
export function paceWatts(pace: number, ftpWatts: number): number {
  return Math.max(50, Math.round((pace * ftpWatts) / 5) * 5);
}

/** Puissance du meneur de la semaine si le joueur l'a choisi pour ce parcours cette semaine, sinon 0. */
export function chosenWeekWatts(key: string | undefined, world: string, routeId: string, ftpWatts: number, date = new Date()): number {
  return key && key === weekKey(world, routeId, date) ? paceWatts(weekPace(weekNumber(date)), ftpWatts) : 0;
}
