/**
 * Appli compagnon appairée par QR code : salle Colyseus « pair » qui relie le jeu et un ou
 * plusieurs téléphones, indépendamment des sorties (marche en solo, sans compte).
 *
 * Le jeu tire un jeton d'appairage aléatoire (16 octets, base64url), mémorisé localement, et
 * l'affiche dans un QR code : `…/companion/?pair=<jeton>`. Les deux côtés rejoignent la salle
 * `pair` filtrée sur ce jeton (`joinOrCreate`) ; le jeton fait office de clé, personne d'autre
 * ne peut le deviner. Le serveur relaie sans rien interpréter d'autre que la forme :
 * - téléphone → jeu : `PhoneCommand` (validée) ;
 * - jeu → téléphones : `PairState` (~4 Hz), `PairEvent`, `PairRoute` (carte, profil) ;
 * - serveur → tous : `PairPresence` (jeu connecté ? combien de téléphones ?).
 * Le dernier état et la dernière route sont gardés pour un téléphone qui arrive.
 */
import type { CameraMode } from './net.ts';

export const PAIR_ROOM = 'pair';

export const PAIR_MSG = {
  /** Téléphone → serveur → jeu : `PhoneCommand`. */
  cmd: 'c',
  /** Jeu → serveur → téléphones : `PairState`. */
  state: 's',
  /** Jeu → serveur → téléphones : `PairEvent`. */
  event: 'e',
  /** Jeu → serveur → téléphones : `PairRoute`. */
  route: 'r',
  /** Serveur → tous : `PairPresence`. */
  presence: 'p',
} as const;

export type PairRole = 'game' | 'phone';

export interface PairJoinOptions {
  pair: string;
  role: PairRole;
}

/** Jeton d'appairage : base64url, 16 à 64 caractères. */
export const PAIR_TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;

/** Téléphones simultanés au plus par jeu. */
export const PAIR_MAX_PHONES = 5;

/** Modes du ventilateur : arrêt, fixe (manuel), lié à la vitesse, au capteur cardio ou à la pente. */
export const PAIR_FAN_MODES = ['off', 'manual', 'speed', 'heartRate', 'grade'] as const;
export type PairFanMode = (typeof PAIR_FAN_MODES)[number];
/** Types de sons du jeu coupables depuis le téléphone (mêmes catégories que Réglages › Son). */
export const PAIR_SOUND_BUSES = ['ambience', 'wind', 'bike', 'breath', 'crowd', 'traffic', 'voice'] as const;
export type PairSoundBus = (typeof PAIR_SOUND_BUSES)[number];

/** Commandes du téléphone vers le jeu. */
/** Pilotage de l'overlay ouvert : compacte/étendue, transparence suivante, verrou basculé. */
export type OverlayAct = 'mode' | 'alpha' | 'lock';

