import { DEFAULT_BIKE, type BikeSetup } from '@allezrobert/shared';
export { v3BikeEffect, type V3BikeEffect } from '@allezrobert/shared';

const STORE = 'ar.v3.bikeSetup';

/** Vélo roulé V3 enregistré par le garage, lu au départ d'une sortie (lecture synchrone). */
export function readV3BikeSetup(): BikeSetup | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(STORE) ?? 'null') as BikeSetup | null;
    return value && Number.isFinite(value.massKg) && Number.isFinite(value.cda) ? { ...DEFAULT_BIKE, ...value } : undefined;
  } catch {
    return undefined;
  }
}

export function saveV3BikeSetup(setup: BikeSetup): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(setup));
  } catch { /* stockage indisponible : la sortie garde le vélo du garage Réel/Poly */ }
}
