/**
 * Générateur du Val des Lanternes (voir docs/VAL_DES_LANTERNES.md), monde du mode Poly tiré du générateur du Grand Nord
 * (tools/grand-nord, lui-même tiré du Pays de Robert) : écrit un monde au format des mondes réels (world.json,
 * tiles/*.json + .lo/.hi.u16, routes/*.json, graph.json, places.json) dans apps/client/public/worlds/val-des-lanternes,
 * puis lance les contrôles automatiques (verify.ts).
 *
 *   cd apps/server && ISLAND_OUT=D:/zzCACHE_ALLEZROBERT/zones-travail/val-des-lanternes pnpm exec tsx ../../tools/val-des-lanternes/src/build.ts
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { RouteData, WorldMeta, WorldTile } from '../../../packages/shared/src/route.ts';
import { ANNEAU, CAP, GLACIER, HARBOURS, ISLAND, MASSIF, SPOTS, TOWNS, VERRIERE, anneauLoop, capE, coastPoint, inGlacier, inHarbour, inLake, inRiver, mountainous, riverBeds, shoreDist, terrain, type Vec2 } from './design.ts';
import { VERRIERE_RING, VERRIERE_ROUTE } from '../../../apps/client/src/world/lands/verriereTrack.ts';
import { chaikin, clipPolygon, clipPolyline, polygonArea, resample, type Vec3 } from './geom.ts';
import { forestMask, lakes, parcels, shoreAreas, waterways, type LandCtx } from './land.ts';
import { fbm, rng } from './noise.ts';
import { CELL, CLASSES, CLASS_BY_RANK, Grid, type RoadClass } from './planner.ts';
import { runPool } from './pool.ts';
import { ATTRIBUTION, RoadIndex, buildGraph, cleanRoads, joinCrossings, nearestOn, smoothProfiles, unifyEnds, makeRoad, nodeHeight, profile, r2, snapEnds, type Road, type RoadSpec } from './roads.ts';
import { GRAVELLY, planRoute, timedSegments, type RouteSpec } from './routes.ts';
import { harbourPoint, portRoads } from './ports.ts';
import { refill } from '../../grand-nord/src/refill.ts';
import { encodeRoute } from '../../../packages/shared/src/routeCodec.ts';
import { ANNEAU_GATES, Builder, farmBuildings, farmSites, landmarks, roadsideHouses, seasideBuildings, townCentre, townLayout, type TownLayout } from './settle.ts';
import type { Area } from './types.ts';
import { verifyWorld } from './verify.ts';
import { switchbacks } from './climb.ts';
import { publishIsland } from './catalogue.ts';

/** Dossier du monde ; ISLAND_OUT : essai ailleurs (catalogue et cartes du jeu laissés tels quels). */
const TRIAL = process.env.ISLAND_OUT;
const OUT = TRIAL ? resolve(TRIAL) : resolve(import.meta.dirname, '../../../apps/client/public/worlds', ISLAND.id);
const T = ISLAND.tileSizeM;
const log = (s: string) => console.log(`[${((Date.now() - T0) / 1000).toFixed(0).padStart(4)} s] ${s}`);
const T0 = Date.now();

// ── 1. Routes dessinées : Anneau, rues des villes, front de mer ──

export function designedRoads(): { roads: Road[]; layouts: TownLayout[]; anneau: Road; velodrome: Road; gates: Array<{ p: Vec2; y: number; dir: Vec2; town?: string }> } {
  const anneau = makeRoad({ id: 'anneau', name: 'Circuit des Lanternes', kind: 'tertiary', width: ANNEAU.widthM, pts: anneauLoop(2), loop: true, designed: true, gmax: 0.01 });
  for (const p of anneau.pts) p[1] = ANNEAU.level;
  const layouts = TOWNS.map((t, k) => townLayout(t, k));
  const roads: Road[] = [anneau];
  const gates: Array<{ p: Vec2; y: number; dir: Vec2; town?: string }> = [];
  for (const lay of layouts) {
    const rs = lay.specs.map((s) => makeRoad(s));
    // Rues secondaires posées sur les rues principales (raccords en T).
    // (sur la rue principale, le boulevard ou les planches en priorité, sinon sur la rue la plus proche).
    const main = rs.filter((r) => /-(main|boulevard|planches)$/.test(r.id));
    for (const r of rs) if (!main.includes(r)) snapEnds(r, main, rs.filter((o) => o !== r));
    roads.push(...rs);
    for (const g of lay.gates) {
      // Altitude de la rue à la porte.
      let best: Vec3 | null = null;
      let inner: Vec3 | null = null;
      for (const r of rs)
        for (const [p, q] of [[r.pts[0]!, r.pts[Math.min(5, r.pts.length - 1)]!], [r.pts[r.pts.length - 1]!, r.pts[Math.max(0, r.pts.length - 6)]!]] as const)
          if (!best || Math.hypot(p[0] - g[0], p[2] - g[1]) < Math.hypot(best[0] - g[0], best[2] - g[1])) {
            best = p;
            inner = q;
          }
      gates.push({ p: [best![0], best![2]], y: best![1], dir: [best![0] - inner![0], best![2] - inner![2]], town: lay.town.id });
    }
  }
  // Col des Lanternes : montée en lacets depuis Les Lanternes, descente en lacets vers le val de la Sorne, route du Pic.
  const wet = (x: number, z: number) => inLake(x, z, 1.5) || inRiver(x, z, 25) || shoreDist(x, z) < 150;
  const col = saddle();
  const colY = terrain(col[0], col[1]);
  const lc = gates.filter((g) => g.town === 'les-lanternes').sort((a, b) => Math.hypot(a.p[0] - col[0], a.p[1] - col[1]) - Math.hypot(b.p[0] - col[0], b.p[1] - col[1]))[0]!;
  lc.town = 'les-lanternes-montee'; // porte réservée à la montée (le réseau passe par les autres)
  const axis: Vec2 = [MASSIF.mont[0] - MASSIF.phare[0], MASSIF.mont[1] - MASSIF.phare[1]];
  const al = Math.hypot(axis[0], axis[1]);
  // Départ dans le prolongement d'une rue (pas d'épingle au raccord).
  const ahead = (g: { p: Vec2; dir: Vec2 }, m: number): Vec2 => {
    const l = Math.hypot(g.dir[0], g.dir[1]) || 1;
    return [g.p[0] + (g.dir[0] / l) * m, g.p[1] + (g.dir[1] / l) * m];
  };
  // Routes du col en lacets (climb.ts) : pente régulière d'environ 6,5 %, épingles arrondies. Au col, carrefour des
  // trois routes : montée sud depuis Le Planay, descente nord vers la vallée de l'Aber, route de l'Observatoire.
  // Pied nord : point de la vallée de l'Aber (hors du lit), ≥ 380 m sous le col, le plus proche du col.
  const aber = riverBeds().find((b) => b.river.id === 'la-sorne')!;
  let foot: Vec2 = aber.pts[Math.floor(aber.pts.length / 2)]!;
  for (let k = 0; k < aber.pts.length; k += 5) {
    const [x, z] = aber.pts[k]!;
    const a = aber.pts[Math.max(0, k - 1)]!;
    const b = aber.pts[Math.min(aber.pts.length - 1, k + 1)]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    // Rive côté col.
    const nx = -(b[1] - a[1]) / l;
    const nz = (b[0] - a[0]) / l;
    const s = (col[0] - x) * nx + (col[1] - z) * nz > 0 ? 1 : -1;
    const q: Vec2 = [x + nx * s * (aber.chan[k]! + 260), z + nz * s * (aber.chan[k]! + 260)];
    if (terrain(q[0], q[1]) < colY - 380 && shoreDist(q[0], q[1]) > 400 && Math.abs(q[0] - col[0]) < 700) {
      foot = q;
      break;
    }
  }
  const lacets = (from: Vec2, to: Vec2, grade: number, half: number, straight?: number): Vec2[] => simplifyPath(switchbacks(from, to, { grade, halfWidth: half, turn: 30, blocked: wet, straight }), 3);
  const toFoot = Math.hypot(foot[0] - col[0], foot[1] - col[1]) || 1;
  // Arrivée au col dans l'axe de la descente nord (sans boucle ni demi-tour au sommet) : les lacets visent un point
  // 90 m au sud du col, puis la route file droit au col.
  const colS: Vec2 = [col[0] - ((foot[0] - col[0]) / toFoot) * 90, col[1] - ((foot[1] - col[1]) / toFoot) * 90];
  const southPts = [lc.p, ...lacets(ahead(lc, 60), colS, 0.062, 420), col];
  // Versant nord : départ du col droit vers le pied (prolongement de la montée sud, sans revenir sur elle). Sous le
  // col, la paroi de la combe de Nordvik (≈ 50 %, design.ts) : vrais lacets serrés et superposés (≈ 8 % sur les
  // lacets, ≈ 11 % en moyenne avec les épingles), qui ne s'écartent que de 160 m de l'axe : sept ou huit épingles à
  // flanc de paroi, à 60 ou 70 m l'une de l'autre. Le fond de la combe (≤ 11 %) se monte tout droit.
  const leadN: Vec2 = [col[0] + ((foot[0] - col[0]) / toFoot) * 60, col[1] + ((foot[1] - col[1]) / toFoot) * 60];
  const northPts = lacets(foot, leadN, 0.07, 380).reverse();
  const sudPath = fillet(southPts, 16);
  const nordPath = fillet([col, ...northPts], 16);
  const sudRoad = makeRoad({ id: 'col-sud', name: 'Route du Col des Lanternes', kind: 'tertiary', width: 6, pts: sudPath, designed: true, gmax: 0.12, smooth: 0, y0: lc.y, y1: colY });
  const ySud = (p: Vec2) => nearestOn(sudRoad, p[0], p[1]).y;
  const colRoads = [sudRoad, makeRoad({ id: 'col-nord', name: 'Route du Col des Lanternes', kind: 'tertiary', width: 6, pts: nordPath, designed: true, gmax: 0.12, smooth: 0, y0: ySud(nordPath[0]!), y1: terrain(nordPath[nordPath.length - 1]![0], nordPath[nordPath.length - 1]![1]) })];
  const colTop: Vec3 = colRoads[0]!.pts[colRoads[0]!.pts.length - 1]!;
  const footEnd: Vec3 = colRoads[1]!.pts[colRoads[1]!.pts.length - 1]!;
  const fp = colRoads[1]!.pts[Math.max(0, colRoads[1]!.pts.length - 8)]!;
  roads.push(...colRoads);
  gates.push({ p: [footEnd[0], footEnd[2]], y: footEnd[1], dir: [footEnd[0] - fp[0], footEnd[2] - fp[2]], town: 'col-nord' });
  gates.push({ p: [colTop[0], colTop[2]], y: colTop[1], dir: [axis[0] / al, axis[1] / al], town: 'col' });
  for (const g of ANNEAU_GATES) {
    let best = anneau.pts[0]!;
    for (const p of anneau.pts) if (Math.hypot(p[0] - g[0], p[2] - g[1]) < Math.hypot(best[0] - g[0], best[2] - g[1])) best = p;
    const out: Vec2 = [g[0] - ANNEAU.cx - Math.sign(g[0] - ANNEAU.cx) * Math.min(Math.abs(g[0] - ANNEAU.cx), ANNEAU.half), g[1] - ANNEAU.cz];
    gates.push({ p: [best[0], best[2]], y: best[1], dir: out, town: 'anneau' });
  }
  // Rives du lac : routes dessinées à 260 m de l'eau, de Port-Verrier à Port-Sorne (nord) et à Port-Clair (sud).
  const pv = TOWNS.find((t) => t.id === 'port-verrier')!;
  const pvAng = Math.atan2(pv.z, pv.x);
  /** Porte d'une ville la plus proche d'un point, réservée à cette route. */
  const takeGate = (town: string, near: Vec2) => {
    const g = gates.filter((q) => q.town === town).sort((a, b) => Math.hypot(a.p[0] - near[0], a.p[1] - near[1]) - Math.hypot(b.p[0] - near[0], b.p[1] - near[1]))[0]!;
    g.town = `${town}-rive`;
    return g;
  };
  const shoreRoad = (id: string, name: string, a0: number, a1: number, from: string, to: string) => {
    const mid = Array.from({ length: 121 }, (_, k) => coastPoint(a0 + ((a1 - a0) * k) / 120, 260));
    const ga = takeGate(from, mid[0]!);
    const gb = takeGate(to, mid[mid.length - 1]!);
    const pts = [ga.p, ...mid, gb.p];
    const r = makeRoad({ id, name, kind: 'tertiary', width: 6, pts, designed: true, gmax: 0.08, smooth: 2, y0: ga.y, y1: gb.y });
    roads.push(r);
    const [p0, p1, q0, q1] = [r.pts[0]!, r.pts[3]!, r.pts[r.pts.length - 1]!, r.pts[r.pts.length - 4]!];
    gates.push({ p: [p0[0], p0[2]], y: p0[1], dir: [p0[0] - p1[0], p0[2] - p1[2]], town: `${id}-a` });
    gates.push({ p: [q0[0], q0[2]], y: q0[1], dir: [q0[0] - q1[0], q0[2] - q1[2]], town: `${id}-b` });
  };
  const ps = TOWNS.find((t) => t.id === 'port-sorne')!;
  const pc = TOWNS.find((t) => t.id === 'port-clair')!;
  const psAng = Math.atan2(ps.z, ps.x) + 2 * Math.PI;
  const pcAng = Math.atan2(pc.z, pc.x);
  shoreRoad('rive-nord', 'Route de la Rive Nord', pvAng + 0.17, psAng - 0.06, 'port-verrier', 'port-sorne');
  shoreRoad('rive-sud', 'Route de la Rive Sud', pvAng - 0.075, pcAng + 0.06, 'port-verrier', 'port-clair');
  // Montées de Pralune (depuis Clairval) et du refuge du Glacier (depuis Pont-du-Glacier) : lacets dessinés.
  const climbRoad = (id: string, name: string, fromTown: string, to: Vec2, toGate: string | null, grade: number, half: number) => {
    const g = gates.filter((q) => q.town === fromTown).sort((a, b) => Math.hypot(a.p[0] - to[0], a.p[1] - to[1]) - Math.hypot(b.p[0] - to[0], b.p[1] - to[1]))[0]!;
    g.town = `${fromTown}-montee`;
    let end = to;
    let endY = terrain(to[0], to[1]);
    if (toGate) {
      const h = gates.filter((q) => q.town === toGate).sort((a, b) => Math.hypot(a.p[0] - g.p[0], a.p[1] - g.p[1]) - Math.hypot(b.p[0] - g.p[0], b.p[1] - g.p[1]))[0]!;
      h.town = `${toGate}-montee`;
      end = h.p;
      endY = h.y;
    }
    const path = fillet([g.p, ...lacets(ahead(g, 60), end, grade, half)], 16);
    const r = makeRoad({ id, name, kind: 'tertiary', width: 6, pts: path, designed: true, gmax: 0.12, smooth: 0, y0: g.y, y1: endY });
    roads.push(r);
    const e = r.pts[r.pts.length - 1]!;
    const e1 = r.pts[Math.max(0, r.pts.length - 8)]!;
    if (!toGate) gates.push({ p: [e[0], e[2]], y: e[1], dir: [e[0] - e1[0], e[2] - e1[2]], town: `${id}-haut` });
  };
  const pr = TOWNS.find((t) => t.id === 'pralune')!;
  {
    // Route de Pralune : suit le vallon régulier depuis Clairval (pas de lacets).
    const g = gates.filter((q) => q.town === 'clairval').sort((a, b) => Math.hypot(a.p[0] - pr.x, a.p[1] - pr.z) - Math.hypot(b.p[0] - pr.x, b.p[1] - pr.z))[0]!;
    g.town = 'clairval-montee';
    const h = gates.filter((q) => q.town === 'pralune').sort((a, b) => Math.hypot(a.p[0] - g.p[0], a.p[1] - g.p[1]) - Math.hypot(b.p[0] - g.p[0], b.p[1] - g.p[1]))[0]!;
    h.town = 'pralune-montee';
    const path = fillet([g.p, ahead(g, 80), [-1500, 6950], [-500, 6600], h.p], 60);
    roads.push(makeRoad({ id: 'route-de-pralune', name: 'Route de Pralune', kind: 'tertiary', width: 6, pts: path, designed: true, gmax: 0.11, smooth: 3, y0: g.y, y1: h.y }));
  }
  {
    // Route du Refuge : suit le vallon du glacier depuis Pont-du-Glacier.
    const g = gates.filter((q) => q.town === 'pont-du-glacier').sort((a, b) => Math.hypot(a.p[0] - SPOTS.refuge[0], a.p[1] - SPOTS.refuge[1]) - Math.hypot(b.p[0] - SPOTS.refuge[0], b.p[1] - SPOTS.refuge[1]))[0]!;
    g.town = 'pont-du-glacier-montee';
    const path = fillet([g.p, ahead(g, 80), [12900, -900], [14000, -1250], [14700, -1900], SPOTS.refuge], 60);
    const r = makeRoad({ id: 'route-du-refuge', name: 'Route du Refuge', kind: 'tertiary', width: 5.5, pts: path, designed: true, gmax: 0.11, smooth: 3, y0: g.y, y1: terrain(SPOTS.refuge[0], SPOTS.refuge[1]) });
    roads.push(r);
    const e = r.pts[r.pts.length - 1]!;
    const e1 = r.pts[r.pts.length - 8]!;
    gates.push({ p: [e[0], e[2]], y: e[1], dir: [e[0] - e1[0], e[2] - e1[2]], town: 'route-du-refuge-haut' });
  }
  // Vélodrome de la Verrière : anneau de 250 m (bois, dessiné par le client), relié au réseau par sa porte sud.
  const vr = VERRIERE_RING;
  const vring: Vec2[] = [];
  for (let i = 0; i < 27; i++) vring.push([vr.x - vr.half + (2 * vr.half * i) / 27, vr.z + vr.radius]);
  for (let i = 0; i < 36; i++) vring.push([vr.x + vr.half + vr.radius * Math.cos(Math.PI / 2 - (Math.PI * i) / 36), vr.z + vr.radius * Math.sin(Math.PI / 2 - (Math.PI * i) / 36)]);
  for (let i = 0; i < 27; i++) vring.push([vr.x + vr.half - (2 * vr.half * i) / 27, vr.z - vr.radius]);
  for (let i = 0; i < 36; i++) vring.push([vr.x - vr.half + vr.radius * Math.cos(-Math.PI / 2 - (Math.PI * i) / 36), vr.z + vr.radius * Math.sin(-Math.PI / 2 - (Math.PI * i) / 36)]);
  const velodrome = makeRoad({ id: 'velodrome', name: 'Piste de la Verrière', kind: 'cycleway', width: 6, surface: 'wood', pts: vring, loop: true, designed: true, gmax: 0.01 });
  for (const p of velodrome.pts) p[1] = VERRIERE.level + 0.17;
  roads.push(velodrome);
  const vStart = velodrome.pts.reduce((b, p) => (Math.hypot(p[0] - vr.x, p[2] - (vr.z + vr.radius)) < Math.hypot(b[0] - vr.x, b[2] - (vr.z + vr.radius)) ? p : b));
  gates.push({ p: [vStart[0], vStart[2]], y: vStart[1], dir: [0, 1], town: 'velodrome' });
  return { roads, layouts, anneau, gates, velodrome };
}