export type PhoneCommand =
  | { kind: 'shift'; action: 'up' | 'down' }
  | { kind: 'pause' }
  | { kind: 'resume' }
  /** Terminer la sortie (bilan), comme « Terminer » à la pause ; en course, c'est un abandon. */
  | { kind: 'finishRide' }
  | { kind: 'camera'; camera: CameraMode }
  /** Caméra de poursuite : un cran plus haut (+1) ou plus bas (−1), regard un cran plus plongeant (+1) ou plus levé (−1) ; `reset` : réglage d'origine. */
  | { kind: 'cameraTune'; height?: -1 | 1; tilt?: -1 | 1; reset?: boolean }
  | { kind: 'fan'; percent: number }
  /** Mode du ventilateur (le jeu calcule ensuite la vitesse). `fan` passe, lui, en fixe. */
  | { kind: 'fanMode'; mode: PairFanMode }
  /** Ressenti route du home trainer (Tacx NEO) : intensité 0–ROAD_FEEL.maxPercent, 0 = coupé. */
  | { kind: 'roadFeel'; percent: number }
  | { kind: 'rideOn'; to: string }
  | { kind: 'chat'; text: string }
  /** Carrefour : −1 plus à gauche, +1 plus à droite ; ou sortie choisie par son indice. */
  | { kind: 'turn'; delta?: -1 | 1; index?: number }
  | { kind: 'uturn' }
  /** Parcours libre : recherche d'un lieu ou d'une route (texte vide : lieux les plus proches). Résultats : `PairEvent` « placeResults ». */
  | { kind: 'placeSearch'; query: string }
  /** Parcours libre : itinéraire vers ce point du monde (un résultat de « placeResults »). */
  | { kind: 'goTo'; x: number; z: number; name: string }
  /** Parcours libre : abandonne la destination en cours. */
  | { kind: 'clearDestination' }
  /** Carte complète à l'écran du jeu : ouvrir, fermer, ou basculer sans `open`. */
  | { kind: 'map'; open?: boolean }
  | { kind: 'music'; action: 'toggle' | 'next' | 'previous' | 'volume'; volume?: number }
  /** Recherche Spotify (morceau ou playlist) ; texte vide : les playlists du compte. Résultats : `PairEvent` « musicResults ». */
  | { kind: 'musicSearch'; query: string }
  /** Lance un résultat de recherche (URI Spotify : morceau, album, playlist ou artiste). */
  | { kind: 'musicPlay'; uri: string }
  | { kind: 'hud' }
  /**
   * Overlay par-dessus une vidéo (app de bureau) : ouvrir, fermer, ou basculer sans `open` ; avec `act`, piloter
   * l'overlay ouvert (compacte/étendue, transparence, verrou).
   */
  | { kind: 'overlay'; open?: boolean; act?: OverlayAct }
  /** Fantôme affiché ou masqué (sans `on` : bascule). */
  | { kind: 'ghost'; on?: boolean }
  /** Regarder derrière (touche X) : activé ou relâché. */
  | { kind: 'lookBack'; on: boolean }
  /** Coupe / rétablit le son du jeu (touche M). */
  | { kind: 'mute' }
  /** Un type de son du jeu coupé (`on: false`) ou remis à son niveau d'avant. */
  | { kind: 'sound'; bus: PairSoundBus; on: boolean }
  | { kind: 'photo' }
  /** Équipiers IA : « ralentissez », ou allure du groupe ±5 % FTP. */
  | { kind: 'slowDown' }
  | { kind: 'pace'; delta: -1 | 1 }
  /** « Attendez-moi » et forme du peloton (auto, file, deux files, bordure). */
  | { kind: 'waitMe' }
  /** Ordres aux équipiers IA : « attaque ! » (le plus frais attaque) et « roule pour moi » (il roule devant le joueur). */
  | { kind: 'teamAttack' }
  | { kind: 'teamPull' }
  /** Course locale ou contre-la-montre : donner le départ (le jeu attend que le joueur soit installé). */
  | { kind: 'startRace' }
  | { kind: 'formation' }
  /** Vélodrome : se placer sur une ligne de la piste, monter ou descendre d'un cran, ou passer le relais (monter puis redescendre). */
  | { kind: 'trackLane'; lane: PairTrackLane }
  /**
   * Micro du téléphone pour le chat vocal de la sortie. `req` : le téléphone n'a pas encore de jeton et
   * en demande un (le jeu répond par l'événement « voiceToken » portant le même `req`). Sans `req` : le
   * téléphone dit au jeu si son micro est ouvert (`on`) ; `linked: false` quand il quitte la voix.
   */
  | { kind: 'phoneMic'; on: boolean; req?: string; linked?: boolean }
  /** Demande de l'état complet et de la route (arrivée, retour au premier plan). */
  /** Ciel de la sortie (solo seulement) : préréglage soleil, couvert, pluie ou brouillard. */
  | { kind: 'weather'; preset: PairWeather }
  /** Le téléphone redemande le fichier de la dernière sortie (renvoyé en morceaux, événements « rideFile »). */
  | { kind: 'rideFile' }
  | { kind: 'sync' }
  /** Télécommande des menus (hors sortie) et de la pause : déplacer le cadre, valider, revenir, changer d'onglet, régler ou faire défiler. */
  | { kind: 'nav'; action: PairNavAction };

