/**
 * Chiffres de la carte de fin de sortie choisis par le coureur (idée Tour du Pain) : pastilles sur le bilan, choix
 * gardé sur cet appareil. Sans choix, la carte garde ses sept chiffres habituels.
 */
export type CardStat = 'distance' | 'time' | 'avg' | 'np' | 'tss' | 'kcal' | 'elev' | 'speed';

export const CARD_STATS: readonly CardStat[] = ['distance', 'time', 'avg', 'np', 'tss', 'kcal', 'elev', 'speed'];
export const DEFAULT_CARD_STATS: readonly CardStat[] = ['distance', 'time', 'avg', 'np', 'tss', 'kcal', 'elev'];
/** Au plus sept chiffres sur la carte (deux colonnes, quatre lignes). */
export const MAX_CARD_STATS = 7;

export const CARD_STAT_LABEL: Record<CardStat, { fr: string; en: string }> = {
  distance: { fr: 'Distance', en: 'Distance' },
  time: { fr: 'Durée', en: 'Time' },
  avg: { fr: 'Puissance moy.', en: 'Avg power' },
  np: { fr: 'NP', en: 'NP' },
  tss: { fr: 'TSS', en: 'TSS' },
  kcal: { fr: 'kcal', en: 'kcal' },
  elev: { fr: 'D+', en: 'Elev.' },
  speed: { fr: 'Vitesse moy.', en: 'Avg speed' },
};

const KEY = 'ar.cardStats';

/** Choix enregistré (ordre de CARD_STATS), ou le choix par défaut. */
export function loadCardStats(): CardStat[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;
    if (Array.isArray(raw)) {
      const picked = CARD_STATS.filter((k) => raw.includes(k));
      if (picked.length) return picked;
    }
  } catch {
    // Stockage indisponible : choix par défaut.
  }
  return [...DEFAULT_CARD_STATS];
}

export function saveCardStats(stats: readonly CardStat[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(stats));
  } catch {
    // Choix seulement pour cette fois.
  }
}

/** Ajoute ou retire un chiffre ; jamais moins d'un, jamais plus de MAX_CARD_STATS. */
export function toggleCardStat(current: readonly CardStat[], k: CardStat): CardStat[] {
  const on = current.includes(k);
  if (on && current.length <= 1) return [...current];
  if (!on && current.length >= MAX_CARD_STATS) return [...current];
  const next = on ? current.filter((x) => x !== k) : [...current, k];
  return CARD_STATS.filter((x) => next.includes(x));
}
