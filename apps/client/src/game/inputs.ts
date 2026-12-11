import type { PairFanMode, ShiftAction, TrainerCommand } from '@allezrobert/shared';
import type { TacxRoadSurface } from '@allezrobert/protocols';

/** Ce que la boucle de jeu lit chaque image, quel que soit le matériel. */
export interface RideInputs {
  watts: number;
  cadence: number;
  hr?: number;
  balanceLeft?: number;
  teLeft?: number;
  teRight?: number;
  psLeft?: number;
  psRight?: number;
  /** Direction demandée (−1 gauche … +1 droite). */
  steer: number;
  /** Position mesurée par les pédales qui la détectent (assis / danseuse) ; absente : déduite de l'effort. */
  riderPosition?: 'seated' | 'standing';
  /** Rapport réel engagé, quand la commande le transmet (SRAM AXS appairé) : plateau, pignon. */
  realGear?: { front: number; rear: number };
  /**
   * Cadence non mesurée (simulateur, clavier, invité) : la sortie la calcule d'après la vitesse et le rapport
   * engagé (RideSession), pour que changer de vitesse se sente sur la cadence selon la pente.
   */
  cadenceSimulated?: boolean;
}

/** Source d'entrées : capteurs réels (DeviceManager), simulateur, invité au clavier. */
export interface InputSource {
  read(): RideInputs;
  /** Commande envoyée au home trainer (pente simulée, ERG…). */
  sendTrainer(cmd: TrainerCommand): void;
  /** Poids du cycliste et du vélo roulé, transmis au home trainer FE-C (page 55). */
  setRiderWeights?(riderKg: number, bikeKg: number): void;
  /** Ventilateur (HEADWIND) : consigne manuelle 0–100 % (appli compagnon). */
  setFan?(percent: number): void;
  /** Ventilateur : change le mode (fixe, vitesse, cardio…) ; le jeu calcule la consigne. */
  setFanMode?(mode: PairFanMode): void;
  /** Mode du ventilateur réglé, pour l'afficher sur le téléphone. */
  fanMode?(): PairFanMode;
  /** Ressenti route du home trainer (Tacx NEO) : appelé à chaque image, seuls les changements partent. */
  setRoadFeel?(setting: { surface: TacxRoadSurface; intensityPercent: number }): void;
  /** Le home trainer assigné sait-il reproduire le revêtement ? */
  roadFeelSupported?(): boolean;
  /** Ventilateur asservi : appelé à chaque image, la source décide selon le mode et limite les envois. */
  updateFan?(ctx: { speedKmh: number; gradePercent: number; heartRateBpm?: number }): void;
  onShift(cb: (a: ShiftAction) => void): void;
  /** Vibration des manettes qui la proposent (OpenBikeControl) : changement de vitesse, butée, validation. */
  haptic?(cue: 'shift' | 'limit' | 'confirm' | 'success'): void;
  /** Alertes matériel à afficher pendant la sortie (Garmin qui pilote le trainer, Assioma…). */
  onWarning?(cb: (message: string) => void): void;
  /** État lisible des appareils pour le HUD. */
  status(): Array<{ label: string; state: 'ok' | 'warn' | 'off' }>;
  /** Home trainer ou capteur de puissance vu connecté pendant la sortie, puis perdu (muet, reconnexion, coupé) : noms. */
  lostSensors?(): string[];
  /** Retour de veille de l'ordinateur : reconnecter tout de suite les capteurs muets ou perdus. */
  wake?(): void;
  dispose(): void;
}

/**
 * Entrées clavier communes à toutes les sources : ↑/↓ vitesses, ←/→ direction,
 * PageUp/PageDown plateau. Les commandes matérielles (Click, Di2…) passent par le DeviceManager.
 */
/**
 * Fenêtre quittée (Alt+Tab, autre onglet) : le relâchement des touches n'arrive jamais, elles resteraient enfoncées.
 * Renvoie de quoi retirer les écouteurs.
 */
export function onFocusLost(release: () => void): () => void {
  const doc = typeof document === 'undefined' ? null : document;
  const onHidden = () => {
    if (doc?.visibilityState === 'hidden') release();
  };
  window.addEventListener('blur', release);
  doc?.addEventListener('visibilitychange', onHidden);
  return () => {
    window.removeEventListener('blur', release);
    doc?.removeEventListener('visibilitychange', onHidden);
  };
}

export class KeyboardControls {
  steer = 0;
  /** Direction tenue sur une manette (OpenBikeControl : boutons gauche / droite ou angle du cintre), de −1 à 1. */
  heldSteer = 0;
  /** Flèches réservées à autre chose (caméra libre) : ni changement de vitesse ni direction. */
  arrowsBlocked: () => boolean = () => false;
  /** ← / → réservées au choix d'un carrefour (monde ouvert) : pas de déplacement latéral. */
  steerBlocked: () => boolean = () => false;
  private readonly keys = new Set<string>();
  private readonly listeners: Array<(a: ShiftAction) => void> = [];
  private readonly onDown = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
    this.keys.add(e.key);
    const map: Record<string, ShiftAction> = { ArrowUp: 'up', ArrowDown: 'down', PageUp: 'frontUp', PageDown: 'frontDown' };
    const a = map[e.key];
    if (a && e.key.startsWith('Arrow') && this.arrowsBlocked()) return;
    if (a && !e.repeat) {
      e.preventDefault();
      this.listeners.forEach((l) => l(a));
    }
  };
  private readonly onUp = (e: KeyboardEvent) => this.keys.delete(e.key);
  private readonly offFocus: () => void;

  constructor() {
    this.offFocus = onFocusLost(() => this.keys.clear());
    window.addEventListener('keydown', this.onDown);
    window.addEventListener('keyup', this.onUp);
  }

  onShift(cb: (a: ShiftAction) => void): void {
    this.listeners.push(cb);
  }

  update(dt: number): number {
    const keys = (this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('ArrowLeft') ? 1 : 0);
    const target = this.arrowsBlocked() || this.steerBlocked() ? 0 : keys || this.heldSteer;
    this.steer += (target - this.steer) * Math.min(1, dt * 6);
    // Manette : stick gauche horizontal.
    const pad = navigator.getGamepads?.().find((g) => g);
    if (pad && Math.abs(pad.axes[0] ?? 0) > 0.15) this.steer = pad.axes[0] ?? 0;
    return this.steer;
  }

  dispose(): void {
    this.offFocus();
    window.removeEventListener('keydown', this.onDown);
    window.removeEventListener('keyup', this.onUp);
  }
}
