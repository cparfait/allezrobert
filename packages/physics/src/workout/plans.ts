/**
 * Plans d'entraînement et séance du jour (idée reprise d'icTrainer) : un plan range des séances de la
 * bibliothèque sur un calendrier de quelques semaines ; chaque jour, l'accueil des séances propose celle
 * qui est prévue, cochée « faite » une fois roulée.
 *
 * Un plan ne nomme pas les séances : il demande une famille et une durée, et la séance la plus proche de la
 * bibliothèque est choisie (variée d'une semaine à l'autre). La bibliothèque peut ainsi évoluer sans casser
 * les plans. Les dates sont des jours locaux « AAAA-MM-JJ » ; le lundi est le jour 0.
 */
import { workoutDuration } from './model.ts';
import { addDays } from '../training-load.ts';
import type { LibraryWorkout, WorkoutType } from './library.ts';

export interface PlanSlot {
  /** Semaine (0 = première). */
  week: number;
  /** Jour de la semaine, 0 = lundi … 6 = dimanche. */
  weekday: number;
  type: WorkoutType;
  minutes: number;
}

export interface TrainingPlan {
  id: string;
  name: { fr: string; en: string };
  description: { fr: string; en: string };
  weeks: number;
  slots: PlanSlot[];
  /** Famille travaillée en priorité : le plan est proposé à qui a ce point faible. */
  focus: WorkoutType | null;
}

/** Semaine type : [jour, famille, minutes] ; `light` : semaine allégée (durées × 0,7, plus d'intensité haute). */
type WeekTemplate = Array<[number, WorkoutType, number]>;

function build(weeks: WeekTemplate[]): PlanSlot[] {
  return weeks.flatMap((w, week) => w.map(([weekday, type, minutes]) => ({ week, weekday, type, minutes })));
}

const MAR = 1;
const JEU = 3;
const SAM = 5;
const DIM = 6;

export const TRAINING_PLANS: TrainingPlan[] = [
  {
    id: 'reprise',
    name: { fr: 'Reprise en douceur', en: 'Easy comeback' },
    description: {
      fr: '4 semaines, 3 séances par semaine : de l’endurance surtout, un peu de tempo. Pour reprendre après une coupure.',
      en: '4 weeks, 3 sessions a week: mostly endurance, a little tempo. To get back after a break.',
    },
    weeks: 4,
    focus: null,
    slots: build([
      [[MAR, 'endurance', 45], [JEU, 'recovery', 30], [SAM, 'endurance', 60]],
      [[MAR, 'endurance', 45], [JEU, 'tempo', 45], [SAM, 'endurance', 75]],
      [[MAR, 'tempo', 60], [JEU, 'endurance', 45], [SAM, 'endurance', 90]],
      [[MAR, 'recovery', 30], [JEU, 'tempo', 45], [SAM, 'endurance', 60]],
    ]),
  },
  {
    id: 'ftp',
    name: { fr: 'Monter sa FTP', en: 'Raise your FTP' },
    description: {
      fr: '6 semaines, 4 séances par semaine : sweet spot et seuil, une sortie longue, une semaine allégée au milieu.',
      en: '6 weeks, 4 sessions a week: sweet spot and threshold, one long ride, a lighter week in the middle.',
    },
    weeks: 6,
    focus: 'threshold',
    slots: build([
      [[MAR, 'sweetspot', 60], [JEU, 'endurance', 45], [SAM, 'endurance', 90], [DIM, 'recovery', 30]],
      [[MAR, 'sweetspot', 60], [JEU, 'threshold', 60], [SAM, 'endurance', 90], [DIM, 'recovery', 30]],
      [[MAR, 'threshold', 60], [JEU, 'sweetspot', 75], [SAM, 'endurance', 105], [DIM, 'recovery', 30]],
      [[MAR, 'endurance', 45], [JEU, 'tempo', 45], [SAM, 'endurance', 60]],
      [[MAR, 'threshold', 75], [JEU, 'sweetspot', 60], [SAM, 'endurance', 120], [DIM, 'recovery', 30]],
      [[MAR, 'threshold', 60], [JEU, 'vo2max', 60], [SAM, 'endurance', 90], [DIM, 'recovery', 30]],
    ]),
  },
  {
    id: 'grimpeur',
    name: { fr: 'Mieux grimper', en: 'Climb better' },
    description: {
      fr: '6 semaines, 4 séances par semaine : efforts de 3 à 8 minutes (VO2max) et seuil, pour tenir dans les cols.',
      en: '6 weeks, 4 sessions a week: 3 to 8-minute efforts (VO2max) and threshold, to hold on in the climbs.',
    },
    weeks: 6,
    focus: 'vo2max',
    slots: build([
      [[MAR, 'vo2max', 60], [JEU, 'endurance', 45], [SAM, 'threshold', 60], [DIM, 'endurance', 75]],
      [[MAR, 'vo2max', 60], [JEU, 'sweetspot', 60], [SAM, 'endurance', 90], [DIM, 'recovery', 30]],
      [[MAR, 'vo2max', 75], [JEU, 'threshold', 60], [SAM, 'endurance', 105], [DIM, 'recovery', 30]],
      [[MAR, 'endurance', 45], [JEU, 'tempo', 45], [SAM, 'endurance', 60]],
      [[MAR, 'vo2max', 75], [JEU, 'threshold', 75], [SAM, 'endurance', 120], [DIM, 'recovery', 30]],
      [[MAR, 'vo2max', 60], [JEU, 'threshold', 60], [SAM, 'endurance', 90], [DIM, 'recovery', 30]],
    ]),
  },
  {
    id: 'explosif',
    name: { fr: 'Gagner en punch', en: 'Build your punch' },
    description: {
      fr: '4 semaines, 4 séances par semaine : sprints et efforts d’une minute, avec de l’endurance pour récupérer.',
      en: '4 weeks, 4 sessions a week: sprints and one-minute efforts, with endurance to recover.',
    },
    weeks: 4,
    focus: 'anaerobic',
    slots: build([
      [[MAR, 'anaerobic', 60], [JEU, 'endurance', 45], [SAM, 'vo2max', 60], [DIM, 'endurance', 75]],
      [[MAR, 'anaerobic', 60], [JEU, 'tempo', 45], [SAM, 'vo2max', 60], [DIM, 'endurance', 90]],
      [[MAR, 'anaerobic', 75], [JEU, 'endurance', 45], [SAM, 'vo2max', 75], [DIM, 'endurance', 90]],
      [[MAR, 'recovery', 30], [JEU, 'anaerobic', 45], [SAM, 'endurance', 60]],
    ]),
  },
];

