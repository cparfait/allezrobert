import { describe, expect, it } from 'vitest';
import {
  TRAINING_PLANS,
  WORKOUT_LIBRARY,
  addDays,
  daysBetween,
  markPlanWorkout,
  pickPlanWorkout,
  planToday,
  recommendedPlan,
  resolvePlan,
  riderType,
  startPlan,
  togglePlanSlot,
  weekdayOf,
  workoutDuration,
} from '../src/index.ts';

describe('type de coureur', () => {
  it('reconnaît un sprinteur, un rouleur et un complet', () => {
    // 75 kg : 5 s très fort, le reste moyen.
    const sprint = riderType({ massKg: 75, records: { 5: 1500, 60: 600, 300: 300, 1200: 240 } });
    expect(sprint?.type).toBe('sprinteur');
    expect(sprint?.strongest).toBe(5);

    const tt = riderType({ massKg: 80, records: { 5: 900, 60: 500, 300: 380, 1200: 360 } });
    expect(tt?.type).toBe('rouleur');
    expect(tt?.weakest).toBe(5);
    expect(tt?.focus).toBe('anaerobic');

    // Même place entre débutant et élite partout (50 %).
    const mid = (d: 5 | 60 | 300 | 1200, lo: number, hi: number) => [d, ((lo + hi) / 2) * 70] as const;
    const flat = riderType({ massKg: 70, records: Object.fromEntries([mid(5, 10.17, 25.18), mid(60, 5.64, 11.5), mid(300, 2.33, 7.6), mid(1200, 1.96, 6.74)]) });
    expect(flat?.type).toBe('complet');
  });

  it('prend la FTP pour les 20 min et refuse avec trop peu de records', () => {
    const r = riderType({ massKg: 70, ftpWatts: 250, records: { 5: 1000, 60: 450, 300: 320 } });
    expect(r?.scores.find((s) => s.durationS === 1200)?.fromFtp).toBe(true);
    expect(r?.missing).toEqual([]);
    expect(riderType({ massKg: 70, records: { 5: 1000, 60: 450 } })).toBeNull();
    expect(riderType({ massKg: 70, records: { 5: 1000, 60: 450, 300: 320 } })?.missing).toEqual([1200]);
    expect(riderType({ massKg: 0, records: { 5: 1000, 60: 450, 300: 320, 1200: 250 } })).toBeNull();
  });

  it('propose le plan qui travaille le point faible', () => {
    expect(recommendedPlan('anaerobic').id).toBe('explosif');
    expect(recommendedPlan('vo2max').id).toBe('grimpeur');
    expect(recommendedPlan('threshold').id).toBe('ftp');
    expect(recommendedPlan(null).id).toBe('reprise');
  });
});

describe('plans d’entraînement', () => {
  it('chaque case trouve une séance de la bonne famille, proche de la durée voulue', () => {
    for (const plan of TRAINING_PLANS) {
      const slots = resolvePlan(plan, WORKOUT_LIBRARY);
      expect(slots).toHaveLength(plan.slots.length);
      for (const s of slots) {
        const w = WORKOUT_LIBRARY.find((x) => x.id === s.workoutId);
        expect(w?.type, `${plan.id} ${s.type}`).toBe(s.type);
        expect(Math.abs(workoutDuration(w!.build()) / 60 - s.minutes), `${plan.id} ${s.type} ${s.minutes} min → ${w!.id}`).toBeLessThan(40);
      }
    }
    // Variation : deux semaines différentes ne roulent pas forcément la même séance.
    const a = pickPlanWorkout(WORKOUT_LIBRARY, 'endurance', 90, 0);
    expect(a).toBeDefined();
  });

  it('calendrier : jours, semaines, lundi', () => {
    expect(weekdayOf('2026-11-30')).toBe(0); // lundi
    expect(weekdayOf('2026-11-29')).toBe(6); // dimanche
    expect(addDays('2026-11-29', 2)).toBe('2026-12-01');
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2); // passage à l'heure d'été
  });

  it('séance du jour, cases manquées, cochées et séances faites en avance', () => {
    const plan = TRAINING_PLANS.find((p) => p.id === 'ftp')!;
    const slots = resolvePlan(plan, WORKOUT_LIBRARY);
    // Lancé un mercredi : mardi est avant le départ (ni dû ni manqué), jeudi est la prochaine séance.
    let p = startPlan('ftp', '2026-12-02');
    expect(p.weekStart).toBe('2026-11-30');
    let t = planToday(p, slots, plan.weeks, '2026-12-02');
    expect(t.week).toBe(0);
    expect(t.today).toBeNull();
    expect(t.next?.date).toBe('2026-12-03');
    expect(t.weekSlots.find((s) => s.weekday === 1)?.status).toBe('skipped');
    expect(t.dueCount).toBe(0);

    // Jeudi : séance du jour, roulée → cochée.
    t = planToday(p, slots, plan.weeks, '2026-12-03');
    expect(t.today?.weekday).toBe(3);
    p = markPlanWorkout(p, slots, t.today!.workoutId, '2026-12-03');
    t = planToday(p, slots, plan.weeks, '2026-12-03');
    expect(t.todayDone).toBe(true);
    expect(t.doneCount).toBe(1);

    // Samedi non roulé : manqué le dimanche ; on le coche à la main.
    t = planToday(p, slots, plan.weeks, '2026-12-06');
    const sat = t.weekSlots.find((s) => s.weekday === 5)!;
    expect(sat.status).toBe('missed');
    p = togglePlanSlot(p, `${sat.week}-${sat.weekday}`);
    expect(planToday(p, slots, plan.weeks, '2026-12-06').weekSlots.find((s) => s.weekday === 5)?.status).toBe('done');

    // Une séance qui n'est pas au plan ne coche rien.
    expect(markPlanWorkout(p, slots, 'pas-au-plan', '2026-12-06')).toBe(p);

    // Après la dernière semaine : fini.
    expect(planToday(p, slots, plan.weeks, addDays(p.weekStart, plan.weeks * 7)).finished).toBe(true);
  });
});

describe('échauffement avant la sortie', () => {
  it('rampe de 50 à 75 % de FTP puis palier, durée exacte, choix bornés', async () => {
    const { warmupWorkout, warmupMinutesOf, WorkoutRunner } = await import('../src/index.ts');
    const w = warmupWorkout(10, 'fr');
    expect(workoutDuration(w)).toBe(600);
    expect(w.steps.map((s) => [s.kind, s.mode, s.powerStart, s.powerEnd])).toEqual([
      ['warmup', 'erg', 0.5, 0.75],
      ['steady', 'erg', 0.6, 0.6],
    ]);
    const r = new WorkoutRunner(w, { ftpWatts: 200 });
    expect(r.at(0).targetWatts).toBe(100);
    expect(r.at(599).finished).toBe(false);
    expect(r.at(601).finished).toBe(true);
    expect(warmupMinutesOf('15')).toBe(15);
    expect(warmupMinutesOf(7)).toBe(0);
    expect(warmupMinutesOf(null)).toBe(0);
    expect(workoutDuration(warmupWorkout(5, 'en'))).toBe(300);
  });
});
