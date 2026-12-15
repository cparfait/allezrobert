import { requestV3Access, v3AccessStatus } from './v3Access.ts';

declare const __AR_V3_PROTECTED__: boolean;

/**
 * Style graphique : « lowpoly » (jeu vidéo : facettes, aplats de couleur, sans textures photo, monde plus
 * peuplé) ou « real » (semi-réalisme), choisi au premier lancement (tutoriel) puis dans les réglages. Lu une fois au chargement : les matériaux
 * sont construits dans les constructeurs, changer de style recharge la page.
 * ?style=real|lowpoly|v3 a priorité sur localStorage ar.style ; défaut : réaliste.
 */
export type GraphicStyle = 'lowpoly' | 'real' | 'v3';
export const V3_AVAILABLE = import.meta.env?.DEV === true
  || (typeof __AR_V3_PROTECTED__ !== 'undefined' && __AR_V3_PROTECTED__);

export const STYLE_KEY = 'ar.style';
const DEFAULT_STYLE: GraphicStyle = 'real';
const pendingV3 = 'ar.style.v3.pending';
const protectedV3 = typeof __AR_V3_PROTECTED__ !== 'undefined' && __AR_V3_PROTECTED__;
/** Attente maximale de l'état de l'accès V3 au chargement (ms). */
const V3_STATUS_TIMEOUT_MS = 6000;

function readStyle(): GraphicStyle {
  try {
    const raw = new URLSearchParams(location.search).get('style') ?? localStorage.getItem(STYLE_KEY);
    return raw === 'real' || raw === 'lowpoly' || (raw === 'v3' && V3_AVAILABLE) ? raw : DEFAULT_STYLE;
  } catch {
    return DEFAULT_STYLE;
  }
}

async function bootStyle(): Promise<GraphicStyle> {
  const style = readStyle();
  if (style !== 'v3' || !protectedV3) return style;
  const activating = sessionStorage.getItem(pendingV3) === '1';
  sessionStorage.removeItem(pendingV3);
  // Cet appel retient l'évaluation de tous les modules du jeu (await de premier niveau) : au-delà de
  // V3_STATUS_TIMEOUT_MS sans réponse, le service est tenu pour injoignable (même repli que hors ligne).
  const status = activating ? 403 : await Promise.race([v3AccessStatus(), new Promise<number>((resolve) => setTimeout(() => resolve(503), V3_STATUS_TIMEOUT_MS))]);
  // Pas de réseau et rien de copié sur le disque : sortie en Réel cette fois, le choix V3 reste enregistré.
  // 404 : la Beta n'est pas ouverte à cette adresse IP ; ni code demandé, ni mention à l'écran.
  if (status === 503 || status === 404) return DEFAULT_STYLE;
  const allowed = status === 204 || await requestV3Access();
  if (activating || !allowed) {
    const url = new URL(location.href);
    url.searchParams.delete('style');
    history.replaceState(history.state, '', url);
  }
  if (allowed) {
    if (activating) localStorage.setItem(STYLE_KEY, 'v3');
    return 'v3';
  }
  const saved = localStorage.getItem(STYLE_KEY);
  if (saved === 'v3') localStorage.removeItem(STYLE_KEY);
  return saved === 'lowpoly' ? 'lowpoly' : DEFAULT_STYLE;
}

export const GRAPHIC_STYLE: GraphicStyle = typeof location === 'undefined' ? DEFAULT_STYLE : await bootStyle();
/** Style jeu vidéo (low poly) actif. */
export const LOW_POLY = GRAPHIC_STYLE === 'lowpoly';
export const V3_STYLE = GRAPHIC_STYLE === 'v3';
/**
 * Coureurs Zwift (V3) dans le style Réel : refonte des personnages Réel à partir des modèles Zwift.
 * Essai en développement : `?style=real&reelv3=1` ; une fois les assets livrés en public et recalés,
 * cette valeur devient `GRAPHIC_STYLE === 'real'`.
 */
export const REAL_V3 = GRAPHIC_STYLE === 'real' && typeof location !== 'undefined'
  && new URLSearchParams(location.search).get('reelv3') !== '0';
/** Coureurs V3 actifs : style Bêta, ou style Réel en refonte. */
export const V3_RIDERS = V3_STYLE || REAL_V3;

/** La Beta est-elle à proposer dans les Réglages ? Le service ne répond 204 ou 403 (code à saisir) qu'aux adresses autorisées. */
export async function v3Offered(): Promise<boolean> {
  if (!V3_AVAILABLE) return false;
  if (!protectedV3 || V3_STYLE) return true;
  const status = await v3AccessStatus();
  return status === 204 || status === 403;
}

/** Change le style et recharge (les matériaux du monde sont construits au chargement). */
export function setGraphicStyle(style: GraphicStyle): void {
  const url = new URL(location.href);
  url.searchParams.delete('style');
  if (style === 'v3' && protectedV3) {
    sessionStorage.setItem(pendingV3, '1');
    url.searchParams.set('style', 'v3');
  } else {
    localStorage.setItem(STYLE_KEY, style);
  }
  location.replace(url.toString());
}