/** Gestes de la télécommande des menus. */
export const PAIR_NAV_ACTIONS = ['up', 'down', 'left', 'right', 'ok', 'back', 'tabPrev', 'tabNext', 'plus', 'minus'] as const;
export type PairNavAction = (typeof PAIR_NAV_ACTIONS)[number];

/**
 * Menus vus par la télécommande : écran ouvert, libellé de l'élément encadré (vide tant que rien ne l'est), ce que règlent
 * + et − (`adjust`, par exemple « Intensité des cibles 100 % » ; null : ils font défiler), onglets voisins.
 */
export interface PairMenuNav {
  screen: string;
  focus: string;
  adjust: string | null;
  tabPrev: string | null;
  tabNext: string | null;
}

/** Préréglages de ciel proposés au téléphone (mêmes valeurs que ceux du menu du jeu). */
export const PAIR_WEATHERS = ['sun', 'cloudy', 'rain', 'fog'] as const;
export type PairWeather = (typeof PAIR_WEATHERS)[number];
export const PAIR_WEATHER_VALUES: Record<PairWeather, { clouds: number; rain: number; fog: number }> = {
  sun: { clouds: 0.1, rain: 0, fog: 0 },
  cloudy: { clouds: 0.65, rain: 0, fog: 0.05 },
  rain: { clouds: 0.9, rain: 0.7, fog: 0.1 },
  fog: { clouds: 0.5, rain: 0, fog: 0.7 },
};
/** Préréglage le plus proche d'un ciel. */
export function nearestPairWeather(w: { clouds: number; rain: number; fog: number }): PairWeather {
  let best: PairWeather = 'sun';
  let bd = Infinity;
  for (const k of PAIR_WEATHERS) {
    const v = PAIR_WEATHER_VALUES[k];
    const d = Math.abs(v.clouds - w.clouds) + Math.abs(v.rain - w.rain) * 2 + Math.abs(v.fog - w.fog) * 2;
    if (d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}

/** Bilan d'une sortie terminée, montré sur le téléphone. */
export interface PairRideSummary {
  routeName: string;
  distanceM: number;
  movingS: number;
  elevationM: number;
  avgWatts: number;
  np: number;
  avgSpeedKmh: number;
  kcal: number;
  /** Temps des tours complets (s). */
  laps: number[];
  /** Lignes de bilan (meneur d'allure, cible de tour). */
  notes: string[];
  /** Nom du fichier .fit disponible (absent : pas de fichier). */
  fileName?: string;
}

/** Taille d'un morceau du fichier de sortie (caractères base64) : sous la limite des messages du serveur (16 Ko). */
export const PAIR_FILE_CHUNK = 12_000;

export interface PairJunction {
  /** Distance au carrefour (m). */
  inM: number;
  selected: number;
  locked: boolean;
  choices: Array<{ dir: string; name: string; unpaved: boolean }>;
}

export interface PairRider {
  id: string;
  name: string;
  /** Écart en mètres (positif = devant). */
  gapM: number;
  wkg: number;
  color: string;
  me?: boolean;
  ai?: boolean;
  online?: boolean;
  /** IA : réserve d'énergie (W′, 0–100 %) ; une IA qui attaque trop finit « cramée ». */
  energy?: number;
  /** IA : ce qu'elle fait de notable (attaque, poursuite, cramée), absent quand elle roule normalement. */
  effort?: AiEffortTag;
}

/** État notable d'une IA, montré à côté de son énergie (jeu et compagnon). */
export type AiEffortTag = 'attack' | 'chase' | 'cracked';

/**
 * État d'une IA (`AiState` de @allezrobert/physics : follow, pull, pullOff, attack, chase, recover, cracked) → ce qui
 * vaut d'être montré. Rouler dans les roues, relayer ou récupérer : rien.
 */
export function aiEffortTag(state: string): AiEffortTag | undefined {
  return state === 'attack' || state === 'chase' || state === 'cracked' ? state : undefined;
}

/** Réserve W′ (fraction 0–1) → pourcentage entier affiché (0–100). */
export function energyPercent(fraction: number): number {
  return Number.isFinite(fraction) ? Math.round(Math.min(1, Math.max(0, fraction)) * 100) : 0;
}

/** Vélodrome : corde (ligne noire), ligne rouge des sprinteurs, ligne bleue des stayers, haut du virage ; un cran ; relais. */
export const PAIR_TRACK_LANES = ['black', 'red', 'blue', 'top', 'up', 'down', 'swing'] as const;
export type PairTrackLane = (typeof PAIR_TRACK_LANES)[number];

/** Vue Piste du compagnon : place sur la largeur de la piste et épreuve en cours. */
export interface PairTrack {
  /** Place sur la largeur, 0 à la corde, 1 en haut du virage. */
  pos: number;
  /** Ligne visée (la plus proche de la consigne). */
  lane: 'black' | 'red' | 'blue' | 'top';
  /** Relais en cours (monté, redescend tout seul). */
  swing?: boolean;
  /** Épreuve contre les IA : nom, tours restants (ou coureurs en course), prochaine ligne qui compte, place. */
  event?: { title: string; big: string; unit: string; info: string; danger: 'none' | 'warn' | 'last'; rank?: number };
}

/** État du jeu vu par le téléphone. */
export interface PairState {
  phase: 'menu' | 'ride' | 'paused';
  /** La sortie peut être terminée d'ici (« Terminer la sortie », ou « Abandonner » en pleine course) ; absent sur le bilan. */
  finish?: 'end' | 'abandon';
  /**
   * Départ en attente du joueur : course locale, contre-la-montre, ou écran « Prêt à rouler ? » (`ride`, capteurs prêts) ;
   * le téléphone montre « Lancer » / « C'est parti » (commande `startRace`), sans descendre du vélo.
   */
  awaitingStart?: 'race' | 'tt' | 'ride';
  /** Nom de l'itinéraire, de la route en monde ouvert. */
  routeName?: string;
  road?: string;
  multiplayer?: boolean;
  /** Monde ouvert (choix aux carrefours, demi-tour libre). */
  open?: boolean;
  /** Équipiers IA présents (allure, « ralentissez »). */
  team?: boolean;
  metrics?: {
    speedKmh: number;
    watts: number;
    watts3s: number;
    avgWatts: number;
    np: number;
    cadence: number;
    hr?: number;
    distM: number;
    elapsedS: number;
    elevationGainM: number;
    gradePercent: number;
    altitudeM: number;
    /** Position sur la route (m), pour le profil. */
    routeM: number;
    lap: number;
    draftPct: number;
    ftp: number;
    wkg: number;
    kcal: number;
    gearLabel: string;
    gearIndex: number;
    gearCount: number;
    balanceLeft?: number;
  };
  /** Position et cap dans le repère du monde (carte). */
  pos?: { x: number; z: number; heading: number };
  camera?: CameraMode;
  /** Réglage de la caméra de poursuite (crans, voir CAMERA_TUNE), gardé par le jeu d'une sortie à l'autre. */
  cameraTune?: PairCameraTune;
  fanPercent?: number;
  /** Mode du ventilateur réglé dans le jeu (absent : pas de ventilateur ou source sans réglage). */
  fanMode?: PairFanMode;
  /** Ressenti route : intensité réglée (%), trainer capable (Tacx NEO), revêtement simulé en ce moment. */
  roadFeel?: { percent: number; supported: boolean; surface: string };
  hudVisible?: boolean;
  /** Overlay par-dessus une vidéo ouvert (absent : pas d'overlay possible, hors app de bureau). */
  overlay?: boolean;
  /** Overlay ouvert en version compacte. */
  overlayCompact?: boolean;
  /** Overlay verrouillé (les clics passent à la vidéo). */
  overlayLocked?: boolean;
  /** Fantôme affiché ; null quand la sortie n'en a pas. */
  ghost?: boolean | null;
  /** Carte complète ouverte à l'écran du jeu (absent : pas de carte pour cette sortie). */
  mapOpen?: boolean;
  /** Son du jeu coupé ; regard vers l'arrière ; allure demandée au groupe en % de FTP. */
  muted?: boolean;
  /** Manettes de vitesses appairées et connectées (Click, AXS, D-Fly…) : le téléphone montre alors le rapport. */
  shifter?: boolean;
  /** Types de sons audibles (true) ou coupés (false). */
  sounds?: Record<PairSoundBus, boolean>;
  lookBack?: boolean;
  groupPacePct?: number;
  /** `cover` : pochette Spotify du morceau en cours (adresse https de i.scdn.co). */
  music?: { source: 'game' | 'spotify'; playing: boolean; title: string; volume: number; cover?: string };
  junction?: PairJunction | null;
  /** Parcours libre : destination du guidage et distance restante par la route (m). */
  destination?: { name: string; remainingM: number; x: number; z: number } | null;
  segment?: { name: string; kind: string; progress: number; elapsedS: number } | null;
  workout?: { name: string; targetWatts: number | null; stepRemainingS: number; remainingS: number; next?: string } | null;
  riders?: PairRider[];
  /** Ciel réglable depuis le téléphone (solo) ; absent ou null : non réglable (groupe, météo réelle). */
  weather?: PairWeather | null;
  /** Chat vocal de la sortie : connecté (le téléphone peut prêter son micro), micro du téléphone ouvert. */
  voice?: { available: boolean; phoneMic: boolean };
  /** Menus (phase `menu`) et écran de pause : de quoi afficher la télécommande. */
  menu?: PairMenuNav;
  /** Sur la piste du vélodrome : le téléphone propose la page Piste. */
  track?: PairTrack;
}

/**
 * Réglage de la caméra de poursuite en crans : hauteur (`height` × `heightStepM` m au-dessus de la hauteur d'origine) et
 * inclinaison (`tilt` × `tiltStepDeg`°, positif = regard plus plongeant vers la route, négatif = plus levé vers l'horizon).
 */
export interface PairCameraTune {
  height: number;
  tilt: number;
}
export const CAMERA_TUNE = { heightStepM: 0.25, heightMin: -2, heightMax: 8, tiltStepDeg: 2, tiltMin: -5, tiltMax: 6 } as const;

/** Réglage ramené dans les bornes (crans entiers ; valeur absente ou invalide : 0). */
export function clampCameraTune(t: Partial<PairCameraTune> | null | undefined): PairCameraTune {
  const c = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(Math.round(v), lo), hi) : 0);
  return { height: c(t?.height, CAMERA_TUNE.heightMin, CAMERA_TUNE.heightMax), tilt: c(t?.tilt, CAMERA_TUNE.tiltMin, CAMERA_TUNE.tiltMax) };
}

