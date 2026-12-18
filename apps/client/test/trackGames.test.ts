import { describe, expect, it } from 'vitest';
import { DEFAULT_BIKE } from '@allezrobert/shared';
import { paramsFromBike } from '@allezrobert/physics';
import { LINE_GAP_M, Paceline, steadySpeed } from '../src/game/paceline.ts';
import { dernyShelter, SprintPlan, SPRINTS } from '../src/game/trackDrills.ts';
import { lineUp } from '../src/game/trackLineUp.ts';
import { toMeetM } from '../src/game/trackMadison.ts';
import { trackLaps, TrackRace } from '../src/game/trackRace.ts';
import { fmtClock, fmtGap, pursuitState, simulateRun, soloSpec, tableAt, tableTimeAt, TimedRun, type TimedEvent } from '../src/game/trackTimed.ts';

/** Roule à vitesse constante et rend les événements. */
function ride(run: TimedRun, v: number, maxS: number, dt = 0.05): Array<TimedEvent & { at: number }> {
  const out: Array<TimedEvent & { at: number }> = [];
  for (let t = 0; t <= maxS && !run.done; t += dt) for (const e of run.update(t, v * t)) out.push({ ...e, at: t });
  return out;
}

describe('chronos de piste', () => {
  it('kilomètre : départ arrêté, temps exact, cloche au dernier tour, écarts tous les demi-tours', () => {
    const run = new TimedRun(soloSpec('kilo', 250), 250);
    const ev = ride(run, 12.5, 200);
    expect(run.timeS).toBeCloseTo(80, 3);
    expect(run.splits.map((s) => s.distM)).toEqual([125, 250, 375, 500, 625, 750, 875]);
    expect(run.splits[1]!.t).toBeCloseTo(20, 3);
    expect(ev.filter((e) => e.type === 'bell')).toHaveLength(1);
    expect(ev.find((e) => e.type === 'bell')!.at).toBeCloseTo(60, 0);
    expect(ev.at(-1)!.type).toBe('done');
  });

  it('tour lancé : le chronomètre part au passage de la ligne, après deux tours d’élan', () => {
    const run = new TimedRun(soloSpec('flyinglap', 250), 250);
    ride(run, 12.5, 200);
    expect(run.timeS).toBeCloseTo(20, 3);
  });

  it('heure : la distance à 3 600 s, sans dépendre de la cadence d’images', () => {
    const run = new TimedRun(soloSpec('hour', 250), 250);
    ride(run, 12, 3700, 0.7);
    expect(run.distM).toBeCloseTo(43200, 1);
    expect(run.timeS).toBe(3600);
  });

  it('fantôme : une distance par seconde, interpolée sans recul', () => {
    const table = simulateRun(300, paramsFromBike(75, DEFAULT_BIKE), 4000);
    let prev = -1;
    for (let t = 0; t < table.length; t += 0.1) {
      const d = tableAt(table, t);
      expect(d).toBeGreaterThanOrEqual(prev);
      prev = d;
    }
    const end = tableTimeAt(table, 4000)!;
    expect(end).toBeGreaterThan(270);
    expect(end).toBeLessThan(420);
    expect(tableAt(table, end)).toBeCloseTo(4000, 0);
  });

  it('poursuite : rattraper un demi-tour gagne, être rattrapé perd', () => {
    expect(pursuitState(1000, 950, 250)).toMatchObject({ leadM: 50, toCatchM: 75, caught: null });
    expect(pursuitState(1000, 875, 250).caught).toBe('me');
    expect(pursuitState(875, 1000, 250).caught).toBe('rival');
  });

  it('écrit les temps', () => {
    expect(fmtClock(62.404, 2)).toBe('1:02,40');
    expect(fmtClock(59.996, 2)).toBe('1:00,00');
    expect(fmtClock(9.5, 1, false)).toBe('9.5');
    expect(fmtGap(-0.42)).toBe('−0,42');
  });
});

