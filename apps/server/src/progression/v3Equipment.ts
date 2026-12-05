import { readFile } from 'node:fs/promises';
import {
  V3_REAL_BIKE_TYPES, V3_REAL_EXCLUDED_BIKES, V3_REAL_WHEELS, bikeLevel, cyclingV3Gear, gearLevel,
  mountedWheel, v3BikeEffect, wheelLevel, type V3BikeStats, type V3GearStats, type V3RideEquipment, type V3WheelStats,
} from '@allezrobert/shared';

type Catalog = { bikes: V3BikeStats[]; wheels?: V3WheelStats[] };
type EquipmentCatalog = { bikes: V3BikeStats[]; wheels: V3WheelStats[]; gear: V3GearStats[] };
const realRoot = new URL('../../../client/public/models/avatar/v3/', import.meta.url);

export function v3RaceCatalog(internalUrl: string, fetchFn: typeof fetch) {
  const cache = new Map<V3RideEquipment['style'], Promise<EquipmentCatalog>>();
  async function load(style: V3RideEquipment['style']): Promise<EquipmentCatalog> {
    if (style === 'real') {
      const [catalog, gear] = await Promise.all(['catalogue.json', 'base-gear.json'].map(path => readFile(new URL(path, realRoot), 'utf8').then(json => JSON.parse(json))));
      const bikes = (catalog as Catalog).bikes.filter(bike => V3_REAL_BIKE_TYPES.has(bike.type) && !V3_REAL_EXCLUDED_BIKES.has(bike.id));
      return { bikes, wheels: V3_REAL_WHEELS, gear };
    }
    if (!internalUrl) throw new Error('Catalogue Bêta indisponible');
    const read = async (path: string) => {
      const response = await fetchFn(`${internalUrl}/internal/${path}`, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error('Catalogue Bêta indisponible');
      return await response.json();
    };
    const [catalog, items] = await Promise.all([read('catalogue'), read('gear')]);
    return { bikes: (catalog as Catalog).bikes, wheels: (catalog as Catalog).wheels ?? [], gear: cyclingV3Gear(items as V3GearStats[]) };
  }
  return (style: V3RideEquipment['style']): Promise<EquipmentCatalog> => {
    const ready = cache.get(style);
    if (ready) return ready;
    const pending = load(style).catch(error => { cache.delete(style); throw error; });
    cache.set(style, pending);
    return pending;
  };
}

/** Vérifie les identifiants avant de calculer le poids et la traînée dans la salle. */
export function resolveV3RideEquipment(selection: V3RideEquipment, catalog: EquipmentCatalog, level: number, owned: readonly string[], competitive: boolean) {
  const { bikes, wheels, gear } = catalog;
  const bike = bikes.find(row => row.id === selection.bike);
  if (!bike || (competitive && bikeLevel(bike, bikes) > level)) return undefined;
  const wheel = mountedWheel(selection, bike, wheels);
  if (competitive && wheel && (wheel.realTune ? !owned.includes(wheel.id) : wheelLevel(wheel, wheels) > level)) return undefined;
  const kit: NonNullable<V3RideEquipment['kit']> = {};
  for (const [type, piece] of Object.entries(selection.kit ?? {})) {
    const item = gear.find(row => row.id === piece.id && row.type === type);
    if (!item) continue;
    if (competitive && gearLevel(item, gear) > level) return undefined;
    kit[type] = piece;
  }
  const equipment: V3RideEquipment = { ...selection, wheels: wheel?.id, kit };
  return { equipment, setup: v3BikeEffect(equipment, bikes, gear, wheels).setup };
}