/** Réglage après une commande « cameraTune » du téléphone. */
export function stepCameraTune(cur: PairCameraTune, cmd: { height?: number; tilt?: number; reset?: boolean }): PairCameraTune {
  if (cmd.reset) return { height: 0, tilt: 0 };
  return clampCameraTune({ height: cur.height + (cmd.height ?? 0), tilt: cur.tilt + (cmd.tilt ?? 0) });
}

/** Résultat d'une recherche Spotify montré sur le téléphone. */
export interface PairMusicItem {
  uri: string;
  type: 'track' | 'playlist';
  name: string;
  /** Artiste du morceau, ou propriétaire / nombre de titres de la playlist. */
  sub: string;
  image?: string;
}

/** Résultat d'une recherche de destination montré sur le téléphone (coordonnées du monde, m). */
export interface PairPlaceItem {
  name: string;
  /** Type du lieu et distance à vol d'oiseau. */
  sub: string;
  x: number;
  z: number;
}

/** Résultats de recherche de destination au plus par réponse, et longueur maximale d'un nom. */
export const PAIR_PLACE_MAX_ITEMS = 20;
export const PAIR_PLACE_NAME_MAX = 80;
/** Borne des coordonnées du monde acceptées dans une commande « goTo » (m). */
export const PAIR_COORD_MAX_M = 2_000_000;

