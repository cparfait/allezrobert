import type * as THREE from 'three/webgpu';
import type { AvatarLook, RouteTrack } from '@allezrobert/shared';
import type { RiderPhysicsParams } from '@allezrobert/physics';
import { tx } from '../i18n/index.ts';
import type { TrackBoard, TrackBoardView } from '../ui/trackBoard.ts';
import type { TrackStage } from '../world/trackStage.ts';
import type { StageResult } from './stageRace.ts';
import { isTrackEventKind, type TrackEventKind } from './trackRace.ts';
import { PURSUIT_KINDS, TIMED_KINDS, type SoloKind } from './trackTimed.ts';

/** Ce que l'épreuve impose au joueur : distance à ne pas dépasser (roue, derny, porte de départ), élan d'un relais. */
export interface TrackHold {
  maxDistM: number;
  speedMs: number;
  /** Élan donné par un relais lancé à la main : vitesse minimale à cet instant (m/s). */
  boostMs?: number;
}

/** Jeu de piste en cours, branché par main.ts (épreuves contre les IA, chronos, poursuites, exercices). */
export interface TrackGame {
  /** Un pas, après les IA. @param distM distance du joueur sur l'itinéraire (m) */
  update(dt: number, distM: number, speedMs: number): TrackHold | null;
  /** Dernier état du tableau (page Piste du compagnon). */
  lastView: TrackBoardView | null;
  /** Aspiration donnée par l'épreuve (0 à 1), ou null. */
  readonly draft?: number | null;
  /** Relais demandé (touche, compagnon) ; vrai si l'épreuve s'en occupe. */
  relay?(): boolean;
  report(routeName: string): { result: StageResult; riders: Record<string, { name: string }> } | null;
  myRank(): number;
  setVisible(on: boolean): void;
  dispose(): void;
  onDone?: (() => void) | undefined;
}

export type TeamKind = 'teampursuit';
export type DrillKind = 'drillderny' | 'drillsprints' | 'drillrelay';
export const DRILL_KINDS: readonly DrillKind[] = ['drillderny', 'drillsprints', 'drillrelay'];
/** Tout ce qui se court sur un vélodrome : courses, chronos, poursuites, exercices. */
export type TrackPlay = TrackEventKind | SoloKind | TeamKind | DrillKind;

export function isSoloKind(v: unknown): v is SoloKind {
  return typeof v === 'string' && ((TIMED_KINDS as readonly string[]).includes(v) || (PURSUIT_KINDS as readonly string[]).includes(v));
}
export function isPursuitKind(v: unknown): v is 'pursuit3' | 'pursuit4' {
  return v === 'pursuit3' || v === 'pursuit4';
}
export function isDrillKind(v: unknown): v is DrillKind {
  return typeof v === 'string' && (DRILL_KINDS as readonly string[]).includes(v);
}
export function isTrackPlay(v: unknown): v is TrackPlay {
  return isTrackEventKind(v) || isSoloKind(v) || isDrillKind(v) || v === 'teampursuit';
}
/** Sans peloton d'IA : l'épreuve place elle-même ses coureurs. */
export function isOwnField(v: TrackPlay | null): boolean {
  return !!v && !isTrackEventKind(v);
}

export const TRACK_PLAY_NAMES: Record<TrackPlay, { fr: string; en: string }> = {
  scratch: { fr: 'Scratch', en: 'Scratch' },
  elimination: { fr: 'Élimination', en: 'Elimination' },
  points: { fr: 'Course aux points', en: 'Points race' },
  tempo: { fr: 'Tempo', en: 'Tempo race' },
  keirin: { fr: 'Keirin', en: 'Keirin' },
  madison: { fr: 'Américaine', en: 'Madison' },
  flyinglap: { fr: 'Tour lancé', en: 'Flying lap' },
  tt500: { fr: '500 mètres', en: '500 metres' },
  kilo: { fr: 'Kilomètre', en: 'Kilometre' },
  hour: { fr: 'Record de l’heure', en: 'Hour record' },
  pursuit3: { fr: 'Poursuite 3 km', en: '3 km pursuit' },
  pursuit4: { fr: 'Poursuite 4 km', en: '4 km pursuit' },
  teampursuit: { fr: 'Poursuite par équipes', en: 'Team pursuit' },
  drillderny: { fr: 'Derrière la derny', en: 'Behind the derny' },
  drillsprints: { fr: 'Sprints lancés', en: 'Flying sprints' },
  drillrelay: { fr: 'Relais en file', en: 'Paceline relays' },
};

export function trackPlayName(kind: TrackPlay, fr: boolean): string {
  return fr ? TRACK_PLAY_NAMES[kind].fr : tx(TRACK_PLAY_NAMES[kind].en);
}

export interface TrackGameDeps {
  scene: THREE.Scene;
  track: RouteTrack;
  startD: number;
  me: { name: string; nationality?: string; look: AvatarLook; ftpWatts: number; massKg: number };
  params: RiderPhysicsParams;
  /** Niveau des IA (× FTP du joueur). */
  aiLevel: number;
  fr: boolean;
  toast: (text: string) => void;
  bellOut: () => { ctx: BaseAudioContext; dest: AudioNode } | null;
  stage: TrackStage;
  /** Place visée par le joueur sur la largeur de la piste (m). */
  lane: (m: number) => void;
}

/** Bip de départ : grave pendant le décompte, aigu au signal. */
export function startBeep(out: { ctx: BaseAudioContext; dest: AudioNode } | null, go: boolean): void {
  if (!out) return;
  const { ctx, dest } = out;
  const o = ctx.createOscillator(), g = ctx.createGain();
  const len = go ? 0.8 : 0.16;
  o.frequency.value = go ? 1320 : 780;
  g.gain.setValueAtTime(0.22, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + len);
  o.connect(g).connect(dest);
  o.start();
  o.stop(ctx.currentTime + len + 0.02);
}

/**
 * Départ arrêté : dix secondes tenu par la porte de départ (ou cinq), décompte des cinq dernières, puis le signal. On
 * peut pousser sur les pédales pendant le décompte, le vélo ne bouge pas.
 */
export class StandingStart {
  private left: number;
  private shown = Infinity;
  constructor(private readonly d: TrackGameDeps, private readonly board: TrackBoard, private readonly gate = true, seconds = 8) {
    this.left = seconds;
    d.stage.gated = true;
    if (gate) d.stage.gate(d.startD, true);
  }

  get running(): boolean {
    return this.left > 0;
  }

  /** Avance le décompte ; rend la retenue tant que le départ n'est pas donné. */
  update(dt: number): TrackHold | null {
    if (this.left <= 0) return null;
    this.left -= dt;
    const n = Math.ceil(this.left);
    if (n !== this.shown && n <= 5) {
      this.shown = n;
      if (n > 0) this.board.announce(String(n), 'info', 950);
      startBeep(this.d.bellOut(), n <= 0);
    }
    if (this.left > 0) return { maxDistM: this.d.startD, speedMs: 0 };
    this.board.announce(this.d.fr ? 'Partez !' : tx('Go!'), 'good', 1300);
    this.d.stage.gated = false;
    if (this.gate) this.d.stage.gate(this.d.startD, false);
    return null;
  }
}

/** Aspiration dans une file : rang (1 = deuxième roue) et distance à la roue au-delà de l'écart normal (m). */
export function lineDraft(slot: number, extraGapM: number): number {
  if (slot <= 0) return 0;
  const full = slot === 1 ? 0.3 : slot === 2 ? 0.36 : 0.4;
  return full * Math.max(0, Math.min(1, 1 - (extraGapM - 0.6) / 7));
}
