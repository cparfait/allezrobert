/**
 * Fichier FIT d'une sortie (positions GPS reconstruites depuis le repère monde), sans dépendance à l'interface :
 * utilisable par le bilan, l'historique, la récupération d'une sortie et les tests.
 */
import { encodeActivity, buildActivity } from '@allezrobert/fit';
import { worldToWgs84, type Activity, type ActivityRecord } from '@allezrobert/shared';
import type { RideSession } from './ride.ts';
import { activityTitle } from './virtualRide.ts';

/**
 * FIT de la sortie : une `RideSession` ou un brouillon relu (départ, mesures, tours). Un échauffement sur place
 * (`warmupRecords`) devient le premier tour, avant la sortie : le fichier commence alors au début de l'échauffement
 * et les distances de la sortie suivent sa distance virtuelle (comme sur des rouleaux).
 */
export function rideToFit(ride: FitRide, opts: FitRideOptions): Uint8Array {
  return encodeActivity(rideActivity(ride, opts), { productName: 'Allez Robert !' });
}

type FitRide = Pick<RideSession, 'startT' | 'records' | 'lapTimes'> & { warmupRecords?: readonly ActivityRecord[] };
type FitRideOptions = { name: string; massKg: number; ftp: number; originL93?: { x: number; y: number }; skipStrava: boolean };

/** Activité (tours, mesures) avant encodage FIT : voir `rideToFit`. */
export function rideActivity(ride: FitRide, opts: FitRideOptions): Activity {
  const warm = ride.warmupRecords ?? [];
  const warmDist = warm.at(-1)?.distanceM ?? 0;
  const all = warm.length ? [...warm, ...ride.records.map((r) => ({ ...r, distanceM: r.distanceM + warmDist }))] : ride.records;
  const lapTimes = warm.length ? [warm.at(-1)!.t, ...ride.lapTimes] : ride.lapTimes;
  const startT = warm.length ? Math.min(warm[0]!.t - 1000, ride.startT) : ride.startT;
  const records: ActivityRecord[] = all.map((r) => {
    const rec = r as ActivityRecord & { x?: number; z?: number };
    const out: ActivityRecord = { ...rec };
    delete (out as { x?: number }).x;
    delete (out as { z?: number }).z;
    if (opts.originL93 && rec.x !== undefined && rec.z !== undefined) {
      const g = worldToWgs84(rec.x, rec.z, opts.originL93);
      out.lat = g.lat;
      out.lon = g.lon;
    }
    return out;
  });
  const activity = buildActivity(
    { id: `ar-${ride.startT}`, name: activityTitle(opts.name, opts.originL93), subSport: 'virtualActivity', deviceName: 'Allez Robert !', riderMassKg: opts.massKg, ftpWatts: opts.ftp, skipStrava: opts.skipStrava, startT },
    records,
    lapTimes,
  );
  return activity;
}

