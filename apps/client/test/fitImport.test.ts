import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeActivityFit } from '@allezrobert/fit';
import { rideInputFromFit } from '../src/ui/fitImport.ts';

describe('rideInputFromFit', () => {
  it('résume une sortie à 1 Hz (roulage, dénivelé, échantillons)', () => {
    const t0 = Date.UTC(2026, 10, 15, 17, 5, 0);
    const points = Array.from({ length: 61 }, (_, s) => ({ t: t0 + s * 1000, distanceM: s * 8, speedMs: s < 50 ? 8 : 0, altitudeM: 100 + Math.min(s, 30) * 0.5, watts: 200, hr: 140, cadence: 90 }));
    const r = rideInputFromFit({ startT: t0, points }, 'Essai', 250);
    expect(r.startT).toBe(t0);
    expect(r.durationS).toBe(60);
    expect(r.samples).toHaveLength(61);
    expect(r.movingS).toBe(50);
    expect(r.elevationM).toBe(15);
    expect(r.distanceM).toBe(480);
    expect(r.samples[10]).toEqual({ watts: 200, hr: 140, cadence: 90 });
  });

  it("ne compte pas un long trou d'enregistrement comme du roulage", () => {
    const t0 = 1_000_000;
    const points = [
      { t: t0, distanceM: 0, speedMs: 8, altitudeM: 0, watts: 200 },
      { t: t0 + 60_000, distanceM: 10, speedMs: 8, altitudeM: 0, watts: 200 },
    ];
    const r = rideInputFromFit({ startT: t0, points }, 'Trou', 250);
    // 0 à 5 s après le premier point, puis le dernier point : 7 s.
    expect(r.movingS).toBe(7);
    expect(r.samples[30]).toEqual({});
  });
});

describe('decodeActivityFit', () => {
  it('relit un FIT écrit par le jeu (fichier local AR_FIT, sinon ignoré)', () => {
    const file = process.env.AR_FIT;
    if (!file || !existsSync(file)) return;
    const fit = decodeActivityFit(new Uint8Array(readFileSync(file)));
    expect(fit.points.length).toBeGreaterThan(100);
    const r = rideInputFromFit(fit, 'Sortie', 250);
    expect(r.distanceM).toBeGreaterThan(0);
    expect(r.durationS).toBeGreaterThan(0);
  });
});
