/**
 * Bandeau « Mon plan » en haut de la fenêtre des séances, et ligne « Séance du jour » sur la carte de la séance
 * choisie (idées reprises d'icTrainer) :
 * - sans plan : le type de coureur déduit des records (sprinteur, puncheur, grimpeur, rouleur, complet), son point
 *   faible, et le plan qui le travaille, avec le choix d'un autre plan ;
 * - avec un plan : la séance du jour (un clic la choisit, comme dans la liste), les jours de la semaine (cochables
 *   à la main) et l'avancement.
 *
 * Les clics sont branchés par le menu : `data-preset` (choisir la séance), `data-plan-start` (+ `#plan-pick`),
 * `data-plan-stop`, `data-plan-toggle`.
 */
import {
  RIDER_TYPE_LABELS,
  TRAINING_PLANS,
  WORKOUT_LIBRARY,
  recommendedPlan,
  resolvePlan,
  type LibraryWorkout,
  type RiderTypeResult,
  type WorkoutType,
} from '@allezrobert/physics';
import type { ActivePlan } from '../game/trainingPlan.ts';
import { strings, tx, txAll } from '../i18n/index.ts';
import './planStrip.css';

const S = strings(
  {
    myPlan: 'Mon plan',
    chosenToday: 'choisie ✓',
    rideIt: 'Y aller',
    riderType: 'Ton profil',
    notEnough: 'Pas encore assez de records : roule un sprint de 5 s, un effort d’1 min et un de 5 min pour connaître ton profil.',
    toWork: 'À travailler',
    suggested: 'Plan conseillé',
    start: 'Commencer ce plan',
    today: 'Séance du jour',
    rest: 'Repos aujourd’hui',
    next: 'Prochaine',
    done: 'Faite ✓',
    choose: 'Choisir',
    week: 'Semaine {n}/{t}',
    progress: '{d}/{n} faites',
    stop: 'Arrêter le plan',
    finished: 'Plan terminé, bravo !',
    another: 'Choisir un autre plan',
    toggle: 'Cocher ou décocher',
    fromFtp: '(20 min tirées de ta FTP)',
    picked: 'Plan choisi',
    hideProg: 'Masquer le programme',
    weekShort: 'S{n}',
    perWeek: '{m} par semaine',
  },
  {
    myPlan: 'My plan',
    chosenToday: 'chosen ✓',
    rideIt: 'Ride it',
    riderType: 'Your profile',
    notEnough: 'Not enough records yet: ride a 5 s sprint, a 1 min effort and a 5 min one to know your profile.',
    toWork: 'To work on',
    suggested: 'Suggested plan',
    start: 'Start this plan',
    today: 'Today’s workout',
    rest: 'Rest day',
    next: 'Up next',
    done: 'Done ✓',
    choose: 'Choose',
    week: 'Week {n}/{t}',
    progress: '{d}/{n} done',
    stop: 'Stop the plan',
    finished: 'Plan finished, well done!',
    another: 'Pick another plan',
    toggle: 'Tick or untick',
    fromFtp: '(20 min taken from your FTP)',
    picked: 'Chosen plan',
    hideProg: 'Hide the programme',
    weekShort: 'W{n}',
    perWeek: '{m} a week',
  },
);