// ── 2. Grille de tracé ──

/** Méandres et petites routes : 1 = valeurs du jeu. */
const MEANDER_K = Number(process.env.ISLAND_MEANDER ?? 1);
/** Écart (m) d'une courbe à sa corde sous lequel elle peut devenir une ligne droite ; 0 : aucune. */
const STRAIGHT_M = Number(process.env.ISLAND_STRAIGHT ?? 24);
const MESH_M = Number(process.env.ISLAND_MESH ?? 2100);
const TRACK_WOB = Number(process.env.ISLAND_TRACK_WOB ?? 0.4);
/** Coût qui varie d'un endroit à l'autre : les routes serpentent au lieu de filer droit (amplitude, taille en m). */
const WOB = Number(process.env.ISLAND_WOB ?? 0.38);
const WOB_M = Number(process.env.ISLAND_WOB_M ?? 440);

export async function planningGrid(designed: Road[], gates: Array<{ p: Vec2; dir: Vec2 }>, farms: Array<{ x: number; z: number; gate: Vec2 }>): Promise<Grid> {
  const grid = new Grid(ISLAND.minX, ISLAND.minZ, ISLAND.maxX - ISLAND.minX, ISLAND.maxZ - ISLAND.minZ);
  const bands = 48;
  const rows = Math.ceil(grid.m / bands);
  const parts = await runPool<Float32Array>(
    null,
    Array.from({ length: Math.ceil(grid.m / rows) }, (_, b) => ({ type: 'grid', x0: grid.x0, z0: grid.z0, n: grid.n, j0: b * rows, j1: Math.min(grid.m, (b + 1) * rows), cell: CELL })),
  );
  parts.forEach((p, b) => grid.h.set(p, b * rows * grid.n));
  for (let j = 0; j < grid.m; j++)
    for (let i = 0; i < grid.n; i++) {
      const c = j * grid.n + i;
      const x = grid.x0 + (i + 0.5) * CELL;
      const z = grid.z0 + (j + 0.5) * CELL;
      const sd = shoreDist(x, z);
      if (sd < 60 || inLake(x, z, 1.25) || inHarbour(x, z, 25) || inGlacier(x, z, 60)) grid.water[c] = 1;
      else if (inRiver(x, z, 4)) grid.water[c] = 2;
      grid.wob[c] = 1 + WOB * Math.max(-0.75, Math.min(1.6, 2.2 * fbm(x / WOB_M, z / WOB_M, 2, 61)));
    }
  // Villes, Anneau et cours de ferme réservés : on n'y passe que par les rues dessinées.
  const reserve = (x: number, z: number, r: number) => {
    const c0 = grid.cellAt(x - r, z - r);
    const c1 = grid.cellAt(x + r, z + r);
    for (let j = Math.floor(c0 / grid.n); j <= Math.floor(c1 / grid.n); j++)
      for (let i = c0 % grid.n; i <= c1 % grid.n; i++) {
        const cx = grid.x0 + (i + 0.5) * CELL;
        const cz = grid.z0 + (j + 0.5) * CELL;
        if (Math.hypot(cx - x, cz - z) <= r) grid.block[j * grid.n + i] = 1;
      }
  };
  for (const t of TOWNS) {
    if (t.seaside) {
      const ang = Math.atan2(t.z, t.x);
      for (let a = ang - 0.045; a <= ang + 0.14; a += 0.002) for (let inset = 0; inset <= 1320; inset += 15) reserve(...coastPoint(a, inset), 12);
    } else reserve(t.x, t.z, t.r * 1.05);
  }
  for (let x = ANNEAU.cx - ANNEAU.half; x <= ANNEAU.cx + ANNEAU.half; x += 20) reserve(x, ANNEAU.cz, ANNEAU.radius + 30);
  reserve(VERRIERE.x, VERRIERE.z, VERRIERE.r0);
  for (const f of farms) reserve(f.x, f.z, 42);
  for (const r of designed) for (let k = 0; k < r.pts.length; k += 4) reserve(r.pts[k]![0], r.pts[k]![2], r.width / 2 + 14);
  // Portes libres ; coordonnées exactes ; couloir de sortie dans le prolongement de la rue (≤ 500 m).
  const all = [...gates.map((q) => ({ p: q.p, dir: q.dir })), ...farms.map((f) => ({ p: f.gate, dir: [f.gate[0] - f.x, f.gate[1] - f.z] as Vec2 }))];
  const reserved = grid.block.slice();
  for (const { p: g, dir } of all) {
    const c = grid.cellAt(g[0], g[1]);
    grid.block[c] = 0;
    grid.exact.set(c, g);
    grid.forced.add(c);
    const l = Math.hypot(dir[0], dir[1]) || 1;
    for (let s = CELL / 2; s <= 600; s += CELL / 2) {
      const k = grid.cellAt(g[0] + (dir[0] / l) * s, g[1] + (dir[1] / l) * s);
      if (!reserved[k] && s > 2 * CELL) break;
      grid.block[k] = 0;
    }
  }
  return grid;
}

// ── 3. Réseau tracé ──

export interface Plan {
  grid: Grid;
  failed: string[];
}

export function connect(P: Plan, a: Vec2, b: Vec2, classes: RoadClass[], label: string, box = 160): boolean {
  const s = P.grid.cellAt(a[0], a[1]);
  const g = P.grid.cellAt(b[0], b[1]);
  if (s === g) return true;
  // Arrivée déjà prise par une route : on rejoint celle-ci à moins de 500 m, en T (jamais en biseau).
  const grid = P.grid;
  const [gx, gz] = grid.center(g);
  const goal = grid.occ[g] ? (c: number) => grid.occ[c]! > 0 && Math.hypot(grid.center(c)[0] - gx, grid.center(c)[1] - gz) < 500 : g;
  for (const cls of classes) {
    const path = P.grid.search(s, goal, cls, { box, toward: g });
    if (path) {
      P.grid.commit(path, cls, label);
      return true;
    }
  }
  // Diagnostic : la contrainte qui bloque (raccords francs, pente, emprise de recherche).
  const c0 = classes[classes.length - 1]!;
  const why = [
    P.grid.search(s, goal, c0, { box, loose: true, toward: g }) ? 'raccords' : '',
    P.grid.search(s, goal, { ...c0, gmax: c0.gmax * 2 }, { box, toward: g }) ? 'pente' : '',
    P.grid.search(s, goal, c0, { box: box * 2, toward: g }) ? 'emprise' : '',
  ].filter(Boolean);
  P.failed.push(`${label} ${a.map(Math.round).join(',')} → ${b.map(Math.round).join(',')} (${why.join(', ') || '?'})`);
  return false;
}

/** Rejoint la route la plus proche (de rang ≥ `minRank`). */
export function spur(P: Plan, a: Vec2, cls: RoadClass, minRank: number, label: string, box = 150): boolean {
  const s = P.grid.cellAt(a[0], a[1]);
  const grid = P.grid;
  const path = grid.search(s, (c) => grid.occ[c]! >= minRank, cls, { box, maxExp: 3_000_000 });
  if (!path) {
    P.failed.push(`${label} ${a.map(Math.round).join(',')}`);
    return false;
  }
  grid.commit(path, cls, label);
  return true;
}

function nearestGate(gates: Array<{ p: Vec2; town?: string }>, town: string, toward: Vec2): Vec2 {
  let best: Vec2 | null = null;
  let bd = Infinity;
  for (const g of gates) {
    if (g.town !== town) continue;
    const d = Math.hypot(g.p[0] - toward[0], g.p[1] - toward[1]);
    if (d < bd) {
      bd = d;
      best = g.p;
    }
  }
  return best!;
}

/** Point de la vallée du col : le plus bas sur la ligne entre les deux sommets. */
export function saddle(): Vec2 {
  const [ax, az] = MASSIF.phare;
  const [bx, bz] = MASSIF.mont;
  let best: Vec2 = [ax, az];
  let bh = Infinity;
  for (let t = 0.15; t <= 0.85; t += 0.01) {
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    const h = terrain(x, z);
    if (h < bh) {
      bh = h;
      best = [x, z];
    }
  }
  return best;
}

type Trail = { name: string; mtb?: boolean; seed?: number } & ({ at: Vec2; r: number; n: number } | { line: Vec2[] });
const shorePath = (from: number, to: number, n: number, inset: number): Vec2[] => Array.from({ length: n + 1 }, (_, k) => coastPoint(from + ((to - from) * k) / n, inset));

/** Pistes gravel et sentiers VTT : boucles (centre, rayon) et traversées (points de passage). */
const TRAILS: Trail[] = [
  { name: 'Chemin des Vignes', line: [[-7400, -700], [-5600, -500], [-4200, -350]] },
  { name: 'Chemin de la Sorne', line: [[-6200, -9250], [-2000, -9600], [1800, -9450]] },
  { name: 'Chemin du Val Clair', line: [[-6000, 8950], [-3000, 8700], [300, 9250]] },
  { name: 'Chemin du Glacier', line: [[12100, -2350], [12750, -2650]] },
  { name: 'Chemin des Vergers', line: [[-8800, 1550], [-7600, 1700], [-6600, 1550]] },
  { name: 'Chemin de la Lanterne', line: [[-1500, 1150], [1500, 700], [4500, 300]] },
  { name: 'Sentier de la Sorne', mtb: true, line: [[-6500, -9900], [-4000, -10200], [-1500, -10050]] },
  { name: 'Descente des Lanternes', mtb: true, line: [[3700, -3600], [3500, -2500], [3300, -1500]] },
  { name: 'Sentier des Mélèzes', mtb: true, line: [[3000, 700], [5500, 450], [7800, 50]] },
  { name: 'Sentier des Moraines', mtb: true, at: [10200, -1050], r: 420, n: 7 },
  { name: 'Sentier de la Dent', mtb: true, at: [-3700, 3200], r: 420, n: 7 },
  { name: 'Cyclo-cross des Lanternes', at: SPOTS.cycloCross, r: 300, n: 6, seed: 1 },
  { name: 'Bike park de Pralune', mtb: true, line: [[2300, 5450], [1700, 5800], [1250, 6450]] },
];

/**
 * Matière et largeur des chemins, tronçon après tronçon (jamais deux pareils à la suite) : stabilisé (gravel), pierre
 * (pebblestone), gravier fin (fine_gravel), pavés (cobblestone), terre (dirt), tourbe (earth), sable (sand),
 * mousses (grass), roche (rock). Les sentiers restent étroits, quelques chemins s'ouvrent à 4,4 m.
 */
