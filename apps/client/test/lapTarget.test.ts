import { describe, expect, it } from 'vitest';
import { paramsFromBike } from '@allezrobert/physics';
import { LapTarget, lapTargetText, recordedLapTable, steadyLapTable } from '../src/game/lapTarget.ts';

const params = paramsFromBike(75);

describe('cible de tour', () => {
  it('un tour plat de 10 km à 200 W prend entre 15 et 20 min', () => {
    const t = steadyLapTable(() => 0, 10000, 200, params);
    const lap = t[t.length - 1] as number;
    expect(lap).toBeGreaterThan(15 * 60);
    expect(lap).toBeLessThan(20 * 60);
  });

  it('plus de puissance, tour plus court ; une bosse rallonge le tour', () => {
    const flat = steadyLapTable(() => 0, 5000, 200, params);
    const strong = steadyLapTable(() => 0, 5000, 280, params);
    const hilly = steadyLapTable((d) => (d < 2500 ? 6 : -6), 5000, 200, params);
    expect(strong[strong.length - 1]).toBeLessThan(flat[flat.length - 1] as number);
    expect(hilly[hilly.length - 1]).toBeGreaterThan(flat[flat.length - 1] as number);
  });

  it('annonce chaque quart une seule fois, puis le bilan à la ligne', () => {
    const table = recordedLapTable(
      Array.from({ length: 401 }, (_, i) => i * 10),
      400,
      4000,
    );
    const lt = new LapTarget('best', table, 4000);
    lt.begin(0, 0);
    expect(lt.update(50, 500)).toBeNull();
    const q1 = lt.update(95, 1001);
    expect(q1?.quarter).toBe(1);
    expect(q1?.deltaS).toBeCloseTo(-5, 0);
    expect(lt.update(96, 1010)).toBeNull();
    expect(lt.update(210, 2001)?.quarter).toBe(2);
    const end = lt.lap(410);
    expect(end?.quarter).toBe(4);
    expect(end?.deltaS).toBeCloseTo(10, 5);
  });

  it('se tait au-delà d’une minute de retard', () => {
    const table = recordedLapTable(Array.from({ length: 401 }, (_, i) => i * 10), 400, 4000);
    const lt = new LapTarget('best', table, 4000);
    lt.begin(0, 0);
    expect(lt.update(200, 1001)).toBeNull();
  });

  it('« Mon record » ne compare pas un tour entamé hors de la ligne', () => {
    const table = recordedLapTable(Array.from({ length: 401 }, (_, i) => i * 10), 400, 4000);
    const lt = new LapTarget('best', table, 4000);
    lt.begin(0, 1500);
    expect(lt.update(60, 2001)).toBeNull();
    expect(lt.lap(300)).toBeNull();
  });

  it('texte : avance, retard, égalité', () => {
    expect(lapTargetText({ quarter: 1, deltaS: -12.4 }, 'Fort', true)).toBe('¼ du tour · 12 s d’avance sur Fort');
    expect(lapTargetText({ quarter: 4, deltaS: 65 }, 'Facile', true)).toBe('1:05 de retard sur Facile');
    expect(lapTargetText({ quarter: 2, deltaS: 0.2 }, 'Soutenu', true)).toBe('½ du tour · à égalité avec Soutenu');
  });
});
