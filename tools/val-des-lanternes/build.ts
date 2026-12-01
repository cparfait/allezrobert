import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { RoadGraphData, RoadGraphEdge } from '../../packages/shared/src/roadgraph.ts';
import type { RouteData, RoutePoint, WorldMeta, WorldPlace, WorldTile } from '../../packages/shared/src/route.ts';
import { encodeRoute } from '../../packages/shared/src/routeCodec.ts';
import { VERRIERE_FLOOR, VERRIERE_RING as ring, VERRIERE_ROUTE } from '../../apps/client/src/world/lands/verriereTrack.ts';
import { publishIsland } from '../island/src/catalogue.ts';
import { chaikin, clipPolygon, clipPolyline, ellipse, orientedRect, resample, type Vec3 } from '../island/src/geom.ts';

type Point = [number, number];
const id = 'val-des-lanternes';
const name = 'Le Val des Lanternes';
const attribution = ['© Allez Robert — monde fictif original'];
const dir = process.env.AR_VAL_OUTPUT_DIR
  ? resolve(process.env.AR_VAL_OUTPUT_DIR) : resolve(import.meta.dirname, '../../apps/client/public/worlds', id);
const bounds = { minX: -1500, maxX: 2000, minZ: -2000, maxZ: 1000 };
const tileSizeM = 500;
const lake = { x: -935, z: -145, rx: 365, rz: 280, level: 252 };
const round = (n: number) => Math.round(n * 100) / 100;
const smooth = (t: number) => {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped * clamped * (3 - 2 * clamped);
};

