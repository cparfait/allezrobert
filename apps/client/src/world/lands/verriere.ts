import { Color, IcosahedronGeometry, type Material, type Mesh } from 'three/webgpu';
import { DEFAULT_LOOK } from '@allezrobert/shared';
import { LowPolyRider } from '../../rider/lowPolyRider.ts';
import { box, part, template } from '../lowPolyKit.ts';
import type { SiteContext } from '../polySites.ts';
import {
  VERRIERE_APRON, VERRIERE_FLOOR, VERRIERE_INNER, VERRIERE_OUTER, VERRIERE_RING,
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
  const coach = template([
    part(box(0.38, 0.54, 0.24, 0, 1.11, 0), '#e0a14f'),
    ...[-1, 1].map((s) => part(box(0.145, 0.76, 0.17, s * 0.098, 0.44, 0), '#344350')),
    ...[-1, 1].map((s) => part(box(0.1, 0.38, 0.11, s * 0.23, 1.02, 0.08), '#97694e')),
    part(new IcosahedronGeometry(0.13, 1).translate(0, 1.52, 0), '#97694e'),
    part(box(0.28, 0.048, 0.24, 0, 1.62, 0.04), '#385963'),
  ]);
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
    c.mesh.put(coach, x + dx + 2.1, DECK, z + 5.2, 0.45, 1, 1, 1, WHITE);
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
  yield* verriereHall(c);
  yield* infield(c);
  yield* verriereExtras(c);
}
