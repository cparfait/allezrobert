import * as THREE from 'three/webgpu';
import { uv, attribute, mix, smoothstep, step, fract, floor, hash, min, vec2, vec3, vec4, float, uniform, mx_noise_float, positionWorld, positionLocal, clamp, abs, max, fwidth, mrt, normalMap, normalView, output, packNormalToRGB, cos, mod, cameraPosition } from 'three/tsl';
import { LOW_POLY } from '../engine/style.ts';
import { longchampInfieldRoads } from './longchampRacecourse.ts';
import type { LoadedTile, TileRoad } from './types.ts';
import type { Season } from './environment.ts';
import { asphaltGrain, polyAsphaltTone } from './asphalt.ts';
import { isRouteTwin } from './splat.ts';
import { chainPieces, ribbonIndex, sideRoadStrips, type RouteFootprint } from './ribbon.ts';
import { cloudShade } from './clouds.ts';
import { LAMP_STRENGTH, LAMP_FROM_CURB, LAMP_LEFT, LAMP_RIGHT, LAMP_SPACING, LAMP_STAGGERED, ROAD_FX, RoadLightingModel, asphaltColor, asphaltGrainSoft, decalShade, lampIsLeft, lampPool, reflectAlpha, rippleNormal, wetAlbedo, wetMasks, wetRoughness } from './roadSurface.ts';
import { LampField, NearLampLights, createLampMaterial, type LampSpot } from './streetLamps.ts';
import { CURB_H, CURB_W, StreetIndex, pushSidewalk, dropShortRuns, refineSidewalkEnds, bevelSidewalkEnds, resampleStrip, trimOverBank, WALK_STRIDE, walkHeight, type EdgeKind, type MeshSink, type SideProfiles } from './sidewalks.ts';
import { DECAL_CROSSWALK, DECAL_GRATE, DECAL_GUTTER, DECAL_OIL, GUTTER_W, decalAtCrossing, placeDecals, pushDecal, stripSeed } from './roadDecals.ts';
import { CELL_M, type Band, type StreetInput } from './streetSurface.ts';
import { PathIndex, pushPart, type CellMesh } from './streetMesh.ts';
import { requestStreets } from './streetClient.ts';
import { tune } from '../dev/tuning.ts';
import { PARKED_CARS, ParkedCars, createParkingMaterial, parkingMarksGeometry } from './parkedCars.ts';
import { parkingIndex, planParking, type ParkedSpot, type ParkingMarks } from './parkedPlan.ts';
import { SHOP_SIGNS, buildShopSigns, createSignMaterial, shopGlyphs } from './shopSigns.ts';
import { planShops } from './shopPlan.ts';
import { PASSERS, Passers } from './passersBy.ts';
import { laneIndex, lanesOf, linkLanes, type Lane } from './passersPlan.ts';
import { bollardGeometry, buildShopProps, createBollardMaterial, createPropMaterial, placeBollards } from './streetProps.ts';
import { buildBridgeRailings, createRailingMaterial } from './bridgeRailings.ts';
import { buildGuardRails, createGuardRailMaterial, GUARD_RAILS } from './guardRails.ts';
import { inVelodrome, TRACK_WORLD } from './lands/velodromes.ts';
import { activePolyWorld } from './polyWorlds.ts';

/** Réglages (?reglages, voir dev/tuning.ts). */
const ASPHALT = tune('route.enrobe', "Teinte de l'enrobé", 1, 0.4, 2.5, 0.02);
const WEAR = tune('route.usure', "Usure de l'enrobé", 0, -0.5, 0.5, 0.01);
const DECALS = tune('route.defauts', 'Défauts et équipements', 1, 0, 1, 0.02);
const SLAB_TINT = tune('trottoir.teinte', 'Teinte des trottoirs', 1, 0.4, 2.5, 0.02);
const WALL_SHADOW = tune('trottoir.ombre', 'Ombre au pied des murs', 0.45, 0, 1, 0.01);
const SHOP_LIGHT = tune('nuit.vitrines', 'Lumière des vitrines', 1, 0, 3, 0.05);
tune('pluie.forcer', 'Forcer la pluie (chaussée)', 0, 0, 1, 0.01);

/** Routes revêtues avec marquage axial (départementales et plus). */
const MARKED = new Set(['primary', 'secondary', 'tertiary', 'trunk', 'primary_link', 'secondary_link']);
/** Herbe des bords de chemin (style Poly), accordée au talus de la saison (terrain.ts) ; blanchie par la neige. */
const VERGE: Record<Season, string> = { spring: '#8ed376', summer: '#97d67a', autumn: '#97d67a', winter: '#e6eeea' };
const vergeColor = uniform(new THREE.Color(VERGE.summer));
/** Saison des chemins : feuilles mortes à l'automne (1), neige tassée l'hiver (2). */
const trailSeason = uniform(0);
/** Pluie sur les chemins (0–1, network.wetness) : boue plus sombre, flaques. */
const trailWet = uniform(0);
export function setTrailWet(wet: number): void {
  trailWet.value = wet;
}
export function setTrailVerge(season: Season): void {
  vergeColor.value.set(VERGE[season]);
  trailSeason.value = season === 'autumn' ? 1 : season === 'winter' ? 2 : 0;
}

/**
 * Chemins du style Poly, en aplats irréguliers : stabilisé clair à deux ornières et bande d'herbe au milieu, ou sentier
 * de terre (moins de 2,7 m de large) avec une trace usée ; plaques de teinte, cailloux, bords mangés par l'herbe.
 */
function trailColor(across: THREE.Node<'float'>, along: THREE.Node<'float'>, half: THREE.Node<'float'>, ax: THREE.Node<'float'>, code: THREE.Node<'float'>) {
  const p = positionWorld.xz;
  const big = mx_noise_float(p.mul(0.33));
  const mid = mx_noise_float(p.mul(1.25).add(31));
  const fine = mx_noise_float(p.mul(4.5).add(7));
  // Bords d'aplats nets de près, fondus au loin (pas de scintillement).
  const over = (v: THREE.Node<'float'>, t: number) => smoothstep(float(t).sub(fwidth(v)).sub(0.015), float(t).add(fwidth(v)).add(0.015), v);
  const v = big.mul(0.7).add(mid.mul(0.5));
  // Matière (TRAIL_CODE) : partie décimale du revêtement, sans le quart ajouté sur les ponts.
  const f = fract(code);
  const kind = floor(f.sub(step(0.24, f).mul(0.25)).div(0.02).add(0.5));
  const is = (k: number) => float(1).sub(step(0.5, abs(kind.sub(k))));
  const base0 = TRAIL_LOOKS[0] as TrailLook;
  const pick = (of: (look: TrailLook) => number): THREE.Node<'float'> => {
    let s: THREE.Node<'float'> = float(of(base0));
    TRAIL_LOOKS.forEach((look, k) => {
      if (k > 0 && of(look) !== of(base0)) s = s.add(is(k).mul(of(look) - of(base0)));
    });
    return s;
  };
  // Mêmes paliers de teinte que les prés (terrain.ts).
  const meadow = floor(mx_noise_float(p.mul(0.006)).mul(0.5).add(0.5).mul(3)).div(3).mul(0.14).add(0.9);
  const grass = vergeColor.mul(meadow.div(0.95));
  const own = vec3(pick((l) => l.rgb[0]), pick((l) => l.rgb[1]), pick((l) => l.rgb[2]));
  // Teinte qui glisse le long du chemin.
  const drift = mx_noise_float(p.mul(0.012).add(90));
  const base = own.mul(drift.mul(0.22).add(1));
  const light = base.mul(1.26);
  const dark = base.mul(0.72);
  let col = mix(mix(dark, base, over(v, -0.16)), light, over(v, 0.17).mul(0.85));
  // Chemin d'herbe : le vert domine, la trace usée laisse voir la terre.
  col = mix(col, grass.mul(mix(float(0.78), float(0.95), over(v, 0))), is(6));
  const wob = mx_noise_float(vec2(along.mul(0.13), float(3))).mul(0.28);
  const lat = across.add(wob);
  const rut = float(1).sub(smoothstep(0.17, 0.27, abs(abs(lat).sub(half.mul(0.45))).add(mid.mul(0.07))));
  const worn = float(1).sub(smoothstep(0.26, 0.46, abs(lat.add(wob.mul(0.8))).add(mid.mul(0.12))));
  col = mix(col, mix(light.mul(1.06), dark.mul(0.8), over(mid, 0.25)), rut.mul(pick((l) => l.ruts)).max(worn.mul(pick((l) => l.worn))));
  const crown = over(float(0.24).sub(abs(lat)).add(mid.mul(0.22)).add(big.mul(0.3)), 0.06);
  col = mix(col, grass, crown.mul(pick((l) => l.crown)));
  const fringe = over(ax.sub(half).add(mid.mul(0.3)).add(fine.mul(0.16)), 0.02);
  col = mix(col, grass, fringe);
  // Pierres : au plus une par case de 36 cm (dalles plus grosses sur la roche), effacées au loin.
  const size = mix(float(0.36), float(0.62), is(7));
  const cx = across.div(size);
  const cy = along.div(size);
  const id = floor(cx).add(512).add(floor(cy).add(32768).mul(61));
  const h1 = hash(id);
  const dx = abs(fract(cx).sub(h1.mul(0.4).add(0.3)));
  const dy = abs(fract(cy).sub(hash(id.add(9177)).mul(0.4).add(0.3)));
  const r = hash(id.add(40093)).mul(0.13).add(mix(float(0.08), float(0.2), is(7)));
  const pix = fwidth(cy).max(fwidth(cx));
  const d = max(dx.add(dy.mul(0.55)), dy.add(dx.mul(0.35)));
  const stone = float(1).sub(smoothstep(r.sub(pix), r.add(pix), d)).mul(step(float(1).sub(pick((l) => l.stones)), hash(id.add(777)))).mul(float(1).sub(smoothstep(0.12, 0.5, pix)));
  const stoneCol = mix(vec3(0.3, 0.285, 0.26), vec3(0.64, 0.61, 0.55), h1).mul(mix(vec3(1, 1, 1), own.mul(2), 0.35));
  col = mix(col, stoneCol, stone.mul(float(1).sub(fringe)));
  // Automne : feuilles mortes éparses, plus nombreuses au bord.
  const autumn = float(1).sub(step(0.5, abs(trailSeason.sub(1))));
  const leafCell = vec2(across, along).div(0.22);
  const leafId = floor(leafCell.x).add(256).add(floor(leafCell.y).add(65536).mul(53));
  const leafOn = step(mix(float(0.86), float(0.6), smoothstep(half.mul(0.3), half, ax)), hash(leafId.add(31)));
  const leaf = float(1).sub(smoothstep(0.18, 0.32, max(abs(fract(leafCell.x).sub(0.5)), abs(fract(leafCell.y).sub(0.5)).mul(0.7)))).mul(leafOn).mul(float(1).sub(smoothstep(0.1, 0.4, pix)));
  col = mix(col, mix(vec3(0.62, 0.27, 0.07), vec3(0.78, 0.55, 0.12), hash(leafId)), leaf.mul(autumn));
  // Hiver : neige tassée, traces des roues plus sombres.
  const winter = step(1.5, trailSeason);
  const snow = mix(vec3(0.86, 0.89, 0.92), vec3(0.7, 0.72, 0.75), max(rut.mul(pick((l) => l.ruts)), worn.mul(pick((l) => l.worn))).mul(0.8)).mul(big.mul(0.04).add(1));
  col = mix(col, snow, winter.mul(0.92));
  // Pluie : terre mouillée plus sombre, flaques bleutées dans les creux (ornières, trace usée).
  const hollow = max(rut.mul(pick((l) => l.ruts)), worn.mul(pick((l) => l.worn))).mul(0.6).add(mid.mul(0.5)).add(big.mul(0.35));
  const puddle = over(hollow, 0.42).mul(smoothstep(0.15, 0.6, trailWet)).mul(float(1).sub(fringe)).mul(float(1).sub(winter));
  col = col.mul(float(1).sub(trailWet.mul(0.35).mul(float(1).sub(fringe))));
  return mix(col, vec3(0.2, 0.24, 0.28).add(fine.mul(0.03)), puddle.mul(0.85));
}