const SKIN: Record<string, Array<[surface: string, width: number]>> = {
  'Chemin des Vignes': [['fine_gravel', 3.6], ['gravel', 3], ['pebblestone', 3.2]],
  'Chemin de la Sorne': [['gravel', 3.6], ['fine_gravel', 4.2], ['pebblestone', 2.8]],
  'Chemin du Val Clair': [['fine_gravel', 3.6], ['gravel', 3.2], ['fine_gravel', 4.4]],
  'Chemin du Glacier': [['pebblestone', 3], ['gravel', 2.6], ['fine_gravel', 3.4]],
  'Chemin des Vergers': [['fine_gravel', 3.4], ['gravel', 2.8]],
  'Chemin de la Lanterne': [['fine_gravel', 4.2], ['gravel', 3.4], ['fine_gravel', 3.6]],
  'Sentier de la Sorne': [['rock', 2.2], ['dirt', 2], ['grass', 2.6]],
  'Descente des Lanternes': [['dirt', 2.2], ['rock', 2.6], ['earth', 2]],
  'Sentier des Mélèzes': [['earth', 2.2], ['dirt', 2], ['rock', 2.4]],
  'Sentier des Moraines': [['rock', 2.2], ['earth', 2], ['grass', 2.4]],
  'Sentier de la Dent': [['dirt', 2.2], ['earth', 1.9], ['grass', 2.6]],
  'Cyclo-cross des Lanternes': [['grass', 3], ['sand', 2.8], ['earth', 2.6], ['grass', 3.2]],
  'Bike park de Pralune': [['dirt', 2.4], ['earth', 2.2], ['rock', 2.4]],
};

const LANE_NAMES = ['des Tilleuls', 'du Vieux Pressoir', 'des Quatre Vents', 'de la Croix Blanche', 'des Mélèzes', 'des Gentianes', 'du Lavoir', 'de la Butte', 'des Noyers', 'du Grand Pré', 'de la Source', 'des Sorbiers', 'du Moulin Brûlé', 'des Chamois', 'des Myrtilles', 'du Calvaire', 'de la Fruitière', 'des Marmottes', 'du Pont Neuf', 'de la Forge', 'des Ardoisiers', 'du Coteau', 'des Châtaigniers', 'des Bruyères', 'du Pin Creux', 'de la Mare', 'des Edelweiss', 'du Berger'];

const MESH_NAMES = new Set([...LANE_NAMES.map((n) => `Route ${n}`), 'Chemin rural']);

/**
 * Petites routes du maillage qui ne tiennent pas les contrôles (verify.ts) : raccord en biseau, croisement sans carrefour,
 * creux ou pente trop forts, bout isolé. Elles sont retirées ; les autres routes ne bougent pas.
 */
export function pruneMesh(roads: Road[], profiles: boolean): Road[] {
  let list = roads;
  const mesh = (r: Road) => MESH_NAMES.has(r.name);
  for (let pass = 0; pass < 12; pass++) {
    const graph = buildGraph(list);
    const bad = new Set<Road>();
    const near = (r: Road, x: number, z: number) => r.pts.some((p) => Math.hypot(p[0] - x, p[2] - z) < 2.5);
    const drop = (name: string, x: number, z: number, island = false) => {
      if (!MESH_NAMES.has(name) && !island) return false;
      const r = list.find((q) => q.name === name && !bad.has(q) && near(q, x, z));
      if (r) bad.add(r);
      return !!r;
    };
    const node = (n: number): [number, number] => [graph.nodes[n * 3]!, graph.nodes[n * 3 + 2]!];
    // Biseaux.
    const dirs = new Map<number, Array<{ a: number; e: number }>>();
    graph.edges.forEach((e, ei) => {
      const m = e.pts.length / 3;
      const away = (from: number, step: number) => {
        let k = from;
        let L = 0;
        while (k + step >= 0 && k + step < m && L < 8) {
          L += Math.hypot(e.pts[(k + step) * 3]! - e.pts[k * 3]!, e.pts[(k + step) * 3 + 2]! - e.pts[k * 3 + 2]!);
          k += step;
        }
        return Math.atan2(e.pts[k * 3 + 2]! - e.pts[from * 3 + 2]!, e.pts[k * 3]! - e.pts[from * 3]!);
      };
      (dirs.get(e.a) ?? dirs.set(e.a, []).get(e.a)!).push({ a: away(0, 1), e: ei });
      (dirs.get(e.b) ?? dirs.set(e.b, []).get(e.b)!).push({ a: away(m - 1, -1), e: ei });
    });
    for (const [n, l] of dirs)
      for (let i = 0; i < l.length; i++)
        for (let j = i + 1; j < l.length; j++) {
          let t = Math.abs(l[i]!.a - l[j]!.a);
          if (t > Math.PI) t = 2 * Math.PI - t;
          if (t > (24 * Math.PI) / 180) continue;
          const [x, z] = node(n);
          const A = graph.edges[l[i]!.e]!;
          const B = graph.edges[l[j]!.e]!;
          const [short, long] = A.len < B.len ? [A, B] : [B, A];
          if (!drop(short.name ?? '', x, z)) drop(long.name ?? '', x, z);
        }
    // Croisements sans carrefour et routes qui se longent de trop près.
    const seg = new Map<string, Array<{ e: number; k: number }>>();
    const cellOf = (x: number, z: number) => `${Math.floor(x / 20)}_${Math.floor(z / 20)}`;
    graph.edges.forEach((e, ei) => {
      for (let k = 0; k + 5 < e.pts.length; k += 3) {
        const c = cellOf(e.pts[k]!, e.pts[k + 2]!);
        (seg.get(c) ?? seg.set(c, []).get(c)!).push({ e: ei, k });
      }
    });
    graph.edges.forEach((e, ei) => {
      if (!MESH_NAMES.has(e.name ?? '')) return;
      for (let k = 6; k + 8 < e.pts.length; k += 3) {
        const x = e.pts[k]!;
        const z = e.pts[k + 2]!;
        if ([e.a, e.b].some((n) => Math.hypot(node(n)[0] - x, node(n)[1] - z) < 26)) continue;
        for (let dx = -20; dx <= 20; dx += 20)
          for (let dz = -20; dz <= 20; dz += 20)
            for (const q of seg.get(cellOf(x + dx, z + dz)) ?? []) {
              if (q.e === ei) continue;
              const o = graph.edges[q.e]!;
              if (Math.hypot(o.pts[q.k]! - x, o.pts[q.k + 2]! - z) < (e.width + o.width) / 2 + 2.5) {
                drop(e.name ?? '', x, z);
                return;
              }
            }
      }
      if (!profiles) return;
      for (let i = 4; i + 4 < e.pts.length / 3; i++) {
        const sag = (e.pts[(i - 4) * 3 + 1]! + e.pts[(i + 4) * 3 + 1]!) / 2 - e.pts[i * 3 + 1]!;
        const rise = Math.abs(e.pts[(i + 4) * 3 + 1]! - e.pts[(i - 4) * 3 + 1]!) / 16;
        if (sag > 0.11 || rise > 0.13) {
          drop(e.name ?? '', e.pts[i * 3]!, e.pts[i * 3 + 2]!);
          return;
        }
      }
    });
    // Bouts isolés : morceaux détachés du réseau principal, petits culs-de-sac.
    const parent = Array.from({ length: graph.nodes.length / 3 }, (_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
    const deg = new Map<number, number>();
    for (const e of graph.edges) {
      parent[find(e.a)] = find(e.b);
      deg.set(e.a, (deg.get(e.a) ?? 0) + 1);
      deg.set(e.b, (deg.get(e.b) ?? 0) + 1);
    }
    const size = new Map<number, number>();
    for (let i = 0; i < parent.length; i++) size.set(find(i), (size.get(find(i)) ?? 0) + 1);
    const main = [...size].sort((a, b) => b[1] - a[1])[0]![0];
    for (const e of graph.edges) {
      const mid = Math.floor(e.pts.length / 6) * 3;
      // Bouts de chemins détachés du réseau (raccord impossible en montagne) : retirés aussi.
      if (e.kind === 'track' && find(e.a) !== main) {
        drop(e.name ?? '', e.pts[mid]!, e.pts[mid + 2]!, true);
        continue;
      }
      if (!MESH_NAMES.has(e.name ?? '')) continue;
      if (find(e.a) !== main || ((deg.get(e.a) === 1 || deg.get(e.b) === 1) && e.len < 320)) drop(e.name ?? '', e.pts[mid]!, e.pts[mid + 2]!);
    }
    if (!bad.size) break;
    list = list.filter((r) => !bad.has(r) || !(mesh(r) || r.kind === 'track'));
  }
  return list;
}

/** Petites routes sur toute l'île : semis irrégulier de carrefours, reliés à leurs plus proches voisins. */
function meshRoads(P: Plan): void {
  if (!(MESH_M > 0)) return;
  const r = rng(90210);
  const pts: Vec2[] = [];
  const steepAt = (x: number, z: number) => {
    const h = terrain(x, z);
    return Math.max(...[[80, 0], [-80, 0], [0, 80], [0, -80]].map(([dx, dz]) => Math.abs(terrain(x + dx!, z + dz!) - h))) / 80;
  };
  for (let z = ISLAND.minZ; z < ISLAND.maxZ; z += MESH_M * 0.87)
    for (let x = ISLAND.minX; x < ISLAND.maxX; x += MESH_M) {
      const px = x + (r() - 0.5) * MESH_M * 0.7;
      const pz = z + (r() - 0.5) * MESH_M * 0.6;
      const c = P.grid.cellAt(px, pz);
      if (shoreDist(px, pz) < 550 || P.grid.water[c] || P.grid.block[c] || P.grid.occ[c] || inRiver(px, pz, 60) || inLake(px, pz, 1.6)) continue;
      if (TOWNS.some((t) => Math.hypot(t.x - px, t.z - pz) < t.r * 1.5) || steepAt(px, pz) > 0.13) continue;
      if (Math.hypot(px - ANNEAU.cx, pz - ANNEAU.cz) < 1250) continue;
      pts.push([px, pz]);
    }
  const links = new Set<string>();
  const before = P.failed.length;
  let made = 0;
  pts.forEach((a, i) => {
    const near = pts.map((b, j) => ({ j, d: Math.hypot(a[0] - b[0], a[1] - b[1]) })).filter((q) => q.j !== i && q.d < MESH_M * 1.9).sort((p, q) => p.d - q.d);
    for (const { j } of near.slice(0, 2 + (r() < 0.45 ? 1 : 0))) {
      const key = i < j ? `${i}_${j}` : `${j}_${i}`;
      if (links.has(key)) continue;
      links.add(key);
      const name = `Route ${LANE_NAMES[(i * 7 + j * 3) % LANE_NAMES.length]}`;
      const s = P.grid.cellAt(a[0], a[1]);
      const g = P.grid.cellAt(pts[j]![0], pts[j]![1]);
      if (P.grid.water[g] || P.grid.block[g] || s === g) continue;
      const [gx, gz] = P.grid.center(g);
      const goal = P.grid.occ[g] ? (c: number) => P.grid.occ[c]! > 0 && Math.hypot(P.grid.center(c)[0] - gx, P.grid.center(c)[1] - gz) < 300 : g;
      const path = P.grid.search(s, goal, CLASSES.lane, { box: 60, toward: g, maxExp: 400_000 });
      if (!path) continue;
      P.grid.commit(path, CLASSES.lane, name);
      made++;
    }
    // Aucun cul-de-sac isolé : chaque carrefour touche le reste du réseau.
    if (P.grid.occ[P.grid.cellAt(a[0], a[1])]) spur(P, a, CLASSES.lane, 5, `Route ${LANE_NAMES[(i * 7) % LANE_NAMES.length]}`, 90);
  });
  P.failed.length = before;
  log(`maillage : ${pts.length} carrefours, ${made} petites routes`);
}

export function planNetwork(P: Plan, gates: Array<{ p: Vec2; town?: string }>, farms: Array<{ gate: Vec2 }>): { col: Vec2; foot: Vec2; top: Vec2 } {
  // En montagne, pas de grandes routes (« secondary ») : leurs virages restent trop serrés.
  const C = { ...CLASSES, secondary: CLASSES.tertiary };
  const town = (id: string) => TOWNS.find((t) => t.id === id)!;
  const G = (id: string, toward: Vec2 | string) => nearestGate(gates, id, typeof toward === 'string' ? [town(toward).x, town(toward).z] : toward);
  const steep = { ...C.lane, gmax: 0.14 };
  const road = [C.tertiary, C.lane, steep];
  const link = (a: string, b: string, name = routeTo(town(b).name), box = 240) => connect(P, G(a, b), G(b, a), road, name, box);
  // a. Vallée principale : du lac au glacier.
  link('port-verrier', 'saint-avel', 'Route du Lac');
  link('saint-avel', 'ormeval', 'Route du Val');
  link('ormeval', 'les-lanternes', 'Route du Val');
  link('les-lanternes', 'valcombe', 'Route du Val');
  link('valcombe', 'pont-du-glacier', 'Route du Glacier', 260);
  const anneauGate = (k: number) => gates.filter((g) => g.town === 'anneau')[k]!.p;
  connect(P, anneauGate(1), G('saint-avel', anneauGate(1)), road, 'Route du Circuit');
  connect(P, anneauGate(0), G('ormeval', anneauGate(0)), road, 'Route du Circuit');
  const velo = gates.find((g) => g.town === 'velodrome')!.p;
  connect(P, velo, G('saint-avel', velo), road, 'Accès à la Verrière');
  // b. Rives du lac et vallées latérales.
  link('port-sorne', 'sorne-dessus', 'Route de la Sorne', 260);
  link('sorne-dessus', 'haut-sorne', 'Route de la Sorne');
  link('port-clair', 'clairval', 'Route du Val Clair', 260);
  link('ormeval', 'clairval', 'Route du Col de Clairval', 280);
  const top: Vec2 = SPOTS.refuge;
  // d. Col des Lanternes (routes dessinées en lacets) : le pied du versant nord rejoint Sorne-Dessus.
  const col = gates.find((g) => g.town === 'col')!.p;
  const foot = gates.find((g) => g.town === 'col-nord')!.p;
  if (!connect(P, foot, G('sorne-dessus', foot), [{ ...C.tertiary, gmax: 0.1 }, steep], 'Route du Col des Lanternes', 250)) {
    P.failed.pop();
    spur(P, foot, steep, 5, 'Route du Col des Lanternes', 300);
  }
  // e. Pistes cyclables et voies vertes.
  const cyc = [C.cycleway, { ...C.cycleway, gmax: 0.06 }];
  connect(P, G('saint-avel', anneauGate(2)), anneauGate(2), cyc, 'La Piste du Circuit');
  connect(P, G('port-verrier', 'saint-avel'), G('saint-avel', 'port-verrier'), cyc, 'Voie verte du Lac');
  connect(P, G('ormeval', 'les-lanternes'), G('les-lanternes', 'ormeval'), cyc, 'Voie verte de la Lanterne');
  // f. Chemins des fermes, puis maillage de petites routes.
  for (const f of farms) spur(P, f.gate, C.lane, 5, 'Chemin rural');
  meshRoads(P);
  for (let c = 0; c < P.grid.N; c++) P.grid.wob[c] = 1 + (P.grid.wob[c]! - 1) * TRACK_WOB;
  const r = rng(31337);
  const loopPts = (cx: number, cz: number, R: number, n: number, jit: number, r0 = r): Vec2[] =>
    Array.from({ length: n }, (_, k) => {
      const a = (k / n) * Math.PI * 2;
      const rr = R * (1 + (r0() - 0.5) * jit);
      return [cx + Math.cos(a) * rr * 1.3, cz + Math.sin(a) * rr] as Vec2;
    });
  const okPt = (p: Vec2) => {
    const c = P.grid.cellAt(p[0], p[1]);
    return !P.grid.water[c] && !P.grid.block[c];
  };
  const loopConnect = (pts: Vec2[], cls: RoadClass[], label: string) => {
    const good = pts.filter(okPt);
    for (let k = 0; k < good.length; k++) connect(P, good[k]!, good[(k + 1) % good.length]!, cls, label);
    // Raccords aux routes principales (le maillage de petites routes peut être retiré ensuite).
    const hook = (p: Vec2) => {
      if (!spur(P, p, cls[0]!, 6, label, 200)) {
        P.failed.pop();
        spur(P, p, cls[0]!, 5, label);
      }
    };
    if (good[0]) hook(good[0]);
    if (good.length > 3) hook(good[Math.floor(good.length / 2)]!);
    return good;
  };
  // g. Gravel et VTT : chemins et sentiers de chaque région (TRAILS).
  for (const [k0, t] of TRAILS.entries()) {
    const cls = t.mtb ? [C.mtb, { ...C.mtb, gmax: 0.24 }] : [C.track, { ...C.track, gmax: 0.16 }];
    if ('r' in t) loopConnect(loopPts(t.at[0], t.at[1], t.r, t.n, t.mtb ? 0.65 : 0.45, rng(7100 + k0 + (t.seed ?? 0))), cls, t.name);
    else {
      const pts = t.line.filter(okPt);
      const occ0 = new Set(pts.filter((p) => P.grid.occ[P.grid.cellAt(p[0], p[1])]! >= 5));
      for (let k = 0; k + 1 < pts.length; k++) connect(P, pts[k]!, pts[k + 1]!, cls, t.name);
      for (const p of [pts[0], pts[pts.length - 1]]) if (p && !occ0.has(p)) spur(P, p, cls[0]!, 5, t.name);
    }
  }
  return { col, foot, top };
}

const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** « Route de Vidda », « Route des Mille-Lacs ». */
const routeTo = (name: string) => (name.startsWith('Les ') ? `Route des ${name.slice(4)}` : `Route de ${name}`);

/** Virages arrondis : chaque angle remplacé par un arc de rayon `R` (réduit si les côtés sont trop courts). */
function fillet(pts: Vec2[], R: number): Vec2[] {
  if (pts.length < 3) return pts;
  const out: Vec2[] = [pts[0]!];
  for (let k = 1; k < pts.length - 1; k++) {
    const [px, pz] = out[out.length - 1]!;
    const [bx, bz] = pts[k]!;
    const [nx, nz] = pts[k + 1]!;
    const l1 = Math.hypot(bx - px, bz - pz);
    const l2 = Math.hypot(nx - bx, nz - bz);
    if (l1 < 1e-6 || l2 < 1e-6) continue;
    const u1: Vec2 = [(bx - px) / l1, (bz - pz) / l1];
    const u2: Vec2 = [(nx - bx) / l2, (nz - bz) / l2];
    const cos = Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1]));
    const phi = Math.acos(cos);
    if (phi < 0.05) {
      out.push(pts[k]!);
      continue;
    }
    const tanHalf = Math.tan(phi / 2);
    const t = Math.min(R * tanHalf, l1 * 0.48, l2 * 0.48);
    const r = t / tanHalf;
    const a: Vec2 = [bx - u1[0] * t, bz - u1[1] * t];
    const cross = u1[0] * u2[1] - u1[1] * u2[0];
    const side = cross > 0 ? 1 : -1;
    const cx = a[0] - u1[1] * r * side;
    const cz = a[1] + u1[0] * r * side;
    const a0 = Math.atan2(a[1] - cz, a[0] - cx);
    const steps = Math.max(2, Math.ceil((phi * r) / 3));
    for (let i = 0; i <= steps; i++) {
      const ang = a0 + side * phi * (i / steps);
      out.push([cx + Math.cos(ang) * r, cz + Math.sin(ang) * r]);
    }
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

/**
 * Chemins et sentiers : les virages trop serrés (rayon < 5 m sur une corde de 2 × 6 m, contrôle à 4 m) sont adoucis
 * en rapprochant le point du milieu de ses voisins ; les bouts (carrefours) ne bougent pas.
 */
function easeTracks(roads: Road[]): void {
  const radius = (a: Vec3, b: Vec3, c: Vec3) => {
    const ab = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const bc = Math.hypot(c[0] - b[0], c[2] - b[2]);
    const ca = Math.hypot(a[0] - c[0], a[2] - c[2]);
    const area2 = Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]));
    return area2 < 1e-9 ? Infinity : (ab * bc * ca) / (2 * area2);
  };
  for (const r of roads) {
    if (r.kind !== 'track' || !GRAVELLY.has(r.surface) || r.pts.length < 9) continue;
    const P = r.pts;
    let touched = false;
    for (let it = 0; it < 40; it++) {
      let moved = false;
      for (let i = 4; i < P.length - 4; i++) {
        if (radius(P[i - 3]!, P[i]!, P[i + 3]!) >= 5) continue;
        for (let k = i - 2; k <= i + 2; k++) {
          P[k]![0] = (P[k - 1]![0] + 2 * P[k]![0] + P[k + 1]![0]) / 4;
          P[k]![2] = (P[k - 1]![2] + 2 * P[k]![2] + P[k + 1]![2]) / 4;
        }
        moved = true;
        touched = true;
      }
      if (!moved) break;
    }
    if (!touched) continue;
    // Tracé rééchantillonné tous les 2 m, profil recalculé sur le relief (bouts à leur altitude : carrefours).
    const ya = P[0]![1];
    const yb = P[P.length - 1]![1];
    const xz = resample(P.map((p) => [p[0], p[2]] as Vec2), 2);
    const last = P[P.length - 1]!;
    if (Math.hypot(xz[xz.length - 1]![0] - last[0], xz[xz.length - 1]![1] - last[2]) > 0.3) xz.push([last[0], last[2]]);
    else xz[xz.length - 1] = [last[0], last[2]];
    const y = profile(xz, false, 24, 0.165, ya, yb);
    r.pts = xz.map(([x, z], i) => [x, y[i]!, z] as Vec3);
  }
}