function terrain(x: number, z: number): number {
  const ridge = 278 * smooth((-z - 100) / 1700) * smooth((x + 570) / 1570);
  const peak = (cx: number, cz: number, rx: number, rz: number, h: number) =>
    h * Math.exp(-(((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2));
  const relief = 264 + ridge + peak(1350, -1690, 670, 690, 126) + peak(-650, -1560, 740, 670, 182)
    + 7 * Math.sin(x / 425 + z / 600) + 4 * Math.cos(z / 240 + x / 530);
  const shore = Math.hypot((x - lake.x) / lake.rx, (z - lake.z) / lake.rz);
  const basin = (lake.level - 7) * (1 - smooth((shore - 0.65) / 0.35)) + lake.level * smooth((shore - 0.65) / 0.35);
  const land = basin + (relief - basin) * smooth((shore - 1) / 0.23);
  return VERRIERE_FLOOR + (land - VERRIERE_FLOOR) * smooth((Math.hypot(x - ring.x, z - ring.z) - 72) / 95);
}

const start: Point = [-250, 375];
const raceLine: Point = [-14, 375];
const square: Point = [290, 375];
const junction: Point = [-660, 220];
const trackStart: Point = [ring.x - ring.half, ring.z + ring.radius];
const trackFar: Point = [ring.x + ring.half, ring.z - ring.radius];
const summit: Point = [1015, -1670];
const trackOutline: Point[] = [trackStart, [ring.x + ring.half, trackStart[1]]];
for (let i = 1; i <= 90; i++) {
  const angle = Math.PI / 2 - Math.PI * i / 90;
  trackOutline.push([ring.x + ring.half + ring.radius * Math.cos(angle), ring.z + ring.radius * Math.sin(angle)]);
}
trackOutline[trackOutline.length - 1] = trackFar;
trackOutline.push([ring.x - ring.half, trackFar[1]]);
for (let i = 1; i < 90; i++) {
  const angle = -Math.PI / 2 - Math.PI * i / 90;
  trackOutline.push([ring.x - ring.half + ring.radius * Math.cos(angle), ring.z + ring.radius * Math.sin(angle)]);
}
trackOutline.push(trackStart);

function path(points: Point[], step = 4, soft = true): Vec3[] {
  return resample(soft ? chaikin(points, 3) : points, step).map(([x, z]) => [round(x), round(terrain(x, z)), round(z)]);
}

const streets = [
  { a: 0, b: 6, name: 'Grand’Rue de Saint-Avel', width: 7, points: path([start, raceLine], 2) },
  { a: 1, b: 2, name: 'Chemin des vergers', width: 6, points: path([square, [346, 299], [376, 112], [301, -86], [216, -204], [-50, -214], [-290, -145], [-605, -34], [-690, 97], junction]) },
  { a: 2, b: 0, name: 'Route du lac de Verre', width: 6, points: path([junction, [-608, 334], [-442, 375], start]) },
  { a: 1, b: 3, name: 'Route du col des Lanternes', width: 5.2, points: path([square, [403, 313], [603, 288], [925, 200], [1120, -75], [1490, -230], [1620, -555], [1350, -645], [969, -505], [820, -607], [1020, -845], [1430, -1000], [1470, -1090], [1180, -1195], [810, -1090], [666, -1230], [805, -1420], [1030, -1476], summit], 3) },
  { a: 2, b: 4, name: 'Accès à la Verrière', width: 5, points: path([junction, [-716, 367], [-830, 520], [-890, 672], [-999, 663], trackStart]) },
  { a: 4, b: 5, name: 'Piste de la Verrière', width: 6, points: path(trackOutline.slice(0, 92), 0.6, false) },
  { a: 5, b: 4, name: 'Piste de la Verrière', width: 6, points: path(trackOutline.slice(91), 0.6, false) },
  { a: 6, b: 1, name: 'Grand’Rue de Saint-Avel', width: 7, points: path([raceLine, square], 2) },
];

// The pass is engineered as a continuous climb, including through the switchbacks.
// Lay its roadbed into the surrounding relief using the nearest sampled alignment.
const pass = streets[3]!.points;
const profile = [[0, pass[0]![1]], [920, 275], [1550, 306], [2300, 366], [3000, 436],
  [3650, 507], [4200, 566], [4685, pass.at(-1)![1]]] as const;
const passIndex = new Map<string, Vec3[]>();
const corridor = 124;
let distance = 0;
let interval = 0;
for (let i = 0; i < pass.length; i++) {
  const p = pass[i]!;
  const prev = pass[i - 1];
  if (prev) distance += Math.hypot(p[0] - prev[0], p[2] - prev[2]);
  while (interval < profile.length - 2 && distance > profile[interval + 1]![0]) interval++;
  const [from, a] = profile[interval]!;
  const [to, b] = profile[interval + 1]!;
  p[1] = round(a + (b - a) * Math.min(1, (distance - from) / (to - from)));
  const cellX = Math.floor(p[0] / corridor);
  const cellZ = Math.floor(p[2] / corridor);
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const key = `${cellX + dx},${cellZ + dz}`;
      const bucket = passIndex.get(key);
      if (bucket) bucket.push(p);
      else passIndex.set(key, [p]);
    }
  }
}

function sculptedTerrain(x: number, z: number): number {
  const original = terrain(x, z);
  const nearby = passIndex.get(`${Math.floor(x / corridor)},${Math.floor(z / corridor)}`);
  if (!nearby) return original;
  let best = corridor ** 2;
  let target = original;
  for (const [px, y, pz] of nearby) {
    const squared = (x - px) ** 2 + (z - pz) ** 2;
    if (squared < best) {
      best = squared;
      target = y;
    }
  }
  return target + (original - target) * smooth((Math.sqrt(best) - 7) / (corridor - 7));
}

