import {
  WorkoutRunner,
  parseWorkoutFile,
  ftpTestWorkout,
  ftpFromRampTest,
  ftpFrom20MinTest,
  meanMaxPower,
  workoutDuration,
  stepTargetWatts,
  WORKOUT_LIBRARY,
  type FtpTestProtocol,
  type Workout,
  type WorkoutPosition,
} from '@allezrobert/physics';
import { workoutText } from './workoutText.ts';

export type WorkoutKind = 'file' | 'library' | FtpTestProtocol;

/** Test FTP (rampe, rampe douce, 20 min) ? */
export const isFtpTestKind = (k: WorkoutKind): k is FtpTestProtocol => k === 'ramp' || k === 'rampLite' || k === 'ftp20';
const isRampKind = (k: WorkoutKind) => k === 'ramp' || k === 'rampLite';

/** Rampe : fin automatique quand la puissance reste sous `RAMP_FAIL_RATIO` × la cible pendant `RAMP_FAIL_S` secondes. */
export const RAMP_FAIL_S = 15;
export const RAMP_FAIL_RATIO = 0.85;
/** Rampe : paliers complets minimum pour un résultat (en dessous, l'effort est trop court pour estimer une FTP). */
export const RAMP_MIN_STEPS = 3;

/** Comment le test s'est terminé : fin des étapes, palier non tenu, sortie quittée en plein test. */
export type FtpTestEnd = 'completed' | 'failed' | 'quit';

/** Estimation affichée pendant le test : FTP estimée et sur quoi elle repose. */
export interface LiveFtpEstimate {
  ftp: number;
  /** Rampe : meilleure minute (W) ; 20 min : moyenne de l'effort en cours (W). */
  basisWatts: number;
  basis: 'bestMinute' | 'average20';
}

/**
 * Séance structurée pendant la sortie : consigne ERG envoyée au home trainer (corrigée par
 * le power match côté DeviceManager), messages, et, pour les tests FTP, fin automatique de la
 * rampe, estimation en direct et estimation finale.
 */
export class WorkoutController {
  readonly runner: WorkoutRunner;
  readonly kind: WorkoutKind;
  readonly workout: Workout;
  position: WorkoutPosition;
  /** Puissance mesurée, un échantillon par seconde de séance. */
  private readonly watts: number[] = [];
  private lastMessages = '';
  onMessage?: (text: string) => void;
  /** Fin de la séance ; pour un test FTP, `ftpEstimate` est null si l'effort ne permet pas d'estimer. */
  onFinished?: (ftpEstimate: number | null, end: FtpTestEnd) => void;
  private finishedNotified = false;
  /** Test terminé avant la fin des étapes (palier non tenu ou sortie quittée). */
  private endedEarly = false;
  /** Rampe : instant (s) où la puissance est passée sous le seuil de fin, null au-dessus. */
  private belowSince: number | null = null;
  /** Début (s) des paliers de la rampe, ou de l'effort libre du test 20 min. */
  private readonly effortStartS: number;
  private readonly effortDurationS: number;

  /**
   * `file` : séance importée ; `library` : séance intégrée dont `presetId` est l'identifiant ;
   * `ramp`, `rampLite`, `ftp20` : tests FTP. `intensity` (0,8–1,2) multiplie toutes les cibles des
   * séances ; les tests FTP l'ignorent.
   */
  constructor(kind: WorkoutKind, ftpWatts: number, file?: { name: string; content: string }, presetId?: string, intensity = 1) {
    this.kind = kind;
    const preset = WORKOUT_LIBRARY.find((w) => w.id === presetId);
    if (kind === 'library' && !preset) throw new Error(`Séance intégrée inconnue : ${presetId}`);
    this.workout = isFtpTestKind(kind)
      ? ftpTestWorkout(kind)
      : kind === 'library'
        ? (preset as (typeof WORKOUT_LIBRARY)[number]).build()
        : parseWorkoutFile((file as { name: string }).name, (file as { content: string }).content);
    if (kind !== 'file') this.workout = { ...this.workout, name: workoutText(this.workout.name) };
    this.runner = new WorkoutRunner(this.workout, { ftpWatts, intensity: isFtpTestKind(kind) ? 1 : clampWorkoutIntensity(intensity) });
    this.position = this.runner.at(0);
    // Rampe : les paliers suivent l'échauffement ; 20 min : l'étape d'effort libre.
    const effortIdx = isRampKind(kind) ? 1 : kind === 'ftp20' ? this.workout.steps.findIndex((s) => s.kind === 'freeRide') : -1;
    this.effortStartS = effortIdx >= 0 ? this.runner.stepStartS(effortIdx) : 0;
    this.effortDurationS = effortIdx >= 0 ? (isRampKind(kind) ? this.runner.totalDurationS - this.effortStartS : (this.workout.steps[effortIdx]?.durationS ?? 0)) : 0;
  }

  get durationS(): number {
    return workoutDuration(this.workout);
  }

  /** Test FTP terminé (fin des étapes, palier non tenu ou sortie quittée). */
  get ended(): boolean {
    return this.finishedNotified;
  }

