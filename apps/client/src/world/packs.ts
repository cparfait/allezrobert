import { tx } from '../i18n/index.ts';
import type { WorldCatalogue, WorldPackManifest } from '@allezrobert/shared';
import { DOWNLOADS_HOST, inDesktop, invoke, listen } from '../platform/desktop.ts';
import { GRAPHIC_STYLE } from '../engine/style.ts';
import { worldAvailableInStyle } from './worlds.ts';

/**
 * Packs de cartes : chaque zone (monde) se télécharge d'un bloc depuis le menu et reste sur
 * l'appareil, au lieu d'être embarquée dans l'application. Le jeu lit d'abord le pack installé, puis le serveur.
 *
 * - Navigateur : Cache Storage, fichiers gardés compressés, téléchargés par la page (6 à la fois).
 * - Application Windows : dossier de données sur le disque (`<données>/worlds/<id>/`), téléchargé par le
 *   Rust (apps/desktop/src-tauri/src/packs.rs : 16 fichiers à la fois, empreintes vérifiées, reprise,
 *   mise à jour par différence) et lu par le protocole `worlds://` (`http://worlds.localhost`).
 * - Catalogue `worlds/index.json` et `world.json` / itinéraires : livrés avec le jeu.
 * - Tuiles et `tiles/pack.json` : sur le serveur des mondes (même origine en web ; l'application
 *   Windows les prend sur le VPS, voir DOWNLOADS_HOST).
 */

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
export const inTauri = inDesktop;
/** Préfixe des tuiles : `VITE_WORLDS_URL`, sinon le VPS dans l'application Windows, sinon la même origine. */
export const TILES_BASE = env.VITE_WORLDS_URL ?? (inTauri ? DOWNLOADS_HOST : '');
/** Application Windows : lecture des zones du disque. */
// WebView2 (Windows) sert les protocoles personnalisés en http://<nom>.localhost ; WKWebView (macOS) en <nom>://localhost.
const DISK = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent) ? 'http://worlds.localhost' : 'worlds://localhost';

const KEY = 'ar.packs';
/** Zones que le joueur a supprimées lui-même : celles installées d'office (platform/offlineZones.ts) ne reviennent pas. */
const DECLINED_KEY = 'ar.packsDeclined';