function route(id: string, name: string, nameEn: string, edges: number[], loop: boolean): RouteData {
  const points: RoutePoint[] = [];
  const roadWidths: NonNullable<RouteData['roadWidths']> = [];
  let d = 0;
  let elevationGainM = 0;
  for (const index of edges) {
    const road = streets[index]!;
    const startM = d;
    for (const [x, y, z] of points.length ? road.points.slice(1) : road.points) {
      const prev = points.at(-1);
      if (prev) {
        d += Math.hypot(x - prev.x, z - prev.z);
        elevationGainM += Math.max(0, y - prev.y);
      }
      points.push({ x, y, z, d });
    }
    roadWidths.push({ startM, endM: d, widthM: road.width });
  }
  return { id, name, nameEn, lengthM: d, elevationGainM: round(elevationGainM), loop, roadWidthM: streets[edges[0]!]!.width, roadWidths, points, segments: [], attribution };
}

const village = route('criterium-de-saint-avel', 'Critérium de Saint-Avel', 'Saint-Avel Criterium', [7, 1, 2, 0], true);
const climb = route('col-des-lanternes', 'Col des Lanternes', 'Lantern Pass', [0, 7, 3], false);
const kmStart = climb.roadWidths![1]!.endM + profile[1][0];
climb.segments.push({
  id: 'montee-des-lanternes', kind: 'kom', name: 'Col des Lanternes', startM: kmStart, endM: climb.lengthM,
  avgGrade: round(100 * (climb.points.at(-1)!.y - profile[1][1]) / (climb.lengthM - kmStart)),
});
const velodrome = route(VERRIERE_ROUTE, 'Vélodrome de la Verrière', 'Glasshouse Velodrome', [5, 6], true);
velodrome.surfaces = [{ startM: 0, endM: velodrome.lengthM, surface: 'wood' }];
const routes = [village, climb, velodrome];

const places: WorldPlace[] = [
  { name: 'Saint-Avel', kind: 'village', x: -30, z: 375 },
  { name: 'Col des Lanternes', kind: 'peak', x: summit[0], z: summit[1] },
  { name: 'Vélodrome de la Verrière', kind: 'hamlet', x: ring.x, z: ring.z },
  { name: 'Lac de Verre', kind: 'lake', x: lake.x, z: lake.z },
];
const trackEdge = (i: number) => i === 5 || i === 6;
const edges: RoadGraphEdge[] = streets.map((road, i) => ({
  a: road.a, b: road.b, kind: 'residential', name: road.name, width: road.width,
  len: road.points.slice(1).reduce((d, p, i) => d + Math.hypot(p[0] - road.points[i]![0], p[2] - road.points[i]![2]), 0),
  surface: trackEdge(i) ? 'wood' : 'asphalt',
  oneway: trackEdge(i) ? 1 : 0, pts: road.points.flat(),
}));
const graph: RoadGraphData = {
  formatVersion: 1, edges, attribution,
  nodes: [start, square, junction, summit, trackStart, trackFar, raceLine].flatMap(([x, z]) => [round(x), round(terrain(x, z)), round(z)]),
};

const houses: WorldTile['buildings'] = [];
const plaster = ['#dcb28b', '#e7ca9e', '#e0bf9a', '#bb8d71', '#d2a782'];
const roofs = ['#985842', '#a76448', '#6b5c55', '#94614d'];
function house(cx: number, cz: number, length: number, width: number, height: number, kind = 'house'): void {
  const index = houses.length;
  const footprint = orientedRect(cx, cz, length / 2, width / 2, 0);
  houses.push({
    id: `house-${index}`, kind, height, levels: kind === 'tower' ? 3 : height > 9 ? 3 : 2,
    roof: { shape: kind === 'tower' ? 'pyramidal' : index % 4 === 1 ? 'hipped' : 'gabled', height: kind === 'tower' ? 4 : 2.4, colour: roofs[index % roofs.length], material: 'tiles' },
    colour: plaster[index % plaster.length], material: index % 3 ? 'render' : 'stone',
    y: round(Math.min(...footprint.map(([x, z]) => sculptedTerrain(x, z)))) - 0.12, pts: footprint.flat(),
  });
}
for (const side of [-1, 1]) {
  for (let i = 0; i < 42; i++) {
    if ([6, 14, 15, 23, 31].includes(i)) continue;
    house(-334 + 12.8 * i + (side > 0 ? 3.1 : 0), 375 + side * (13.7 + (i % 3) * 0.6), 10.1 + (i % 4) * 0.43, 9.1 + (i % 3) * 0.8, 8.3 + (i % 5) * 0.8);
  }
}
house(-156, 411, 29, 13, 14.8, 'church');
house(-143, 412, 6, 7, 23, 'tower');
house(234, 352, 19, 13, 10.5, 'public');
house(1046, -1681, 18, 12, 8.5, 'public');
house(1056, -1690, 6, 6, 19, 'tower');
house(-1036, 665, 25, 10, 7, 'public');