/** Douglas-Peucker : retire les marches de la grille (écart toléré `tol` m), extrémités gardées. */
function simplifyPath(pts: Vec2[], tol: number): Vec2[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, az] = pts[a]!;
    const [bx, bz] = pts[b]!;
    const L = Math.hypot(bx - ax, bz - az) || 1;
    let worst = -1;
    let wd = tol;
    for (let k = a + 1; k < b; k++) {
      const d = Math.abs((pts[k]![0] - ax) * (bz - az) - (pts[k]![1] - az) * (bx - ax)) / L;
      if (d > wd) {
        wd = d;
        worst = k;
      }
    }
    if (worst >= 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return pts.filter((_, k) => keep[k]);
}

/**
 * Tronçons du réseau tracé → routes lissées avec profil. Aux carrefours, la route qui continue (même rang,
 * la plus droite) est lissée d'un seul tenant : pas de cassure au droit d'un raccord ; les branches viennent
 * ensuite se poser sur sa courbe.
 */
export function networkRoads(grid: Grid, designed: Road[], gates: Array<{ p: Vec2; y: number }>, opts: { prefix?: string; rMax?: number; tol?: number; designed?: boolean } = {}): Road[] {
  const gateY = new Map<string, number>();
  for (const g of gates) gateY.set(`${g.p[0].toFixed(2)},${g.p[1].toFixed(2)}`, g.y);
  const edges = grid.edges().filter((e) => e.cells.length >= 2);
  const R_OF: Record<string, number> = { secondary: 30, tertiary: 18, lane: 14, cycleway: 15, track: 9, mtb: 7 };
  // Arêtes par nœud (case d'extrémité).
  const atNode = new Map<number, number[]>();
  edges.forEach((e, k) => {
    for (const c of [e.cells[0]!, e.cells[e.cells.length - 1]!]) (atNode.get(c) ?? atNode.set(c, []).get(c)!).push(k);
  });
  const dirFrom = (k: number, c: number): Vec2 => {
    const cells = edges[k]!.cells;
    const fwd = cells[0] === c;
    const far = cells[fwd ? Math.min(3, cells.length - 1) : Math.max(0, cells.length - 4)]!;
    const p = grid.center(c);
    const q = grid.center(far);
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
  };
  // Paires « qui continuent » à chaque nœud (jamais aux portes des rues dessinées).
  const pair = new Map<string, number>();
  for (const [c, list] of atNode) {
    if (grid.exact.has(c) || list.length < 2) continue;
    const cand: Array<{ i: number; j: number; score: number }> = [];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const ki = list[i]!;
        const kj = list[j]!;
        if (ki === kj) continue;
        const di = dirFrom(ki, c);
        const dj = dirFrom(kj, c);
        const cos = di[0] * dj[0] + di[1] * dj[1];
        if (cos > -0.5) continue; // moins de 120° entre les deux : ce n'est pas une continuation
        cand.push({ i: ki, j: kj, score: (edges[ki]!.rank === edges[kj]!.rank ? 10 : 0) + edges[ki]!.rank + edges[kj]!.rank - cos * 3 });
      }
    cand.sort((p, q) => q.score - p.score);
    const used = new Set<number>();
    for (const cnd of cand) {
      if (used.has(cnd.i) || used.has(cnd.j)) continue;
      used.add(cnd.i);
      used.add(cnd.j);
      pair.set(`${cnd.i}@${c}`, cnd.j);
      pair.set(`${cnd.j}@${c}`, cnd.i);
    }
  }
  // Chaînes d'arêtes.
  interface Chain {
    edges: Array<{ k: number; fwd: boolean }>;
    cells: number[];
    /** Indice (dans `cells`) de chaque nœud intérieur. */
    inner: Array<{ c: number; at: number }>;
  }
  const seen = new Set<number>();
  const chains: Chain[] = [];
  for (let k0 = 0; k0 < edges.length; k0++) {
    if (seen.has(k0)) continue;
    // Remonte jusqu'au début de la chaîne.
    let k = k0;
    let startNode = edges[k]!.cells[0]!;
    const guard = new Set<number>([k]);
    for (;;) {
      const prev = pair.get(`${k}@${startNode}`);
      if (prev === undefined || guard.has(prev)) break;
      guard.add(prev);
      const pe = edges[prev]!;
      startNode = pe.cells[0] === startNode ? pe.cells[pe.cells.length - 1]! : pe.cells[0]!;
      k = prev;
    }
    const ch: Chain = { edges: [], cells: [], inner: [] };
    let node = startNode;
    for (;;) {
      if (seen.has(k)) break;
      const e = edges[k]!;
      // Tronçon qui ne touche pas le nœud courant (paire incohérente) : la chaîne s'arrête là, il en commencera une
      // autre (sinon la courbe sauterait d'un bout à l'autre, en ligne droite par-dessus le relief).
      if (ch.cells.length && e.cells[0] !== node && e.cells[e.cells.length - 1] !== node) break;
      seen.add(k);
      const fwd = e.cells[0] === node;
      const cells = fwd ? e.cells : [...e.cells].reverse();
      if (ch.cells.length) ch.inner.push({ c: node, at: ch.cells.length - 1 });
      ch.edges.push({ k, fwd });
      ch.cells.push(...(ch.cells.length ? cells.slice(1) : cells));
      node = cells[cells.length - 1]!;
      const nx = pair.get(`${k}@${node}`);
      if (nx === undefined || seen.has(nx)) break;
      k = nx;
    }
    chains.push(ch);
  }
  /**
   * Méandres : la courbe ondule de part et d'autre de son tracé (amplitude et longueur d'onde selon la catégorie), sans
   * bouger aux carrefours, près d'une autre route, de l'eau ou d'une emprise réservée, et moins à flanc de pente raide.
   */
  const meander = (d: Vec2[], own: ReadonlySet<number>, pins: ReadonlyArray<Vec2>, A: number, L: number, held?: Uint8Array): Vec2[] => {
    const n = d.length;
    if (n < 60 || A <= 0) return d;
    const free = new Float32Array(n).fill(1);
    const reach = Math.ceil((A + 26) / grid.cs);
    for (let i = 0; i < n; i++) {
      const c = grid.cellAt(d[i]![0], d[i]![1]);
      const ci = c % grid.n;
      const cj = Math.floor(c / grid.n);
      for (let dj = -reach; dj <= reach && free[i]; dj++)
        for (let di = -reach; di <= reach; di++) {
          const q = (cj + dj) * grid.n + ci + di;
          if (ci + di < 0 || cj + dj < 0 || ci + di >= grid.n || cj + dj >= grid.m) continue;
          if (grid.water[q] || grid.block[q] || (grid.occ[q] && !own.has(q))) {
            free[i] = 0;
            break;
          }
        }
      if (free[i] && i % 4 === 0) {
        const a = d[Math.max(0, i - 1)]!;
        const b = d[Math.min(n - 1, i + 1)]!;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const nx = -(b[1] - a[1]) / l;
        const nz = (b[0] - a[0]) / l;
        const cross = Math.abs(terrain(d[i]![0] + nx * A, d[i]![1] + nz * A) - terrain(d[i]![0] - nx * A, d[i]![1] - nz * A)) / (2 * A);
        if (cross > 0.16) for (let k = i; k < Math.min(n, i + 4); k++) free[k] = Math.min(free[k]!, 0.35);
      }
    }
    // Virage déjà marqué : il garde son dessin.
    for (let i = 12; i < n - 12; i++) {
      const t = Math.abs(Math.atan2(d[i + 12]![1] - d[i]![1], d[i + 12]![0] - d[i]![0]) - Math.atan2(d[i]![1] - d[i - 12]![1], d[i]![0] - d[i - 12]![0]));
      if (Math.min(t, 2 * Math.PI - t) > 0.4) for (let k = i - 10; k <= i + 10; k++) free[k] = Math.min(free[k]!, 0.1);
    }
    for (const p of pins) {
      let best = 0;
      for (let i = 1; i < n; i++) if (Math.hypot(d[i]![0] - p[0], d[i]![1] - p[1]) < Math.hypot(d[best]![0] - p[0], d[best]![1] - p[1])) best = i;
      for (let i = Math.max(0, best - 8); i <= Math.min(n - 1, best + 8); i++) free[i] = 0;
    }
    free[0] = free[n - 1] = 0;
    if (held) for (let i = 0; i < n; i++) if (held[i]) free[i] = 0;
    // Retour progressif (70 m) vers les points tenus, puis lissage.
    const ramp = 2 / 70;
    for (let i = 1; i < n; i++) free[i] = Math.min(free[i]!, free[i - 1]! + ramp);
    for (let i = n - 2; i >= 0; i--) free[i] = Math.min(free[i]!, free[i + 1]! + ramp);
    const smooth = (v: number) => v * v * (3 - 2 * v);
    const ph = (Math.abs(Math.round(d[0]![0] * 13 + d[0]![1] * 7)) % 628) / 100;
    return d.map(([x, z], i) => {
      const a = d[Math.max(0, i - 3)]!;
      const b = d[Math.min(n - 1, i + 3)]!;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const s = i * 2;
      const o = A * smooth(free[i]!) * (0.8 * Math.sin((2 * Math.PI * s) / L + ph + 1.1 * Math.sin((2 * Math.PI * s) / (L * 3.1) + ph * 2)) + 0.35 * Math.sin((2 * Math.PI * s) / (L * 1.9) + ph * 3));
      return [x - ((b[1] - a[1]) / l) * o, z + ((b[0] - a[0]) / l) * o] as Vec2;
    });
  };
  /**
   * Lignes droites : de loin en loin, 240 à 900 m d'une courbe qui s'écarte peu de sa corde deviennent droits, avec 70 m de
   * raccord à chaque bout (des virages partout donnaient le tournis). Jamais à travers un carrefour.
   */
  const straighten = (d: Vec2[], pins: ReadonlyArray<Vec2>): { pts: Vec2[]; held: Uint8Array } => {
    const n = d.length;
    const held = new Uint8Array(n);
    if (STRAIGHT_M <= 0 || n < 150) return { pts: d, held };
    // Versants du Phare : les lacets suivent la pente.
    if (d.some((p) => mountainous(p[0], p[1]) > 0.5 || Math.hypot(p[0] - MASSIF.mont[0], p[1] - MASSIF.mont[1]) < 4500 || Math.hypot(p[0] - MASSIF.phare[0], p[1] - MASSIF.phare[1]) < 4500)) return { pts: d, held };
    const busy = new Uint8Array(n);
    for (const p of pins) {
      let best = 0;
      for (let i = 1; i < n; i++) if (Math.hypot(d[i]![0] - p[0], d[i]![1] - p[1]) < Math.hypot(d[best]![0] - p[0], d[best]![1] - p[1])) best = i;
      for (let i = Math.max(0, best - 12); i <= Math.min(n - 1, best + 12); i++) busy[i] = 1;
    }
    const out = d.map((p) => [p[0], p[1]] as Vec2);
    const pick = rng(Math.abs(Math.round(d[0]![0] * 11 + d[0]![1] * 5)) % 100003);
    const R = 35;
    let i = 8 + Math.floor(pick() * 60);
    while (i + 120 < n) {
      let made = 0;
      for (let len = Math.min(n - 9 - i, Math.floor((300 + pick() * 600) / 2)); len >= 120 && !made; len -= 20) {
        const a = d[i]!;
        const b = d[i + len]!;
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        let ok = true;
        for (let k = i; ok && k <= i + len; k++) {
          const off = Math.abs((d[k]![0] - a[0]) * (b[1] - a[1]) - (d[k]![1] - a[1]) * (b[0] - a[0])) / L;
          if (busy[k] || off > STRAIGHT_M) ok = false;
          // Jamais en taillant dans une pente : la ligne droite reste à 3 m du relief de la courbe.
          if (ok && k % 5 === 0) {
            const t = (k - i) / len;
            if (Math.abs(terrain(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) - terrain(d[k]![0], d[k]![1])) > 3) ok = false;
          }
        }
        if (!ok) continue;
        for (let k = 1; k < len; k++) {
          const u = Math.min(1, k / R, (len - k) / R);
          const w = u * u * (3 - 2 * u);
          const t = k / len;
          const p = d[i + k]!;
          held[i + k] = 1;
          out[i + k] = [p[0] + (a[0] + (b[0] - a[0]) * t - p[0]) * w, p[1] + (a[1] + (b[1] - a[1]) * t - p[1]) * w];
        }
        made = len;
      }
      i += made ? made + 50 + Math.floor(pick() * 220) : 15;
    }
    return { pts: out, held };
  };
  const MEANDER: Record<string, [number, number]> = { secondary: [20, 400], tertiary: [20, 320], lane: [18, 240], cycleway: [11, 230], track: [13, 170], mtb: [8, 110] };
  // Lissage d'une chaîne : marches retirées, virages arrondis, puis points tous les 2 m ; position finale
  // des nœuds intérieurs (point le plus proche de la courbe).
  const moved = new Map<number, Vec2>();
  /**
   * Courbe d'une chaîne. `fixed` : nœuds intérieurs dont la position est déjà arrêtée (croisement d'une
   * route plus importante) : la courbe y passe exactement (lissage par morceaux entre ces points).
   */
  const shape = (ch: Chain, fixed: Map<number, Vec2> = new Map()) => {
    // Position arrêtée ou provisoire d'un carrefour, seulement si elle reste près de sa case (en montagne, la recherche
    // du point le plus proche sur une courbe repliée peut renvoyer un point lointain : ligne droite par-dessus le relief).
    const placed = (c: number): Vec2 => {
      const o = grid.center(c);
      const q = fixed.get(c) ?? moved.get(c);
      return q && Math.hypot(q[0] - o[0], q[1] - o[1]) < 45 ? q : o;
    };
    const pts = ch.cells.map(placed);
    if (process.env.ISLAND_DEBUG) for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]) > 80) console.log(`   · saut de ${Math.round(Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]))} m dans une chaîne à ${pts[i - 1]!.map(Math.round).join(',')} → ${pts[i]!.map(Math.round).join(',')} (fixé ${fixed.has(ch.cells[i]!)}, déplacé ${moved.has(ch.cells[i]!)}) ; arêtes ${ch.edges.map(({ k, fwd }) => `${fwd ? '→' : '←'}[${grid.center(edges[k]!.cells[0]!).map(Math.round)}…${grid.center(edges[k]!.cells[edges[k]!.cells.length - 1]!).map(Math.round)} n=${edges[k]!.cells.length}]`).join(' ')} ; i=${i}/${pts.length}`);
    const R = Math.min(opts.rMax ?? Infinity, Math.max(...ch.edges.map(({ k }) => R_OF[CLASS_BY_RANK[edges[k]!.rank]!.id] ?? 12)));
    // Tolérance de simplification : plus large pour les grandes routes (côtés plus longs, virages plus amples).
    const tol = opts.tol ?? Math.max(...ch.edges.map(({ k }) => ({ secondary: 10, tertiary: 9, lane: 8, cycleway: 8, track: 6, mtb: 5 })[CLASS_BY_RANK[edges[k]!.rank]!.id] ?? 7));
    const hard = [0, ...ch.inner.filter((n) => fixed.has(n.c)).map((n) => n.at), pts.length - 1];
    const own = new Set(ch.cells);
    const [amp, wave] = opts.designed ? [0, 1] : MEANDER[CLASS_BY_RANK[Math.max(...ch.edges.map(({ k }) => edges[k]!.rank))]!.id] ?? [0, 1];
    const pins = ch.inner.map((n) => pts[n.at]!);
    const dense: Vec2[] = [];
    const hardAt = new Map<number, number>();
    for (let t = 0; t + 1 < hard.length; t++) {
      const seg = pts.slice(hard[t]!, hard[t + 1]! + 1);
      const curved = (b: Vec2[]) => {
        const s = straighten(b, pins);
        return meander(s.pts, own, pins, amp * MEANDER_K, wave, s.held);
      };
      const base = seg.length >= 2 ? resample(chaikin(fillet(simplifyPath(seg, tol), R), 2), 2) : seg;
      const d = seg.length >= 2 ? resample(opts.designed ? base : curved(base), 2) : seg;
      for (let i = dense.length ? 1 : 0; i < d.length; i++) dense.push(d[i]!);
      hardAt.set(hard[t + 1]!, dense.length - 1);
    }
    // Position de chaque nœud intérieur : imposée, ou point de la courbe le plus proche.
    const at: number[] = [];
    let from = 0;
    for (const n of ch.inner) {
      const h = hardAt.get(n.at);
      if (h !== undefined && fixed.has(n.c)) {
        at.push(h);
        from = h;
        continue;
      }
      const p = pts[n.at]!;
      let best = from;
      let bd = Infinity;
      for (let i = from; i < dense.length; i++) {
        const dd = Math.hypot(dense[i]![0] - p[0], dense[i]![1] - p[1]);
        if (dd < bd) {
          bd = dd;
          best = i;
        }
        if (dd > bd + 60) break;
      }
      at.push(best);
      from = best;
    }
    return { dense, at };
  };
  // Passe 1 : positions provisoires des nœuds intérieurs.
  for (const ch of chains) {
    const { dense, at } = shape(ch);
    ch.inner.forEach((n, i) => moved.set(n.c, dense[at[i]!]!));
  }
  // Passe 2, des routes les plus importantes aux plus petites : un nœud déjà arrêté par une route plus
  // importante (croisement) est imposé aux suivantes.
  const final = new Map<number, Vec2>();
  const rankOf = (ch: Chain) => Math.max(...ch.edges.map(({ k }) => edges[k]!.rank));
  chains.sort((p, q) => rankOf(q) - rankOf(p));
  const out: Road[] = [];
  const counts = new Map<string, number>();
  // Bout posé sur une route dessinée (col, station : en déblai ou en remblai) : à son altitude, pas à celle du terrain.
  const onDesigned = (p: Vec2): number | undefined => {
    let best: number | undefined;
    let bd = 6;
    for (const r of designed) {
      for (const q of r.pts) {
        const d = Math.hypot(q[0] - p[0], q[2] - p[1]);
        if (d < bd) {
          bd = d;
          best = q[1];
        }
      }
    }
    return best;
  };
  const endY = (p: Vec2) => {
    const y = gateY.get(`${p[0].toFixed(2)},${p[1].toFixed(2)}`) ?? onDesigned(p) ?? nodeHeight(p[0], p[1]);
    if (!Number.isFinite(y)) console.log(`   · altitude invalide au bout ${p.map(Math.round).join(',')} (gate ${gateY.get(`${p[0].toFixed(2)},${p[1].toFixed(2)}`)}, route ${onDesigned(p)}, sol ${nodeHeight(p[0], p[1])})`);
    return y;
  };
  for (const ch of chains) {
    const fixed = new Map<number, Vec2>();
    for (const n of ch.inner) if (final.has(n.c)) fixed.set(n.c, final.get(n.c)!);
    // Extrémités : position arrêtée si elle l'est, sinon provisoire.
    for (const c of [ch.cells[0]!, ch.cells[ch.cells.length - 1]!]) if (final.has(c)) fixed.set(c, final.get(c)!);
    const own = new Map(ch.inner.map((n) => [n.c, moved.get(n.c)!]));
    for (const n of ch.inner) if (!fixed.has(n.c)) moved.delete(n.c);
    const { dense, at } = shape(ch, fixed);
    for (const [c, p] of own) moved.set(c, p);
    ch.inner.forEach((n, i) => {
      if (!final.has(n.c)) final.set(n.c, dense[at[i]!]!);
    });
    // Extrémités arrêtées elles aussi : la route qui passera plus tard par ce carrefour y passera exactement.
    if (!final.has(ch.cells[0]!)) final.set(ch.cells[0]!, dense[0]!);
    if (!final.has(ch.cells[ch.cells.length - 1]!)) final.set(ch.cells[ch.cells.length - 1]!, dense[dense.length - 1]!);
    const bounds = [0, ...at, dense.length - 1];
    ch.edges.forEach(({ k }, i) => {
      const e = edges[k]!;
      const cls = CLASS_BY_RANK[e.rank]!;
      const xz = dense.slice(bounds[i]!, bounds[i + 1]! + 1);
      if (xz.length < 2) return;
      // Pente plafond : celle de la catégorie, ou celle du relief le long du tracé s'il est plus raide (une route qui
      // franchit une épaule de montagne la suit au lieu de passer dessous), 16 % au plus.
      let steepest = 0;
      for (let i = 0; i + 15 < xz.length; i += 5) steepest = Math.max(steepest, Math.abs(terrain(xz[i + 15]![0], xz[i + 15]![1]) - terrain(xz[i]![0], xz[i]![1])) / 30);
      const skins = cls.kind === 'track' ? SKIN[e.label ?? ''] : undefined;
      const nth = counts.get(`·${e.label}`) ?? 0;
      if (skins) counts.set(`·${e.label}`, nth + 1);
      const [surface, width] = skins ? skins[nth % skins.length]! : [cls.surface, cls.width];
      // Plafond un peu sous les limites des contrôles (route 17 %, chemin gravel 20 %, sentier 27 %, mesurées sur 10 m).
      const cap = Math.min(cls.kind === 'track' ? (GRAVELLY.has(surface) ? 0.165 : 0.235) : cls.kind === 'cycleway' ? 0.05 : 0.145, Math.max(cls.gmax + 0.005, steepest * 1.05));
      const y = profile(xz, false, cls.id === 'track' ? 24 : cls.id === 'mtb' ? 40 : 30, cap, endY(xz[0]!), endY(xz[xz.length - 1]!));
      const n = (counts.get(cls.id) ?? 0) + 1;
      counts.set(cls.id, n);
      out.push({
        id: `${opts.prefix ?? ''}${cls.id}-${n}`,
        ...(opts.designed ? { designed: true } : {}),
        name: e.label || cls.id,
        kind: cls.kind,
        width,
        surface,
        loop: false,
        pts: xz.map(([x, z], j) => [x, y[j]!, z]),
        flat: width / 2 + (cls.kind === 'track' ? 0.8 : 1.5),
        blend: cls.kind === 'track' ? 5 : 7,
        gmax: cls.gmax,
      });
    });
  }
  // Extrémités posées exactement sur la route qu'elles rejoignent (écart résiduel du lissage).
  // (sauf deux extrémités déjà confondues : nœud commun, rien à recoller).
  const ends = out.flatMap((r) => [r.pts[0]!, r.pts[r.pts.length - 1]!]);
  const shared = (p: Vec3) => ends.filter((q) => Math.hypot(q[0] - p[0], q[2] - p[2]) < 0.05).length > 1;
  for (const r of out) {
    const a = shared(r.pts[0]!);
    const b = shared(r.pts[r.pts.length - 1]!);
    if (a && b) continue;
    const keep0: Vec3 = [...r.pts[0]!];
    const keep1: Vec3 = [...r.pts[r.pts.length - 1]!];
    snapEnds(r, out.filter((o) => o !== r), [], 10);
    if (a) r.pts[0] = keep0;
    if (b) r.pts[r.pts.length - 1] = keep1;
  }
  return out;
}