/** Durée d'une séance de la bibliothèque (minutes), mise en cache. */
const minutesCache = new WeakMap<LibraryWorkout, number>();
function minutesOf(w: LibraryWorkout): number {
  let m = minutesCache.get(w);
  if (m === undefined) {
    m = workoutDuration(w.build()) / 60;
    minutesCache.set(w, m);
  }
  return m;
}

/**
 * Séance de la bibliothèque pour une case du plan : de la famille demandée, parmi les trois plus proches de la
 * durée voulue, tournant avec `variant` pour varier d'une semaine à l'autre. Famille absente : la plus proche
 * en durée, toutes familles confondues.
 */
export function pickPlanWorkout(library: readonly LibraryWorkout[], type: WorkoutType, minutes: number, variant = 0): LibraryWorkout | undefined {
  const pool = library.filter((w) => w.type === type);
  const from = pool.length ? pool : [...library];
  const ranked = from
    .map((w) => ({ w, d: Math.abs(minutesOf(w) - minutes) }))
    .sort((a, b) => a.d - b.d || a.w.id.localeCompare(b.w.id));
  if (!ranked.length) return undefined;
  // Seulement les séances à moins de 10 min (ou la plus proche) : varier sans trahir la durée prévue.
  const near = ranked.filter((r, i) => i === 0 || r.d <= ranked[0]!.d + 10).slice(0, 3);
  return near[((variant % near.length) + near.length) % near.length]!.w;
}

export interface ResolvedSlot extends PlanSlot {
  workoutId: string;
}

