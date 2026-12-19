import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const legacyCache = 'ar-pack-z';
const tileA = '/worlds/z/tiles/a.webp';
const tileB = '/worlds/z/tiles/b.webp';

function browserPack() {
  const contents = new Map([[legacyCache, new Map([[tileA, new Response('ancienne tuile')]])]]);
  const metadata = new Map([['ar.packs', JSON.stringify({ z: { version: 'old', bytes: 14 } })]]);
  const writeTile = vi.fn(async (cache: Map<string, Response>, path: string, value: Response) => {
    cache.set(path, value.clone());
  });
  const writeMetadata = vi.fn((key: string, value: string) => void metadata.set(key, value));
  vi.stubGlobal('localStorage', { getItem: (key: string) => metadata.get(key) ?? null, setItem: writeMetadata });
  vi.stubGlobal('caches', {
    keys: async () => [...contents.keys()],
    delete: async (name: string) => contents.delete(name),
    match: async (path: string, opts: { cacheName: string }) => contents.get(opts.cacheName)?.get(path)?.clone(),
    open: async (name: string) => {
      const cache = contents.get(name) ?? new Map<string, Response>();
      contents.set(name, cache);
      return { put: (path: string, response: Response) => writeTile(cache, path, response) };
    },
  });
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path === '/worlds/index.json') return Response.json({ zones: [] });
    if (path.endsWith('/tiles/pack.json')) {
      return Response.json({ version: 'new', bytes: 2, files: [{ p: 'tiles/a.webp', b: 1 }, { p: 'tiles/b.webp', b: 1 }] });
    }
    if (path === tileA) return new Response('a');
    if (path === tileB) return new Response('b');
    return new Response(null, { status: 404 });
  }));
  return { contents, metadata, writeMetadata, writeTile };
}

describe('pack Web', () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it('lit un ancien pack, bascule après le dernier fichier sans recopie, et supprime le cache actif sur demande', async () => {
    const { contents, metadata, writeMetadata, writeTile } = browserPack();
    const { installPack, packState, removePack, worldFetch } = await import('../src/world/packs.ts');
    expect(await (await worldFetch(tileA)).text()).toBe('ancienne tuile');
    writeMetadata.mockImplementationOnce((key, raw) => {
      expect(contents.get(legacyCache)?.has(tileA)).toBe(true);
      const selected = (JSON.parse(raw) as { z: { cache: string } }).z.cache;
      expect([...contents.get(selected)!.keys()].sort()).toEqual([tileA, tileB]);
      metadata.set(key, raw);
    });
    await installPack('z', () => undefined);
    expect(contents.has(legacyCache)).toBe(false);
    expect(writeTile).toHaveBeenCalledTimes(2);
    expect(packState('z', 'new')).toMatchObject({ version: 'new', upToDate: true });
    expect(await (await worldFetch(tileB)).text()).toBe('b');
    await removePack('z');
    expect(packState('z', 'new')).toEqual({ kind: 'absent' });
    expect(contents.size).toBe(0);
  });

  it('conserve le pack précédent si le navigateur refuse de publier le nouveau', async () => {
    const { contents, writeMetadata } = browserPack();
    const { installPack, packState, worldFetch } = await import('../src/world/packs.ts');
    writeMetadata.mockImplementationOnce(() => { throw new DOMException('quota plein', 'QuotaExceededError'); });
    await expect(installPack('z', () => undefined)).rejects.toHaveProperty('name', 'QuotaExceededError');
    expect([...contents.keys()]).toEqual([legacyCache]);
    expect(packState('z', 'old')).toMatchObject({ version: 'old', upToDate: true });
    expect(await (await worldFetch(tileA)).text()).toBe('ancienne tuile');
  });

  it('attend les écritures entamées avant de nettoyer un téléchargement annulé', async () => {
    const { contents } = browserPack();
    const { installPack, worldFetch } = await import('../src/world/packs.ts');
    const controller = new AbortController();
    await expect(installPack('z', (done) => {
      if (done > 0) controller.abort();
    }, controller.signal)).rejects.toHaveProperty('name', 'AbortError');
    expect([...contents.keys()]).toEqual([legacyCache]);
    expect(await (await worldFetch(tileA)).text()).toBe('ancienne tuile');
  });
});
