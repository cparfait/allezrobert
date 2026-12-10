import { describe, expect, it } from 'vitest';
import { plausibleSplits, segmentSplitCount, type FriendClimbEffort, type RouteSegment, type RouteTrack } from '@allezrobert/shared';
import { climbGap, FriendClimb, friendClimbText, paceDistAt, paceTimeAt, SplitRecorder, type ClimbPace } from '../src/game/friendClimb.ts';

// Montée de 1 000 m : passages à 200, 400, 600 et 800 m. L'ami monte les 400 premiers mètres en 80 s
// (5 m/s), puis ralentit (4 m/s) : 80 + 150 = 230 s au sommet.
const pace: ClimbPace = { timeS: 230, lenM: 1000, splitsS: [40, 80, 130, 180] };

describe('montée contre un ami : allure et écart', () => {
  it('nombre de passages et vraisemblance', () => {
    expect(segmentSplitCount(1000)).toBe(4);
    expect(segmentSplitCount(1100)).toBe(5);
    expect(segmentSplitCount(150)).toBe(0);
    expect(plausibleSplits([40_000, 80_000, 130_000, 180_000], 230_000, 1000)).toBe(true);
    expect(plausibleSplits([40_000, 80_000, 130_000], 230_000, 1000)).toBe(false);
    expect(plausibleSplits([40_000, 41_000, 130_000, 180_000], 230_000, 1000)).toBe(false);
    expect(plausibleSplits([40_000, 80_000, 130_000, 240_000], 230_000, 1000)).toBe(false);
  });

  it('temps de l’ami à une distance (interpolé), distance à un temps', () => {
    expect(paceTimeAt(pace, 0)).toBe(0);
    expect(paceTimeAt(pace, 100)).toBeCloseTo(20, 6);
    expect(paceTimeAt(pace, 500)).toBeCloseTo(105, 6);
    expect(paceTimeAt(pace, 900)).toBeCloseTo(205, 6);
    expect(paceTimeAt(pace, 1000)).toBeCloseTo(230, 6);
    expect(paceTimeAt(pace, 1001)).toBeNull();
    expect(paceDistAt(pace, 20)).toBeCloseTo(100, 6);
    expect(paceDistAt(pace, 105)).toBeCloseTo(500, 6);
    expect(paceDistAt(pace, 400)).toBe(1000);
    for (const d of [0, 123, 400, 777, 999]) expect(paceDistAt(pace, paceTimeAt(pace, d) as number)).toBeCloseTo(d, 6);
  });

  it('écart : négatif en avance, positif en retard', () => {
    // À 500 m en 100 s : l'ami y était à 105 s, on a 5 s d'avance ; lui n'est qu'à 480 m.
    const ahead = climbGap(pace, 100, 500);
    expect(ahead.deltaS).toBeCloseTo(-5, 6);
    expect(ahead.gapM).toBeCloseTo(-20, 6);
    const behind = climbGap(pace, 100, 400);
    expect(behind.deltaS).toBeCloseTo(20, 6);
    expect(behind.gapM).toBeCloseTo(80, 6);
  });
});

const seg = { id: 'k', name: 'Côte', kind: 'kom', startM: 500, endM: 1500, avgGrade: 6 } as unknown as RouteSegment;
const track = { length: 3000, route: { id: 'r', loop: true, segments: [seg] } } as unknown as RouteTrack;
const effort = (name: string, elapsedMs: number, splitsMs: number[]): FriendClimbEffort => ({ segmentId: 'k', name, elapsedMs, splitsMs, date: '', look: {} as never });

describe('montée contre un ami : défi', () => {
  it('lancé seulement si l’ami est plus rapide ; écart en direct ; résultat au sommet', () => {
    const fc = new FriendClimb({ track, efforts: [effort('Marie', 230_000, [40_000, 80_000, 130_000, 180_000])], lang: 'fr' });
    expect(fc.size).toBe(1);
    expect(fc.rivalFor('k', 200)).toBeNull(); // son record (200 s) est meilleur
    expect(fc.rivalFor('k', null)?.name).toBe('Marie');
    expect(fc.start(seg, 1000, 240)?.name).toBe('Marie');
    fc.update(0.1, 1100, 500);
    const info = fc.info(1100)!;
    expect(info).toMatchObject({ name: 'Côte · contre Marie', phase: 'climbing', toGoM: 500, elapsedS: 100, recordS: 230, progress: 0.5 });
    expect(info.deltaS).toBeCloseTo(-5, 6);
    const res = fc.finish({ seg, timeS: 225 }, 1225)!;
    expect(res).toMatchObject({ name: 'Marie', timeS: 225, friendS: 230, beaten: true });
    expect(res.deltaS).toBeCloseTo(-5, 6);
    expect(friendClimbText(res, true)).toBe('🏆 Côte : Marie battu de 5,0 s');
    // Résultat montré quelques secondes, puis le panneau disparaît.
    expect(fc.info(1228)?.phase).toBe('done');
    expect(fc.info(1240)).toBeNull();
  });

  it('demi-tour : défi abandonné ; passages incohérents avec la montée : effort écarté', () => {
    const fc = new FriendClimb({ track, efforts: [effort('Paul', 230_000, [40_000, 80_000, 130_000, 180_000])] });
    fc.start(seg, 0, null);
    fc.update(0.1, 10, null);
    expect(fc.racing).toBe(false);
    expect(fc.info(10)).toBeNull();
    expect(fc.finish({ seg, timeS: 200 }, 200)).toBeNull();
    expect(new FriendClimb({ track, efforts: [effort('Paul', 230_000, [40_000, 80_000])] }).size).toBe(0);
    expect(new FriendClimb({ track, efforts: [{ ...effort('Paul', 230_000, [40_000, 80_000, 130_000, 180_000]), segmentId: 'autre' }] }).size).toBe(0);
  });
});

describe('montée contre un ami : passages enregistrés', () => {
  it('interpole les passages entre deux images et finit au sommet', () => {
    const rec = new SplitRecorder();
    rec.start(seg, 50);
    // 5 m/s, une image toutes les 7 s (passages entre deux images).
    for (let t = 7; t < 200; t += 7) rec.update(50 + t, Math.min(t * 5, 999));
    const r = { seg, timeS: 200, avgWatts: 0 };
    const splits = rec.finish(r)!;
    expect(splits).toEqual([40_000, 80_000, 120_000, 160_000]);
    expect(rec.splitsFor(r)).toBe(splits);
  });

  it('sprint ou montée prise en route : rien', () => {
    const rec = new SplitRecorder();
    rec.start({ ...seg, kind: 'sprint' } as RouteSegment, 0);
    rec.update(10, 100);
    expect(rec.finish({ seg, timeS: 200 })).toBeNull();
    // Saut de 0 à 1 000 m en 1 s : passages invraisemblables.
    rec.start(seg, 0);
    rec.update(1, 999);
    expect(rec.finish({ seg, timeS: 200 })).toBeNull();
  });
});