/** Zones supprimées volontairement par le joueur (et pas réinstallées depuis). */
export function declinedPacks(): Set<string> {
  try {
    const list = JSON.parse(localStorage.getItem(DECLINED_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function setDeclined(id: string, declined: boolean): void {
  try {
    const all = declinedPacks();
    if (declined === all.has(id)) return;
    if (declined) all.add(id);
    else all.delete(id);
    localStorage.setItem(DECLINED_KEY, JSON.stringify([...all]));
  } catch {
    // stockage indisponible : la zone d'office sera simplement reproposée
  }
}
const cacheName = (id: string) => `ar-pack-${id}`;
const hasCaches = () => typeof caches !== 'undefined';
/**
 * Fichiers du pack gardés compressés (gzip) sur l'appareil : ≈ 2 × moins de place. Les images
 * (déjà compressées) restent telles quelles. Marqueur d'en-tête : décompression à la lecture.
 */
const GZ_HEADER = 'x-ar-gz';
const canGzip = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';
const compressible = (p: string) => !/\.(jpe?g|png|webp)$/i.test(p);

export type PackState = { kind: 'installed'; version: string; upToDate: boolean } | { kind: 'absent' } | { kind: 'unavailable' };

interface Installed {
  version: string;
  bytes: number;
  /** Cache Web actif. Les anciennes installations utilisent ar-pack-<id>. */
  cache?: string;
  /**
   * Version annoncée par le catalogue au moment de l'installation : si le serveur n'a pas (encore)
   * cette version, la zone est quand même « à jour » pour ce catalogue (pas de mise à jour en boucle).
   */
  catalogue?: string;
}

/** Application Windows : zones présentes sur le disque (lues par `initPacks`, tenues à jour ensuite). */
let disk: Map<string, Installed> | null = null;

/**
 * Application Windows : liste des zones du dossier de données, à lire avant le menu. Les zones des versions
 * précédentes (Cache Storage de WebView2) ne sont plus lues : leur place est rendue. Sans effet dans un navigateur.
 */
export async function initPacks(): Promise<void> {
  if (!inDesktop) return;
  try {
    const list = await invoke<Array<{ id: string; version: string; bytes: number; catalogue?: string }>>('packs_list');
    disk = new Map(list.map((p) => [p.id, { version: p.version, bytes: p.bytes, ...(p.catalogue ? { catalogue: p.catalogue } : {}) }]));
  } catch (err) {
    console.warn('Zones du disque illisibles', err);
    disk = new Map();
  }
  if (localStorage.getItem(KEY) !== null) localStorage.removeItem(KEY);
  if (hasCaches()) for (const name of await caches.keys().catch(() => [] as string[])) if (name.startsWith('ar-pack-')) await caches.delete(name);
}

function installed(): Record<string, Installed> {
  if (inDesktop) return Object.fromEntries(disk ?? []);
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Installed>;
  } catch {
    return {};
  }
}

function setInstalled(id: string, v: Installed | null): void {
  const all = installed();
  if (v) all[id] = v;
  else delete all[id];
  localStorage.setItem(KEY, JSON.stringify(all));
}

function withPackLock<T>(id: string, signal: AbortSignal | undefined, run: (exclusive: boolean) => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  return locks ? locks.request(cacheName(id), signal ? { signal } : {}, () => run(true)) : run(false);
}

let catalogue: Promise<WorldCatalogue | null> | null = null;

/** Catalogue des zones (null hors ligne ou s'il manque : le menu se contente du monde chargé). */
export function loadCatalogue(): Promise<WorldCatalogue | null> {
  catalogue ??= fetch('/worlds/index.json')
    .then((r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? (r.json() as Promise<WorldCatalogue>) : null))
    .then((data) => data && { ...data, zones: data.zones.filter(({ id }) => worldAvailableInStyle(id, GRAPHIC_STYLE)) })
    .catch(() => null);
  return catalogue;
}

/** État du pack d'une zone, comparé à la version du catalogue. */
export function packState(id: string, catalogueVersion: string | undefined): PackState {
  if (!inDesktop && !hasCaches()) return { kind: 'unavailable' };
  const i = installed()[id];
  if (!i) return { kind: 'absent' };
  return { kind: 'installed', version: i.version, upToDate: !catalogueVersion || catalogueVersion === i.version || catalogueVersion === i.catalogue };
}

/**
 * Télécharge le pack d'une zone dans le Cache Storage (6 fichiers à la fois), avec la progression
 * en octets. Une version précédente est remplacée une fois le téléchargement complet.
 */
export async function installPack(id: string, onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<void> {
  if (inDesktop) {
    await installOnDisk(id, onProgress, signal);
    setDeclined(id, false);
    return;
  }
  if (!hasCaches()) throw new Error('stockage hors ligne indisponible (page non sécurisée)');
  await withPackLock(id, signal, async (exclusive) => {
    await installInCache(id, onProgress, exclusive, signal);
    setDeclined(id, false);
  });
  keepStorage();
}

async function installInCache(id: string, onProgress: (done: number, total: number) => void, exclusive: boolean, signal?: AbortSignal): Promise<void> {
  const res = await fetch(`${TILES_BASE}/worlds/${id}/tiles/pack.json`, { cache: 'no-store', ...(signal ? { signal } : {}) });
  // Serveur de développement : un fichier absent renvoie la page du jeu (HTTP 200, HTML), pas une erreur.
  if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) throw new Error(res.ok ? 'cette zone n’est pas publiée sur ce serveur' : `pack introuvable sur le serveur (HTTP ${res.status})`);
  const manifest = (await res.json()) as WorldPackManifest;
  const queue = [...manifest.files];
  const prefix = `${cacheName(id)}@`;
  if (exclusive) {
    // Reprend aussi la place d'un téléchargement interrompu par la fermeture d'un onglet.
    const active = installed()[id]?.cache;
    for (const name of await caches.keys()) if (name.startsWith(prefix) && name !== active) await caches.delete(name);
  }
  const name = `${prefix}${crypto.randomUUID()}`;
  const cache = await caches.open(name);
  const transfer = new AbortController();
  const cancel = () => transfer.abort(signal?.reason);
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });

  let done = 0;
  const worker = async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const url = `${TILES_BASE}/worlds/${id}/${f.p}`;
      for (let attempt = 0; attempt < 3; attempt++) {
        transfer.signal.throwIfAborted();
        try {
          const r = await fetch(url, { signal: transfer.signal });
          if (!r.ok) throw new Error(`HTTP ${r.status} ${f.p}`);
          // clé = chemin local du fichier : le jeu le retrouve quelle que soit l'origine du téléchargement
          if (r.body && canGzip() && compressible(f.p)) {
            const type = r.headers.get('content-type') ?? 'application/octet-stream';
            const gz = r.body.pipeThrough(new CompressionStream('gzip'));
            await cache.put(`/worlds/${id}/${f.p}`, new Response(gz, { headers: { 'content-type': type, [GZ_HEADER]: '1' } }));
          } else await cache.put(`/worlds/${id}/${f.p}`, r);
          break;
        } catch (err) {
          if (transfer.signal.aborted || attempt === 2) throw err;
        }
      }
      transfer.signal.throwIfAborted();
      done += f.b;
      onProgress(done, manifest.bytes);
    }
  };
  let previousCache: string | undefined;
  try {
    onProgress(0, manifest.bytes);
    await Promise.all(Array.from({ length: 6 }, () => worker().catch((err) => transfer.abort(err))));
    transfer.signal.throwIfAborted();
    await fetchGraphInto(cache, id, transfer.signal);
    const announced = (await loadCatalogue())?.zones.find((z) => z.id === id)?.pack?.version;
    transfer.signal.throwIfAborted();

    // Un seul changement de pointeur publie le pack complet, sans recopier les tuiles.
    const previous = installed()[id];
    if (previous) previousCache = previous.cache ?? cacheName(id);
    setInstalled(id, { version: manifest.version, bytes: manifest.bytes, cache: name, ...(announced ? { catalogue: announced } : {}) });
  } catch (err) {
    await caches.delete(name).catch(() => undefined);
    throw err;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
  if (previousCache) await caches.delete(previousCache).catch(() => undefined);
}