// ── 4. Itinéraires ──

export function routeSpecs(net: { col: Vec2; foot: Vec2; top: Vec2; climbFoot: Vec2 }): RouteSpec[] {
  const t = (id: string): Vec2 => {
    const q = TOWNS.find((x) => x.id === id)!;
    return [q.x, q.z];
  };
  const L = (name: string, p: Vec2) => ({ name, x: p[0], z: p[1] });
  const S = (name: string, p: Vec2, lengthM?: number) => ({ name, x: p[0], z: p[1], ...(lengthM ? { lengthM } : {}) });
  const pv = TOWNS.find((x) => x.id === 'port-verrier')!;
  const ang = Math.atan2(pv.z, pv.x);
  const east = ang - 0.055;
  const west = ang + 0.145;
  // Rues de derrière de Saint-Avel (critérium).
  const vr = TOWNS.find((x) => x.id === 'saint-avel')!;
  const u: Vec2 = [Math.cos(vr.angle), Math.sin(vr.angle)];
  const v: Vec2 = [-u[1], u[0]];
  const V = (a: number, b: number): Vec2 => [vr.x + (a * u[0] + b * v[0]) * vr.r, vr.z + (a * u[1] + b * v[1]) * vr.r];
  const glacierFront: Vec2 = GLACIER.to;
  const circuit: Vec2 = [ANNEAU.cx, ANNEAU.cz];
  return [
    // Découverte (en tête de liste) : de Saint-Avel au Circuit et à Ormeval, au fond de la vallée.
    { id: 'decouverte-du-val', name: 'Découverte du Val des Lanternes', nameEn: 'Lantern Valley discovery ride', loop: true, mode: 'road', waypoints: [t('saint-avel'), ANNEAU_GATES[1]!, t('ormeval')], landmarks: [L('Saint-Avel', t('saint-avel')), L('Circuit des Lanternes', circuit), L('Ormeval', t('ormeval'))] },
    // Classiques et chronos.
    { id: 'classique-des-lanternes', name: 'La Classique des Lanternes', nameEn: 'Lantern Classic', loop: false, mode: 'road', waypoints: [t('port-verrier'), t('saint-avel'), t('ormeval'), t('les-lanternes'), net.col, t('sorne-dessus'), t('port-sorne')], hairpins: true, climbNames: ['Col des Lanternes'], sprints: [S('Sprint de Saint-Avel', t('saint-avel')), S("Sprint d'Ormeval", t('ormeval'))], landmarks: [L('Port-Verrier', t('port-verrier')), L('Saint-Avel', t('saint-avel')), L('Les Lanternes', t('les-lanternes')), L('Col des Lanternes', net.col), L('Sorne-Dessus', t('sorne-dessus')), L('Port-Sorne', t('port-sorne'))] },
    { id: 'chrono-de-la-rive', name: 'Le chrono de la Rive', nameEn: 'Lakeshore time trial', loop: false, mode: 'road', waypoints: [t('port-verrier'), t('port-sorne')], landmarks: [L('Port-Verrier', t('port-verrier')), L('Lac de Verre', [-14000, -3000]), L('Port-Sorne', t('port-sorne'))] },
    { id: 'chrono-du-val', name: 'Le chrono du Val', nameEn: 'Valley time trial', loop: false, mode: 'road', waypoints: [t('ormeval'), t('valcombe')], landmarks: [L('Ormeval', t('ormeval')), L('Les Lanternes', t('les-lanternes')), L('Valcombe', t('valcombe'))] },
    { id: 'lanternes-de-nuit', name: 'Les Lanternes de nuit', nameEn: 'Lantern night climb', loop: false, mode: 'road', waypoints: [t('les-lanternes'), net.col], hairpins: true, climbNames: ['Col des Lanternes'], landmarks: [L('Les Lanternes', t('les-lanternes')), L('Col des Lanternes', net.col)] },
    // Route : cols et montées.
    { id: 'col-des-lanternes', name: 'La traversée du Col des Lanternes', nameEn: 'Lantern Pass traverse', loop: false, mode: 'road', waypoints: [t('les-lanternes'), net.col, net.foot], hairpins: true, climbNames: ['Col des Lanternes, versant sud'], landmarks: [L('Les Lanternes', t('les-lanternes')), L('Col des Lanternes', net.col), L('Val de la Sorne', net.foot)] },
    { id: 'col-des-lanternes-par-la-sorne', name: 'Le Col des Lanternes par la Sorne', nameEn: 'Lantern Pass from the north', loop: false, mode: 'road', waypoints: [t('sorne-dessus'), net.col, t('les-lanternes')], hairpins: true, climbNames: ['Col des Lanternes, versant nord'], landmarks: [L('Sorne-Dessus', t('sorne-dessus')), L('Col des Lanternes', net.col), L('Les Lanternes', t('les-lanternes'))] },
    { id: 'montee-de-pralune', name: 'La montée de Pralune', nameEn: 'Pralune climb', loop: false, mode: 'road', waypoints: [t('clairval'), t('pralune')], hairpins: true, climbNames: ['Montée de Pralune'], landmarks: [L('Clairval', t('clairval')), L('Pralune', t('pralune'))] },
    { id: 'montee-du-glacier', name: 'La montée du Glacier', nameEn: 'Glacier climb', loop: false, mode: 'road', waypoints: [net.climbFoot, net.top], hairpins: true, climbNames: ['Montée du Glacier'], landmarks: [L('Pont-du-Glacier', t('pont-du-glacier')), L('Refuge du Glacier', SPOTS.refuge), L('Glacier des Lanternes', glacierFront)] },
    { id: 'grand-tour-du-col', name: 'De Saint-Avel à la Sorne par le col', nameEn: 'Saint-Avel to the Sorne over the pass', loop: false, mode: 'road', waypoints: [t('saint-avel'), t('les-lanternes'), net.col, t('sorne-dessus')], hairpins: true, climbNames: ['Col des Lanternes'], landmarks: [L('Saint-Avel', t('saint-avel')), L('Col des Lanternes', net.col), L('Sorne-Dessus', t('sorne-dessus'))] },
    // Route : vallées et lac.
    { id: 'col-de-clairval', name: 'Le col de Clairval', nameEn: 'Clairval pass', loop: false, mode: 'road', waypoints: [t('ormeval'), t('clairval')], landmarks: [L('Ormeval', t('ormeval')), L('Col de Clairval', [-3900, 4100]), L('Clairval', t('clairval'))] },
    { id: 'haute-vallee', name: 'La haute vallée', nameEn: 'Upper valley', loop: false, mode: 'road', waypoints: [t('les-lanternes'), t('valcombe'), t('pont-du-glacier')], landmarks: [L('Les Lanternes', t('les-lanternes')), L('Valcombe', t('valcombe')), L('Pont-du-Glacier', t('pont-du-glacier'))] },
    { id: 'route-de-la-sorne', name: 'Le val de la Sorne', nameEn: 'Sorne valley', loop: false, mode: 'road', waypoints: [t('port-sorne'), t('sorne-dessus'), t('haut-sorne')], landmarks: [L('Port-Sorne', t('port-sorne')), L('Sorne-Dessus', t('sorne-dessus')), L('Le Haut-Sorne', t('haut-sorne'))] },
    { id: 'val-clair', name: 'Le Val Clair', nameEn: 'Val Clair', loop: false, mode: 'road', waypoints: [t('port-clair'), t('clairval')], landmarks: [L('Port-Clair', t('port-clair')), L('Clairval', t('clairval'))] },
    { id: 'rives-du-lac', name: 'Les rives du Lac de Verre', nameEn: 'Glass Lake shores', loop: false, mode: 'road', waypoints: [t('port-sorne'), t('port-verrier'), t('port-clair')], sprints: [S('Sprint de Port-Verrier', t('port-verrier'))], landmarks: [L('Port-Sorne', t('port-sorne')), L('Port-Verrier', t('port-verrier')), L('Port-Clair', t('port-clair'))] },
    { id: 'tour-du-val', name: 'Le Tour du Val', nameEn: 'Round the valley', loop: true, mode: 'road', waypoints: [t('saint-avel'), t('ormeval'), t('clairval'), t('port-clair'), t('port-verrier')], sprints: [S("Sprint d'Ormeval", t('ormeval')), S('Sprint de Clairval', t('clairval'))], landmarks: TOWNS.filter((x) => ['saint-avel', 'ormeval', 'clairval', 'port-clair', 'port-verrier'].includes(x.id)).map((x) => L(x.name, [x.x, x.z])) },
    { id: 'boucle-des-trois-vallees', name: 'La boucle des Trois Vallées', nameEn: 'Three valleys loop', loop: true, mode: 'road', waypoints: [t('port-verrier'), t('port-sorne'), t('sorne-dessus'), t('les-lanternes'), t('ormeval'), t('clairval'), t('port-clair')], hairpins: true, climbNames: ['Col des Lanternes'], landmarks: [L('Port-Verrier', t('port-verrier')), L('Port-Sorne', t('port-sorne')), L('Col des Lanternes', net.col), L('Les Lanternes', t('les-lanternes')), L('Clairval', t('clairval'))] },
    { id: 'criterium-de-saint-avel', name: 'Le critérium de Saint-Avel', nameEn: 'Saint-Avel criterium', loop: true, mode: 'road', waypoints: [V(-0.55, -0.36), V(0.55, -0.36), V(0.55, 0.36), V(-0.55, 0.36)], sprints: [S('Sprint de la Grand-Rue', V(0.3, 0))], landmarks: [L('Place de Saint-Avel', t('saint-avel'))] },
    { id: 'boucle-de-saint-avel', name: 'La boucle de Saint-Avel', nameEn: 'Saint-Avel loop', loop: true, mode: 'road', waypoints: [t('saint-avel'), t('port-verrier'), ANNEAU_GATES[1]!], landmarks: [L('Saint-Avel', t('saint-avel')), L('Port-Verrier', t('port-verrier')), L('Circuit des Lanternes', circuit)] },
    // Pistes cyclables et voies vertes.
    { id: 'promenade-de-port-verrier', name: 'La promenade de Port-Verrier', nameEn: 'Port-Verrier lakeside promenade', loop: true, mode: 'cycle', waypoints: [coastPoint(east + 0.006, 185), coastPoint(east + 0.006, 125), coastPoint(west - 0.006, 125), coastPoint(west - 0.006, 185), coastPoint(ang, 480)], sprints: [S('Sprint de la Promenade', coastPoint(ang + 0.1, 125), 400)], landmarks: [L('La Promenade', coastPoint(ang, 125)), L('Débarcadère', coastPoint(ang + 0.018, 230))] },
    { id: 'piste-du-circuit', name: 'La piste du Circuit', nameEn: 'Circuit cycleway', loop: true, mode: 'cycle', waypoints: [t('saint-avel'), ANNEAU_GATES[2]!, ANNEAU_GATES[1]!], landmarks: [L('Circuit des Lanternes', circuit), L('Saint-Avel', t('saint-avel'))] },
    { id: 'voie-verte-du-lac', name: 'La voie verte du Lac', nameEn: 'Lake greenway', loop: false, mode: 'cycle', waypoints: [t('port-verrier'), t('saint-avel')], landmarks: [L('Port-Verrier', t('port-verrier')), L('Saint-Avel', t('saint-avel'))] },
    { id: 'voie-verte-de-la-lanterne', name: 'La voie verte de la Lanterne', nameEn: 'Lanterne river greenway', loop: false, mode: 'cycle', waypoints: [t('ormeval'), t('les-lanternes')], landmarks: [L('Ormeval', t('ormeval')), L('Les Lanternes', t('les-lanternes'))] },
    // Gravel.
    { id: 'classique-gravel-du-val', name: 'La Classique gravel du Val', nameEn: 'Valley gravel Classic', loop: false, mode: 'gravel', bike: 'gravel', waypoints: [[-1500, 1150], [1500, 700], [4500, 300]], sprints: [S('Sprint de la Lanterne', [1500, 700])], landmarks: [L('Ormeval', t('ormeval')), L('La Lanterne', [1500, 700]), L('Les Lanternes', t('les-lanternes'))] },
    { id: 'gravel-des-vignes', name: 'Gravel des Vignes', nameEn: 'Vineyard gravel', loop: false, mode: 'gravel', bike: 'gravel', waypoints: [[-7400, -700], [-4200, -350]], landmarks: [L('Les Vignes de Saint-Avel', [-5600, -500])] },
    { id: 'gravel-des-vergers', name: 'Gravel des Vergers', nameEn: 'Orchard gravel', loop: false, mode: 'gravel', bike: 'gravel', waypoints: [[-8800, 1550], [-6600, 1550]], landmarks: [L('Les Vergers du Lac', [-7600, 1700])] },
    { id: 'chemin-de-la-sorne', name: 'Le chemin de la Sorne', nameEn: 'Sorne riverside path', loop: false, mode: 'gravel', bike: 'gravel', waypoints: [[-6200, -9250], [1800, -9450]], landmarks: [L('La Sorne', [-2000, -9600])] },
    { id: 'chemin-du-val-clair', name: 'Le chemin du Val Clair', nameEn: 'Val Clair path', loop: false, mode: 'gravel', bike: 'gravel', waypoints: [[-6000, 8950], [300, 9250]], landmarks: [L('Le Clairet', [-3000, 8700])] },
    { id: 'chemin-du-glacier', name: 'Le chemin du Glacier', nameEn: 'Glacier path', loop: false, mode: 'gravel', bike: 'gravel', waypoints: [[12100, -2350], [12750, -2650]], landmarks: [L('Pont-du-Glacier', t('pont-du-glacier')), L('Front du glacier', glacierFront)] },
    { id: 'cyclo-cross-des-lanternes', name: 'Le cyclo-cross des Lanternes', nameEn: 'Lantern cyclocross', loop: true, mode: 'gravel', bike: 'gravel', waypoints: [], along: 'Cyclo-cross des Lanternes', landmarks: [L('Cyclo-cross', SPOTS.cycloCross)] },
    // VTT.
    { id: 'vtt-de-la-sorne', name: 'VTT de la Sorne', nameEn: 'Sorne MTB trail', loop: false, mode: 'mtb', bike: 'mtb', waypoints: [[-6500, -9900], [-1500, -10050]], landmarks: [L('La Sorne', [-4000, -10200])] },
    { id: 'descente-des-lanternes', name: 'La descente des Lanternes', nameEn: 'Lantern downhill', loop: false, mode: 'mtb', bike: 'mtb', waypoints: [[3700, -3600], [3300, -1500]], sprints: [S('Chrono de la descente', [3300, -1500], 1300)], landmarks: [L('Balcon des Lanternes', [3700, -3600]), L('Les Lanternes', t('les-lanternes'))] },
    { id: 'vtt-des-melezes', name: 'VTT des Mélèzes', nameEn: 'Larch MTB trail', loop: false, mode: 'mtb', bike: 'mtb', waypoints: [[3000, 700], [7800, 50]], landmarks: [L('Les Mélèzes', [5500, 450])] },
    { id: 'vtt-des-moraines', name: 'VTT des Moraines', nameEn: 'Moraine MTB trail', loop: true, mode: 'mtb', bike: 'mtb', waypoints: [], along: 'Sentier des Moraines', landmarks: [L('Les Moraines', [10200, -1050])] },
    { id: 'vtt-de-la-dent', name: 'VTT de la Dent', nameEn: 'Tooth MTB trail', loop: true, mode: 'mtb', bike: 'mtb', waypoints: [], along: 'Sentier de la Dent', landmarks: [L('Col de Clairval', [-3900, 4100])] },
    { id: 'bike-park-de-pralune', name: 'Le bike park de Pralune', nameEn: 'Pralune bike park', loop: false, mode: 'mtb', bike: 'mtb', waypoints: [[2300, 5450], [1250, 6450]], landmarks: [L('Bike park', SPOTS.bikePark)] },
  ];
}

