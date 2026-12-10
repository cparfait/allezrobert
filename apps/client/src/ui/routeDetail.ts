/**
 * Fiche d'un parcours (clic sur une carte de la fenêtre « Parcours ») : grande carte avec les
 * montées et les villages, profil gradué, chiffres, tes records (meilleur tour, sorties, record
 * de chaque montée ou sprint) et ceux de tes amis et de tous, chargés depuis le serveur.
 * Les temps viennent des sorties de chacun (solo ou en groupe) : montées, sprints, parcours entier.
 */
import { rankRouteId, type RouteData, type RouteSegment } from '@allezrobert/shared';
import { readKomRecord } from '../game/challenge.ts';
import { readGhostBest } from '../game/ghost.ts';
import { readSegmentPr } from '../game/sequences.ts';
import { rideHistory } from '../data/history/instance.ts';
import { strings } from '../i18n/index.ts';
import { apiBase } from './account.ts';
import './blocks.css';
import { loadProgress } from './garage.ts';
import './routeDetail.css';

/** Textes du module (français, anglais). */
const S = strings(
  {
    dec: ',',
    more: 'autres',
    clickTheRouteOr: 'Clique sur le tracé ou fais glisser <b>D</b> pour partir d’ailleurs',
    start: 'Départ',
    afterTheOriginalStart: 'après le départ d’origine',
    originalStart: 'Départ d’origine',
    locale: 'fr-FR',
    bestTimeOnThe: 'Meilleur temps sur le parcours',
    ridesOnThisRoute: 'Sorties sur ce parcours',
    last: 'dernière',
    routeAlreadyFinished: 'parcours déjà terminé',
    neverRidden: 'jamais roulé',
    climb: 'Montée',
    signIn: 'connecte-toi',
    challengeBeatYourRecord: 'Défi : bats ton record sur cette montée',
    challenge: 'Défi',
    climbing: 'Dénivelé',
    steepest: 'Pente maximale',
    estimatedTime: 'Durée estimée',
    climbs: 'Montées',
    yourRecords: 'Tes records',
    wholeRoute: 'Parcours entier',
    yourFriends: 'Tes amis',
    signInToSee: 'connecte-toi pour voir leurs temps',
    fastest: 'Meilleur temps',
    villagesOnTheWay: 'Villages traversés',
    rideThisRoute: 'Rouler ce parcours',
    timedClimbsAndSprints: 'Montées et sprints chronométrés',
    segment: 'Segment',
    yourBest: 'Ton record',
    timesCountWhenYou: 'Les temps comptent quand tu roules avec un compte, hors séance ERG.',
    noTimedClimbOr: 'Pas de montée ni de sprint chronométré sur ce parcours.',
    offline: 'hors ligne',
    nobodyYet: 'personne encore',
    you: 'toi',
    noFriendHasRidden: 'aucun ami n’a encore roulé ce parcours',
    noTimesYet: 'pas encore de temps',
    altitudeRange: 'Altitude <b>{a} à {b} m</b>',
    thisWeek: 'Cette semaine',
    allTime: 'Depuis toujours',
    nobodyThisWeek: 'personne cette semaine',
    weekStartsMonday: 'Classement remis à zéro chaque lundi à 0 h (heure de Paris) ; le premier d’une montée porte le maillot à pois.',
  },
  {
    dec: '.',
    more: 'more',
    clickTheRouteOr: 'Click the route or drag <b>D</b> to start elsewhere',
    start: 'Start',
    afterTheOriginalStart: 'after the original start',
    originalStart: 'Original start',
    locale: 'en-GB',
    bestTimeOnThe: 'Best time on the route',
    ridesOnThisRoute: 'Rides on this route',
    last: 'last',
    routeAlreadyFinished: 'route already finished',
    neverRidden: 'never ridden',
    climb: 'Climb',
    signIn: 'sign in',
    challengeBeatYourRecord: 'Challenge: beat your record on this climb',
    challenge: 'Challenge',
    climbing: 'Climbing',
    steepest: 'Steepest',
    estimatedTime: 'Estimated time',
    climbs: 'Climbs',
    yourRecords: 'Your records',
    wholeRoute: 'Whole route',
    yourFriends: 'Your friends',
    signInToSee: 'sign in to see their times',
    fastest: 'Fastest',
    villagesOnTheWay: 'Villages on the way',
    rideThisRoute: 'Ride this route',
    timedClimbsAndSprints: 'Timed climbs and sprints',
    segment: 'Segment',
    yourBest: 'Your best',
    timesCountWhenYou: 'Times count when you ride with an account, outside ERG workouts.',
    noTimedClimbOr: 'No timed climb or sprint on this route.',
    offline: 'offline',
    nobodyYet: 'nobody yet',
    you: 'you',
    noFriendHasRidden: 'no friend has ridden this route yet',
    noTimesYet: 'no times yet',
    altitudeRange: 'Altitude <b>{a} to {b} m</b>',
    thisWeek: 'This week',
    allTime: 'All time',
    nobodyThisWeek: 'nobody this week',
    weekStartsMonday: 'Board reset every Monday at midnight (Paris time); the leader of a climb wears the polka-dot jersey.',
  },
);

