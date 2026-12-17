/**
 * Langues du jeu. FR et EN sont écrits à côté du code ; ES, DE, IT et PT viennent des catalogues de `locales/`
 * (texte anglais → traduction, voir packages/shared/src/i18n.ts). Tout texte anglais affiché passe par `tx` :
 *
 *   fr ? 'Annuler' : tx('Cancel')        fr ? `${n} tours` : tx`${n} laps`
 *
 * `pnpm --filter @allezrobert/client i18n` relève les textes et liste ceux qui restent à traduire.
 */
import { closestLang, isUiLang, setCatalog, tx, txAll, txRoute, type Catalog, type UiLang } from '@allezrobert/shared';

export { tx, txAll };
export { LANG_FLAGS, LANG_NAMES, UI_LANGS, type UiLang } from '@allezrobert/shared';

/** Langue des textes écrits dans le code : l'anglais sert de base aux langues des catalogues. */
export type Lang = 'fr' | 'en';

const fr = {
  appName: 'Allez Robert !',
  power: 'Puissance',
  heartRate: 'FC',
  cadence: 'Cadence',
  speed: 'Vitesse',
  distance: 'Distance',
  time: 'Temps',
  elevation: 'D+',
  grade: 'Pente',
  gear: 'Rapport',
  balance: 'Équilibre G/D',
  avgPower: 'Moy.',
  np: 'NP',
  lap: 'Tour',
  draft: 'Aspiration',
  riders: 'Coureurs',
  ride: 'Rouler',
  start: 'Départ',
  pause: 'Pause',
  resume: 'Reprendre',
  finish: 'Terminer la sortie',
  exportFit: 'Télécharger le FIT',
  devices: 'Capteurs',
  pair: 'Appairer',
  simulator: 'Simulateur',
  connected: 'connecté',
  disconnected: 'déconnecté',
  connecting: 'connexion…',
  reconnecting: 'reconnexion…',
  silent: 'muet',
  trainer: 'Home trainer',
  powerMeter: 'Capteur de puissance',
  hrm: 'Cardio',
  shifter: 'Vitesses',
  fan: 'Ventilateur',
  quality: 'Qualité graphique',
  season: 'Saison',
  hour: 'Heure',
  weather: 'Météo',
  camera: 'Caméra',
  spring: 'Printemps',
  summer: 'Été',
  autumn: 'Automne',
  winter: 'Hiver',
  low: 'Bas',
  medium: 'Moyen',
  high: 'Haut',
  ultra: 'Ultra',
  chase: 'Poursuite',
  cockpit: 'Cockpit',
  action: 'Caméra casque',
  gopro: 'Caméra embarquée',
  drone: 'Drone',
  tv: 'Réalisation TV',
  photo: 'Photo',
  freeCam: 'Caméra libre',
  route: 'Itinéraire',
  mode: 'Mode',
  free: 'Sortie solo',
  group: 'Sortie de groupe',
  race: 'Course',
  workout: 'Entraînement',
  ftpTest: 'Test FTP',
  open: 'Monde ouvert',
  challenge: 'Défi KOM',
  difficulty: 'Difficulté du home trainer',
  settings: 'Réglages',
  profile: 'Profil',
  weight: 'Poids (kg)',
  height: 'Taille (cm)',
  ftp: 'FTP (W)',
  name: 'Nom',
  language: 'Langue',
  kom: 'KOM',
  sprint: 'Sprint',
  segmentDone: 'Segment terminé',
  newRecord: 'Nouveau record !',
  assiomaWarn: 'Assioma : activez le mode « G+D combinés » dans l’appli Favero, sinon la puissance d’une seule pédale est doublée.',
  oneAppAtATime: 'Les Assioma n’acceptent qu’une connexion Bluetooth : fermez les autres applis qui utilisent le Bluetooth (téléphone, ordinateur).',
  edgeWarn: 'Le compteur Garmin ne doit jamais piloter le home trainer pendant une sortie.',
  controlDenied: 'Le home trainer est déjà contrôlé par un autre appareil (compteur, autre appli).',
  noWebBluetooth: 'Web Bluetooth indisponible : utilisez Chrome ou Edge, ou l’application Windows.',
  loading: 'Chargement du monde…',
  attribution: 'Sources',
  guest: 'invité',
  ai: 'IA',
  you: 'vous',
} as const;

export type I18nKey = keyof typeof fr;

