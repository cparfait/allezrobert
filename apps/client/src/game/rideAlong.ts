/**
 * « Rouler avec » (idée Tour du Pain) : on choisit un coureur dans « À proximité » et on reste à sa hauteur, quelle que
 * soit sa puissance. Seul sur la route (coureurs IA, cyclistes d'ambiance) : la vitesse virtuelle du joueur est tirée
 * vers celle du coureur suivi ; la puissance mesurée et l'enregistrement ne changent pas.
 *
 * Règles reprises de Tour du Pain : sous `LOW_WATTS` pendant `DROP_AFTER_S` secondes, on lâche ; on revient en pédalant
 * dans les `REJOIN_S` secondes, sinon le lien s'arrête. Une sortie « portée » ne compte ni pour les records ni pour
 * les classements (voir `used`).
 */

export const LOW_WATTS = 30;
export const DROP_AFTER_S = 5;
export const REJOIN_S = 30;
/** On roule un peu en retrait du coureur suivi (m), à côté de lui. */
const BEHIND_M = 1.2;
/** Raideur du rappel vers la position voulue (1/s) et accélération maximale (m/s²). */
const GAIN = 0.6;
const MAX_ACCEL = 2.5;
/** Au-delà de cet écart (m), on recolle d'un coup (coureur choisi loin devant ou derrière). */
const SNAP_M = 150;

export interface AlongBody {
  distM: number;
  speedMs: number;
}

export type AlongState = 'off' | 'on' | 'dropped';

export class RideAlong {
  targetId: string | null = null;
  targetName = '';
  state: AlongState = 'off';
  /** Le joueur a été porté au moins une fois pendant la sortie (records et classements coupés). */
  used = false;
  private lowS = 0;
  private droppedS = 0;

  start(id: string, name: string): void {
    this.targetId = id;
    this.targetName = name;
    this.state = 'on';
    this.lowS = 0;
    this.droppedS = 0;
  }

  stop(): void {
    this.targetId = null;
    this.state = 'off';
  }

  /**
   * Un pas : met à jour l'état selon la puissance du joueur et, s'il est accroché, tire sa vitesse (et au besoin sa
   * position) vers le coureur suivi. Rend l'événement à annoncer ('dropped', 'rejoined', 'ended', 'lost'), ou null.
   */
  step(me: AlongBody, target: AlongBody | null, watts: number, dt: number): 'dropped' | 'rejoined' | 'ended' | 'lost' | null {
    if (this.state === 'off') return null;
    if (!target) {
      this.stop();
      return 'lost';
    }
    const pedalling = watts >= LOW_WATTS;
    if (this.state === 'on') {
      this.lowS = pedalling ? 0 : this.lowS + dt;
      if (this.lowS >= DROP_AFTER_S) {
        this.state = 'dropped';
        this.droppedS = 0;
        return 'dropped';
      }
      pull(me, target, dt);
      this.used = true;
      return null;
    }
    // Lâché : on revient en pédalant, sinon le lien s'arrête au bout de REJOIN_S.
    this.droppedS += dt;
    if (pedalling) {
      this.state = 'on';
      this.lowS = 0;
      return 'rejoined';
    }
    if (this.droppedS >= REJOIN_S) {
      this.stop();
      return 'ended';
    }
    return null;
  }
}

/** Rappel amorti vers la place voulue (un peu en retrait du coureur suivi). */
export function pull(me: AlongBody, target: AlongBody, dt: number): void {
  const gap = target.distM - BEHIND_M - me.distM;
  if (Math.abs(gap) > SNAP_M) {
    me.distM = target.distM - BEHIND_M;
    me.speedMs = target.speedMs;
    return;
  }
  const want = Math.max(0, target.speedMs + gap * GAIN);
  const dv = Math.min(MAX_ACCEL * dt, Math.max(-MAX_ACCEL * dt, want - me.speedMs));
  me.speedMs = Math.max(0, me.speedMs + dv);
}
