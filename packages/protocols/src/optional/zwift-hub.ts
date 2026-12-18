/**
 * Zwift Hub (et trainers « Zwift Ready » à vitesses virtuelles natives : KICKR Core Zwift One, Justo 2…) :
 * le trainer FTMS expose aussi le service Zwift 00000001-19ca-… (ou 0xFC82). On lui envoie le braquet virtuel
 * et la pente ; c'est le trainer qui applique la physique du rapport. EXPÉRIMENTAL : décodé par la communauté.
 *
 * Messages (protobuf) et séquence repris d'Incyclist (incyclist/devices, src/ble/zwift/play et
 * protos/zwift_hub.proto, licence MIT, © 2021 Incyclist ; voir packages/devices/THIRD_PARTY_NOTICES.md) :
 *   1. abonnement à 00000002 (mesures) et 00000004 (réponses) ;
 *   2. « RideOn » 02 01 sur 00000003 ; le trainer répond « RideOn » sur 00000004 ;
 *   3. 41 08 05 (démarrage du service) ; le trainer envoie des données de pédalage (type 0x03) ;
 *   4. une fois par session, les poids (commande 0x04, champ physical) dans une commande à part ;
 *   5. 0x04 + HubCommand { physical { gearRatioX10000 } } à chaque changement de rapport,
 *      0x04 + HubCommand { simulation { inclineX100, … } } pour la pente (une pente nulle s'envoie à 0,01 %) ;
 *   6. 0x00 + HubRequest { dataId: 512 } : le trainer renvoie ses réglages (type 0x3C, enveloppe 512–525),
 *      ce qui permet de vérifier qu'il applique bien ce qu'on lui envoie.
 */
import { toBytes, type ByteSource } from '../bytes.ts';
import { parseProtobuf, writeVarint, zigzagDecode, zigzagEncode, type ProtoField } from './protobuf.ts';
import { ZWIFT_RIDE_ON } from './zwift-controllers.ts';

export const ZWIFT_HUB_MESSAGE = {
  /** Préfixe d'une HubRequest (demande de données). */
  request: 0x00,
  /** Notification : données de pédalage (HubRidingData). */
  ridingData: 0x03,
  /** Préfixe d'une HubCommand. */
  command: 0x04,
  /** Notification : réponse texte du trainer. */
  trainerResponse: 0x2a,
  /** Notification : enveloppe d'informations / réglages. */
  deviceInfo: 0x3c,
} as const;

/** Identifiant de données à demander pour relire les réglages appliqués. */
export const ZWIFT_HUB_SETTINGS_DATA_ID = 512;

/** Poignée de main du trainer : « RideOn » 02 01. */
export function encodeZwiftHubPair(): Uint8Array {
  return Uint8Array.of(...ZWIFT_RIDE_ON, 0x02, 0x01);
}

/** Démarrage du service des vitesses virtuelles. */
export function encodeZwiftHubStart(): Uint8Array {
  return Uint8Array.of(0x41, 0x08, 0x05);
}

/** Réponse « RideOn » seule : poignée de main acceptée. */
export function isZwiftHubPairConfirmation(data: ByteSource): boolean {
  const b = toBytes(data);
  return b.length === ZWIFT_RIDE_ON.length && ZWIFT_RIDE_ON.every((c, i) => b[i] === c);
}

export interface ZwiftHubSimulation {
  /** Vent (m/s × 100), négatif = de dos. */
  windX100?: number;
  /** Pente (% × 100). */
  inclineX100?: number;
  /** cw·A × 10000 (0,51 → 5100). */
  cwaX10000?: number;
  /** Crr × 100000 (0,004 → 400). */
  crrX100000?: number;
}

export interface ZwiftHubPhysical {
  /** Braquet (plateau / pignon) × 10000. */
  gearRatioX10000?: number;
  bikeWeightX100?: number;
  riderWeightX100?: number;
}

export interface ZwiftHubCommand {
  powerTarget?: number;
  simulation?: ZwiftHubSimulation;
  physical?: ZwiftHubPhysical;
}

function varintField(field: number, value: number, out: number[]): void {
  writeVarint(field * 8, out);
  writeVarint(Math.max(0, Math.round(value)), out);
}

function sintField(field: number, value: number, out: number[]): void {
  writeVarint(field * 8, out);
  writeVarint(zigzagEncode(Math.round(value)), out);
}

function messageField(field: number, body: number[], out: number[]): void {
  writeVarint(field * 8 + 2, out);
  writeVarint(body.length, out);
  out.push(...body);
}

/** Corps protobuf d'une HubCommand (sans le préfixe 0x04). */
export function encodeZwiftHubCommandBody(c: ZwiftHubCommand): Uint8Array {
  const out: number[] = [];
  if (c.powerTarget !== undefined) varintField(3, c.powerTarget, out);
  if (c.simulation) {
    const s = c.simulation;
    const body: number[] = [];
    if (s.windX100 !== undefined) sintField(1, s.windX100, body);
    if (s.inclineX100 !== undefined) sintField(2, s.inclineX100, body);
    if (s.cwaX10000 !== undefined) varintField(3, s.cwaX10000, body);
    if (s.crrX100000 !== undefined) varintField(4, s.crrX100000, body);
    messageField(4, body, out);
  }
  if (c.physical) {
    const p = c.physical;
    const body: number[] = [];
    if (p.gearRatioX10000 !== undefined) varintField(2, p.gearRatioX10000, body);
    if (p.bikeWeightX100 !== undefined) varintField(4, p.bikeWeightX100, body);
    if (p.riderWeightX100 !== undefined) varintField(5, p.riderWeightX100, body);
    messageField(5, body, out);
  }
  return Uint8Array.from(out);
}