/** Application Windows : téléchargement par le Rust dans le dossier de données (progression : `pack://progress`). */
async function installOnDisk(id: string, onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<void> {
  const announced = (await loadCatalogue())?.zones.find((z) => z.id === id)?.pack?.version ?? null;
  const off = await listen<{ id: string; done: number; total: number }>('pack://progress', (p) => {
    if (p.id === id) onProgress(p.done, p.total);
  });
  const cancel = () => void invoke('pack_cancel', { id });
  signal?.addEventListener('abort', cancel);
  try {
    onProgress(0, 1);
    const p = await invoke<{ id: string; version: string; bytes: number; catalogue?: string }>('pack_install', { id, baseUrl: TILES_BASE, catalogue: announced });
    (disk ??= new Map()).set(id, { version: p.version, bytes: p.bytes, ...(p.catalogue ? { catalogue: p.catalogue } : {}) });
  } finally {
    off();
    signal?.removeEventListener('abort', cancel);
  }
}

/**
 * Demande que le stockage de l'application ne soit pas purgé : les zones téléchargées (jusqu'à 2 Go) vivent dans le
 * Cache Storage, que le navigateur peut vider sans prévenir quand le disque se remplit (stockage « au mieux »).
 * Sans effet si c'est refusé : la zone se retélécharge alors à l'ouverture.
 */
export function keepStorage(): void {
  if (inDesktop) return;
  const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  if (storage?.persist) void storage.persisted().then((p) => (p ? true : storage.persist())).catch(() => undefined);
}

/**
 * Graphe routier de la zone dans le pack : l'installateur Windows ne l'embarque pas (≈ 330 Mo pour toutes les
 * zones), il vient avec la zone et reste utilisable hors ligne. Absent du serveur : sans conséquence (le jeu le
 * redemandera, le mode monde ouvert n'existe que s'il est là).
 */
async function fetchGraphInto(cache: Cache, id: string, signal?: AbortSignal): Promise<void> {
  const path = `/worlds/${id}/graph.json`;
  const r = await fetch(`${TILES_BASE}${path}`, signal ? { signal } : {}).catch((err) => {
    if (signal?.aborted) throw err;
    return null;
  });
  if (!r?.ok || !(r.headers.get('content-type') ?? '').includes('json')) return;
  const type = r.headers.get('content-type') ?? 'application/json';
  if (r.body && canGzip()) await cache.put(path, new Response(r.body.pipeThrough(new CompressionStream('gzip')), { headers: { 'content-type': type, [GZ_HEADER]: '1' } }));
  else await cache.put(path, r);
}

/** Zones téléchargées sur cet appareil, avec la taille de leur pack (octets non compressés annoncés par le manifeste). */
export function installedPacks(): Array<{ id: string; bytes: number }> {
  return Object.entries(installed()).map(([id, v]) => ({ id, bytes: v.bytes }));
}

/** Supprime le pack d'une zone de l'appareil. */
export async function removePack(id: string): Promise<void> {
  if (inDesktop) {
    await invoke('pack_remove', { id });
    disk?.delete(id);
    setDeclined(id, true);
    return;
  }
  await withPackLock(id, undefined, async () => {
    const pack = installed()[id];
    setInstalled(id, null);
    setDeclined(id, true);
    if (hasCaches()) await caches.delete(pack?.cache ?? cacheName(id));
  });
}

/**
 * Lecture d'un fichier de monde (`/worlds/<id>/…`) : pack installé d'abord, puis le réseau
 * (tuiles sur TILES_BASE, le reste sur l'origine du jeu).
 */
export async function worldFetch(path: string): Promise<Response> {
  const hit = await packFile(path);
  if (hit) return hit;
  return fetch(path.includes('/tiles/') ? `${TILES_BASE}${path}` : path);
}

/**
 * Pack installé dont la version n'est plus celle du catalogue (zone regénérée : tuiles, parcours et graphe changés).
 * Il n'est plus lu : ses anciennes tuiles ne collaient plus aux nouveaux parcours (coureur sous le relief, 27/11/2026).
 * Hors ligne (pas de catalogue), le pack reste lu.
 */
async function packStale(id: string): Promise<boolean> {
  const cat = await loadCatalogue();
  const zone = cat?.zones.find((z) => z.id === id);
  if (!zone?.pack?.version) return false;
  const st = packState(id, zone.pack.version);
  return st.kind === 'installed' && !st.upToDate;
}

let updating: Promise<string[]> | null = null;

/** Avancement de la mise à jour automatique des zones (indicateur à l'écran, ui/packUpdateBadge.ts). */
export type PackUpdateEvent =
  | { kind: 'progress'; id: string; name: string; done: number; total: number; index: number; count: number }
  | { kind: 'finished'; updated: number; failed: number };
const packUpdateListeners = new Set<(e: PackUpdateEvent) => void>();
/** S'abonne à l'avancement des mises à jour ; rend la fonction de désabonnement. */
export function onPackUpdate(cb: (e: PackUpdateEvent) => void): () => void {
  packUpdateListeners.add(cb);
  return () => packUpdateListeners.delete(cb);
}
const emitPackUpdate = (e: PackUpdateEvent) => packUpdateListeners.forEach((cb) => cb(e));

/** Zones téléchargées dont le catalogue annonce une nouvelle version (proposées à la mise à jour au lancement). */
export async function stalePacks(): Promise<Array<{ id: string; name: string; bytes: number }>> {
  const cat = await loadCatalogue();
  if (!cat) return [];
  const out: Array<{ id: string; name: string; bytes: number }> = [];
  for (const z of cat.zones) if (z.pack?.version && (await packStale(z.id))) out.push({ id: z.id, name: z.name, bytes: z.pack.bytes });
  return out;
}

/**
 * Met à jour, en arrière-plan et l'une après l'autre, les zones choisies (proposition du lancement, acceptée par le
 * joueur). En attendant, le jeu lit ces zones sur le réseau (packStale). Rend les zones mises à jour.
 */
export function updateStalePacks(ids?: readonly string[]): Promise<string[]> {
  updating ??= (async () => {
    const stale = (await stalePacks()).filter((z) => !ids || ids.includes(z.id)).map((z) => ({ id: z.id, name: z.name, pack: { bytes: z.bytes } }));
    if (!stale.length) {
      updating = null;
      return [];
    }
    const done: string[] = [];
    let failed = 0;
    for (const [index, z] of stale.entries()) {
      emitPackUpdate({ kind: 'progress', id: z.id, name: z.name, done: 0, total: z.pack?.bytes ?? 0, index, count: stale.length });
      try {
        await installPack(z.id, (d, t) => emitPackUpdate({ kind: 'progress', id: z.id, name: z.name, done: d, total: t, index, count: stale.length }));
        done.push(z.id);
      } catch (err) {
        failed++;
        console.warn(`Mise à jour du pack ${z.id} impossible`, err);
      }
    }
    emitPackUpdate({ kind: 'finished', updated: done.length, failed });
    updating = null;
    return done;
  })();
  return updating;
}

/** Fichier du pack installé de la zone (décompressé), ou null. */
async function packFile(path: string): Promise<Response | null> {
  const m = /^\/worlds\/([^/]+)\//.exec(path);
  if (inDesktop) {
    if (!m || !disk?.has(m[1] as string)) return null;
    if (await packStale(m[1] as string)) return null;
    const r = await fetch(`${DISK}${path}`).catch(() => null);
    return r?.ok ? r : null;
  }
  const id = m?.[1];
  if (!id || !hasCaches() || !installed()[id] || await packStale(id)) return null;
  const pack = installed()[id];
  const hit = pack ? await caches.match(path, { cacheName: pack.cache ?? cacheName(id) }) : undefined;
  if (hit?.headers.get(GZ_HEADER) && hit.body) {
    const type = hit.headers.get('content-type') ?? 'application/octet-stream';
    return new Response(hit.body.pipeThrough(new DecompressionStream('gzip')), { headers: { 'content-type': type } });
  }
  return hit ?? null;
}

/**
 * Graphe routier d'une zone (`/worlds/<id>/graph.json`, de 1 à 33 Mo) : pack installé, puis les fichiers de
 * l'application ou du site, puis, dans l'application Windows qui ne l'embarque pas, le serveur des mondes.
 * Une réponse qui n'est pas du JSON (page d'accueil servie à la place d'un fichier absent) compte pour absente.
 */
export async function graphFetch(path: string): Promise<Response> {
  const pack = await packFile(path);
  if (pack) return pack;
  const isJson = (r: Response) => r.ok && (r.headers.get('content-type') ?? '').includes('json');
  const local = await fetch(path).catch(() => null);
  if (local && isJson(local)) return local;
  if (TILES_BASE) {
    const remote = await fetch(`${TILES_BASE}${path}`).catch(() => null);
    if (remote && isJson(remote)) return remote;
  }
  return local ?? new Response(null, { status: 404 });
}

/**
 * Graphe routier chargé à la demande. Un graphe pèse 15 à 35 Mo de JSON par zone : il ne sert qu'au monde ouvert, à la
 * carte du planificateur et à la mini-carte locale, donc le menu ne l'attend plus. `source.open.graph` est d'abord un
 * graphe vide ; `openGraphReady` le remplit sur place (une seule fois) et dit si le graphe est bien là.
 */
type OpenWorld = { graph: unknown };
const graphLoaders = new WeakMap<OpenWorld, () => Promise<boolean>>();
const graphLoads = new WeakMap<OpenWorld, Promise<boolean>>();

/** Graphe vide tenant lieu de graphe tant que le vrai n'est pas chargé. */
export function emptyGraph(): { formatVersion: 1; nodes: number[]; edges: never[]; attribution: string[] } {
  return { formatVersion: 1, nodes: [], edges: [], attribution: [] };
}

/** Déclare comment remplir le graphe de `open`. Un échec laisse la prochaine demande réessayer. */
export function deferOpenGraph(open: OpenWorld, load: () => Promise<boolean>): void {
  graphLoaders.set(open, load);
}

/** Vrai si le graphe de `open` se charge à la demande (qu'il soit déjà arrivé ou non : `openGraphReady` le dit). */
export function openGraphPending(open: OpenWorld | undefined): boolean {
  return !!open && graphLoaders.has(open);
}

/** Charge le graphe routier du monde s'il ne l'est pas encore. Faux : monde sans graphe, ou graphe introuvable. */
export function openGraphReady(source: { open?: OpenWorld }): Promise<boolean> {
  const open = source.open;
  if (!open) return Promise.resolve(false);
  const load = graphLoaders.get(open);
  if (!load) return Promise.resolve(true);
  let p = graphLoads.get(open);
  if (!p) {
    p = Promise.resolve().then(load).catch(() => false).then((ok) => {
      if (!ok) graphLoads.delete(open);
      return ok;
    });
    graphLoads.set(open, p);
  }
  return p;
}

/** Taille lisible (« 11 Mo », « 1,2 Go »). */
export function formatBytes(b: number, fr: boolean): string {
  const mo = b / 1e6;
  const s = mo >= 1000 ? `${(mo / 1000).toFixed(1)} ${fr ? 'Go' : tx('GB')}` : `${mo < 10 ? mo.toFixed(1) : Math.round(mo)} ${fr ? 'Mo' : tx('MB')}`;
  return s.replace('.', fr ? ',' : tx('.'));
}
