/**
 * Bkool Smart Pro / Pro 2 / Pro 3 en Bluetooth : données par le Cycling Power Service standard, commandes par
 * pages FE-C de 8 octets écrites telles quelles (sans enveloppe ANT, contrairement au Tacx) sur la
 * caractéristique f03ee002-… du service propriétaire f03eee01-….
 *
 * Particularités reprises d'Incyclist (incyclist/devices, src/ble/bkool, licence MIT, © 2021 Incyclist ;
 * voir packages/devices/THIRD_PARTY_NOTICES.md), elles-mêmes vérifiées contre qdomyos-zwift :
 *   - le service propriétaire n'apparaît qu'après connexion : le trainer se reconnaît à son nom (« BkoolSmartPro… ») ;
 *   - l'octet 1 des pages 0x30–0x33 vaut 0x25 au lieu de 0xFF (réservé en FE-C) ; la page 0x37 garde sa charge utile ;
 *   - pas de prise de contrôle ; le « niveau de résistance » est envoyé comme une pente (niveau / 10).
 */
import {
  encodeFecBasicResistance,
  encodeFecTargetPower,
  encodeFecTrackResistance,
  encodeFecUserConfiguration,
  encodeFecWindResistance,
  type FecTrackResistance,
  type FecUserConfiguration,
  type FecWindResistance,
} from '../ant/fec.ts';

export const BKOOL = {
  service: 'f03eee01-4910-473c-be46-960948c2f59c',
  control: 'f03ee002-4910-473c-be46-960948c2f59c',
  /** Octet 1 imposé des pages de commande. */
  frameMarker: 0x25,
} as const;

/** Bkool Smart Pro, Pro 2, Pro 3 (pas les Smart Go ni les vélos Bkool, autres protocoles). */
export function isBkoolSmartProName(name: string | undefined): boolean {
  return !!name && name.trim().toUpperCase().startsWith('BKOOLSMARTPRO');
}

function marked(page: Uint8Array): Uint8Array {
  const out = page.slice();
  out[1] = BKOOL.frameMarker;
  return out;
}

export const encodeBkoolTargetPower = (watts: number): Uint8Array => marked(encodeFecTargetPower(watts));
export const encodeBkoolTrackResistance = (p: FecTrackResistance): Uint8Array => marked(encodeFecTrackResistance(p));
export const encodeBkoolWindResistance = (p: FecWindResistance = {}): Uint8Array => marked(encodeFecWindResistance(p));
export const encodeBkoolBasicResistance = (percent: number): Uint8Array => marked(encodeFecBasicResistance(percent));
/** Page 0x37 : identique à la page FE-C (les octets 1–2 portent le poids du cycliste). */
export const encodeBkoolUserConfiguration = (c: FecUserConfiguration): Uint8Array => encodeFecUserConfiguration(c);
