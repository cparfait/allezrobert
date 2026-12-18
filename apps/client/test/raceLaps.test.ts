import { describe, expect, it } from 'vitest';
import { raceLapsFor } from '../src/ui/settings.ts';
import { VERRIERE_ROUTE } from '../src/world/lands/verriereTrack.ts';

describe('nombre de tours de la course', () => {
  it('vaut 10 au vélodrome par défaut, sans toucher aux boucles sur route', () => {
    expect(raceLapsFor({ raceLaps: 1 }, VERRIERE_ROUTE)).toBe(10);
    expect(raceLapsFor({ raceLaps: 1 }, 'anneau')).toBe(1);
  });
  it('garde le choix du joueur pour chacun', () => {
    expect(raceLapsFor({ raceLaps: 3, trackLaps: 16 }, VERRIERE_ROUTE)).toBe(16);
    expect(raceLapsFor({ raceLaps: 3, trackLaps: 16 }, 'anneau')).toBe(3);
  });
});
