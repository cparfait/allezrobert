/**
 * Maillot à pois de la semaine : premier du classement hebdomadaire d'une montée (efforts depuis
 * lundi 00:00, heure de Paris ; à temps égal, le premier arrivé), lu sur le serveur au départ d'une
 * montée pour l'annoncer en jeu. Une lecture par montée et par sortie ; hors ligne ou en cas
 * d'erreur, rien (null) : l'annonce est simplement sautée.
 */
import { rankRouteId } from '@allezrobert/shared';
import { getLang, type Lang, tx } from '../i18n/index.ts';

/** Porteur du maillot à pois de la semaine sur une montée. */
export interface KomWeekLeader {
  name: string;
  /** Meilleur temps de la semaine, en secondes. */
  timeS: number;
  /** C'est toi (compte connecté). */
  me: boolean;
}

/** Lectures de la sortie en cours, par itinéraire classé et montée (promesse partagée). */
const cache = new Map<string, Promise<KomWeekLeader | null>>();

/** Oublie les lectures : à appeler au début de chaque sortie. */
export function clearKomWeekCache(): void {
  cache.clear();
}

/**
 * Porteur du maillot à pois de la semaine sur la montée `segmentId` de l'itinéraire `routeId`
 * (boucle partie d'ailleurs : même classement que la boucle), ou null (personne cette semaine,
 * hors ligne, serveur en erreur). `base` et `fetchFn` : pour les tests.
 */
export function weeklyKomLeader(routeId: string, segmentId: string, opts: { base?: string; fetchFn?: typeof fetch } = {}): Promise<KomWeekLeader | null> {
  const rank = rankRouteId(routeId);
  const key = `${rank}|${segmentId}`;
  let p = cache.get(key);
  if (!p) {
    p = fetchLeader(rank, segmentId, opts);
    cache.set(key, p);
  }
  return p;
}

async function fetchLeader(routeId: string, segmentId: string, opts: { base?: string; fetchFn?: typeof fetch }): Promise<KomWeekLeader | null> {
  if (routeId === 'open' || routeId.startsWith('itineraire-')) return null; // jamais classés
  try {
    const base = opts.base ?? (await import('../ui/account.ts')).apiBase();
    const res = await (opts.fetchFn ?? fetch)(`${base}/segments/${encodeURIComponent(routeId)}/${encodeURIComponent(segmentId)}/leaderboard?period=week&limit=1`, { credentials: 'include' });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ name?: unknown; bestMs?: unknown; me?: unknown }>;
    const top = Array.isArray(rows) ? rows[0] : undefined;
    if (!top || typeof top.name !== 'string' || typeof top.bestMs !== 'number' || !(top.bestMs > 0)) return null;
    return { name: top.name, timeS: top.bestMs / 1000, me: top.me === true };
  } catch {
    return null;
  }
}

/** Durée lisible : 4:32, 1:02:05. */
function clock(s: number): string {
  const t = Math.round(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Annonce courte au départ de la montée : « ⛰ Maillot à pois de la semaine : Lucie, 4:32 ». */
export function komWeekToast(leader: KomWeekLeader, lang: Lang = getLang()): string {
  const t = clock(leader.timeS);
  if (leader.me) return lang === 'fr' ? `⛰ Tu portes le maillot à pois cette semaine (${t})` : tx`⛰ You wear the polka-dot jersey this week (${t})`;
  return lang === 'fr' ? `⛰ Maillot à pois de la semaine : ${leader.name}, ${t}` : tx`⛰ Polka-dot jersey of the week: ${leader.name}, ${t}`;
}
