/**
 * Wahoo KICKR / KICKR SNAP / KICKR CORE d'avant le FTMS : commande propriétaire « Trainer Control Point »
 * (caractéristique a026e005-… logée dans le Cycling Power Service 0x1818), données par la mesure CPS.
 *
 * Trame écrite = op code + paramètres en petit-boutiste ; réponse notifiée = `01 <op code> …` si accepté.
 * Op codes, échelles et contraintes repris d'Incyclist (incyclist/devices, src/ble/wahoo, licence MIT,
 * © 2021 Incyclist ; voir packages/devices/THIRD_PARTY_NOTICES.md) :
 *   - 0x20 déverrouillage (`EE FC`) avant toute commande ;
 *   - 0x42 ERG (W, int16) ; au moins 2 s entre deux consignes ERG, le temps que le frein réagisse ;
 *   - 0x43 mode simulation (masse ×100, Crr ×10000, cw ×1000) à envoyer avant la première pente ;
 *   - 0x46 pente : (1 + pente/100) × 65535/2 en uint16 ;
 *   - 0x40 résistance « niveau » (1 − niveau) × 16383 (GoldenCheetah, même famille de firmwares).
 */
import { ProtocolError, clamp, toBytes, type ByteSource } from '../bytes.ts';

export const WAHOO_TRAINER = {
  /** Service propriétaire annoncé par certains KICKR (sert à les reconnaître avant connexion). */
  advertisedService: 'a026ee0b-0a7d-4ab3-97fa-f1500f9feb8b',
  /** Caractéristique de commande, dans le Cycling Power Service. */
  controlPoint: 'a026e005-0a7d-4ab3-97fa-f1500f9feb8b',
} as const;

export const WAHOO_OPCODE = {
  unlock: 0x20,
  setResistanceMode: 0x40,
  setStandardMode: 0x41,
  setErgMode: 0x42,
  setSimMode: 0x43,
  setSimCrr: 0x44,
  setSimWindResistance: 0x45,
  setSimGrade: 0x46,
  setSimWindSpeed: 0x47,
  setWheelCircumference: 0x48,
} as const;

/** Délai minimal entre deux consignes ERG (ms). */
export const WAHOO_ERG_MIN_INTERVAL_MS = 2000;

function frame(op: number, ...u16: number[]): Uint8Array {
  const out = new Uint8Array(1 + u16.length * 2);
  out[0] = op;
  u16.forEach((v, i) => {
    out[1 + i * 2] = v & 0xff;
    out[2 + i * 2] = (v >> 8) & 0xff;
  });
  return out;
}

/** Déverrouillage du trainer (0x20 EE FC). */
export function encodeWahooUnlock(): Uint8Array {
  return Uint8Array.of(WAHOO_OPCODE.unlock, 0xee, 0xfc);
}

/** Mode ERG : puissance cible en watts (int16). */
export function encodeWahooErg(watts: number): Uint8Array {
  return frame(WAHOO_OPCODE.setErgMode, clamp(Math.round(watts), 0, 4000));
}

/** Mode simulation : masse totale (kg), Crr, cw = ½·ρ·CdA (kg/m). */
export function encodeWahooSimMode(p: { massKg: number; crr: number; cw: number }): Uint8Array {
  return frame(
    WAHOO_OPCODE.setSimMode,
    clamp(Math.round(p.massKg * 100), 0, 32767),
    clamp(Math.round(p.crr * 10000), 0, 32767),
    clamp(Math.round(p.cw * 1000), 0, 32767),
  );
}

/** Pente en % (−100…+100). */
export function encodeWahooGrade(gradePercent: number): Uint8Array {
  const s = clamp(gradePercent, -100, 100);
  return frame(WAHOO_OPCODE.setSimGrade, Math.min(Math.round(((1 + s / 100) * 65535) / 2), 65535));
}

/** Vent en m/s (−32,767…+32,767, positif = de face). */
export function encodeWahooWindSpeed(ms: number): Uint8Array {
  return frame(WAHOO_OPCODE.setSimWindSpeed, Math.round((clamp(ms, -32.767, 32.767) + 32.767) * 1000));
}

/** Résistance « niveau » 0–100 %. */
export function encodeWahooResistance(levelPercent: number): Uint8Array {
  return frame(WAHOO_OPCODE.setResistanceMode, Math.round((1 - clamp(levelPercent, 0, 100) / 100) * 16383));
}

/** Pente lue dans une trame 0x46 (tests, simulateur). */
export function decodeWahooGrade(data: ByteSource): number {
  const b = toBytes(data);
  if (b.length < 3 || b[0] !== WAHOO_OPCODE.setSimGrade) throw new ProtocolError('Trame de pente Wahoo attendue');
  const raw = (b[1] ?? 0) | ((b[2] ?? 0) << 8);
  return ((raw * 2) / 65535 - 1) * 100;
}

export interface WahooResponse {
  ok: boolean;
  opCode: number;
}

/** Réponse notifiée : `01 <op>` si accepté ; tout autre premier octet = refus. */
export function parseWahooResponse(data: ByteSource): WahooResponse {
  const b = toBytes(data);
  if (b.length < 2) throw new ProtocolError('Réponse Wahoo trop courte');
  return { ok: b[0] === 0x01, opCode: b[1] ?? 0 };
}

/** Nom annoncé d'un KICKR (KICKR, KICKR SNAP, KICKR CORE, KICKR BIKE…). */
export function isWahooKickrName(name: string | undefined): boolean {
  return !!name && /^(wahoo\s+)?kickr/i.test(name.trim());
}