/** URI Spotify acceptée pour la lecture depuis le téléphone. */
export const SPOTIFY_URI_RE = /^spotify:(track|album|playlist|artist):[A-Za-z0-9]{10,40}$/;

export type PairEvent =
  | { kind: 'chat'; who: string; text: string }
  | { kind: 'musicResults'; query: string; items: PairMusicItem[]; error?: string }
  /** Réponse à « placeSearch » ; `error` : « unavailable » hors parcours libre ou sans lieux connus. */
  | { kind: 'placeResults'; query: string; items: PairPlaceItem[]; error?: string }
  | { kind: 'toast'; text: string }
  | { kind: 'rideOn'; from: string }
  /** Réponse à « phoneMic » avec `req` : jeton LiveKit du téléphone (publication seule), ou raison de l'échec. */
  | { kind: 'voiceToken'; req: string; url?: string; token?: string; error?: string }
  /** Le jeu ouvre ou coupe le micro du téléphone (touche V quand le téléphone sert de micro). */
  | { kind: 'phoneMic'; on: boolean }
  /** Fin de sortie : le bilan. */
  | { kind: 'rideSummary'; summary: PairRideSummary }
  /** Un morceau (base64) du fichier .fit de la sortie ; `part` de 0 à `parts` − 1. */
  | { kind: 'rideFile'; name: string; part: number; parts: number; data: string };

