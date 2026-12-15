/**
 * Page « Choisis ta séance » : sous deux rangées d'outils (familles ; recherche, durée, tri), une grille de cartes à
 * gauche et la fiche de la séance regardée à droite.
 * - Carte : durée en grand, pastilles (famille, zones dures travaillées), étoile, graphique de puissance en barres
 *   colorées par zone sur la silhouette du profil avec la ligne FTP, puis nom, TSS et IF. Un clic montre la fiche, un
 *   double clic choisit la séance.
 * - Fiche : grand graphique, durée / TSS / IF, déroulé regroupé (« 3 × 12 min · 90 % FTP », récupération en dessous,
 *   watts à la FTP du joueur) ; en pied, l'intensité des cibles (80–120 %) et le bouton jaune « Choisir cette séance ».
 */
import type { LibraryWorkout, WorkoutStep, WorkoutType } from '@allezrobert/physics';
import { strings, tx, txAll } from '../i18n/index.ts';
import './blocks.css';
import './workoutStudio.css';

const S = strings(
  {
    nWorkouts: '{n} séances',
    oneWorkout: '{n} séance',
    unfav: 'Retirer des favoris',
    fav: 'Ajouter aux favoris',
    all: 'Toutes',
    mine: 'Mes séances',
    noWorkoutMatchesChange: 'Aucune séance ne correspond. Change la durée ou la recherche.',
    showAll: 'Tout afficher',
    starWorkoutsToFind: 'Ajoute des séances à tes favoris avec l’étoile ☆ ; les séances importées (.zwo, .erg, .mrc) sont gardées ici.',
    pickAWorkoutFrom: 'Choisis une séance dans la liste.',
    duration: 'Durée',
    decimal: ',',
    avgPower: 'Puissance moy.',
    intensity: 'Intensité des cibles',
    lowerIntensity: 'Baisser l’intensité',
    raiseIntensity: 'Augmenter l’intensité',
    backTo100: 'Revenir à 100 %',
    allWorkoutTargetsFor: 'Toutes les cibles de la séance, pour cette sortie et les suivantes.',
    timeInZone: 'Temps par zone',
    chosen: '✓ Séance choisie',
    chooseThisWorkout: 'Choisir cette séance',
    family: 'Famille',
    length: 'Durée',
    name: 'Nom',
    searchWorkouts: 'Rechercher une séance…',
    sortBy: 'Trier par',
    allOut: 'à fond',
    steps: 'Déroulé',
    families: 'Familles de séances',
    chosenShort: '✓ Choisie',
    recoveryAt: 'récupération {d} à {p}',
    warmup: 'Échauffement',
    cooldown: 'Retour au calme',
  },
  {
    nWorkouts: '{n} workouts',
    oneWorkout: '{n} workout',
    unfav: 'Remove from favourites',
    fav: 'Add to favourites',
    all: 'All',
    mine: 'Mine',
    noWorkoutMatchesChange: 'No workout matches. Change the length or the search.',
    showAll: 'Show all',
    starWorkoutsToFind: 'Star ☆ workouts to find them here; imported ones (.zwo, .erg, .mrc) are kept here too.',
    pickAWorkoutFrom: 'Pick a workout from the list.',
    duration: 'Duration',
    decimal: '.',
    avgPower: 'Avg power',
    intensity: 'Target intensity',
    lowerIntensity: 'Lower intensity',
    raiseIntensity: 'Raise intensity',
    backTo100: 'Back to 100%',
    allWorkoutTargetsFor: 'All workout targets, for this ride and the next ones.',
    timeInZone: 'Time in zone',
    chosen: '✓ Chosen',
    chooseThisWorkout: 'Choose this workout',
    family: 'Family',
    length: 'Duration',
    name: 'Name',
    searchWorkouts: 'Search workouts…',
    sortBy: 'Sort by',
    allOut: 'all out',
    steps: 'Structure',
    families: 'Workout families',
    chosenShort: '✓ Chosen',
    recoveryAt: 'recovery {d} at {p}',
    warmup: 'Warm-up',
    cooldown: 'Cool-down',
  },
);


/** Filtre de durée (en minutes arrondies) : tout, ≤ 30, 31–45, 46–60, 61–90, plus de 90. */
export type WorkoutDurFilter = '' | 'le30' | '30-45' | '45-60' | '60-90' | 'gt90';
/** Ordre de la liste : par famille (de la plus facile à la plus dure), durée, TSS ou nom. */
export type WorkoutSort = 'type' | 'dur' | 'tss' | 'name';

