import { describe, expect, it } from 'vitest';
import { WORKOUT_LIBRARY } from '@allezrobert/physics';
import { WorkoutController } from '../src/game/workout.ts';
import { climbAhead, fmt1, fmtClock, gradeColor, overlayWorkout, powerTrace, routeProfile, stepName, workoutRows, zoneColor } from '../src/overlay/overlayModel.ts';
import { routePlotHtml, targetDeviation, tracePoints, workoutPlotHtml, workoutScale } from '../src/overlay/overlayView.ts';
import { rideKeyAction } from '../src/game/rideControls.ts';

const preset = WORKOUT_LIBRARY.find((w) => w.build().steps.some((s) => s.kind === 'intervalOn'))!;

describe('overlay : mise en forme', () => {
  it('formate temps et nombres', () => {
    expect(fmtClock(75)).toBe('1:15');
    expect(fmtClock(3725)).toBe('1:02:05');
    expect(fmtClock(-3)).toBe('0:00');
    expect(fmt1(34.16, 'fr')).toBe('34,2');
    expect(fmt1(34.16, 'en')).toBe('34.2');
  });

  it('colore par zone et par pente comme les cartes de séances', () => {
    expect(zoneColor(100, 250)).toBe('#c3cbd5');
    expect(zoneColor(225, 250)).toBe('#eab308');
    expect(zoneColor(400, 250)).toBe('#a855f7');
    expect(gradeColor(-4)).toBe('#3b82f6');
    expect(gradeColor(1)).toBe('#22c55e');
    expect(gradeColor(9)).toBe('#ef4444');
  });

  it('dit si l’on est dans ±5 % de la cible', () => {
    expect(targetDeviation(240, 245).tone).toBe('ok');
    expect(targetDeviation(200, 245)).toMatchObject({ tone: 'lo', deltaW: -45 });
    expect(targetDeviation(280, 245).tone).toBe('hi');
  });
});

describe('overlay : séance', () => {
  const ctl = new WorkoutController('library', 250, undefined, preset.id, 1);

  it('décrit l’étape en cours et la suivante', () => {
    const steps = ctl.workout.steps;
    const iOn = steps.findIndex((s) => s.kind === 'intervalOn');
    const t = ctl.runner.stepStartS(iOn) + 3;
    ctl.update(t, 200);
    const w = overlayWorkout({ name: ctl.workout.name, steps, position: ctl.position, durationS: ctl.durationS, ftp: 250, intensity: 1 }, 'fr');
    expect(w.stepLabel).toMatch(/^Effort 1\/\d+ · \d+ % FTP$/);
    expect(w.nextLabel).toMatch(/^Ensuite : /);
    expect(w.targetWatts).toBe(ctl.position.targetWatts === null ? null : Math.round(ctl.position.targetWatts));
    expect(w.stepRemainingS).toBeCloseTo(steps[iOn]!.durationS - 3, 5);
    expect(stepName(steps[iOn]!, 'en')).toMatch(/^Interval 1\//);
  });

  it('dessine une barre arrondie par morceau, colorée par zone, avec la ligne FTP', () => {
    const rows = workoutRows(ctl.profile(250), ctl.workout.steps);
    expect(rows).toHaveLength(ctl.workout.steps.length);
    expect(rows.some((r) => r[4] === 1)).toBe(true);
    const html = workoutPlotHtml(rows, 250, 34);
    expect(html).toContain('class="ftp"');
    expect(html.match(/class="bar/g)!.length).toBeGreaterThan(5);
    expect(workoutScale(rows, 250)).toBeGreaterThanOrEqual(1.12 * 250);
  });

  it('résume la puissance réelle par tranches de 5 s', () => {
    expect(powerTrace([100, 100, 100, 100, 100, 200, 200])).toEqual([100, 200]);
    const pts = tracePoints([250, 250], 5, 100, 500).split(' ');
    expect(pts).toEqual(['2.50,50.0', '7.50,50.0']);
  });
});

describe('overlay : trajet', () => {
  const pts = Array.from({ length: 1001 }, (_, i) => ({ d: i * 10, y: 100 + (i > 500 ? (i - 500) * 0.5 : 0) }));

  it('réduit le profil et compte le dénivelé à venir', () => {
    const prof = routeProfile(pts, 101);
    expect(prof.length).toBe(202);
    expect(prof[0]).toBe(0);
    expect(prof[prof.length - 2]).toBe(10000);
    expect(climbAhead(prof, 0)).toBeCloseTo(250, 0);
    expect(climbAhead(prof, 7500)).toBeCloseTo(125, 0);
    expect(climbAhead(prof, 10000)).toBe(0);
  });

  it('dessine le profil coloré par la pente', () => {
    const html = routePlotHtml(routeProfile(pts, 101));
    expect(html).toContain('#22c55e');
    expect(html).toContain('#f97316');
    expect(html).toContain('class="cur"');
    expect(routePlotHtml([0, 1])).toBe('');
  });
});

describe('overlay : touche', () => {
  it('O ouvre ou ferme l’overlay', () => {
    expect(rideKeyAction({ key: 'o', code: 'KeyO' })).toEqual({ kind: 'overlay' });
  });
});

describe('overlay : essai sans sortie', () => {
  it('joue une séance simulée qui avance, avec graphique et cases masquées', async () => {
    const { overlayDemo } = await import('../src/overlay/overlayDemo.ts');
    let t = 0;
    const demo = overlayDemo('fr', 250, ['hr'], () => t);
    const a = demo.state();
    t = 10_000;
    const b = demo.state();
    expect(a.title).toMatch(/^Essai · /);
    expect(b.elapsedS).toBeGreaterThan(a.elapsedS);
    expect(b.workout?.stepLabel).toBeTruthy();
    expect(b.hidden).toEqual(['hr']);
    const p = demo.profile();
    expect(p.workout!.length).toBeGreaterThan(3);
    expect(p.trace!.length).toBeGreaterThan(0);
  });
});
