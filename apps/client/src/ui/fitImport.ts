/**
 * Remise d'une sortie dans l'historique depuis son fichier .fit (sortie effacée, fichier exporté plus tôt) : le fichier
 * est relu ici pour le résumé local (distance, durée, puissance, records), puis envoyé tel quel sur le compte, sans
 * repartir vers Strava. Même identifiant qu'à l'origine (`ar-<début>`) : une sortie encore présente est remplacée,
 * pas doublée.
 */
import { decodeActivityFit, type DecodedFit } from '@allezrobert/fit';
import type { TrainingSample } from '@allezrobert/physics';
import { rideHistory } from '../data/history/instance.ts';
import type { RideInput } from '../data/history/index.ts';
import { uploadRideFit } from './rideExports.ts';

/** Au-delà de cet arrêt (s), un trou entre deux points n'est pas compté comme du temps de roulage. */
const GAP_S = 5;

/** Résumé local d'une sortie lue dans un .fit : échantillons à 1 Hz, temps de roulage, dénivelé positif. */
export function rideInputFromFit(fit: DecodedFit, name: string, ftpWatts: number): RideInput {
  const pts = fit.points;
  const first = pts[0]!;
  const last = pts.at(-1)!;
  const durationS = Math.max(0, Math.round((last.t - fit.startT) / 1000));
  const samples: TrainingSample[] = [];
  let movingS = 0;
  let elevationM = 0;
  let j = 0;
  const t0 = first.t;
  const n = Math.max(1, Math.round((last.t - t0) / 1000) + 1);
  for (let s = 0; s < n; s++) {
    const t = t0 + s * 1000;
    while (j + 1 < pts.length && pts[j + 1]!.t <= t) j++;
    const p = pts[j]!;
    const fresh = t - p.t <= GAP_S * 1000;
    const sample: TrainingSample = {};
    if (fresh && p.watts !== undefined) sample.watts = p.watts;
    if (fresh && p.hr !== undefined) sample.hr = p.hr;
    if (fresh && p.cadence !== undefined) sample.cadence = p.cadence;
    samples.push(sample);
    if (fresh && p.speedMs > 0.5) movingS++;
  }
  for (let i = 1; i < pts.length; i++) {
    const d = pts[i]!.altitudeM - pts[i - 1]!.altitudeM;
    if (d > 0) elevationM += d;
  }
  return {
    startT: fit.startT,
    name,
    routeId: null,
    kind: 'free',
    durationS,
    movingS,
    distanceM: Math.max(0, last.distanceM),
    elevationM: Math.round(elevationM),
    ftpWatts,
    samples,
  };
}

export interface FitImportResult {
  /** Sortie remise dans l'historique local. */
  clientId: string;
  /** Fichier aussi gardé sur le compte (false : hors ligne, déconnecté ou refusé ; la sortie reste en local). */
  onAccount: boolean;
}

/** Lit `file` (.fit), remet la sortie dans l'historique et envoie le fichier sur le compte (sans Strava). */
export async function importRideFit(file: Blob, opts: { name: string; ftpWatts: number; loggedIn: boolean }): Promise<FitImportResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const input = rideInputFromFit(decodeActivityFit(bytes), opts.name, opts.ftpWatts);
  const ride = await rideHistory.recordRide(input);
  let onAccount = false;
  if (opts.loggedIn) {
    const up = await uploadRideFit(bytes, { name: ride.name, skipStrava: true, clientRideId: ride.clientId, kind: ride.kind, ftp: opts.ftpWatts });
    onAccount = !!up;
    if (up) await rideHistory.updateRide(ride.clientId, { hasFit: true });
  }
  return { clientId: ride.clientId, onAccount };
}
