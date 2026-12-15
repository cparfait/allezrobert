import { describe, expect, it } from 'vitest';
import { chosenWeekWatts, pacerOfWeek, paceWatts, WEEK_PACES, weekNumber } from '../src/game/pacerWeek.ts';

const route = (id: string, lengthM = 10_000) => ({ id, lengthM });
const ROUTES = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => route(id));
/** Lundi 14 décembre 2026, décalé de `weeks` semaines. */
const monday = (weeks = 0) => new Date(2026, 11, 14 + weeks * 7, 0, 0);

describe('meneur de la semaine', () => {
  it('change le lundi à minuit, pas avant', () => {
    expect(weekNumber(new Date(2026, 11, 20, 23, 59))).toBe(weekNumber(monday()));
    expect(weekNumber(new Date(2026, 11, 13, 23, 59))).toBe(weekNumber(monday()) - 1);
    expect(weekNumber(monday(1))).toBe(weekNumber(monday()) + 1);
  });

  it('même tirage pour tous, quel que soit l’ordre des parcours', () => {
    expect(pacerOfWeek('ile', [...ROUTES].reverse(), monday())).toEqual(pacerOfWeek('ile', ROUTES, monday()));
  });

  it('passe par tous les parcours avant d’en reprendre un', () => {
    for (let n = 1; n <= 30; n++) {
      const routes = Array.from({ length: n }, (_, i) => route(`r${i}`));
      const seen = new Set(Array.from({ length: n }, (_, w) => pacerOfWeek('ile', routes, monday(w))!.route.id));
      expect(seen.size).toBe(n);
    }
  });

  it('écarte les parcours trop courts ou trop longs', () => {
    expect(pacerOfWeek('ile', [route('court', 1500), route('long', 90_000)], monday())).toBeNull();
    expect(pacerOfWeek('ile', [route('court', 1500), route('bon')], monday())?.route.id).toBe('bon');
  });

  it('puissance selon la FTP, arrondie à 5 W', () => {
    expect(paceWatts(0.75, 250)).toBe(190);
    expect(paceWatts(0.75, 150)).toBe(115);
  });

  it('le choix ne vaut que cette semaine, dans cette zone et sur ce parcours', () => {
    const w = pacerOfWeek('ile', ROUTES, monday())!;
    expect(WEEK_PACES).toContain(w.pace);
    expect(chosenWeekWatts(w.key, 'ile', w.route.id, 250, new Date(2026, 11, 18))).toBe(paceWatts(w.pace, 250));
    expect(chosenWeekWatts(w.key, 'ile', w.route.id, 250, monday(1))).toBe(0);
    expect(chosenWeekWatts(w.key, 'ile', 'autre', 250, monday())).toBe(0);
    expect(chosenWeekWatts(w.key, 'ailleurs', w.route.id, 250, monday())).toBe(0);
    expect(chosenWeekWatts('', 'ile', w.route.id, 250, monday())).toBe(0);
  });
});