const en: Record<I18nKey, string> = {
  appName: 'Allez Robert !',
  power: 'Power',
  heartRate: 'HR',
  cadence: 'Cadence',
  speed: 'Speed',
  distance: 'Distance',
  time: 'Time',
  elevation: 'Climb',
  grade: 'Grade',
  gear: 'Gear',
  balance: 'L/R balance',
  avgPower: 'Avg',
  np: 'NP',
  lap: 'Lap',
  draft: 'Draft',
  riders: 'Riders',
  ride: 'Ride',
  start: 'Start',
  pause: 'Pause',
  resume: 'Resume',
  finish: 'End ride',
  exportFit: 'Download FIT',
  devices: 'Sensors',
  pair: 'Pair',
  simulator: 'Simulator',
  connected: 'connected',
  disconnected: 'disconnected',
  connecting: 'connecting…',
  reconnecting: 'reconnecting…',
  silent: 'silent',
  trainer: 'Smart trainer',
  powerMeter: 'Power meter',
  hrm: 'Heart rate',
  shifter: 'Shifters',
  fan: 'Fan',
  quality: 'Graphics quality',
  season: 'Season',
  hour: 'Time of day',
  weather: 'Weather',
  camera: 'Camera',
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  ultra: 'Ultra',
  chase: 'Chase',
  cockpit: 'Cockpit',
  action: 'Helmet cam',
  gopro: 'Chest cam',
  drone: 'Drone',
  tv: 'TV director',
  photo: 'Photo',
  freeCam: 'Free camera',
  route: 'Route',
  mode: 'Mode',
  free: 'Solo ride',
  group: 'Group ride',
  race: 'Race',
  workout: 'Workout',
  ftpTest: 'FTP test',
  open: 'Open world',
  challenge: 'KOM challenge',
  difficulty: 'Trainer difficulty',
  settings: 'Settings',
  profile: 'Profile',
  weight: 'Weight (kg)',
  height: 'Height (cm)',
  ftp: 'FTP (W)',
  name: 'Name',
  language: 'Language',
  kom: 'KOM',
  sprint: 'Sprint',
  segmentDone: 'Segment complete',
  newRecord: 'New record!',
  assiomaWarn: 'Assioma: enable “combined L+R” in the Favero app, otherwise one pedal’s power is doubled.',
  oneAppAtATime: 'Assioma pedals accept a single Bluetooth connection: close any other app using Bluetooth (phone, computer).',
  edgeWarn: 'Your Garmin head unit must never control the trainer during a ride.',
  controlDenied: 'The trainer is already controlled by another device (head unit, other app).',
  noWebBluetooth: 'Web Bluetooth unavailable: use Chrome or Edge, or the Windows app.',
  loading: 'Loading world…',
  attribution: 'Sources',
  guest: 'guest',
  ai: 'AI',
  you: 'you',
};

/** Langue enregistrée, sinon celle du navigateur ; hors navigateur (tests, outils) : français. */
function initialLang(): UiLang {
  try {
    const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem('ar.lang');
    if (isUiLang(saved)) return saved;
  } catch {
    // Stockage interdit : langue du navigateur.
  }
  // Hors navigateur (tests, outils) : français, quelle que soit la langue de la machine (Node 22 définit `navigator`,
  // en anglais sur la CI ; les tests attendent les textes français).
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'fr';
  return closestLang(navigator.language);
}

const CATALOGS: Partial<Record<UiLang, () => Promise<{ default: Catalog }>>> = {
  es: () => import('./locales/es.json'),
  de: () => import('./locales/de.json'),
  it: () => import('./locales/it.json'),
  pt: () => import('./locales/pt.json'),
  nl: () => import('./locales/nl.json'),
};

let uiLang: UiLang = initialLang();
/** Traductions de la langue de départ chargées. */
export const langReady = loadCatalog(uiLang);

/** Charge les traductions d'une langue ; en cas d'échec (fichier injoignable), les textes restent en anglais. */
async function loadCatalog(l: UiLang): Promise<void> {
  const load = CATALOGS[l];
  if (!load) return setCatalog(null);
  const c = await load().then(
    (m) => m.default,
    () => null,
  );
  // Langue changée entre-temps : ce catalogue n'est plus le bon.
  if (l === uiLang) setCatalog(c);
}

export function t(key: I18nKey): string {
  return uiLang === 'fr' ? fr[key] : tx(en[key]);
}

/** Base des textes du code : 'fr' en français, 'en' dans toutes les autres langues (à passer par `tx`). */
export function getLang(): Lang {
  return uiLang === 'fr' ? 'fr' : 'en';
}

/** Nom d'un parcours dans la langue en cours. */
export function routeTitle(r: { name: string; nameEn?: string | undefined }): string {
  return uiLang === 'fr' ? r.name : txRoute(r.nameEn ?? r.name);
}

/** Langue choisie par le joueur. */
export function getUiLang(): UiLang {
  return uiLang;
}

/** Relit la langue enregistrée, changée par une autre fenêtre. */
export function reloadLang(): Promise<void> {
  uiLang = initialLang();
  return loadCatalog(uiLang);
}

/** Change la langue ; attendre la promesse avant de réafficher (catalogue à charger). */
export function setLang(l: UiLang): Promise<void> {
  uiLang = isUiLang(l) ? l : 'en';
  try {
    localStorage.setItem('ar.lang', l);
  } catch {
    // Stockage plein ou interdit : langue valable pour la session.
  }
  document.documentElement.lang = uiLang;
  return loadCatalog(uiLang);
}

/**
 * Dictionnaire propre à un module (écran, panneau) : les chaînes restent à côté de leur code, l'anglais est
 * obligatoire pour chaque clé française (vérifié par le typage).
 *
 *   const S = strings({ title: 'Réglages' }, { title: 'Settings' });
 *   el.textContent = S('title');
 */
export function strings<const F extends Record<string, string>>(frDict: F, enDict: { readonly [K in keyof F]: string }): (key: keyof F & string) => string {
  return (key) => (uiLang === 'fr' ? frDict[key] : tx(enDict[key])) as string;
}

/** Rang dans la langue des menus, hors français : « 1st », « 22nd », « 1.º », « 3. »… */
export function ordinal(n: number): string {
  if (uiLang === 'en' || uiLang === 'fr') {
    const teen = n % 100 >= 11 && n % 100 <= 13;
    return `${n}${teen ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'}`;
  }
  return n === 1 ? tx('1st') : n === 2 ? tx('2nd') : n === 3 ? tx('3rd') : tx`${n}th`;
}
