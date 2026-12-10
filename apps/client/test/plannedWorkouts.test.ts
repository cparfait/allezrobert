/**
 * Rubrique « Planifiées (intervals.icu) » du choix des séances : cachée sans liaison, séances par jour, ligne
 * d'erreur quand le serveur échoue, choix = fichier .zwo joué comme un import.
 */
import { describe, expect, it } from 'vitest';
import { PlannedWorkouts, localDay, plannedWorkoutsHtml, type PlannedWorkout } from '../src/ui/plannedWorkouts.ts';

const zwo = (name: string) => `<workout_file><name>${name}</name><workout><SteadyState Duration="600" Power="0.6"/></workout></workout_file>`;
const W: PlannedWorkout[] = [
  { id: '1', date: '2026-12-10', name: 'Sweet <Spot>', durationS: 4080, file: { name: 'Sweet Spot.zwo', content: zwo('Sweet Spot') } },
  { id: '2', date: '2026-12-11', name: 'Endurance', durationS: 2700, file: { name: 'Endurance.zwo', content: zwo('Endurance') } },
  { id: '3', date: '2026-12-13', name: 'VO2', file: { name: 'VO2.zwo', content: zwo('VO2') } },
];

const res = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeServer(linked: boolean, planned: () => Response): { fetchFn: typeof fetch; urls: string[] } {
  const urls: string[] = [];
  const fetchFn: typeof fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    if (url.endsWith('/integrations')) return res({ strava: { connected: false }, intervals: { available: true, connected: linked } });
    if (url.includes('/integrations/intervals/planned')) return planned();
    return res({}, 404);
  };
  return { fetchFn, urls };
}

describe('séances planifiées intervals.icu (client)', () => {
  it('HTML : rien tant que l’état est inconnu ou caché ; jours, durées, noms échappés', () => {
    expect(plannedWorkoutsHtml({ kind: 'idle' }, true)).toBe('');
    expect(plannedWorkoutsHtml({ kind: 'hidden' }, true)).toBe('');
    const h = plannedWorkoutsHtml({ kind: 'ok', list: W }, true, '2026-12-10');
    expect(h).toContain('Aujourd’hui');
    expect(h).toContain('Demain');
    expect(h).toContain('Sweet &lt;Spot&gt;');
    expect(h).toContain('1 h 08');
    expect(h).toContain('45 min');
    expect(h).toContain('data-pw-sync');
    expect(h.match(/data-pw-pick=/g)).toHaveLength(3);
    expect(plannedWorkoutsHtml({ kind: 'ok', list: [] }, false)).toContain('No ride workouts planned');
    expect(plannedWorkoutsHtml({ kind: 'error', message: 'intervals.icu ne répond pas (502).', list: W }, true)).toContain('class="pw-err"');
  });

  it('compte non relié : rubrique cachée, le calendrier n’est pas demandé', async () => {
    const srv = fakeServer(false, () => res({ workouts: W }));
    const p = new PlannedWorkouts(() => undefined, srv.fetchFn, () => '/api');
    await p.sync(true);
    expect(p.state.kind).toBe('hidden');
    expect(p.html(true)).toBe('');
    expect(srv.urls.some((u) => u.includes('/planned'))).toBe(false);
  });

  it('compte relié : séances du jour local, choix = fichier .zwo', async () => {
    const srv = fakeServer(true, () => res({ workouts: W }));
    let redraws = 0;
    const p = new PlannedWorkouts(() => redraws++, srv.fetchFn, () => '/api');
    await p.sync(true);
    expect(p.state).toEqual({ kind: 'ok', list: W });
    expect(redraws).toBe(1);
    expect(srv.urls).toContain(`/api/integrations/intervals/planned?from=${localDay()}`);
    // Choix d'une séance : le gestionnaire reçoit le fichier, comme un import.
    const picks: Array<{ name: string; content: string }> = [];
    const btn = { dataset: { pwPick: '2' }, listeners: [] as Array<() => void>, addEventListener(_: string, f: () => void) { this.listeners.push(f); } };
    const root = { querySelector: () => null, querySelectorAll: () => [btn] } as unknown as ParentNode;
    p.bind(root, true, (f) => picks.push(f));
    btn.listeners[0]!();
    expect(picks).toEqual([W[1]!.file]);
  });

  it('serveur en erreur : ligne d’erreur, la liste précédente reste', async () => {
    let fail = false;
    const srv = fakeServer(true, () => (fail ? res({ error: 'x' }, 502) : res({ workouts: W })));
    const p = new PlannedWorkouts(() => undefined, srv.fetchFn, () => '/api');
    await p.sync(true);
    fail = true;
    await p.sync(true);
    expect(p.state.kind).toBe('error');
    const h = p.html(true);
    expect(h).toContain('502');
    expect(h).toContain('Endurance');
  });

  it('liaison retirée côté serveur (404 not_linked) : rubrique cachée', async () => {
    const srv = fakeServer(true, () => res({ error: 'intervals.icu non relié', code: 'not_linked' }, 404));
    const p = new PlannedWorkouts(() => undefined, srv.fetchFn, () => '/api');
    await p.sync(false);
    expect(p.state.kind).toBe('hidden');
  });
});
