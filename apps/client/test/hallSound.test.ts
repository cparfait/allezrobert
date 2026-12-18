import { describe, expect, it } from 'vitest';
import { HallMood, hallGains, INDOOR, loudSpots } from '../src/audio/hallSound.ts';
import { ambienceMix } from '../src/audio/soundscape.ts';

const ride = (m: HallMood, seconds: number, speed: (t: number) => number, attackers = 0, finale = 0) => {
  let roars = 0;
  for (let t = 0; t < seconds; t += 0.05) if (m.update(0.05, { ftpFrac: 0.75, speedMs: speed(t), attackers, finale }) > 0) roars++;
  return roars;
};

describe('foule du vélodrome', () => {
  it('rumeur à allure régulière, clameur quand on accélère, puis elle retombe', () => {
    const m = new HallMood();
    expect(ride(m, 20, () => 11)).toBe(0);
    const calm = m.level;
    expect(ride(m, 3, (t) => 11 + t)).toBe(1);
    expect(m.level).toBeGreaterThan(calm + 0.5);
    ride(m, 30, () => 14);
    expect(m.level).toBeLessThan(0.15);
  });
  it('un gros effort qui dure ne garde pas la foule au maximum', () => {
    const m = new HallMood();
    for (let t = 0; t < 60; t += 0.05) m.update(0.05, { ftpFrac: 1.1, speedMs: 12, attackers: 1, finale: 0 });
    expect(m.level).toBeLessThan(0.3);
    for (let t = 0; t < 2; t += 0.05) m.update(0.05, { ftpFrac: 1.6, speedMs: 12, attackers: 1, finale: 0 });
    expect(m.level).toBeGreaterThan(0.6);
  });
  it('clameur quand un adversaire attaque', () => {
    const m = new HallMood();
    ride(m, 10, () => 11);
    expect(ride(m, 3, () => 11, 1)).toBe(1);
    expect(m.level).toBeGreaterThan(0.4);
  });
  it('toujours du monde, plus fort avec l’excitation et dans le final', () => {
    expect(hallGains(0, 0).murmur).toBeGreaterThan(0.4);
    expect(hallGains(1, 0).cheer).toBeGreaterThan(hallGains(0, 0).cheer * 4);
    expect(hallGains(0, 1).chant).toBeGreaterThan(hallGains(0, 0).chant);
  });
  it('les clameurs partent des passages les plus nourris', () => {
    const d = new Float32Array(1600).fill(0.1);
    d.fill(0.9, 800, 1200);
    expect(loudSpots(d, 100, 3, 1)[0]).toBeGreaterThanOrEqual(8);
    expect(loudSpots(d, 100, 3, 1)[0]).toBeLessThanOrEqual(9);
  });
  it('dans la salle, aucun son du dehors', () => {
    const m = ambienceMix({ ...INDOOR.env, ...INDOOR.land, windMs: INDOOR.windMs });
    for (const k of ['songbirds', 'calls', 'skylark', 'cuckoo', 'woodpecker', 'pigeon', 'crows', 'owl', 'dogs', 'crickets', 'foliage', 'wind', 'village', 'rainHiss', 'rainDrops', 'rainLeaves'] as const) expect(m[k], k).toBe(0);
  });
});