describe('file et relais', () => {
  const run = (p: Paceline, s: number, v: number, me?: () => { d: number; v: number }) => {
    const ev = [];
    for (let i = 0; i < s * 20; i++) ev.push(...p.update(0.05, v, me?.()));
    return ev;
  };

  it('tient les roues, puis le premier repasse dernier après son relais', () => {
    const p = new Paceline([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]);
    run(p, 40, 13);
    for (let i = 1; i < 4; i++) expect(p.line[i - 1]!.d - p.line[i]!.d).toBeCloseTo(LINE_GAP_M, 0);
    p.swing('a');
    const ev = run(p, 8, 13);
    expect(ev.some((e) => e.type === 'back' && e.id === 'a')).toBe(true);
    expect(p.line.map((m) => m.id)).toEqual(['b', 'c', 'd', 'a']);
  });

  it('retient le joueur derrière la roue, puis le laisse glisser en queue', () => {
    const p = new Paceline([{ id: 'me', me: true }, { id: 'b' }, { id: 'c' }]);
    let d = 0;
    const step = () => {
      // Le joueur pédale toujours trop fort : seule la retenue le limite.
      d += 13.5 * 0.05;
      p.update(0.05, 13, { d, v: 13.5 });
      const h = p.hold(d);
      if (h && d > h.maxDistM) d = h.maxDistM;
    };
    for (let i = 0; i < 400; i++) step();
    expect(p.front.id).toBe('me');
    p.swing('me');
    for (let i = 0; i < 400; i++) step();
    expect(p.line.map((m) => m.id)).toEqual(['b', 'c', 'me']);
    expect(p.line[1]!.d - d).toBeGreaterThan(LINE_GAP_M - 0.3);
  });

  it('un joueur décollé passe en queue, puis il est lâché', () => {
    const p = new Paceline([{ id: 'a' }, { id: 'me', me: true }, { id: 'c' }]);
    let d = -LINE_GAP_M;
    const ev = run(p, 60, 13, () => ({ d: (d += 11 * 0.05), v: 11 }));
    expect(ev.map((e) => e.type)).toEqual(['loose', 'dropped']);
    expect(p.line.map((m) => m.id)).toEqual(['a', 'c']);
  });

  it('allure seul sur le plat : 250 W donnent environ 37 km/h', () => {
    const v = steadySpeed(250, paramsFromBike(75, DEFAULT_BIKE)) * 3.6;
    expect(v).toBeGreaterThan(33);
    expect(v).toBeLessThan(41);
  });
});

describe('places au départ', () => {
  it('keirin : côte à côte sur la ligne, tous tenus, le couloir des sprinteurs libre', () => {
    const slots = lineUp('keirin', 5, 0.5);
    expect(slots).toHaveLength(6);
    expect(slots.every((s) => s.dM === 0 && s.held && s.lateral > -2.05)).toBe(true);
    const lat = slots.map((s) => s.lateral).sort((a, b) => a - b);
    for (let i = 1; i < 6; i++) expect(lat[i]! - lat[i - 1]!).toBeGreaterThan(0.9);
  });

  it('peloton : moitié à la corde, moitié à la balustrade, jamais deux à la même place', () => {
    for (const n of [1, 6, 40]) {
      const slots = lineUp('scratch', n, 0);
      expect(slots).toHaveLength(n + 1);
      expect(slots[0].lateral).toBeLessThan(-2);
      expect(slots[0].dM).toBeCloseTo(0);
      expect(new Set(slots.map((s) => `${s.dM.toFixed(2)}/${s.lateral}`)).size).toBe(n + 1);
      expect(slots.some((s) => s.held)).toBe(false);
    }
    expect(lineUp('madison', 5, 0).filter((s) => s.held)).toHaveLength(3);
  });
});

describe('américaine et exercices', () => {
  it('sprints tous les 10 tours, deux au moins, points doublés à la fin', () => {
    expect(trackLaps('madison', 10, 4)).toBe(20);
    expect(trackLaps('madison', 25, 4)).toBe(30);
    const race = new TrackRace({ kind: 'madison', lapM: 250, laps: 20, entrants: ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id })) });
    for (let t = 0; t < 500 && !race.done; t += 0.5) race.update(t, new Map([['a', 12.6 * t], ['b', 12.5 * t], ['c', 12.4 * t], ['d', 12.3 * t]]));
    expect(race.done).toBe(true);
    expect(race.standings().map((r) => [r.id, r.points])).toEqual([['a', 15], ['b', 9], ['c', 6], ['d', 3]]);
  });

  it('retrouve son équipier un tour plus loin', () => {
    expect(toMeetM(0, 0, 250)).toBe(250);
    expect(toMeetM(400, 200, 250)).toBe(50);
    expect(toMeetM(500, 200, 250)).toBe(0);
  });

  it('sprints lancés : 200 m chronométrés avant chaque ligne', () => {
    const p = new SprintPlan(250);
    for (let t = 0; !p.done && t < 2000; t += 0.05) p.update(t, 14 * t);
    expect(p.times).toHaveLength(SPRINTS);
    for (const s of p.times) expect(s).toBeCloseTo(200 / 14, 3);
  });

  it('abri de la derny : plein de près, nul de loin', () => {
    expect(dernyShelter(1.6)).toBeCloseTo(0.5);
    expect(dernyShelter(20)).toBe(0);
  });
});
