/**
 * Contrats des capteurs : ce que tout transport (Web Bluetooth, Bluetooth natif,
 * Direct Connect, ANT+, simulateur) doit produire, une fois les trames décodées.
 * Les horodatages `t` sont en millisecondes (performance.now() ou Date.now() côté serveur).
 */

export type DeviceKind =
  | 'trainer' // home trainer pilotable (FTMS, FE-C)
  | 'power' // capteur de puissance seul (pédales, manivelle)
  | 'heartRate'
  | 'cadence'
  | 'speed'
  | 'shifter' // commandes de vitesses (Click, Di2 D-Fly, AXS, HID, clavier…)
  | 'fan'; // ventilateur asservi (HEADWIND)

export type TransportKind = 'web-bluetooth' | 'native-ble' | 'dircon' | 'ant-usb' | 'simulator' | 'keyboard' | 'gamepad' | 'companion';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'silent' | 'error';

/** Puissance, issue des pédales, d'une manivelle ou du home trainer. */
export interface PowerSample {
  t: number;
  watts: number;
  cadence?: number; // tr/min
  /** Part de la jambe gauche en % (0–100), si le capteur la fournit. */
  balanceLeft?: number;
  /** Efficacité du couple (Torque Effectiveness) en %, par jambe. */
  teLeft?: number;
  teRight?: number;
  /** Régularité du pédalage (Pedal Smoothness) en %, par jambe. */
  psLeft?: number;
  psRight?: number;
  /** Compteur cumulé de révolutions de manivelle, quand disponible. */
  crankRevs?: number;
}

export interface HeartRateSample {
  t: number;
  bpm: number;
  /** Intervalles R-R en millisecondes. */
  rr?: number[];
}

export interface TrainerSample {
  t: number;
  watts?: number;
  cadence?: number;
  /** Vitesse rapportée par le trainer, informative uniquement (le jeu calcule la sienne). */
  speedKmh?: number;
}

export interface CadenceSample {
  t: number;
  cadence: number;
}

export interface SpeedSample {
  t: number;
  speedKmh: number;
  wheelRevs?: number;
}

/**
 * Actions des boutons du cintre, de la manette, des télécommandes. `navUp` / `navDown` (croix haut / bas des manettes Zwift)
 * et `tabPrev` ne servent que dans les menus et à la pause : en roulant, elles ne changent pas de vitesse.
 */
/**
 * Commandes d'un bouton du cintre, d'une manette ou d'une télécommande. Les dernières viennent d'OpenBikeControl :
 * passer le bloc, pause / reprise, demi-tour, caméra, HUD, photo, et `gear:N` (N-ième braquet, compté depuis 0).
 */
export type ShiftAction =
  | 'up' | 'down' | 'frontUp' | 'frontDown' | 'steerLeft' | 'steerRight' | 'confirm' | 'back' | 'menu' | 'navUp' | 'navDown' | 'tabPrev'
  | 'skipBlock' | 'pause' | 'resume' | 'uturn' | 'cycleCamera' | 'toggleHud' | 'photo' | 'difficultyUp' | 'difficultyDown' | 'emote'
  | `gear:${number}`
  /** Direction tenue (−1 à gauche … 1 à droite, 0 = lâchée) et force de freinage (0 à 1) : à chaque changement. */
  | `steer:${number}` | `brake:${number}`;

export interface ShiftEvent {
  t: number;
  action: ShiftAction;
  /** Rapport réel engagé (cassette réelle + Di2), quand la commande le fournit. */
  realGear?: { front: number; rear: number };
}

/**
 * Données du vélo virtuel jointes à une consigne de pente. Le trainer qui sait mieux faire que la pente
 * compensée s'en sert : Zwift Hub (braquet et pente envoyés au trainer) ou trainer sans mode simulation
 * (puissance ERG calculée d'après la cadence et le braquet). Les autres l'ignorent.
 */
export interface TrainerVirtualGear {
  /** Pente de la route déjà atténuée par la difficulté du trainer, sans compensation de braquet (%). */
  roadGradePercent: number;
  /** Braquet virtuel engagé (plateau / pignon) ; absent quand les vitesses virtuelles sont coupées. */
  gearRatio?: number;
  /** Masse cycliste + vélo (kg). */
  totalMassKg: number;
  /** Circonférence de roue (m). Défaut 2,105. */
  wheelCircumferenceM?: number;
}

/** Commandes envoyées à un home trainer. */
export type TrainerCommand =
  | { kind: 'simulation'; gradePercent: number; windSpeedMs?: number; crr?: number; cw?: number; virtualGear?: TrainerVirtualGear }
  | { kind: 'erg'; watts: number }
  | { kind: 'resistance'; level: number } // 0–100 %
  | { kind: 'spindown' }
  | { kind: 'reset' };

export type FanCommand = { kind: 'speed'; percent: number } | { kind: 'mode'; mode: 'manual' | 'speed' | 'heartRate' | 'off' };

export interface DeviceInfo {
  id: string;
  name: string;
  kinds: DeviceKind[];
  transport: TransportKind;
  manufacturer?: string;
  model?: string;
  firmware?: string;
  /** RSSI en dBm pour l'écran d'appairage. */
  rssi?: number;
}

/** Événements émis par un appareil connecté. */
export interface DeviceEvents {
  power: PowerSample;
  heartRate: HeartRateSample;
  trainer: TrainerSample;
  cadence: CadenceSample;
  speed: SpeedSample;
  shift: ShiftEvent;
  state: ConnectionState;
  battery: number;
  log: string;
}
