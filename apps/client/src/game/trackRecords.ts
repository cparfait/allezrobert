import { isTrackRoute, trackVenue } from '../world/lands/velodromes.ts';
import type { SoloKind, Split } from './trackTimed.ts';

/** Records personnels de piste (stockage local), un par vélodrome et par épreuve. */
export interface TrackRecord {
  /** Temps (s) ; pour l'heure : 3600. */
  timeS: number;
  distM: number;
  date: string;
  splits: Array<Pick<Split, 'distM' | 't'>>;
  /** Distance parcourue à chaque seconde (fantôme). */
  table: number[];
}

const key = (routeId: string, kind: SoloKind | 'team' | 'sprint200') => `ar.track.${trackVenue(routeId)?.route ?? routeId}.${kind}`;

export function readTrackRecord(routeId: string, kind: SoloKind | 'team' | 'sprint200'): TrackRecord | null {
  try {
    const raw = localStorage.getItem(key(routeId, kind));
    const r = raw ? (JSON.parse(raw) as TrackRecord) : null;
    return r && Number.isFinite(r.timeS) && Array.isArray(r.table) ? r : null;
  } catch {
    return null;
  }
}

/** Meilleur : temps le plus court, ou plus grande distance pour l'heure. */
export function beats(kind: SoloKind | 'team' | 'sprint200', a: Pick<TrackRecord, 'timeS' | 'distM'>, b: Pick<TrackRecord, 'timeS' | 'distM'> | null): boolean {
  return !b || (kind === 'hour' ? a.distM > b.distM : a.timeS < b.timeS);
}

/** Enregistre si c'est un record plausible (moins de 80 km/h de moyenne) ; rend l'ancien record et le verdict. */
export function saveTrackRecord(routeId: string, kind: SoloKind | 'team' | 'sprint200', r: Omit<TrackRecord, 'date'>): { previous: TrackRecord | null; record: boolean } {
  const previous = readTrackRecord(routeId, kind);
  const ok = isTrackRoute(routeId) && r.timeS > 0 && r.distM / r.timeS < 80 / 3.6 && beats(kind, r, previous);
  if (ok) {
    try {
      localStorage.setItem(key(routeId, kind), JSON.stringify({
        ...r,
        table: r.table.map((d) => Math.round(d * 10) / 10),
        splits: r.splits.map((s) => ({ distM: Math.round(s.distM * 10) / 10, t: Math.round(s.t * 1000) / 1000 })),
        date: new Date().toISOString(),
      }));
    } catch {
      // Stockage plein ou interdit : le record reste affiché pour cette fois.
    }
  }
  return { previous, record: ok };
}
