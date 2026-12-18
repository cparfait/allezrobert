import type { TrackPlay } from '../game/trackGame.ts';
import type { PlayerCity } from '../game/communes.ts';
import { DEFAULT_LOOK, ROAD_FEEL, migrateBikeId, type AvatarLook, type RideMode } from '@allezrobert/shared';
import type { QualityLevel } from '../engine/quality.ts';
import type { Season } from '../world/environment.ts';
import { getUiLang, type UiLang } from '../i18n/index.ts';
import type { VoiceLangChoice } from '../audio/voiceLang.ts';
import { isTrackRoute } from '../world/lands/velodromes.ts';

/** Réglages persistés localement (le profil est aussi synchronisé avec le serveur une fois connecté). */
export interface Settings {
  name: string;
  massKg: number;
  heightCm: number;
  ftpWatts: number;
  look: AvatarLook;
  quality: QualityLevel;
  season: Season;
  hour: number;
  /** Heure de départ = heure actuelle de l'ordinateur (sinon `hour`, réglée à la main). */
  realTime: boolean;
  clouds: number;
  rain: number;
  fog: number;
  windMs: number;
  lang: UiLang;
  /** Langue des voix enregistrées ('auto' : comme les menus). */
  voiceLang: VoiceLangChoice;
  trainerDifficulty: number;
  routeId: string;
  /** Parcours roulé dans l'autre sens (classements et records à part). */
  reverse: boolean;
  /**
   * Départ choisi sur une boucle : distance (m) du point de départ sur le tracé d'origine, dans le
   * sens choisi ; 0 = départ d'origine.
   */
  startM: number;
  mode: RideMode;
  volume: number;
  /** Rapport réel monté sur le trainer : Zwift Cog (14 dents) ou cassette réelle. */
  drivetrain: 'cog' | 'cassette';
  /** Nombre de pignons de la cassette réelle (affichage du rapport en jeu). */
  cassetteSpeeds: number;
  /** Modèle de commandes Di2 (tutoriel) : « dura-ace », « ultegra », « 105 », « grx », « other » ; vide : aucun. */
  di2Model: string;
  /** Ne pas envoyer à Strava : le compteur Garmin enregistre déjà la sortie. */
  skipStrava: boolean;
  aiRiders: number;
  /** Équipiers IA en sortie libre (0 : seul sur la route ; chaque coureur IA coûte des images par seconde). */
  soloAiRiders: number;
  /** Fantômes affichés (son meilleur tour, celui d'un ami). */
  showGhost: boolean;
  /** Cible de tour sur une boucle : allure fixe (fraction de la FTP), son record, ou rien. */
  lapTarget: 'off' | 'easy' | 'steady' | 'strong' | 'best';
  /** Meneur d'allure : un coureur seul à puissance constante (W) ; 0 = aucun. */
  pacerWatts: number;
  /** Meneur de la semaine choisi (clé de game/pacerWeek.ts : semaine, zone, parcours) ; '' = non. */
  pacerWeek: string;
  /** Niveau des coureurs IA en fraction de la FTP du joueur (0,8 / 1 / 1,15). */
  aiLevel: number;
  /** Sortie de groupe avec IA : vitesse moyenne visée (km/h) ; 0 = libre (allure des coureurs). */
  groupTargetKmh: number;
  /** Source de puissance de référence quand pédales et trainer sont présents. */
  powerSource: 'pedals' | 'trainer';
  smoothing3s: boolean;
  /** Ressenti route du home trainer (Tacx NEO), intensité en % (0 = coupé, plafond ROAD_FEEL.maxPercent). */
  roadFeelPercent: number;
  /** Danseuse au-delà de cette puissance (W) ; 0 : automatique (sprint, côte, force). */
  standWatts: number;
  /** Invité sans matériel : puissance virtuelle au clavier / à la manette. */
  guest: boolean;
  /**
   * Inertie du vélo virtuel (0,6–1) : 1 = masse et roues réelles ; plus bas, la vitesse suit plus
   * vite les relances, comme le volant d'un home trainer.
   */
  inertia: number;
  /** Monde choisi (dossier public/worlds/<id>) ; `?world=` dans l'adresse a priorité. */
  world: string;
  /** Séance intégrée choisie (mode entraînement), si aucun fichier n'est importé. */
  workoutPreset: string;
  /** Intensité des séances (0,8–1,2 ; 1 = 100 %) : multiplie toutes les cibles, réglée avant le départ. */
  workoutIntensity: number;
  /** Protocole du test FTP : rampe standard, rampe douce ou test de 20 minutes. */
  ftpTestProtocol: 'ramp' | 'rampLite' | 'ftp20';
  /** Test FTP : coach vocal qui annonce les paliers, l'estimation, l'alerte avant l'arrêt et le résultat. */
  ftpCoachVoice: boolean;
  /** Mode défi : montée choisie (identifiant de segment KOM de l'itinéraire). */
  challengeSeg: string;
  /** Météo qui évolue pendant la sortie (en groupe : choix de l'hôte, partagé). */
  weatherEvolves: boolean;
  /** Météo réelle du jour au départ (Open-Meteo), à l'heure choisie, au lieu du ciel et du vent réglés. */
  realWeather: boolean;
  /** Ville du joueur (profil) : météo du jour sur l'île, qui n'existe pas. Absente : Paris. */
  city?: PlayerCity;
  /** Course sur une boucle : nombre de tours. */
  raceLaps: number;
  /** Course au vélodrome de la Verrière (tour de 250 m) : nombre de tours, à part des boucles sur route. Absent : 10. */
  trackLaps?: number;
  /** Course locale : en ligne (départ groupé) ou contre-la-montre (départs décalés, sans aspiration). */
  raceFormat?: 'road' | 'tt' | 'tour';
  /** Course sur route contre les IA, sans ouvrir de salle. */
  raceSolo?: boolean;
  /** Course sur un vélodrome : épreuve, chrono, poursuite ou exercice (game/trackGame.ts) ; 'none' = course classique. */
  trackEvent?: 'none' | TrackPlay;
  /** Poursuite individuelle : contre une IA, son record ou le meilleur temps d'un ami (en direct : course en ligne). */
  pursuitRival?: 'ai' | 'best' | 'friend';
  /** Tour à étapes : réglages du prochain tour (nombre d'étapes 2–7, tracé, chronos, longueur des étapes, coureurs IA). */
  tourStages?: number;
  tourTrack?: 'cities' | 'loop';
  tourTt?: 'none' | 'prologue' | 'two';
  tourLength?: 'short' | 'medium' | 'long';
  tourRiders?: number;
  /** Tracé tiré au sort (étapes de ville en ville). */
  tourSeed?: number;
  /** Sortie créée : même vélo pour tous (absent : oui en course, non en groupe). */
  equalEquipment?: boolean;
  /** Blocs du HUD masqués en sortie (identifiants de HUD_BLOCKS) : selon le matériel du coureur. */
  hudHidden: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  name: 'Robert',
  massKg: 75,
  heightCm: 178,
  ftpWatts: 250,
  look: DEFAULT_LOOK,
  quality: 'high',
  season: 'autumn',
  hour: 10.5,
  realTime: true,
  clouds: 0.35,
  rain: 0,
  fog: 0,
  windMs: 3,
  lang: 'fr',
  voiceLang: 'auto',
  trainerDifficulty: 0.5,
  routeId: '',
  reverse: false,
  startM: 0,
  mode: 'free',
  volume: 0.7,
  drivetrain: 'cog',
  cassetteSpeeds: 12,
  di2Model: '',
  skipStrava: true,
  aiRiders: 4,
  soloAiRiders: 0,
  showGhost: true,
  lapTarget: 'off',
  pacerWatts: 0,
  pacerWeek: '',
  aiLevel: 1,
  groupTargetKmh: 0,
  powerSource: 'pedals',
  smoothing3s: false,
  roadFeelPercent: ROAD_FEEL.defaultPercent,
  standWatts: 0,
  guest: false,
  inertia: 1,
  world: 'longchamp',
  workoutPreset: 'sweet-spot-3x12',
  workoutIntensity: 1,
  ftpTestProtocol: 'ramp',
  ftpCoachVoice: true,
  challengeSeg: '',
  weatherEvolves: false,
  realWeather: true,
  raceLaps: 1,
  hudHidden: [],
};