  /** Puissance mesurée, une valeur par seconde depuis le départ de la séance (bilan du test FTP). */
  get powerSamples(): readonly number[] {
    return this.watts;
  }

  /** Début (s) des paliers de la rampe ou de l'effort libre du test 20 min (0 hors test). */
  get effortStart(): number {
    return this.effortStartS;
  }

  /**
   * Horloge propre de la séance (idée Tour du Pain) : elle attend le premier coup de pédale, et « Passer le bloc »
   * l'avance d'un coup. Temps de séance = temps de sortie − attente au départ + temps sauté.
   */
  private waitS = 0;
  private skippedS = 0;
  /** Le coureur a donné ses premiers coups de pédale : la séance a démarré. */
  started = false;
  /** Départ en douceur de l'ERG : instant (temps de sortie) où les jambes ont (re)commencé à tourner. */
  private softFromS: number | null = null;
  /** Instant (temps de sortie) depuis lequel le coureur ne pédale plus ; null s'il pédale. */
  private idleSinceS: number | null = null;
  private lastElapsedS = 0;
  /** Changement d'étape : instant de fin de l'étape précédente, en temps de sortie (un tour du FIT par étape). */
  onStepChange?: (stepIndex: number, rideElapsedS: number) => void;
  private lastStepIndex = 0;

  /** Temps de séance (s) pour un temps de sortie donné. */
  workoutTime(rideElapsedS: number): number {
    return Math.max(0, rideElapsedS - this.waitS + this.skippedS);
  }

  /** Étape suivante disponible (la séance n'est ni finie ni à sa dernière étape terminée) ? */
  get canSkip(): boolean {
    return !this.endedEarly && !this.position.finished && this.started && !isFtpTestKind(this.kind);
  }

  /** Secondes restantes dans l'étape en cours. */
  get stepRemainingS(): number {
    return this.position.finished ? 0 : this.position.stepRemainingS;
  }

  /** Passe au début de l'étape suivante. Rend false si rien à passer. */
  skipStep(): boolean {
    if (!this.canSkip) return false;
    const next = this.runner.stepStartS(this.position.stepIndex + 1);
    this.skippedS += Math.max(0, next - this.workoutTime(this.lastElapsedS)) + 0.001;
    return true;
  }

  /** Avance la séance ; renvoie la consigne ERG (W) ou null (pédalage libre en simulation). */
  update(elapsedS: number, measuredWatts: number): number | null {
    if (this.endedEarly) return null;
    const dt = Math.max(0, elapsedS - this.lastElapsedS);
    this.lastElapsedS = elapsedS;
    const pedalling = measuredWatts >= PEDAL_START_W;
    // Séance pas encore lancée : on attend le premier coup de pédale, le home trainer reste léger.
    if (!this.started) {
      if (!pedalling) {
        this.waitS += dt;
        this.position = this.runner.at(0);
        return null;
      }
      this.started = true;
      this.softFromS = elapsedS;
    }
    // Arrêt de pédalage de plus de quelques secondes : à la reprise, l'ERG remonte en douceur (pas de mur sous les jambes).
    if (!pedalling) this.idleSinceS ??= elapsedS;
    else {
      if (this.idleSinceS !== null && elapsedS - this.idleSinceS >= ERG_IDLE_RESET_S) this.softFromS = elapsedS;
      this.idleSinceS = null;
    }
    const t = this.workoutTime(elapsedS);
    this.position = this.runner.at(t);
    if (this.position.stepIndex !== this.lastStepIndex) {
      this.lastStepIndex = this.position.stepIndex;
      this.onStepChange?.(this.position.stepIndex, elapsedS);
    }
    const target = this.track(t, measuredWatts);
    if (target === null) return null;
    if (this.idleSinceS !== null && elapsedS - this.idleSinceS >= ERG_IDLE_RESET_S) return null;
    return softErgTarget(target, this.softFromS === null ? Infinity : elapsedS - this.softFromS);
  }

  /** Suivi de la séance au temps de séance `elapsedS` (messages, fin de rampe, fin) ; rend la consigne brute. */
  private track(elapsedS: number, measuredWatts: number): number | null {
    if (Math.floor(elapsedS) > this.watts.length - 1) this.watts.push(measuredWatts);
    const msg = this.position.messages.join(' · ');
    if (msg && msg !== this.lastMessages) this.onMessage?.(msg);
    this.lastMessages = msg;
    // Rampe : palier non tenu pendant 15 s (le coureur ne suit plus la consigne) → fin du test.
    if (isRampKind(this.kind) && !this.position.finished && elapsedS >= this.effortStartS && this.position.targetWatts) {
      if (measuredWatts < RAMP_FAIL_RATIO * this.position.targetWatts) {
        this.belowSince ??= elapsedS;
        if (elapsedS - this.belowSince >= RAMP_FAIL_S) {
          this.endEarly('failed');
          return null;
        }
      } else this.belowSince = null;
    }
    if (this.position.finished && !this.finishedNotified) {
      this.finishedNotified = true;
      this.onFinished?.(this.ftpEstimate(), 'completed');
    }
    return this.position.mode === 'erg' ? this.position.targetWatts : null;
  }