/** Trame complète d'une HubCommand (à écrire sur 00000003). */
export function encodeZwiftHubCommand(c: ZwiftHubCommand): Uint8Array {
  return Uint8Array.of(ZWIFT_HUB_MESSAGE.command, ...encodeZwiftHubCommandBody(c));
}

/** Trame d'une HubRequest. */
export function encodeZwiftHubRequest(dataId: number): Uint8Array {
  const out: number[] = [ZWIFT_HUB_MESSAGE.request];
  varintField(1, dataId, out);
  return Uint8Array.from(out);
}

/** Pente pour le trainer : 0 n'est jamais envoyé (Incyclist : remplacé par 0,01 %). */
export function zwiftHubInclineX100(gradePercent: number): number {
  const v = Math.round(gradePercent * 100);
  return v === 0 || Number.isNaN(v) ? 1 : v;
}

export interface ZwiftHubRidingData {
  powerW?: number;
  cadenceRpm?: number;
  speedKmh?: number;
  heartRateBpm?: number;
}

export interface ZwiftHubSettings {
  windX100?: number;
  inclineX100?: number;
  gearRatioX10000?: number;
  bikeWeightX100?: number;
  riderWeightX100?: number;
  crrX100000?: number;
}

export type ZwiftHubNotification =
  | { kind: 'ridingData'; data: ZwiftHubRidingData }
  | { kind: 'settings'; settings: ZwiftHubSettings }
  | { kind: 'pairConfirmed' }
  | { kind: 'other'; type: number };

function num(fields: ProtoField[], n: number): number | undefined {
  return fields.find((f) => f.field === n && f.wireType === 0)?.value;
}

function sint(fields: ProtoField[], n: number): number | undefined {
  const v = num(fields, n);
  return v === undefined ? undefined : zigzagDecode(v);
}

function bytesOf(fields: ProtoField[], n: number): Uint8Array | undefined {
  return fields.find((f) => f.field === n && f.wireType === 2)?.bytes;
}

function decodeSettings(sub: Uint8Array): ZwiftHubSettings {
  const f = parseProtobuf(sub);
  const out: ZwiftHubSettings = {};
  const set = <K extends keyof ZwiftHubSettings>(k: K, v: number | undefined) => {
    if (v !== undefined) out[k] = v;
  };
  set('windX100', sint(f, 5));
  set('inclineX100', sint(f, 6));
  set('gearRatioX10000', num(f, 8));
  set('bikeWeightX100', num(f, 11));
  set('riderWeightX100', num(f, 12));
  set('crrX100000', num(f, 13));
  return out;
}

/** Décode une notification de 00000002 ou 00000004 (lève ProtocolError si le protobuf est tronqué). */
export function decodeZwiftHubNotification(data: ByteSource): ZwiftHubNotification {
  const b = toBytes(data);
  if (isZwiftHubPairConfirmation(b)) return { kind: 'pairConfirmed' };
  const type = b[0] ?? -1;
  const body = b.subarray(1);
  if (type === ZWIFT_HUB_MESSAGE.ridingData) {
    const f = parseProtobuf(body);
    const data: ZwiftHubRidingData = {};
    const power = num(f, 1);
    const cadence = num(f, 2);
    const speed = num(f, 3);
    const hr = num(f, 4);
    if (power !== undefined) data.powerW = power;
    if (cadence !== undefined) data.cadenceRpm = cadence;
    if (speed !== undefined) data.speedKmh = speed / 100;
    if (hr !== undefined) data.heartRateBpm = hr;
    return { kind: 'ridingData', data };
  }
  if (type === ZWIFT_HUB_MESSAGE.deviceInfo) {
    const env = parseProtobuf(body);
    const messageType = num(env, 1) ?? 0;
    const payload = bytesOf(env, 2);
    if (payload && messageType >= 512 && messageType < 526) {
      const sub = bytesOf(parseProtobuf(payload), 1);
      return { kind: 'settings', settings: sub ? decodeSettings(sub) : {} };
    }
  }
  return { kind: 'other', type };
}

/** Encode une enveloppe de réglages (simulateur, tests). */
export function encodeZwiftHubSettingsNotification(s: ZwiftHubSettings, messageType = ZWIFT_HUB_SETTINGS_DATA_ID): Uint8Array {
  const sub: number[] = [];
  if (s.windX100 !== undefined) sintField(5, s.windX100, sub);
  if (s.inclineX100 !== undefined) sintField(6, s.inclineX100, sub);
  if (s.gearRatioX10000 !== undefined) varintField(8, s.gearRatioX10000, sub);
  if (s.bikeWeightX100 !== undefined) varintField(11, s.bikeWeightX100, sub);
  if (s.riderWeightX100 !== undefined) varintField(12, s.riderWeightX100, sub);
  if (s.crrX100000 !== undefined) varintField(13, s.crrX100000, sub);
  const settings: number[] = [];
  messageField(1, sub, settings);
  const env: number[] = [];
  varintField(1, messageType, env);
  messageField(2, settings, env);
  return Uint8Array.of(ZWIFT_HUB_MESSAGE.deviceInfo, ...env);
}

/** Encode des données de pédalage (simulateur, tests). */
export function encodeZwiftHubRidingData(d: ZwiftHubRidingData): Uint8Array {
  const out: number[] = [ZWIFT_HUB_MESSAGE.ridingData];
  if (d.powerW !== undefined) varintField(1, d.powerW, out);
  if (d.cadenceRpm !== undefined) varintField(2, d.cadenceRpm, out);
  if (d.speedKmh !== undefined) varintField(3, d.speedKmh * 100, out);
  if (d.heartRateBpm !== undefined) varintField(4, d.heartRateBpm, out);
  return Uint8Array.from(out);
}