const KEY = 'ar.settings';

/** Heure actuelle de l'ordinateur, en heures décimales (14,5 = 14 h 30). */
/**
 * Saison du jour (hémisphère nord, idée NCT Ride : le monde suit la période de l'année) : printemps du 20 mars au
 * 20 juin, été jusqu'au 22 septembre, automne jusqu'au 20 décembre, hiver ensuite. Appliquée quand l'heure est réelle.
 */
export function seasonOfDate(d = new Date()): Season {
  const md = (d.getMonth() + 1) * 100 + d.getDate();
  return md >= 320 && md < 621 ? 'spring' : md >= 621 && md < 923 ? 'summer' : md >= 923 && md < 1221 ? 'autumn' : 'winter';
}

export function nowHour(): number {
  const d = new Date();
  return Math.round((d.getHours() + d.getMinutes() / 60) * 4) / 4;
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
      // Une seule fois : la météo du jour devient le choix par défaut (le joueur peut revenir aux conditions réglées).
      if (!localStorage.getItem('ar.hourRealDefault')) {
        saved.realTime = true;
        localStorage.setItem('ar.hourRealDefault', '1');
      }
      if (saved.realTime) {
        saved.hour = nowHour();
        saved.season = seasonOfDate();
      }
      if (!localStorage.getItem('ar.wxRealDefault')) {
        saved.realWeather = true;
        localStorage.setItem('ar.wxRealDefault', '1');
      }
      return migrateBike(saved);
    }
  } catch {
    // Réglages corrompus : on repart des valeurs par défaut.
  }
  // Premier lancement : langue du navigateur, si le jeu la parle.
  return migrateBike({ ...DEFAULT_SETTINGS, lang: getUiLang(), hour: nowHour(), season: seasonOfDate() });
}

/**
 * Vélo équipé avant le catalogue (bike-alu…, dans la progression) : une seule fois, le modèle
 * correspondant devient celui de la tenue et l'équipement est réécrit avec son nouvel identifiant.
 */
function migrateBike(s: Settings): Settings {
  try {
    const raw = localStorage.getItem('ar.progress');
    const p = raw ? (JSON.parse(raw) as { equipped?: Record<string, string> }) : null;
    const old = p?.equipped?.bike;
    if (!p?.equipped || !old || migrateBikeId(old) === old) return s;
    p.equipped.bike = migrateBikeId(old);
    localStorage.setItem('ar.progress', JSON.stringify(p));
    if (!s.look.bikeModel) s.look = { ...s.look, bikeModel: p.equipped.bike };
    saveSettings(s);
  } catch {
    // Progression illisible : rien à migrer.
  }
  return s;
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** Nombre de tours de la course sur ce parcours : réglage du vélodrome ou réglage des boucles sur route. */
export function raceLapsFor(s: Pick<Settings, 'raceLaps' | 'trackLaps'>, routeId: string): number {
  return isTrackRoute(routeId) ? (s.trackLaps ?? 10) : s.raceLaps;
}