/** Gabarit à plusieurs variables : `fill(S('k'), { a: 1, b: 'x' })` remplace {a} et {b}. */
const fill = (s: string, v: Record<string, unknown>): string => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k]));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
const num = (v: number, d = 1) => v.toFixed(d).replace('.', S('dec'));

/** Durée lisible : 4:32, 1:02:05. */
export function formatTime(s: number): string {
  const t = Math.round(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Couleur de la pente (même échelle que les cartes de parcours). */
const gradeColor = (g: number) => (g > 6 ? '#ef4444' : g > 3 ? '#f97316' : g > 1 ? '#facc15' : g < -2 ? '#60a5fa' : '#e5e7eb');

/** Point de l'itinéraire à la distance `d` (le plus proche échantillon). */
function pointAt(r: RouteData, d: number): { x: number; z: number; y: number } {
  const step = r.stepM ?? (r.points[1] ? r.points[1].d - r.points[0]!.d : 2);
  const i = Math.max(0, Math.min(r.points.length - 1, Math.round(d / (step || 1))));
  return r.points[i] as { x: number; z: number; y: number };
}

/** Ton meilleur temps (s) sur une montée ou un sprint : sorties normales et défis KOM. */
function myLocalBest(routeId: string, seg: RouteSegment): number | null {
  const a = readSegmentPr(routeId, seg.id);
  const b = seg.kind === 'kom' ? (readKomRecord(routeId, seg.id, { lenM: seg.endM - seg.startM })?.timeS ?? null) : null;
  return a !== null && b !== null ? Math.min(a, b) : (a ?? b);
}

/** Cadrage de la grande carte : points dessinés et passage monde → carte (unités du viewBox). */
function mapFrame(r: RouteData) {
  const step = Math.max(1, Math.floor(r.points.length / 900));
  const sel = r.points.filter((_, i) => i % step === 0 || i === r.points.length - 1);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of sel) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  const W = 640;
  const H = 420;
  const pad = 34;
  const k = Math.min((W - 2 * pad) / (maxX - minX || 1), (H - 2 * pad) / (maxZ - minZ || 1));
  const ox = (W - (maxX - minX) * k) / 2;
  const oz = (H - (maxZ - minZ) * k) / 2;
  const X = (x: number) => ox + (x - minX) * k;
  const Z = (z: number) => oz + (z - minZ) * k;
  return { sel, W, H, X, Z };
}

/**
 * Grande carte : tracé coloré selon la pente, montées surlignées et numérotées, villages, départ,
 * arrivée. `originM` : départ d'origine (distance sur ce parcours) quand le départ a été déplacé.
 */
function bigMap(r: RouteData, segs: RouteSegment[], opts: { movable: boolean; originM: number | null }): string {
  const { sel, W, H, X, Z } = mapFrame(r);
  let lines = '';
  for (let i = 1; i < sel.length; i++) {
    const a = sel[i - 1]!;
    const b = sel[i]!;
    const g = ((b.y - a.y) / Math.max(1, b.d - a.d)) * 100;
    lines += `<line x1="${X(a.x).toFixed(1)}" y1="${Z(a.z).toFixed(1)}" x2="${X(b.x).toFixed(1)}" y2="${Z(b.z).toFixed(1)}" stroke="${gradeColor(g)}"/>`;
  }
  // montées : tracé épais rouge sombre sous le tracé, numéro au sommet
  const climbs = segs
    .map((s, i) => {
      const pts = sel.filter((p) => p.d >= s.startM && p.d <= s.endM);
      if (pts.length < 2) return '';
      const top = pointAt(r, s.endM);
      return `<polyline class="rd-climb" points="${pts.map((p) => `${X(p.x).toFixed(1)},${Z(p.z).toFixed(1)}`).join(' ')}"/>
        <g class="rd-climb-tag" transform="translate(${X(top.x).toFixed(1)} ${Z(top.z).toFixed(1)})"><circle r="9"/><text y="3.8">${i + 1}</text></g>`;
    })
    .join('');
  // Noms sans chevauchement : un lieu trop près (à l'écran) d'un nom déjà posé n'est pas écrit.
  const placed: Array<[number, number]> = [];
  const villages = (r.landmarks ?? [])
    .map((l) => {
      const p = pointAt(r, l.d);
      const q: [number, number] = [X(p.x), Z(p.z)];
      if (placed.some(([x, z]) => Math.abs(x - q[0]) < 70 && Math.abs(z - q[1]) < 16)) return '';
      placed.push(q);
      return `<g class="rd-village" transform="translate(${X(p.x).toFixed(1)} ${Z(p.z).toFixed(1)})"><circle r="2.6"/><text x="5" y="-4">${esc(l.name)}</text></g>`;
    })
    .join('');
  const a = r.points[0]!;
  const b = r.points[r.points.length - 1]!;
  const same = Math.hypot(a.x - b.x, a.z - b.z) < 60;
  const o = opts.originM !== null ? pointAt(r, opts.originM) : null;
  return `<svg class="rd-map${opts.movable ? ' rd-map-movable' : ''}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <g class="rd-climbs">${climbs.replace(/<g class="rd-climb-tag"[\s\S]*?<\/g>/g, '')}</g>
    <g stroke-width="3.4" stroke-linecap="round">${lines}</g>
    <g class="rd-villages">${villages}</g>
    ${climbs.match(/<g class="rd-climb-tag"[\s\S]*?<\/g>/g)?.join('') ?? ''}
    ${same ? '' : `<g class="rd-end" transform="translate(${X(b.x).toFixed(1)} ${Z(b.z).toFixed(1)})"><circle r="8"/><text y="3.6">A</text></g>`}
    ${o ? `<g class="rd-origin" transform="translate(${X(o.x).toFixed(1)} ${Z(o.z).toFixed(1)})"><circle r="6.5"/><text y="3">D</text></g>` : ''}
    <g class="rd-start" transform="translate(${X(a.x).toFixed(1)} ${Z(a.z).toFixed(1)})"><circle r="8"/><text y="3.6">D</text></g>
  </svg>`;
}

/** Profil gradué : altitude, montées numérotées, sprints, repères kilométriques. */
function bigProfile(r: RouteData, segs: RouteSegment[]): string {
  const W = 1000;
  const H = 150;
  const top = 16;
  const bottom = 22;
  const step = Math.max(1, Math.floor(r.points.length / 700));
  const sel = r.points.filter((_, i) => i % step === 0 || i === r.points.length - 1);
  const ys = sel.map((p) => p.y);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const len = r.lengthM || 1;
  const px = (d: number) => (d / len) * W;
  const py = (y: number) => top + (1 - (y - lo) / (hi - lo || 1)) * (H - top - bottom);
  const area = `M0,${H - bottom} ${sel.map((p) => `L${px(p.d).toFixed(1)},${py(p.y).toFixed(1)}`).join(' ')} L${W},${H - bottom} Z`;
  const kmStep = len > 60000 ? 10 : len > 25000 ? 5 : len > 8000 ? 2 : 1;
  let ticks = '';
  for (let km = kmStep; km * 1000 < len; km += kmStep) ticks += `<line x1="${px(km * 1000).toFixed(1)}" y1="${H - bottom}" x2="${px(km * 1000).toFixed(1)}" y2="${H - bottom + 4}"/><text x="${px(km * 1000).toFixed(1)}" y="${H - 6}">${km}</text>`;
  const kom = segs.filter((s) => s.kind === 'kom');
  const marks = segs
    .map((s) => {
      const x0 = px(s.startM);
      const x1 = px(s.endM);
      const n = kom.indexOf(s);
      return `<rect class="rd-seg rd-seg-${s.kind}" x="${x0.toFixed(1)}" y="0" width="${Math.max(2, x1 - x0).toFixed(1)}" height="${H - bottom}"/>${n >= 0 ? `<text class="rd-seg-n" x="${((x0 + x1) / 2).toFixed(1)}" y="12">${n + 1}</text>` : ''}`;
    })
    .join('');
  return `<div class="rd-profile-box"><span class="rd-alt rd-alt-hi">${Math.round(hi)} m</span><span class="rd-alt rd-alt-lo">${Math.round(lo)} m</span>
    <svg class="rd-profile" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="rd-prof" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd23f" stop-opacity=".6"/><stop offset="1" stop-color="#ffd23f" stop-opacity=".05"/></linearGradient></defs>
      ${marks}
      <path d="${area}" fill="url(#rd-prof)" stroke="#ffd23f" stroke-width="1.4" vector-effect="non-scaling-stroke"/>
      <g class="rd-ticks">${ticks}</g>
    </svg></div>`;
}

/** Villages traversés : les 12 premiers, le reste dépliable. */
function placesList(list: Array<{ name: string; d: number }>): string {
  const item = (l: { name: string; d: number }) => `${esc(l.name)} <small>km ${num(l.d / 1000)}</small>`;
  const head = list.slice(0, 12).map(item).join(' · ');
  const rest = list.slice(12);
  return `<div class="rd-places">${head}${rest.length ? `<details><summary>+ ${rest.length} ${S('more')}</summary>${rest.map(item).join(' · ')}</details>` : ''}</div>`;
}

/**
 * Bandeau du départ sous la carte d'une boucle : comment le déplacer, ou où il est et le retour au
 * départ d'origine. `startM` : distance du départ choisi sur le tracé d'origine (0 = d'origine).
 */
function startBar(r: RouteData, startM: number): string {
  if (!(startM > 0)) return `<div class="rd-startbar"><span>${S('clickTheRouteOr')}</span></div>`;
  const gap = (d: number) => Math.min(d, r.lengthM - d);
  const near = r.landmarks?.slice().sort((a, b) => gap(a.d) - gap(b.d))[0];
  const at = near && gap(near.d) < 800 ? `${esc(near.name)} · ` : '';
  return `<div class="rd-startbar"><span>${S('start')} : <b>${at}km ${num(startM / 1000)}</b> ${S('afterTheOriginalStart')}</span><button class="mm-link" data-rd-start="0">↺ ${S('originalStart')}</button></div>`;
}

/**
 * Fiche complète (les temps du serveur arrivent ensuite, voir `loadRouteBoards`). `start` : boucle
 * dont le départ se déplace sur la carte ({@link bindStartPicker}) et départ choisi (m sur le tracé
 * d'origine, 0 = d'origine).
 */
export function routeDetailHtml(r: RouteData, name: string, opts: { loggedIn: boolean; start?: { movable: boolean; startM: number } }): string {
  // Un départ déplacé ne change ni la boucle ni ses montées : records et classements partagés.
  const rank = rankRouteId(r.id);
  const startM = opts.start?.startM ?? 0;
  const segs = [...r.segments].sort((a, b) => a.startM - b.startM);
  const kom = segs.filter((s) => s.kind === 'kom');
  const h = r.lengthM / 26000 + r.elevationGainM / 700;
  const eta = Math.floor(h) ? `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}` : `${Math.round(h * 60)} min`;
  const ghosts = [readGhostBest(rank), r.id === rank ? null : readGhostBest(r.id)].filter((g) => g !== null);
  const ghost = ghosts.sort((a, b) => a.lapTimeS - b.lapTimeS)[0] ?? null;
  // Tout l'historique (résumé en mémoire) : sorties sur ce parcours, départ déplacé compris.
  let count = 0;
  let lastRide: { startedAt: number; avgSpeedKmh: number | null; avgWatts: number | null } | null = null;
  for (const [id, v] of rideHistory.summary?.byRoute ?? []) {
    if (rankRouteId(id) !== rank) continue;
    count += v.count;
    if (!lastRide || v.last.startedAt > lastRide.startedAt) lastRide = v.last;
  }
  const last = lastRide ? { date: lastRide.startedAt, avgSpeedKmh: lastRide.avgSpeedKmh ?? 0, avgWatts: lastRide.avgWatts ?? 0 } : null;
  const done = loadProgress().routesDone.some((id) => rankRouteId(id) === rank);
  // Quatre chiffres clés en grands blocs ; altitude et nombre de montées sur une ligne dessous.
  const stat = (label: string, v: string, u = '') => `<div class="ab-tile ab-plain rd-fig"><span class="ab-detail">${label}</span><span class="ab-val"><b>${v}</b>${u ? `<small>${u}</small>` : ''}</span></div>`;
  const dateFmt = (d: number | string) => new Date(d).toLocaleDateString(S('locale'), { day: 'numeric', month: 'short', year: 'numeric' });
  const mine = [
    ghost ? `<li><span>${S('bestTimeOnThe')}</span><b>${formatTime(ghost.lapTimeS)}</b><small>${dateFmt(ghost.date)}</small></li>` : '',
    `<li><span>${S('ridesOnThisRoute')}</span><b>${count}${done && !count ? ' ✓' : ''}</b>${last ? `<small>${S('last')} ${dateFmt(last.date)} · ${num(last.avgSpeedKmh)} km/h · ${Math.round(last.avgWatts)} W</small>` : `<small>${done ? (S('routeAlreadyFinished')) : S('neverRidden')}</small>`}</li>`,
  ].join('');
  const rows = segs
    .map((s) => {
      const n = kom.indexOf(s);
      const best = myLocalBest(rank, s);
      return `<tr data-seg="${esc(s.id)}">
        <td class="rd-n">${s.kind === 'kom' ? `<i class="rd-badge">${n + 1}</i>` : '<i class="rd-badge rd-sprint">S</i>'}</td>
        <td><b>${esc(s.name)}</b><small>${s.kind === 'kom' ? (S('climb')) : 'Sprint'} · ${num((s.endM - s.startM) / 1000)} km${s.kind === 'kom' ? ` · ${num(s.avgGrade)} %` : ''} · km ${num(s.startM / 1000)}</small></td>
        <td class="rd-me" data-mine="${best ?? ''}">${best !== null ? `<b>${formatTime(best)}</b>` : `<span class="rd-none">—</span>`}</td>
        <td class="rd-friends">${opts.loggedIn ? '<span class="rd-load">…</span>' : `<span class="rd-none">${S('signIn')}</span>`}</td>
        <td class="rd-top"><span class="rd-load">…</span></td>
        <td>${s.kind === 'kom' ? `<button class="rd-defi" data-rd-kom="${esc(s.id)}" title="${S('challengeBeatYourRecord')}">${S('challenge')}</button>` : ''}</td>
      </tr>`;
    })
    .join('');
  return `<div class="rd">
    <div class="rd-top-grid">
      <div class="rd-map-box">
        ${bigMap(r, segs, { movable: !!opts.start?.movable, originM: startM > 0 ? r.lengthM - startM : null })}
        ${opts.start?.movable ? startBar(r, startM) : ''}
      </div>
      <div class="rd-side">
        <div class="rd-stats">
          ${stat('Distance', num(r.lengthM / 1000), 'km')}
          ${stat(S('climbing'), String(Math.round(r.elevationGainM)), 'm')}
          ${stat(S('steepest'), r.maxGradePct !== undefined ? String(Math.round(r.maxGradePct)) : '—', '%')}
          ${stat(S('estimatedTime'), eta)}
        </div>
        <p class="rd-minor">${r.minElevationM !== undefined && r.maxElevationM !== undefined ? `<span>${fill(S('altitudeRange'), { a: Math.round(r.minElevationM), b: Math.round(r.maxElevationM) })}</span>` : ''}<span>${kom.length > 1 ? (S('climbs')) : S('climb')} <b>${kom.length}</b></span></p>
        <h3 class="ab-section">${S('yourRecords')}</h3>
        <ul class="rd-mine">${mine}</ul>
        <h3 class="ab-section">${S('wholeRoute')}</h3>
        <div class="rd-route-board">
          <div><span>${S('yourFriends')}</span><div class="rd-rb-friends">${opts.loggedIn ? '<span class="rd-load">…</span>' : `<span class="rd-none">${S('signInToSee')}</span>`}</div></div>
          <div><span>${S('fastest')}</span><div class="rd-rb-top"><span class="rd-load">…</span></div></div>
        </div>
        ${r.landmarks?.length ? `<h3 class="ab-section">${S('villagesOnTheWay')}</h3>${placesList(r.landmarks)}` : ''}
        <button class="rd-go ab-btn ab-go" data-rd="ride">${S('rideThisRoute')}</button>
      </div>
    </div>
    ${bigProfile(r, segs)}
    ${
      segs.length
        ? `<h3 class="ab-section">${S('timedClimbsAndSprints')}</h3>
      ${periodSwitchHtml()}
      <table class="rd-table"><thead><tr><th></th><th>${S('segment')}</th><th>${S('yourBest')}</th><th>${S('yourFriends')}</th><th>${S('fastest')}</th><th></th></tr></thead><tbody>${rows}</tbody></table>
      <p class="mm-hint">${S('timesCountWhenYou')}</p>`
        : `<p class="mm-hint">${S('noTimedClimbOr')}</p>`
    }
  </div>`;
}

interface Board {
  rank: number;
  name: string;
  bestMs: number;
  efforts: number;
  me?: boolean;
}

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${apiBase()}${path}`, { credentials: 'include' });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/**
 * Temps du serveur pour le parcours entier et chaque segment de la fiche : ton record (sorties de groupe), tes amis
 * (3 meilleurs) et le meilleur temps de tous. Remplit le tableau sur place ; hors ligne, les
 * cases indiquent « hors ligne ».
 */
export async function loadRouteBoards(root: ParentNode, route: RouteData, loggedIn: boolean): Promise<void> {
  const enc = encodeURIComponent;
  const r = { id: rankRouteId(route.id), segments: route.segments };
  // Parcours entier : amis (3 meilleurs, toi compris) et meilleur temps de tous.
  void Promise.all([
    getJson<Board[]>(`/routes/${enc(r.id)}/leaderboard?limit=1`),
    loggedIn ? getJson<Board[]>(`/routes/${enc(r.id)}/leaderboard?scope=friends&limit=4`) : Promise.resolve(null),
  ]).then(([all, friends]) => {
    const top = root.querySelector<HTMLElement>('.rd-rb-top');
    const t0 = all?.[0];
    if (top) top.innerHTML = all === null ? `<span class="rd-none">${S('offline')}</span>` : t0 ? `<b>${formatTime(t0.bestMs / 1000)}</b> ${esc(t0.name)}` : `<span class="rd-none">${S('nobodyYet')}</span>`;
    const fc = root.querySelector<HTMLElement>('.rd-rb-friends');
    if (!fc || !loggedIn) return;
    fc.innerHTML =
      friends === null
        ? `<span class="rd-none">${S('offline')}</span>`
        : friends.some((x) => !x.me)
          ? `<ol>${friends.slice(0, 4).map((x) => `<li class="${x.me ? 'rd-is-me' : ''}"><b>${formatTime(x.bestMs / 1000)}</b> ${x.me ? (S('you')) : esc(x.name)}</li>`).join('')}</ol>`
          : `<span class="rd-none">${S('noFriendHasRidden')}</span>`;
  });
  const mineSrv = loggedIn ? await getJson<Array<{ segmentId: string; bestMs: number }>>(`/me/segments?routeId=${enc(r.id)}`) : null;
  // Ton record : le meilleur entre cet appareil et le serveur (toujours « depuis toujours »).
  for (const s of r.segments) {
    const me = root.querySelector<HTMLElement>(`tr[data-seg="${CSS.escape(s.id)}"] .rd-me`);
    const srv = mineSrv?.find((m) => m.segmentId === s.id)?.bestMs;
    const local = Number(me?.dataset.mine || NaN);
    if (me && srv !== undefined && !(local <= srv / 1000)) me.innerHTML = `<b>${formatTime(srv / 1000)}</b>`;
  }
  // Bascule « Cette semaine / Depuis toujours » : recharge les colonnes amis et meilleur temps.
  const sw = root.querySelector<HTMLElement>('.rd-period');
  if (sw)
    sw.onclick = (e) => {
      const p = (e.target as HTMLElement).closest<HTMLElement>('[data-rd-period]')?.dataset.rdPeriod;
      if ((p !== 'week' && p !== 'all') || p === segPeriod) return;
      segPeriod = p;
      sw.querySelectorAll<HTMLElement>('[data-rd-period]').forEach((b) => {
        b.classList.toggle('on', b.dataset.rdPeriod === p);
        b.setAttribute('aria-pressed', String(b.dataset.rdPeriod === p));
      });
      void loadSegmentBoards(root, r, loggedIn);
    };
  await loadSegmentBoards(root, r, loggedIn);
}

/** Période des classements de segments de la fiche (gardée d'une fiche à l'autre). */
let segPeriod: 'week' | 'all' = 'all';

/** Bascule « Cette semaine / Depuis toujours » au-dessus du tableau des segments. */
function periodSwitchHtml(): string {
  const b = (p: 'week' | 'all', label: string) => `<button type="button" class="${segPeriod === p ? 'on' : ''}" data-rd-period="${p}" aria-pressed="${segPeriod === p}">${label}</button>`;
  return `<div class="mm-seg rd-period" title="${S('weekStartsMonday')}">${b('week', S('thisWeek'))}${b('all', S('allTime'))}</div>`;
}

/** Colonnes « Tes amis » et « Meilleur temps » de chaque segment, pour la période choisie. */
async function loadSegmentBoards(root: ParentNode, r: { id: string; segments: RouteSegment[] }, loggedIn: boolean): Promise<void> {
  const enc = encodeURIComponent;
  const period = segPeriod;
  const q = period === 'week' ? '&period=week' : '';
  await Promise.all(
    r.segments.map(async (s) => {
      const row = root.querySelector<HTMLElement>(`tr[data-seg="${CSS.escape(s.id)}"]`);
      if (!row) return;
      const top = row.querySelector<HTMLElement>('.rd-top');
      const fc = loggedIn ? row.querySelector<HTMLElement>('.rd-friends') : null;
      for (const c of [top, fc]) if (c) c.innerHTML = '<span class="rd-load">…</span>';
      const [all, friends] = await Promise.all([
        getJson<Board[]>(`/segments/${enc(r.id)}/${enc(s.id)}/leaderboard?limit=1${q}`),
        loggedIn ? getJson<Board[]>(`/segments/${enc(r.id)}/${enc(s.id)}/leaderboard?scope=friends&limit=6${q}`) : Promise.resolve(null),
      ]);
      // Réponse d'une période abandonnée entre-temps : ignorée.
      if (period !== segPeriod) return;
      const t0 = all?.[0];
      const nobody = period === 'week' ? S('nobodyThisWeek') : S('nobodyYet');
      if (top) top.innerHTML = all === null ? `<span class="rd-none">${S('offline')}</span>` : t0 ? `<b>${formatTime(t0.bestMs / 1000)}</b><small>${esc(t0.name)}</small>` : `<span class="rd-none">${nobody}</span>`;
      if (!fc) return;
      const others = (friends ?? []).filter((f) => !f.me).slice(0, 3);
      fc.innerHTML =
        friends === null
          ? `<span class="rd-none">${S('offline')}</span>`
          : others.length
            ? `<ol>${others.map((f) => `<li><b>${formatTime(f.bestMs / 1000)}</b> ${esc(f.name)}</li>`).join('')}</ol>`
            : `<span class="rd-none">${period === 'week' ? nobody : S('noTimesYet')}</span>`;
    }),
  );
}

/** Au-delà (unités de la carte), un clic loin du tracé ne déplace pas le départ. */
const PICK_RADIUS = 30;

/**
 * Départ choisi sur la grande carte d'une boucle : un clic sur le tracé (ou le marqueur « D »
 * glissé) le cale sur le point le plus proche ; `onPick` reçoit sa distance sur ce parcours.
 */
export function bindStartPicker(root: ParentNode, r: RouteData, onPick: (d: number) => void): void {
  const svg = root.querySelector<SVGSVGElement>('svg.rd-map-movable');
  const marker = svg?.querySelector<SVGGElement>('.rd-start');
  if (!svg || !marker) return;
  const { X, Z } = mapFrame(r);
  const proj = r.points.map((p) => [X(p.x), Z(p.z)] as const);
  /** Point du tracé le plus proche du pointeur (indice, écart en unités de la carte). */
  const nearest = (e: PointerEvent): { i: number; dist: number } | null => {
    const m = svg.getScreenCTM();
    if (!m) return null;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    let i = 0;
    let best = Infinity;
    proj.forEach(([x, z], j) => {
      const d2 = (x - q.x) ** 2 + (z - q.y) ** 2;
      if (d2 < best) [best, i] = [d2, j];
    });
    return { i, dist: Math.sqrt(best) };
  };
  const moveMarker = (i: number) => {
    const [x, z] = proj[i] as readonly [number, number];
    marker.setAttribute('transform', `translate(${x.toFixed(1)} ${z.toFixed(1)})`);
  };
  let drag: number | null = null;
  svg.addEventListener('pointerdown', (e) => {
    const hit = nearest(e);
    const onMarker = (e.target as Element).closest('.rd-start') !== null;
    if (!hit || (!onMarker && hit.dist > PICK_RADIUS)) return;
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    svg.classList.add('rd-dragging');
    drag = onMarker ? 0 : hit.i;
    moveMarker(drag);
  });
  svg.addEventListener('pointermove', (e) => {
    if (drag === null) return;
    const hit = nearest(e);
    if (!hit) return;
    drag = hit.i;
    moveMarker(drag);
  });
  const end = (e: PointerEvent, keep: boolean) => {
    if (drag === null) return;
    const i = drag;
    drag = null;
    svg.classList.remove('rd-dragging');
    if (svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
    if (!keep || i === 0) moveMarker(0);
    else onPick((r.points[i] as { d: number }).d);
  };
  svg.addEventListener('pointerup', (e) => end(e, true));
  svg.addEventListener('pointercancel', (e) => end(e, false));
}
