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
  RIDER_TYPE_HINTS,
  RIDER_TYPE_LABELS,
  TRAINING_PLANS,
  WORKOUT_LIBRARY,
  recommendedPlan,
  type LibraryWorkout,
  type RiderTypeResult,
  type WorkoutType,
} from '@allezrobert/physics';
import type { ActivePlan } from '../game/trainingPlan.ts';
import { strings } from '../i18n/index.ts';
import './planStrip.css';

const S = strings(
  {
    myPlan: 'Mon plan',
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
  },
  {
    myPlan: 'My plan',
    riderType: 'Your profile',
    notEnough: 'Not enough records yet: ride a 5 s sprint, a 1 min effort and a 5 min one to know your profile.',
    toWork: 'To work on',
    suggested: 'Suggested plan',
    start: 'Start this plan',
    today: 'Today’s workout',
    rest: 'Rest day',
    next: 'Next',
    done: 'Done ✓',
    choose: 'Choose',
    week: 'Week {n}/{t}',
    progress: '{d}/{n} done',
    stop: 'Stop the plan',
    finished: 'Plan finished, well done!',
    another: 'Pick another plan',
    toggle: 'Tick or untick',
    fromFtp: '(20 min taken from your FTP)',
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
}

function riderHtml(ctx: PlanStripCtx): string {
  const lang = ctx.fr ? 'fr' : 'en';
  const r = ctx.rider;
  if (!r) return `<div class="ps-rider"><small>${S('riderType')}</small><p class="ps-note">${S('notEnough')}</p></div>`;
  const bars = r.scores
    .map((s) => `<span class="ps-bar${s.durationS === r.weakest ? ' weak' : ''}${s.durationS === r.strongest ? ' strong' : ''}" title="${esc(DUR_LABEL[s.durationS]![lang])} · ${s.watts} W · ${String(s.wkg).replace('.', ctx.fr ? ',' : '.')} W/kg${s.fromFtp ? ` ${S('fromFtp')}` : ''}"><i style="height:${Math.round(12 + s.score * 88)}%"></i><em>${s.durationS < 60 ? `${s.durationS}s` : `${s.durationS / 60}′`}</em></span>`)
    .join('');
  return `<div class="ps-rider"><small>${S('riderType')}</small><b>${RIDER_TYPE_LABELS[r.type][lang]}</b><div class="ps-bars" aria-hidden="true">${bars}</div>
    <p class="ps-note">${esc(RIDER_TYPE_HINTS[r.type][lang])} ${S('toWork')} : ${esc(DUR_LABEL[r.weakest]![lang])}.</p></div>`;
}

export function planStripHtml(ctx: PlanStripCtx): string {
  const lang = ctx.fr ? 'fr' : 'en';
  const a = ctx.plan;
  if (!a) {
    const rec = recommendedPlan(ctx.rider?.focus);
    const options = TRAINING_PLANS.map((p) => `<option value="${p.id}"${p.id === rec.id ? ' selected' : ''}>${esc(p.name[lang])}</option>`).join('');
    return `<section class="ps" aria-label="${S('myPlan')}">
      ${riderHtml(ctx)}
      <div class="ps-main"><small>${S('suggested')}</small><b>${esc(rec.name[lang])}</b><p class="ps-note">${esc(rec.description[lang])}</p></div>
      <div class="ps-act"><label class="ps-pick"><span class="sr">${S('another')}</span><select id="plan-pick" aria-label="${S('another')}">${options}</select></label>
        <button type="button" class="ab-btn ab-go" data-plan-start>${S('start')}</button></div>
    </section>`;
  }
  const t = a.today;
  const nm = (id: string) => esc(workout(id)?.name[lang] ?? id);
  let main: string;
  if (t.finished) main = `<small>${esc(a.plan.name[lang])}</small><b>${S('finished')}</b>`;
  else if (t.today) {
    const id = t.today.workoutId;
    const isCur = id === ctx.current;
    main = `<small>${S('today')} · ${esc(a.plan.name[lang])}</small><b style="--wk:${ctx.typeColors[t.today.type]}" class="ps-wk">${nm(id)}</b>
      <p class="ps-note">${ctx.typeLabels[t.today.type][lang]} · ${t.today.minutes} min${t.todayDone ? ` · ${S('done')}` : ''}</p>
      ${t.todayDone ? '' : `<button type="button" class="ab-btn ab-go ps-go${isCur ? ' is-cur' : ''}" data-preset="${esc(id)}">${S('choose')}</button>`}`;
  } else {
    const n = t.next;
    main = `<small>${esc(a.plan.name[lang])}</small><b>${S('rest')}</b>${n ? `<p class="ps-note">${S('next')} : ${DAYS[lang][n.weekday] ?? ''} · ${nm(n.workoutId)} · ${n.minutes} min</p>` : ''}`;
  }
  const byDay = new Map(t.weekSlots.map((s) => [s.weekday, s]));
  const days = DAYS[lang]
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

/** Ligne « Séance du jour » sous la séance choisie (écran de départ en mode séance) ; vide sans plan ou jour de repos fait. */
export function planTodayLineHtml(fr: boolean, a: ActivePlan | null, current: string | undefined): string {
  if (!a || a.today.finished || !a.today.today || a.today.todayDone) return '';
  const lang = fr ? 'fr' : 'en';
  const id = a.today.today.workoutId;
  const w = workout(id);
  if (!w) return '';
  if (id === current) return `<p class="ps-line">📅 ${S('today')} · ${esc(a.plan.name[lang])}</p>`;
  return `<button type="button" class="ps-line ps-line-btn" data-preset="${esc(id)}">📅 ${S('today')} : <b>${esc(w.name[lang])}</b> · ${a.today.today.minutes} min — ${S('choose')}</button>`;
}
