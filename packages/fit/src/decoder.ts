/**
 * Lecture d'un fichier FIT d'activité (SDK officiel Garmin) côté jeu : points horodatés de la sortie, pour la
 * remettre dans l'historique (sortie effacée, fichier exporté plus tôt). Le serveur relit le même fichier de son côté
 * (apps/server/src/activities/fit-import.ts) ; ici, seulement ce qu'il faut pour le résumé local.
 */
import { Decoder, Stream } from '@garmin/fitsdk';

export interface DecodedFitPoint {
  /** Horodatage (ms). */
  t: number;
  distanceM: number;
  speedMs: number;
  altitudeM: number;
  watts?: number;
  hr?: number;
  cadence?: number;
}

export interface DecodedFit {
  /** Début de la sortie (ms) : `start_time` de la session, sinon premier point. */
  startT: number;
  points: DecodedFitPoint[];
}

export class FitDecodeError extends Error {}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const time = (v: unknown): number | undefined => (v instanceof Date ? v.getTime() : undefined);

export function decodeActivityFit(bytes: Uint8Array): DecodedFit {
  if (bytes.length < 14) throw new FitDecodeError('Fichier FIT trop court');
  const decoder = new Decoder(Stream.fromByteArray(Array.from(bytes)));
  if (!decoder.isFIT()) throw new FitDecodeError("Ce fichier n'est pas un FIT");
  if (!decoder.checkIntegrity()) throw new FitDecodeError('Fichier FIT corrompu (CRC)');
  const { messages, errors } = decoder.read({ convertTypesToStrings: false }) as unknown as {
    messages: Record<string, Array<Record<string, unknown>> | undefined>;
    errors: unknown[];
  };
  if (errors.length) throw new FitDecodeError('Fichier FIT illisible');
  const points: DecodedFitPoint[] = [];
  for (const m of messages.recordMesgs ?? []) {
    const t = time(m.timestamp);
    if (t === undefined) continue;
    const p: DecodedFitPoint = {
      t,
      distanceM: num(m.distance) ?? points.at(-1)?.distanceM ?? 0,
      speedMs: num(m.enhancedSpeed) ?? num(m.speed) ?? 0,
      altitudeM: num(m.enhancedAltitude) ?? num(m.altitude) ?? points.at(-1)?.altitudeM ?? 0,
    };
    const w = num(m.power);
    if (w !== undefined) p.watts = w;
    const hr = num(m.heartRate);
    if (hr !== undefined && hr > 0) p.hr = hr;
    const c = num(m.cadence);
    if (c !== undefined) p.cadence = c;
    points.push(p);
  }
  if (points.length === 0) throw new FitDecodeError('Aucun point horodaté dans le FIT');
  points.sort((a, b) => a.t - b.t);
  const session = messages.sessionMesgs?.[0] ?? {};
  return { startT: time(session.startTime) ?? points[0]!.t, points };
}
