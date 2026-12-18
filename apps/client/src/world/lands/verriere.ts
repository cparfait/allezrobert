import { Color, type Material, type Mesh } from 'three/webgpu';
import { DEFAULT_LOOK } from '@allezrobert/shared';
import { LowPolyRider } from '../../rider/lowPolyRider.ts';
import { box, part, template } from '../lowPolyKit.ts';
import type { SiteContext } from '../polySites.ts';
import {
  VERRIERE_APRON, VERRIERE_FENCE, VERRIERE_FLOOR, VERRIERE_INNER, VERRIERE_OUTER, VERRIERE_RING,
  verriereContour, verriereHeight,
} from './verriereTrack.ts';
import { verriereExtras } from './verriereInfield.ts';
import { verriereHall } from './verriereHall.ts';

const WHITE = new Color(0xffffff);
const { x, z, half, radius } = VERRIERE_RING;
const DECK = VERRIERE_FLOOR + 0.13;
const block = (w: number, h: number, d: number, tint: string) => template([part(box(w, h, d), tint)]);

const contour = verriereContour;

function* trackSurface(c: SiteContext): Generator<void> {
  const strips: ReadonlyArray<readonly [number, string]> = [
    [VERRIERE_APRON, '#92b8be'], [VERRIERE_INNER, '#c79565'],
    // Lignes UCI depuis le bord intérieur : noire (mesure) à 20 cm, rouge (sprinteurs) à 85 cm, bleue (stayers) au tiers
    // de la largeur (2,4 m sur 7,2 m), 5 cm de large chacune.
    [-3.0, '#252521'], [-2.95, '#c48d58'], [-2.4, '#9d342b'], [-2.35, '#c18b56'],
    [-1.76, '#c99664'], [-1.13, '#c6925e'], [-0.8, '#2b6380'], [-0.75, '#c6925e'], [-0.53, '#c89765'], [0.07, '#bf8753'],
    [0.6, '#c5915c'], [1.32, '#c99868'], [1.94, '#bd8858'],
    [2.61, '#c48f60'], [3.23, '#ca996a'], [3.85, '#d7c6a9'], [3.92, '#aa7950'],
    [VERRIERE_OUTER, '#aa7950'],
  ];
  for (let i = 0; i < strips.length - 1; i++) {
    const [inside, shade] = strips[i]!;
    const [outside] = strips[i + 1]!;
    const inner = contour(inside);
    const outer = contour(outside);
    const ink = new Color(shade);
    for (let j = 0; j < inner.length - 1; j++) {
      const [ax, az] = inner[j]!, [bx, bz] = inner[j + 1]!;
      const [cx, cz] = outer[j]!, [dx, dz] = outer[j + 1]!;
      const ay = verriereHeight(ax, inside), by = verriereHeight(bx, inside);
      const cy = verriereHeight(cx, outside), dy = verriereHeight(dx, outside);
      c.mesh.triUp(ax, ay, az, bx, by, bz, cx, cy, cz, ink);
      c.mesh.triUp(bx, by, bz, dx, dy, dz, cx, cy, cz, ink);
    }
    yield;
  }
  const edge = contour(VERRIERE_OUTER);
  const ivory = new Color('#e7e2d5');
  const structure = new Color('#6d7773');
  for (let i = 0; i < edge.length - 1; i++) {
    const [ax, az] = edge[i]!, [bx, bz] = edge[i + 1]!;
    const ay = verriereHeight(ax, VERRIERE_OUTER), by = verriereHeight(bx, VERRIERE_OUTER);
    for (const side of [1, -1]) {
      const [a, b] = side === 1 ? [i, i + 1] : [i + 1, i];
      const [px, pz] = edge[a]!, [qx, qz] = edge[b]!;
      const py = a === i ? ay : by, qy = a === i ? by : ay;
      c.mesh.tri(px, py, pz, qx, qy, qz, px, py + 0.82, pz, ivory);
      c.mesh.tri(px, py + 0.82, pz, qx, qy, qz, qx, qy + 0.82, qz, ivory);
      c.mesh.tri(px, DECK, pz, qx, DECK, qz, qx, qy, qz, structure);
      c.mesh.tri(px, DECK, pz, qx, qy, qz, px, py, pz, structure);
    }
  }
  // Ligne blanche du tour, posée sur toute la largeur du bois, au départ de l'itinéraire (d = 0, x − 1) : c'est la
  // ligne que comptent les épreuves de piste (game/trackRace.ts).
  const lineX = x - 1;
  const a = lineX - 0.10, b = lineX + 0.10;
  const h = (px: number, off: number) => verriereHeight(px, off) + 0.017;
  const p = z + radius + VERRIERE_INNER, q = z + radius + VERRIERE_OUTER - 0.04;
  const outer = VERRIERE_OUTER - 0.04;
  c.mesh.triUp(a, h(a, VERRIERE_INNER), p, b, h(b, VERRIERE_INNER), p, a, h(a, outer), q, WHITE);
  c.mesh.triUp(b, h(b, VERRIERE_INNER), p, b, h(b, outer), q, a, h(a, outer), q, WHITE);
  c.flush();
}