/** Défaut d'un itinéraire selon les règles de verify.ts (marche, pente sur 10 m, demi-tour) ; null s'il est bon. */
export function routeFlaw(r: RouteData): string | null {
  const P = r.points;
  const n = P.length;
  const stepLim = r.bike === 'mtb' ? 1.0 : r.bike === 'gravel' ? 0.8 : 0.65;
  for (let i = 1; i < n; i++) if (Math.abs(P[i]!.y - P[i - 1]!.y) > stepLim) return `marche de ${Math.round(Math.abs(P[i]!.y - P[i - 1]!.y) * 100)} cm à ${Math.round(P[i]!.x)}, ${Math.round(P[i]!.z)}`;
  const lim = r.bike === 'mtb' ? 0.3 : r.bike === 'gravel' ? 0.23 : 0.17;
  for (let i = 0; i < n; i++) {
    let j = i;
    while (j < n - 1 && P[j]!.d - P[i]!.d < 10) j++;
    const dd = P[j]!.d - P[i]!.d;
    if (dd < 8) break;
    const g = Math.abs(P[j]!.y - P[i]!.y) / dd;
    if (g > lim) return `pente ${(g * 100).toFixed(1)} % à ${Math.round(P[i]!.x)}, ${Math.round(P[i]!.z)}`;
  }
  const get = (i: number) => P[r.loop ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i))]!;
  for (let i = 0; i < n; i++) {
    const a = get(i - 3);
    const b = get(i);
    const c = get(i + 3);
    if (a === b || b === c) continue;
    let t = Math.abs(Math.atan2(c.z - b.z, c.x - b.x) - Math.atan2(b.z - a.z, b.x - a.x));
    if (t > Math.PI) t = 2 * Math.PI - t;
    if (t > (150 * Math.PI) / 180) return `demi-tour à ${Math.round(b.x)}, ${Math.round(b.z)}`;
  }
  return null;
}

