import { SHOP_WALL_STRIDE } from './sidewalks.ts';

/**
 * Boutiques derrière les vitrines, sans dépendance à Three.js (testé dans test/shopPlan.test.ts) : métier, nom et bout de
 * façade de chacune. Les vraies (OpenStreetMap, fichier `street` de la tuile) quand le monde en a ; sinon des métiers de
 * quartier tirés du lieu, avec des noms inventés, toujours les mêmes au même endroit.
 */

export type Trade =
  | 'bakery' | 'cafe' | 'restaurant' | 'pharmacy' | 'butcher' | 'greengrocer' | 'cheese' | 'fish' | 'tobacco' | 'bank'
  | 'florist' | 'hairdresser' | 'books' | 'wine' | 'grocery' | 'clothes' | 'optician' | 'bicycle' | 'shop';

export interface TradeLook {
  /** Fréquence relative dans une rue commerçante. */
  weight: number;
  /** Fond du bandeau, lettres, toile du store (sRGB). */
  board: string;
  ink: string;
  awning: string;
  /** Enseigne en drapeau (dessin de l'atlas, shopSigns.ts). */
  icon: string | null;
  terrace: boolean;
  names: readonly string[];
}

export const TRADES: Record<Trade, TradeLook> = {
  bakery: { weight: 3, board: '#6b4320', ink: '#f3dfae', awning: '#c79a4b', icon: 'croissant', terrace: false, names: ['Boulangerie', 'Boulangerie Pâtisserie', 'Au Bon Pain Doré', 'Le Fournil du Quartier'] },
  cafe: { weight: 3.2, board: '#5a1620', ink: '#f2e3c4', awning: '#7a1f2b', icon: 'cup', terrace: true, names: ['Café du Marché', 'Le Petit Zinc', 'Café des Sports', 'Bar du Coin', 'Café de la Place'] },
  restaurant: { weight: 3, board: '#17362c', ink: '#ecd9a0', awning: '#1f4a3c', icon: 'cutlery', terrace: true, names: ['Restaurant', 'Chez Marcel', 'La Bonne Table', 'Brasserie du Coin', 'Le Bistrot Vert'] },
  pharmacy: { weight: 1.3, board: '#f1f4ef', ink: '#0d7a3c', awning: '#1d8a4a', icon: 'cross', terrace: false, names: ['Pharmacie'] },
  butcher: { weight: 1.2, board: '#8c1c1c', ink: '#fff3e2', awning: '#a32626', icon: null, terrace: false, names: ['Boucherie', 'Boucherie Charcuterie'] },
  greengrocer: { weight: 1.2, board: '#2f6b2b', ink: '#fbf6dc', awning: '#3d8537', icon: null, terrace: false, names: ['Primeur', 'Fruits et Légumes'] },
  cheese: { weight: 0.8, board: '#e2b84a', ink: '#3b2a12', awning: '#d9a93a', icon: null, terrace: false, names: ['Fromagerie', 'Crèmerie'] },
  fish: { weight: 0.6, board: '#1c4c78', ink: '#f2f6f8', awning: '#26649b', icon: null, terrace: false, names: ['Poissonnerie'] },
  tobacco: { weight: 1.1, board: '#26262a', ink: '#f0e8d8', awning: '#8d1f24', icon: 'carrot', terrace: false, names: ['Tabac Presse', 'Tabac'] },
  bank: { weight: 0.9, board: '#1f3356', ink: '#f2f4f7', awning: '#1f3356', icon: null, terrace: false, names: ['Banque'] },
  florist: { weight: 1, board: '#3b5a45', ink: '#f7e7ea', awning: '#b8607a', icon: 'flower', terrace: false, names: ['Fleuriste', 'Fleurs du Jour'] },
  hairdresser: { weight: 1.8, board: '#22232a', ink: '#e9e3da', awning: '#3a3b46', icon: 'scissors', terrace: false, names: ['Coiffeur', 'Salon de Coiffure', 'Coiffure Mixte'] },
  books: { weight: 1.1, board: '#1f3a4a', ink: '#f1e6c9', awning: '#28506a', icon: 'book', terrace: false, names: ['Librairie', 'Librairie Papeterie'] },
  wine: { weight: 0.9, board: '#3d1428', ink: '#e8cf98', awning: '#561c38', icon: null, terrace: false, names: ['Cave à Vins', 'Caviste'] },
  grocery: { weight: 1.6, board: '#2a5a3a', ink: '#fbf1cf', awning: '#c23b2e', icon: null, terrace: false, names: ['Alimentation', 'Épicerie', 'Épicerie Fine'] },
  clothes: { weight: 1.8, board: '#ece6da', ink: '#2a2826', awning: '#57524a', icon: null, terrace: false, names: ['Prêt-à-Porter', 'La Garde-Robe', 'Chaussures'] },
  optician: { weight: 0.9, board: '#20506b', ink: '#f3f6f7', awning: '#2b6a8c', icon: 'glasses', terrace: false, names: ['Opticien', 'Optique du Centre'] },
  bicycle: { weight: 0.7, board: '#d8572a', ink: '#fff6e6', awning: '#d8572a', icon: 'bike', terrace: false, names: ['Cycles Robert', 'Vélos Réparation'] },
  shop: { weight: 0, board: '#2c3a40', ink: '#efe9db', awning: '#41545c', icon: null, terrace: false, names: ['Boutique'] },
};
const ORDER = Object.keys(TRADES) as Trade[];
const TOTAL = ORDER.reduce((s, t) => s + TRADES[t].weight, 0);

