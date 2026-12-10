/**
 * Séances PLANIFIÉES sur intervals.icu (idée Tour du Pain) : le calendrier du coureur, du jour et des 6 suivants,
 * avec le fichier .zwo de chaque séance, lu tel quel par le choix des séances du jeu (comme un fichier importé).
 *
 * API intervals.icu (spécification OpenAPI https://intervals.icu/api/v1/docs, guide
 * https://forum.intervals.icu/t/api-access-to-intervals-icu/609) :
 *  - GET /api/v1/athlete/{id}/events?oldest=&newest=&category=WORKOUT&ext=zwo (opération `listEvents`) : dates
 *    locales aaaa-mm-jj, `newest` inclus (par défaut : aujourd'hui dans le fuseau du coureur, puis + 6 jours) ;
 *    `ext` convertit chaque séance et ajoute `workout_filename` + `workout_file_base64` ;
 *  - GET /api/v1/athlete/{id}/events/{eventId}/download.zwo : la même séance seule (repli quand la liste n'a pas
 *    joint le fichier).
 * Authentification Basic : utilisateur « API_KEY », mot de passe = la clé du coureur (déjà reliée, voir uploads.ts).
 */
import type { Repos } from '../db/repos.ts';
import type { IntervalsSecret } from './uploads.ts';

const OUT_TIMEOUT_MS = 15_000;
/** Au plus autant de téléchargements séparés par synchronisation (repli), pour ne pas marteler intervals.icu. */
const MAX_DOWNLOADS = 14;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface PlannedWorkout {
  /** Identifiant de l'évènement intervals.icu. */
  id: string;
  /** Jour local aaaa-mm-jj. */
  date: string;
  name: string;
  durationS?: number;
  /** Fichier de séance, au format lu par `parseWorkoutFile` (.zwo). */
  file: { name: string; content: string };
}

export type PlannedResult = { status: 'not_linked' } | { status: 'failed'; error: string } | { status: 'ok'; workouts: PlannedWorkout[] };

/** Jour + n jours (aaaa-mm-jj, sans fuseau). */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Évènement de vélo ? Les séances de course à pied, natation… ne se jouent pas sur le home trainer. */
function isRide(type: unknown): boolean {
  return typeof type !== 'string' || type === '' || /ride/i.test(type);
}

const safeFileName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'seance';

export class IntervalsPlannedService {
  constructor(
    private readonly repos: Repos,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  /**
   * Séances planifiées de `from` (jour local du joueur) à `from` + 6 jours. Sans `from`, intervals.icu prend
   * aujourd'hui dans le fuseau du coureur.
   */
  async list(userId: string, from?: string): Promise<PlannedResult> {
    const integ = await this.repos.getIntegration<IntervalsSecret>(userId, 'intervals');
    if (!integ) return { status: 'not_linked' };
    const { apiKey, athleteId } = integ.secret;
    const headers = { authorization: basic(apiKey) };
    const base = `https://intervals.icu/api/v1/athlete/${encodeURIComponent(athleteId)}`;
    const url = new URL(`${base}/events`);
    if (from && DAY_RE.test(from)) {
      url.searchParams.set('oldest', from);
      url.searchParams.set('newest', addDays(from, 6));
    }
    url.searchParams.set('category', 'WORKOUT');
    url.searchParams.set('ext', 'zwo');
    let events: Array<Record<string, any>>;
    try {
      const res = await this.fetchFn(url, { headers, signal: AbortSignal.timeout(OUT_TIMEOUT_MS) });
      if (!res.ok) return { status: 'failed', error: `intervals.icu ${res.status}` };
      const j = (await res.json()) as unknown;
      events = Array.isArray(j) ? (j as Array<Record<string, any>>) : [];
    } catch (e) {
      return { status: 'failed', error: `intervals.icu : ${(e as Error).message}` };
    }
    const out: PlannedWorkout[] = [];
    let downloads = 0;
    for (const ev of events) {
      if (ev.category && ev.category !== 'WORKOUT') continue;
      if (!isRide(ev.type) || ev.id === undefined || ev.id === null) continue;
      const id = String(ev.id);
      const date = String(ev.start_date_local ?? '').slice(0, 10);
      if (!DAY_RE.test(date)) continue;
      const name = String(ev.name ?? '').trim() || 'Séance intervals.icu';
      let content: string | null = null;
      if (typeof ev.workout_file_base64 === 'string' && ev.workout_file_base64) content = Buffer.from(ev.workout_file_base64, 'base64').toString('utf8');
      else if (typeof ev.file_contents_base64 === 'string' && ev.file_contents_base64 && /\.zwo$/i.test(String(ev.filename ?? ''))) content = Buffer.from(ev.file_contents_base64, 'base64').toString('utf8');
      if (!content && downloads < MAX_DOWNLOADS && /^\d+$/.test(id)) {
        downloads++;
        const res = await this.fetchFn(`${base}/events/${id}/download.zwo`, { headers, signal: AbortSignal.timeout(OUT_TIMEOUT_MS) }).catch(() => null);
        if (res?.ok) content = await res.text().catch(() => null);
      }
      // Pas de fichier : note, séance sans étapes, ou format qu'intervals.icu ne sait pas convertir. On la saute.
      if (!content || !/<workout_file[\s>]/i.test(content)) continue;
      const moving = Number(ev.moving_time);
      out.push({
        id,
        date,
        name,
        ...(Number.isFinite(moving) && moving > 0 ? { durationS: Math.round(moving) } : {}),
        file: { name: `${safeFileName(name)}.zwo`, content },
      });
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    return { status: 'ok', workouts: out };
  }
}

function basic(apiKey: string): string {
  return `Basic ${Buffer.from(`API_KEY:${apiKey}`).toString('base64')}`;
}
