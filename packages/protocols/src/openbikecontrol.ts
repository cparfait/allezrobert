/**
 * OpenBikeControl : protocole OUVERT (licence MIT) des manettes de home trainer
 * (https://github.com/OpenBikeControl/openbikecontrol-protocol, version 1).
 * La manette (ou BikeControl qui la relaie) est le périphérique Bluetooth ; le jeu s'y connecte, s'abonne à l'état
 * des boutons et peut lui dire quelles commandes il comprend. Même format binaire en Bluetooth et en TCP (mDNS).
 * Documenté par ses auteurs : pas un adaptateur expérimental, il est actif par défaut.
 */
import { ProtocolError, toBytes, type ByteSource } from './bytes.ts';

export const OPENBIKECONTROL = {
  service: 'd273f680-d548-419d-b9d1-fa0472345229',
  /** État des boutons (lecture, notifications). */
  buttonState: 'd273f681-d548-419d-b9d1-fa0472345229',
  /** Retour haptique (écriture). */
  haptic: 'd273f682-d548-419d-b9d1-fa0472345229',
  /** Informations sur l'appli (écriture, facultative). */
  appInfo: 'd273f683-d548-419d-b9d1-fa0472345229',
  /** Service annoncé en mDNS (« Direct Connect » sur le réseau local). */
  mdnsType: '_openbikecontrol._tcp.local.',
} as const;

export const OBC_MESSAGE = { buttonState: 0x01, deviceStatus: 0x02, haptic: 0x03, appInfo: 0x04 } as const;

/** Numéros standard des boutons (PROTOCOL.md, « Standard Button IDs »). Seuls ceux que le jeu sait utiliser. */
export const OBC_BUTTON = {
  shiftUp: 0x01,
  shiftDown: 0x02,
  /** Braquet choisi directement : valeur analogique = rang + 1 (0x02 = 1er braquet). */
  gearSet: 0x03,
  navUp: 0x10,
  navDown: 0x11,
  navLeft: 0x12,
  navRight: 0x13,
  select: 0x14,
  back: 0x15,
  menu: 0x16,
  steerLeft: 0x18,
  steerRight: 0x19,
  /** Frein : 0x01 = à fond, 0x02… = force en % + 1 (0x65 = 100 %). */
  brake: 0x1a,
  /** Angle du cintre : (valeur − 0x80) × 0,5° ; 0x00 = angle indisponible. */
  steeringAngle: 0x1b,
  /** Émote : 0x01 = appui (le jeu choisit), 0x02… réservé aux émotes propres à l'appli. */
  emote: 0x20,
  screenshot: 0x24,
  increaseDifficulty: 0x30,
  decreaseDifficulty: 0x31,
  skipInterval: 0x32,
  pause: 0x33,
  resume: 0x34,
  uTurn: 0x37,
  cameraView: 0x40,
  hudToggle: 0x44,
} as const;

/** Commande du jeu déclenchée par un bouton OpenBikeControl. */
export type ObcCommand =
  | { kind: 'shift'; dir: 'up' | 'down' }
  | { kind: 'gear'; index: number }
  | { kind: 'nav'; dir: 'up' | 'down' | 'left' | 'right' }
  | { kind: 'difficulty'; dir: 'up' | 'down' }
  /** Direction tenue, de −1 (à gauche) à 1 (à droite) ; 0 = lâchée. Envoyée à chaque changement. */
  | { kind: 'steer'; value: number }
  /** Force de freinage, de 0 à 1. Envoyée à chaque changement. */
  | { kind: 'brake'; value: number }
  | { kind: 'select' | 'back' | 'menu' | 'steerLeft' | 'steerRight' | 'screenshot' | 'skipInterval' | 'pause' | 'resume' | 'uTurn' | 'camera' | 'hud' | 'emote' };

export interface ObcButtonState {
  id: number;
  value: number;
}

/** Message « état des boutons » : [0x01] puis des paires [numéro, état]. Un octet impair final est ignoré. */
export function decodeObcButtonState(data: ByteSource): ObcButtonState[] {
  const b = toBytes(data);
  if (b.length < 1 || b[0] !== OBC_MESSAGE.buttonState) throw new ProtocolError(`OpenBikeControl : message 0x${(b[0] ?? 0).toString(16)} inattendu`);
  const out: ObcButtonState[] = [];
  for (let i = 1; i + 1 < b.length; i += 2) out.push({ id: b[i]!, value: b[i + 1]! });
  return out;
}

