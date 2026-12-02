import { describe, expect, it } from 'vitest';
import { earFrom, nearestIndices, toEar } from '../src/audio/earFrame.ts';
import { TRAIN_RANGE_M, VEHICLE_RANGE_M, vehicleVoice } from '../src/audio/soundscape.ts';
import { nearStillWater, soundSourcesForTile } from '../src/audio/spatial.ts';
import type { LoadedTile } from '../src/world/types.ts';

describe("repère d'écoute (caméra)", () => {
  it('caméra tournée vers le sud : l’ouest est à droite, le sud devant (−z)', () => {
    const ear = earFrom(0, 0, 0, 1, 0);
    const west = toEar(ear, -10, 0);
    expect(west.x).toBeCloseTo(10, 6);
    expect(west.z).toBeCloseTo(0, 6);
    const ahead = toEar(ear, 0, 25);
    expect(ahead.x).toBeCloseTo(0, 6);
    expect(ahead.z).toBeCloseTo(-25, 6);
  });

  it('la caméra qui se retourne inverse gauche et droite', () => {
    const cow = { x: 30, z: 5 };
    const forward = toEar(earFrom(0, 0, 1, 0, 0), cow.x, cow.z); // regarde vers l'est
    const back = toEar(earFrom(0, 0, -1, 0, 0), cow.x, cow.z); // regarde vers l'ouest
    expect(forward.z).toBeLessThan(0); // devant
    expect(back.z).toBeGreaterThan(0); // derrière
    expect(Math.sign(forward.x)).toBe(-Math.sign(back.x));
  });

  it('position relative à la caméra, pas au coureur', () => {
    const ear = earFrom(100, 200, 0, 1, 0);
    const p = toEar(ear, 100, 210);
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.z).toBeCloseTo(-10, 6);
  });

  it('caméra à la verticale : cap du coureur', () => {
    const ear = earFrom(0, 0, 0.01, 0.01, Math.PI / 2); // roule vers l'est
    expect(ear.fx).toBeCloseTo(1, 6);
    expect(ear.fz).toBeCloseTo(0, 6);
  });

  it('garde les sources les plus proches', () => {
    expect(nearestIndices([50, 5, Number.POSITIVE_INFINITY, 20, 1], 3)).toEqual([4, 1, 3]);
    expect(nearestIndices([Number.POSITIVE_INFINITY], 6)).toEqual([]);
  });
});

describe('trains et moto', () => {
  const listener = { x: 0, z: 0, vx: 0, vz: 0, heading: 0 };

  it('un train porte plus loin qu’une voiture', () => {
    const d = (VEHICLE_RANGE_M + TRAIN_RANGE_M) / 2;
    expect(vehicleVoice({ id: 1, kind: 'car', x: d, z: 0, vx: 0, vz: 0 }, listener).gain).toBe(0);
    expect(vehicleVoice({ id: 2, kind: 'train', x: d, z: 0, vx: 0, vz: 0 }, listener).gain).toBeGreaterThan(0);
    expect(vehicleVoice({ id: 2, kind: 'train', x: TRAIN_RANGE_M + 1, z: 0, vx: 0, vz: 0 }, listener).gain).toBe(0);
  });

  it('plus fort en approchant, moins fort en s’éloignant', () => {
    const at = (x: number) => vehicleVoice({ id: 3, kind: 'moto', x, z: 0, vx: 10, vz: 0 }, listener).gain;
    expect(at(-100)).toBeLessThan(at(-20));
    expect(at(-20)).toBeLessThan(at(-4));
    expect(at(4)).toBeGreaterThan(at(20));
    expect(at(20)).toBeGreaterThan(at(100));
  });
});

describe("pas de bruit d'eau au bord d'un lac", () => {
  const square = [0, 0, 100, 0, 100, 100, 0, 100];
  it('dans le plan d’eau ou à moins de 30 m de la rive : silence', () => {
    expect(nearStillWater([square], 50, 50)).toBe(true);
    expect(nearStillWater([square], 120, 50)).toBe(true);
    expect(nearStillWater([square], 140, 50)).toBe(false);
  });
  it('un ruisseau qui se jette dans un étang se tait en approchant de la rive', () => {
    const tile = {
      n: 2,
      heights: new Float32Array(4),
      x0: 0,
      z0: 0,
      size: 1000,
      features: { roads: [], buildings: [], forests: [], water: [{ kind: 'pond', rings: [square] }], fields: [], landuse: [], waterways: [{ width: 2, kind: 'stream', pts: [400, 50, 100, 50] }], railways: [], pois: [] },
    } as unknown as LoadedTile;
    const xs = soundSourcesForTile(tile).filter((s) => s.kind === 'stream').map((s) => Math.round(s.x));
    expect(xs.length).toBeGreaterThan(5);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(130);
    expect(soundSourcesForTile(tile).some((s) => s.kind === 'water' || s.kind === 'surf')).toBe(true); // l'étang reste une source, muette dans audio.ts
  });
});
