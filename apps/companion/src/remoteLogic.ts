/** Télécommande des menus : règles sans écran (testées dans test/remote.test.ts). */
import type { PairNavAction } from '@allezrobert/shared';

/** Distance (px) à partir de laquelle un glissement compte comme un geste. */
export const PAD_SWIPE_PX = 34;
/** Doigt gardé posé après un glissement : attente puis cadence de répétition (ms). */
export const PAD_HOLD = { delayMs: 500, everyMs: 300 } as const;

/** Direction d'un glissement, ou null s'il est trop court. */
export function padSwipe(dx: number, dy: number): PairNavAction | null {
  if (Math.hypot(dx, dy) < PAD_SWIPE_PX) return null;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
}

/**
 * Toucher sans glisser, en position relative dans la zone (0–1) : sur une flèche du bord, un cran dans sa direction ;
 * au centre, Valider.
 */
export function padTap(x: number, y: number): PairNavAction {
  if (y < 0.22) return 'up';
  if (y > 0.72) return 'down';
  if (x < 0.25) return 'left';
  if (x > 0.75) return 'right';
  return 'ok';
}

/** « Intensité des cibles 100 % » → ['Intensité des cibles', '100 %'] ; sans valeur finale : [texte, '']. */
export function splitAdjust(label: string): [string, string] {
  const m = /^(.*?)\s*([−-]?\d[\d\s.,]*\s*%?)$/.exec(label.trim());
  return m && m[1] ? [m[1], m[2]!.trim()] : [label.trim(), ''];
}

/** Exercices du tutoriel : geste attendu à chaque étape (même ordre que les textes `rmSteps`). */
export const TUTO_STEPS: readonly (PairNavAction | 'hold')[] = ['right', 'down', 'hold', 'ok', 'back', 'tabNext', 'plus'];

/** Le geste fait-il réussir l'étape ? (« hold » : au moins une répétition après un glissement.) */
export function tutoMatches(step: PairNavAction | 'hold', action: PairNavAction, repeated: boolean): boolean {
  return step === 'hold' ? repeated : step === action && !repeated;
}