const PRESS_COMMANDS: Readonly<Record<number, ObcCommand>> = {
  [OBC_BUTTON.shiftUp]: { kind: 'shift', dir: 'up' },
  [OBC_BUTTON.shiftDown]: { kind: 'shift', dir: 'down' },
  [OBC_BUTTON.navUp]: { kind: 'nav', dir: 'up' },
  [OBC_BUTTON.navDown]: { kind: 'nav', dir: 'down' },
  [OBC_BUTTON.navLeft]: { kind: 'nav', dir: 'left' },
  [OBC_BUTTON.navRight]: { kind: 'nav', dir: 'right' },
  [OBC_BUTTON.select]: { kind: 'select' },
  [OBC_BUTTON.back]: { kind: 'back' },
  [OBC_BUTTON.menu]: { kind: 'menu' },
  [OBC_BUTTON.steerLeft]: { kind: 'steerLeft' },
  [OBC_BUTTON.steerRight]: { kind: 'steerRight' },
  [OBC_BUTTON.screenshot]: { kind: 'screenshot' },
  [OBC_BUTTON.emote]: { kind: 'emote' },
  [OBC_BUTTON.increaseDifficulty]: { kind: 'difficulty', dir: 'up' },
  [OBC_BUTTON.decreaseDifficulty]: { kind: 'difficulty', dir: 'down' },
  [OBC_BUTTON.skipInterval]: { kind: 'skipInterval' },
  [OBC_BUTTON.pause]: { kind: 'pause' },
  [OBC_BUTTON.resume]: { kind: 'resume' },
  [OBC_BUTTON.uTurn]: { kind: 'uTurn' },
  [OBC_BUTTON.cameraView]: { kind: 'camera' },
  [OBC_BUTTON.hudToggle]: { kind: 'hud' },
};

const GEAR_IDS = new Set<number>([OBC_BUTTON.shiftUp, OBC_BUTTON.shiftDown, OBC_BUTTON.gearSet]);
/** Actions doublant une vitesse dans un même message (BikeControl envoie « vitesse + », « difficulté + », « valider »). */
const ALIAS_IDS = new Set<number>([OBC_BUTTON.navUp, OBC_BUTTON.navDown, OBC_BUTTON.navLeft, OBC_BUTTON.navRight, OBC_BUTTON.select, OBC_BUTTON.back, OBC_BUTTON.increaseDifficulty, OBC_BUTTON.decreaseDifficulty]);

/** Numéros que le jeu comprend (message « informations sur l'appli »). */
export const OBC_SUPPORTED_BUTTONS: readonly number[] = [OBC_BUTTON.gearSet, OBC_BUTTON.brake, OBC_BUTTON.steeringAngle, ...Object.keys(PRESS_COMMANDS).map(Number)].sort((a, b) => a - b);

/** Angle du cintre en degrés (droite positive), ou null : indisponible (0x00) ou sans effet (0x01, 0xFF). */
export function obcSteeringAngleDeg(value: number): number | null {
  if (value < 0x02 || value > 0xfe) return null;
  return (value - 0x80) * 0.5;
}

/** Angle du cintre → direction du jeu (−1 à 1) : zone morte de 3°, plein braquage à 25°. */
export function obcSteerFromAngle(deg: number): number {
  const a = Math.abs(deg);
  if (a <= 3) return 0;
  return Math.sign(deg) * Math.min(1, (a - 3) / 22);
}

/** Valeur du bouton frein → force de 0 à 1 (au-delà de 100 %, deux leviers : ramené à 1). */
export function obcBrakeStrength(value: number): number {
  if (value === 0) return 0;
  if (value === 1) return 1;
  return Math.min(1, (value - 1) / 100);
}

/**
 * Transforme les messages en commandes : un bouton agit à l'appui (passage de relâché à appuyé), le braquet direct
 * à chaque nouvelle valeur. Une même touche peut envoyer plusieurs actions d'un coup (« vitesse + », « difficulté + »,
 * « valider ») pour plaire à toutes les applis : si le message contient une vitesse, ses actions de menu sont ignorées,
 * sinon un appui changerait de vitesse et validerait le menu à la fois.
 */
export class ObcButtonTracker {
  private readonly last = new Map<number, number>();
  /** Direction lue sur l'angle du cintre ; null : pas d'angle, les boutons gauche / droite tenus font foi. */
  private angleSteer: number | null = null;
  private steerSent = 0;
  private brakeSent = 0;