const DAYS = { fr: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'], en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] } as const;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const DUR_LABEL: Record<number, { fr: string; en: string }> = { 5: { fr: 'sprint 5 s', en: '5 s sprint' }, 60: { fr: 'effort 1 min', en: '1 min effort' }, 300: { fr: 'effort 5 min', en: '5 min effort' }, 1200: { fr: 'effort 20 min', en: '20 min effort' } };
const workout = (id: string): LibraryWorkout | undefined => WORKOUT_LIBRARY.find((w) => w.id === id);

export interface PlanStripCtx {
  fr: boolean;
  plan: ActivePlan | null;
  rider: RiderTypeResult | null;
  typeColors: Record<WorkoutType, string>;
  typeLabels: Record<WorkoutType, { fr: string; en: string }>;
  /** Séance choisie pour la sortie (pour marquer « choisie »). */
  current: string | undefined;
  /** Sans plan suivi : plan regardé dans la liste (sinon le plan conseillé) et programme déplié ou non. */
  pick?: string | null;
  open?: boolean;
  /** Séance regardée dans la fiche (sa case du programme est entourée). */
  selected?: string;
}

const hm = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`);

/**
 * Programme d'un plan, semaine par semaine : une ligne par semaine, sept cases (lundi → dimanche), chaque séance
 * prévue à la couleur de sa famille avec sa durée, et le total de la semaine à droite.
 */
function programHtml(plan: (typeof TRAINING_PLANS)[number], ctx: PlanStripCtx): string {
  const lang = ctx.fr ? 'fr' : 'en';
  const resolved = resolvePlan(plan, WORKOUT_LIBRARY);
  // En-tête : les jours, et la croix qui replie le programme au-dessus de la colonne des totaux.
  const head = `<span></span>${txAll(DAYS[lang]).map((d) => `<em>${d}</em>`).join('')}<button type="button" class="ps-prog-x" data-plan-prog aria-label="${S('hideProg')}" title="${S('hideProg')}">×</button>`;
  const rows = Array.from({ length: plan.weeks }, (_, week) => {
    const slots = resolved.filter((x) => x.week === week);
    const byDay = new Map(slots.map((x) => [x.weekday, x]));
    const cells = txAll(DAYS[lang])
      .map((_, d) => {
        const x = byDay.get(d);
        // Case cliquable : la séance réellement prévue par le plan s'ouvre dans la fiche (double clic : la choisir).
        return x
          ? `<button type="button" class="ps-pd${x.workoutId === ctx.selected ? ' is-on' : ''}" data-wksel="${esc(x.workoutId)}" style="--wk:${ctx.typeColors[x.type]}" title="${esc(tx(workout(x.workoutId)?.name[lang]) ?? '')} · ${hm(x.minutes)}"><b>${esc(tx(ctx.typeLabels[x.type][lang]))}</b><i>${x.minutes}′</i></button>`
          : '<span class="ps-pd rest"></span>';
      })
      .join('');
    const total = slots.reduce((a, x) => a + x.minutes, 0);
    return `<b class="ps-pw">${S('weekShort').replace('{n}', String(week + 1))}</b>${cells}<small class="ps-pt">${hm(total)}</small>`;
  }).join('');
  return `<div class="ps-prog">${head}${rows}</div>`;
}

/** Profil compact : étiquette, type de coureur et les quatre barres. Vide tant qu'il n'y a pas assez de records. */
function riderHtml(ctx: PlanStripCtx): string {
  const lang = ctx.fr ? 'fr' : 'en';
  const r = ctx.rider;
  if (!r) return '';
  const bars = r.scores
    .map((s) => `<span class="ps-bar${s.durationS === r.weakest ? ' weak' : ''}${s.durationS === r.strongest ? ' strong' : ''}" title="${esc(tx(DUR_LABEL[s.durationS]![lang]))} · ${s.watts} W · ${String(s.wkg).replace('.', ctx.fr ? ',' : tx('.'))} W/kg${s.fromFtp ? ` ${S('fromFtp')}` : ''}"><i style="height:${Math.round(12 + s.score * 88)}%"></i><em>${s.durationS < 60 ? `${s.durationS}s` : `${s.durationS / 60}′`}</em></span>`)
    .join('');
  return `<div class="ps-rider"><div class="ps-rider-h"><small>${S('riderType')}</small><b>${tx(RIDER_TYPE_LABELS[r.type][lang])}</b></div><div class="ps-bars" aria-hidden="true">${bars}</div></div>`;
}

export function planStripHtml(ctx: PlanStripCtx): string {
  const lang = ctx.fr ? 'fr' : 'en';
  const a = ctx.plan;
  if (!a) {
    const rec = recommendedPlan(ctx.rider?.focus);
    // Plan regardé : celui choisi dans la liste, sinon le plan conseillé.
    const shown = TRAINING_PLANS.find((p) => p.id === ctx.pick) ?? rec;
    const options = TRAINING_PLANS.map((p) => `<option value="${p.id}"${p.id === shown.id ? ' selected' : ''}>${esc(tx(p.name[lang]))}</option>`).join('');
    return `<section class="ps ps-slim${ctx.rider ? ' has-rider' : ''}${ctx.open ? ' is-open' : ''}" aria-label="${S('myPlan')}">
      ${riderHtml(ctx)}
      <div class="ps-main"><small>${S(shown.id === rec.id ? 'suggested' : 'picked')}</small><b>${esc(tx(shown.name[lang]))}</b><p class="ps-note${ctx.open ? '' : ' ps-clamp'}">${esc(tx(shown.description[lang]))}</p></div>
      <div class="ps-act"><label class="ps-pick"><span class="sr">${S('another')}</span><select id="plan-pick" aria-label="${S('another')}">${options}</select></label>
        <button type="button" class="ab-btn" data-plan-start>${S('start')}</button></div>
      ${ctx.open ? programHtml(shown, ctx) : ''}
    </section>`;
  }
  const t = a.today;
  const nm = (id: string) => esc(tx(workout(id)?.name[lang]) ?? id);
  let main: string;
  if (t.finished) main = `<small>${esc(tx(a.plan.name[lang]))}</small><b>${S('finished')}</b>`;
  else if (t.today) {
    const id = t.today.workoutId;
    const isCur = id === ctx.current;
    main = `<small>${S('today')} · ${esc(tx(a.plan.name[lang]))}</small><b style="--wk:${ctx.typeColors[t.today.type]}" class="ps-wk">${nm(id)}</b>
      <p class="ps-note">${tx(ctx.typeLabels[t.today.type][lang])} · ${t.today.minutes} min${t.todayDone ? ` · ${S('done')}` : ''}</p>
      ${t.todayDone ? '' : `<button type="button" class="ab-btn ab-go ps-go${isCur ? ' is-cur' : ''}" data-preset="${esc(id)}">${S('choose')}</button>`}`;
  } else {
    const n = t.next;
    main = `<small>${esc(tx(a.plan.name[lang]))}</small><b>${S('rest')}</b>${n ? `<p class="ps-note">${S('next')} : ${txAll(DAYS[lang])[n.weekday] ?? ''} · ${nm(n.workoutId)} · ${n.minutes} min</p>` : ''}`;
  }
  const byDay = new Map(t.weekSlots.map((s) => [s.weekday, s]));
  const days = txAll(DAYS[lang])
    .map((label, i) => {
      const s = byDay.get(i);
      if (!s) return `<span class="ps-day rest"><em>${label}</em><i>·</i></span>`;
      const mark = s.status === 'done' ? '✓' : s.status === 'missed' ? '✕' : s.status === 'skipped' ? '–' : `${s.minutes}′`;
      return `<button type="button" class="ps-day ${s.status}" data-plan-toggle="${s.week}-${s.weekday}" title="${S('toggle')} · ${nm(s.workoutId)}" style="--wk:${ctx.typeColors[s.type]}"${s.status === 'skipped' ? ' disabled' : ''}><em>${label}</em><i>${mark}</i></button>`;
    })
    .join('');
  return `<section class="ps on" aria-label="${S('myPlan')}">
    <div class="ps-main">${main}</div>
    <div class="ps-week"><small>${S('week').replace('{n}', String(Math.min(t.week + 1, a.plan.weeks))).replace('{t}', String(a.plan.weeks))} · ${S('progress').replace('{d}', String(t.doneCount)).replace('{n}', String(t.dueCount))}</small><div class="ps-days">${days}</div></div>
    <div class="ps-act"><button type="button" class="mm-link" data-plan-stop>${S('stop')}</button></div>
  </section>`;
}

/**
 * Rappel du plan suivi, en haut du panneau « Que veux-tu faire ? », quel que soit le mode : plan et semaine, puis la
 * séance du jour (un clic la choisit ; hors entraînement, il passe aussi en mode Entraînement), ou « faite », « repos »
 * avec la prochaine séance, ou « plan terminé ». Un clic ailleurs sur le rappel passe en Entraînement et ouvre la fenêtre
 * des séances, où le plan est détaillé.
 * Vide sans plan.
 */
export function planReminderHtml(fr: boolean, a: ActivePlan | null, ctx: { workoutMode: boolean; current: string | undefined }): string {
  if (!a) return '';
  const lang = fr ? 'fr' : 'en';
  const t = a.today;
  const head = `<span class="ps-rem-h">📅 ${esc(tx(a.plan.name[lang]))} · ${S('week').replace('{n}', String(Math.min(t.week + 1, a.plan.weeks))).replace('{t}', String(a.plan.weeks))}</span>`;
  const nm = (id: string) => esc(tx(workout(id)?.name[lang]) ?? id);
  const next = t.next ? `${S('next')} : ${txAll(DAYS[lang])[t.next.weekday] ?? ''} · ${nm(t.next.workoutId)}` : '';
  let body: string;
  let action = '';
  if (t.finished) body = S('finished');
  else if (t.today && !t.todayDone) {
    const id = t.today.workoutId;
    body = `${S('today')} : <b>${nm(id)}</b> · ${t.today.minutes} min`;
    if (ctx.workoutMode && id === ctx.current) body += ` · ${S('chosenToday')}`;
    else action = `<button type="button" class="ab-btn ab-go ps-rem-go" ${ctx.workoutMode ? `data-preset="${esc(id)}"` : `data-plan-ride="${esc(id)}"`}>${S(ctx.workoutMode ? 'choose' : 'rideIt')}</button>`;
  } else if (t.today) body = `${S('today')} : ${S('done')}${next ? ` · ${next}` : ''}`;
  else body = `${S('rest')}${next ? ` · ${next}` : ''}`;
  return `<div class="ps-rem"><button type="button" class="ps-rem-txt" data-plan-open title="${S('myPlan')}">${head}<span class="ps-rem-b">${body}</span></button>${action}</div>`;
}
