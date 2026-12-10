import { describe, expect, it } from 'vitest';
import { ERG_SOFT_S, WorkoutController, softErgTarget } from '../src/game/workout.ts';

/** Séance de deux étapes ERG : 60 s à 100 W puis 60 s à 200 W. */
const file = {
  name: 'deux.erg',
  content: '[COURSE HEADER]\nUNITS = ENGLISH\nMINUTES WATTS\n[END COURSE HEADER]\n[COURSE DATA]\n0 100\n1 100\n1 200\n2 200\n[END COURSE DATA]\n',
};

describe('horloge de la séance (idées Tour du Pain)', () => {
  it('attend le premier coup de pédale, puis part en douceur', () => {
    const w = new WorkoutController('file', 250, file);
    expect(w.update(0, 0)).toBeNull();
    expect(w.update(10, 0)).toBeNull();
    expect(w.started).toBe(false);
    const first = w.update(11, 120)!;
    expect(w.started).toBe(true);
    expect(w.workoutTime(11)).toBe(1);
    expect(first).toBeLessThan(100);
    expect(w.update(11 + ERG_SOFT_S, 120)).toBe(100);
  });

  it('relâche l’ERG à l’arrêt et repart en douceur', () => {
    const w = new WorkoutController('file', 250, file);
    w.update(0, 150);
    w.update(10, 150);
    expect(w.update(11, 0)).toBe(100);
    expect(w.update(15, 0)).toBeNull();
    expect(w.update(16, 150)!).toBeLessThan(100);
  });

  it('passe un bloc et signale le changement d’étape', () => {
    const w = new WorkoutController('file', 250, file);
    const changes: Array<[number, number]> = [];
    w.onStepChange = (i, t) => changes.push([i, t]);
    w.update(0, 150);
    w.update(5, 150);
    expect(w.skipStep()).toBe(true);
    w.update(6, 150);
    expect(w.position.stepIndex).toBe(1);
    expect(changes).toEqual([[1, 6]]);
  });

  it('pas de saut pendant un test FTP', () => {
    const w = new WorkoutController('ramp', 250);
    w.update(0, 150);
    w.update(1, 150);
    expect(w.canSkip).toBe(false);
    expect(w.skipStep()).toBe(false);
  });

  it('montée de la consigne', () => {
    expect(softErgTarget(200, 0)).toBe(70);
    expect(softErgTarget(200, ERG_SOFT_S)).toBe(200);
    expect(softErgTarget(200, Infinity)).toBe(200);
  });
});
