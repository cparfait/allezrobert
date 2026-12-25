import { describe, expect, it } from 'vitest';
import { TRADES, planShops, type RealShop } from '../src/world/shopPlan.ts';
import { buildShopSigns, type Glyphs } from '../src/world/shopSigns.ts';

/** Vitrine de 21 m le long de l'axe x, bâtiment du côté des z négatifs. */
const WALL = [0, 0, 21, 0, 4];
const length = (s: { ax: number; az: number; bx: number; bz: number }) => Math.hypot(s.bx - s.ax, s.bz - s.az);

describe('boutiques', () => {
  it('se partagent la façade, sans deux voisines du même métier, toujours les mêmes', () => {
    for (let i = 0; i < 60; i++) {
      const wall = [i * 100, 0, i * 100 + 21, 0, 4];
      const shops = planShops(wall);
      expect(shops).toHaveLength(3);
      expect(shops.reduce((s, x) => s + length(x), 0)).toBeCloseTo(21);
      for (let k = 1; k < shops.length; k++) expect(shops[k]?.trade).not.toBe(shops[k - 1]?.trade);
      for (const s of shops) expect(TRADES[s.trade].names).toContain(s.name);
      expect(planShops(wall)).toEqual(shops);
    }
  });

  it('métiers variés d’une rue à l’autre', () => {
    const seen = new Set(Array.from({ length: 120 }, (_, i) => planShops([i * 31, i * 17, i * 31 + 6, i * 17, 4])[0]?.trade));
    expect(seen.size).toBeGreaterThan(12);
  });

  it('les vraies, dans l’ordre de la rue ; ailleurs, pas de nom inventé', () => {
    const real: RealShop[] = [
      { x: 16, z: -5, trade: 'books', name: 'Librairie des Abbesses' },
      { x: 3, z: -4, trade: 'bakery', name: 'Le Grenier à Pain' },
      { x: 300, z: 0, trade: 'bank', name: 'Trop loin' },
    ];
    const shops = planShops([...WALL, 0, 60, 12, 60, 4], real);
    expect(shops.map((s) => s.name)).toEqual(['Le Grenier à Pain', 'Librairie des Abbesses']);
    expect(shops[0]?.bx as number).toBeLessThanOrEqual(shops[1]?.ax as number);
    expect(planShops(WALL, [])).toEqual([]);
  });
});

describe('enseignes', () => {
  const glyphs: Glyphs = () => ({ uv: [0, 0, 1, 1], width: 0.6 });
  it('tiennent dans la façade, lisibles depuis la rue, au-dessus du rez-de-chaussée', () => {
    const shops = planShops(WALL, [{ x: 10, z: -3, trade: 'grocery', name: 'Une épicerie au nom vraiment très très long' }]);
    const g = buildShopSigns(shops, { inBuilding: (_, z) => z < 0 }, () => 50, glyphs);
    const p = g?.getAttribute('position');
    const n = g?.getAttribute('normal');
    const u = g?.getAttribute('uv');
    expect(p && n && u).toBeTruthy();
    if (!p || !n || !u) return;
    for (let i = 0; i < p.count; i++) {
      expect(p.getX(i)).toBeGreaterThanOrEqual(0);
      expect(p.getX(i)).toBeLessThanOrEqual(21);
      expect(p.getY(i)).toBeGreaterThan(53);
      expect(p.getZ(i)).toBeGreaterThanOrEqual(-1e-6);
    }
    // Vue de la rue (depuis +z), la droite est du côté des x croissants : le texte n'est pas en miroir, et la face est devant.
    for (let i = 0; i < p.count; i += 6) {
      if (n.getZ(i) < 0.9) continue;
      expect((p.getX(i + 1) - p.getX(i)) * (u.getX(i + 1) - u.getX(i))).toBeGreaterThanOrEqual(0);
      const cross = (p.getX(i + 1) - p.getX(i)) * (p.getY(i + 2) - p.getY(i));
      expect(cross).toBeGreaterThan(0);
    }
  });
});
