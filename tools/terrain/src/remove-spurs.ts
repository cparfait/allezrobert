/**
 * Retire des itinéraires publiés les allers-retours courts (incursion dans une impasse puis demi-tour, moins de
 * `CUL_DE_SAC_M` aller compris) : le parcours file tout droit au lieu d'entrer dans le cul-de-sac. Les longs
 * allers-retours voulus (montée à un col puis redescente) ne sont pas touchés. Les tuiles ne changent pas : le parcours
 * suit toujours des routes déjà dessinées.
 *
 *   npx tsx src/remove-spurs.ts                 simulation : ce qui serait retiré, rien n'est écrit
 *   npx tsx src/remove-spurs.ts --write         écrit les itinéraires corrigés
 *   npx tsx src/remove-spurs.ts --only basque,longchamp
 *
 * Distances recalées : points, montées (segments), largeurs, revêtements, repères, lacets, longueur, dénivelé.
 * Une montée qui tombait dans l'impasse est retirée. Ensuite : catalogue (worlds/index.json, longueur et dénivelé),
 * komIndex, et pour une zone à données de collision (worlds/<zone>/collisions, Chevreuse) le manifeste et la fixture
 * du serveur (build-collision-obstacles.ts), dont l'empreinte du parcours change.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUL_DE_SAC_M, decodeRoute, encodeRoute, type RouteData, type RoutePoint } from '@allezrobert/shared';
import { elevationGain } from './profile.ts';
import { WORLDS as CONFIG } from './config.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORLDS = path.resolve(HERE, '../../../apps/client/public/worlds');
const argv = process.argv.slice(2);
const WRITE = argv.includes('--write');
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1]!.split(',') : null;

/** Demi-tour : le cap s'inverse (plus de 160°) et l'on repasse au même endroit (à 8 m près) de part et d'autre. */
const TURN_RAD = 2.8;
const SAME_M = 8;
/** Aller-retour mesuré tant que l'aller et le retour restent à moins de ceci l'un de l'autre (m). */
const OVERLAP_M = 12;

export interface Spur {
  /** Abscisses d'entrée et de sortie de l'aller-retour : tout ce qui est entre les deux est retiré. */
  fromD: number;
  toD: number;
}

function indexAt(P: RoutePoint[], d: number): number {
  let lo = 0;
  let hi = P.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if ((P[m] as RoutePoint).d <= d) lo = m;
    else hi = m - 1;
  }
  return lo;
}

/** Allers-retours courts d'un itinéraire, dans l'ordre, sans chevauchement. */
export function findSpurs(P: RoutePoint[], maxM = CUL_DE_SAC_M): Spur[] {
  const out: Spur[] = [];
  if (P.length < 10) return out;
  const end = (P[P.length - 1] as RoutePoint).d;
  const hd = (i: number, j: number) => Math.atan2((P[j] as RoutePoint).x - (P[i] as RoutePoint).x, (P[j] as RoutePoint).z - (P[i] as RoutePoint).z);
  const dist = (i: number, j: number) => Math.hypot((P[i] as RoutePoint).x - (P[j] as RoutePoint).x, (P[i] as RoutePoint).z - (P[j] as RoutePoint).z);
  let after = -Infinity;
  for (let i = 0; i < P.length; i++) {
    const d = (P[i] as RoutePoint).d;
    if (d < 30 || d > end - 30 || d <= after) continue;
    const a = indexAt(P, d - 25);
    const b = indexAt(P, d + 25);
    if (a === i || b === i) continue;
    let t = hd(a, i) - hd(i, b);
    while (t > Math.PI) t -= 2 * Math.PI;
    while (t < -Math.PI) t += 2 * Math.PI;
    if (Math.abs(t) <= TURN_RAD || dist(a, b) >= SAME_M) continue;
    // Demi-longueur de l'aller-retour : l'aller et le retour se superposent jusqu'où ?
    let k = 25;
    while (d - k - 10 > 0 && d + k + 10 < end && dist(indexAt(P, d - k - 10), indexAt(P, d + k + 10)) <= OVERLAP_M) k += 10;
    // Aller-retour collé au départ ou à l'arrivée : le retirer déplacerait la ligne (tours, records), on le laisse.
    if (2 * k >= maxM || d - k < 50 || d + k > end - 50) {
      after = d + k;
      continue;
    }
    // Deux détections qui se chevauchent (rond-point au fond d'une impasse) : un seul aller-retour.
    const last = out[out.length - 1];
    if (last && d - k <= last.toD) last.toD = Math.max(last.toD, d + k);
    else out.push({ fromD: d - k, toD: d + k });
    after = d + k;
  }
  return out;
}

