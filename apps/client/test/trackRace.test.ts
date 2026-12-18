import { describe, expect, it } from 'vitest';
import { dernyEndKmhFor, eliminationLaps, TrackRace, trackLaps, type TrackRaceEvent } from '../src/game/trackRace.ts';

const LAP = 250;
const entrants = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `Coureur ${i}`, ...(i === 0 ? { me: true } : {}) }));

/** Fait rouler chacun à sa vitesse (m/s) pendant `seconds`, pas de 0,1 s ; renvoie tous les événements. */
function ride(race: TrackRace, speeds: Record<string, number | ((t: number) => number)>, seconds: number, from = { t: 0, d: new Map<string, number>() }): { events: TrackRaceEvent[]; t: number; d: Map<string, number> } {
  const events: TrackRaceEvent[] = [];
  let t = from.t;
  const d = from.d;
  for (let i = 0; i < seconds * 10 && !race.done; i++) {
    t += 0.1;
    for (const [id, v] of Object.entries(speeds)) d.set(id, (d.get(id) ?? 0) + 0.1 * (typeof v === 'function' ? v(t) : v));
    events.push(...race.update(t, d));
  }
  return { events, t, d };
}

describe('tours des épreuves', () => {
  it('élimination : deux lignes par coureur sorti, keirin fixe, points arrondis au sprint', () => {
    expect(eliminationLaps(8)).toBe(14);
    expect(trackLaps('keirin', 20, 6)).toBe(6);
    expect(trackLaps('points', 12, 8)).toBe(15);
    expect(trackLaps('points', 3, 8)).toBe(10);
    expect(trackLaps('tempo', 2, 8)).toBe(6);
    expect(trackLaps('scratch', 8, 8)).toBe(8);
  });
});

describe('scratch', () => {
  it('le plus rapide gagne, cloche au dernier tour, tous classés dans l’ordre', () => {
    const race = new TrackRace({ kind: 'scratch', lapM: LAP, laps: 4, entrants: entrants(3) });
    const { events } = ride(race, { r0: 15, r1: 14, r2: 13 }, 200);
    expect(race.done).toBe(true);
    expect(events.filter((e) => e.type === 'bell')).toHaveLength(1);
    expect(race.standings().map((r) => r.id)).toEqual(['r0', 'r1', 'r2']);
    expect(events.find((e) => e.type === 'lap')).toEqual({ type: 'lap', lap: 2, lapsLeft: 3 });
  });

  it('un tour pris au peloton classe devant, même s’il passe la ligne après', () => {
    const race = new TrackRace({ kind: 'scratch', lapM: LAP, laps: 6, entrants: entrants(4) });
    // r3 prend un tour (il roule bien plus vite), puis tous finissent.
    const { events } = ride(race, { r0: 12, r1: 12.1, r2: 11.9, r3: 18 }, 400);
    expect(events.some((e) => e.type === 'lapChange' && e.id === 'r3' && e.delta === 1)).toBe(true);
    expect(race.standings()[0]!.id).toBe('r3');
  });
});

describe('élimination', () => {
  it('le dernier sort toutes les deux lignes, le vainqueur est le premier de la finale', () => {
    const race = new TrackRace({ kind: 'elimination', lapM: LAP, laps: 0, entrants: entrants(4) });
    const { events } = ride(race, { r0: 15, r1: 14, r2: 13, r3: 12 }, 400);
    const out = events.filter((e): e is Extract<TrackRaceEvent, { type: 'eliminated' }> => e.type === 'eliminated').map((e) => e.id);
    expect(out).toEqual(['r3', 'r2', 'r1']);
    expect(race.done).toBe(true);
    expect(race.standings().map((r) => r.id)).toEqual(['r0', 'r1', 'r2', 'r3']);
  });

  it('un coureur arrêté sort dès que les autres ont passé la ligne', () => {
    const race = new TrackRace({ kind: 'elimination', lapM: LAP, laps: 0, entrants: entrants(3) });
    const { events } = ride(race, { r0: 0, r1: 14, r2: 13 }, 40);
    expect(events.find((e) => e.type === 'eliminated')).toMatchObject({ id: 'r0', left: 2 });
  });
});