/**
 * Barrières : main courante en tubes au-dessus de la balustrade (côté public) et barrière basse autour du centre, en
 * retrait de la côte bleue, avec des panneaux pleins en bas et deux lisses (bandeau de sponsors : verriereHall.ts).
 */
function trackBarriers(c: SiteContext): void {
  const steel = new Color('#dfe4e8');
  const base = new Color('#26333f');
  /** Tube carré le long d'un contour, à la hauteur y(point). */
  const rail = (points: Array<[number, number]>, y: (j: number) => number, half: number, tall: number, tint: Color) => {
    const near = points.map(([px, pz]) => {
      const cx = Math.max(x - VERRIERE_RING.half, Math.min(x + VERRIERE_RING.half, px));
      const L = Math.hypot(px - cx, pz - z) || 1;
      return [(px - cx) / L, (pz - z) / L] as const;
    });
    for (let j = 0; j < points.length - 1; j++) {
      const corner = (k: number, s: number, v: number) => [points[k]![0] + near[k]![0] * half * s, y(k) + v * tall, points[k]![1] + near[k]![1] * half * s] as const;
      const ring = [[-1, 0], [-1, 1], [1, 1], [1, 0], [-1, 0]] as const;
      for (let e = 0; e < 4; e++) {
        const a = corner(j, ring[e]![0], ring[e]![1]), b = corner(j + 1, ring[e]![0], ring[e]![1]);
        const g = corner(j + 1, ring[e + 1]![0], ring[e + 1]![1]), h = corner(j, ring[e + 1]![0], ring[e + 1]![1]);
        c.mesh.tri(...a, ...g, ...b, tint);
        c.mesh.tri(...a, ...h, ...g, tint);
      }
    }
  };
  const edge = contour(VERRIERE_OUTER + 0.03);
  const top = edge.map(([px]) => verriereHeight(px, VERRIERE_OUTER) + 0.82);
  rail(edge, (j) => top[j]! + 0.3, 0.03, 0.05, steel);
  rail(edge, (j) => top[j]! + 0.14, 0.018, 0.03, steel);
  const inner = contour(VERRIERE_FENCE);
  rail(inner, () => DECK, 0.03, 0.62, base);
  rail(inner, () => DECK + 0.98, 0.03, 0.05, steel);
  rail(inner, () => DECK + 0.78, 0.018, 0.03, steel);
  const post = template([part(box(0.05, 1, 0.05, 0, 0.5), '#dfe4e8')]);
  // Un poteau tous les 1,6 m environ.
  const posts = (points: Array<[number, number]>, put: (px: number, pz: number, j: number) => void) => {
    let gone = 1.6;
    for (let j = 1; j < points.length; j++) {
      gone += Math.hypot(points[j]![0] - points[j - 1]![0], points[j]![1] - points[j - 1]![1]);
      if (gone < 1.6) continue;
      gone = 0;
      put(points[j]![0], points[j]![1], j);
    }
  };
  posts(edge, (px, pz, j) => c.mesh.put(post, px, top[j]!, pz, 0, 1, 0.32, 1, WHITE));
  posts(inner, (px, pz) => c.mesh.put(post, px, DECK, pz, 0, 1, 1.03, 1, WHITE));
  c.flush();
}

