import { DEFAULT_BIKE, type BikeSetup } from './rider.ts';
import { TUNE_ITEMS } from './tuning.ts';

/** Données de catalogue communes au jeu et à la salle, indépendantes du rendu. */
export type V3BikeStats = {
  id: string; name: string; type: string; weightG?: number; cdaBias?: number;
  wheels?: { id?: string; weightG: number; cdaBias: number };
};
export type V3WheelStats = {
  id: string; kind: 'route' | 'gravel' | 'vtt'; weightG: number; cdaBias: number; realTune?: boolean;
};
export type V3GearStats = {
  id: number; type: string; variant: string; sex: string; weightG?: number; cdaBias?: number; sport?: string;
};
export type V3Selection = {
  bike: string; wheels?: string; color: number; hue?: number; livery?: string; sex?: 'male' | 'female';
  kit?: Record<string, { id: number; color: number; hue?: number }>;
};
export type V3RideEquipment = V3Selection & { style: 'real' | 'beta' };

export const V3_REAL_BIKE_TYPES = new Set(['route', 'chrono', 'gravel', 'vtt']);
export const V3_REAL_EXCLUDED_BIKES = new Set(['bromptonpline2025', 'cannondalepong']);
export const V3_REAL_WHEELS = TUNE_ITEMS.filter(item => item.slot === 'wheelset').map(item => ({
  id: item.id, name: item.name.fr, brand: item.brand ?? '', kind: 'route' as const, realTune: true,
  weightG: Math.round((item.perf?.massKg ?? 0) * 1000),
  cdaBias: ((item.perf?.cdaFactor ?? 1) - 1) * DEFAULT_BIKE.cda,
}));

export function wheelsFor<T extends V3WheelStats>(type: string | undefined, wheels: readonly T[]): T[] {
  return type === 'route' || type === 'chrono' || type === 'gravel'
    ? wheels.filter(wheel => wheel.kind !== 'vtt' && (!wheel.realTune || type !== 'gravel')) : [];
}

export function mountedWheel<T extends V3WheelStats>(equipment: V3Selection, bike: V3BikeStats | undefined, wheels: readonly T[]): T | undefined {
  if (!equipment.wheels || !bike || equipment.wheels === bike.wheels?.id) return undefined;
  return wheelsFor(bike.type, wheels).find(wheel => wheel.id === equipment.wheels);
}

/** Motifs qui signalent un marquage Zwift dans le nom ou la variante d'un article (Watopia, ZA, Big Spin…). */
const ZWIFT_MARK = /zwift|\bzc\b|\bzrl|\bzrs|\bza\b|watopia|makuri|neokyo|\btron|scotty|academy|big ?spin|drop ?shop/i;

/**
 * Article qui affiche un marquage Zwift : jamais proposé ni porté, en Réel comme en Bêta (décision du 2026-12-18).
 * Les maillots « Originals » portent un logo même quand leur nom ne le précise pas.
 */
export function zwiftMarkedV3Gear(item: { name?: string; variant: string }): boolean {
  return ZWIFT_MARK.test((item.name ?? '') + ' ' + item.variant) || /^Originals_/.test(item.variant);
}