function grove(cx: number, cz: number, rx: number, rz: number, angle: number, seed: number): Point[] {
  return ellipse(cx, cz, rx, rz, 80, angle).map(([x, z], i) => {
    const theta = 2 * Math.PI * i / 80;
    const scale = 1 + 0.13 * Math.sin(theta * 3 + seed) + 0.08 * Math.cos(theta * 7 - seed)
      + 0.035 * Math.sin(theta * 18 + seed);
    return [cx + (x - cx) * scale, cz + (z - cz) * scale];
  });
}

const forests = [
  { kind: 'conifer' as const, poly: grove(-730, -1170, 775, 522, 0.21, 1) },
  { kind: 'conifer' as const, poly: grove(1115, -1365, 768, 516, 0.34, 3) },
  { kind: 'mixed' as const, poly: grove(665, -584, 472, 279, -0.5, 7) },
  { kind: 'deciduous' as const, poly: grove(-1104, 225, 321, 128, 0.05, 8) },
];
const fields = [
  { kind: 'orchard', poly: orientedRect(225, 124, 153, 99, -0.1) },
  { kind: 'farmland', poly: orientedRect(568, 630, 276, 155, -0.12) },
  { kind: 'farmland', poly: orientedRect(-210, 625, 258, 133, 0.12) },
  { kind: 'meadow', poly: orientedRect(1291, -60, 396, 150, -0.37) },
];
const waterOutline = ellipse(lake.x, lake.z, lake.rx, lake.rz, 110);
const tileIndices: WorldMeta['tiles'] = [];
const lods: WorldMeta['lods'] = [
  { id: 'lo', resolutionM: 10, n: 50, suffix: '.lo.u16' },
  { id: 'hi', resolutionM: 4, n: 125, suffix: '.hi.u16' },
];
const stepM = 0.02;
const baseM = 230;
const json = (file: string, data: unknown) => writeFileSync(join(dir, file), `${JSON.stringify(data)}\n`);
mkdirSync(join(dir, 'routes'), { recursive: true });
mkdirSync(join(dir, 'tiles'), { recursive: true });