  update(states: readonly ObcButtonState[]): ObcCommand[] {
    const out: ObcCommand[] = [];
    const hasGear = states.some((s) => (s.id === OBC_BUTTON.gearSet ? s.value >= 2 : GEAR_IDS.has(s.id) && s.value !== 0));
    for (const { id, value } of states) {
      const prev = this.last.get(id) ?? 0;
      if (id === OBC_BUTTON.steeringAngle) {
        // 0x01 et 0xFF : sans effet, l'angle précédent reste.
        if (value === 0x01 || value === 0xff) continue;
        this.last.set(id, value);
        const deg = obcSteeringAngleDeg(value);
        this.angleSteer = deg === null ? null : obcSteerFromAngle(deg);
        continue;
      }
      this.last.set(id, value);
      if (id === OBC_BUTTON.gearSet) {
        // 0x00 = rien, 0x01 = sans effet (pour ne pas se confondre avec « appuyé ») ; 0x02… = rang + 1.
        if (value >= 2 && value !== prev) out.push({ kind: 'gear', index: value - 2 });
        continue;
      }
      if (id === OBC_BUTTON.brake) {
        const b = obcBrakeStrength(value);
        if (b !== this.brakeSent) {
          this.brakeSent = b;
          out.push({ kind: 'brake', value: b });
        }
        continue;
      }
      if (value === 0 || prev !== 0) continue;
      if (hasGear && ALIAS_IDS.has(id)) continue;
      const cmd = PRESS_COMMANDS[id];
      if (cmd) out.push(cmd);
    }
    // Direction tenue : l'angle du cintre s'il est connu, sinon les boutons gauche / droite enfoncés.
    const held = (this.last.get(OBC_BUTTON.steerRight) ? 1 : 0) - (this.last.get(OBC_BUTTON.steerLeft) ? 1 : 0);
    const steer = this.angleSteer ?? held;
    if (steer !== this.steerSent) {
      this.steerSent = steer;
      out.push({ kind: 'steer', value: steer });
    }
    return out;
  }

  /** Manette perdue : ce qui était tenu (direction, frein) est relâché ; renvoie les commandes à émettre. */
  release(): ObcCommand[] {
    const out: ObcCommand[] = [];
    if (this.steerSent !== 0) out.push({ kind: 'steer', value: 0 });
    if (this.brakeSent !== 0) out.push({ kind: 'brake', value: 0 });
    this.reset();
    return out;
  }

  reset(): void {
    this.last.clear();
    this.angleSteer = null;
    this.steerSent = 0;
    this.brakeSent = 0;
  }
}

/**
 * Découpe ce qu'apporte la connexion TCP (« Direct Connect » OpenBikeControl) en messages. Le format n'a pas de
 * longueur : un message « état des boutons » (0x01) court jusqu'à la fin du paquet reçu, comme dans l'exemple
 * officiel ; un message d'état (0x02) fait 3 octets. Un octet inconnu arrête la lecture du paquet.
 */
export function splitObcTcpMessages(chunk: ByteSource): Uint8Array[] {
  const b = toBytes(chunk);
  const out: Uint8Array[] = [];
  let i = 0;
  while (i < b.length) {
    const type = b[i]!;
    if (type === OBC_MESSAGE.deviceStatus) {
      if (i + 3 > b.length) break;
      out.push(b.slice(i, i + 3));
      i += 3;
    } else if (type === OBC_MESSAGE.buttonState) {
      const pairs = Math.floor((b.length - i - 1) / 2);
      out.push(b.slice(i, i + 1 + pairs * 2));
      break;
    } else break;
  }
  return out;
}

/** Message « informations sur l'appli » : nom, version et numéros de boutons compris (32 caractères au plus chacun). */
export function encodeObcAppInfo(appId: string, appVersion: string, buttons: readonly number[] = OBC_SUPPORTED_BUTTONS): Uint8Array {
  const enc = new TextEncoder();
  const id = enc.encode(appId).slice(0, 32);
  const ver = enc.encode(appVersion).slice(0, 32);
  const ids = buttons.slice(0, 255);
  return Uint8Array.of(OBC_MESSAGE.appInfo, 0x01, id.length, ...id, ver.length, ...ver, ids.length, ...ids);
}

export const OBC_HAPTIC = { stop: 0x00, short: 0x01, double: 0x02, triple: 0x03, long: 0x04, success: 0x05, warning: 0x06, error: 0x07 } as const;

/** Commande haptique : motif, durée (unités de 10 ms, 0 = défaut), intensité (0 = défaut). */
export function encodeObcHaptic(pattern: number, durationMs = 0, intensity = 0): Uint8Array {
  return Uint8Array.of(OBC_MESSAGE.haptic, pattern & 0xff, Math.min(255, Math.max(0, Math.round(durationMs / 10))), intensity & 0xff);
}