export const WORKOUT_DUR_FILTERS: ReadonlyArray<{ id: WorkoutDurFilter; fr: string; en: string }> = [
  { id: '', fr: 'Toutes durées', en: 'Any length' },
  { id: 'le30', fr: '≤ 30 min', en: '≤ 30 min' },
  { id: '30-45', fr: '30–45 min', en: '30–45 min' },
  { id: '45-60', fr: '45–60 min', en: '45–60 min' },
  { id: '60-90', fr: '1 h – 1 h 30', en: '1 h – 1 h 30' },
  { id: 'gt90', fr: '> 1 h 30', en: '> 1 h 30' },
];

export interface StudioCtx {
  fr: boolean;
  filter: WorkoutType | 'mine' | '';
  types: readonly WorkoutType[];
  library: readonly LibraryWorkout[];
  /** Séances importées ou enregistrées (déjà au format de la bibliothèque, identifiant « mine:… »). */
  mine: readonly LibraryWorkout[];
  favs: ReadonlySet<string>;
  /** Séance actuellement choisie pour la sortie, et séance regardée dans la fiche. */
  current: string | undefined;
  selected: string | undefined;
  ftp: number;
  typeColors: Record<WorkoutType, string>;
  typeLabels: Record<WorkoutType, { fr: string; en: string }>;
  zoneColor: (ftpFraction: number) => string;
  /** Recherche (nom, description, famille), filtre de durée et ordre de la liste. */
  query: string;
  dur: WorkoutDurFilter;
  sort: WorkoutSort;
  /** Intensité réglée (1 = 100 %) : multiplie les cibles affichées et celles de la sortie. */
  intensity: number;
}

/** Texte comparable : minuscules, sans accents ni espaces superflus. */
export function normalizeSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** La durée (s) tombe-t-elle dans le filtre ? Les bornes sont en minutes arrondies, la borne haute incluse. */
export function durationMatches(totalS: number, f: WorkoutDurFilter): boolean {
  const m = Math.round(totalS / 60);
  switch (f) {
    case 'le30':
      return m <= 30;
    case '30-45':
      return m > 30 && m <= 45;
    case '45-60':
      return m > 45 && m <= 60;
    case '60-90':
      return m > 60 && m <= 90;
    case 'gt90':
      return m > 90;
    default:
      return true;
  }
}

/** Durée totale (s), TSS, IF et puissance moyenne (fraction de FTP) d'une séance, à l'intensité donnée. */
export function workoutStats(w: LibraryWorkout, intensity = 1): { total: number; tss: number; ifv: number; avg: number } {
  const p = profileOf(w, () => 0, intensity);
  return { total: p.total, tss: p.tss, ifv: p.ifv, avg: p.avg };
}

/**
 * Séances visibles : famille ou « mes séances », recherche et durée, puis tri. Le tri « famille » garde l'ordre de la
 * bibliothèque (les sections sont faites à l'affichage) ; les autres trient la liste entière.
 */
