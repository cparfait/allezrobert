/** Aides autour de la liaison GATT et de la reconnaissance des appareils. */
import type { DeviceKind } from '@allezrobert/shared';
import {
  BKOOL,
  OPENBIKECONTROL,
  WAHOO_TRAINER,
  HEADWIND,
  SERVICE,
  SHIMANO_DFLY,
  SRAM_AXS,
  TACX_FEC,
  ZWIFT_CONTROLLER,
  normalizeUuid,
  isBkoolSmartProName,
  isSramAxsUuid,
  isWahooKickrName,
  sramAxsSerialFromName,
  type ExperimentalAdapters,
} from '@allezrobert/protocols';
import type { GattConnection, GattServiceInfo } from './types.ts';

export function hasService(services: readonly GattServiceInfo[] | readonly string[], uuid: string): boolean {
  const u = normalizeUuid(uuid);
  for (const s of services) {
    const id = typeof s === 'string' ? s : s.uuid;
    try {
      if (normalizeUuid(id) === u) return true;
    } catch {
      // UUID illisible : ignorée
    }
  }
  return false;
}

export function hasCharacteristic(conn: GattConnection, service: string, characteristic: string): boolean {
  const s = normalizeUuid(service);
  const c = normalizeUuid(characteristic);
  const svc = conn.services.find((x) => normalizeUuid(x.uuid) === s);
  return !!svc && svc.characteristics.some((x) => normalizeUuid(x.uuid) === c);
}

/** Tente une lecture, renvoie undefined en cas d'échec (caractéristique optionnelle). */
export async function tryRead(conn: GattConnection, service: string, characteristic: string): Promise<Uint8Array | undefined> {
  if (!hasCharacteristic(conn, service, characteristic)) return undefined;
  try {
    return await conn.read(service, characteristic);
  } catch {
    return undefined;
  }
}

/** Déduit les rôles possibles d'un appareil à partir de ses services annoncés et de son nom. */
export function kindsFromServices(services: readonly string[], name = '', experimental: Partial<ExperimentalAdapters> = {}): DeviceKind[] {
  const kinds = new Set<DeviceKind>();
  const isTrainer = hasService(services, SERVICE.fitnessMachine) || hasService(services, TACX_FEC.service) || isVendorTrainer(services, name);
  if (isTrainer) kinds.add('trainer');
  else if (hasService(services, SERVICE.cyclingPower)) kinds.add('power');
  if (hasService(services, SERVICE.heartRate)) kinds.add('heartRate');
  if (!isTrainer && hasService(services, SERVICE.cyclingSpeedCadence)) {
    kinds.add('cadence');
    kinds.add('speed');
  }
  if (!isTrainer && kinds.has('power')) kinds.add('cadence');
  if (experimental.zwiftControllers && (hasService(services, ZWIFT_CONTROLLER.service) || hasService(services, ZWIFT_CONTROLLER.rideService) || /^zwift (click|play|ride)/i.test(name))) {
    kinds.add('shifter');
  }
  if (hasService(services, OPENBIKECONTROL.service)) kinds.add('shifter');
  if (experimental.shimanoDfly && hasService(services, SHIMANO_DFLY.service)) kinds.add('shifter');
  if (experimental.sramAxs && (isSramAxs(services) || sramAxsSerialFromName(name) !== undefined)) kinds.add('shifter');
  if (experimental.headwind && (hasService(services, HEADWIND.service) || /headwind/i.test(name))) kinds.add('fan');
  return [...kinds];
}

/**
 * Trainer sans FTMS ni FE-C qui n'annonce que le Cycling Power Service : Bkool Smart Pro (reconnu à son nom, son
 * service n'apparaît qu'après connexion), Wahoo KICKR d'avant le FTMS (nom ou service propriétaire annoncé).
 */
export function isVendorTrainer(services: readonly GattServiceInfo[] | readonly string[], name = ''): boolean {
  if (hasService(services, BKOOL.service) || hasService(services, WAHOO_TRAINER.advertisedService)) return true;
  return hasService(services, SERVICE.cyclingPower) && (isBkoolSmartProName(name) || isWahooKickrName(name));
}

/** Préfixes de nom des trainers à protocole propriétaire (filtres Web Bluetooth, sensibles à la casse). */
export const VENDOR_TRAINER_NAME_PREFIXES: readonly string[] = ['KICKR', 'Wahoo KICKR', 'BkoolSmartPro', 'BKOOLSMARTPRO'];

/** Services à demander pour une famille d'appareils (filtres de recherche). */
export function servicesForKinds(kinds: readonly DeviceKind[] | undefined, experimental: Partial<ExperimentalAdapters> = {}): string[] {
  const all: DeviceKind[] = kinds && kinds.length ? [...kinds] : ['trainer', 'power', 'heartRate', 'cadence', 'speed', 'shifter', 'fan'];
  const out = new Set<string>();
  for (const k of all) {
    if (k === 'trainer') {
      out.add(SERVICE.fitnessMachine);
      out.add(TACX_FEC.service);
    }
    if (k === 'power') out.add(SERVICE.cyclingPower);
    if (k === 'heartRate') out.add(SERVICE.heartRate);
    if (k === 'cadence' || k === 'speed') {
      out.add(SERVICE.cyclingSpeedCadence);
      if (k === 'cadence') out.add(SERVICE.cyclingPower);
    }
    if (k === 'shifter') {
      out.add(OPENBIKECONTROL.service);
      if (experimental.zwiftControllers) {
        out.add(ZWIFT_CONTROLLER.service);
        out.add(ZWIFT_CONTROLLER.rideService);
      }
      if (experimental.shimanoDfly) out.add(SHIMANO_DFLY.service);
      if (experimental.sramAxs) out.add(SRAM_AXS.memberService);
    }
    if (k === 'fan' && experimental.headwind) out.add(HEADWIND.service);
  }
  return [...out];
}

/** Tous les services que le jeu peut utiliser (Web Bluetooth : `optionalServices`). */
export const ALL_KNOWN_SERVICES: string[] = [
  SERVICE.fitnessMachine,
  SERVICE.cyclingPower,
  SERVICE.heartRate,
  SERVICE.cyclingSpeedCadence,
  SERVICE.battery,
  SERVICE.deviceInformation,
  TACX_FEC.service,
  BKOOL.service,
  WAHOO_TRAINER.advertisedService,
  ZWIFT_CONTROLLER.service,
  ZWIFT_CONTROLLER.rideService,
  HEADWIND.service,
  SHIMANO_DFLY.service,
  OPENBIKECONTROL.service,
  // SRAM AXS : seuls ces services sont connus par leur UUID ; Web Bluetooth ne verra pas les autres
  // services de la famille d905xxxx (l'app desktop, elle, découvre tout).
  SRAM_AXS.memberService,
  SRAM_AXS.buttonService,
  SRAM_AXS.bondV1Service,
];

/** Le périphérique expose-t-il des services SRAM AXS (0xFE51 ou famille d905xxxx) ? */
export function isSramAxs(services: readonly GattServiceInfo[] | readonly string[]): boolean {
  if (hasService(services, SRAM_AXS.memberService)) return true;
  return services.some((s) => isSramAxsUuid(typeof s === 'string' ? s : s.uuid));
}

/** Service qui porte une caractéristique donnée (UUID 128 bits normalisé), s'il existe. */
export function serviceOf(conn: GattConnection, characteristic: string): string | undefined {
  const c = normalizeUuid(characteristic);
  return conn.services.find((s) => s.characteristics.some((x) => normalizeUuid(x.uuid) === c))?.uuid;
}
