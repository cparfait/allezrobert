import { describe, expect, it } from 'vitest';
import { STRINGS } from '../src/i18n.ts';
import { PAD_SWIPE_PX, padSwipe, padTap, splitAdjust, TUTO_STEPS, tutoMatches } from '../src/remoteLogic.ts';

describe('télécommande : zone de glisse', () => {
  it('un glissement assez long donne sa direction dominante', () => {
    expect(padSwipe(PAD_SWIPE_PX - 1, 0)).toBeNull();
    expect(padSwipe(60, 10)).toBe('right');
    expect(padSwipe(-60, 20)).toBe('left');
    expect(padSwipe(10, 60)).toBe('down');
    expect(padSwipe(5, -40)).toBe('up');
  });
  it('toucher une flèche du bord avance d’un cran, toucher le centre valide', () => {
    expect(padTap(0.5, 0.5)).toBe('ok');
    expect(padTap(0.5, 0.1)).toBe('up');
    expect(padTap(0.5, 0.9)).toBe('down');
    expect(padTap(0.1, 0.5)).toBe('left');
    expect(padTap(0.9, 0.5)).toBe('right');
  });
});

describe('télécommande : valeur réglée par + / −', () => {
  it('sépare le nom et la valeur', () => {
    expect(splitAdjust('Intensité des cibles 100 %')).toEqual(['Intensité des cibles', '100 %']);
    expect(splitAdjust('Durée 45')).toEqual(['Durée', '45']);
    expect(splitAdjust('Difficulté')).toEqual(['Difficulté', '']);
  });
});

describe('télécommande : tutoriel', () => {
  it('chaque étape attend son geste ; « garder le doigt » attend une répétition', () => {
    expect(tutoMatches('right', 'right', false)).toBe(true);
    expect(tutoMatches('right', 'left', false)).toBe(false);
    expect(tutoMatches('down', 'down', true)).toBe(false);
    expect(tutoMatches('hold', 'down', false)).toBe(false);
    expect(tutoMatches('hold', 'down', true)).toBe(true);
  });
  it('un texte par étape, en français et en anglais', () => {
    for (const s of Object.values(STRINGS)) expect(s.rmSteps).toHaveLength(TUTO_STEPS.length);
  });
});