export function visibleWorkouts(
  ctx: Pick<StudioCtx, 'filter' | 'library' | 'mine' | 'favs' | 'query' | 'dur' | 'sort' | 'typeLabels' | 'types'>,
): LibraryWorkout[] {
  const base =
    ctx.filter === 'mine'
      ? [...ctx.library.filter((w) => ctx.favs.has(w.id)), ...ctx.mine]
      : ctx.filter
        ? ctx.library.filter((w) => w.type === ctx.filter)
        : [...ctx.library];
  const q = normalizeSearch(ctx.query);
  const words = q ? q.split(' ') : [];
  const stats = new Map(base.map((w) => [w.id, workoutStats(w)]));
  const out = base.filter((w) => {
    if (!durationMatches(stats.get(w.id)!.total, ctx.dur)) return false;
    if (!words.length) return true;
    const hay = normalizeSearch(`${w.name.fr} ${w.name.en} ${w.description.fr} ${w.description.en} ${ctx.typeLabels[w.type].fr} ${ctx.typeLabels[w.type].en}`);
    return words.every((x) => hay.includes(x));
  });
  if (ctx.sort === 'dur') out.sort((a, b) => stats.get(a.id)!.total - stats.get(b.id)!.total || a.name.fr.localeCompare(b.name.fr, 'fr'));
  else if (ctx.sort === 'tss') out.sort((a, b) => stats.get(b.id)!.tss - stats.get(a.id)!.tss || a.name.fr.localeCompare(b.name.fr, 'fr'));
  else if (ctx.sort === 'name') out.sort((a, b) => a.name.fr.localeCompare(b.name.fr, 'fr', { numeric: true }));
  else if (!ctx.filter || ctx.filter === 'mine') {
    const rank = (t: WorkoutType) => ctx.types.indexOf(t);
    out.sort((a, b) => rank(a.type) - rank(b.type));
  }
  return out;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const dur = (s: number) => {
  const min = Math.round(s / 60);
  return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`;
};
/** Effort « à fond » : dessiné et compté à 150 % de FTP, faute de cible (l'intensité ne le change pas). */
const powerOf = (st: WorkoutStep, p: number, k = 1) => (st.mode === 'max' ? 1.5 : p * k);

interface Profile {
  steps: WorkoutStep[];
  total: number;
  tss: number;
  ifv: number;
  avg: number;
  zones: number[];
}

/** Cache des étapes construites (la liste est redessinée à chaque frappe de la recherche). */
const builtSteps = new WeakMap<LibraryWorkout, WorkoutStep[]>();
function stepsOf(w: LibraryWorkout): WorkoutStep[] {
  let s = builtSteps.get(w);
  if (!s) {
    s = w.build().steps;
    builtSteps.set(w, s);
  }
  return s;
}

function profileOf(w: LibraryWorkout, zoneIndex: (f: number) => number, k = 1): Profile {
  const steps = stepsOf(w);
  const total = steps.reduce((a, st) => a + st.durationS, 0) || 1;
  let p4 = 0;
  let sum = 0;
  const zones = new Array(7).fill(0) as number[];
  for (const st of steps) {
    const mid = (powerOf(st, st.powerStart, k) + powerOf(st, st.powerEnd, k)) / 2;
    p4 += mid ** 4 * st.durationS;
    sum += mid * st.durationS;
    const zi = zoneIndex(mid);
    zones[zi] = (zones[zi] ?? 0) + st.durationS;
  }
  const ifv = (p4 / total) ** 0.25;
  return { steps, total, ifv, tss: Math.round((total / 3600) * ifv * ifv * 100), avg: sum / total, zones };
}

/** Puissance la plus haute de la séance (fraction de FTP), à l'intensité donnée. */
function peakOf(steps: WorkoutStep[], k = 1): number {
  return steps.reduce((m, st) => Math.max(m, powerOf(st, st.powerStart, k), powerOf(st, st.powerEnd, k)), 0);
}

/** Couleurs des zones dans l'ordre Z1 → Z7. */
const ZONE_ORDER = ['#c3cbd5', '#3b82f6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7'];
const ZONE_LABELS = {
  fr: ['Récup', 'Endurance', 'Tempo', 'Seuil', 'VO2max', 'Anaérobie', 'Sprint'],
  en: ['Recovery', 'Endurance', 'Tempo', 'Threshold', 'VO2max', 'Anaerobic', 'Sprint'],
} as const;
/** Pixels pour 100 % de FTP dans le graphique d'une carte : les barres ont la même échelle d'une carte à l'autre. */
const CARD_PX_PER_FTP = 76;
const CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

/** Étape « de repos » dans le graphique (dessinée en gris) : échauffement, retour au calme, récupération, roue libre. */
const isEasy = (st: WorkoutStep) => st.kind === 'intervalOff' || st.kind === 'warmup' || st.kind === 'cooldown' || st.kind === 'freeRide';

/** Durée d'une étape : « 30 s », « 1 min 30 », « 12 min », « 1 h 05 ». */
function stepDur(s: number): string {
  const r = Math.round(s);
  if (r < 60) return `${r} s`;
  if (r < 600 && r % 60) return `${Math.floor(r / 60)} min ${String(r % 60).padStart(2, '0')}`;
  return dur(r);
}

/**
 * Graphique de puissance en barres arrondies sur la silhouette du profil, avec la ligne FTP. Échelle propre à la séance
 * (la barre la plus haute touche presque le haut). Avec `pxPerFtp` (cartes), la hauteur suit cette échelle : une séance
 * douce donne une carte plus courte, et les barres gardent la même taille d'une carte à l'autre.
 */
function plotHtml(steps: WorkoutStep[], total: number, k: number, zoneColor: (f: number) => string, pxPerFtp?: number): string {
  const pmax = Math.max(1.12, peakOf(steps, k) * 1.06);
  const ch = Math.max(30, total / 26);
  const bars: string[] = [];
  const sil: string[] = ['0,100'];
  const sy = (p: number) => (100 - Math.min(100, (p / pmax) * 100 + 6)).toFixed(1);
  let t = 0;
  for (const st of steps) {
    const a = powerOf(st, st.powerStart, k);
    const b = powerOf(st, st.powerEnd, k);
    const n = Math.max(1, Math.min(40, Math.round(st.durationS / ch)));
    const easy = isEasy(st);
    for (let i = 0; i < n; i++) {
      const p = a + (b - a) * ((i + 0.5) / n);
      bars.push(`<i class="ws-bar${easy ? ' rest' : ''}" style="flex:${Math.max(1, Math.round(st.durationS / n))};height:${((Math.min(p, pmax) / pmax) * 100).toFixed(1)}%;--c:${zoneColor(p)}"></i>`);
    }
    sil.push(`${((t / total) * 100).toFixed(2)},${sy(a)}`, `${(((t + st.durationS) / total) * 100).toFixed(2)},${sy(b)}`);
    t += st.durationS;
  }
  sil.push('100,100');
  const h = pxPerFtp ? ` style="height:${Math.round(pmax * pxPerFtp)}px"` : '';
  return `<div class="ws-plot"${h} aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="${sil.join(' ')}"/></svg><span class="ws-bars">${bars.join('')}</span><i class="ws-ftp" style="bottom:${((1 / pmax) * 100).toFixed(1)}%"><span>FTP</span></i></div>`;
}

/**
 * Pastilles d'une séance : la famille (quand la liste mélange les familles), puis jusqu'à deux zones plus dures
 * travaillées pendant la séance (ex. une séance d'endurance avec des accélérations VO2max).
 */
function pillsHtml(w: LibraryWorkout, p: Profile, ctx: StudioCtx, zoneIndex: (f: number) => number, withFamily: boolean): string {
  const lang = ctx.fr ? 'fr' : 'en';
  const famColor = ctx.typeColors[w.type];
  const famLabel = tx(ctx.typeLabels[w.type][lang]);
  const zones = new Set<number>();
  for (const st of p.steps) if (!isEasy(st)) zones.add(zoneIndex((powerOf(st, st.powerStart, ctx.intensity) + powerOf(st, st.powerEnd, ctx.intensity)) / 2));
  const extra = w.type === 'sweetspot' ? [] : [...zones].filter((z) => z >= 2 && ZONE_ORDER[z] !== famColor && txAll(ZONE_LABELS[lang])[z] !== famLabel).slice(0, 2);
  return [
    withFamily ? `<span class="ws-pill" style="--c:${famColor}">${esc(famLabel)}</span>` : '',
    ...extra.map((z) => `<span class="ws-pill" style="--c:${ZONE_ORDER[z]}">${txAll(ZONE_LABELS[lang])[z]}</span>`),
  ].join('');
}

/**
 * Déroulé lisible : un effort suivi de sa récupération, répété, devient « 3 × 12 min · 90 % FTP » avec « récupération
 * 4 min à 55 % » en dessous ; les paliers identiques qui se suivent sont réunis ; l'échauffement et le retour au calme
 * sont nommés. À droite, les watts à la FTP du joueur.
 */
function stepRows(p: Profile, ctx: StudioCtx): string {
  const k = ctx.intensity;
  const s = p.steps;
  const same = (a: WorkoutStep | undefined, b: WorkoutStep | undefined) =>
    !!a && !!b && a.kind === b.kind && a.durationS === b.durationS && a.powerStart === b.powerStart && a.powerEnd === b.powerEnd && a.mode === b.mode;
  const range = (st: WorkoutStep, f: (x: number) => string) => {
    const a = powerOf(st, st.powerStart, k);
    const b = powerOf(st, st.powerEnd, k);
    return a === b ? f(a) : `${f(a)} → ${f(b)}`;
  };
  const pct = (x: number) => `${Math.round(x * 100)} %`;
  const watts = (x: number) => `${Math.round(x * ctx.ftp)} W`;
  const what = (st: WorkoutStep) => (st.mode === 'max' ? S('allOut') : `${range(st, pct)} FTP`);
  const color = (st: WorkoutStep) => ctx.zoneColor((powerOf(st, st.powerStart, k) + powerOf(st, st.powerEnd, k)) / 2);
  const row = (st: WorkoutStep, n: number, sub: string) =>
    `<li style="--c:${color(st)}"><i></i><span><b>${n > 1 ? `${n} × ` : ''}${stepDur(st.durationS)}</b> · ${what(st)}${sub ? `<small>${sub}</small>` : ''}</span><em>${st.mode === 'max' ? '' : range(st, watts)}</em></li>`;
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    const a = s[i]!;
    const b = s[i + 1];
    if (a.kind === 'intervalOn' && b?.kind === 'intervalOff') {
      let n = 1;
      while (same(s[i + 2 * n], a) && same(s[i + 2 * n + 1], b)) n++;
      out.push(row(a, n, S('recoveryAt').replace('{d}', stepDur(b.durationS)).replace('{p}', range(b, pct))));
      i += 2 * n;
      continue;
    }
    let n = 1;
    while (same(s[i + n], a)) n++;
    out.push(row(a, n, a.kind === 'warmup' ? S('warmup') : a.kind === 'cooldown' ? S('cooldown') : ''));
    i += n;
  }
  return out.join('');
}

export function workoutStudioHtml(ctx: StudioCtx): string {
  const { fr, filter } = ctx;
  const lang = fr ? 'fr' : 'en';
  const zoneIndex = (f: number) => Math.max(0, ZONE_ORDER.indexOf(ctx.zoneColor(f)));
  const k = ctx.intensity;
  const visible = visibleWorkouts(ctx);
  const narrowed = !!(normalizeSearch(ctx.query) || ctx.dur);
  const count = (f: WorkoutType | 'mine' | '') => (f === '' ? ctx.library.length : f === 'mine' ? ctx.favs.size + ctx.mine.length : ctx.library.filter((w) => w.type === f).length);

  // Familles, de la plus facile à la plus dure : une pastille de couleur et le nombre de séances.
  const chip = (f: WorkoutType | 'mine' | '', label: string, color: string) =>
    `<button type="button" class="ws-chip${f === filter ? ' on' : ''}" data-wkfilter="${f}" aria-pressed="${f === filter}" style="--c:${color}">${f === 'mine' ? '<span aria-hidden="true">★</span>' : '<i></i>'}${esc(label)}<small>${count(f)}</small></button>`;
  const chips = chip('', S('all'), '#ffd23f') + ctx.types.map((t) => chip(t, tx(ctx.typeLabels[t][lang]), ctx.typeColors[t])).join('') + chip('mine', S('mine'), '#ffd23f');

  const grouped = !filter && ctx.sort === 'type';
  // La pastille de famille n'apparaît que si la liste mélange les familles sans les ranger par section.
  const showFam = !grouped && (filter === '' || filter === 'mine');
  const all = [...ctx.library, ...ctx.mine];
  const selected = all.find((w) => w.id === ctx.selected) ?? all.find((w) => w.id === ctx.current) ?? visible[0];

  // Carte : durée, pastilles et étoile ; graphique de puissance ; nom, TSS et IF en pied. Clic = fiche, double clic = choisir.
  const card = (w: LibraryWorkout) => {
    const p = profileOf(w, zoneIndex, k);
    const fav = ctx.favs.has(w.id);
    const cur = w.id === ctx.current;
    return `<div class="ws-card${selected?.id === w.id ? ' is-on' : ''}" role="button" tabindex="0" data-wksel="${esc(w.id)}" style="--wk:${ctx.typeColors[w.type]}">
      <div class="ws-card-top"><span class="ws-dur">${CLOCK}${dur(p.total)}</span><span class="ws-pills">${cur ? `<span class="ws-chosen">${S('chosenShort')}</span>` : ''}${pillsHtml(w, p, ctx, zoneIndex, showFam)}</span><span class="ws-star${fav ? ' on' : ''}" data-fav="${esc(w.id)}" role="button" tabindex="0" aria-pressed="${fav}" title="${S(fav ? 'unfav' : 'fav')}">${fav ? '★' : '☆'}</span></div>
      ${plotHtml(p.steps, p.total, k, ctx.zoneColor, CARD_PX_PER_FTP)}
      <div class="ws-card-foot"><b>${esc(tx(w.name[lang]))}</b><span class="ws-stat"><small>TSS</small>${p.tss}</span><span class="ws-stat"><small>IF</small>${p.ifv.toFixed(2).replace('.', S('decimal'))}</span></div>
    </div>`;
  };
  const empty = narrowed
    ? `<p class="ws-empty">${S('noWorkoutMatchesChange')} <button class="mm-link" data-wkreset>${S('showAll')}</button></p>`
    : `<p class="ws-empty">${S('starWorkoutsToFind')}</p>`;
  const grid = !visible.length
    ? empty
    : !grouped
      ? visible.map(card).join('')
      : ctx.types
          .map((t) => {
            const items = visible.filter((w) => w.type === t);
            return items.length ? `<h4 class="ws-sec" style="--c:${ctx.typeColors[t]}"><i></i>${tx(ctx.typeLabels[t][lang])}<small>${items.length}</small></h4>${items.map(card).join('')}` : '';
          })
          .join('');

  const durs = WORKOUT_DUR_FILTERS.map((d) => `<button type="button" class="ws-seg${d.id === ctx.dur ? ' on' : ''}" data-wkdur="${d.id}" aria-pressed="${d.id === ctx.dur}">${tx(d[lang])}</button>`).join('');
  const tools = `<div class="ws-tools">
      <div class="ws-tools-row ws-chips" role="group" aria-label="${S('families')}">${chips}</div>
      <div class="ws-tools-row">
        <label class="ws-search"><span aria-hidden="true">⌕</span><input type="search" id="ws-q" value="${esc(ctx.query)}" placeholder="${S('searchWorkouts')}" autocomplete="off" spellcheck="false" /></label>
        <div class="ws-segs" role="group" aria-label="${S('length')}">${durs}</div>
        <span class="ws-sp"></span>
        <span class="ws-count">${S(visible.length > 1 ? 'nWorkouts' : 'oneWorkout').replace('{n}', String(visible.length))}</span>
      </div>
    </div>`;

  return `${tools}
    <div class="ws-body">
      <div class="ws-grid">${grid}</div>
      <section class="ws-detail"${selected ? ` style="--wk:${ctx.typeColors[selected.type]}"` : ''}>${detailFiche(selected, ctx, zoneIndex)}</section>
    </div>`;
}

/**
 * Fiche de la séance regardée : pastilles, nom, description, grand graphique de puissance, trois chiffres (durée, TSS,
 * IF) et le déroulé, qui défilent ; en pied, fixes, l'intensité des cibles (80–120 %) et l'unique bouton jaune.
 */
function detailFiche(w: LibraryWorkout | undefined, ctx: StudioCtx, zoneIndex: (f: number) => number): string {
  if (!w) return `<p class="ws-empty">${S('pickAWorkoutFrom')}</p>`;
  const lang = ctx.fr ? 'fr' : 'en';
  const k = ctx.intensity;
  const p = profileOf(w, zoneIndex, k);
  const isCur = w.id === ctx.current;
  const changed = Math.abs(k - 1) > 1e-6;
  return `<div class="ws-fiche-scroll">
      <div class="ws-fiche-head">
        <span class="ws-pills">${pillsHtml(w, p, ctx, zoneIndex, true)}</span>
        <h3 class="ws-fiche-title">${esc(tx(w.name[lang]))}</h3>
        <p class="ws-fiche-desc">${esc(tx(w.description[lang]))}</p>
      </div>
      ${plotHtml(p.steps, p.total, k, ctx.zoneColor)}
      <div class="ws-vals">
        <div><b>${dur(p.total)}</b><small>${S('duration')}</small></div>
        <div><b>${p.tss}</b><small>TSS</small></div>
        <div><b>${p.ifv.toFixed(2).replace('.', S('decimal'))}</b><small>IF</small></div>
      </div>
      <h4 class="ws-steps-h">${S('steps')}</h4>
      <ol class="ws-steps">${stepRows(p, ctx)}</ol>
    </div>
    <div class="ws-act">
      <div class="ws-int${changed ? ' changed' : ''}" title="${S('allWorkoutTargetsFor')}">
        <span class="ws-int-lbl">${S('intensity')}</span>
        <button type="button" class="ws-int-btn" data-wkint="-1" aria-label="${S('lowerIntensity')}"${k <= 0.8 + 1e-6 ? ' disabled' : ''}>−</button>
        ${changed ? `<button type="button" class="ws-int-val" data-wkint="0" title="${S('backTo100')}">${Math.round(k * 100)} %</button>` : `<b class="ws-int-val">${Math.round(k * 100)} %</b>`}
        <button type="button" class="ws-int-btn" data-wkint="1" aria-label="${S('raiseIntensity')}"${k >= 1.2 - 1e-6 ? ' disabled' : ''}>+</button>
      </div>
      <button type="button" class="ab-btn ab-go ws-go ws-choose${isCur ? ' is-cur' : ''}" data-preset="${esc(w.id)}">${isCur ? S('chosen') : S('chooseThisWorkout')}</button>
    </div>`;
}
