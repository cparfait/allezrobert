/**
 * Vitesses simulées en mode ERG, pour les trainers qui ne savent pas simuler une pente (FTMS sans
 * « Indoor Bike Simulation ») mais acceptent une puissance cible.
 *
 * Idée reprise d'Incyclist (mode « Simulated » de modes/antble-smarttrainer.ts, licence MIT, © 2021 Incyclist ;
 * voir packages/devices/THIRD_PARTY_NOTICES.md) : la vitesse du vélo virtuel découle de la cadence et du braquet,
 *
 *   v = cadence/60 · braquet · circonférence,
 *
 * et la consigne ERG est la puissance qu'il faudrait sur la route à cette vitesse :
 *
 *   P = v · (m·g·(sin θ + Crr·cos θ) + cw·(v + vent)·|v + vent|).
 *
 * Plus de cadence ou rapport plus dur → plus de puissance, comme dehors. Sans braquet connu (vitesses virtuelles
 * coupées), la vitesse donnée par le trainer prend le relais. Cadence lissée (≈ 1 s), consigne renvoyée au plus
 * une fois par seconde et seulement si elle change d'au moins 2 W.
 */
import type { TrainerCommand } from '@allezrobert/shared';

const GRAVITY = 9.80665;

type SimulationCommand = Extract<TrainerCommand, { kind: 'simulation' }>;

export interface SimulatedErgOptions {
  /** Intervalle minimal entre deux consignes (ms). Défaut 1000. */
  minIntervalMs?: number;
  /** Écart minimal pour renvoyer une consigne (W). Défaut 2. */
  minChangeW?: number;
  /** Constante de temps du lissage de la cadence (ms). Défaut 1000. */
  cadenceTauMs?: number;
  /** Renvoi même sans changement (ms), pour les trainers qui lâchent le contrôle. Défaut 5000. */
  keepAliveMs?: number;
  /** Bornes de la consigne (W). Défaut 0–2000. */
  minWatts?: number;
  maxWatts?: number;
}

/** Puissance (W) qu'il faut pour rouler à `speedMs` sur cette pente. Jamais négative. */
export function roadPowerW(p: { speedMs: number; gradePercent: number; massKg: number; crr: number; cw: number; windSpeedMs?: number }): number {
  const v = Math.max(0, p.speedMs);
  if (v === 0) return 0;
  const theta = Math.atan(p.gradePercent / 100);
  const va = v + (p.windSpeedMs ?? 0);
  const force = p.massKg * GRAVITY * (Math.sin(theta) + p.crr * Math.cos(theta)) + p.cw * va * Math.abs(va);
  return Math.max(0, force * v);
}

export class SimulatedErg {
  private sim: SimulationCommand | undefined;
  private cadence: number | undefined;
  private cadenceAt = -Infinity;
  private lastSentW: number | undefined;
  private lastSentAt = -Infinity;
  private readonly minIntervalMs: number;
  private readonly minChangeW: number;
  private readonly cadenceTauMs: number;
  private readonly keepAliveMs: number;
  private readonly minW: number;
  private readonly maxW: number;

  constructor(opts: SimulatedErgOptions = {}) {
    this.minIntervalMs = opts.minIntervalMs ?? 1000;
    this.minChangeW = opts.minChangeW ?? 2;
    this.cadenceTauMs = opts.cadenceTauMs ?? 1000;
    this.keepAliveMs = opts.keepAliveMs ?? 5000;
    this.minW = opts.minWatts ?? 0;
    this.maxW = opts.maxWatts ?? 2000;
  }

  /** Dernière consigne de pente reçue du jeu. */
  setSimulation(cmd: SimulationCommand): void {
    this.sim = cmd;
  }

  get active(): boolean {
    return this.sim !== undefined;
  }

  /** Puissance cible pour la cadence (tr/min) et la vitesse trainer (km/h) mesurées, sans lissage ni décision d'envoi. */
  targetWatts(cadenceRpm: number | undefined, trainerSpeedKmh: number | undefined): number | undefined {
    const s = this.sim;
    if (!s) return undefined;
    const vg = s.virtualGear;
    let speedMs: number;
    if (vg?.gearRatio !== undefined) speedMs = ((cadenceRpm ?? 0) / 60) * vg.gearRatio * (vg.wheelCircumferenceM ?? 2.105);
    else speedMs = (trainerSpeedKmh ?? 0) / 3.6;
    const w = roadPowerW({
      speedMs,
      gradePercent: vg ? vg.roadGradePercent : s.gradePercent,
      massKg: vg?.totalMassKg ?? 85,
      crr: s.crr ?? 0.004,
      cw: s.cw ?? 0.51,
      windSpeedMs: s.windSpeedMs ?? 0,
    });
    return Math.min(Math.max(Math.round(w), this.minW), this.maxW);
  }

  /**
   * Nouvelle mesure du trainer. Renvoie la consigne (W) à envoyer maintenant, ou undefined s'il n'y a rien à envoyer.
   */
  update(cadenceRpm: number | undefined, trainerSpeedKmh: number | undefined, nowMs: number): number | undefined {
    if (!this.sim) return undefined;
    if (cadenceRpm !== undefined) {
      if (this.cadence === undefined || !Number.isFinite(this.cadenceAt)) this.cadence = cadenceRpm;
      else {
        const dt = Math.max(0, nowMs - this.cadenceAt);
        this.cadence += (cadenceRpm - this.cadence) * (1 - Math.exp(-dt / this.cadenceTauMs));
      }
      this.cadenceAt = nowMs;
    } else if (nowMs - this.cadenceAt > 3000) {
      this.cadence = 0;
    }
    const target = this.targetWatts(this.cadence, trainerSpeedKmh);
    if (target === undefined) return undefined;
    if (nowMs - this.lastSentAt < this.minIntervalMs) return undefined;
    const changed = this.lastSentW === undefined || Math.abs(target - this.lastSentW) >= this.minChangeW;
    if (!changed && nowMs - this.lastSentAt < this.keepAliveMs) return undefined;
    this.lastSentW = target;
    this.lastSentAt = nowMs;
    return target;
  }

  reset(): void {
    this.sim = undefined;
    this.cadence = undefined;
    this.cadenceAt = -Infinity;
    this.lastSentW = undefined;
    this.lastSentAt = -Infinity;
  }
}