/** Aspect d'une matière de chemin : teinte, ornières, trace usée, herbe au milieu, part des pierres. */
interface TrailLook {
  rgb: readonly [number, number, number];
  ruts: number;
  worn: number;
  crown: number;
  stones: number;
}
/** Dans l'ordre de TRAIL_CODE : stabilisé, pierre, calcaire, terre, argile, sable, herbe, roche. */
const TRAIL_LOOKS: readonly TrailLook[] = [
  { rgb: [0.46, 0.385, 0.28], ruts: 0.6, worn: 0, crown: 0.8, stones: 0.45 },
  { rgb: [0.35, 0.34, 0.32], ruts: 0.45, worn: 0, crown: 0.35, stones: 0.95 },
  { rgb: [0.66, 0.61, 0.51], ruts: 0.5, worn: 0, crown: 0.15, stones: 0.3 },
  { rgb: [0.35, 0.245, 0.155], ruts: 0, worn: 0.7, crown: 0, stones: 0.5 },
  { rgb: [0.46, 0.215, 0.115], ruts: 0, worn: 0.6, crown: 0, stones: 0.3 },
  { rgb: [0.62, 0.49, 0.3], ruts: 0, worn: 0.35, crown: 0, stones: 0.08 },
  { rgb: [0.37, 0.27, 0.17], ruts: 0, worn: 0.95, crown: 0, stones: 0.12 },
  { rgb: [0.38, 0.35, 0.32], ruts: 0, worn: 0.3, crown: 0, stones: 0.85 },
];
const TRAIL_CODE: Readonly<Record<string, number>> = { pebblestone: 1, fine_gravel: 2, dirt: 3, ground: 3, earth: 4, sand: 5, grass: 6, rock: 7 };

/** Prolonge de `m` mètres une route qui s'arrête sur le bord de sa tuile (dans l'axe de son dernier segment). */
export function overlapTileEdge(r: TileRoad, tile: Pick<LoadedTile, 'x0' | 'z0' | 'size'>, m = 0.25): TileRoad {
  const p = r.pts3;
  if (!p || p.length < 6) return r;
  const onEdge = (x: number, z: number) => Math.min(Math.abs(x - tile.x0), Math.abs(x - tile.x0 - tile.size), Math.abs(z - tile.z0), Math.abs(z - tile.z0 - tile.size)) < 0.05;
  const n = p.length;
  const head = onEdge(p[0]!, p[2]!);
  const tail = onEdge(p[n - 3]!, p[n - 1]!);
  if (!head && !tail) return r;
  const q = p.slice();
  const push = (i: number, j: number) => {
    const dx = q[i]! - q[j]!;
    const dz = q[i + 2]! - q[j + 2]!;
    const L = Math.hypot(dx, dz);
    if (L < 1e-6) return;
    q[i] = q[i]! + (dx / L) * m;
    q[i + 2] = q[i + 2]! + (dz / L) * m;
  };
  if (head) push(0, 3);
  if (tail) push(n - 3, n - 6);
  return { ...r, pts3: q };
}

const UNPAVED = new Set(['unpaved', 'gravel', 'dirt', 'ground', 'compacted', 'fine_gravel', 'grass', 'sand']);
/** Pavés (secteurs de Paris–Roubaix, vieilles rues) : mêmes valeurs OSM que la physique et le son. */
const COBBLES = new Set(['sett', 'cobblestone', 'unhewn_cobblestone', 'cobblestone:flattened', 'paving_stones:sett']);
/** Planches (promenade de bord de mer) : revêtement 4 du maillage, dessiné en style jeu vidéo seulement. */
const WOOD = 4;
/**
 * Marquage d'une route revêtue (info.y) : 1 rives et axe. Style jeu vidéo : 0,7 axe seul (rues de village, pistes
 * cyclables), 0,6 axe et rives en tirets (routes de 4,5 m), 0,4 rives en tirets (petites routes) ; l'enrobé uni s'y lisait comme un ruban sans échelle.
 */
function markingOf(r: TileRoad, unpaved: number): number {
  if (MARKED.has(r.kind) && r.width >= 5) return 1;
  if (!LOW_POLY || unpaved) return 0;
  if (r.kind === 'cycleway' || (r.kind === 'residential' && r.width >= 5)) return 0.7;
  return r.kind === 'unclassified' || r.kind === 'residential' ? (r.width >= 4.4 ? 0.6 : 0.4) : 0;
}
const SKIP = new Set(['footway', 'path', 'steps', 'cycleway', 'bridleway', 'pedestrian', 'corridor', 'platform']);

/**
 * Bas-côtés (P2.2c) : les 0,6 m dessinés au-delà de la chaussée, jusque-là en enrobé à arête nette, deviennent des
 * gravillons et de la terre tassée sous une rive d'enrobé effritée, raccordés à l'accotement peint sur le sol
 * (terrain.ts, roadShoulder) ; chemins de terre avec deux traces de roues et une bande centrale herbeuse. Style
 * réaliste seulement ; `?roadshoulder=0` le coupe (aucun nœud ajouté).
 */
const ROAD_SHOULDER = (() => {
  try {
    return typeof location !== 'undefined' && new URLSearchParams(location.search).get('roadshoulder') !== '0';
  } catch {
    return false;
  }
})();

/**
 * Rues de ville fusionnées (streetSurface.ts) : angles de carrefour arrondis, trottoirs continus autour des angles,
 * le long des rues étroites et sur les îlots. `?ruesfusion=0` revient aux rubans seuls.
 */
const FUSED_STREETS = (() => {
  try {
    return typeof location === 'undefined' || new URLSearchParams(location.search).get('ruesfusion') !== '0';
  } catch {
    return true;
  }
})();
/** Rues qui ont un trottoir même étroites (moins de 4 m de chaussée) ; ni allées, ni pistes cyclables, ni chemins. */
const STREETS = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'primary_link', 'secondary_link', 'tertiary_link']);

const WALK_CELL = 4;

/** Surface des trottoirs d'une tuile : segments et cellules (WALK_CELL m) qui les croisent. */
interface WalkIndex {
  seg: number[];
  cells: Map<number, number[]>;
  /** Trottoirs des carrefours (streetSurface.ts) : triangles, 9 valeurs chacun, et leurs cellules. */
  tri: number[];
  triCells: Map<number, number[]>;
}

/** Hauteur du triangle `o` (x, y, z × 3) en (x, z), NaN en dehors. */
function triHeight(t: readonly number[], o: number, x: number, z: number): number {
  const ax = t[o] as number, az = t[o + 2] as number;
  const bx = (t[o + 3] as number) - ax, bz = (t[o + 5] as number) - az;
  const cx = (t[o + 6] as number) - ax, cz = (t[o + 8] as number) - az;
  const det = bx * cz - bz * cx;
  if (Math.abs(det) < 1e-9) return Number.NaN;
  const u = ((x - ax) * cz - (z - az) * cx) / det;
  const v = ((z - az) * bx - (x - ax) * bz) / det;
  if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) return Number.NaN;
  const y = t[o + 1] as number;
  return y + ((t[o + 4] as number) - y) * u + ((t[o + 7] as number) - y) * v;
}

function* indexTriangles(tri: readonly number[]): Generator<void, Map<number, number[]>> {
  const cells = new Map<number, number[]>();
  for (let o = 0; o < tri.length; o += 9) {
    if (o % 90_000 === 89_991) yield;
    const ax = tri[o] as number, bx = tri[o + 3] as number, dx = tri[o + 6] as number;
    const az = tri[o + 2] as number, bz = tri[o + 5] as number, dz = tri[o + 8] as number;
    for (let cx = Math.floor(Math.min(ax, bx, dx) / WALK_CELL); cx <= Math.floor(Math.max(ax, bx, dx) / WALK_CELL); cx++)
      for (let cz = Math.floor(Math.min(az, bz, dz) / WALK_CELL); cz <= Math.floor(Math.max(az, bz, dz) / WALK_CELL); cz++) {
        const key = cx * 100003 + cz;
        const list = cells.get(key);
        if (list) list.push(o);
        else cells.set(key, [o]);
      }
  }
  return cells;
}

function indexWalk(seg: number[], tri: number[] = [], triCells = new Map<number, number[]>()): WalkIndex {
  const cells = new Map<number, number[]>();
  for (let o = 0; o < seg.length; o += WALK_STRIDE) {
    // Boîte du segment : bords de chaussée et bords extérieurs de ses deux profils.
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const p of [0, 8]) {
      const x = seg[o + p] as number;
      const z = seg[o + p + 1] as number;
      const ox = x + (seg[o + p + 2] as number) * (seg[o + p + 5] as number);
      const oz = z + (seg[o + p + 3] as number) * (seg[o + p + 5] as number);
      x0 = Math.min(x0, x, ox);
      x1 = Math.max(x1, x, ox);
      z0 = Math.min(z0, z, oz);
      z1 = Math.max(z1, z, oz);
    }
    for (let cx = Math.floor(x0 / WALK_CELL); cx <= Math.floor(x1 / WALK_CELL); cx++)
      for (let cz = Math.floor(z0 / WALK_CELL); cz <= Math.floor(z1 / WALK_CELL); cz++) {
        const key = cx * 100003 + cz;
        let list = cells.get(key);
        if (!list) cells.set(key, (list = []));
        list.push(o);
      }
  }
  return { seg, cells, tri, triCells };
}

/**
 * Réseau routier OSM (hors itinéraire actif, déjà dessiné par RoadMesh) en rubans 3D posés
 * sur le profil lissé fourni par le pipeline (l'eau est dans water.ts).
 */
export class RoadNetwork {
  readonly group = new THREE.Group();
  readonly wetness = uniform(0);
  /** 1 la nuit : lampadaires allumés (voir streetLamps.ts). */
  readonly night = uniform(0);
  private readonly lampMat = createLampMaterial(this.night);
  /** Lampadaires de toutes les tuiles : un seul appel de dessin. */
  private readonly lamps = new LampField(this.lampMat);
  /** Potelets de toutes les tuiles (un appel de dessin) ; stores et terrasses : un maillage par tuile. */
  /** Voitures garées le long des rues (parkedCars.ts). */
  readonly parked = new ParkedCars();
  /** Passants des trottoirs (passersBy.ts). */
  readonly passers = new Passers();
  private readonly parkingMat = createParkingMaterial();
  private readonly bollards = new LampField(createBollardMaterial(), bollardGeometry(), 'bollards');
  private readonly propMat = createPropMaterial();
  private signMat: THREE.MeshStandardNodeMaterial | null = null;
  private readonly railingMat = createRailingMaterial();
  private readonly guardRailMat = createGuardRailMaterial();
  /** Lampadaires proches allumés en vraies lumières la nuit (groupe à ajouter à la scène, hors du décor figé). */
  readonly lampLights: NearLampLights;
  /** Murs à vitrine d'une tuile (bâtiments construits avant la voirie, voir world.ts). */
  private shopWallsOf: (tileId: string) => readonly number[] = () => [];
  private readonly roadMat: THREE.MeshStandardNodeMaterial;
  private readonly tiles = new Map<string, THREE.Object3D[]>();
  /** Surface des trottoirs par tuile. */
  private readonly walks = new Map<string, WalkIndex>();
  private readonly activeRoute: string;
  private readonly footprint: RouteFootprint | null;

  /**
   * `footprint` : emprise de l'itinéraire actif ; les routes qui la recouvrent (même route tracée
   * par OSM ou par un autre itinéraire, bouts de carrefour) y sont découpées au bord de chaussée.
   */
  /** Monde ouvert : les pistes cyclables sont roulables, donc dessinées. */
  private readonly drawCycleways: boolean;
  private readonly groundAt: (x: number, z: number) => number;

  constructor(activeRoute: string, groundAt: (x: number, z: number) => number, footprint: RouteFootprint | null = null, drawCycleways = false, lampLights = 0) {
    this.lampLights = new NearLampLights(ROAD_FX && !LOW_POLY ? lampLights : 0);
    this.activeRoute = activeRoute;
    this.drawCycleways = drawCycleways;
    this.groundAt = groundAt;
    this.footprint = footprint;
    this.group.name = 'network';
    this.roadMat = this.createRoadMaterial();
    this.group.add(this.lamps.group, this.bollards.group);
    if (PARKED_CARS) this.group.add(this.parked.group);
    if (PASSERS) this.group.add(this.passers.group);
    // Style jeu vidéo : lampadaires et mobilier des boutiques à facettes (LP-T1).
    if (LOW_POLY) {
      this.lampMat.flatShading = true;
      this.propMat.flatShading = true;
    }
  }