describe('course aux points', () => {
  it('sprints tous les 5 tours, arrivée doublée', () => {
    const race = new TrackRace({ kind: 'points', lapM: LAP, laps: 10, entrants: entrants(5) });
    // Écarts faibles : personne ne prend de tour en 10 tours.
    const { events } = ride(race, { r0: 14, r1: 13.9, r2: 13.8, r3: 13.7, r4: 13.6 }, 400);
    const sprints = events.filter((e): e is Extract<TrackRaceEvent, { type: 'sprint' }> => e.type === 'sprint');
    expect(sprints.map((s) => s.lap)).toEqual([5, 10]);
    expect(sprints[1]!.final).toBe(true);
    expect(sprints[1]!.awards[0]).toEqual({ id: 'r0', points: 10 });
    const rows = race.standings();
    expect(rows[0]).toMatchObject({ id: 'r0', points: 15 });
    expect(rows[1]).toMatchObject({ id: 'r1', points: 9 });
    expect(rows[4]).toMatchObject({ id: 'r4', points: 0 });
  });

  it('un tour pris rapporte 20 points', () => {
    const race = new TrackRace({ kind: 'points', lapM: LAP, laps: 20, entrants: entrants(4) });
    const { events } = ride(race, { r0: 12, r1: 12, r2: 12, r3: 17 }, 120);
    expect(events.find((e) => e.type === 'lapChange')).toMatchObject({ id: 'r3', delta: 1, points: 20 });
  });
});

describe('tempo', () => {
  it('un point au premier sur la ligne à partir du 5e tour', () => {
    const race = new TrackRace({ kind: 'tempo', lapM: LAP, laps: 7, entrants: entrants(3) });
    const { events } = ride(race, { r0: 13, r1: 13.2, r2: 12.8 }, 300);
    const pts = events.filter((e) => e.type === 'tempoPoint');
    expect(pts).toHaveLength(3);
    expect(race.standings()[0]).toMatchObject({ id: 'r1', points: 3 });
  });
});

describe('keirin', () => {
  it('la derny accélère puis s’écarte à 2,5 tours de l’arrivée', () => {
    const race = new TrackRace({ kind: 'keirin', lapM: LAP, laps: 0, entrants: entrants(6) });
    const v0 = race.derny!.speedMs;
    // Les coureurs restent derrière la derny.
    const follow = () => Math.max(0, race.derny!.on ? race.derny!.speedMs - 0.05 : 16);
    const speeds = Object.fromEntries(entrants(6).map((e, i) => [e.id, () => follow() + (race.derny!.on ? 0 : i * 0.1)]));
    const { events } = ride(race, speeds, 200);
    expect(race.derny!.speedMs).toBeGreaterThan(v0 + 4);
    expect(events.some((e) => e.type === 'dernyOff')).toBe(true);
    expect(events.some((e) => e.type === 'dq')).toBe(false);
    expect(race.done).toBe(true);
  });

  it('doubler la derny met hors course', () => {
    const race = new TrackRace({ kind: 'keirin', lapM: LAP, laps: 0, entrants: entrants(2) });
    const { events } = ride(race, { r0: 15, r1: 4 }, 20);
    expect(events.find((e) => e.type === 'dernyWarning')).toMatchObject({ id: 'r0' });
    expect(events.find((e) => e.type === 'dq')).toMatchObject({ id: 'r0' });
    expect(race.standings().at(-1)).toMatchObject({ id: 'r0', status: 'dq' });
  });
});

describe('vitesse de la derny', () => {
  it('suit le niveau du peloton', () => {
    expect(dernyEndKmhFor(2.8)).toBeGreaterThan(36);
    expect(dernyEndKmhFor(2.8)).toBeLessThan(41);
    expect(dernyEndKmhFor(1.5)).toBe(34);
    expect(dernyEndKmhFor(6)).toBe(50);
  });
});

describe('cloche du dernier tour', () => {
  /** Deux coureurs à 12 et 11 m/s, jusqu'à la fin de l'épreuve. */
  const run = (kind: 'scratch' | 'elimination', laps: number, n: number) => {
    const entrants = Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `R${i}` }));
    const race = new TrackRace({ kind, lapM: 250, laps, entrants });
    const bells: Array<{ lap: number; active: number; t: number }> = [];
    for (let t = 0; t < 900 && !race.done; t += 0.1)
      for (const e of race.update(t, new Map(entrants.map((e, i) => [e.id, t * (12 - i * 0.3)] as const))))
        if (e.type === 'bell') bells.push({ lap: race.leaderLap, active: race.activeCount(), t });
    return { bells, laps: race.laps };
  };
  it('sonne une fois en élimination, pour la finale à deux', () => {
    const { bells } = run('elimination', 1, 5);
    expect(bells).toHaveLength(1);
    expect(bells[0]!.active).toBe(2);
  });
  it('sonne aussi dans une course d’un seul tour, peu après le départ', () => {
    const { bells } = run('scratch', 1, 3);
    expect(bells).toHaveLength(1);
    expect(bells[0]!.t).toBeLessThan(4);
  });
  it('sonne une fois à l’entrée du dernier tour', () => {
    const { bells, laps } = run('scratch', 6, 3);
    expect(bells).toHaveLength(1);
    expect(bells[0]!.lap).toBe(laps);
  });
});