// ── 5. Écriture ──

function clipPolyline2(pts: Vec2[], b: { minX: number; minZ: number; maxX: number; maxZ: number }): Vec2[][] {
  return clipPolyline(
    pts.map(([x, z]) => [x, 0, z] as Vec3),
    b,
  ).map((p) => p.map((q) => [q[0], q[2]] as Vec2));
}

async function main(): Promise<void> {
  rmSync(join(OUT, 'tiles'), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  mkdirSync(join(OUT, 'tiles'), { recursive: true });
  rmSync(join(OUT, 'routes'), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  mkdirSync(join(OUT, 'routes'), { recursive: true });
  writeFileSync(join(OUT, '.gitignore'), 'tiles/\n');
  terrain(0, 0);
  log('relief prêt');

  const D = designedRoads();
  log(`${D.roads.length} rues dessinées, ${D.gates.length} portes`);
  const ctx0: LandCtx = { farms: [] };
  const farms = farmSites(150, (x, z) => forestMask(x, z, ctx0));
  log(`${farms.length} fermes`);
  const grid = await planningGrid(D.roads, D.gates, farms);
  log(`grille de tracé ${grid.n} × ${grid.m}`);
  const P: Plan = { grid, failed: [] };
  const net = planNetwork(P, D.gates, farms);
  log(`réseau tracé (${grid.links.size} liens)${P.failed.length ? `, ${P.failed.length} tracés impossibles` : ''}`);
  for (const f of P.failed) console.log(`   · impossible : ${f}`);
  const netRoads = networkRoads(grid, D.roads, D.gates);
  const quays = portRoads([...D.roads, ...netRoads]);
  easeTracks(netRoads);
  const kept = pruneMesh([...D.roads, ...netRoads, ...quays], false);
  joinCrossings(kept);
  const roads = pruneMesh(kept, true);
  log(`maillage : ${D.roads.length + netRoads.length + quays.length - roads.length} tronçons écartés`);
  const nx = joinCrossings(roads);
  for (let pass = 0; pass < 3; pass++) {
    if (pass) smoothProfiles(roads);
    const xs = joinCrossings(roads);
    log(`${xs} croisements, ${unifyEnds(roads)} raccords mis au même niveau, ${cleanRoads(roads)} points retirés`);
  }
  {
    // Creux de plus de 10 cm sur 16 m (contrôle à 12 cm) : le point bas est remonté, jamais aux carrefours ni aux bouts.
    const count = new Map<string, number>();
    const key = (p: Vec3) => `${Math.round(p[0] * 20)}_${Math.round(p[2] * 20)}`;
    for (const r of roads) for (const p of r.pts) count.set(key(p), (count.get(key(p)) ?? 0) + 1);
    // Chemins : pente bornée pas à pas (sous les seuils des contrôles), sans toucher aux carrefours ni aux bouts.
    const clampTracks = () => {
    for (const r of roads) {
      if (r.kind !== 'track' || r.loop) continue;
      const lim = (GRAVELLY.has(r.surface) ? 0.19 : 0.26) * 0.97;
      const P = r.pts;
      const n = P.length;
      const fixed = (i: number) => i === 0 || i === n - 1 || (count.get(key(P[i]!)) ?? 0) > 1;
      const run = (from: number, to: number, step: number) => {
        for (let i = from; i !== to; i += step) {
          if (fixed(i)) continue;
          const q = P[i - step]!;
          const dmax = lim * Math.hypot(P[i]![0] - q[0], P[i]![2] - q[2]);
          P[i]![1] = Math.min(q[1] + dmax, Math.max(q[1] - dmax, P[i]![1]));
        }
      };
      for (let pass = 0; pass < 3; pass++) {
        run(1, n - 1, 1);
        run(n - 2, 0, -1);
      }
    }
    };
    clampTracks();
    let lifted = 0;
    for (const r of roads) {
      if (r.loop || r.id === 'anneau') continue;
      const n = r.pts.length;
      const locked = r.pts.map((p, i) => i < 2 || i >= n - 2 || (count.get(key(p)) ?? 0) > 1);
      for (let it = 0; it < 30; it++) {
        let ch = false;
        for (let i = 4; i < n - 4; i++) {
          const sag = (r.pts[i - 4]![1] + r.pts[i + 4]![1]) / 2 - r.pts[i]![1];
          if (sag <= 0.07) continue;
          if (!locked[i]) r.pts[i]![1] += sag - 0.06;
          else {
            // Point bas tenu (carrefour) : ce sont ses voisins qui descendent un peu.
            for (const j of [i - 4, i + 4]) if (!locked[j]) r.pts[j]![1] -= sag - 0.06;
            for (const j of [i - 3, i - 2, i - 1, i + 1, i + 2, i + 3]) if (!locked[j]) r.pts[j]![1] = Math.min(r.pts[j]![1], r.pts[i]![1] + ((r.pts[j < i ? i - 4 : i + 4]![1] - r.pts[i]![1]) * Math.abs(j - i)) / 4 + 0.03);
          }
          ch = true;
          lifted++;
        }
        if (!ch) break;
      }
    }
    clampTracks();
    // Creux restants des chemins (après le bornage des pentes) : point bas remonté si la pente le permet.
    for (const r of roads) {
      if (r.kind !== 'track' || r.loop) continue;
      const P = r.pts;
      const lim = GRAVELLY.has(r.surface) ? 0.195 : 0.265;
      for (let it = 0; it < 60; it++) {
        let ch = false;
        for (let i = 4; i < P.length - 4; i++) {
          const sag = (P[i - 4]![1] + P[i + 4]![1]) / 2 - P[i]![1];
          if (sag <= 0.1 || (count.get(key(P[i]!)) ?? 0) > 1) continue;
          const y = P[i]![1] + Math.min(0.03, sag - 0.08);
          // Pente jugée sur ± 4 points (≈ 8 m, comme les contrôles), pas d'un point au suivant.
          const arcTo = (j: number) => {
            let d = 0;
            for (let k = Math.min(i, j); k < Math.max(i, j); k++) d += Math.hypot(P[k + 1]![0] - P[k]![0], P[k + 1]![2] - P[k]![2]);
            return d;
          };
          const ok = [i - 4, i + 4].every((j) => Math.abs(y - P[j]![1]) <= lim * arcTo(j));
          if (!ok) continue;
          P[i]![1] = y;
          ch = true;
        }
        if (!ch) break;
      }
    }
    // Bouts libres des chemins (culs-de-sac) : 4 cm plus haut, le sol arrondi du bout ne dépasse pas la chaussée.
    for (const r of roads) {
      if (r.kind !== 'track' || r.loop) continue;
      for (const [i, j] of [[0, 1], [r.pts.length - 1, r.pts.length - 2]] as const) if ((count.get(key(r.pts[i]!)) ?? 0) === 1) {
        r.pts[i]![1] += 0.04;
        r.pts[j]![1] += 0.02;
      }
    }
    log(`${lifted} points remontés (creux)`);
    if (process.env.ISLAND_DEBUG_SAG) for (const r of roads) for (let i = 4; i + 4 < r.pts.length; i++) {
      const sag = (r.pts[i - 4]![1] + r.pts[i + 4]![1]) / 2 - r.pts[i]![1];
      if (sag > 0.11) console.log(`   · creux ${r.name} ${Math.round(r.pts[i]![0])},${Math.round(r.pts[i]![2])} ${(sag * 100).toFixed(0)} cm i=${i}/${r.pts.length} verrou=${count.get(key(r.pts[i]!))}`);
    }
  }
  log(`${roads.length} routes (${netRoads.length} tracées), ${(roads.reduce((s, r) => s + r.pts.length * 2, 0) / 1000).toFixed(0)} km, ${nx} croisements`);

  const idx = new RoadIndex(roads);
  const B = new Builder(idx);
  D.layouts.forEach((lay, k) => {
    townCentre(B, lay, k);
    if (lay.town.seaside) seasideBuildings(B, lay);
  });
  landmarks(B);
  for (const h of HARBOURS) B.places.push({ name: h.name, kind: 'locality', x: h.x, z: h.z });
  // Maisons des rues.
  const byTown = new Map(D.layouts.map((l) => [l.town.id, l]));
  for (const r of [...D.roads, ...quays]) {
    const tid = TOWNS.find((t) => r.id.startsWith(`${t.id}-`));
    if (!tid) continue;
    const lay = byTown.get(tid.id)!;
    const t = lay.town;
    if (r.kind === 'cycleway') continue;
    const inside = (x: number, z: number) => Math.hypot(x - t.x, z - t.z) < t.r * (t.seaside ? 2 : 1.15);
    const palette = t.seaside ? 'villa' : t.level > 380 ? 'chalet' : t.x < -6000 ? 'provence' : t.id === 'valcombe' || t.id === 'sorne-dessus' ? 'breton' : 'village';
    const core = t.size === 'ville' || t.size === 'bourg';
    B.street(r, { spacing: core ? 13 : 16, setback: core ? 3 : 4.5, depth: [8, 12], len: [8, 13], levels: core ? [2, 3] : [1, 2], palette, inside, seed: r.id.length * 131 + Math.round(t.x), apartments: core ? 0.15 : 0, ...(r.id.endsWith('boulevard') ? { sides: [1] } : r.id.endsWith('-quai') ? { sides: [-1] } : {}) });
  }
  farmBuildings(B, farms);
  roadsideHouses(B, netRoads.filter((r) => roads.includes(r)));
  log(`${B.out.length} bâtiments`);

  // Sols : parcelles, plages, eau.
  const ctx: LandCtx = { farms: farms.map((f) => [f.x, f.z]) };
  const rv = TOWNS.find((t) => t.seaside)!;
  const rvAng = Math.atan2(rv.z, rv.x);
  const nearSeaside = (x: number, z: number) => Math.abs(angle(Math.atan2(z, x) - rvAng - 0.045)) < 0.12 && shoreDist(x, z) < 2200;
  const fields = parcels(ctx, nearSeaside);
  const shore = shoreAreas((x, z) => Math.abs(angle(Math.atan2(z, x) - rvAng - 0.045)) < 0.11);
  // Glacier des Lanternes : langue de glace (carte et sol), sans arbres ni parcelles.
  const ice: Vec2[] = [];
  {
    const [ax, az] = GLACIER.from;
    const [bx, bz] = GLACIER.to;
    const L = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / L;
    const uz = (bz - az) / L;
    const n = 24;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const w = GLACIER.half * (1 - 0.35 * t);
      ice.push([ax + (bx - ax) * t - uz * w, az + (bz - az) * t + ux * w]);
    }
    for (let k = n; k >= 0; k--) {
      const t = k / n;
      const w = GLACIER.half * (1 - 0.35 * t);
      ice.push([ax + (bx - ax) * t + uz * w, az + (bz - az) * t - ux * w]);
    }
  }
  // Névés : contour de la glace (capE = 1), cherché rayon par rayon.
  const capRing: Vec2[] = [];
  for (let k = 0; k < 96; k++) {
    const a = (k / 96) * Math.PI * 2;
    let lo = 0;
    let hi = 1.6;
    for (let it = 0; it < 24; it++) {
      const m = (lo + hi) / 2;
      if (capE(CAP.x + Math.cos(a) * CAP.rx * m, CAP.z + Math.sin(a) * CAP.rz * m) < 1) lo = m;
      else hi = m;
    }
    capRing.push([CAP.x + Math.cos(a) * CAP.rx * lo, CAP.z + Math.sin(a) * CAP.rz * lo]);
  }
  const areas: Area[] = [...B.areas, ...fields.filter((a) => !a.ring.some(([x, z]) => inGlacier(x, z, 30))), ...shore, { id: 'glacier', kind: 'glacier', layer: 'fields', ring: ice, name: 'Glacier des Lanternes' }, { id: 'calotte', kind: 'glacier', layer: 'fields', ring: capRing, name: 'Névés des Lanternes' }];
  const water = lakes();
  const ways = waterways((x, z) => idx.edgeDist(x, z) < 14);
  log(`${fields.length} parcelles, ${shore.length} morceaux de plage, ${water.length} plans d'eau, ${ways.length} cours d'eau`);

  // Graphe et itinéraires.
  const graph = buildGraph(roads);
  // Creux des chemins qui ne paraissent qu'une fois le graphe rééchantillonné (points resserrés au bord d'un
  // carrefour) : point bas remonté de quelques centimètres, jamais les extrémités (nœuds partagés).
  for (const e of graph.edges) {
    if (e.kind !== 'track') continue;
    const m = e.pts.length / 3;
    for (let it = 0; it < 20; it++) {
      let ch = false;
      for (let i = 4; i + 4 < m; i++) {
        const sag = (e.pts[(i - 4) * 3 + 1]! + e.pts[(i + 4) * 3 + 1]!) / 2 - e.pts[i * 3 + 1]!;
        if (sag <= 0.1) continue;
        e.pts[i * 3 + 1]! += Math.min(0.03, sag - 0.08);
        ch = true;
      }
      if (!ch) break;
    }
  }
  writeFileSync(join(OUT, 'graph.json'), JSON.stringify(graph));
  if (process.env.ISLAND_DEBUG_SAG)
    for (const e of graph.edges)
      for (let i = 4; i + 4 < e.pts.length / 3; i++) {
        const sag = (e.pts[(i - 4) * 3 + 1]! + e.pts[(i + 4) * 3 + 1]!) / 2 - e.pts[i * 3 + 1]!;
        if (sag > 0.12) console.log(`   · creux du graphe ${e.name} ${Math.round(e.pts[i * 3]!)},${Math.round(e.pts[i * 3 + 2]!)} ${(sag * 100).toFixed(0)} cm`);
      }
  log(`graphe : ${graph.nodes.length / 3} nœuds, ${graph.edges.length} arêtes`);
  const routes: RouteData[] = [];
  // L'Anneau : la boucle elle-même, départ devant les tribunes.
  const an = D.anneau;
  const start = an.pts.reduce((bi, p, i) => (Math.hypot(p[0] - ANNEAU.cx, p[2] - (ANNEAU.cz + ANNEAU.radius)) < Math.hypot(an.pts[bi]![0] - ANNEAU.cx, an.pts[bi]![2] - (ANNEAU.cz + ANNEAU.radius)) ? i : bi), 0);
  const ringPts = [...an.pts.slice(start), ...an.pts.slice(0, start)];
  let dd = 0;
  const anPoints = ringPts.map((p, i) => {
    if (i) dd += Math.hypot(p[0] - ringPts[i - 1]![0], p[2] - ringPts[i - 1]![2]);
    return { x: r2(p[0]), y: r2(p[1]), z: r2(p[2]), d: 0 };
  });
  let acc = 0;
  anPoints.forEach((p, i) => {
    if (i) acc += Math.hypot(p.x - anPoints[i - 1]!.x, p.z - anPoints[i - 1]!.z);
    p.d = r2(acc);
  });
  const anLen = acc + Math.hypot(anPoints[0]!.x - anPoints[anPoints.length - 1]!.x, anPoints[0]!.z - anPoints[anPoints.length - 1]!.z);
  void dd;
  routes.push({ id: 'anneau', name: 'Le Circuit des Lanternes', nameEn: 'Lantern circuit', loop: true, lengthM: r2(anLen), elevationGainM: 0, points: anPoints, segments: timedSegments({ id: 'anneau', sprints: [{ name: 'Sprint de la ligne opposée', x: ANNEAU.cx + 60, z: ANNEAU.cz - ANNEAU.radius, lengthM: 400 }, { name: 'Sprint des Tribunes', x: ANNEAU.cx + 30, z: ANNEAU.cz + ANNEAU.radius, lengthM: 400 }] }, { points: anPoints, lengthM: r2(anLen) } as RouteData), roadWidthM: ANNEAU.widthM, attribution: ATTRIBUTION, roadWidths: [{ startM: 0, endM: r2(anLen), widthM: ANNEAU.widthM }], surfaces: [{ startM: 0, endM: r2(anLen), surface: 'asphalt' }], landmarks: [{ name: 'Tribunes', d: 0 }], stepM: 2, minElevationM: ANNEAU.level, maxElevationM: ANNEAU.level, maxGradePct: 0, markings: 'full' });
  // Vélodrome de la Verrière : l'anneau de bois lui-même, départ au milieu de la ligne droite sud.
  {
    const vp = D.velodrome.pts;
    const vs = vp.reduce((bi, p, i) => (Math.hypot(p[0] - VERRIERE_RING.x, p[2] - (VERRIERE_RING.z + VERRIERE_RING.radius)) < Math.hypot(vp[bi]![0] - VERRIERE_RING.x, vp[bi]![2] - (VERRIERE_RING.z + VERRIERE_RING.radius)) ? i : bi), 0);
    const ring = [...vp.slice(vs), ...vp.slice(0, vs)];
    let a2 = 0;
    const pts = ring.map((p, i) => {
      if (i) a2 += Math.hypot(p[0] - ring[i - 1]![0], p[2] - ring[i - 1]![2]);
      return { x: r2(p[0]), y: r2(p[1]), z: r2(p[2]), d: r2(a2) };
    });
    const len = a2 + Math.hypot(pts[0]!.x - pts[pts.length - 1]!.x, pts[0]!.z - pts[pts.length - 1]!.z);
    routes.push({ id: VERRIERE_ROUTE, name: 'Vélodrome de la Verrière', nameEn: 'Glasshouse Velodrome', loop: true, lengthM: r2(len), elevationGainM: 0, points: pts, segments: [], roadWidthM: 6, attribution: ATTRIBUTION, roadWidths: [{ startM: 0, endM: r2(len), widthM: 6 }], surfaces: [{ startM: 0, endM: r2(len), surface: 'wood' }], landmarks: [{ name: 'Vélodrome de la Verrière', d: 0 }], stepM: 2, minElevationM: pts[0]!.y, maxElevationM: pts[0]!.y, maxGradePct: 0, markings: 'none' });
  }
  const pg = TOWNS.find((t) => t.id === 'pont-du-glacier')!;
  const netPts = { ...net, climbFoot: [pg.x, pg.z] as Vec2 };
  // Tracé seul : points du réseau gardés pour la mise au point des itinéraires (sans refaire le tracé).
  if (process.env.ISLAND_PLAN) writeFileSync(join(OUT, 'net.json'), JSON.stringify(netPts));
  for (const spec of routeSpecs(netPts)) {
    // Longue boucle : si un point de passage oblige à un demi-tour, un point sur deux, puis sur trois.
    // Point de passage qui oblige à un demi-tour : un point sur deux, sur trois, ou l'un des points retiré.
    const tries: RouteSpec[] = [spec, ...[2, 3].filter(() => spec.waypoints.length > 6).map((step) => ({ ...spec, waypoints: spec.waypoints.filter((_, k) => k % step === 0) })), ...spec.waypoints.slice(1).map((_, i) => ({ ...spec, waypoints: spec.waypoints.filter((__, k) => k !== i + 1) }))];
    let r: RouteData | null = null;
    let flaw: string | null = 'impossible';
    for (const t of tries) {
      const got = planRoute(graph, t);
      if (!got) continue;
      const why = routeFlaw(got);
      if (!r || (flaw && !why)) {
        r = got;
        flaw = why;
      }
      if (!why) break;
    }
    if (!r) {
      console.log(`   · itinéraire impossible : ${spec.id}`);
      continue;
    }
    if (flaw) {
      console.log(`   · itinéraire écarté : ${spec.id} (${flaw})`);
      continue;
    }
    routes.push(r);
  }
  for (const r of routes) writeFileSync(join(OUT, 'routes', `${r.id}.json`), JSON.stringify(encodeRoute(r)));
  for (const r of routes) log(`  ${r.id} : ${(r.lengthM / 1000).toFixed(1)} km, D+ ${r.elevationGainM.toFixed(0)} m, pente max ${r.maxGradePct} %, ${r.segments.map((s) => `${s.kind} « ${s.name} » ${(s.endM - s.startM).toFixed(0)} m`).join(', ') || 'aucun segment'}${r.hairpins?.length ? `, ${r.hairpins.length} lacets` : ''}`);

  // Réglage du relief : ISLAND_PLAN=1 s'arrête au tracé (30 s).
  if (process.env.ISLAND_PLAN) return log('tracé seul');
  // Tuiles : altitudes et bois en parallèle, entités ici.
  const tiles: Array<{ id: string; tx: number; tz: number }> = [];
  for (let tx = Math.floor(ISLAND.minX / T); tx < Math.ceil(ISLAND.maxX / T); tx++) for (let tz = Math.floor(ISLAND.minZ / T); tz < Math.ceil(ISLAND.maxZ / T); tz++) tiles.push({ id: `${tx}_${tz}`, tx, tz });
  const serial = roads.map((r) => ({ pts: r.pts.flat(), loop: r.loop, flat: r.flat, blend: r.blend, width: r.width, kind: r.kind }));
  let lastPct = -1;
  const res = await runPool<{ min: number; max: number; baseM: number; stepM: number; hi: boolean; bytes: number; forests: Array<{ kind: string; rings: Vec2[][] }>; heath: Vec2[][]; rock: Vec2[][] }>(
    { type: 'init', roads: serial, farms: ctx.farms },
    tiles.map((t) => ({ type: 'tile', id: t.id, minX: t.tx * T, minZ: t.tz * T, size: T, dir: join(OUT, 'tiles') })),
    (done, total) => {
      const pct = Math.floor((done / total) * 10);
      if (pct !== lastPct) {
        lastPct = pct;
        log(`tuiles ${done}/${total}`);
      }
    },
  );
  const index: WorldMeta['tiles'] = [];
  const flatRing = (ring: Vec2[]) => ring.flatMap((p) => [r2(p[0]), r2(p[1])]);
  tiles.forEach((t, k) => {
    const h = res[k]!;
    const bounds = { minX: t.tx * T, minZ: t.tz * T, maxX: (t.tx + 1) * T, maxZ: (t.tz + 1) * T };
    const tile: WorldTile = {
      id: t.id,
      tx: t.tx,
      tz: t.tz,
      bounds,
      heights: { baseM: h.baseM, stepM: h.stepM, encoding: 'uint16le', delta: true, lo: { n: 125, resolutionM: 8, file: `${t.id}.lo.u16` }, ...(h.hi ? { hi: { n: 500, resolutionM: 2, file: `${t.id}.hi.u16` } } : {}) },
      roads: [],
      buildings: [],
      forests: h.forests.map((f, i) => ({ id: `bois-${t.id}-${i}`, kind: f.kind as 'deciduous', rings: f.rings.map(flatRing) })),
      fields: [],
      landuse: [],
      water: [],
      waterways: [],
      railways: [],
      pois: [],
    };
    if (h.heath.length) tile.fields.push({ id: `lande-${t.id}`, kind: 'heath', rings: h.heath.map(flatRing) });
    if (h.rock.length) tile.fields.push({ id: `roche-${t.id}`, kind: 'bare', rings: h.rock.map(flatRing) });
    for (const r of roads) {
      if (!r.pts.some((p) => p[0] >= bounds.minX - 2 && p[0] <= bounds.maxX + 2 && p[2] >= bounds.minZ - 2 && p[2] <= bounds.maxZ + 2)) continue;
      const pts = r.loop ? [...r.pts, r.pts[0]!] : r.pts;
      const parts = clipPolyline(pts, bounds);
      if (r.loop && parts.length > 1) {
        const first = parts[0]!;
        const last = parts[parts.length - 1]!;
        const a = last[last.length - 1]!;
        if (Math.hypot(a[0] - first[0]![0], a[2] - first[0]![2]) < 1e-6) {
          parts[0] = [...last, ...first.slice(1)];
          parts.pop();
        }
      }
      parts.forEach((piece, i) => tile.roads.push({ id: `${r.id}-${i}`, kind: r.kind, name: r.name, width: r.width, surface: r.surface, flatten: [r.flat, r.flat + r.blend], pts: piece.flatMap((p) => [r2(p[0]), r2(p[1]), r2(p[2])]) }));
    }
    for (const b of B.out) {
      const cx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length;
      const cz = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
      if (cx < bounds.minX || cx >= bounds.maxX || cz < bounds.minZ || cz >= bounds.maxZ) continue;
      tile.buildings.push({ id: b.id, kind: b.kind, height: b.height, levels: b.levels, roof: b.roof, y: r2(b.y), pts: b.pts.flatMap((p) => [r2(p[0]), r2(p[1])]), ...(b.name ? { name: b.name } : {}), ...(b.colour ? { colour: b.colour } : {}), ...(b.material ? { material: b.material } : {}) });
    }
    for (const a of areas) {
      const c = clipPolygon(a.ring, bounds);
      if (c.length < 3 || Math.abs(polygonArea(c)) < 1) continue;
      const entry = { id: a.id, kind: a.kind, ...(a.name ? { name: a.name } : {}), rings: [flatRing(c)] };
      if (a.layer === 'forests') tile.forests.push(entry as WorldTile['forests'][number]);
      else tile[a.layer].push(entry);
    }
    for (const w of water) {
      const c = clipPolygon(w.ring, bounds);
      if (c.length >= 3 && Math.abs(polygonArea(c)) > 1) tile.water.push({ id: w.id, kind: w.kind, ...(w.name ? { name: w.name } : {}), level: w.level, rings: [flatRing(c)] });
    }
    for (const w of ways) for (const piece of clipPolyline2(w.pts, bounds)) if (piece.length >= 2) tile.waterways.push({ id: w.id, kind: w.kind, width: w.width, name: w.name, pts: piece.flatMap((p) => [r2(p[0]), r2(p[1])]) });
    const json = JSON.stringify(tile);
    writeFileSync(join(OUT, 'tiles', `${t.id}.json`), json);
    index.push({ id: t.id, tx: t.tx, tz: t.tz, baseM: h.baseM, minM: r2(h.min), maxM: r2(h.max), lods: h.hi ? ['lo', 'hi'] : ['lo'], bytes: h.bytes + Buffer.byteLength(json), ...(h.stepM !== 0.01 ? { stepM: h.stepM } : {}) });
  });
  log('tuiles écrites');

  writeFileSync(join(OUT, 'places.json'), JSON.stringify(B.places));
  const sr = TOWNS.find((t) => t.id === 'saint-avel')!;
  const meta: WorldMeta = {
    formatVersion: 1,
    id: ISLAND.id,
    name: ISLAND.name,
    crs: 'EPSG:2154',
    // Repère fictif, en mer au large de la Corse : ne recouvre aucune zone réelle ni un autre monde Poly.
    originL93: { x: 1330000, y: 5500000 },
    bounds: { minX: ISLAND.minX, minZ: ISLAND.minZ, maxX: ISLAND.maxX, maxZ: ISLAND.maxZ },
    tileSizeM: T,
    heightResolutionM: 2,
    heightEncoding: { type: 'uint16le', stepM: 0.01, rowOrder: 'north-to-south', colOrder: 'west-to-east' },
    lods: [
      { id: 'lo', resolutionM: 8, n: 125, suffix: '.lo.u16' },
      { id: 'hi', resolutionM: 2, n: 500, suffix: '.hi.u16' },
    ],
    tiles: index,
    routes: routes.map((r, i) => ({ id: r.id, file: `routes/${r.id}.json`, name: r.name, nameEn: r.nameEn ?? r.name, lengthM: r.lengthM, elevationGainM: r.elevationGainM, loop: r.loop, main: i === 0, ...(r.bike ? { bike: r.bike } : {}) })),
    mainRoute: 'anneau',
    attribution: ATTRIBUTION,
    open: { graph: 'graph.json', start: { x: sr.x + 3, z: sr.z }, places: 'places.json', map: 'carte.png' },
    sea: { levelM: 0 },
  };
  writeFileSync(join(OUT, 'world.json'), JSON.stringify(meta, null, 1));
  log(`${refill(OUT, true).nodes} points du sol remontés sous les routes qui flottaient`);
  log('monde écrit, contrôles…');
  const report = verifyWorld(OUT);
  for (const line of report.lines) console.log(line);
  log(report.ok ? 'contrôles au vert' : 'contrôles en échec');
  if (!report.ok) process.exitCode = 1;
  // Menu du jeu : catalogue des zones et pack de tuiles ; carte de l'île (menu, mini-carte, carte complète).
  else if (!TRIAL) {
    publishIsland(OUT);
    // tsx chargé dans ce même Node (npx échoue sous Windows quand il passe par le script npm du serveur).
    execFileSync(process.execPath, ['--import', 'tsx', join(import.meta.dirname, 'map.ts'), '--px', '25', '--out', join(OUT, 'carte.png')], { stdio: 'inherit' });
    execFileSync(process.execPath, ['--import', 'tsx', join(import.meta.dirname, 'map.ts'), '--px', '40', '--style', 'flat', '--out', join(OUT, 'vignette.png')], { stdio: 'inherit' });
  }
}

// Lancement direct seulement (les fonctions servent aussi aux scripts de mise au point).
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) void main();