  /** La nuit, les lampadaires les plus proches éclairent vraiment (voir NearLampLights). */
  updateLights(dt: number, focus: THREE.Vector3): void {
    this.lampLights.update(dt, focus, this.night.value, LAMP_STRENGTH.value, this.lamps.spots());
  }

  /** Branche les vitrines des bâtiments : le trottoir s'éclaire devant elles la nuit. */
  setShopWalls(of: (tileId: string) => readonly number[]): void {
    this.shopWallsOf = of;
  }

  private createRoadMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial();
    const info = attribute<'vec3'>('roadInfo'); // demi-largeur, marquage axial, revêtement (0 enrobé, 1 non revêtu, 2 pavés)
    const across = uv().x; // mètres depuis l'axe (signé)
    const along = uv().y;
    const half = info.x;
    // info.y : marquage de rive et d'axe (0-1) ; négatif à l'approche d'un carrefour (P2.2c, 16/11) : ni bas-côté ni
    // découpe ni ornières là où deux rubans se recouvrent (ils soulignaient les raccords). Un seul attribut : le maillage
    // des routes est déjà à 8 tampons de sommets, la limite WebGPU.
    const marking = info.y.max(0);
    const junction = clamp(info.y.negate(), 0, 1);
    const ax = abs(across);
    const n = mx_noise_float(positionWorld.xz.mul(1.7)).mul(0.5).add(0.5);
    const n2 = mx_noise_float(positionWorld.xz.mul(0.08)).mul(0.5).add(0.5);
    // Style jeu vidéo : enrobé foncé, plaques et gravillons en aplats (même teinte que la route de l'itinéraire, road.ts).
    const asphalt = LOW_POLY ? vec3(0.075, 0.078, 0.085).mul(polyAsphaltTone()) : vec3(0.24, 0.245, 0.26).mul(asphaltGrain()).mul(n2.mul(0.2).add(0.9));
    // Style jeu vidéo : chemins de terre bruns (le gris clair se lisait comme une dalle de béton).
    const gravel = LOW_POLY ? trailColor(across, along, half, ax, info.z) : vec3(0.5, 0.46, 0.38).mul(n.mul(0.35).add(0.7));
    // revêtement entier ; + 0,25 sur un pont (le ruban y sert de tablier : bas-côté jamais découpé, voir P2.2c)
    const unpaved = step(0.5, info.z).mul(step(info.z, 1.5));
    const cobble = step(1.5, info.z);
    // Pavés : rangées de 14 cm décalées d'un demi-pavé, pavés de 17 cm, joints sombres, teinte par pavé.
    const rowF = along.div(0.14);
    const row = floor(rowF);
    const u = across.div(0.17).add(fract(row.mul(0.5)));
    const fu = fract(u);
    const fv = fract(rowF);
    const jointM = min(min(fu, float(1).sub(fu)).mul(0.17), min(fv, float(1).sub(fv)).mul(0.14));
    const inStone = smoothstep(0.01, 0.024, jointM);
    const shade = hash(floor(u).add(row.mul(57)));
    const stone = vec3(0.43, 0.41, 0.38).mul(shade.mul(0.4).add(0.72)).mul(n.mul(0.2).add(0.9));
    const cobbles = mix(vec3(0.13, 0.12, 0.1), stone, inStone);
    let edge = smoothstep(half.sub(0.35), half.sub(0.3), ax).mul(smoothstep(half.sub(0.1), half.sub(0.15), ax)).mul(marking);
    const dash = step(fract(along.div(13)), float(3 / 13));
    let center = smoothstep(0.08, 0.06, ax).mul(dash).mul(marking);
    if (LOW_POLY) {
      // Marquages antialiasés selon leur taille à l'écran (plus de scintillement au loin).
      const aa = fwidth(ax).max(0.002);
      const dv = along.div(13);
      const da = fwidth(dv).max(0.001);
      const t = fract(dv);
      const dashAA = smoothstep(float(0).sub(da), da, t).mul(float(1).sub(smoothstep(float(3 / 13).sub(da), float(3 / 13).add(da), t)));
      // Niveaux de marquage : voir markingOf.
      const full = step(0.85, marking);
      const axis = step(0.55, marking);
      const minor = step(0.2, marking).mul(float(1).sub(step(0.65, marking)));
      const tv = along.div(7);
      const ta = fwidth(tv).max(0.001);
      const tt = fract(tv);
      const shortDash = smoothstep(float(0).sub(ta), ta, tt).mul(float(1).sub(smoothstep(float(3 / 7).sub(ta), float(3 / 7).add(ta), tt)));
      edge = float(1).sub(smoothstep(float(0.075).sub(aa), float(0.075).add(aa), abs(ax.sub(half.sub(0.225))))).mul(full.add(minor.mul(shortDash)));
      center = float(1).sub(smoothstep(float(0.07).sub(aa), float(0.07).add(aa), ax)).mul(dashAA).mul(axis);
    }
    const paint = max(edge, center).mul(LOW_POLY ? float(1) : n2.mul(0.25).add(0.75)).mul(float(1).sub(cobble));
    let col = mix(mix(asphalt, gravel, unpaved), cobbles, cobble);
    col = mix(col, vec3(0.9, 0.9, 0.86), paint);
    if (LOW_POLY) {
      // Trottoir (revêtement 3, LP-T1) : dalle claire unie et bordure plus claire, en aplats (sinon pris pour des pavés).
      const walkLP = step(2.5, info.z).mul(step(info.z, 3.5));
      const curbLP = walkLP.mul(step(ax, half.add(0.6 + CURB_W)));
      col = mix(col, mix(vec3(0.36, 0.34, 0.31), vec3(0.56, 0.54, 0.5), curbLP), walkLP);
      // Planches : lames en travers, teinte par lame, joints et lisses de rive ; au loin, teinte moyenne sans moiré.
      const plank = along.div(0.24);
      const pf = fwidth(plank);
      const near = float(1).sub(smoothstep(0.25, 0.7, pf));
      const tone = hash(floor(plank).add(8192)).sub(0.5).mul(0.3).mul(near).add(1);
      const jt = min(fract(plank), float(1).sub(fract(plank)));
      const seam = float(1).sub(smoothstep(float(0.05).sub(pf).max(0), float(0.07).add(pf), jt)).mul(near);
      const kerb = step(half.add(0.32), ax);
      // Deux lisses sombres en long, comme les platelages vissés.
      const runner = float(1).sub(smoothstep(0.03, 0.05, abs(ax.sub(half.mul(0.55))))).mul(near).mul(0.22);
      const boards = mix(vec3(0.43, 0.29, 0.17).mul(tone), vec3(0.16, 0.1, 0.06), max(seam.mul(0.75), runner));
      col = mix(col, mix(boards, vec3(0.3, 0.19, 0.11), kerb), step(3.5, info.z));
      if (ROAD_SHOULDER) {
        // Rive des routes revêtues (25/11/2026) : l'enrobé ondule et le ruban est découpé à son bord, l'herbe commence
        // aussitôt. Jamais sur un pont, en ville, sur un chemin ni aux carrefours (deux rubans s'y recouvrent). Les petits
        // crans s'effacent au loin (scintillement).
        const p = positionWorld.xz;
        const pix = max(fwidth(across), fwidth(along));
        const near = float(1).sub(smoothstep(0.03, 0.09, pix));
        const wide = mx_noise_float(p.mul(0.14).add(53));
        const mid = mx_noise_float(p.mul(0.75).add(11));
        const fine = mx_noise_float(p.mul(3.1)).mul(near);
        const fray = wide.mul(0.2).add(mid.mul(0.17)).add(fine.mul(0.07));
        const sideLP = attribute<'vec2'>('side');
        const free = step(info.z, 0.1);
        // 0 en campagne, 1 en ville et aux carrefours : le bord rejoint peu à peu celui du ruban (pas de marche).
        const straight = max(mix(sideLP.x, sideLP.y, step(0, across)), junction).min(1);
        // Distance au bord de l'enrobé ; la ligne de rive reste toujours dessus.
        const beyond = ax.sub(half.add(mix(fray.add(0.14).max(-0.02), float(0.62), straight)));
        m.opacityNode = float(1).sub(step(0, beyond).mul(free));
        m.alphaTest = 0.5;
      }
    }
    // Bords fondus dans le bas-côté (pas d'arête nette sur l'herbe).
    col = col.mul(float(1).sub(this.wetness.mul(0.4).mul(float(1).sub(unpaved))));
    m.colorNode = col.mul(cloudShade());
    // pavés mouillés : brillants entre les joints (le « Enfer du Nord » sous la pluie)
    m.roughnessNode = clamp(mix(mix(float(0.8), float(0.97), unpaved), mix(float(0.62), float(0.9), float(1).sub(inStone)), cobble).sub(this.wetness.mul(0.55).mul(float(1).sub(unpaved))), 0.06, 1);
    m.metalnessNode = float(0);
    if (ROAD_FX && !LOW_POLY) {
      const pix = max(fwidth(across), fwidth(along));
      // Trottoir (revêtement 3) : même maillage que la voirie, donc même pluie et même lumière des lampadaires.
      const walk = step(2.5, info.z);
      const cobbleF = cobble.mul(float(1).sub(walk));
      const paved = float(1).sub(unpaved).sub(cobbleF).sub(walk).max(0);
      const roadEdge = half.add(0.6);
      const isCurb = walk.mul(step(ax, roadEdge.add(CURB_W)));
      // Peu de flaques sur un trottoir bombé vers le caniveau, qui garde l'humidité.
      // Caniveau pavé contre la bordure (drapeaux par côté dans `side` sur la chaussée) : passé au shader des
      // décalques comme un décalque de plus, sans géométrie (il suivrait chaque profil de chaque rue).
      // (Drapeaux francs : à mi-pente entre deux profils, le type du décalque passerait par celui de l'avaloir, une plaque noire.)
      const side = attribute<'vec2'>('side');
      const gutterW = float(GUTTER_W);
      const inGutter = float(1).sub(walk).mul(max(step(roadEdge.sub(gutterW), across.negate()).mul(step(0.5, side.x)), step(roadEdge.sub(gutterW), across).mul(step(0.5, side.y)))).mul(step(side.x, 1.5));
      const dkAttr = attribute<'vec4'>('decal');
      const dk = mix(dkAttr, vec4(DECAL_GUTTER, ax.sub(roadEdge.sub(gutterW)).div(gutterW), 0, 0), inGutter.mul(step(dkAttr.x, 0.5)));
      const dsz = mix(attribute<'vec2'>('decalSize'), vec2(GUTTER_W, 1), inGutter.mul(step(dkAttr.x, 0.5)));
      // Creux où l'eau stagne : tranchée tassée, avaloir, caniveau (type de décalque, sans calcul de son aspect).
      const dKind = dk.x;
      const hollow = step(1.5, dKind).mul(step(dKind, 2.5)).mul(0.12).add(step(3.5, dKind).mul(step(dKind, 4.5)).mul(0.1)).add(step(6.5, dKind).mul(0.22));
      const wetRoad = wetMasks(this.wetness, across, half, pix, hollow as unknown as ReturnType<typeof float>);
      const masks = mix(wetRoad, wetRoad.mul(vec3(1, 0.7, 0.2)), walk) as unknown as ReturnType<typeof vec3>;
      // Pavés de granit, moins clairs ; au loin, une teinte moyenne plutôt que des joints qui scintillent.
      const stoneFx = vec3(0.21, 0.2, 0.185).mul(shade.mul(0.4).add(0.72)).mul(n.mul(0.2).add(0.9));
      const cobblesFx = mix(mix(vec3(0.045, 0.04, 0.035), stoneFx, inStone), vec3(0.14, 0.135, 0.125), smoothstep(0.018, 0.045, pix));
      const pore = mix(mix(mix(float(0.75), float(0.9), unpaved), float(0.45), cobbleF), mix(float(0.6), float(0.35), isCurb), walk);
      // Dalle : asphalte coulé gris, un peu plus clair que la chaussée ; bordure en granit par blocs de 1 m.
      const walkN = mx_noise_float(positionWorld.xz.mul(0.5).add(41)).mul(0.5).add(0.5);
      const walkJoint = float(1).sub(smoothstep(0.012, 0.03, min(fract(along.div(2.1)), float(1).sub(fract(along.div(2.1)))).mul(2.1))).mul(float(1).sub(smoothstep(0.02, 0.05, pix)));
      const slab = vec3(0.135, 0.128, 0.118).mul(walkN.mul(0.25).add(0.87)).mul(float(1).sub(walkJoint.mul(0.28))).mul(n.mul(0.1).add(0.95));
      const curbBlock = float(1).sub(smoothstep(0.01, 0.025, min(fract(along), float(1).sub(fract(along))))).mul(float(1).sub(smoothstep(0.02, 0.05, pix)));
      const curbCol = vec3(0.27, 0.26, 0.24).mul(hash(floor(along).add(4096).mul(31)).mul(0.2).add(0.9)).mul(float(1).sub(curbBlock.mul(0.55)));
      // Pied du mur : ombre de contact (le ciel n'y arrive qu'à moitié) ; la GTAO, à l'écran, la manque souvent.
      const contact = float(1).sub(float(1).sub(smoothstep(0, 0.55, side.x)).mul(WALL_SHADOW).mul(walk));
      const walkCol = mix(slab.mul(SLAB_TINT), curbCol, isCurb).mul(contact);
      let road = mix(mix(asphaltColor(across, along, half, paved, false, WEAR, ASPHALT), gravel.mul(0.75), unpaved), cobblesFx, cobbleF);
      // Bas-côté (P2.2c) : la chaussée revêtue s'arrête sur une rive d'enrobé effritée bordée d'une frange de gravillons ;
      // au-delà, le ruban est découpé et laisse voir l'accotement peint sur le sol, à la teinte locale (terrain.ts,
      // roadShoulder). Jamais découpé sur un pont (le ruban y sert de tablier), contre un caniveau ou sur un trottoir.
      // Chemins de terre : traces de roues et bande centrale herbeuse.
      let shoulderK = float(0) as unknown as ReturnType<typeof float>;
      if (ROAD_SHOULDER) {
        const gutterSide = mix(side.x, side.y, step(0, across)).mul(step(side.x, 1.5));
        const onBridge = step(0.1, fract(info.z));
        // rive ondulante de ±20 cm, tirée des deux bruits déjà calculés (aucun bruit de plus) ; la petite ondulation
        // (≈ 60 cm) s'efface quand elle tombe sous ≈ 8 pixels, sinon ses crans grouillent en roulant (scintillement
        // des bords proches, 16/11) ; la grande (≈ 12 m) reste
        const fray = n.sub(0.5).mul(0.3).mul(float(1).sub(smoothstep(0.025, 0.07, pix))).add(n2.sub(0.5).mul(0.16));
        const beyond = smoothstep(half.sub(0.03), half.add(0.05), ax.add(fray));
        // grains de 4 cm (gravillons) de près ; teinte moyenne au loin, sans scintillement
        const cellG = mod(floor(positionWorld.xz.mul(25)), 2048);
        const grit = mix(hash(cellG.x.add(cellG.y.mul(613))).mul(0.36).add(0.82), float(1), smoothstep(0.012, 0.03, pix));
        const shoulderCol = vec3(0.13, 0.124, 0.112).mul(grit).mul(n.mul(0.16).add(0.92));
        // pas de bas-côté sur un pont : le tablier garde son bord d'enrobé (16/11)
        const pavedK = beyond.mul(paved).mul(float(1).sub(gutterSide)).mul(float(1).sub(onBridge)).mul(float(1).sub(junction));
        // chemin de terre : traces de roues tassées à ±0,75 m, herbe rase au milieu des chemins étroits
        const isTrack = unpaved.mul(float(1).sub(cobbleF)).mul(float(1).sub(walk)).mul(float(1).sub(junction));
        const rut = float(1).sub(smoothstep(0.1, 0.32, abs(ax.sub(0.8).add(fray.mul(0.4))))).mul(smoothstep(1.1, 1.3, half));
        const mid = float(1).sub(smoothstep(0.22, 0.55, ax.add(fray.mul(0.5)))).mul(float(1).sub(smoothstep(1.6, 2.2, half)));
        const trackBase = gravel.mul(0.75);
        const grassy = mix(trackBase, vec3(0.15, 0.17, 0.08), 0.55).mul(n.mul(0.3).add(0.85));
        const trackCol = mix(mix(trackBase, trackBase.mul(vec3(0.74, 0.72, 0.7)), rut.mul(0.8)), grassy, mid.mul(0.8));
        road = mix(mix(road, trackCol, isTrack), shoulderCol, pavedK);
        shoulderK = pavedK as unknown as ReturnType<typeof float>;
        // découpe à 14 cm (± rive) au-delà du bord de chaussée ; ruban entier au-delà de 60-100 m (pas de scintillement)
        const camD = positionWorld.sub(cameraPosition).length();
        // aux carrefours, la découpe irrégulière reste (un ruban entier y faisait une plaque d'enrobé à bords droits) ;
        // seules la teinte de gravillons et les ornières sont retirées (`junction` dans pavedK et isTrack)
        const reach = mix(fray.add(0.14), float(0.62), smoothstep(60, 100, camD)).max(-0.05);
        const cutK = float(1).sub(onBridge).mul(float(1).sub(gutterSide)).mul(float(1).sub(walk));
        m.opacityNode = float(1).sub(step(half.add(reach), ax).mul(cutK));
        m.alphaTest = 0.5;
      }
      // Décalques (rapiéçages, plaques, caniveaux, passages piétons… voir roadDecals.ts) : la chaussée recalculée dessous.
      const dShade = decalShade(dk, dsz, pix, road, asphaltGrainSoft(), along);
      const dCover = dShade.look.a.mul(DECALS);
      const onDecal = step(0.5, dk.x);
      const surface = mix(mix(road, dShade.look.rgb, dCover), walkCol, walk);
      const chipped = smoothstep(0.25, 0.55, mx_noise_float(positionWorld.xz.mul(0.9)).mul(0.5).add(0.5)).mul(0.5).add(0.5);
      // Marquage interrompu sous un décalque (passage piéton, reprise d'enrobé).
      const paintFx = paint.mul(chipped).mul(float(1).sub(onDecal));
      const poreD = mix(pore, dShade.mat.y, dCover);
      const fxSurface = surface.mul(wetAlbedo(poreD, masks));
      // Tache d'huile mouillée : irisation (film mince), légère.
      const oil = dCover.mul(step(DECAL_OIL - 0.5, dk.x)).mul(step(dk.x, DECAL_OIL + 0.5)).mul(masks.x);
      const irid = cos(vec3(0, 2.1, 4.2).add(positionWorld.x.add(positionWorld.z).mul(9))).mul(0.5).add(0.5).mul(0.025).mul(oil);
      const fxCol = mix(fxSurface.add(irid), vec3(0.62, 0.62, 0.58), paintFx).mul(cloudShade());
      m.colorNode = fxCol;
      const rough0 = mix(mix(mix(mix(float(0.88), float(0.97), unpaved), mix(float(0.66), float(0.92), float(1).sub(inStone)), cobbleF), float(0.9), walk), float(0.62), paintFx);
      const rough = mix(mix(rough0, float(0.96), shoulderK), dShade.mat.x, dCover);
      m.roughnessNode = clamp(wetRoughness(rough, poreD, masks), 0.04, 1);
      m.metalnessNode = dShade.mat.z.mul(dCover);
      // Relief : pavés bombés (bords de 3,5 cm) près de la caméra, anneaux des gouttes dans les flaques.
      const near = float(1).sub(smoothstep(0.012, 0.03, pix));
      const roundX = float(1).sub(smoothstep(0, 0.035, min(fu, float(1).sub(fu)).mul(0.17))).mul(step(0.5, fu).mul(2).sub(1));
      const roundY = float(1).sub(smoothstep(0, 0.035, min(fv, float(1).sub(fv)).mul(0.14))).mul(step(0.5, fv).mul(2).sub(1));
      const rip = rippleNormal(across, along, masks, this.wetness, pix);
      const bump = vec2(roundX, roundY).mul(0.55).mul(cobbleF).mul(near);
      m.normalNode = normalMap(vec3(rip.xy.add(bump), 1).normalize().mul(0.5).add(0.5), vec2(1, 1));
      (m as unknown as { setupLightingModel: () => unknown }).setupLightingModel = () => new RoadLightingModel(mix(float(0.2), float(1), max(masks.x.mul(0.6), max(masks.y, masks.z))));
      (m as unknown as { mrtNode: unknown }).mrtNode = mrt({ normal: vec4(packNormalToRGB(normalView), reflectAlpha(masks)) });
      // Lumière des lampadaires hors émissif (sans bloom) : diffuse sur l'albédo, plus une brillance sur le mouillé.
      const pool = lampPool(across, along, roadEdge.add(LAMP_FROM_CURB), attribute<'float'>('lamp')).mul(this.night);
      const warm = vec3(1.0, 0.72, 0.42);
      // Vitrines éclairées : lumière chaude devant le mur, par travée de 3,1 m (environ sept sur dix allumées).
      const bay = step(0.3, hash(floor(along.div(3.1)).add(65536).mul(13).add(floor(abs(across)).mul(7))));
      const shopLight = side.y.mul(walk).mul(this.night).mul(bay).mul(float(1).div(side.x.max(0).mul(side.x.max(0)).mul(0.8).add(1)).sub(0.08).max(0)).mul(SHOP_LIGHT);
      const light = warm.mul(pool.add(shopLight.mul(vec3(1.0, 0.92, 0.8)))).mul(fxCol.mul(0.85).add(max(masks.x.mul(0.012), masks.z.mul(0.035))));
      m.outputNode = vec4(output.rgb.add(light), output.a);
    }
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -2;
    // Chemins non revêtus 6 cm sous l'enrobé : au carrefour, la route passe dessus (sinon le chemin recouvrait
    // la chaussée jusqu'en pointe).
    if (LOW_POLY) {
      m.positionNode = positionLocal.sub(vec3(0, unpaved.mul(0.06), 0));
      // Mat : le reflet du ciel (environnement de la scène) noyait la couleur en rasant (enrobé bleuté, chemins
      // de terre gris) ; seule la pluie fait encore briller la chaussée.
      m.roughnessNode = clamp(float(0.95).sub(this.wetness.mul(0.5)), 0.3, 1);
      // (envMapIntensity est sans effet ici : environnement remplacé par un gris neutre, qui éclaire l'ombre sans bleuir)
      m.envNode = vec3(0.34, 0.34, 0.35);
    }
    return m;
  }

  addTile(tile: LoadedTile): void {
    for (const _ of this.addTileSteps(tile));
  }

  /**
   * Routes d'une tuile en quelques pas (index des rues, chaussées, devantures, garde-corps) pour la file de travail du
   * monde (workQueue.ts) : d'un bloc, plus de 200 ms. Rien n'est enregistré avant le dernier pas (tuile déchargée en route).
   */
  *addTileSteps(tile: LoadedTile): Generator<void> {
    if (this.tiles.has(tile.id)) return;
    const objs: THREE.Object3D[] = [];
    // Voies OSM empruntées par l'itinéraire (le ruban les dessine) : leurs copies au nom d'un autre itinéraire
    // (« route:<autre>:<osm> », deux boucles sur la même route) passaient dessus, lissées autrement.
    const osmOf = (r: TileRoad) => (r.id ?? '').slice((r.id ?? '').lastIndexOf(':') + 1);
    const mine = new Set(this.activeRoute ? tile.features.roads.filter((r) => r.route === this.activeRoute).map(osmOf) : []);
    // Monde ouvert : pistes cyclables, et toute voie empruntée par un itinéraire (chemin, voie piétonne…) qu'on y roule.
    let roads = tile.features.roads.filter((r) => r.pts3 && !r.tunnel && (!SKIP.has(r.kind) || (this.drawCycleways && (r.kind === 'cycleway' || (!!r.route && r.kind !== 'steps')))) && r.route !== this.activeRoute && !(r.route && mine.has(osmOf(r))) && !isRouteTwin(r, tile.features.roads, this.activeRoute));
    // Une voie partagée par plusieurs itinéraires figure une fois par itinéraire (« route:<id>:<osm> ») :
    // dessinée une seule fois (copies superposées : marquages qui scintillaient).
    const seen = new Set<string>();
    roads = roads.filter((r) => {
      const id = r.id ?? '';
      const key = r.route ? `${id.slice(id.lastIndexOf(':') + 1)}|${r.pts3?.[0]}|${r.pts3?.[2]}` : `${id}|${r.pts3?.[0]}|${r.pts3?.[2]}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    roads = longchampInfieldRoads(tile, roads);
    // Style Poly : les rubans coupés au bord de la tuile débordent de 25 cm (sinon un filet clair entre deux tuiles).
    if (LOW_POLY) roads = roads.map((r) => overlapTileEdge(r, tile));
    let walkIndex: ReturnType<typeof indexWalk> | null = null;
    let streets: StreetParts | null = null;
    let lampsOut: LampSpot[] | null = null;
    let bollardsOut: LampSpot[] | null = null;
    const life: StreetLife = { cars: [], marks: [], lanes: [], trees: tile.features.streetTrees ?? tile.features.trees ?? [] };
    if (roads.length) {
      const lamps: LampSpot[] = [];
      const bollards: LampSpot[] = [];
      // Trottoirs, lampadaires, stores et terrasses dans les deux styles (LP-T1) ; décalques et potelets : réaliste seulement (buildRoads).
      yield;
      const street = ROAD_FX ? new StreetIndex(tile, roads, this.shopWallsOf(tile.id)) : null;
      const walk: number[] = [];
      yield;
      if (FUSED_STREETS && street) streets = {} as StreetParts;
      const geo = yield* buildRoads(roads, this.footprint, street, lamps, this.groundAt, bollards, walk, !!streets, streets ?? undefined, PARKED_CARS || PASSERS ? life : null);
      if (life.lanes.length && street) {
        yield;
        linkLanes(life.lanes, (x, z) => street.onRoad(x, z, 0) || street.inBuilding(x, z));
      }
      if (walk.length) walkIndex = indexWalk(walk);
      if (geo) {
        const mesh = new THREE.Mesh(geo, this.roadMat);
        mesh.receiveShadow = true;
        mesh.name = `roads_${tile.id}`;
        objs.push(mesh);
      }
      // Pas de lampadaire de rue dans le vélodrome couvert de la Verrière (lands/verriereHall.ts).
      lampsOut = activePolyWorld() === TRACK_WORLD ? lamps.filter((l) => !inVelodrome(l.x, l.z)) : lamps;
      bollardsOut = bollards;
      const bays = parkingMarksGeometry(life.marks);
      if (bays) {
        const mesh = new THREE.Mesh(bays, this.parkingMat);
        mesh.receiveShadow = true;
        mesh.name = `parking_${tile.id}`;
        objs.push(mesh);
      }
      yield;
      // Stores bannes et terrasses devant les vitrines (ombres portées sur le trottoir).
      const shops = SHOP_SIGNS && street ? planShops(this.shopWallsOf(tile.id), tile.features.shops ?? null) : undefined;
      const props = street ? buildShopProps(this.shopWallsOf(tile.id), street, this.groundAt, life.marks.length ? parkingIndex(life.marks) : undefined, life.lanes.length ? laneIndex(life.lanes) : undefined, shops) : null;
      if (props) {
        const mesh = new THREE.Mesh(props, this.propMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.name = `props_${tile.id}`;
        objs.push(mesh);
      }
      const signs = shops && street ? buildShopSigns(shops, street, this.groundAt, shopGlyphs()) : null;
      if (signs) {
        const mesh = new THREE.Mesh(signs, (this.signMat ??= createSignMaterial(this.night)));
        mesh.receiveShadow = true;
        mesh.name = `signs_${tile.id}`;
        objs.push(mesh);
      }
    }
    // Garde-corps des ponts (bridgeRailings.ts) : tous les tronçons « pont » de la tuile, itinéraire actif compris
    // (sa chaussée est dessinée ailleurs, mais ses bords sont ici) ; le style low poly a ses parapets.
    if (!LOW_POLY) {
      yield;
      const rails = buildBridgeRailings(tile.features.roads);
      if (rails) {
        const mesh = new THREE.Mesh(rails, this.railingMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.name = `railings_${tile.id}`;
        objs.push(mesh);
      }
    }
    // Glissières au bord des ravins (essai, `?glissieres=1`), dans tous les styles.
    if (GUARD_RAILS) {
      yield;
      const guard = buildGuardRails(tile, this.activeRoute, this.footprint?.half ?? 0);
      if (guard) {
        const mesh = new THREE.Mesh(guard, this.guardRailMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.name = `guardrails_${tile.id}`;
        objs.push(mesh);
      }
    }
    if (this.tiles.has(tile.id)) return;
    if (walkIndex) this.walks.set(tile.id, walkIndex);
    if (lampsOut) this.lamps.set(tile.id, lampsOut);
    if (bollardsOut) this.bollards.set(tile.id, bollardsOut);
    this.parked.set(tile.id, life.cars);
    this.passers.walkers.set(tile.id, life.lanes);
    objs.forEach((o) => this.group.add(o));
    this.tiles.set(tile.id, objs);
    const parts = streets;
    // (Un chemin seul, ou des chemins entre eux : rien à raccorder.)
    if (!parts?.bands?.some((b) => b.role !== 'other')) return;
    const alive = () => this.tiles.get(tile.id) === objs;
    // Rues fusionnées : calculées à côté (Web Worker), posées ensuite par étapes à la place des trottoirs simples.
    yield;
    const input = streetInput(tile, parts);
    yield;
    if (alive()) this.fuse({ input, alive, priority: () => this.distanceTo(tile), done: (cells) => this.defer(tile, () => this.fuseSteps(tile, parts, cells, alive)) });
  }

  /** Demande le calcul des rues fusionnées (remplacé dans les tests, qui n'ont pas de Worker). */
  fuse: typeof requestStreets = requestStreets;
  /** File de travail du monde et distance d'une tuile au coureur (branchées par world.ts). */
  defer: (tile: LoadedTile, run: () => Generator<void>) => void = (_tile, run) => {
    for (const _ of run());
  };
  distanceTo: (tile: LoadedTile) => number = () => 0;

  /** Remplace les trottoirs simples d'une tuile par ceux des rues fusionnées. */
  private *fuseSteps(tile: LoadedTile, parts: StreetParts, cells: ReadonlyMap<string, CellMesh>, alive: () => boolean): Generator<void> {
    const mesh = alive() ? (this.tiles.get(tile.id)?.find((o) => o.name === `roads_${tile.id}`) as THREE.Mesh | undefined) : undefined;
    if (!mesh || !cells.size) return;
    const walk: number[] = [];
    const tri: number[] = [];
    const sink: MeshSink = { pos: [], uvs: [], info: [], lit: [], decal: [], dsize: [], side: [], index: [], walk };
    const old = mesh.geometry;
    const side = old.getAttribute('side') ? (old.getAttribute('side').array as Float32Array).slice(0, parts.verts * 2) : null;
    const index = yield* pushFusedWalks(sink, parts, cells, tile, this.groundAt, side, tri);
    if (!alive()) return;
    if (!sink.pos.length) return;
    const geo = yield* withWalks(old, parts, sink, side);
    if (!alive()) return geo.dispose();
    mesh.geometry = geo;
    old.dispose();
    this.walks.set(tile.id, index);
    // Un angle arrondi a pu prendre la place d'un pied de lampadaire ou d'un potelet.
    const roads = new Map<string, PathIndex>();
    const clear = (l: LampSpot) => {
      const key = `${Math.floor((l.x - tile.x0) / CELL_M)},${Math.floor((l.z - tile.z0) / CELL_M)}`;
      const c = cells.get(key);
      if (!c) return true;
      let road = roads.get(key);
      if (!road) roads.set(key, (road = new PathIndex(c.road)));
      return !road.has(l.x, l.z);
    };
    for (const field of [this.lamps, this.bollards]) {
      const spots = field.of(tile.id);
      const kept = spots.filter(clear);
      if (kept.length < spots.length) field.set(tile.id, kept);
    }
  }

  /**
   * Hauteur du dessus d'un trottoir en (x, z) (le plus haut s'ils se recouvrent), NaN hors trottoir :
   * les spectateurs y sont posés au lieu d'être enfoncés sous la dalle, qui monte au-dessus du terrain.
   */
  walkHeightAt(x: number, z: number, tileId?: string): number {
    let y = Number.NaN;
    const key = Math.floor(x / WALK_CELL) * 100003 + Math.floor(z / WALK_CELL);
    const one = tileId === undefined ? undefined : this.walks.get(tileId);
    if (tileId !== undefined && !one) return y;
    for (const idx of one ? [one] : this.walks.values()) {
      for (const o of idx.cells.get(key) ?? []) {
        const h = walkHeight(idx.seg, o, x, z);
        if (Number.isFinite(h) && !(h <= y)) y = h;
      }
      for (const o of idx.triCells.get(key) ?? []) {
        const h = triHeight(idx.tri, o, x, z);
        if (Number.isFinite(h) && !(h <= y)) y = h;
      }
    }
    return y;
  }

  removeTile(tile: LoadedTile): void {
    const objs = this.tiles.get(tile.id);
    if (!objs) return;
    this.lamps.remove(tile.id);
    this.bollards.remove(tile.id);
    this.parked.remove(tile.id);
    this.passers.walkers.remove(tile.id);
    this.walks.delete(tile.id);
    for (const o of objs) {
      this.group.remove(o);
      (o as THREE.Mesh).geometry.dispose();
    }
    this.tiles.delete(tile.id);
  }
}

/**
 * Largeur de trottoir depuis un bord de chaussée (x, y, z) vers (dx, dz), et ce qui l'arrête (mur, vitrine). Avec
 * `groundAt`, il s'arrête aussi là où le sol tombe sous la chaussée (talus vers une rue en contrebas).
 */
function edgeAt(street: StreetIndex, x: number, y: number, z: number, dx: number, dz: number, groundAt: ((x: number, z: number) => number) | null): { w: number; kind: EdgeKind } {
  const w0 = street.clearWidth(x, z, dx, dz);
  const w = groundAt ? trimOverBank(w0, x, y, z, dx, dz, groundAt) : w0;
  const wall = street.hit === 'wall' && w === w0;
  return { w, kind: { wall, shop: wall && street.shopNear(x + dx * (w - 0.3), z + dz * (w - 0.3)) } };
}

/** Longueur de la transition de largeur entre deux tronçons raccordés (m). `?roadtaper=0` la coupe. */
const TAPER_M = 10;
/** Arrondis des carrefours (`?roadflare=0` les coupe). */
const ROAD_FLARE = (() => {
  try {
    return typeof location === 'undefined' || new URLSearchParams(location.search).get('roadflare') !== '0';
  } catch {
    return true;
  }
})();
const ROAD_TAPER = (() => {
  try {
    return typeof location === 'undefined' || new URLSearchParams(location.search).get('roadtaper') !== '0';
  } catch {
    return true;
  }
})();

/** Rayon des arrondis d'une branche qui débouche sur la route principale d'un carrefour (m). */
const FLARE_R = 3.5;

/**
 * Demi-chaussée par profil d'un ruban, au bout de sa chaîne :
 * - raccord à un tronçon d'autre largeur (`c.joinHalf`) : la moyenne des deux au bout, la sienne à TAPER_M (au plus la
 *   moitié du ruban), raccord en S entre les deux ;
 * - branche qui débouche sur la route principale d'un carrefour (`c.stops`) : évasée en quart de cercle de FLARE_R (au
 *   plus la moitié du ruban), comme les bordures arrondies d'un vrai carrefour, au lieu d'un bout d'équerre.
 * Null si rien ne change. Seuls les rubans qui commencent ou finissent au bout de la chaîne sont concernés (un morceau
 * coupé par l'itinéraire n'a pas de voisin).
 * `flareAt` : faux là où la réunion des rues arrondit déjà les angles (streetSurface.ts), pas d'évasement.
 */
function taperedHalves(s: { left: number[]; right: number[]; along: number[] }, c: { pts3: number[]; joinHalf: { start?: number; end?: number }; stops: { start?: unknown; end?: unknown } }, half: number, flareAt: (x: number, z: number) => boolean = () => true): Float64Array | null {
  const n = s.along.length;
  if (n < 2 || (!ROAD_TAPER && !ROAD_FLARE)) return null;
  const midOf = (i: number) => [((s.left[i * 3] as number) + (s.right[i * 3] as number)) / 2, ((s.left[i * 3 + 2] as number) + (s.right[i * 3 + 2] as number)) / 2] as const;
  const near = (i: number, k: number) => {
    const [x, z] = midOf(i);
    return Math.hypot(x - (c.pts3[k * 3] as number), z - (c.pts3[k * 3 + 2] as number)) < 1;
  };
  const m = c.pts3.length / 3;
  const hs = ROAD_TAPER && c.joinHalf.start !== undefined && Math.abs(c.joinHalf.start - half) > 0.05 && near(0, 0) ? (c.joinHalf.start + half) / 2 : null;
  const he = ROAD_TAPER && c.joinHalf.end !== undefined && Math.abs(c.joinHalf.end - half) > 0.05 && near(n - 1, m - 1) ? (c.joinHalf.end + half) / 2 : null;
  // bouts posés sur la rive d'une route principale (ils ne sont plus sur le premier point de la chaîne : coupés)
  const fs = ROAD_FLARE && !!c.stops.start && flareAt(...midOf(0));
  const fe = ROAD_FLARE && !!c.stops.end && flareAt(...midOf(n - 1));
  if (hs === null && he === null && !fs && !fe) return null;
  const a0 = s.along[0] as number;
  const L = (s.along[n - 1] as number) - a0;
  const span = Math.min(TAPER_M, L / 2);
  const R = Math.min(FLARE_R, L / 2);
  // quart de cercle : R au bout, 0 à R du bout
  const flare = (a: number) => (a >= R ? 0 : R - Math.sqrt(Math.max(0, R * R - (R - a) * (R - a))));
  const out = new Float64Array(n).fill(half);
  const ease = (t: number) => {
    const u = Math.max(0, Math.min(1, t));
    return u * u * (3 - 2 * u);
  };
  for (let i = 0; i < n; i++) {
    const a = (s.along[i] as number) - a0;
    let h = half;
    if (hs !== null) h += (hs - half) * (1 - ease(a / span));
    if (he !== null) h += (he - half) * (1 - ease((L - a) / span));
    if (fs) h += flare(a);
    if (fe) h += flare(L - a);
    out[i] = h;
  }
  return out;
}

/** Trottoir d'un côté d'un ruban, dessiné après le calcul des carrefours. */
interface PendingWalk {
  side: SideProfiles;
  sd: number;
  o: number;
  half: number;
  bridge: boolean;
  /** Premier sommet du ruban : son attribut `side` dit au shader où peindre le caniveau. */
  base: number;
}

/** Nœuds où au moins trois bouts ou passages de voie se rejoignent. */
function junctionsOf(pieces: ReadonlyArray<{ pts3: readonly number[] }>): Array<[number, number]> {
  const n = new Map<string, { x: number; z: number; c: number }>();
  for (const { pts3: p } of pieces)
    for (const i of [0, p.length - 3]) {
      const x = p[i] as number;
      const z = p[i + 2] as number;
      const k = `${Math.round(x * 10)},${Math.round(z * 10)}`;
      const e = n.get(k);
      if (e) e.c++;
      else n.set(k, { x, z, c: 1 });
    }
  return [...n.values()].filter((e) => e.c >= 3).map((e) => [e.x, e.z]);
}

/** Arbres à moins de 8 m du rectangle d'un bord de rue. */
function treesNear(trees: readonly number[], edge: readonly number[]): Array<{ x: number; y: number; z: number }> {
  if (!trees.length) return [];
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < edge.length; i += 3) {
    x0 = Math.min(x0, edge[i] as number);
    x1 = Math.max(x1, edge[i] as number);
    z0 = Math.min(z0, edge[i + 2] as number);
    z1 = Math.max(z1, edge[i + 2] as number);
  }
  const out: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i + 3 < trees.length; i += 4) {
    const x = trees[i] as number;
    const z = trees[i + 1] as number;
    if (x > x0 - 8 && x < x1 + 8 && z > z0 - 8 && z < z1 + 8) out.push({ x, y: 0, z });
  }
  return out;
}

/** Ce qui occupe les trottoirs d'une tuile : voitures garées, marquage de leurs places et chemins des passants. */
interface StreetLife {
  lanes: Lane[];
  /** Arbres de la tuile (pas de quatre nombres, x et z d'abord) : pas de voiture garée sur un tronc. */
  trees: readonly number[];
  cars: ParkedSpot[];
  marks: ParkingMarks[];
}

/** Ce qu'il faut garder d'une tuile pour fusionner ses rues une fois le calcul revenu (streetClient.ts). */
interface StreetParts {
  bands: Band[];
  pending: PendingWalk[];
  /** Trottoirs de chaque rue, entiers. */
  whole: SideProfiles[];
  /** Sommets et indices des rubans seuls, avant les trottoirs. */
  verts: number;
  indices: number;
  junctions: Array<[number, number]>;
}

function pushWalk(sink: MeshSink, p: PendingWalk, r0: SideProfiles, groundAt: (x: number, z: number) => number, joined?: (i: number, out: 1 | -1) => boolean): void {
  const r = bevelSidewalkEnds(r0, joined);
  pushSidewalk(sink, r.edge, r.along, r.widths, r.ux, r.uz, p.sd, p.o, p.half, r.lamp, groundAt, r.kinds, r.fall);
}

/** Trottoirs des rues, raccourcis aux carrefours (sauf sur les ponts, que la fusion ignore). */
const cutWalks = (s: StreetParts): SideProfiles[] => s.whole.map((r, k) => ((s.pending[k] as PendingWalk).bridge ? r : cutWalkEnds(r, CORNER_CUT_M)));

function streetInput(tile: LoadedTile, s: StreetParts): StreetInput {
  const outlines = (list: readonly SideProfiles[]) => list.flatMap((r, k) => ((s.pending[k] as PendingWalk).bridge ? [] : walkOutlines(r, (s.pending[k] as PendingWalk).sd)));
  return { x0: tile.x0, z0: tile.z0, size: tile.size, bands: s.bands, buildings: tile.features.buildings.map((b) => ({ pts: b.pts })), walks: outlines(cutWalks(s)), wanted: outlines(s.whole), junctions: s.junctions };
}

/**
 * Trottoirs d'une tuile aux rues fusionnées : celui de chaque rue s'arrête avant le carrefour, streetMesh.ts dessine le
 * reste (angles, rues étroites, îlots). Rend l'index de tous les trottoirs. `gutter` : attribut `side` des rubans, où
 * l'on ouvre le caniveau le long des trottoirs ajoutés.
 */
function* pushFusedWalks(sink: MeshSink, s: StreetParts, cells: ReadonlyMap<string, CellMesh>, tile: LoadedTile, groundAt: (x: number, z: number) => number, gutter: Float32Array | null, walkTri: number[]): Generator<void, WalkIndex> {
  const ids: number[] = [];
  for (const c of cells.values())
    for (const p of c.parts) {
      pushPart(sink, p, groundAt, tile.x0, tile.z0, walkTri, ids);
      yield;
    }
  // Trottoir ajouté en (x, z) : même index que pour y marcher.
  const index = yield* indexTriangles(walkTri);
  yield;
  const added = (x: number, z: number): boolean => (index.get(Math.floor(x / WALK_CELL) * 100003 + Math.floor(z / WALK_CELL)) ?? []).some((o) => Number.isFinite(triHeight(walkTri, o, x, z)));
  const drawn = cutWalks(s);
  for (let k = 0; k < s.pending.length; k++) {
    const p = s.pending[k] as PendingWalk;
    const r = drawn[k] as SideProfiles;
    // Un bout prolongé par le trottoir du carrefour garde sa hauteur ; les autres descendent en biseau.
    pushWalk(sink, p, r, groundAt, (i, out) => {
      const dx = (r.edge[i * 3] as number) - (r.edge[(i - out) * 3] as number);
      const dz = (r.edge[i * 3 + 2] as number) - (r.edge[(i - out) * 3 + 2] as number);
      const l = Math.hypot(dx, dz) || 1;
      const w = Math.min(r.widths[i] as number, 1) / 2;
      return added((r.edge[i * 3] as number) + (dx / l) * 0.1 + (r.ux[i] as number) * p.sd * w, (r.edge[i * 3 + 2] as number) + (dz / l) * 0.1 + (r.uz[i] as number) * p.sd * w);
    });
    if (gutter) {
      // Caniveau ouvert là où un trottoir ajouté touche le ruban, sauf sur un bout trop court (tangente d'un arrondi).
      const touch = p.side.along.map((_, i) => {
        if ((p.side.widths[i] as number) > 0) return true;
        return added((p.side.edge[i * 3] as number) + (p.side.ux[i] as number) * p.sd * 0.1, (p.side.edge[i * 3 + 2] as number) + (p.side.uz[i] as number) * p.sd * 0.1);
      });
      for (let i = 0, j = 0; i < touch.length; i = j + 1) {
        for (j = i; touch[j]; ) j++;
        if (j - i < 3) continue;
        for (let q = i; q < j; q++) {
          const at = (p.base + q * 2) * 2 + (p.sd < 0 ? 0 : 1);
          gutter[at] = 1;
          gutter[at + 2] = 1;
        }
      }
    }
    if (k % 20 === 19) yield;
  }
  // Au joint avec le trottoir d'une rue, la dalle ajoutée en prend la hauteur (sinon une petite marche noire).
  const all = indexWalk(sink.walk ?? [], walkTri, index);
  yield;
  for (let k = 0; k < ids.length; k++) {
    const x = walkTri[k * 3] as number;
    const z = walkTri[k * 3 + 2] as number;
    for (const o of all.cells.get(Math.floor(x / WALK_CELL) * 100003 + Math.floor(z / WALK_CELL)) ?? []) {
      const h = walkHeight(all.seg, o, x, z);
      if (!Number.isFinite(h)) continue;
      walkTri[k * 3 + 1] = h;
      sink.pos[(ids[k] as number) * 3 + 1] = h;
      break;
    }
    if (k % 20_000 === 19_999) yield;
  }
  return all;
}

/** Rubans d'un maillage de voirie suivis d'autres trottoirs (`sink`, `side` : caniveaux mis à jour). */
function* withWalks(old: THREE.BufferGeometry, s: StreetParts, sink: MeshSink, side: Float32Array | null): Generator<void, THREE.BufferGeometry> {
  const extra = yield* roadGeometry(sink);
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(old.attributes)) {
    const b = extra.attributes[name] as THREE.BufferAttribute;
    const n = s.verts * a.itemSize;
    const all = new Float32Array(n + b.array.length);
    all.set(name === 'side' && side ? side : (a.array as Float32Array).subarray(0, n));
    all.set(b.array, n);
    g.setAttribute(name, new THREE.BufferAttribute(all, a.itemSize));
    yield;
  }
  const from = old.index as THREE.BufferAttribute;
  const more = extra.index as THREE.BufferAttribute;
  const index = new Uint32Array(s.indices + more.count);
  index.set((from.array as Uint32Array).subarray(0, s.indices));
  for (let i = 0; i < more.count; i++) index[s.indices + i] = (more.array[i] as number) + s.verts;
  yield;
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}

/** Distance d'un carrefour en dessous de laquelle un avaloir serait sur l'arrondi (m). */
const GRATE_CLEAR_M = 12;
/** Longueur rendue au carrefour à chaque bout d'un trottoir (m) : la place de l'arrondi de la chaussée. */
const CORNER_CUT_M = 5;

/** Trottoir raccourci de `m` à chaque bout (au profil près) : le carrefour redessine cette partie autour de l'arrondi. */
function cutWalkEnds(r: SideProfiles, m: number): SideProfiles {
  const n = r.along.length;
  const widths = r.widths.slice();
  const has = (i: number) => i >= 0 && i < n && (r.widths[i] as number) > 0;
  for (let i = 0; i < n; i++) {
    if (!has(i)) continue;
    if (!has(i - 1)) for (let j = i; has(j) && Math.abs((r.along[j] as number) - (r.along[i] as number)) < m; j++) widths[j] = 0;
    if (!has(i + 1)) for (let j = i; has(j) && Math.abs((r.along[j] as number) - (r.along[i] as number)) < m; j--) widths[j] = 0;
  }
  return { ...r, widths };
}

/** Contours (x, z) des morceaux de trottoir d'un côté : un par morceau continu, coupé tous les 16 profils (virages). */
function walkOutlines(r: SideProfiles, sd: number): number[][] {
  const out: number[][] = [];
  const at = (i: number, w: number): [number, number] => [(r.edge[i * 3] as number) + (r.ux[i] as number) * sd * w, (r.edge[i * 3 + 2] as number) + (r.uz[i] as number) * sd * w];
  const has = (i: number) => (r.widths[i] ?? 0) > 0;
  for (let i = 0; i < r.along.length; i++) {
    if (!has(i) || !has(i + 1)) continue;
    let j = i + 1;
    while (j - i < 16 && has(j + 1)) j++;
    const p: number[] = [];
    for (let k = i; k <= j; k++) p.push(...at(k, 0));
    for (let k = j; k >= i; k--) p.push(...at(k, r.widths[k] as number));
    out.push(p);
    i = j - 1;
  }
  return out;
}

/**
 * Rubans de toutes les routes d'une tuile, fusionnés (un seul appel de dessin). Générateur : un pas par chaîne de
 * tronçons (file de travail du monde), la géométrie en valeur de retour.
 */
function* buildRoads(roads: TileRoad[], footprint: RouteFootprint | null, street: StreetIndex | null, lamps: LampSpot[], groundAt: ((x: number, z: number) => number) | null, bollards: LampSpot[] = [], walk: number[] = [], fused = false, streets?: StreetParts, life: StreetLife | null = null): Generator<void, THREE.BufferGeometry | null> {
  const lampGrid = new Map<number, LampSpot[]>();
  const sink: MeshSink = { pos: [], uvs: [], info: [], lit: [], decal: [], dsize: [], side: [], index: [], walk };
  const { pos, uvs, info, lit, decal, dsize, side, index } = sink;
  /** Rues de ville fusionnées : bandes de chaussée, et trottoirs dessinés une fois les carrefours calculés. */
  const bands: Band[] = [];
  const pending: PendingWalk[] = [];
  const pieces = roads
    .filter((r) => (r.pts3 as number[]).length >= 6)
    .map((r) => {
      // Sentiers du style Poly : jusqu'à 1,8 m de large.
      const half = Math.max(r.width, LOW_POLY && r.kind === 'track' ? 1.8 : 2.5) / 2;
      const unpaved = COBBLES.has(r.surface ?? '') ? 2 : UNPAVED.has(r.surface ?? '') || r.kind === 'track' ? 1 : LOW_POLY && r.surface === 'wood' ? WOOD : 0;
      const marked = markingOf(r, unpaved);
      const bridge = r.bridge ? 1 : 0;
      const trail = LOW_POLY && unpaved === 1 ? (TRAIL_CODE[r.surface ?? ''] ?? 0) : 0;
      // Rue étroite (moins de 4 m) : trottoirs aussi, si les rues sont fusionnées.
      const narrow = !!fused && half < 2 && STREETS.has(r.kind);
      return { pts3: r.pts3 as number[], half, marked, unpaved, bridge, trail, narrow, key: `${half}|${marked}|${unpaved}|${bridge}|${trail}${narrow ? '|n' : ''}` };
    });
  const junctions = fused ? junctionsOf(pieces) : [];
  // Tronçons du graphe mis bout à bout : rives continues aux nœuds, pointillé sans à-coup.
  for (const c of chainPieces(pieces)) {
    yield;
    const { half, marked, unpaved, bridge, trail, narrow } = pieces[c.piece] as (typeof pieces)[number];
    const surfaceCode = unpaved + bridge * 0.25 + trail * 0.02;
    // Bords à demi-largeur + 0,6 m de bas-côté fondu ; découpe contre l'itinéraire actif. Rues fusionnées : quelques
    // millimètres d'écart selon la largeur et le revêtement, sinon deux rubans au même niveau se mêlent au carrefour.
    const o = half + 0.6;
    for (const raw of sideRoadStrips(c.pts3, o, half, footprint, 0.05 + (fused ? Math.min(half, 8) * 0.0008 + (unpaved === 2 ? 0.003 : 0) : 0), c.dirs, c.stops)) {
      // En ville, profils tous les 3 m : largeur de trottoir et lampadaires varient plus vite que les points OSM.
      const city = !!street && unpaved !== 1 && (half >= 2 || narrow);
      // Routes marquées hors ville : profils tous les 4 m, pour couper net les lignes au carrefour (voir plus bas).
      const s = city ? resampleStrip(raw.left, raw.right, raw.along, 3) : marked && street ? resampleStrip(raw.left, raw.right, raw.along, 4) : raw;
      const base = pos.length / 3;
      const n = s.along.length;
      const marks: number[] = [];
      // Transition de largeur (16/11/2026) : au raccord avec un tronçon d'autre largeur, chaque ruban rejoint la
      // demi-chaussée moyenne des deux sur TAPER_M, au lieu d'une marche ; bords, marquages et bas-côtés suivent.
      const halfAt = taperedHalves(s, c, half, city && fused && !bridge && street ? (x, z) => !street.urban(x, z) : undefined);
      if (halfAt) {
        for (let i = 0; i < n; i++) {
          const k = ((halfAt[i] as number) + 0.6) / o;
          const lx = s.left[i * 3] as number, lz = s.left[i * 3 + 2] as number;
          const rx = s.right[i * 3] as number, rz = s.right[i * 3 + 2] as number;
          const cx = (lx + rx) / 2, cz = (lz + rz) / 2;
          s.left[i * 3] = cx + (lx - cx) * k;
          s.left[i * 3 + 2] = cz + (lz - cz) * k;
          s.right[i * 3] = cx + (rx - cx) * k;
          s.right[i * 3 + 2] = cz + (rz - cz) * k;
        }
      }
      const lampAt = new Float32Array(n);
      const ux: number[] = [];
      const uz: number[] = [];
      const wL = new Array<number>(n).fill(0);
      const wR = new Array<number>(n).fill(0);
      const kL: EdgeKind[] = [];
      const kR: EdgeKind[] = [];
      if (city && street) {
        for (let i = 0; i < n; i++) {
          const dx = (s.right[i * 3] as number) - (s.left[i * 3] as number);
          const dz = (s.right[i * 3 + 2] as number) - (s.left[i * 3 + 2] as number);
          const w = Math.hypot(dx, dz) || 1;
          ux.push(dx / w);
          uz.push(dz / w);
          // Ce qui borde chaque côté : un mur (ombre à son pied), et s'il porte une vitrine (lumière la nuit).
          for (const sd of [-1, 1]) {
            const e = sd < 0 ? s.left : s.right;
            const { w: width, kind } = edgeAt(street, e[i * 3] as number, e[i * 3 + 1] as number, e[i * 3 + 2] as number, (sd * dx) / w, (sd * dz) / w, groundAt);
            if (sd < 0) {
              wL[i] = width;
              kL[i] = kind;
            } else {
              wR[i] = width;
              kR[i] = kind;
            }
          }
        }
        // Pas de bout de trottoir isolé (quelques mètres devant un bâtiment seul, posés dans l'herbe).
        dropShortRuns(wL, s.along, 4);
        dropShortRuns(wR, s.along, 4);
        // Lampadaires : sur le trottoir, à 60 cm de la bordure. Rue étroite : d'un seul côté, le plus large.
        // Jamais sur une chaussée ou contre un carrefour (trottoir coupé à côté), ni à moins de 14 m d'un autre.
        const sum = (a: number[]) => a.reduce((t, v) => t + v, 0);
        const mode = half >= 3.5 ? LAMP_STAGGERED : sum(wL) >= sum(wR) ? LAMP_LEFT : LAMP_RIGHT;
        const a0 = Math.min(s.along[0] as number, s.along[n - 1] as number);
        const a1 = Math.max(s.along[0] as number, s.along[n - 1] as number);
        for (let k = Math.ceil(a0 / LAMP_SPACING); k <= Math.floor(a1 / LAMP_SPACING); k++) {
          const at = k * LAMP_SPACING;
          let i = 0;
          let best = Infinity;
          for (let j = 0; j < n; j++) {
            const d = Math.abs((s.along[j] as number) - at);
            if (d < best) {
              best = d;
              i = j;
            }
          }
          if (i < 2 || i > n - 3 || best > 2) continue;
          const left = lampIsLeft(mode, k);
          const widths = left ? wL : wR;
          if (Math.min(widths[i - 2] as number, widths[i - 1] as number, widths[i] as number, widths[i + 1] as number, widths[i + 2] as number) < LAMP_FROM_CURB + 0.35) continue;
          const edge = left ? s.left : s.right;
          const sign = left ? -1 : 1;
          const x = (edge[i * 3] as number) + (ux[i] as number) * sign * LAMP_FROM_CURB;
          const z = (edge[i * 3 + 2] as number) + (uz[i] as number) * sign * LAMP_FROM_CURB;
          if (street.onRoad(x, z, 0.3) || street.inBuilding(x, z)) continue;
          const g = Math.floor(x / 14) * 65536 + Math.floor(z / 14);
          let close = false;
          for (let gx = -1; gx <= 1 && !close; gx++)
            for (let gz = -1; gz <= 1 && !close; gz++)
              for (const l of lampGrid.get(g + gx * 65536 + gz) ?? []) if (Math.hypot(l.x - x, l.z - z) < 14) close = true;
          if (close) continue;
          const spot = { x, y: (edge[i * 3 + 1] as number) + CURB_H, z };
          lamps.push(spot);
          const cell = lampGrid.get(g);
          if (cell) cell.push(spot);
          else lampGrid.set(g, [spot]);
          // Flaque de lumière de ce lampadaire, à ±15 m : seulement là où il existe vraiment.
          for (let j = 0; j < n; j++) if (Math.abs((s.along[j] as number) - at) <= LAMP_SPACING / 2 + 0.01) lampAt[j] = mode;
        }
      }
      // Planches : lampadaires de promenade tous les 36 m, d'un bord puis de l'autre (pas de trottoir pour en porter).
      if (unpaved === WOOD) {
        const a0 = Math.min(s.along[0] as number, s.along[n - 1] as number);
        const a1 = Math.max(s.along[0] as number, s.along[n - 1] as number);
        for (let k = Math.ceil((a0 + 8) / 36); k * 36 < a1 - 8; k++) {
          let i = 0;
          for (let j = 1; j < n; j++) if (Math.abs((s.along[j] as number) - k * 36) < Math.abs((s.along[i] as number) - k * 36)) i = j;
          const [a, b] = k % 2 ? [s.left, s.right] : [s.right, s.left];
          const ex = (a[i * 3] as number) - (b[i * 3] as number);
          const ez = (a[i * 3 + 2] as number) - (b[i * 3 + 2] as number);
          const L = Math.hypot(ex, ez) || 1;
          const x = (a[i * 3] as number) + (ex / L) * 0.55;
          const z = (a[i * 3 + 2] as number) + (ez / L) * 0.55;
          const ground = groundAt?.(x, z) ?? Number.NaN;
          if (lamps.some((l) => Math.hypot(l.x - x, l.z - z) < 14)) continue;
          lamps.push({ x, y: Number.isFinite(ground) ? ground : (a[i * 3 + 1] as number), z });
        }
      }
      // Carrefours (P2.2c, 16/11) : rangs dont le profil, bas-côtés compris, touche la chaussée d'une voie qui croise,
      // élargis de 3 m le long de la rue ; le shader y retire bas-côté, découpe et ornières (voir `junction`).
      const nearJunction = new Uint8Array(n);
      if (ROAD_SHOULDER && street) {
        const hit = new Uint8Array(n);
        for (let k = 0; k < n; k++) {
          const ex = (s.right[k * 3] as number) - (s.left[k * 3] as number);
          const ez = (s.right[k * 3 + 2] as number) - (s.left[k * 3 + 2] as number);
          if ([0, 0.2, 0.5, 0.8, 1].some((t) => street.crossRoad((s.left[k * 3] as number) + ex * t, (s.left[k * 3 + 2] as number) + ez * t, -ez, ex, 1))) hit[k] = 1;
        }
        for (let k = 0; k < n; k++) {
          if (!hit[k]) continue;
          for (let j = 0; j < n; j++) if (Math.abs((s.along[j] as number) - (s.along[k] as number)) <= 3) nearJunction[j] = 1;
        }
      }
      // Style jeu vidéo : en ville (bâti dense ou trottoir d'un côté ou de l'autre, 35 m autour), rive droite des deux côtés.
      const inTown = new Uint8Array(n);
      if (LOW_POLY && street && unpaved === 0) {
        for (let k = 0; k < n; k++) {
          const cx = ((s.left[k * 3] as number) + (s.right[k * 3] as number)) / 2;
          const cz = ((s.left[k * 3 + 2] as number) + (s.right[k * 3 + 2] as number)) / 2;
          if (!(wL[k] as number) && !(wR[k] as number) && !street.urban(cx, cz)) continue;
          for (let j = 0; j < n; j++) if (Math.abs((s.along[j] as number) - (s.along[k] as number)) <= 35) inTown[j] = 1;
        }
      }
      for (let i = 0; i < n; i++) {
        pos.push(s.left[i * 3] as number, s.left[i * 3 + 1] as number, s.left[i * 3 + 2] as number);
        pos.push(s.right[i * 3] as number, s.right[i * 3 + 1] as number, s.right[i * 3 + 2] as number);
        const hi = halfAt ? (halfAt[i] as number) : half;
        const oi = hi + 0.6;
        uvs.push(-oi, s.along[i] as number, oi, s.along[i] as number);
        // Carrefour : pas de ligne de rive ni d'axe sur la chaussée de la rue qui croise (elles se superposaient).
        let mL = marked;
        let mR = marked;
        if (marked && street) {
          const ex = (s.right[i * 3] as number) - (s.left[i * 3] as number);
          const ez = (s.right[i * 3 + 2] as number) - (s.left[i * 3 + 2] as number);
          const el = Math.hypot(ex, ez) || 1;
          const ax = ex / el;
          const az = ez / el;
          const cx = ((s.left[i * 3] as number) + (s.right[i * 3] as number)) / 2;
          const cz = ((s.left[i * 3 + 2] as number) + (s.right[i * 3 + 2] as number)) / 2;
          const r = half - 0.3;
          if (street.crossRoad(cx - ax * r, cz - az * r, -az, ax)) mL = 0;
          if (street.crossRoad(cx + ax * r, cz + az * r, -az, ax)) mR = 0;
        }
        const jn = nearJunction[i] ? -1 : 0;
        marks.push(jn || mL, jn || mR);
        info.push(hi, jn || mL, surfaceCode, hi, jn || mR, surfaceCode);
        lit.push(lampAt[i] as number, lampAt[i] as number);
        decal.push(0, 0, 0, 0, 0, 0, 0, 0);
        dsize.push(0, 0, 0, 0);
        // Chaussée : caniveau pavé à gauche, à droite (là où il y a un trottoir), lu par le shader.
        const gL = (wL[i] as number) > 0 || inTown[i] ? 1 : 0;
        const gR = (wR[i] as number) > 0 || inTown[i] ? 1 : 0;
        side.push(gL, gR, gL, gR);
      }
      for (const k of ribbonIndex(pos.slice(base * 3), 3, 2, n, true)) index.push(base + k);
      const parkAlong = (into: StreetLife, sd: number, crossings: ReadonlyArray<{ a0: number; a1: number }>) => {
        const plan = planParking({
          edge: sd < 0 ? s.left : s.right, along: s.along, widths: sd < 0 ? wL : wR, shop: (sd < 0 ? kL : kR).map((k) => k.shop), ux, uz, sign: sd,
          junction: nearJunction, crossings, lamps: [...lamps, ...treesNear(into.trees, sd < 0 ? s.left : s.right)], seed: stripSeed(s.left[0] as number, s.left[2] as number), groundAt: groundAt as (x: number, z: number) => number,
        });
        for (const c of plan.cars) into.cars.push(c);
        if (plan.rows.length) into.marks.push(plan.marks);
        return plan.rows;
      };
      /** Rangées de voitures garées, par côté : pas de potelets devant. */
      const rows: Record<number, Array<[number, number]>> = {};
      // Défauts et équipements de chaussée, posés selon la rue (enrobé seulement). Seulement là où le shader
      // les dessine (ROAD_FX, style réaliste) : sinon ces quads restaient en dalles d'enrobé uni, sombres, posées
      // de travers sur la chaussée et jusque sur les bas-côtés (rapiéçages, tranchées, plaques en low poly).
      if (ROAD_FX && !LOW_POLY && street && unpaved === 0) {
        // Pas de rapiéçage, tache ou plaque là où la rue croise une autre chaussée (deux rubans s'y recouvrent).
        // Profil sur la chaussée d'une rue qui croise (au milieu ou à l'un des bords) : carrefour.
        const atCrossing = (k: number) => {
          const ex = (s.right[k * 3] as number) - (s.left[k * 3] as number);
          const ez = (s.right[k * 3 + 2] as number) - (s.left[k * 3 + 2] as number);
          return [0, 0.15, 0.5, 0.85, 1].some((t) => street.crossRoad((s.left[k * 3] as number) + ex * t, (s.left[k * 3 + 2] as number) + ez * t, -ez, ex, 1));
        };
        const decals = placeDecals({ along: s.along, half, o, city, wL, wR, seed: stripSeed(s.left[0] as number, s.left[2] as number), atCrossing }).filter(
          (d) => d.kind === DECAL_CROSSWALK || !decalAtCrossing(d, s.left, s.right, s.along, o, (x, z, dx, dz) => street.crossRoad(x, z, dx, dz)),
        );
        // Angles arrondis : le caniveau suit l'arrondi, un avaloir resté sur l'ancien bord serait au milieu de la chaussée.
        const inCorner = (d: { kind: number; a0: number }): boolean => {
          if (!fused || !city || d.kind !== DECAL_GRATE) return false;
          const k = Math.max(0, s.along.findIndex((a, i) => i > 0 && Math.min(a, s.along[i - 1] as number) <= d.a0 && Math.max(a, s.along[i - 1] as number) >= d.a0));
          const x = ((s.left[k * 3] as number) + (s.right[k * 3] as number)) / 2;
          const z = ((s.left[k * 3 + 2] as number) + (s.right[k * 3 + 2] as number)) / 2;
          return junctions.some(([jx, jz]) => Math.hypot(jx - x, jz - z) < GRATE_CLEAR_M);
        };
        for (const d of decals) if (!inCorner(d)) pushDecal(sink, s.left, s.right, s.along, o, half, d, Array.from(lampAt));
        // Potelets : près des passages piétons, et le long d'une rue sur trois environ.
        if (city) {
          const crossings = decals.filter((d) => d.kind === DECAL_CROSSWALK);
          // Rue entière bordée de potelets : à la parisienne, seulement en quartier dense (pas dans les villages).
          const mid = Math.floor(n / 2);
          const dense = street.density(((s.left[mid * 3] as number) + (s.right[mid * 3] as number)) / 2, ((s.left[mid * 3 + 2] as number) + (s.right[mid * 3 + 2] as number)) / 2) >= 14;
          const wholeStreet = dense && stripSeed(s.left[0] as number, s.left[2] as number) % 100 < 33;
          if (PARKED_CARS && life && groundAt && !bridge) for (const sd of [-1, 1]) rows[sd] = parkAlong(life, sd, crossings);
          for (const sd of [-1, 1])
            bollards.push(...placeBollards({ edge: sd < 0 ? s.left : s.right, along: s.along, widths: sd < 0 ? wL : wR, ux, uz, sign: sd, crossings, lamps, wholeStreet, parked: rows[sd] ?? [] }));
        }
      }
      if (PASSERS && life && groundAt && street && city && !bridge)
        for (const sd of [-1, 1])
          life.lanes.push(...lanesOf({ edge: sd < 0 ? s.left : s.right, along: s.along, widths: sd < 0 ? wL : wR, shop: (sd < 0 ? kL : kR).map((k) => k.shop), ux, uz, sign: sd, rows: rows[sd] ?? [], groundAt, blocked: (x, z) => street.onRoad(x, z, 0.2) || street.inBuilding(x, z) }));
      if (fused) bands.push({ left: s.left, right: s.right, half, o, role: bridge || unpaved === 1 || unpaved === WOOD || (half < 2 && !narrow) ? 'other' : city ? 'street' : 'road', surface: surfaceCode, bridge: bridge > 0, along: s.along, marks, lamp: lampAt });
      if (city && groundAt && street)
        for (const sd of [-1, 1])
          pending.push({
            side: { edge: sd < 0 ? s.left : s.right, along: s.along, widths: sd < 0 ? wL : wR, kinds: sd < 0 ? kL : kR, lamp: Array.from(lampAt), ux, uz },
            sd, o, half, bridge: bridge > 0, base,
          });
    }
  }
  const verts = pos.length / 3;
  const indices = index.length;
  const whole: SideProfiles[] = [];
  if (street && groundAt)
    for (const p of pending) {
      const r = refineSidewalkEnds(p.side, (x, y, z, ax, az) => edgeAt(street, x, y, z, p.sd * ax, p.sd * az, groundAt));
      whole.push(r);
      pushWalk(sink, p, r, groundAt);
      yield;
    }
  if (streets) Object.assign(streets, { bands, pending, whole, verts, indices, junctions });
  return pos.length ? yield* roadGeometry(sink) : null;
}

/** Géométrie de voirie, par étapes courtes (une tuile de ville dense a plusieurs centaines de milliers de sommets). */
function* roadGeometry({ pos, uvs, info, lit, decal, dsize, side, index }: MeshSink): Generator<void, THREE.BufferGeometry> {
  const g = new THREE.BufferGeometry();
  const list: Array<[string, number[], number]> = [['position', pos, 3], ['uv', uvs, 2], ['roadInfo', info, 3]];
  if (ROAD_FX && !LOW_POLY) list.push(['lamp', lit, 1], ['decal', decal, 4], ['decalSize', dsize, 2]);
  // Style jeu vidéo : trottoir de chaque côté (la rive y reste droite).
  if ((ROAD_FX && !LOW_POLY) || (LOW_POLY && ROAD_SHOULDER)) list.push(['side', side, 2]);
  for (const [name, values, size] of list) {
    g.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    yield;
  }
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from(index), 1));
  yield;
  yield* vertexNormals(g);
  g.computeBoundingSphere();
  return g;
}

/** `computeVertexNormals` de three.js (moyenne pondérée par l'aire), en étapes de STEP triangles. */
function* vertexNormals(g: THREE.BufferGeometry): Generator<void> {
  const STEP = 40_000;
  const p = (g.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
  const ix = (g.index as THREE.BufferAttribute).array as Uint32Array;
  const n = new Float32Array(p.length);
  for (let o = 0; o < ix.length; o += 3) {
    const a = (ix[o] as number) * 3, b = (ix[o + 1] as number) * 3, c = (ix[o + 2] as number) * 3;
    const cx = p[c] as number, cy = p[c + 1] as number, cz = p[c + 2] as number;
    const ux = cx - (p[b] as number), uy = cy - (p[b + 1] as number), uz = cz - (p[b + 2] as number);
    const vx = (p[a] as number) - (p[b] as number), vy = (p[a + 1] as number) - (p[b + 1] as number), vz = (p[a + 2] as number) - (p[b + 2] as number);
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) {
      n[v] = (n[v] as number) + nx;
      n[v + 1] = (n[v + 1] as number) + ny;
      n[v + 2] = (n[v + 2] as number) + nz;
    }
    if (o % (STEP * 3) === (STEP - 1) * 3) yield;
  }
  yield;
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i] as number, n[i + 1] as number, n[i + 2] as number) || 1;
    n[i] = (n[i] as number) / l;
    n[i + 1] = (n[i + 1] as number) / l;
    n[i + 2] = (n[i + 2] as number) / l;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  yield;
}
