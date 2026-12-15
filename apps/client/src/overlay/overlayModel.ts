/**
 * Overlay par-dessus une vidéo : données envoyées par la sortie (main.ts, ~4 Hz) et leur mise en forme, sans DOM.
 * La fenêtre de l'app de bureau (overlay.html, `overlay:state`) et la fenêtre Picture-in-Picture du web
 * reçoivent le même `OverlayState`.
 */
import { tx } from '../i18n/index.ts';
import type { WorkoutPosition, WorkoutStep } from '@allezrobert/physics';
import type { HudFrame, HudInit } from './hudMirror.ts';

export type OverlayLang = 'fr' | 'en';

/** Étapes de la séance pour le graphique : [début (s), durée (s), cible début (W), cible fin (W), repos (0/1)]. */
export type OverlayWorkoutRow = [number, number, number, number, 0 | 1];

export interface OverlayWorkout {
  name: string;
  /** Cible ERG (W) ; null en pédalage libre ou effort max. */
  targetWatts: number | null;
  stepLabel: string;
  stepRemainingS: number;
  /** Avancement de l'étape (0–1). */
  stepProgress: number;
  nextLabel: string | null;
  elapsedS: number;
  remainingS: number;
  durationS: number;
  finished: boolean;
}

export interface OverlayRoute {
  name: string;
  /** Position sur le trajet (m), dans le même repère que les points du profil. */
  posM: number;
  gradePercent: number;
  /** Distance restante (m) : fin du parcours, fin du tour ou destination ; null en monde ouvert sans destination. */
  remainingM: number | null;
  /** Numéro du tour pour une boucle. */
  lap?: number;
}

/** Profils lourds, renvoyés toutes les quelques secondes seulement (`key` change quand ils changent de nature). */
export interface OverlayProfile {
  key: string;
  workout?: OverlayWorkoutRow[];
  /** Puissance réelle de la séance, moyenne par tranche de `traceStepS` secondes. */
  trace?: number[];
  traceStepS?: number;
  /** Profil du trajet : d0, alt0, d1, alt1… (m). */
  route?: number[];
}

export interface OverlayState {
  phase: 'ride' | 'paused' | 'idle';
  lang: OverlayLang;
  title: string;
  watts: number;
  hr?: number;
  cadence: number;
  speedKmh: number;
  elapsedS: number;
  /** Distance roulée depuis le départ (m). */
  distM: number;
  ftp: number;
  workout: OverlayWorkout | null;
  route: OverlayRoute | null;
  /** Blocs décochés dans « Éléments affichés en sortie » (ids de HUD_BLOCKS : hr, cadence, speed, time…). */
  hidden?: string[];
  profile?: OverlayProfile;
  /** Version étendue : image du vrai HUD de la sortie (hudMirror.ts), ~8 fois par seconde. */
  hud?: HudFrame;
  /** Parcours et carte du HUD : à l'ouverture, au changement de sortie ou sur demande de l'overlay. */
  hudInit?: HudInit;
}

/** Zones de puissance (fractions de FTP) et couleurs, les mêmes que les cartes de séances (ui/workoutStudio.ts). */
export const OVERLAY_ZONES = [0.55, 0.75, 0.9, 1.05, 1.2, 1.5];
export const OVERLAY_ZONE_COLORS = ['#c3cbd5', '#3b82f6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7'];

export function zoneColor(watts: number, ftp: number): string {
  const i = OVERLAY_ZONES.findIndex((z) => watts / Math.max(ftp, 1) < z);
  return OVERLAY_ZONE_COLORS[i === -1 ? 6 : i] as string;
}

/** Couleur d'une pente (%) : bleu en descente, puis vert, jaune, orange, rouge. */
export function gradeColor(g: number): string {
  return g < -1.5 ? '#3b82f6' : g < 2 ? '#22c55e' : g < 5 ? '#eab308' : g < 8 ? '#f97316' : '#ef4444';
}

