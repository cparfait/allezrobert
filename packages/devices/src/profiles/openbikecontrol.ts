/**
 * Manette OpenBikeControl (protocole ouvert : manettes compatibles, BikeControl qui relaie une Zwift Click / Play /
 * Ride, un Di2, une télécommande…). Les boutons arrivent avec des numéros standard : rien à régler, et le jeu
 * les reçoit même quand sa fenêtre n'est pas au premier plan (contrairement aux touches simulées).
 */
import type { ShiftAction } from '@allezrobert/shared';
import { OBC_HAPTIC, OPENBIKECONTROL, ObcButtonTracker, decodeObcButtonState, encodeObcAppInfo, encodeObcHaptic, type ObcCommand } from '@allezrobert/protocols';
import { hasCharacteristic } from '../gatt-util.ts';
import type { DeviceLink, GattConnection, Profile, ProfileContext } from '../types.ts';

/** Retours haptiques que le jeu demande (motifs standard du protocole). */
export type HapticCue = 'shift' | 'limit' | 'confirm' | 'success';
const HAPTIC_PATTERN: Record<HapticCue, number> = { shift: OBC_HAPTIC.short, limit: OBC_HAPTIC.warning, confirm: OBC_HAPTIC.double, success: OBC_HAPTIC.success };

/** Profil capable de faire vibrer la manette. */
export interface HapticControl {
  haptic(cue: HapticCue): Promise<void>;
}

/** Commande OpenBikeControl → action du jeu (mêmes actions que les autres boutons du cintre). */
export function obcShiftAction(c: ObcCommand): ShiftAction {
  switch (c.kind) {
    case 'shift':
      return c.dir;
    case 'gear':
      return `gear:${c.index}`;
    case 'nav':
      return c.dir === 'up' ? 'navUp' : c.dir === 'down' ? 'navDown' : c.dir === 'left' ? 'steerLeft' : 'steerRight';
    case 'select':
      return 'confirm';
    case 'back':
      return 'back';
    case 'menu':
      return 'menu';
    case 'steerLeft':
      return 'steerLeft';
    case 'steerRight':
      return 'steerRight';
    case 'screenshot':
      return 'photo';
    case 'skipInterval':
      return 'skipBlock';
    case 'pause':
      return 'pause';
    case 'resume':
      return 'resume';
    case 'uTurn':
      return 'uturn';
    case 'camera':
      return 'cycleCamera';
    case 'hud':
      return 'toggleHud';
    case 'emote':
      return 'emote';
    case 'difficulty':
      return c.dir === 'up' ? 'difficultyUp' : 'difficultyDown';
    case 'steer':
      return `steer:${Math.round(c.value * 1000) / 1000}`;
    case 'brake':
      return `brake:${Math.round(c.value * 1000) / 1000}`;
  }
}

export interface OpenBikeControlOptions {
  /** Version du jeu annoncée à la manette (message « informations sur l'appli »). */
  appVersion?: string;
}

export class OpenBikeControlShifter implements Profile, HapticControl {
  readonly name = 'openbikecontrol';
  readonly streaming = false;
  private readonly tracker = new ObcButtonTracker();
  private ctx: ProfileContext | undefined;
  /** Liaison qui accepte les vibrations (caractéristique haptique présente), sinon rien. */
  private hapticLink: GattConnection | undefined;
  private lastHapticAt = -Infinity;

  constructor(private readonly options: OpenBikeControlOptions = {}) {}

  async attach(link: DeviceLink, ctx: ProfileContext): Promise<void> {
    if (link.type !== 'gatt') throw new Error('OpenBikeControl : liaison GATT attendue');
    this.tracker.reset();
    this.ctx = ctx;
    const S = OPENBIKECONTROL.service;
    await link.subscribe(S, OPENBIKECONTROL.buttonState, (raw) => {
      let states;
      try {
        states = decodeObcButtonState(raw);
      } catch {
        return;
      }
      for (const c of this.tracker.update(states)) ctx.emit('shift', { t: ctx.now(), action: obcShiftAction(c) });
    });
    // Facultatif : dire à la manette ce que le jeu comprend (BikeControl adapte alors ses touches).
    if (hasCharacteristic(link, S, OPENBIKECONTROL.appInfo)) {
      await link.write(S, OPENBIKECONTROL.appInfo, encodeObcAppInfo('allezrobert', this.options.appVersion ?? '1'), false).catch((e: unknown) => ctx.log(`OpenBikeControl : informations non envoyées (${(e as Error).message})`));
    }
    this.hapticLink = hasCharacteristic(link, S, OPENBIKECONTROL.haptic) ? link : undefined;
    ctx.log('OpenBikeControl : manette prête');
  }

  /** Fait vibrer la manette (au plus une fois toutes les 80 ms : un changement de vitesses rapide n'en empile pas). */
  async haptic(cue: HapticCue): Promise<void> {
    const link = this.hapticLink;
    const ctx = this.ctx;
    if (!link || !ctx) return;
    const now = ctx.now();
    if (now - this.lastHapticAt < 80) return;
    this.lastHapticAt = now;
    await link.write(OPENBIKECONTROL.service, OPENBIKECONTROL.haptic, encodeObcHaptic(HAPTIC_PATTERN[cue]), false).catch(() => undefined);
  }

  detach(): void {
    // Manette perdue en tenant la direction ou le frein : le jeu ne doit pas continuer à tourner ni à freiner.
    const ctx = this.ctx;
    for (const c of this.tracker.release()) ctx?.emit('shift', { t: ctx.now(), action: obcShiftAction(c) });
    this.hapticLink = undefined;
    this.ctx = undefined;
  }
}
