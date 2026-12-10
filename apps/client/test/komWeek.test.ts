import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearKomWeekCache, komWeekToast, weeklyKomLeader } from '../src/game/komWeek.ts';

describe('maillot à pois de la semaine', () => {
  beforeEach(() => clearKomWeekCache());

  it('annonce courte, en français et en anglais', () => {
    expect(komWeekToast({ name: 'Lucie', timeS: 272, me: false }, 'fr')).toBe('⛰ Maillot à pois de la semaine : Lucie, 4:32');
    expect(komWeekToast({ name: 'Lucie', timeS: 272.4, me: false }, 'en')).toBe('⛰ Polka-dot jersey of the week: Lucie, 4:32');
    expect(komWeekToast({ name: 'Lucie', timeS: 3725, me: false }, 'fr')).toBe('⛰ Maillot à pois de la semaine : Lucie, 1:02:05');
    expect(komWeekToast({ name: 'Moi', timeS: 59.6, me: true }, 'fr')).toBe('⛰ Tu portes le maillot à pois cette semaine (1:00)');
    expect(komWeekToast({ name: 'Moi', timeS: 61, me: true }, 'en')).toBe('⛰ You wear the polka-dot jersey this week (1:01)');
  });

  it('lit le premier de la semaine, une fois par montée et par sortie ; erreur ou hors ligne : null', async () => {
    const fetchFn = vi.fn(async (_url: string) => new Response(JSON.stringify([{ rank: 1, name: 'Lucie', bestMs: 272_000, efforts: 3, me: false }])));
    const opts = { base: 'http://x/api', fetchFn: fetchFn as unknown as typeof fetch };
    expect(await weeklyKomLeader('boucle', 'col', opts)).toEqual({ name: 'Lucie', timeS: 272, me: false });
    expect(await weeklyKomLeader('boucle', 'col', opts)).toEqual({ name: 'Lucie', timeS: 272, me: false });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0]![0]).toBe('http://x/api/segments/boucle/col/leaderboard?period=week&limit=1');
    const empty = { base: 'http://x/api', fetchFn: (async () => new Response('[]')) as unknown as typeof fetch };
    expect(await weeklyKomLeader('boucle', 'vide', empty)).toBeNull();
    const down = { base: 'http://x/api', fetchFn: (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch };
    expect(await weeklyKomLeader('boucle', 'autre', down)).toBeNull();
    const err = { base: 'http://x/api', fetchFn: (async () => new Response('x', { status: 500 })) as unknown as typeof fetch };
    expect(await weeklyKomLeader('boucle', 'encore', err)).toBeNull();
    expect(await weeklyKomLeader('open', 'col', opts)).toBeNull();
    clearKomWeekCache();
    await weeklyKomLeader('boucle', 'col', opts);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
