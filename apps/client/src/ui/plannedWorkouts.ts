/**
 * « Planifiées (intervals.icu) » dans le choix des séances (idée Tour du Pain) : les séances prévues au calendrier
 * intervals.icu du coureur, du jour et des 6 suivants, rangées par jour. En choisir une la joue comme un fichier
 * importé (`extras.workoutFile` = le .zwo renvoyé par le serveur, voir apps/server/src/integrations/intervalsPlanned.ts).
 * La rubrique n'apparaît que si le compte est relié à intervals.icu ; « Synchroniser » relit le calendrier, et une
 * ligne d'erreur dit quand la lecture échoue.
 */
import { tx } from '../i18n/index.ts';
import { apiBase } from './account.ts';
import './plannedWorkouts.css';

export interface PlannedWorkout {
  id: string;
  /** Jour local aaaa-mm-jj. */
  date: string;
  name: string;
  durationS?: number;
  file: { name: string; content: string };
}

export type PlannedState =
  | { kind: 'idle' }
  /** Pas connecté, ou compte non relié à intervals.icu : rubrique absente. */
  | { kind: 'hidden' }
  | { kind: 'loading'; list?: PlannedWorkout[] }
  | { kind: 'ok'; list: PlannedWorkout[] }
  | { kind: 'error'; message: string; list?: PlannedWorkout[] };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Jour local aaaa-mm-jj (le calendrier intervals.icu est en dates locales, sans fuseau). */
