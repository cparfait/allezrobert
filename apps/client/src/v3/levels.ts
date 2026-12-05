import { levelProgress } from '@allezrobert/shared';
import { loadProgress } from '../ui/garage.ts';

export { bikeLevel, gearLevel, wheelLevel, V3_MAX_LEVEL, V3_TOP_GEAR_LEVEL, V3_FREE_TYPES } from '@allezrobert/shared';

/** Niveau du joueur (progression locale, synchronisée avec le compte). */
export function playerLevel(): number {
  try {
    return levelProgress(loadProgress().xp).level;
  } catch {
    return 1;
  }
}