  /**
   * Sortie quittée en plein test : termine le test et rend son résultat (null si l'effort est trop court).
   * Sans effet sur une séance ordinaire ou un test déjà terminé.
   */
  stop(): number | null {
    if (!isFtpTestKind(this.kind) || this.finishedNotified) return null;
    return this.endEarly('quit');
  }

  private endEarly(end: Exclude<FtpTestEnd, 'completed'>): number | null {
    this.endedEarly = true;
    this.finishedNotified = true;
    this.belowSince = null;
    const ftp = this.ftpEstimate();
    this.onFinished?.(ftp, end);
    return ftp;
  }

  /** Secondes d'effort mesurées depuis le début des paliers (rampe) ou de l'effort libre (20 min). */
  private effortSamples(): number[] {
    return this.watts.slice(Math.ceil(this.effortStartS), Math.ceil(this.effortStartS + this.effortDurationS));
  }

  /**
   * Estimation de FTP pour les tests, ou null si l'effort ne suffit pas :
   * rampe : 75 % de la meilleure minute, au moins `RAMP_MIN_STEPS` paliers complets ;
   * 20 min : 95 % de la moyenne des 20 minutes, effort libre complet.
   */
  ftpEstimate(): number | null {
    if (isRampKind(this.kind)) {
      const effort = this.effortSamples();
      if (effort.length < RAMP_MIN_STEPS * 60) return null;
      const ftp = Math.round(ftpFromRampTest(effort));
      return ftp > 0 ? ftp : null;
    }
    if (this.kind === 'ftp20') {
      const effort = this.effortSamples();
      if (effort.length < 1200) return null;
      const ftp = Math.round(ftpFrom20MinTest(effort));
      return ftp > 0 ? ftp : null;
    }
    return null;
  }

  /** Estimation en direct pendant l'effort du test (null avant une minute d'effort, ou hors test). */
  liveEstimate(): LiveFtpEstimate | null {
    if (!isFtpTestKind(this.kind)) return null;
    const effort = this.effortSamples();
    if (effort.length < 60) return null;
    if (isRampKind(this.kind)) {
      const best = meanMaxPower(effort, 60);
      return { ftp: Math.round(0.75 * best), basisWatts: Math.round(best), basis: 'bestMinute' };
    }
    const avg = effort.reduce((a, w) => a + w, 0) / effort.length;
    return { ftp: Math.round(0.95 * avg), basisWatts: Math.round(avg), basis: 'average20' };
  }

  /** Profil de la séance pour le HUD : [début (s), durée (s), cible début (W), cible fin (W)]. */
  profile(ftpWatts: number): Array<[number, number, number, number]> {
    let t = 0;
    const k = this.runner.intensity;
    return this.workout.steps.map((s) => {
      const a0 = stepTargetWatts(s, 0, ftpWatts);
      const a = a0 === null ? ftpWatts * 0.5 : a0 * k;
      const b1 = stepTargetWatts(s, 1, ftpWatts);
      const b = b1 === null ? a : b1 * k;
      const row: [number, number, number, number] = [t, s.durationS, a, b];
      t += s.durationS;
      return row;
    });
  }
}

/** Puissance (W) au-delà de laquelle le coureur pédale : départ de la séance. */
export const PEDAL_START_W = 25;
/** Durée du départ en douceur de l'ERG (s) : la consigne monte de ERG_SOFT_FLOOR à la cible. */
export const ERG_SOFT_S = 6;
/** Plancher de la consigne au tout début du départ en douceur (fraction de la cible). */
const ERG_SOFT_FLOOR = 0.35;
/** Arrêt de pédalage (s) au-delà duquel la reprise repart en douceur ; la consigne est relâchée pendant l'arrêt. */
export const ERG_IDLE_RESET_S = 3;

/** Consigne ERG pendant le départ en douceur (`sinceS` secondes après que les jambes ont recommencé à tourner). */
export function softErgTarget(target: number, sinceS: number): number {
  if (!(sinceS < ERG_SOFT_S)) return target;
  const f = ERG_SOFT_FLOOR + (1 - ERG_SOFT_FLOOR) * Math.max(0, sinceS) / ERG_SOFT_S;
  return Math.round(target * f);
}

/** Bornes de l'intensité réglable des séances (80–120 %, pas de 5 %). */
export const WORKOUT_INTENSITY_MIN = 0.8;
export const WORKOUT_INTENSITY_MAX = 1.2;

/** Intensité ramenée dans les bornes et au pas de 5 % ; 1 si la valeur est absente ou invalide. */
export function clampWorkoutIntensity(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 1;
  const r = Math.round(n * 20) / 20;
  return Math.min(WORKOUT_INTENSITY_MAX, Math.max(WORKOUT_INTENSITY_MIN, r));
}

/** Protocole de test FTP valide (réglage absent ou inconnu : rampe standard). */
export function ftpTestProtocolOf(v: unknown): FtpTestProtocol {
  return v === 'rampLite' || v === 'ftp20' ? v : 'ramp';
}