/** Itinéraire sans ses allers-retours : distances recalées, montée tombée dans une impasse retirée. */
export function removeSpurs(r: RouteData, spurs: Spur[]): RouteData {
  if (!spurs.length) return r;
  const P = r.points;
  // Nouvelle abscisse d'une ancienne : moins ce qui a été retiré avant ; dans un aller-retour, son entrée.
  const shift = (d: number): number => {
    let cut = 0;
    for (const s of spurs) {
      if (d >= s.toD) cut += s.toD - s.fromD;
      else if (d > s.fromD) return s.fromD - cut;
    }
    return d - cut;
  };
  const inside = (d: number) => spurs.some((s) => d > s.fromD && d < s.toD);
  const kept = P.filter((p) => !inside(p.d));
  const step = r.stepM;
  const points: RoutePoint[] = kept.map((p, i) => ({ x: p.x, y: p.y, z: p.z, d: step ? Math.round(i * step * 1e6) / 1e6 : Math.round(shift(p.d) * 100) / 100 }));
  const removed = spurs.reduce((s, x) => s + (x.toD - x.fromD), 0);
  const lengthM = Math.round((r.lengthM - removed) * 100) / 100;
  const runs = <T extends { startM: number; endM: number }>(list: T[] | undefined) =>
    list?.map((x) => ({ ...x, startM: shift(x.startM), endM: shift(x.endM) })).filter((x) => x.endM - x.startM > 1);
  const hs = points.map((p) => p.y);
  const out: RouteData = {
    ...r,
    lengthM,
    elevationGainM: Math.round(elevationGain(hs, r.loop) * 100) / 100,
    points,
    // Une montée dont plus d'un quart tombait dans l'impasse n'a plus de sens : retirée.
    segments: r.segments
      .filter((s) => spurs.every((x) => Math.max(0, Math.min(s.endM, x.toD) - Math.max(s.startM, x.fromD)) < 0.25 * (s.endM - s.startM)))
      .map((s) => ({ ...s, startM: shift(s.startM), endM: shift(s.endM) })),
  };
  const widths = runs(r.roadWidths);
  if (widths) out.roadWidths = widths;
  const surfaces = runs(r.surfaces);
  if (surfaces) out.surfaces = surfaces;
  if (r.landmarks) out.landmarks = r.landmarks.map((l) => ({ ...l, d: shift(l.d) }));
  if (r.hairpins) out.hairpins = r.hairpins.filter((h) => !inside(h.d)).map((h) => ({ ...h, d: shift(h.d) }));
  if (r.minElevationM !== undefined) out.minElevationM = Math.round(Math.min(...hs) * 100) / 100;
  if (r.maxElevationM !== undefined) out.maxElevationM = Math.round(Math.max(...hs) * 100) / 100;
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let files = 0;
  let changed = 0;
  let spursN = 0;
  let metres = 0;
  for (const zone of fs.readdirSync(WORLDS)) {
    if (only && !only.includes(zone)) continue;
    const dir = path.join(WORLDS, zone, 'routes');
    if (!fs.existsSync(dir)) continue;
    // Montées célèbres (Alpe d'Huez, Tourmalet, Ventoux) : leurs allers-retours au sommet sont voulus.
    if ((CONFIG as Record<string, { kind?: string } | undefined>)[zone]?.kind === 'climb') continue;
    // La butte Montmartre monte au sommet et redescend par la même rue : c'est le dessin du parcours.
    if (zone === 'montmartre') continue;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'index.json')) {
      const file = path.join(dir, f);
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { pointsFlat?: unknown };
      const r = decodeRoute<RouteData>(raw);
      // VTT et gravel : sur les chemins, un aller-retour peut être voulu (point de vue, passage obligé).
      // Parcours de moins de 5 km (montées chronométrées comme la côte de la Madeleine, circuits courts) : leurs
      // demi-tours sont dessinés exprès (départ placé après le pied, retour par la même route).
      if (!Array.isArray(r.points) || r.points.length < 10 || r.bike || r.lengthM < 5000) continue;
      files++;
      const spurs = findSpurs(r.points);
      if (!spurs.length) continue;
      const fixed = removeSpurs(r, spurs);
      changed++;
      spursN += spurs.length;
      const m = spurs.reduce((s, x) => s + (x.toD - x.fromD), 0);
      metres += m;
      const lost = r.segments.length - fixed.segments.length;
      console.log(`${zone}/${f.replace('.json', '')} : ${spurs.length} aller(s)-retour(s), −${Math.round(m)} m (${spurs.map((s) => `${(s.fromD / 1000).toFixed(2)} km`).join(', ')})${lost ? `, ${lost} montée(s) retirée(s)` : ''}`);
      if (WRITE) fs.writeFileSync(file, JSON.stringify(raw.pointsFlat ? encodeRoute(fixed) : fixed));
    }
  }
  console.log(`${files} itinéraires lus, ${changed} ${WRITE ? 'corrigés' : 'à corriger'}, ${spursN} allers-retours, ${(metres / 1000).toFixed(1)} km retirés${WRITE ? '' : ' (simulation : --write pour écrire)'}`);
}