/** Identifiant d'une demande de jeton vocal du téléphone. */
export const PAIR_VOICE_REQ_RE = /^[A-Za-z0-9_-]{8,40}$/;

/** Route pour la carte et le profil : points décimés, entiers (m) x, z, altitude, distance. */
export interface PairRoute {
  name: string;
  loop: boolean;
  lengthM: number;
  /** Monde ouvert : fenêtre du chemin autour du coureur, renvoyée au fil de la sortie. */
  open?: boolean;
  /** Plat : x, z, y, d (m, entiers), ≤ PAIR_ROUTE_MAX_POINTS points. */
  points: number[];
  /** Origine Lambert-93 du repère du monde (E = x0 + x, N = y0 − z) : fond de plan IGN de la carte. Absente : tracé seul. */
  originL93?: { x: number; y: number };
}

/** Assez peu pour tenir sous la limite de 16 Ko par message du transport. */
export const PAIR_ROUTE_MAX_POINTS = 600;

export interface PairPresence {
  game: boolean;
  phones: number;
}

/**
 * Ressenti route du home trainer (Tacx NEO) : bornes de l'intensité et seuils des alertes, communs au
 * jeu et à l'appli compagnon. `maxPercent` reprend le plafond du protocole (TACX_ROAD_FEEL_MAX_PERCENT) :
 * d'après pycycling, 50 % se sent déjà fort et 100 % risquerait d'abîmer le trainer.
 */
export const ROAD_FEEL = { maxPercent: 80, defaultPercent: 30, strongPercent: 40, extremePercent: 60 } as const;

export type RoadFeelLevel = 'off' | 'soft' | 'strong' | 'extreme';

/** Niveau d'alerte d'une intensité de ressenti route. */
export function roadFeelLevel(percent: number): RoadFeelLevel {
  if (!(percent > 0)) return 'off';
  if (percent >= ROAD_FEEL.extremePercent) return 'extreme';
  if (percent >= ROAD_FEEL.strongPercent) return 'strong';
  return 'soft';
}

