import { describe, expect, it } from 'vitest';
import { PartyWalls, cutWalls, type WallSpan } from '../src/world/partyWalls.ts';

/** Murs d'un rectangle, extérieur à droite de a → b (contour dans le sens positif). */
function box(x0: number, z0: number, x1: number, z1: number, top: number): { pts: number[]; spans: WallSpan[] } {
  const pts = [x0, z0, x1, z0, x1, z1, x0, z1];
  const spans = [0, 1, 2, 3].map((i) => {
    const j = (i + 1) % 4;
    return { start: i * 6, count: 6, ax: pts[i * 2]!, az: pts[i * 2 + 1]!, bx: pts[j * 2]!, bz: pts[j * 2 + 1]!, topA: top, topB: top };
  });
  return { pts, spans };
}
const cuts = (me: ReturnType<typeof box>, others: Array<[ReturnType<typeof box>, number]>, top = 15) => {
  const p = new PartyWalls();
  p.add(me.pts, top);
  for (const [o, h] of others) p.add(o.pts, h);
  return cutWalls(me.spans, me.pts, 0, p);
};

describe('murs mitoyens', () => {
  const me = box(0, 0, 10, 12, 15);

  it('voisin plus haut : son mur commun disparaît, les trois autres restent', () => {
    const c = cuts(me, [[box(10, 0, 20, 12, 18), 18]]);
    expect(c).toHaveLength(1);
    expect(c[0]!.gone).toBe(true);
    expect(c[0]!.span.ax).toBe(10);
    expect(c[0]!.span.bx).toBe(10);
  });

  it('voisin plus bas : le haut du mur reste, sans fenêtre si l’essentiel est caché', () => {
    const c = cuts(me, [[box(10, 0, 20, 12, 10), 10]]);
    expect(c[0]).toMatchObject({ gone: false, blind: true });
    expect(c[0]!.from).toBeCloseTo(9.88, 2);
    expect(cuts(me, [[box(10, 0, 20, 12, 4), 4]])[0]).toMatchObject({ gone: false, blind: false });
  });

  it('mur en partie dégagé, ruelle ou immeuble seul : rien n’est retiré', () => {
    expect(cuts(me, [[box(10, 6, 20, 12, 18), 18]])).toHaveLength(0);
    expect(cuts(me, [[box(10.6, 0, 20, 12, 18), 18]])).toHaveLength(0);
    expect(cuts(me, [])).toHaveLength(0);
  });

  it('deux voisins qui se partagent le mur : caché jusqu’au plus bas', () => {
    const c = cuts(me, [[box(10, 0, 20, 6, 18), 18], [box(10, 6, 20, 12, 9), 9]]);
    expect(c[0]!.from).toBeCloseTo(8.88, 2);
  });
});