/** Boutique relevée dans OpenStreetMap. */
export interface RealShop {
  x: number;
  z: number;
  trade: Trade;
  name: string;
}

export interface Shop {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Hauteur du rez-de-chaussée (m). */
  rdc: number;
  trade: Trade;
  name: string;
}

/** Façade visée pour une boutique inventée, et la plus courte (m). */
const FRONT_M = 7;
const MIN_FRONT_M = 2.6;
/** Une vraie boutique est rattachée à la vitrine la plus proche, si elle est à moins de (m) : le point OSM est souvent au milieu du bâtiment. */
const REACH_M = 14;

/** Tirage de 0 à 1 propre à un lieu (au décimètre). */
function draw(x: number, z: number, salt: number): number {
  let h = Math.imul(Math.round(x * 10), 374761393) ^ Math.imul(Math.round(z * 10), 668265263) ^ Math.imul(salt, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function pickTrade(u: number): Trade {
  let x = u * TOTAL;
  for (const t of ORDER) if ((x -= TRADES[t].weight) < 0) return t;
  return 'clothes';
}

/** Bas du bandeau d'enseigne au-dessus du trottoir (m) : sous le plancher de l'étage, et le store passe encore dessous. */
export const boardY = (rdc: number): number => Math.max(2.5, rdc - 0.95);

export function planShops(shopWalls: readonly number[], real: readonly RealShop[] | null = null): Shop[] {
  const walls: Array<{ ax: number; az: number; bx: number; bz: number; rdc: number; len: number; at: Array<{ s: number; shop: RealShop }> }> = [];
  for (let i = 0; i + SHOP_WALL_STRIDE - 1 < shopWalls.length; i += SHOP_WALL_STRIDE) {
    const [ax, az, bx, bz, rdc] = shopWalls.slice(i, i + SHOP_WALL_STRIDE) as [number, number, number, number, number];
    const len = Math.hypot(bx - ax, bz - az);
    if (len >= MIN_FRONT_M) walls.push({ ax, az, bx, bz, rdc, len, at: [] });
  }
  const out: Shop[] = [];
  const front = (w: (typeof walls)[number], s0: number, s1: number, trade: Trade, name: string) => {
    const x = (s: number) => w.ax + ((w.bx - w.ax) * s) / w.len;
    const z = (s: number) => w.az + ((w.bz - w.az) * s) / w.len;
    out.push({ ax: x(s0), az: z(s0), bx: x(s1), bz: z(s1), rdc: w.rdc, trade, name });
  };
  if (real) {
    for (const shop of real) {
      let best: (typeof walls)[number] | null = null;
      let dist = REACH_M;
      let at = 0;
      for (const w of walls) {
        const s = Math.min(w.len, Math.max(0, ((shop.x - w.ax) * (w.bx - w.ax) + (shop.z - w.az) * (w.bz - w.az)) / w.len));
        const d = Math.hypot(w.ax + ((w.bx - w.ax) * s) / w.len - shop.x, w.az + ((w.bz - w.az) * s) / w.len - shop.z);
        // Vitrine déjà pleine : la suivante.
        if (d < dist && (w.at.length + 1) * MIN_FRONT_M <= w.len) {
          best = w;
          dist = d;
          at = s;
        }
      }
      best?.at.push({ s: at, shop });
    }
    for (const w of walls) {
      if (!w.at.length) continue;
      w.at.sort((a, b) => a.s - b.s);
      // Une part de façade chacune, dans l'ordre de la rue.
      const step = w.len / w.at.length;
      w.at.forEach(({ s, shop }, k) => {
        const half = Math.min(step, 9) / 2;
        const mid = Math.min((k + 1) * step - half, Math.max(k * step + half, s));
        front(w, mid - half, mid + half, shop.trade, shop.name);
      });
    }
    return out;
  }
  for (const w of walls) {
    const n = Math.max(1, Math.round(w.len / FRONT_M));
    let last: Trade | null = null;
    for (let k = 0; k < n; k++) {
      const s0 = (w.len * k) / n;
      const mx = w.ax + ((w.bx - w.ax) * (s0 + w.len / n / 2)) / w.len;
      const mz = w.az + ((w.bz - w.az) * (s0 + w.len / n / 2)) / w.len;
      let trade = pickTrade(draw(mx, mz, 1));
      // Deux voisines du même métier : on retire.
      for (let t = 2; trade === last && t < 6; t++) trade = pickTrade(draw(mx, mz, t));
      last = trade;
      const names = TRADES[trade].names;
      front(w, s0, s0 + w.len / n, trade, names[Math.floor(draw(mx, mz, 9) * names.length)] as string);
    }
  }
  return out;
}
