import { describe, expect, it } from 'vitest';
import { FAR_M, MIN_LANE_W, Walkers, laneFrom, laneIndex, lanesOf, linkLanes, type LaneInput } from '../src/world/passersPlan.ts';
import { POSE_ROWS, STAND_ROW, WALK_FRAMES, armVertices, bakeWalk } from '../src/world/walkCycle.ts';
import { rng } from '../src/engine/noise.ts';
import { readFileSync } from 'node:fs';

/** Rue droite vers +z, bordure en x = 3, trottoir de largeur `w` du côté des x positifs. */
function side(w: number, o: Partial<LaneInput> = {}): LaneInput {
  const along = Array.from({ length: 31 }, (_, i) => i * 3);
  return {
    edge: along.flatMap((a) => [3, 10, a]), along, widths: along.map(() => w), shop: along.map(() => false),
    ux: along.map(() => 1), uz: along.map(() => 0), sign: 1, rows: [], groundAt: () => Number.NaN, blocked: () => false, ...o,
  };
}

describe('chemins des passants', () => {
  it('sur le trottoir, à distance de la bordure et du mur', () => {
    const [lane] = lanesOf(side(3));
    expect(lane?.length).toBeCloseTo(90);
    for (let i = 0; i < (lane?.pts.length ?? 0); i += 3) {
      const x = lane?.pts[i] as number;
      expect(x).toBeGreaterThan(3.9);
      expect(x).toBeLessThan(5.4);
      expect(lane?.pts[i + 1]).toBeCloseTo(10.12);
    }
    expect(lanesOf(side(MIN_LANE_W - 0.2))).toEqual([]);
  });

  it('entre les voitures garées et le mur', () => {
    const [lane] = lanesOf(side(4.5, { rows: [[30, 60]] }));
    for (let i = 0; i < (lane?.pts.length ?? 0); i += 3) {
      const z = lane?.pts[i + 2] as number;
      if (z >= 30 && z <= 60) expect(lane?.pts[i] as number).toBeGreaterThan(3 + 2.17 + 0.3);
    }
  });

  it('coupé par un mur ou une rue', () => {
    const lanes = lanesOf(side(3, { blocked: (_, z) => z > 40 && z < 50 }));
    expect(lanes).toHaveLength(2);
  });

  it('passe l’angle de la rue, pas la chaussée', () => {
    const a = laneFrom([0, 0, 0, 0, 0, 30]);
    const b = laneFrom([2, 0, 32, 30, 0, 32]);
    const c = laneFrom([-6, 0, 32, -30, 0, 32]);
    linkLanes([a, b, c], (x) => x < -1);
    expect(a.next[1]).toEqual({ lane: b, end: 0 });
    expect(c.next).toEqual([null, null]);
  });

  it('laissé libre par les terrasses', () => {
    const on = laneIndex([laneFrom([0, 0, 0, 0, 0, 30])]);
    expect(on(0.4, 12)).toBe(true);
    expect(on(0.6, 12)).toBe(false);
  });
});

describe('passants', () => {
  const lanes = [0, 20, 40, 60].map((x) => laneFrom(Array.from({ length: 41 }, (_, i) => [x, 0, i * 10 - 200]).flat(), 0.5));

  it('en nombre borné, et loin du coureur quand ils apparaissent en route', () => {
    const w = new Walkers(rng(3));
    w.set('t', lanes);
    w.update(0.1, 0, 0, 25);
    for (let i = 0; i < 40; i++) w.update(0.5, 0, 0, 25);
    expect(w.list.length).toBeGreaterThan(15);
    expect(w.list.length).toBeLessThanOrEqual(25);
    const before = new Set(w.list);
    for (let i = 0; i < 20; i++) {
      w.update(0.5, 0, i * 5, 25);
      for (const p of w.list) if (!before.has(p)) {
        expect(Math.hypot(p.x, p.z - i * 5)).toBeGreaterThan(55);
        expect(Math.hypot(p.x, p.z - i * 5)).toBeLessThan(FAR_M + 1);
        before.add(p);
      }
    }
    w.remove('t');
    expect(w.list).toEqual([]);
  });

  it('avancent au pas, sans saut, et font demi-tour au bout', () => {
    const w = new Walkers(rng(5));
    w.set('t', [laneFrom([0, 0, 0, 0, 0, 20], 1)]);
    w.update(0.1, 0, 10, 5);
    const at = new Map(w.list.map((p) => [p, [p.x, p.z] as const]));
    for (let i = 0; i < 600; i++) {
      w.update(0.05, 0, 10, 5);
      for (const p of w.list) {
        const o = at.get(p);
        if (o) expect(Math.hypot(p.x - o[0], p.z - o[1])).toBeLessThan(0.1);
        at.set(p, [p.x, p.z]);
        expect(p.z).toBeGreaterThanOrEqual(0);
        expect(p.z).toBeLessThanOrEqual(20);
      }
    }
  });

  it('quelques-uns saluent, une fois par rencontre', () => {
    const w = new Walkers(rng(7));
    w.set('t', lanes);
    const seen: unknown[] = [];
    w.onGreet = (p) => seen.push(p);
    for (let i = 0; i < 400; i++) w.update(0.1, 0, i * 0.7 - 150, 40);
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen).size).toBeGreaterThan(seen.length * 0.8);
  });
});

describe('pas des passants', () => {
  const dir = new URL('../public/models/crowd/', import.meta.url);
  const names = (JSON.parse(readFileSync(new URL('index.json', dir), 'utf8')) as { models: string[] }).models.filter((n) => n.startsWith('mpfb_'));

  it.each(names)('%s : pied au sol, bras reconnus, rien ne se déforme', (name) => {
    const meta = JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8')) as { vertexCount: number; indexCount: number; offsets: { position: number; normal: number; index: number } };
    const b = readFileSync(new URL(`${name}.bin`, dir));
    const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
    const n = meta.vertexCount;
    const pos = new Float32Array(buf, meta.offsets.position, n * 3);
    const index = new Uint32Array(buf, meta.offsets.index, meta.indexCount);
    let H = 0;
    for (let i = 1; i < pos.length; i += 3) H = Math.max(H, pos[i] as number);
    const { arms } = armVertices(pos, index, H);
    const share = arms.reduce((s, a) => s + a, 0) / n;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.5);
    const walk = bakeWalk(pos, new Float32Array(buf, meta.offsets.normal, n * 3), index).position;
    for (let row = 0; row < POSE_ROWS; row++) {
      let low = Infinity;
      let long = 0;
      const at = (i: number, c: number) => walk[(row * n + i) * 4 + c] as number;
      for (let i = 0; i < n; i++) low = Math.min(low, at(i, 1));
      for (let t = 0; t < index.length; t += 3)
        for (let e = 0; e < 3; e++) {
          const i = index[t + e] as number;
          const j = index[t + ((e + 1) % 3)] as number;
          const rest = Math.hypot(...[0, 1, 2].map((c) => (pos[i * 3 + c] as number) - (pos[j * 3 + c] as number)));
          long = Math.max(long, Math.hypot(at(i, 0) - at(j, 0), at(i, 1) - at(j, 1), at(i, 2) - at(j, 2)) - rest);
        }
      expect(low).toBeCloseTo(0, 5);
      // Bras levé : l'aisselle s'étire davantage.
      expect(long).toBeLessThan(row < WALK_FRAMES || row === STAND_ROW ? 0.12 : 0.3);
    }
  });
});
