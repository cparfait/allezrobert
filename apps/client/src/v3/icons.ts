import { strings } from '../i18n/index.ts';

/** Pictogrammes du garage V3 : mêmes tracés que ceux du garage Réel et Poly (ui/menu.ts). */
const svg = (d: string, size = 22) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const V3_ICON = {
  tenue: svg('<path d="M8 3 3 6l2 4 2-1v12h10V9l2 1 2-4-5-3c-.5 1.6-2 2.5-4 2.5S8.5 4.6 8 3Z"/>', 18),
  bike: svg('<circle cx="6" cy="16" r="4"/><circle cx="18" cy="16" r="4"/><path d="M6 16l4-8h5l3 8M10 8 8 5H6M12 16l-2-8"/>', 18),
  dice: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><circle cx="8.5" cy="8.5" r="1.6" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.6" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.6" fill="currentColor" stroke="none"/>', 20),
  /** Curseurs : page de gestion des objets V3. */
  admin: svg('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>', 18),
  /** Disquette : profils enregistrés. */
  save: svg('<path d="M5 3h11.5L21 7.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/><path d="M13 5v1.5"/>', 16),
  face: svg('<circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1"/><circle cx="15" cy="10" r="1"/><path d="M8.5 15c1 1.2 2.2 1.8 3.5 1.8s2.5-.6 3.5-1.8"/>', 18),
};

const S = strings(
  {
    CYCLING_JERSEY: 'Maillot',
    BIB_SHORTS: 'Cuissard',
    HEAD_GEAR: 'Casque',
    GLASSES: 'Lunettes',
    GLOVES: 'Gants',
    SOCKS: 'Chaussettes',
    CYCLING_SHOES: 'Chaussures',
    HEAD_TYPE: 'Tête',
    HAIR: 'Cheveux',
    FACIAL_HAIR: 'Barbe',
  },
  {
    CYCLING_JERSEY: 'Jersey',
    BIB_SHORTS: 'Bib shorts',
    HEAD_GEAR: 'Helmet',
    GLASSES: 'Glasses',
    GLOVES: 'Gloves',
    SOCKS: 'Socks',
    CYCLING_SHOES: 'Shoes',
    HEAD_TYPE: 'Head',
    HAIR: 'Hair',
    FACIAL_HAIR: 'Beard',
  },
);

/** Pictogramme et libellé court de chaque type d'équipement V3, dans l'ordre du garage Réel ; libellé dans la langue de l'interface. */
export const V3_SLOTS: Record<string, { label: string; icon: string }> = {
  CYCLING_JERSEY: { get label() { return S('CYCLING_JERSEY'); }, icon: svg('<path d="M8 3 3 6l2 4 2-1v12h10V9l2 1 2-4-5-3c-.5 1.6-2 2.5-4 2.5S8.5 4.6 8 3Z"/>', 26) },
  BIB_SHORTS: { get label() { return S('BIB_SHORTS'); }, icon: svg('<path d="M7 3h3v7h4V3h3v8l2 10h-5l-2-6-2 6H5l2-10Z"/>', 26) },
  HEAD_GEAR: { get label() { return S('HEAD_GEAR'); }, icon: svg('<path d="M3 15a9 8 0 0 1 18 0v2H3Z"/><path d="M8 8.5 9.5 15M12 7v8M16 8.5 14.5 15"/><path d="M6 17v2.5M18 17v2.5"/>', 26) },
  GLASSES: { get label() { return S('GLASSES'); }, icon: svg('<path d="M2.5 9.5h19"/><path d="M4 9.5c0 4.5 2 6 4.5 6S11 13 11 10M13 10c0 3 .8 5.5 3.5 5.5S20 14 20 9.5"/>', 26) },
  GLOVES: { get label() { return S('GLOVES'); }, icon: svg('<path d="M7 21v-8L5.5 9.5c-.5-1.2 1-2 1.8-1L9 11V4.5c0-1.3 2-1.3 2 0V10V3.5c0-1.3 2-1.3 2 0V10V4.5c0-1.3 2-1.3 2 0V11V6.5c0-1.3 2-1.3 2 0V15c0 3.5-2 6-5.5 6Z"/>', 26) },
  SOCKS: { get label() { return S('SOCKS'); }, icon: svg('<path d="M9 3h6v10l4.5 3c1.5 1 1 4-1.5 4H10c-2 0-2-1.5-2-3Z"/><path d="M9 7h6"/>', 26) },
  CYCLING_SHOES: { get label() { return S('CYCLING_SHOES'); }, icon: svg('<path d="M3 17v-5l5-1 3 3 8 1.5c1.8.3 2.2 3.5 0 3.5H4a1 1 0 0 1-1-1Z"/><path d="M8 11l1.5 2M12 14l1 2"/>', 26) },
  HEAD_TYPE: { get label() { return S('HEAD_TYPE'); }, icon: svg('<circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="10.5" r=".9"/><circle cx="15" cy="10.5" r=".9"/><path d="M8.5 15c1 1.2 2.2 1.8 3.5 1.8s2.5-.6 3.5-1.8"/>', 26) },
  HAIR: { get label() { return S('HAIR'); }, icon: svg('<path d="M5 14c0-6 3-9 7-9s7 3 7 9v1c-2-1-3-3-3-5-2 2-6 2-8 0 0 2-1 4-3 5Z"/>', 26) },
  FACIAL_HAIR: { get label() { return S('FACIAL_HAIR'); }, icon: svg('<path d="M6 8c0 6 2 10 6 10s6-4 6-10M9 14c1 1 5 1 6 0"/>', 26) },
};