function* infield(c: SiteContext): Generator<void> {
  const edge = contour(VERRIERE_APRON);
  // Sol de salle de sport, bleu ardoise (vélodrome couvert, verriereHall.ts).
  const concrete = new Color('#3f5d72');
  for (let i = 0; i < edge.length - 1; i++) {
    const [ax, az] = edge[i]!, [bx, bz] = edge[i + 1]!;
    c.mesh.triUp(x, DECK, z, ax, DECK, az, bx, DECK, bz, concrete);
  }
  const mat = block(2.18, 0.025, 2.85, '#3c484b');
  const trainer = template([
    part(box(0.78, 0.08, 0.17, 0, 0.065, -0.53), '#252d30'),
    part(box(0.12, 0.23, 0.46, 0, 0.15, -0.53), '#303c3e'),
    part(box(0.23, 0.28, 0.27, 0.11, 0.20, -0.61), '#496f73'),
    part(box(0.24, 0.05, 0.32, 0, 0.04, 0.57), '#272f31'),
  ]);
  const bench = template([
    part(box(2.2, 0.12, 0.71, 0, 0.86, 0), '#d2d3c8'),
    ...[-0.88, 0.88].map((dx) => part(box(0.10, 0.84, 0.6, dx, 0.42, 0), '#394749')),
    part(box(0.51, 0.28, 0.43, -0.55, 1.06, 0), '#394e53'),
    part(box(0.31, 0.09, 0.35, 0.3, 0.965, 0.08), '#e0b56d'),
  ]);
  const crate = block(0.70, 0.39, 0.54, '#4d6668');
  const colours = ['#cf572e', '#e4bf54', '#428289', '#8362a0', '#b73448', '#5479a7'];
  for (let i = 0; i < colours.length; i++) {
    const px = x - 23 + i * 8.2, pz = z + 10;
    c.mesh.put(mat, px, DECK + 0.014, pz, 0, 1, 1, 1, WHITE);
    c.mesh.put(trainer, px, DECK + 0.027, pz, 0, 1, 1, 1, WHITE);
    c.mesh.put(crate, px - 1.6, DECK + 0.195, pz - 1.1, 0.09, 1, 1, 1, WHITE);
    const rider = new LowPolyRider({ ...DEFAULT_LOOK, jersey: colours[i]!, helmet: '#ecdfc7' }, { tubes: false, realBike: false });
    rider.setFootDown(false);
    rider.root.name = 'verriere-echauffement';
    rider.root.position.set(px, DECK + 0.071, pz);
    rider.update(i * 0.13, 82, 0, 'seated');
    c.moving.push({
      object: rider.root,
      step: (_time, dt) => rider.update(dt, 75 + i * 4, 0, 'seated'),
      dispose: () => rider.root.traverse((object) => {
        const mesh = object as Mesh;
        if (!mesh.isMesh || mesh.userData.shared) return;
        mesh.geometry.dispose();
        for (const material of Array<Material>().concat(mesh.material)) material.dispose();
      }),
    });
    yield;
  }
  for (const dx of [-17, 0, 17]) {
    c.mesh.put(bench, x + dx, DECK, z + 4.5, 0, 1, 1, 1, WHITE);
  }
  const teamBay = template([
    ...[-1.95, 1.95].flatMap((dx) => [-1.35, 1.35].map((dz) => part(box(0.095, 2.62, 0.095, dx, 1.31, dz), '#4a6264'))),
    part(box(4.28, 0.17, 3.05, 0, 2.67, 0), '#425e66'),
    part(box(4.28, 0.30, 0.1, 0, 2.53, 1.48), '#6e9a95'),
  ]);
  for (const dx of [-17, 0, 17]) {
    c.mesh.put(teamBay, x + dx, DECK, z - 7, 0, 1, 1, 1, WHITE);
    c.mesh.put(bench, x + dx, DECK, z - 7.3, 0, 1, 1, 1, WHITE);
  }
  c.flush();
}

export function* buildVerriere(c: SiteContext): Generator<void> {
  yield* trackSurface(c);
  trackBarriers(c);
  yield;
  yield* verriereHall(c);
  yield* infield(c);
  yield* verriereExtras(c);
}