for (let tz = bounds.minZ / tileSizeM; tz < bounds.maxZ / tileSizeM; tz++) {
  for (let tx = bounds.minX / tileSizeM; tx < bounds.maxX / tileSizeM; tx++) {
    const key = `${tx}_${tz}`;
    const rect = { minX: tx * tileSizeM, minZ: tz * tileSizeM, maxX: (tx + 1) * tileSizeM, maxZ: (tz + 1) * tileSizeM };
    const contains = (x: number, z: number) => x >= rect.minX && x < rect.maxX && z >= rect.minZ && z < rect.maxZ;
    const tileRoads = streets.flatMap((road, i) => clipPolyline(road.points, rect).map((pts, j) => ({
      id: `street-${i}-${j}`, kind: 'residential', name: road.name, width: road.width,
      surface: trackEdge(i) ? 'wood' : 'asphalt', pts: pts.flat(),
    })));
    const grid = (lod: WorldMeta['lods'][number]) => {
      const file = `${key}${lod.suffix}`;
      const buffer = Buffer.alloc((lod.n + 1) ** 2 * 2);
      let min = Infinity;
      let max = -Infinity;
      for (let row = 0; row <= lod.n; row++) {
        for (let col = 0; col <= lod.n; col++) {
          const y = sculptedTerrain(rect.minX + col * lod.resolutionM, rect.minZ + row * lod.resolutionM);
          const q = Math.round((y - baseM) / stepM);
          min = Math.min(min, y);
          max = Math.max(max, y);
          buffer.writeUInt16LE(q, (row * (lod.n + 1) + col) * 2);
        }
      }
      writeFileSync(join(dir, 'tiles', file), buffer);
      return { data: { file, n: lod.n, resolutionM: lod.resolutionM }, bytes: buffer.length, min, max };
    };
    const lo = grid(lods[0]!);
    // Keep both LODs for tiles along a road so the installed world looks the same offline.
    const hi = tileRoads.length ? grid(lods[1]!) : undefined;
    const cover = <T extends string>(areas: Array<{ kind: T; poly: Point[] }>, prefix: string) =>
      areas.flatMap(({ kind, poly }, i) => {
        const area = clipPolygon(poly, rect);
        return area.length >= 3 ? [{ id: `${prefix}-${i}`, kind, rings: [area.flat()] }] : [];
      });
    const water = clipPolygon(waterOutline, rect);
    const tile: WorldTile = {
      id: key, tx, tz, bounds: rect,
      heights: { baseM, stepM, encoding: 'uint16le', lo: lo.data, ...(hi ? { hi: hi.data } : {}) },
      roads: tileRoads, buildings: houses.filter(({ pts }) => contains((pts[0]! + pts[4]!) / 2, (pts[1]! + pts[5]!) / 2)),
      forests: cover(forests, 'forest'), fields: cover(fields, 'field'), landuse: [],
      water: water.length >= 3 ? [{ id: 'lac-de-verre', kind: 'lake', name: 'Lac de Verre', level: lake.level, rings: [water.flat()] }] : [],
      waterways: [], railways: [], pois: [],
    };
    const payload = JSON.stringify(tile);
    writeFileSync(join(dir, 'tiles', `${key}.json`), payload);
    tileIndices.push({
      id: key, tx, tz, baseM, minM: Math.floor(Math.min(lo.min, hi?.min ?? lo.min)),
      maxM: Math.ceil(Math.max(lo.max, hi?.max ?? lo.max)), lods: hi ? ['lo', 'hi'] : ['lo'],
      bytes: Buffer.byteLength(payload) + lo.bytes + (hi?.bytes ?? 0),
    });
  }
}

const meta: WorldMeta = {
  formatVersion: 1, id, name, fictional: true, crs: 'EPSG:2154', originL93: { x: 92000, y: 6809000 },
  bounds, tileSizeM, heightResolutionM: 4, heightEncoding: { type: 'uint16le', stepM, rowOrder: 'north-to-south', colOrder: 'west-to-east' },
  lods, tiles: tileIndices, mainRoute: village.id, attribution,
  routes: routes.map((r) => ({ id: r.id, name: r.name, file: `routes/${r.id}.json`, loop: r.loop, lengthM: round(r.lengthM), elevationGainM: r.elevationGainM, main: r === village })),
  open: { graph: 'graph.json', start: { x: start[0], z: start[1] }, places: 'places.json', map: 'carte.png' },
};
json('world.json', meta);
json('graph.json', graph);
json('places.json', places);
for (const r of routes) json(`routes/${r.id}.json`, encodeRoute(r));
const atlas = resolve(import.meta.dirname, '../archipel-des-volcans/src/map.ts');
for (const [file, px, style] of [['carte.png', '2.5', 'atlas'], ['vignette.png', '5', 'flat']]) {
  execFileSync(process.execPath, ['--import', 'tsx', atlas, '--dir', dir, '--px', px!, '--style', style!,
    '--all-roads', '--out', join(dir, file!)], { stdio: 'inherit' });
}
publishIsland(dir);