/** 75 → « 1:15 », 3725 → « 1:02:05 ». */
export function fmtClock(s: number): string {
  const t = Math.max(0, Math.round(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const x = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}

/** Nombre à une décimale, virgule en français. */
export function fmt1(v: number, lang: OverlayLang): string {
  const s = (Math.round(v * 10) / 10).toFixed(1);
  return s.replace('.', lang === 'fr' ? ',' : tx('.'));
}

const STEP_LABELS: Record<WorkoutStep['kind'], [string, string]> = {
  warmup: ['Échauffement', 'Warm-up'],
  cooldown: ['Retour au calme', 'Cool-down'],
  steady: ['Palier', 'Steady'],
  ramp: ['Rampe', 'Ramp'],
  intervalOn: ['Effort', 'Interval'],
  intervalOff: ['Récupération', 'Recovery'],
  freeRide: ['Pédalage libre', 'Free ride'],
  maxEffort: ['Effort max', 'Max effort'],
};

/** Nom court d'une étape, avec le numéro de répétition (« Effort 2/5 »). */
export function stepName(st: WorkoutStep, lang: OverlayLang): string {
  const base = tx(STEP_LABELS[st.kind]?.[lang === 'fr' ? 0 : 1]) ?? '';
  return st.repeatIndex !== undefined && st.repeatCount ? `${base} ${st.repeatIndex + 1}/${st.repeatCount}` : base;
}

/** Étapes faciles, dessinées en gris (récupération, retour au calme, libre). */
export function isRestStep(st: WorkoutStep): boolean {
  return st.kind === 'intervalOff' || st.kind === 'cooldown' || st.kind === 'freeRide';
}

function stepWatts(st: WorkoutStep, ftp: number, intensity: number): number | null {
  if (st.mode !== 'erg') return null;
  const v = (st.powerStart + st.powerEnd) / 2;
  return Math.round(st.powerUnit === 'ftp' ? v * ftp * intensity : v * intensity);
}

export interface OverlayWorkoutInput {
  name: string;
  steps: readonly WorkoutStep[];
  position: WorkoutPosition;
  durationS: number;
  ftp: number;
  intensity: number;
}

/** Bloc « séance » de l'overlay d'après la position du lecteur de séance. */
export function overlayWorkout(w: OverlayWorkoutInput, lang: OverlayLang): OverlayWorkout {
  const p = w.position;
  const st = p.step;
  const next = w.steps[p.stepIndex + 1];
  const fr = lang === 'fr';
  let stepLabel = st ? stepName(st, lang) : fr ? 'Séance terminée' : tx('Workout done');
  if (st && p.targetWatts !== null && w.ftp > 0) stepLabel += ` · ${Math.round((p.targetWatts / w.ftp) * 100)} % FTP`;
  let nextLabel: string | null = null;
  if (next) {
    const nw = stepWatts(next, w.ftp, w.intensity);
    nextLabel = `${fr ? 'Ensuite' : tx('Up next')} : ${stepName(next, lang).toLowerCase()}${nw !== null ? ` · ${nw} W` : ''} · ${fmtClock(next.durationS)}`;
  } else if (st) nextLabel = fr ? 'Dernière étape' : tx('Last step');
  return {
    name: w.name,
    targetWatts: p.targetWatts === null ? null : Math.round(p.targetWatts),
    stepLabel,
    stepRemainingS: p.stepRemainingS,
    stepProgress: p.stepProgress,
    nextLabel,
    elapsedS: p.elapsedS,
    remainingS: p.remainingS,
    durationS: w.durationS,
    finished: p.finished,
  };
}

/** Lignes du graphique de séance d'après `WorkoutController.profile()` et les étapes. */
export function workoutRows(profile: ReadonlyArray<readonly [number, number, number, number]>, steps: readonly WorkoutStep[]): OverlayWorkoutRow[] {
  return profile.map(([t, d, a, b], i) => [t, d, Math.round(a), Math.round(b), steps[i] && isRestStep(steps[i]) ? 1 : 0]);
}

/** Puissance par seconde → moyenne par tranche de `stepS` secondes (W entiers). */
export function powerTrace(samples: readonly number[], stepS = 5): number[] {
  const out: number[] = [];
  for (let i = 0; i < samples.length; i += stepS) {
    const part = samples.slice(i, i + stepS);
    out.push(Math.round(part.reduce((a, w) => a + w, 0) / part.length));
  }
  return out;
}

/** Profil du trajet réduit à `max` points : [d0, alt0, d1, alt1…] arrondis au mètre (altitude au dixième). */
export function routeProfile(points: ReadonlyArray<{ d: number; y: number }>, max = 240): number[] {
  const out: number[] = [];
  if (!points.length) return out;
  const step = Math.max(1, (points.length - 1) / (max - 1));
  for (let f = 0; ; f += step) {
    const i = Math.min(Math.round(f), points.length - 1);
    const p = points[i]!;
    out.push(Math.round(p.d), Math.round(p.y * 10) / 10);
    if (i >= points.length - 1) break;
  }
  return out;
}

/** Dénivelé positif (m) du profil entre `fromM` et la fin. */
export function climbAhead(profile: readonly number[], fromM: number): number {
  let up = 0;
  for (let i = 2; i < profile.length; i += 2) {
    const d0 = profile[i - 2]!;
    const d1 = profile[i]!;
    if (d1 <= fromM) continue;
    const a0 = profile[i - 1]!;
    const a1 = profile[i + 1]!;
    // Premier tronçon coupé à la position.
    const start = d0 < fromM && d1 > d0 ? a0 + ((a1 - a0) * (fromM - d0)) / (d1 - d0) : a0;
    up += Math.max(0, a1 - start);
  }
  return up;
}
