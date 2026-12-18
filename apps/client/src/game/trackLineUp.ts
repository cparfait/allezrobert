import type { TrackEventKind } from './trackRace.ts';
import { TRACK_LANES } from './trackLanes.ts';

/**
 * Places au départ des épreuves de piste, d'après le règlement UCI (titre III) :
 * - keirin (3.2.138) : côte à côte sur la ligne, chacun tenu par un assistant ;
 * - peloton (3.2.120) : une moitié le long de la balustrade, l'autre en file dans le couloir des sprinteurs ;
 * - américaine (3.2.163) : pareil, la file de la corde est tenue ;
 * - poursuite par équipes (3.2.092) : en biais, à un mètre l'un de l'autre (teamLateral), tenus.
 * Calcul pur (test/trackGames.test.ts).
 */
export interface StartSlot {
  /** Avance sur la ligne de départ (m). */
  dM: number;
  lateral: number;
  held: boolean;
}

/** Deux vélos dans une file (m), file du couloir des sprinteurs et de la balustrade. */
const FILE_GAP_M = 2.4;
const LOW = (TRACK_LANES.black + TRACK_LANES.red) / 2;
const RAIL = TRACK_LANES.top + 0.4;
/** Coureurs placés devant le joueur dans sa file, au plus (il ne part pas loin derrière un grand peloton). */
const AHEAD = 3;

/** Place du joueur, puis des `n` autres. `draw` (0 à 1) : tirage au sort de la place au keirin. */
export function lineUp(kind: TrackEventKind, n: number, draw: number): [StartSlot, ...StartSlot[]] {
  if (kind === 'keirin') {
    const slots = Array.from({ length: n + 1 }, (_, i): StartSlot => ({ dM: 0, lateral: -1.8 + i * Math.min(0.95, 4.75 / Math.max(1, n)), held: true }));
    const [me] = slots.splice(Math.min(n, Math.floor(draw * (n + 1))), 1);
    return [me!, ...slots];
  }
  const low = Math.floor(n / 2), rail = n - low;
  const held = kind === 'madison';
  const mine = Math.min(AHEAD, low);
  const file = (count: number, from: number, lateral: number, isHeld: boolean): StartSlot[] => Array.from({ length: count }, (_, i) => ({ dM: from - i * FILE_GAP_M, lateral, held: isHeld }));
  const lowFile = file(low + 1, mine * FILE_GAP_M, LOW, held);
  const [me] = lowFile.splice(mine, 1);
  return [me!, ...lowFile, ...file(rail, (Math.min(AHEAD, rail - 1) + 0.5) * FILE_GAP_M, RAIL, false)];
}

/** Poursuite par équipes : place sur la largeur du i-ème coureur, en biais depuis la corde. */
export function teamLateral(i: number): number {
  return TRACK_LANES.black + i;
}
