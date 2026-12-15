import { WORKOUT_LIBRARY, ftpTestWorkout, FTP_TEST_PROTOCOLS } from '@allezrobert/physics';
import { expect, it, vi } from 'vitest';
import { workoutText } from '../src/game/workoutText.ts';

vi.mock('../src/i18n/index.ts', async () => ({ getLang: () => 'en', tx: (await import('@allezrobert/shared')).tx }));

it('aucun texte de séance intégrée ni de test FTP ne reste en français hors du français', () => {
  const own = WORKOUT_LIBRARY.filter((w) => w.source === 'allezrobert').map((w) => w.build());
  const all = [...own, ...FTP_TEST_PROTOCOLS.map(ftpTestWorkout)].flatMap((w) => [w.name, ...w.steps.flatMap((s) => s.textEvents?.map((e) => e.message) ?? [])]);
  const same = [...new Set(all)].filter((x) => workoutText(x) === x && !/^(Sweet spot|VO2max|Sprints) /.test(x));
  expect(same).toEqual([]);
});