/** Cases du plan avec la séance choisie pour chacune. */
export function resolvePlan(plan: TrainingPlan, library: readonly LibraryWorkout[]): ResolvedSlot[] {
  const seen = new Map<string, number>();
  const out: ResolvedSlot[] = [];
  for (const s of plan.slots) {
    const key = `${s.type}:${s.minutes}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    const w = pickPlanWorkout(library, s.type, s.minutes, n);
    if (w) out.push({ ...s, workoutId: w.id });
  }
  return out;
}

// --- Calendrier ----------------------------------------------------------------------------------

/** « AAAA-MM-JJ » du jour local d'une date. */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Jours entiers entre deux clés de jour (b − a), indépendant des changements d'heure. */
export function daysBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number) as [number, number, number];
  const [yb, mb, db] = b.split('-').map(Number) as [number, number, number];
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}

/** Jour de la semaine d'une clé, 0 = lundi. */
export function weekdayOf(key: string): number {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** Plan suivi : le lundi de la première semaine, les cases faites (« semaine-jour ») et le jour du départ. */
export interface PlanProgress {
  planId: string;
  /** Lundi de la semaine 0. */
  weekStart: string;
  /** Jour où le plan a été lancé : les cases d'avant ne sont ni à faire ni manquées. */
  startedOn: string;
  done: string[];
}

export const slotKey = (s: Pick<PlanSlot, 'week' | 'weekday'>) => `${s.week}-${s.weekday}`;

/** Date (clé de jour) d'une case. */
export function slotDate(p: Pick<PlanProgress, 'weekStart'>, s: Pick<PlanSlot, 'week' | 'weekday'>): string {
  return addDays(p.weekStart, s.week * 7 + s.weekday);
}

/** Lance un plan aujourd'hui : la semaine 0 est la semaine en cours. */
export function startPlan(planId: string, today: string): PlanProgress {
  return { planId, weekStart: addDays(today, -weekdayOf(today)), startedOn: today, done: [] };
}

export type DayStatus = 'done' | 'todo' | 'missed' | 'skipped' | 'future';

/** État d'une case à une date : faite, à faire aujourd'hui, manquée, avant le départ du plan, ou à venir. */
export function slotStatus(p: PlanProgress, s: PlanSlot, today: string): DayStatus {
  if (p.done.includes(slotKey(s))) return 'done';
  const date = slotDate(p, s);
  if (daysBetween(date, p.startedOn) > 0) return 'skipped';
  const dd = daysBetween(today, date);
  return dd === 0 ? 'todo' : dd < 0 ? 'missed' : 'future';
}

export interface TodayInfo {
  /** Semaine en cours (0…), ou `weeks` quand le plan est fini. */
  week: number;
  finished: boolean;
  /** Case prévue aujourd'hui (faite ou non), sinon null : jour de repos. */
  today: ResolvedSlot | null;
  todayDone: boolean;
  /** Prochaine case à faire après aujourd'hui. */
  next: (ResolvedSlot & { date: string }) | null;
  /** Cases de la semaine en cours, avec leur état. */
  weekSlots: Array<ResolvedSlot & { status: DayStatus; date: string }>;
  /** Cases faites / cases dues jusqu'ici (hors cases d'avant le départ). */
  doneCount: number;
  dueCount: number;
}

/** Séance du jour et semaine en cours d'un plan suivi. */
export function planToday(p: PlanProgress, slots: readonly ResolvedSlot[], weeks: number, today: string): TodayInfo {
  const since = daysBetween(p.weekStart, today);
  const week = Math.max(0, Math.floor(since / 7));
  const finished = week >= weeks;
  const todaySlot = slots.find((s) => slotDate(p, s) === today) ?? null;
  const next =
    slots
      .filter((s) => daysBetween(today, slotDate(p, s)) > 0 && !p.done.includes(slotKey(s)))
      .map((s) => ({ ...s, date: slotDate(p, s) }))
      .sort((a, b) => daysBetween(b.date, a.date))[0] ?? null;
  const weekSlots = slots.filter((s) => s.week === Math.min(week, weeks - 1)).map((s) => ({ ...s, status: slotStatus(p, s, today), date: slotDate(p, s) }));
  let doneCount = 0;
  let dueCount = 0;
  for (const s of slots) {
    const st = slotStatus(p, s, today);
    if (st === 'done') doneCount++;
    if (st === 'done' || st === 'missed' || st === 'todo') dueCount++;
  }
  return { week, finished, today: todaySlot, todayDone: !!todaySlot && p.done.includes(slotKey(todaySlot)), next, weekSlots, doneCount, dueCount };
}

/**
 * Séance roulée : coche la case du jour si c'est cette séance, sinon la première case non faite de la semaine en
 * cours (jusqu'à aujourd'hui, ou plus tard dans la semaine pour une séance faite en avance) qui porte cette séance.
 * Renvoie le nouvel état, ou le même objet si rien ne correspond.
 */
export function markPlanWorkout(p: PlanProgress, slots: readonly ResolvedSlot[], workoutId: string, today: string): PlanProgress {
  const week = Math.floor(daysBetween(p.weekStart, today) / 7);
  const candidates = slots
    .filter((s) => s.workoutId === workoutId && s.week === week && !p.done.includes(slotKey(s)) && slotStatus(p, s, today) !== 'skipped')
    .sort((a, b) => Math.abs(daysBetween(today, slotDate(p, a))) - Math.abs(daysBetween(today, slotDate(p, b))));
  const hit = candidates[0];
  return hit ? { ...p, done: [...p.done, slotKey(hit)] } : p;
}

/** Coche ou décoche une case à la main (séance faite ailleurs, ou cochée par erreur). */
export function togglePlanSlot(p: PlanProgress, key: string): PlanProgress {
  return p.done.includes(key) ? { ...p, done: p.done.filter((k) => k !== key) } : { ...p, done: [...p.done, key] };
}

/** Plan proposé en premier : celui qui travaille le point faible du coureur (« reprise » sans profil connu). */
export function recommendedPlan(focus: WorkoutType | null | undefined): TrainingPlan {
  return TRAINING_PLANS.find((p) => focus && p.focus === focus) ?? (TRAINING_PLANS[0] as TrainingPlan);
}
