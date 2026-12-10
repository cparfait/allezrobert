import { describe, expect, it } from 'vitest';
import { DROP_AFTER_S, REJOIN_S, RideAlong } from '../src/game/rideAlong.ts';

describe('rouler avec un coureur (idée Tour du Pain)', () => {
  it('reste à hauteur d’un coureur plus rapide', () => {
    const a = new RideAlong();
    a.start('ai-1', 'Lucie');
    const me = { distM: 0, speedMs: 6 };
    const tg = { distM: 20, speedMs: 11 };
    for (let i = 0; i < 600; i++) {
      tg.distM += tg.speedMs * 0.05;
      me.distM += me.speedMs * 0.05;
      a.step(me, tg, 150, 0.05);
    }
    expect(Math.abs(tg.distM - me.distM - 1.2)).toBeLessThan(1);
    expect(a.used).toBe(true);
  });

  it('lâche sous 30 W, revient en pédalant, s’arrête après 30 s', () => {
    const a = new RideAlong();
    a.start('ai-1', 'Lucie');
    const me = { distM: 0, speedMs: 8 };
    const tg = { distM: 1, speedMs: 8 };
    let ev = null;
    for (let t = 0; t < DROP_AFTER_S + 0.5 && !ev; t += 0.5) ev = a.step(me, tg, 0, 0.5);
    expect(ev).toBe('dropped');
    expect(a.step(me, tg, 120, 0.5)).toBe('rejoined');
    for (let t = 0; t < DROP_AFTER_S; t += 0.5) a.step(me, tg, 0, 0.5);
    let end = null;
    for (let t = 0; t <= REJOIN_S + 1 && !end; t += 0.5) end = a.step(me, tg, 0, 0.5);
    expect(end).toBe('ended');
    expect(a.state).toBe('off');
  });

  it('coureur disparu : lien coupé', () => {
    const a = new RideAlong();
    a.start('x', 'X');
    expect(a.step({ distM: 0, speedMs: 5 }, null, 200, 0.1)).toBe('lost');
  });
});