/** Intensité ramenée dans les bornes (entier, 0 = coupé). */
export function clampRoadFeel(percent: number): number {
  return Number.isFinite(percent) ? Math.min(Math.max(Math.round(percent), 0), ROAD_FEEL.maxPercent) : 0;
}

/** Noms des motifs Tacx (clés de TACX_ROAD_SURFACE), pour le HUD et l'appli compagnon. */
export const ROAD_FEEL_SURFACE_LABEL: Record<'fr' | 'en', Record<string, string>> = {
  fr: { off: 'enrobé', cobblestonesHard: 'pavés durs', cobblestonesSoft: 'pavés', brickRoad: 'briques', concretePlates: 'plaques de béton', woodenBoards: 'planches', gravel: 'gravier', offRoad: 'terre', cattleGrid: 'grille à bétail', ice: 'glace' },
  en: { off: 'tarmac', cobblestonesHard: 'hard cobbles', cobblestonesSoft: 'cobbles', brickRoad: 'bricks', concretePlates: 'concrete plates', woodenBoards: 'wooden boards', gravel: 'gravel', offRoad: 'dirt', cattleGrid: 'cattle grid', ice: 'ice' },
};

/** Textes d'alerte du ressenti route (réglages du jeu et appli compagnon). */
export const ROAD_FEEL_TEXT: Record<'fr' | 'en', Record<RoadFeelLevel, string> & { title: string; unsupported: string; confirm: string }> = {
  fr: {
    title: 'Ressenti route',
    off: 'Coupé : le home trainer ne vibre pas sur les pavés et les chemins.',
    soft: 'Doux : le vélo vibre légèrement sur les pavés, le gravier et les chemins.',
    strong: 'Fort : les vibrations secouent nettement le vélo. Vérifie que le vélo est bien serré sur le home trainer.',
    extreme: `Très fort : forte contrainte sur le moteur du home trainer, la fixation du vélo et le cadre (surtout en carbone). À réserver à de courts passages. Plafonné à ${ROAD_FEEL.maxPercent} %.`,
    unsupported: 'Seuls les home trainers Tacx NEO reproduisent le revêtement.',
    confirm: `Ressenti route très fort (${ROAD_FEEL.extremePercent} % et plus) : le moteur du home trainer, la fixation du vélo et le cadre sont fortement sollicités. Continuer ?`,
  },
  en: {
    title: 'Road feel',
    off: 'Off: the trainer does not vibrate on cobbles and dirt roads.',
    soft: 'Gentle: the bike vibrates slightly on cobbles, gravel and dirt roads.',
    strong: 'Strong: the vibrations clearly shake the bike. Make sure the bike is firmly clamped on the trainer.',
    extreme: `Very strong: heavy load on the trainer motor, the bike mount and the frame (carbon especially). Keep it for short sections. Capped at ${ROAD_FEEL.maxPercent}%.`,
    unsupported: 'Only Tacx NEO trainers reproduce the road surface.',
    confirm: `Very strong road feel (${ROAD_FEEL.extremePercent}% and above): the trainer motor, the bike mount and the frame are under heavy load. Continue?`,
  },
};

/** Réduit une suite de points (x, z, y, d) à `max` points régulièrement espacés, en entiers. */
export function decimateRoute(pts: Array<{ x: number; z: number; y: number; d: number }>, max = PAIR_ROUTE_MAX_POINTS): number[] {
  const out: number[] = [];
  if (!pts.length) return out;
  const step = Math.max(1, (pts.length - 1) / (max - 1));
  for (let f = 0; ; f += step) {
    const p = pts[Math.min(Math.round(f), pts.length - 1)]!;
    out.push(Math.round(p.x), Math.round(p.z), Math.round(p.y), Math.round(p.d));
    if (Math.round(f) >= pts.length - 1) break;
  }
  return out;
}