/** Les doublons d'Accessories.xml, les articles hors cyclisme et les articles à marquage Zwift sont écartés. */
export function cyclingV3Gear<T extends V3GearStats & { name?: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  return items.filter(item => {
    if (item.sport ? item.sport !== 'cycling' && item.sport !== 'any' : item.type.startsWith('RUNNING_')) return false;
    if (item.type === 'STREAK_FLAIR' || zwiftMarkedV3Gear(item)) return false;
    const key = item.type + '|' + item.variant + '|' + item.sex;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const V3_MAX_LEVEL = 50;
/** Niveau du meilleur objet d'un type (vélos, roues, casques) : le dernier. */
export const V3_TOP_GEAR_LEVEL = V3_MAX_LEVEL;
/** Personnage : jamais lié au niveau. */
export const V3_FREE_TYPES = new Set(['HEAD_TYPE', 'HAIR', 'FACIAL_HAIR']);

/** Perte relative d'un objet : 1 kg pèse comme 1/80 du système, une traînée de 0,01 m² comme 1/30 du CdA. */
const loss = (weightG = 0, cdaBias = 0) => weightG / 80000 + cdaBias / 0.3;

/** Rang d'un objet : sa perte (poids et traînée), puis une valeur stable qui départage les ex aequo. */
type Rank = { loss: number; tie: number };

/**
 * Niveau selon le rang parmi ses semblables, à parts égales : 1 pour le moins bon, V3_TOP_GEAR_LEVEL pour le meilleur.
 * Les ex aequo (77 casques du catalogue ont le même effet) sont départagés par leur identifiant, pour ne pas tomber tous
 * au même niveau.
 */
function rankLevel(own: Rank, all: readonly Rank[]): number {
  if (all.length < 2) return 1;
  const worse = all.filter(other => other.loss > own.loss || (other.loss === own.loss && other.tie < own.tie)).length;
  const share = worse / (all.length - 1);
  return Math.min(V3_TOP_GEAR_LEVEL, 1 + Math.floor(share * V3_TOP_GEAR_LEVEL));
}

/** Valeur stable dans [0, 1[ tirée d'un identifiant (répartition des tenues sans effet, ex aequo). */
function unit(seed: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Même valeur stable pour un identifiant texte (vélos, roues). */
function textUnit(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return unit(h);
}

const memo = new WeakMap<readonly object[], Map<string, Rank[]>>();
/** Rangs des objets d'un même groupe (type de vélo, famille de roues, type d'article), calculés une fois par liste. */
function ranksOf<T extends object>(list: readonly T[], group: string, inGroup: (row: T) => boolean, rank: (row: T) => Rank | undefined): Rank[] {
  let byGroup = memo.get(list);
  if (!byGroup) memo.set(list, byGroup = new Map());
  let values = byGroup.get(group);
  if (!values) byGroup.set(group, values = list.filter(inGroup).map(rank).filter((v): v is Rank => v !== undefined));
  return values;
}

export function bikeLevel(bike: V3BikeStats, bikes: readonly V3BikeStats[]): number {
  if (['canyonaeroad2024', 'base', 'base-tt', 'base-gravel', 'base-mtb'].includes(bike.id) || bike.weightG === undefined) return 1;
  const rank = (row: V3BikeStats) => row.weightG === undefined ? undefined : { loss: loss(row.weightG, row.cdaBias), tie: textUnit(row.id) };
  return rankLevel(rank(bike)!, ranksOf(bikes, 'bike:' + bike.type, row => row.type === bike.type, rank));
}

export function wheelLevel(wheel: V3WheelStats, wheels: readonly V3WheelStats[]): number {
  const rank = (row: V3WheelStats) => ({ loss: loss(row.weightG, row.cdaBias), tie: textUnit(row.id) });
  return rankLevel(rank(wheel), ranksOf(wheels, 'wheel:' + wheel.kind, row => row.kind === wheel.kind, rank));
}

const starter = new Set([452, 2037, 9000, 9001, 9002, 1937, 1965, 1987]);
const hasEffect = (item: V3GearStats) => !!item.weightG || !!item.cdaBias;

export function gearLevel(item: V3GearStats, items: readonly V3GearStats[]): number {
  if (V3_FREE_TYPES.has(item.type) || /^none$/i.test(item.variant) || starter.has(item.id) || item.variant === 'SworksSpSevenL') return 1;
  if (hasEffect(item)) {
    const rank = (row: V3GearStats) => hasEffect(row) ? { loss: loss(row.weightG, row.cdaBias), tie: unit(row.id) } : undefined;
    const all = ranksOf(items, 'gear:' + item.type, row => row.type === item.type, rank);
    // Effets tous égaux (lunettes, chaussures) : rien à classer, réparties comme les tenues.
    const losses = all.map(row => row.loss);
    if (Math.min(...losses) < Math.max(...losses)) return rankLevel(rank(item)!, all);
  }
  return 1 + Math.floor(V3_MAX_LEVEL * unit(item.id));
}

/** Bornes de sûreté : assemblages incomplets (vélos trop légers) ou bonus cumulés extrêmes. */
const MASS_KG: readonly [number, number] = [5.5, 20];
const CDA_DELTA: readonly [number, number] = [-0.06, 0.03];
const clamp = (value: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, value));

export interface V3BikeEffect {
  /** Vélo roulé (masse vélo + accessoires, traînée, pneus). */
  setup: BikeSetup;
  /** Détail pour l'affichage : poids du vélo et des accessoires (kg), écart de traînée (m² et %). */
  bikeKg: number;
  gearKg: number;
  cdaDelta: number;
  dragPct: number;
}

/** Pneus selon le type de vélo (le VTT et le gravel roulent mieux hors enrobé, moins bien sur route). */
function tyreOf(type: string | undefined): BikeSetup['tyre'] {
  return type === 'vtt' ? 'mtb' : type === 'gravel' ? 'gravel' : 'road';
}

export function v3BikeEffect(equipment: V3Selection, bikes: readonly V3BikeStats[], items: readonly V3GearStats[], wheels: readonly V3WheelStats[] = []): V3BikeEffect {
  const bike = bikes.find(row => row.id === equipment.bike);
  // Roues choisies : celles d'origine retranchées du vélo (poids et traînée), les nouvelles ajoutées ; leurs pneus.
  const wheel = mountedWheel(equipment, bike, wheels);
  const swap = wheel?.realTune ? { kg: wheel.weightG / 1000, cda: wheel.cdaBias }
    : wheel && bike?.wheels ? { kg: (wheel.weightG - bike.wheels.weightG) / 1000, cda: wheel.cdaBias - bike.wheels.cdaBias }
      : { kg: 0, cda: 0 };
  const bikeKg = bike?.weightG ? bike.weightG / 1000 + swap.kg : DEFAULT_BIKE.massKg;
  let gearKg = 0;
  let cdaDelta = (bike?.cdaBias ?? 0) + swap.cda;
  for (const selection of Object.values(equipment.kit ?? {})) {
    const item = items.find(row => row.id === selection.id);
    if (!item) continue;
    gearKg += (item.weightG ?? 0) / 1000;
    cdaDelta += item.cdaBias ?? 0;
  }
  cdaDelta = clamp(cdaDelta, CDA_DELTA);
  const massKg = Math.round(clamp(bikeKg + gearKg, MASS_KG) * 100) / 100;
  const cda = Math.round((DEFAULT_BIKE.cda + cdaDelta) * 10000) / 10000;
  const setup: BikeSetup = { ...DEFAULT_BIKE, name: bike ? bike.name : DEFAULT_BIKE.name, massKg, cda, tyre: wheel ? (wheel.kind === 'gravel' ? 'gravel' : 'road') : tyreOf(bike?.type) };
  return { setup, bikeKg, gearKg, cdaDelta, dragPct: (cdaDelta / DEFAULT_BIKE.cda) * 100 };
}