export function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayLabel(day: string, today: string, fr: boolean): string {
  const d = new Date(`${day}T12:00:00`);
  const t = new Date(`${today}T12:00:00`);
  const diff = Math.round((d.getTime() - t.getTime()) / 86_400_000);
  if (diff === 0) return fr ? 'Aujourd’hui' : tx('Today');
  if (diff === 1) return fr ? 'Demain' : tx('Tomorrow');
  const s = d.toLocaleDateString(fr ? 'fr-FR' : tx('en-GB'), { weekday: 'long', day: 'numeric', month: 'long' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function durLabel(s: number): string {
  const m = Math.round(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`;
}

/** Rubrique : en-tête, bouton « Synchroniser », séances par jour, ligne d'erreur. Vide quand elle est cachée. */
export function plannedWorkoutsHtml(state: PlannedState, fr: boolean, today = localDay()): string {
  if (state.kind === 'hidden' || state.kind === 'idle') return '';
  const list = state.kind === 'ok' ? state.list : (state.list ?? []);
  const busy = state.kind === 'loading';
  const days = [...new Set(list.map((w) => w.date))].sort();
  const body = days.length
    ? days
        .map(
          (day) => `<div class="pw-day"><h4>${esc(dayLabel(day, today, fr))}</h4>${list
            .filter((w) => w.date === day)
            .map(
              (w) =>
                `<button type="button" class="pw-item" data-pw-pick="${esc(w.id)}"><b>${esc(w.name)}</b>${w.durationS ? `<small>${durLabel(w.durationS)}</small>` : ''}</button>`,
            )
            .join('')}</div>`,
        )
        .join('')
    : busy
      ? ''
      : `<p class="pw-empty">${fr ? 'Aucune séance de vélo prévue cette semaine sur intervals.icu.' : tx('No ride workouts planned this week on intervals.icu.')}</p>`;
  const err = state.kind === 'error' ? `<p class="pw-err" role="alert">${esc(state.message)}</p>` : '';
  return `<section class="pw" aria-label="${fr ? 'Séances planifiées sur intervals.icu' : tx('Workouts planned on intervals.icu')}">
    <header class="pw-head"><h3>${fr ? 'Planifiées' : tx('Planned')} <small>(intervals.icu)</small></h3>
      <button type="button" class="ab-btn pw-sync" data-pw-sync ${busy ? 'disabled' : ''}>${busy ? (fr ? 'Synchronisation…' : tx('Syncing…')) : fr ? 'Synchroniser' : tx('Sync')}</button></header>
    ${err}<div class="pw-days">${body}</div></section>`;
}

/**
 * État de la rubrique, chargé à la première ouverture du choix des séances. `onChange` redessine le menu ;
 * `fetchFn` et `base` sont injectables pour les tests.
 */
export class PlannedWorkouts {
  state: PlannedState = { kind: 'idle' };

  constructor(
    private readonly onChange: () => void,
    private readonly fetchFn: typeof fetch = (...a) => fetch(...a),
    private readonly base: () => string = apiBase,
  ) {}

  private busy = false;
  private checkedAt = 0;

  /**
   * HTML de la rubrique ; lance la première lecture si besoin. Rubrique cachée : nouvel essai au plus une fois par
   * minute (compte relié ou connexion faite pendant la partie).
   */
  html(fr: boolean): string {
    const due = this.state.kind === 'idle' || (this.state.kind === 'hidden' && Date.now() - this.checkedAt > 60_000);
    if (due && !this.busy) void this.sync(fr);
    return plannedWorkoutsHtml(this.state, fr);
  }

  /** Branche « Synchroniser » et le choix d'une séance (`onPick` reçoit le fichier .zwo, comme un import). */
  bind(root: ParentNode, fr: boolean, onPick: (file: { name: string; content: string }) => void): void {
    root.querySelector<HTMLElement>('[data-pw-sync]')?.addEventListener('click', () => void this.sync(fr));
    root.querySelectorAll<HTMLElement>('[data-pw-pick]').forEach((el) =>
      el.addEventListener('click', () => {
        const s = this.state;
        const list = s.kind === 'ok' ? s.list : s.kind === 'loading' || s.kind === 'error' ? (s.list ?? []) : [];
        const w = list.find((x) => x.id === el.dataset.pwPick);
        if (w) onPick({ ...w.file });
      }),
    );
  }

  /** Relit le calendrier : rubrique cachée si le compte n'est pas relié, ligne d'erreur si la lecture échoue. */
  async sync(fr: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const prev = this.state.kind === 'ok' ? this.state.list : this.state.kind === 'error' ? this.state.list : undefined;
    const wasShown = this.state.kind !== 'idle' && this.state.kind !== 'hidden';
    // Première lecture : rien n'est montré (état inchangé) avant de savoir si le compte est relié.
    if (wasShown) {
      this.state = { kind: 'loading', ...(prev ? { list: prev } : {}) };
      this.onChange();
    }
    const get = (p: string) => this.fetchFn(`${this.base()}${p}`, { credentials: 'include', cache: 'no-store' });
    const fail = (message: string): void => {
      this.state = { kind: 'error', message, ...(prev ? { list: prev } : {}) };
    };
    try {
      const integ = await get('/integrations');
      const linked = integ.ok && ((await integ.json()) as { intervals?: { connected?: boolean } }).intervals?.connected === true;
      if (!linked) {
        this.state = { kind: 'hidden' };
      } else {
        const r = await get(`/integrations/intervals/planned?from=${localDay()}`);
        if (r.status === 404) this.state = { kind: 'hidden' };
        else if (!r.ok) fail(fr ? `intervals.icu ne répond pas (${r.status}). Réessaie avec « Synchroniser ».` : tx`intervals.icu is not answering (${r.status}). Try “Sync” again.`);
        else this.state = { kind: 'ok', list: ((await r.json()) as { workouts?: PlannedWorkout[] }).workouts ?? [] };
      }
    } catch {
      if (wasShown) fail(fr ? 'Lecture du calendrier intervals.icu impossible (hors ligne ?).' : tx('Could not read the intervals.icu calendar (offline?).'));
      else this.state = { kind: 'hidden' };
    }
    this.busy = false;
    this.checkedAt = Date.now();
    // Toujours caché : rien n'a changé à l'écran, pas besoin de redessiner.
    if (wasShown || this.state.kind !== 'hidden') this.onChange();
  }
}
