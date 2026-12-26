import { busOn, getMix, setBusOn } from './audio/mix.ts';
import './net/desktopAuth.ts';
import './hud/hud.css';
import * as THREE from 'three/webgpu';
import { RoadNet, rideOnMessage, snapToRoad, DEFAULT_LOOK, PAIR_FILE_CHUNK, PAIR_WEATHER_VALUES, nearestPairWeather, type PairRideSummary, RouteTrack, decimateRoute, rankRouteId, ROAD_FEEL_TEXT, clampRoadFeel, roadFeelLevel, type PairState, type PhoneCommand, PAIR_SOUND_BUSES, type PairSoundBus, bikeOfLook, type AvatarLook, bikeSetupFor, weatherAt, weatherElapsedS, weatherSeed, worldToWgs84, type RideWeather, type RiderProfile, type RouteData } from '@allezrobert/shared';
import { createEngine, onGpuLost, type Engine } from './engine/renderer.ts';
import { QUALITY_PRESETS, withUrlOverrides, type QualitySettings } from './engine/quality.ts';
import { detectHardwareQuality } from './engine/autoQuality.ts';
import { World } from './world/world.ts';
import { loadWorldSource } from './world/loader.ts';
import type { WorldSource } from './world/types.ts';
import { GltfRiderAvatar, createAvatar } from './rider/gltfAvatar.ts';
import { REAL_V3, V3_RIDERS, V3_STYLE } from './engine/style.ts';
import { v3Resource } from './engine/v3Access.ts';
import { V3Visual } from './v3/visuals.ts';
import { getV3Catalog, getV3Gear, readV3Equipment, realWheelTune, v3BikeFor } from './v3/visuals.ts';
import { hiddenV3Mount, settleV3 } from './game/v3Crowd.ts';
import { syncV3Offline } from './v3/offline.ts';
import { readV3BikeSetup, v3BikeEffect } from './v3/physics.ts';
import { CROWD_FAMILIES, onBikeFamilyLoaded } from './rider/bikes.ts';
import { CameraRig } from './game/cameras.ts';
import { loadCameraTune, saveCameraTune } from './game/cameraTune.ts';
import { buzzLevel } from './game/roadBuzz.ts';
import { roadFeelFor } from './game/roadFeel.ts';
import { FreeFlyCamera } from './game/freecam.ts';
import { RideSession } from './game/ride.ts';
import { KeyboardControls, onFocusLost, type InputSource } from './game/inputs.ts';
import { LEADER_COLORS, Peloton, ttPowerW, type RaceTeams } from './game/peloton.ts';
import { isTrackEventKind, KEIRIN_RIDERS, MADISON_FOES, trackLaps } from './game/trackRace.ts';
import { isOwnField, isPursuitKind, isSoloKind, isTrackPlay, type TrackGame, type TrackGameDeps } from './game/trackGame.ts';
import { LivePursuit, SoloGame, trackGhostId } from './game/trackSolo.ts';
import { TeamGame } from './game/trackTeam.ts';
import { DrillGame } from './game/trackDrills.ts';
import { teamLateral } from './game/trackLineUp.ts';
import { TrackStage } from './world/trackStage.ts';
import { TrackEvent } from './game/trackEvent.ts';
import { TRACK_LANES, TrackLanes } from './game/trackLanes.ts';
import { isTrackRoute, trackVenue } from './world/lands/velodromes.ts';
import { setScreenVenue, setVerriereScreen } from './world/lands/verriereInfield.ts';
import { hallCheer } from './world/lands/verriereHall.ts';
import { HallMood } from './audio/hallSound.ts';
import { ringBell } from './ui/trackBoard.ts';
import { LEADER_V3_JERSEY } from './game/v3Crowd.ts';
import { nearFadeProxies, releaseNearFade, updateNearFade } from './game/nearFade.ts';
import { riderLightWarmup } from './game/riderLight.ts';
import { riderMidWarmup } from './game/riderMid.ts';
import { aiEffortTag, energyPercent, stepCameraTune } from '@allezrobert/shared';
import { DirecteurSportif } from './game/directeur.ts';
import { DirectorVoice } from './audio/directorVoice.ts';
import { MotoSchedule, RaceMoto, gapsLine, raceGroups } from './world/raceMoto.ts';
import { RaceGapsChip } from './ui/raceGaps.ts';
import { hudHeldAtStart } from './hud/startHud.ts';
import { StartRamp } from './world/startRamp.ts';
import { LapPost } from './world/lapPost.ts';
import { awaitedStart, triggerStart, waitForStart } from './ui/startButton.ts';
import { addStage, currentStage, enrol, loadTour, nextStage, saveTour, stageResult, standings as standingsOf, tourLeaders, type StageKind, type StageResult, type Tour } from './game/stageRace.ts';
import { raceReport } from './game/raceReport.ts';
import { v3WithHeadgear, ttMissing, withHeadgear, type GearKind } from './game/headgear.ts';
import { askTtGear, rememberTtChoice, takeTtKeep } from './ui/ttGear.ts';
import { showTourPanel } from './ui/tourPanel.ts';
/** Le joueur traverse en fondu les coureurs qu'il rattrape (?traverser=0 : ils s'écartent comme avant). */
const PASS_THROUGH = new URLSearchParams(location.search).get('traverser') !== '0';
import { separateRiders, type Body } from './game/collision.ts';
import { WorkoutController, clampWorkoutIntensity, ftpTestProtocolOf, isFtpTestKind } from './game/workout.ts';
import { workoutText } from './game/workoutText.ts';
import { showFtpResult, type FtpResultInput } from './ui/ftpResult.ts';
import { buildFtpReport, type FtpDecision } from './ui/ftpTestReport.ts';
import { FtpCoach, COACH_PRELOAD } from './game/ftpCoach.ts';
import { CoachVoice } from './audio/coachVoice.ts';
import { FriendGhost, Ghost, fetchFriendGhost, ghostAvatar, uploadGhost } from './game/ghost.ts';
import { FriendClimb, SplitRecorder, fetchFriendClimbs, friendClimbText } from './game/friendClimb.ts';
import { clearKomWeekCache, komWeekToast, weeklyKomLeader } from './game/komWeek.ts';
import { createDeviceLayer } from './game/devices.ts';
import { Hud, JUNCTION_SHOW_M } from './hud/hud.ts';
import { RideSound } from './audio/rideSound.ts';
import { Announcer } from './audio/announcer.ts';
import { IslandDiscovery } from './world/islandDiscover.ts';
import { REAL_FOUND_KEY, realPlaces } from './world/realDiscover.ts';
import { polyWorld } from './world/polyWorlds.ts';
import { crowdLevel } from './audio/soundscape.ts';
import { music } from './audio/music.ts';
import { companion } from './game/companionLink.ts';
import { overlay as videoOverlay, overlayAvailable } from './overlay/overlayHost.ts';
import { hudMirror } from './overlay/hudMirror.ts';
import { overlayWorkout, powerTrace, routeProfile, workoutRows, type OverlayState } from './overlay/overlayModel.ts';
import { companionQr } from './ui/companionQr.ts';
import { spotify } from './audio/spotify.ts';
import { musicSource, noteSpotifyPlaying } from './audio/musicSource.ts';
import { t, setLang, getLang, routeTitle, strings, tx, txAll } from './i18n/index.ts';
import { getVoiceLang, setVoiceLang } from './audio/voiceLang.ts';
import { loadSettings, raceLapsFor, saveSettings, type Settings } from './ui/settings.ts';
import { MainMenu } from './ui/menu.ts';
import { chooseRaceEquipment, invitedMode, onlineRace, type RaceEquipment } from './ui/raceEquipment.ts';
import { autoEnhanceSelects } from './ui/dropdown.ts';
import { TouchControls, isTouchDevice } from './ui/touchControls.ts';
import { WorldMap } from './ui/worldMap.ts';
import { basemapUrl } from './ui/basemap.ts';
import { bootStep, bootProgress, bootDone, bootError } from './ui/splash.ts';
import { PosterScene, POSTER_HOUR, GARAGE_VIEWS, type GarageView } from './ui/poster.ts';
import { showPause, rideToFit, rideToGpx, download, onlinePanel } from './ui/ridepanels.ts';
import { cyclePhotoFilter, framePhoto } from './ui/photoFrame.ts';
import { islandWeather } from './world/islandWeather.ts';
import type { SoundSource } from './audio/spatial.ts';
import { DraftWriter, defaultDraftStore, type RideDraft } from './game/rideDraft.ts';
import { RideSaver, withTimeout } from './game/rideSave.ts';
import { offerRideRecovery } from './ui/rideRecovery.ts';
import { rideEndOf, rideEndView, type AccountState, type SaveState } from './ui/rideOutcome.ts';
import { uploadRideFit } from './ui/rideExports.ts';
import { activateFocus, moveFocus } from './ui/focusNav.ts';
import { HARDWARE_MENU_NAV, hideHalo, MenuGamepad, menuNav, menuNavState, showHalo } from './ui/remoteFocus.ts';
import type { PairNavAction, RouteSegment } from '@allezrobert/shared';
import { initVersionBadge } from './ui/versionBadge.ts';
import { RideAlong } from './game/rideAlong.ts';
import { captureRideLink, rideShareUrl } from './ui/rideLink.ts';
import { BackgroundClock, GroupTalk, SensorLossWatch, SleepDetector, ZeroPowerWatch, hardwareCommand, rideKeyAction } from './game/rideControls.ts';
import { showRideSummary } from './ui/summary.ts';
import { recordPlanWorkout } from './game/trainingPlan.ts';
import { createWarmup, setWarmupPref, warmupEligible, warmupPref } from './game/warmup.ts';
import { WARMUP_CHOICES } from '@allezrobert/physics';
import { previousComparable, readPowerRecords, rideStats, updatePowerRecords, type RideHistoryEntry } from './game/stats.ts';
import { rideHistory } from './data/history/instance.ts';
import { rideClientId } from './data/history/index.ts';
import { COLLISION_PILOT_DISABLED, COLLISION_PILOT_ERROR, COLLISION_VERSION_CLOSE, COLLISION_VERSION_ERROR, type RideKind } from '@allezrobert/shared';
import { loadRideCollisionData } from './net/collision-version.ts';
import { Onboarding, RideTutorial } from './onboarding/onboarding.ts';
import { fetchRealWeather } from './game/realWeather.ts';
import { activityTitle, weatherPoint } from './game/virtualRide.ts';
import { addXp, awardRide, equippedTune, loadProgress, tunedBike } from './ui/garage.ts';
import { AtelierHost, REAL_ATELIER_ENTRANCE, slotOfPicked, type AtelierState } from './ui/atelier.ts';
import { rimGlow } from './rider/rimDecal.ts';
import { COLLISION_PILOT_ROUTE, COLLISION_PILOT_WORLD, EQUALIZED_BIKE, createPilotBuildingCollision, facingWithin, paramsFromBike, roadHalfM, sharedRoadCorridor, stepTargetWatts, tunedBikeSetup, type FtpTestProtocol } from '@allezrobert/physics';
import { awardTrophies } from './game/trophies.ts';
import { roadSurfaceAt, windShelterAt } from './world/conditions.ts';
import { OpenNavigator } from './game/open.ts';
import { TurnWarnings } from './game/turnWarnings.ts';
import { ITINERARY_PREFIX } from './ui/routePlanner.ts';
import { findRoute, routeKey } from './game/direction.ts';
import { buildCityRoute, parseCityRouteId } from './game/tourRoutes.ts';
import { fmtLapTime, postRideEfforts, RouteTimer } from './game/efforts.ts';
import { LAP_TARGET_FTP, LapTarget, lapTargetName, lapTargetText, recordedLapTable, steadyLapTable } from './game/lapTarget.ts';
import { Pacer } from './game/pacer.ts';
import { chosenWeekWatts } from './game/pacerWeek.ts';
import { waitBike } from './ui/waitBike.ts';
import { openTuningPanel } from './dev/tuning.ts';
import { frameStats } from './engine/frameStats.ts';
import { KomChallenge, readKomRecord, setKomZone, type ChallengeResult } from './game/challenge.ts';
import { HairpinWatcher, hairpinToast, reachedFinish, summitStats } from './game/climb.ts';
import { showSummit } from './ui/summit.ts';
import { fetchMe, showLogin, startupLogin, applyProfile, logout, pushProfile, type Me } from './ui/account.ts';
import { stravaReturnTab } from './ui/stravaLink.ts';
import { sendRideInvites } from './ui/friends.ts';
import { RideSequences, readZonedTime, writeZonedTime } from './game/sequences.ts';
import { GuestInputSource } from './game/guest.ts';
import { Crowd } from './world/crowd.ts';
import { SpectatorCampers } from './world/spectatorCampers.ts';
import { FinishBanners } from './world/finishBanners.ts';
import { WarmupZone } from './world/warmupZone.ts';
import { levelOfFtpWkg } from './hud/riderLevel.ts';
import { headlightBeamTexture } from './game/headlightBeam.ts';
import { NightLights, nightWithin } from './world/streetLamps.ts';
import { sunDirection } from './world/environment.ts';
import { setMatrixFrameClock } from './game/hiddenMatrices.ts';
import { applyRiderShadows } from './game/riderShadows.ts';
import { TownSigns } from './world/signs.ts';
import { AmbientCyclists } from './world/cyclists.ts';
import { Traffic, loadVehicleModels } from './world/traffic.ts';
import { Trains } from './world/trains.ts';
import { Multiplayer } from './game/multiplayer.ts';
import { VoiceChat, fetchVoiceConfig } from './game/voice.ts';
import { RideRoomUi } from './game/rideroom.ts';
import { riderPortrait, warmRiderPortrait } from './ui/startRider.ts';
import { checkAwaitingStart, confirmCheck, openStartCheck, sensorsSummary, skipStartCheck, startCheckModel, startCheckSkipPref, startCheckWanted, type CheckDevice, type StartCheckHandle } from './ui/startCheck.ts';
import { PlaceFinder } from './game/place.ts';
import { buildPlaceIndex, searchPlaces, type PlaceIndex } from './game/placeSearch.ts';
import { TILES_BASE, installedPacks, keepStorage, openGraphReady } from './world/packs.ts';
import { proposePackUpdates } from './ui/packUpdateBadge.ts';
import { loadRouteForKey } from './world/routeStore.ts';
import { DOWNLOADS_HOST, inDesktop, installFullscreenKey, keepAwake, mirrorProfile } from './platform/desktop.ts';
import { hasLocalMedia, prepareDesktop } from './platform/desktopBoot.ts';
import { installBackgroundZones, installBootZones, pauseBackgroundZones } from './platform/offlineZones.ts';
import { LOW_POLY } from './engine/style.ts';
import { ROAD_FX } from './world/roadSurface.ts';
import { offerDesktopUpdate } from './ui/desktopUi.ts';
import type { DevicePanel } from './ui/menu.ts';
import type { InterpolatedRider } from './net/index.ts';

const ui = document.getElementById('ui') as HTMLElement;
const hudRoot = document.getElementById('hud') as HTMLElement;

interface Scene3D {
  quality: Settings['quality'];
  q: QualitySettings;
  engine: Engine;
  source: WorldSource;
  world: World;
  route: RouteData;
  track: RouteTrack;
}

/** Itinéraire principal d'un monde (le premier de son index), chargé s'il ne l'est pas encore. */
async function firstRoute(source: WorldSource): Promise<RouteData> {
  const first = source.routes.index[0];
  if (!first) throw new Error(`Monde ${source.id} sans itinéraire`);
  return source.routes.load(first.id);
}

/**
 * Itinéraire d'une clé de sortie : de la zone (chargé à la demande), ou étape d'un tour de ville en ville, reconstruite
 * sur le graphe routier (game/tourRoutes.ts). Introuvable : undefined.
 */
async function routeForKey(source: WorldSource, key: string): Promise<RouteData | undefined> {
  if (parseCityRouteId(key)) {
    if (!source.open || !(await openGraphReady(source))) return undefined;
    return buildCityRoute(new RoadNet(source.open.graph), source.open.places ?? [], key) ?? undefined;
  }
  await loadRouteForKey(source.routes, key).catch((e: unknown) => console.warn('Itinéraire choisi indisponible', e));
  return findRoute(source.routes.loaded(), key);
}

/** Charge le monde et l'itinéraire choisis (le monde reste affiché derrière le menu). */
async function loadScene(settings: Settings): Promise<Scene3D> {
  const params = new URLSearchParams(location.search);
  const q = withUrlOverrides(QUALITY_PRESETS[(params.get('quality') as Settings['quality'] | null) ?? settings.quality]);
  bootStep(20, BOOT('engine'));
  const engine = await createEngine(document.getElementById('scene') as HTMLCanvasElement, q);
  performance.mark('ar:moteur prêt');
  GltfRiderAvatar.lodScale = { low: 0.6, medium: 0.8, high: 1, ultra: 1.5 }[q.level];
  bootStep(35, BOOT('world'));
  const source = await loadWorldSource(params.get('world') ?? settings.world ?? 'longchamp');
  performance.mark('ar:monde chargé');
  // Le mode « monde ouvert » n'existe que dans un monde qui a un graphe routier.
  if (settings.mode === 'open' && !source.open) settings.mode = 'free';
  // Seul l'itinéraire choisi est lu ici ; les autres arrivent à la demande (routeStore.ts). Choix inconnu ou
  // fichier introuvable : l'itinéraire principal de la zone.
  const wanted = params.get('route') ?? routeKey(settings);
  const route = (await routeForKey(source, wanted)) ?? (await firstRoute(source));
  // Parcours donné dans l'adresse (?route=) : c'est aussi celui que le menu affiche et choisit.
  if (params.get('route') === route.id && settings.routeId !== route.id) {
    settings.routeId = route.id;
    settings.reverse = false;
    settings.startM = 0;
  }
  const track = new RouteTrack(route);
  const world = new World(engine.scene, source, route, track, q, {
    hour: Number(params.get('hour') ?? settings.hour),
    season: rideSeason(params, settings.season),
    weather: { clouds: settings.clouds, rain: settings.rain, fog: settings.fog, windMs: settings.windMs, windFrom: 4.4 },
  });
  return { quality: (params.get('quality') as Settings['quality'] | null) ?? settings.quality, q, engine, source, world, route, track };
}

function rideSeason(params: URLSearchParams, fallback: Settings['season']): Settings['season'] {
  const season = params.get('season');
  return season === 'spring' || season === 'summer' || season === 'autumn' || season === 'winter' ? season : fallback;
}

/**
 * Changement d'itinéraire sans recharger la page (la musique du jeu et le lecteur Spotify
 * intégré continuent) : le monde est reconstruit pour le nouvel itinéraire.
 */
async function switchRoute(scene: Scene3D, s: Settings, onTile?: (done: number, total: number) => void): Promise<void> {
  const route = await routeForKey(scene.source, routeKey(s));
  if (!route) return;
  scene.world.dispose();
  scene.route = route;
  scene.track = new RouteTrack(route);
  scene.world = new World(scene.engine.scene, scene.source, route, scene.track, scene.q, {
    hour: s.hour,
    season: s.season,
    weather: { clouds: s.clouds, rain: s.rain, fog: s.fog, windMs: s.windMs, windFrom: 4.4 },
  });
  const start = scene.track.positionAt(0, 1.2);
  await scene.world.preload(new THREE.Vector3(start.x, start.y, start.z), onTile);
  // Un rechargement ultérieur garde le bon itinéraire.
  const url = new URL(location.href);
  url.searchParams.set('route', route.id);
  history.replaceState(null, '', url.toString());
}

/** Petit écran d'attente par-dessus le menu (préparation du paysage à la demande). */
function worldOverlay(label: string): HTMLElement {
  const el = document.createElement('div');
  el.className = 'world-wait';
  el.innerHTML = `<div class="world-wait-box"><div class="world-wait-bar"><i></i></div><span>${label}</span><small class="world-wait-tip"></small></div>`;
  // Petit coureur qui pédale au-dessus de la barre.
  el.firstElementChild?.prepend(waitBike());
  document.body.appendChild(el);
  return el;
}

/**
 * Avancement d'un écran d'attente (0–1) : la barre animée devient une vraie barre de progression,
 * le pourcentage s'affiche après le texte.
 */
function setWaitProgress(el: HTMLElement, p: number): void {
  const bar = el.querySelector<HTMLElement>('.world-wait-bar i');
  const label = el.querySelector<HTMLElement>('.world-wait-box > span');
  const v = Math.max(0, Math.min(1, p));
  if (bar) {
    bar.style.animation = 'none';
    bar.style.transition = 'none';
    bar.style.width = `${Math.floor(v * 100)}%`;
  }
  if (label) {
    label.dataset.text ??= label.textContent ?? '';
    // Écran de sortie : le texte dit où en est la préparation (terrain, puis graphismes, puis finitions).
    const base = el.dataset.stages ? waitStage(v) : label.dataset.text;
    label.textContent = `${base} ${Math.floor(v * 100)} %`;
  }
}

/** Étape en cours de la préparation d'une sortie, d'après l'avancement (voir `tileStage` : 0–0,55 terrain, 0,55–0,85 shaders, au-delà finitions). */
function waitStage(p: number): string {
  const fr = getLang() === 'fr';
  if (p < 0.55) return fr ? 'Chargement du terrain…' : tx('Loading the terrain…');
  if (p < 0.85) return fr ? 'Préparation des graphismes…' : tx('Preparing the graphics…');
  return fr ? 'Derniers réglages…' : tx('Final touches…');
}

/** Petites phrases qui défilent pendant l'attente (sortie). */
const WAIT_TIPS: Record<'fr' | 'en', string[]> = {
  fr: [
    'Le garage change ton maillot, ton casque, ton vélo et même le nombre de bidons.',
    'Les effets d’image se règlent depuis la pause : les couper rend le jeu plus fluide.',
    'Relief LiDAR HD de l’IGN, routes d’OpenStreetMap : les paysages sont ceux du vrai terrain.',
    'Le vent couche l’herbe et fait bouger les arbres : regarde dans quel sens il souffle.',
    'Tes sorties se règlent à ta taille : la selle suit la longueur de tes jambes.',
    'Le peloton se relaie : abrite-toi derrière un équipier pour économiser des watts.',
  ],
  en: [
    'The garage changes your jersey, helmet, bike and even the number of bottles.',
    'Image effects are set from the pause screen: turning them off makes the game smoother.',
    'IGN LiDAR HD relief and OpenStreetMap roads: the landscapes follow the real terrain.',
    'Wind lays the grass down and sways the trees: notice which way it blows.',
    'Your bike fits your size: the saddle follows your leg length.',
    'The bunch takes turns: tuck behind a teammate to save watts.',
  ],
};

/** Fait défiler les phrases de `WAIT_TIPS` dans l'écran d'attente, jusqu'à ce qu'il disparaisse. */
function rotateTips(el: HTMLElement): void {
  const tip = el.querySelector<HTMLElement>('.world-wait-tip');
  if (!tip) return;
  const list = txAll(WAIT_TIPS[getLang() === 'fr' ? 'fr' : 'en']);
  let i = Math.floor(Math.random() * list.length);
  const show = () => {
    if (!el.isConnected) return clearInterval(timer);
    tip.style.opacity = '0';
    setTimeout(() => {
      tip.textContent = list[i++ % list.length] as string;
      tip.style.opacity = '1';
    }, 350);
  };
  tip.textContent = list[i++ % list.length] as string;
  tip.style.opacity = '1';
  const timer = setInterval(show, 4500);
}

/** Étapes de la préparation d'une sortie sur la barre : tuiles, puis shaders, puis objets de la sortie. */
const tileStage = (el: HTMLElement, from: number, to: number) => (done: number, total: number) => setWaitProgress(el, from + (to - from) * (total ? done / total : 1));

/** Écran opaque « Préparation de la sortie… » (cache le menu, puis le monde tant que la première image n'est pas prête). */
function rideOverlay(): HTMLElement {
  const el = worldOverlay(getLang() === 'fr' ? 'Préparation de la sortie…' : tx('Preparing the ride…'));
  // Même fond que l'écran de chargement du jeu (index.html, #splash) : lueur chaude sur fond sombre, sans bleu en plus.
  el.style.background = 'radial-gradient(ellipse at 70% 30%, rgba(255, 196, 92, 0.22), transparent 55%), linear-gradient(180deg, #1a2333 0%, #0a0e16 70%)';
  el.style.backdropFilter = 'none';
  el.dataset.stages = '1';
  rotateTips(el);
  return el;
}

/** Attend que le navigateur ait peint (écran d'attente visible avant un calcul qui bloque). */
function nextPaint(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
}

/** Version des médias du menu (vidéos, images) : à augmenter quand on les régénère (cache navigateur). */
/** Drapeau posé en quittant une sortie : le menu s'ouvre sur l'onglet Rouler au rechargement. */
const AFTER_RIDE_KEY = 'ar.afterRide';
const RACE_START_KEY = 'ar.raceStart';
type RideStartExtras = { workoutFile?: { name: string; content: string }; inviteCode?: string; inviteFriends?: string[]; tutorial?: boolean; customRoute?: RouteData; openStart?: { x: number; z: number }; publicRoom?: boolean; nearFriend?: string; raceEquipment?: RaceEquipment };

/** Étapes de l'écran de chargement. */
const BOOT = strings(
  { engine: 'Démarrage du moteur 3D (WebGPU)', world: 'Monde et itinéraires', game: 'Chargement du jeu', home: 'Chargement de l’accueil', avatars: 'Chargement des avatars', garage: 'Préparation du garage', landscape: 'Préparation du paysage' },
  { engine: 'Starting the 3D engine (WebGPU)', world: 'World and routes', game: 'Loading the game', home: 'Loading the home screen', avatars: 'Loading avatars', garage: 'Preparing the garage', landscape: 'Preparing the landscape' },
);

/** Sortie récupérée d'un brouillon : historique (sans records de puissance au simulateur) et XP restante. */
async function saveRecoveredRide(d: RideDraft): Promise<{ xp: number; account: AccountState }> {
  const workKJ = d.records.reduce((a, r) => a + (r.watts ?? 0), 0) / 1000;
  await rideHistory.recordRide({
    startT: d.startT,
    name: d.name,
    routeId: d.routeId,
    kind: d.kind,
    ...(d.workoutId !== undefined ? { workoutId: d.workoutId } : {}),
    ...(d.workoutName !== undefined ? { workoutName: d.workoutName } : {}),
    durationS: Math.max(d.elapsedS, ((d.records.at(-1)?.t ?? d.startT) - d.startT) / 1000),
    movingS: d.elapsedS,
    distanceM: d.distanceM,
    elevationM: d.elevationM,
    ftpWatts: d.ftpWatts,
    samples: d.records,
    noPowerRecords: d.simulated,
  });
  const xp = awardRide({ distanceM: d.distanceM, elevationM: d.elevationM, movingS: d.elapsedS, workKJ }, d.credited, d.routeId ? { routeId: d.routeId } : {});
  // Le FIT part aussi sur le compte (et de là vers Strava / intervals.icu) : après cet écran, le brouillon est effacé
  // et le fichier ne pourrait plus être refait. Hors ligne ou sans compte : l'écran dit de le télécharger.
  const sent = await uploadRideFit(recoveredFit(d), {
    name: activityTitle(d.name, d.originL93),
    routeId: d.routeId,
    skipStrava: d.skipStrava,
    clientRideId: rideClientId(d.startT),
    kind: d.kind,
    ftp: d.ftpWatts,
    workoutId: d.workoutId ?? null,
    workoutName: d.workoutName ?? null,
  }).catch(() => null);
  if (sent) await rideHistory.updateRide(rideClientId(d.startT), { hasFit: true }).catch(() => undefined);
  return { xp: xp.gained, account: sent ? 'sent' : 'failed' };
}

/** FIT d'une sortie récupérée. */
const recoveredFit = (d: RideDraft): Uint8Array => rideToFit(d, { name: `Allez Robert ! — ${d.name}`, massKg: d.massKg, ftp: d.ftpWatts, ...(d.originL93 ? { originL93: d.originL93 } : {}), skipStrava: d.skipStrava });
function downloadRecoveredFit(d: RideDraft): void {
  const bytes = recoveredFit(d);
  download(bytes, `allez-robert-${new Date(d.startT).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.fit`);
}
const MENU_MEDIA_VERSION = 12;
/** Points de contact des roues devant / derrière l'origine du coureur (m, vélo route de référence). */
const WHEEL_FRONT_M = 0.6;
const WHEEL_REAR_M = 0.417;
/**
 * Virages à angle droit : le vélo affiché avance selon son cap, à sa vitesse, et il est ramené vers la trajectoire
 * (LINE_PULL par seconde, LINE_MAX_DEV m d'écart au plus). Sans cela, sa position suivait les cassures du tracé
 * (rayon ≈ 2,5 m sur les routes étroites de Limagne) : il glissait de côté et la caméra encaissait un à-coup.
 * Simulé sur les 25 virages ≥ 70° du Tour de Neuville : rayon médian 2,5 → 9,9 m, glissade divisée par trois.
 */
const LINE_PULL = 3;
const LINE_MAX_DEV = 1.2;
// Listes déroulantes aux couleurs de l'appli, y compris celles ajoutées après coup (appareils audio…).
autoEnhanceSelects();

/** Films du menu du style choisi : réaliste (loop-<saison>.*) ou jeu vidéo (loop-lowpoly-<saison>.*). */
const MENU_STYLE = LOW_POLY ? 'lowpoly-' : V3_STYLE ? 'v3-' : '';
const MENU_BASE = V3_STYLE ? v3Resource('menu') : '/menu';

/** Boucle vidéo de la saison (et du style) en fond du menu (public/menu/loop-<saison>.mp4), sur son image fixe. */
function createMenuVideo(el: HTMLVideoElement | null) {
  let failed = false;
  /**
   * Formats essayés dans l'ordre, le suivant en cas d'erreur : AV1 (deux fois plus léger) seulement si la
   * carte graphique le décode (sinon il occuperait le processeur), puis H.264, puis VP9, et en dernier recours
   * AV1 décodé par logiciel (l'installateur Windows ne livre pas le VP9 : voir scripts/installerDiet.ts).
   */
  let formats = ['mp4', 'webm', 'av1.mp4'];
  let format = 0;
  let current = '';
  const caps: Promise<void> = navigator.mediaCapabilities
    ? navigator.mediaCapabilities
        .decodingInfo({ type: 'file', video: { contentType: 'video/mp4; codecs="av01.0.08M.08"', width: 1920, height: 1080, bitrate: 2_500_000, framerate: 30 } })
        .then((info) => {
          if (info.supported && info.powerEfficient && !current) formats = ['av1.mp4', 'mp4', 'webm'];
        })
        .catch(() => undefined)
    : Promise.resolve();
  /** Attentes de `preload` : libérées quand la vidéo est assez chargée, ou quand elle est abandonnée. */
  const waiters = new Set<() => void>();
  /** Adresse de la boucle de la saison dans le format courant (H.264 → VP9 si H.264 n'est pas lu). */
  const urlFor = (season: Settings['season']): string => {
    // AV1 si décodé par la carte graphique, sinon H.264, sinon VP9 ; repli sur le suivant en cas d'erreur.
    if (el && formats[format] === 'mp4' && !el.canPlayType('video/mp4; codecs="avc1.640028"')) format = formats.indexOf('webm');
    // Application Windows : depuis les ressources du jeu sur le disque si elles ont la boucle, sinon du serveur ; web : même origine.
    const file = `menu/loop-${MENU_STYLE}${season}.${formats[format] as string}`;
    if (V3_STYLE) return `${MENU_BASE}/loop-${MENU_STYLE}${season}.${formats[format] as string}`;
    return `${inDesktop && !hasLocalMedia(file) ? TILES_BASE : ''}/${file}?v=${MENU_MEDIA_VERSION}`;
  };
  // Image fixe de la saison, affichée tout de suite sous la vidéo (et seule si la vidéo échoue).
  const still = document.getElementById('menu-still');
  const showStill = (season: Settings['season'] | null) => {
    if (!still) return;
    if (season) still.style.backgroundImage = `url(${MENU_BASE}/still-${MENU_STYLE}${season}.jpg?v=${MENU_MEDIA_VERSION})`;
    still.hidden = !season;
  };
  if (el) {
    el.addEventListener('error', () => {
      const ext = formats[format];
      if (ext && format + 1 < formats.length) {
        // Format refusé (ou fichier absent) : on retente avec le suivant avant d'abandonner (l'image fixe reste en dessous).
        const next = formats[++format] as string;
        current = current.replace(`.${ext}?`, `.${next}?`);
        el.src = current;
        void el.play().catch(() => undefined);
        return;
      }
      // Tous les formats ont échoué : image fixe seule (nouvel essai à la prochaine saison / au prochain accueil).
      failed = true;
      for (const release of [...waiters]) release();
      el.hidden = true;
      console.warn('Boucle vidéo du menu illisible :', current, el.error?.message ?? el.error?.code);
    });
    el.addEventListener('playing', () => el.classList.add('on'));
    // Lecture refusée (autoplay du navigateur) ou coupée (économie d'énergie, onglet masqué) : on relance dès le
    // premier geste, et à chaque pause involontaire tant que la boucle est affichée.
    const resume = () => {
      if (!el.hidden && !document.hidden && el.paused) void el.play().catch(() => undefined);
    };
    for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, resume, { passive: true });
    el.addEventListener('pause', () => setTimeout(resume, 300));
    el.addEventListener('stalled', () => setTimeout(resume, 1000));
    document.addEventListener('visibilitychange', () => {
      if (!el.hidden) void (document.hidden ? el.pause() : el.play().catch(() => undefined));
    });
  }
  return {
    /**
     * Affiche la boucle ; false si impossible (fichier absent). Jouée même avec « réduire les animations »
     * du système (coupé par défaut sur bien des PC Windows) : c'est le décor du menu, pas une animation d'interface.
     */
    show(season: Settings['season']): boolean {
      showStill(season);
      if (!el || failed) return true;
      const src = urlFor(season);
      if (current !== src) {
        current = src;
        el.classList.remove('on');
        el.src = src;
      }
      el.hidden = false;
      void el.play().catch(() => undefined);
      return true;
    },
    /**
     * Télécharge la boucle de la saison, cachée, avant tout le reste (modèles, shaders) : la lecture ne « rame » plus
     * quand le menu apparaît. Rend la main quand elle est jouable en continu, abandonnée, ou après `maxMs`.
     */
    async preload(season: Settings['season'], maxMs = 15_000): Promise<void> {
      if (!el || failed) return;
      await caps;
      const src = urlFor(season);
      if (current !== src) {
        current = src;
        el.src = src;
        el.load();
      }
      if (el.readyState >= 4) return;
      await new Promise<void>((resolve) => {
        const release = () => {
          clearTimeout(timer);
          el.removeEventListener('canplaythrough', release);
          waiters.delete(release);
          resolve();
        };
        const timer = setTimeout(release, maxMs);
        el.addEventListener('canplaythrough', release);
        waiters.add(release);
      });
    },
    stop(): void {
      showStill(null);
      if (!el) return;
      el.pause();
      el.hidden = true;
    },
    /** Fond du menu affiché (vidéo ou, à défaut, image fixe) : pas de rendu 3D nécessaire. */
    playing(): boolean {
      return !!still && !still.hidden;
    },
  };
}

/** Musique : volume de base (plus bas en sortie) et annonce des titres Spotify pendant la sortie. */
const musicCtl = { base: 1, lastTitle: '', cover: '', spotifyPlaying: false, onTrack: null as ((label: string) => void) | null };

/** Musique vue par l'appli compagnon : Spotify s'il est connecté, sinon la musique du jeu. */
function companionMusic(): NonNullable<PairState['music']> {
  if (spotify.connected) return { source: 'spotify', playing: musicCtl.spotifyPlaying, title: musicCtl.lastTitle, volume: music.volume, ...(musicCtl.cover ? { cover: musicCtl.cover } : {}) };
  return { source: 'game', playing: music.playing, title: music.current?.title ?? '', volume: music.volume };
}

/** Recherche Spotify demandée par le téléphone : résultats renvoyés en événement (la recherche vide liste les playlists du compte). */
async function companionMusicSearch(query: string): Promise<void> {
  if (!spotify.connected) return companion.sendEvent({ kind: 'musicResults', query, items: [], error: 'not_connected' });
  try {
    const items = await spotify.search(query);
    companion.sendEvent({ kind: 'musicResults', query, items: items.slice(0, 20).map((i) => ({ ...i, name: i.name.slice(0, 80), sub: i.sub.slice(0, 60) })) });
  } catch {
    companion.sendEvent({ kind: 'musicResults', query, items: [], error: 'failed' });
  }
}

/** Commandes musique de l'appli compagnon (mêmes effets que B / N au clavier) ; vrai si traitée. */
function companionMusicCommand(c: PhoneCommand): boolean {
  if (c.kind === 'musicSearch') {
    void companionMusicSearch(c.query);
    return true;
  }
  if (c.kind === 'musicPlay') {
    if (spotify.connected) void spotify.playUri(c.uri).then((ok) => ok && ((musicCtl.spotifyPlaying = true), noteSpotifyPlaying()));
    return true;
  }
  if (c.kind !== 'music') return false;
  const sp = musicSource() === 'spotify';
  if (c.action === 'toggle') {
    if (sp) void spotify.toggleSmart().then((on) => (musicCtl.spotifyPlaying = on));
    else music.toggle();
  } else if (c.action === 'next') {
    if (sp) void spotify.next();
    else music.next();
  } else if (c.action === 'previous') {
    if (sp) void spotify.previous();
    else music.previous();
  } else if (c.action === 'volume' && c.volume !== undefined) {
    if (sp) spotify.setHereVolume(c.volume);
    music.setVolume(c.volume);
  }
  return true;
}

async function boot(): Promise<void> {
  // Retour de l'autorisation Spotify (?code&state), avant tout le reste.
  await spotify.handleRedirect();
  // Spotify déconnecté entre-temps : la musique du jeu reprend sa place.
  if (!spotify.connected) music.yieldToExternal(false);
  music.unlockOnGesture();
  // Application de bureau : nouvelle version proposée avant tout téléchargement ou mise en cache (on attend la réponse).
  await offerDesktopUpdate();
  // Application Windows : zones du disque, ressources du jeu à jour, profil sauvegardé, F11, veille rendue à Windows.
  await prepareDesktop();
  // Zone du mode en ligne (Longchamp) installée d'office au premier lancement : jouable ensuite sans connexion.
  await installBootZones();
  mirrorProfile();
  installFullscreenKey();
  // Lien /?sortie=CODE : rejoindre une sortie en groupe (le menu reprend le code).
  captureRideLink();
  // Numéro de version dans les menus, avis « nouvelle version » (jamais pendant une sortie) : idée Tour du Pain.
  initVersionBadge(() => rideActive);
  keepAwake(false);
  // Zones déjà téléchargées : demande (sans effet si refusée) que le navigateur ne les purge pas.
  if (installedPacks().length) keepStorage();
  // Zones téléchargées dont une nouvelle version est publiée : mise à jour proposée au lancement, sans la forcer (en
  // attendant, le jeu les lit sur le réseau, jamais d'anciennes tuiles sous de nouveaux parcours).
  if (installedPacks().length) void proposePackUpdates();
  const settings = loadSettings();
  // Premier lancement ou qualité jamais choisie à la main : préréglage selon la carte graphique.
  if (!localStorage.getItem('ar.quality') && !new URLSearchParams(location.search).has('quality')) settings.quality = await detectHardwareQuality();
  await setLang(settings.lang);
  setVoiceLang(settings.voiceLang);
  // Vélo affiché au garage et sur l'image d'accueil : celui qui est équipé (sauvegardes anciennes).
  settings.look = { ...settings.look, bikeType: bikeSetupFor(loadProgress().equipped).tyre ?? 'road' };
  // Application de bureau en V3 : copie sur le disque de quoi rouler sans connexion (en tâche de fond).
  syncV3Offline(settings.look);
  const autostart = new URLSearchParams(location.search).has('autostart');
  // La recherche de session s'effectue pendant le chargement, l'écran de connexion vient après.
  const session = autostart ? Promise.resolve(null) : fetchMe();
  bootStep(20, BOOT('game'));
  // Fond du menu : boucle vidéo de la saison (aucun calcul 3D pendant ce temps). Elle se télécharge en premier : modèles,
  // moteur et shaders attendent qu'elle soit jouable, sinon ils lui prennent le réseau et le processeur et elle saccade.
  const menuVideo = createMenuVideo(document.getElementById('menu-bg') as HTMLVideoElement | null);
  const videoReady = new URLSearchParams(location.search).has('autostart') ? Promise.resolve() : menuVideo.preload(settings.season);
  bootStep(20, BOOT('home'));
  await videoReady;
  // Avatars Blender (glTF) : chargés en parallèle, attendus seulement quand la 3D sert.
  const modelsReady = GltfRiderAvatar.load([bikeOfLook(settings.look).family, ...CROWD_FAMILIES]);
  // Voitures : en tâche de fond, attendues au départ d'une sortie (facultatives).
  const vehiclesReady = new URLSearchParams(location.search).get('traffic') !== '0' && !V3_STYLE ? loadVehicleModels().catch(() => undefined) : Promise.resolve();
  // Léger : moteur, liste des mondes et des parcours. Le paysage (tuiles, shaders) se charge après le menu.
  const scene = await loadScene(settings);
  // Film d'accueil (développement) : rendu image par image, sans menu (voir tools/menu-loop).
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('cinematic')) {
    await modelsReady;
    const { runCinematic } = await import('./ui/cinematic.ts');
    bootDone();
    return runCinematic(scene.engine, scene.world, scene.track);
  }
  // Appli compagnon : lien ouvert dès l'accueil (le téléphone suit la musique) ; QR code sur Q,
  // dans les Réglages et proposé au lancement d'une sortie.
  companion.connect();
  companionQr();
  // « Prêt à rouler ? » : le téléphone montre « C'est parti » dès que la sortie peut partir (pas besoin de descendre du vélo).
  // Télécommande des menus (téléphone, manette, commandes Zwift) : un geste → le cadre jaune bouge, valide, revient…
  // `menuBack` est remplacé par le retour du menu principal dès qu'il existe ; ailleurs (« Prêt à rouler ? »,
  // tutoriel), Échap.
  let menuBack = (): boolean => (document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })), true);
  const remoteNav = (a: PairNavAction) => {
    if (rideActive) return;
    menuNav(a, { back: () => menuBack() });
    // Le téléphone affiche l'élément encadré : état renvoyé dès que l'écran a bougé.
    setTimeout(() => companion.refresh(), 60);
  };
  companion.provider = () => ({ phase: 'menu', music: companionMusic(), ...(checkAwaitingStart() ? { awaitingStart: 'ride' as const } : {}), menu: menuNavState(), ...(inDesktop ? videoOverlay.pairState() : {}) });
  // Overlay par-dessus une vidéo (src/overlay) : le téléphone voit tout de suite s'il est ouvert.
  videoOverlay.onChange = () => companion.refresh();
  companion.onCommand = (c) => {
    if (c.kind === 'startRace') confirmCheck();
    else if (c.kind === 'overlay') void (c.act ? videoOverlay.command(c.act) : videoOverlay.request(c.open));
    else if (c.kind === 'nav') remoteNav(c.action);
    else void companionMusicCommand(c);
  };
  const devices = createDeviceLayer();
  devicePanel = devices.panel;
  // Menus (hors sortie) : la manette est lue à part (stick, LB/RB, LT/RT, répétition) ; boutons du cintre et commandes Zwift
  // passent par le gestionnaire d'appareils. Le clavier garde sa navigation native (flèches, Entrée, Échap).
  new MenuGamepad(() => !rideActive, remoteNav).start();
  devices.manager.on('shift', ({ action: a, sourceId }) => {
    if (rideActive || sourceId === 'gamepad' || sourceId === 'keyboard') return;
    const nav = HARDWARE_MENU_NAV[a];
    if (nav) remoteNav(nav);
  });
  /** Ciel et lumière de la sortie (réglages du coureur) ; l'environnement suit le monde courant. */
  const applyEnv = (s: Settings) => {
    const env = scene.world.env.state;
    const season = autostart ? rideSeason(new URLSearchParams(location.search), s.season) : s.season;
    env.hour = s.hour;
    env.weather.clouds = s.clouds;
    env.weather.rain = s.rain;
    env.weather.fog = s.fog;
    if (env.season !== season) scene.world.setSeason(season);
  };

  // Image d'accueil fixe : un lieu ouvert de l'itinéraire, soleil du matin, le groupe face à l'objectif.
  // Rendue sur quelques images (lissage temporel) puis plus rien ne bouge ; nouveau rendu au redimensionnement.
  let inMenu = !autostart;
  /** « Explorer la carte » depuis l'accueil : caméra libre, sans sortie. */
  let exploring = false;
  let poster = new PosterScene(scene.engine, scene.world, scene.track);
  let posterFrames = 0;
  const focus = new THREE.Vector3();
  const renderPoster = () => {
    const env = scene.world.env.state;
    poster.frame();
    env.hour = POSTER_HOUR;
    env.weather.clouds = 0.15;
    env.weather.rain = 0;
    env.weather.fog = 0.08;
    posterFrames = 24;
  };
  /**
   * Paysage autour du départ de l'itinéraire choisi (tuiles, végétation, bâtiments) et ses shaders.
   * Préparé sous l'écran de chargement pour l'itinéraire courant (l'accueil est une vidéo) ; refait au clic
   * sur « Rouler » si la zone a changé.
   */
  let worldReady: Promise<void> | null = null;
  /** Écran d'attente qui suit la préparation du paysage en cours (barre de progression). */
  let worldWait: HTMLElement | null = null;
  /** Vrai seulement quand la préparation est terminée : `worldReady` est une promesse déjà « vraie » pendant qu'elle court. */
  let worldDone = false;
  const prepareWorld = (): Promise<void> =>
    (worldReady ??= (async () => {
      await modelsReady;
      performance.mark('ar:modèles prêts');
      if (scene.world.env.state.season !== settings.season) scene.world.setSeason(settings.season);
      const start = scene.track.positionAt(0, 1.2);
      // Barre : tuiles jusqu'à 55 %, shaders jusqu'à 85 % (le reste : objets de la sortie, dans startRide).
      await scene.world.preload(new THREE.Vector3(start.x, start.y, start.z), (d, t) => {
        worldWait && tileStage(worldWait, 0, 0.55)(d, t);
      });
      performance.mark('ar:tuiles prêtes');
      await scene.engine.compileScene((d, t) => {
        worldWait && tileStage(worldWait, 0.55, 0.85)(d, t);
      });
      performance.mark('ar:paysage compilé');
      worldDone = true;
    })());
  /** Attend le paysage avant une action 3D, avec un écran d'attente seulement s'il n'est pas prêt. */
  const withWorld = async (label: string): Promise<void> => {
    let done = false;
    const p = prepareWorld().then(() => (done = true));
    await Promise.race([p, new Promise((r) => setTimeout(r, 60))]);
    if (done) return;
    const overlay = worldOverlay(label);
    worldWait = overlay;
    await p;
    worldWait = null;
    overlay.remove();
  };
  window.addEventListener('resize', () => inMenu && !exploring && worldReady && !menuVideo.playing() && renderPoster());
  // Vélo essayé dans le garage dont la famille arrive à l'instant : l'avatar l'a monté, on refait l'image.
  onBikeFamilyLoaded(() => inMenu && !exploring && !!worldReady && !menuVideo.playing() && renderPoster());
  // Explorer la carte : caméra libre au-dessus du monde chargé ; les tuiles suivent la caméra.
  const explorer = new FreeFlyCamera(scene.engine.camera, scene.engine.renderer.domElement, (x, z) => scene.world.terrain.heightAt(x, z));
  let exploreT = 0;
  // Atelier du garage : sa propre pièce et son rendu à la demande (ui/atelier.ts).
  const atelier = new AtelierHost(scene.engine);
  scene.engine.renderer.setAnimationLoop(() => {
    if (inMenu && !exploring && atelier.tick()) return;
    if (exploring) {
      const now = performance.now();
      const dt = Math.min((now - exploreT) / 1000, 0.1);
      exploreT = now;
      explorer.update(dt);
      scene.world.update(dt, explorer.position);
      scene.engine.exposure.value = scene.world.env.exposure();
      scene.world.env.grade(scene.engine.grade);
      scene.engine.render();
      return;
    }
    if (!inMenu || posterFrames <= 0) return;
    posterFrames--;
    scene.world.update(1 / 60, focus);
    scene.engine.exposure.value = scene.world.env.exposure();
    scene.world.env.grade(scene.engine.grade);
    scene.engine.render();
  });
  /** Sortie de l'accueil : retrait du groupe figé, réglages du coureur rétablis. */
  const leaveMenu = (s: Settings) => {
    inMenu = false;
    atelier.set(null);
    menuVideo.stop();
    poster.dispose();
    applyEnv(s);
  };

  // Spotify lancé ou mis en pause depuis le jeu : la musique du jeu suit aussitôt.
  // Une fois Spotify lancé, la musique du jeu ne revient pas d'elle-même (pause, changement d'écran, accueil).
  spotify.onPlayState = (playing) => {
    musicCtl.spotifyPlaying = playing;
    if (playing) {
      music.yieldToExternal(true);
      noteSpotifyPlaying();
    }
  };
  // Suivi Spotify : la musique du jeu se tait quand Spotify joue ; titre annoncé au changement.
  setInterval(async () => {
    if (!spotify.connected || document.hidden) return;
    const np = await spotify.nowPlaying();
    musicCtl.spotifyPlaying = !!np?.isPlaying;
    if (np?.isPlaying) {
      music.yieldToExternal(true);
      noteSpotifyPlaying();
    }
    const label = np ? `${np.title} — ${np.artist}` : '';
    // Pochette du morceau en cours (affichée par l'appli compagnon).
    if (np) musicCtl.cover = np.cover ?? np.image ?? '';
    if (np?.isPlaying && label !== musicCtl.lastTitle) {
      musicCtl.lastTitle = label;
      musicCtl.onTrack?.(label);
    }
    if (inMenu) void menu.refreshNowPlaying();
  }, 8000);

  let checkingEquipment = false;
  const menu = new MainMenu(ui, settings, scene.source.routes, devices.panel, {
    onStart: function begin(s, extras: RideStartExtras, ttAsked = false, equipmentChecked = false) {
      if (!equipmentChecked && (extras.inviteCode || onlineRace(s, extras.publicRoom))) {
        if (checkingEquipment) return;
        checkingEquipment = true;
        void (async () => {
          if (extras.inviteCode) {
            const mode = await invitedMode(extras.inviteCode);
            s = { ...s, mode, ...(mode === 'race' ? { raceSolo: false, raceFormat: 'road' } : {}) };
          }
          const race = onlineRace(s, extras.publicRoom);
          const raceEquipment = race ? await chooseRaceEquipment(s, menu.account?.level) : undefined;
          if (!race || raceEquipment) begin(s, { ...extras, raceEquipment: raceEquipment ?? undefined }, false, true);
        })().catch(error => alert(error instanceof Error ? error.message : String(error)))
          .finally(() => { checkingEquipment = false; });
        return;
      }
      // Contre-la-montre sans matériel de chrono : proposé avant de charger la sortie (une fois par départ).
      if (!ttAsked) rememberTtChoice(false);
      const ttGear = V3_STYLE ? null : ttMissing(s.look);
      if (!ttAsked && !onlineRace(s, extras.publicRoom) && isTtRide(s, scene.engine.quality.aiRidersMax, !!extras.publicRoom, scene.source.id, routeKey(s)) && (V3_STYLE || ttGear)) {
        void askTtGear(ttGear).then((choice) => {
          if (choice === 'cancel') return;
          if (choice === 'garage') return menu.show('garage');
          rememberTtChoice(choice === 'keep');
          begin(s, extras, true, equipmentChecked);
        });
        return;
      }
      // L'installation de fond d'une zone d'office laisse le réseau et le disque au chargement de la sortie.
      pauseBackgroundZones();
      saveSettings(s);
      // Itinéraire tracé sur la carte : il remplace le précédent dans les parcours du monde.
      if (extras.customRoute) {
        const routes = scene.source.routes;
        for (const r of routes.loaded()) if (r.id.startsWith(ITINERARY_PREFIX) && r.id !== extras.customRoute.id) routes.remove(r.id);
        if (!routes.get(extras.customRoute.id)) routes.add(extras.customRoute);
      }
      // Changement de qualité graphique : rechargement propre de la page.
      if (s.quality !== scene.quality) {
        const url = new URL(location.href);
        url.searchParams.set('route', routeKey(s));
        url.searchParams.delete('quality');
        url.searchParams.set('autostart', '1');
        // Rechargement voulu par le jeu (pas un outil de test) : l'écran des capteurs s'affichera quand même.
        markStartCheckNext();
        if (extras.raceEquipment || extras.inviteCode) sessionStorage.setItem(RACE_START_KEY, JSON.stringify(extras));
        location.href = url.toString();
        return;
      }
      // Écran de préparation affiché tout de suite, avant tout calcul ; il reste jusqu'à la première image de la sortie.
      const overlay = rideOverlay();
      // Capteurs à vérifier pendant que la sortie se prépare (voir beginStartCheck).
      beginStartCheck(overlay, s, extras, scene.engine);
      // Changement d'itinéraire : monde reconstruit sur place (sans attendre l'ancien), la musique continue.
      if (routeKey(s) !== scene.route.id) {
        void nextPaint()
          .then(() => {
            menu.hide();
            leaveMenu(s);
            return modelsReady;
          })
          .then(() => switchRoute(scene, s, tileStage(overlay, 0, 0.55)))
          .then(() => scene.engine.compileScene(tileStage(overlay, 0.55, 0.85)))
          .then(() => startRide(scene, s, s.guest ? new GuestInputSource(s.massKg) : devices.source(), extras, overlay));
        return;
      }
      worldWait = overlay;
      void nextPaint()
        .then(() => prepareWorld())
        .then(() => {
          worldWait = null;
          leaveMenu(s);
          menu.hide();
          return startRide(scene, s, s.guest ? new GuestInputSource(s.massKg) : devices.source(), extras, overlay);
        });
    },
  });
  // Retour de la télécommande : ferme la fenêtre du menu ou revient en arrière ; hors du menu principal, Échap.
  /** Tutoriel en cours (son étape avatar ouvre le garage du menu). */
  let tutorial: Onboarding | null = null;
  const escBack = menuBack;
  menuBack = () => {
    // Garage du tutoriel (étape avatar) : Retour ferme d'abord une fenêtre ouverte, sinon revient à l'étape précédente.
    if (tutorial?.inGarage() && !document.querySelector('[aria-modal="true"]')) {
      tutorial.garageBack();
      return true;
    }
    return menu.navigate('back') || escBack();
  };
  menu.worldId = scene.source.id;
  // Records KOM rangés par zone (identifiants d'itinéraire communs à plusieurs zones).
  setKomZone(scene.source.id);
  menu.loadedZones = scene.source.zones ?? [scene.source.id];
  menu.openWorld = !!scene.source.open;
  // Carte du planificateur : posée tout de suite (emprise, lieux), puis refaite quand le graphe routier, chargé
  // à la demande pour ne pas retenir le menu, est arrivé.
  const plannerMap = (source: WorldSource): void => {
    const set = () => menu.planner.setOpen(source.open ? { ...source.open, areas: source.areas ?? [source.bounds], ...(source.originL93 ? { originL93: source.originL93 } : {}) } : null);
    set();
    void openGraphReady(source).then((ok) => {
      if (!ok || scene.source !== source) return;
      set();
      menu.refreshMap();
    });
  };
  plannerMap(scene.source);
  // Changement de monde sans recharger la page : données du nouveau monde, paysage refait en arrière-plan.
  menu.onWorld = (id) => {
    settings.world = id;
    settings.routeId = '';
    settings.reverse = false;
    settings.startM = 0;
    saveSettings(settings);
    void (async () => {
      const source = await loadWorldSource(id);
      if (settings.mode === 'open' && !source.open) settings.mode = 'free';
      const pending = worldReady;
      worldReady = null;
      worldDone = false;
      await pending?.catch(() => undefined);
      poster.dispose();
      scene.world.dispose();
      scene.source = source;
      scene.route = await firstRoute(source);
      scene.track = new RouteTrack(scene.route);
      scene.world = new World(scene.engine.scene, source, scene.route, scene.track, scene.q, {
        hour: settings.hour,
        season: settings.season,
        weather: { clouds: settings.clouds, rain: settings.rain, fog: settings.fog, windMs: settings.windMs, windFrom: 4.4 },
      });
      poster = new PosterScene(scene.engine, scene.world, scene.track);
      settings.routeId = scene.route.id;
      saveSettings(settings);
      const url = new URL(location.href);
      url.searchParams.set('world', id);
      url.searchParams.delete('route');
      history.replaceState(null, '', url.toString());
      menu.loadedZones = source.zones ?? [source.id];
      setKomZone(source.id);
      menu.setWorld(source.routes, source.id, !!source.open);
      plannerMap(source);
    })();
  };
  const onExploreKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    stopExplore();
  };
  const startExplore = async () => {
    if (exploring || !inMenu) return;
    await withWorld(getLang() === 'fr' ? 'Chargement de la carte…' : tx('Loading the map…'));
    menuVideo.stop();
    menu.hide();
    exploring = true;
    // Vue de départ : au-dessus du début de l'itinéraire, dans son sens.
    const p0 = scene.track.positionAt(0, 0);
    scene.engine.camera.position.set(p0.x - p0.dirX * 60, p0.y + 40, p0.z - p0.dirZ * 60);
    scene.engine.camera.lookAt(p0.x + p0.dirX * 80, p0.y, p0.z + p0.dirZ * 80);
    exploreT = performance.now();
    const cam = scene.engine.camera;
    cam.fov = cam.aspect > 2.5 ? 55 : 70;
    cam.updateProjectionMatrix();
    explorer.exitHint = getLang() === 'fr' ? '<kbd>Échap</kbd> retour au menu' : tx('<kbd>Esc</kbd> back to menu');
    explorer.enable();
    window.addEventListener('keydown', onExploreKey);
  };
  /** Retour à l'accueil : l'image fixe est recadrée, puis refaite une fois les tuiles du lieu rechargées. */
  const stopExplore = () => {
    if (!exploring) return;
    exploring = false;
    window.removeEventListener('keydown', onExploreKey);
    explorer.disable();
    menu.show(); // → onScene('poster') → vidéo de la saison (ou image 3D si absente)
    void scene.world.preload(focus).then(() => inMenu && !exploring && renderPoster());
  };
  menu.onExplore = () => void startExplore();
  if (import.meta.env.DEV) (window as unknown as { __arMenu: unknown }).__arMenu = { engine: scene.engine, world: scene.world, explorer, startExplore, stopExplore };
  // Nouveau morceau : barre musique du menu à jour, annonce dans le HUD pendant la sortie.
  music.onTrack = (tr) => {
    menu.renderMusic();
    musicCtl.onTrack?.(tr.title);
  };
  // Accueil : seuls la saison et le maillot / vélo changent l'image ; le reste s'applique au départ.
  menu.onSettingsChange = (s) => {
    if (!inMenu) return applyEnv(s);
    if (scene.world.env.state.season !== s.season) scene.world.setSeason(s.season);
    if (menuVideo.playing()) menuVideo.show(s.season);
    if (garage) return showGarage(menu.currentLook());
    if (!worldReady || menuVideo.playing()) return;
    poster.build({ ...s.look, heightCm: s.heightCm });
    poster.setPlayerLook({ ...s.look, heightCm: s.heightCm }, menu.bareHeadPreview);
    poster.place(poster.d);
    renderPoster();
  };
  // Éditeur de visage : le coureur du garage suit les curseurs sans reconstruire la scène.
  menu.onLookLive = (look, bareHead) => {
    if (!inMenu) return;
    if (garage) return showGarage(look, bareHead);
    poster.setPlayerLook({ ...look, heightCm: settings.heightCm }, bareHead);
    renderPoster();
  };
  // Onglets : photo du groupe, ou aperçu du coureur dans le garage (vues et rotation).
  // Garage : aperçu d'un équipement (même verrouillé) sur le coureur, puis retour à la tenue équipée.
  menu.onPreviewLook = (look) => {
    if (inMenu && garage) return showGarage(look ?? settings.look, menu.bareHeadPreview);
    if (!inMenu || !worldReady || menuVideo.playing()) return;
    poster.build({ ...(look ?? settings.look), heightCm: settings.heightCm });
    poster.place(poster.d);
    renderPoster();
  };
  menu.onAtelierPick = (x, y) => {
    const names = atelier.pick(x, y);
    return names ? slotOfPicked(names) : null;
  };
  menu.onAtelier = (st) => {
    if (!inMenu || exploring) return;
    if (st) {
      menuVideo.stop();
      garage = null;
      garageLook = null;
    }
    if (st) whenAtelierReady(() => (atelier.set(st), true));
    else void modelsReady.then(() => atelier.set(st));
  };
  if (import.meta.env.DEV) (window as unknown as { __arAtelier: unknown }).__arAtelier = atelier;
  // Garage : le coureur sur son vélo dans l'atelier, sans paysage ni groupe : s'ouvre sans attendre le monde.
  let garage: { view: GarageView; yaw: number; far?: number; bikeOnly?: boolean; offset?: AtelierState['cameraOffset'] } | null = null;
  // Première ouverture de l'atelier : les modèles se chargent puis la pièce se construit d'un coup, sans rien
  // montrer. Un écran d'attente reste jusqu'à ce que ce soit fait (une seule fois, pas à chaque changement de vue).
  let atelierBuilt = false;
  let atelierWait: HTMLElement | null = null;
  /**
   * Préparation en coulisse de l'atelier (pièce, coureur, shaders) dès le lancement, une fois les modèles
   * prêts : la première ouverture du garage ou de l'étape Avatar du tutoriel est alors immédiate.
   */
  let atelierPrep: Promise<void> | null = null;
  const prepareAtelier = (): Promise<void> =>
    (atelierPrep ??= (async () => {
      const t0 = performance.now();
      await modelsReady;
      const t1 = performance.now();
      // Garage demandé avant la fin : son écran d'attente suit la compilation.
      await atelier.prepare({ ...settings.look, heightCm: settings.heightCm }, (done, total) => {
        if (total > 0) {
          menu.setGarageProgress(done / total);
          bootProgress(60 + 20 * (done / total));
        }
        if (atelierWait && total > 0) setWaitProgress(atelierWait, done / total);
      });
      atelierBuilt = true;
      // L'image de préparation est restée dans la toile : l'accueil 3D (sans vidéo) se redessine.
      if (inMenu && !garage && !exploring && worldDone && !menuVideo.playing()) renderPoster();
      console.info(`[atelier] préparé : modèles ${Math.round(t1 - t0)} ms, pièce et shaders ${Math.round(performance.now() - t1)} ms`);
    })()
      .catch(() => undefined)
      // Garage chargé (ou impossible à charger : le bouton ne doit pas manquer pour autant) : « Rouler » apparaît à l'accueil.
      .then(() => {
        menu.setGarageReady();
        // Photo du coureur pour « Prêt à rouler ? » prise dès l'ouverture du jeu, en cache (ui/startRider.ts) ;
        // refaite à la sortie du garage si la tenue a changé.
        warmRiderPortrait({ renderer: scene.engine.renderer, look: settings.look, environment: scene.engine.scene.environment });
      }));
  const whenAtelierReady = (build: () => boolean): void => {
    // Atelier déjà affiché une fois : tout est prêt, changement immédiat.
    if (atelierBuilt) {
      build();
      return;
    }
    if (!atelierWait) atelierWait = worldOverlay(getLang() === 'fr' ? 'Chargement du garage…' : tx('Loading the garage…'));
    // Attend la fin de la préparation en coulisse (shaders compilés sans bloquer) : l'atelier ne se dessine pas
    // tant qu'elle compile (AtelierHost.tick), il resterait noir. compilePass borne déjà sa durée (45 s).
    void modelsReady
      .then(() => prepareAtelier())
      .then(() => (atelierWait ? new Promise<void>((r) => setTimeout(r, 40)) : undefined)) // laisse l'écran d'attente se peindre
      .then(() => {
        if (build()) atelierBuilt = true;
      })
      .finally(() => {
        atelierWait?.remove();
        atelierWait = null;
      });
  };
  /** Tenue ou vélo affiché (essai d'un équipement verrouillé compris) : la rotation à la souris le conserve. */
  let garageLook: AvatarLook | null = null;
  const showGarage = (look: AvatarLook, bareHead = menu.bareHeadPreview) => {
    if (!garage) return;
    garageLook = look;
    const base = garage.view === '3q' && REAL_V3 ? REAL_ATELIER_ENTRANCE
      : garage.view === '3q' && V3_STYLE ? { cam: [-2.75, 1.3, 0.45], look: [0, 0.78, 0.1], fov: 40 } as const : GARAGE_VIEWS[garage.view];
    // Bêta : vues Vélo, Profil et Face un peu plus reculées (coureur et home trainer entiers).
    const back = V3_STYLE ? ({ bike: 1.65, side: 1.4, front: 1.4 } as Partial<Record<GarageView, number>>)[garage.view] ?? 1 : 1;
    const v = { ...base, cam: [base.cam[0] * back, base.cam[1], base.cam[2] * back] as const };
    const c = Math.cos(garage.yaw);
    const sn = Math.sin(garage.yaw);
    // Recul (tutoriel) : coureur plus petit, pour laisser la place aux sous-titres.
    const k = garage.far ?? 1;
    // Choix du vélo : le vélo seul sur le pied d'atelier (sans coureur), vue d'ensemble tournante.
    if (garage.bikeOnly) {
      const only: AtelierState = { look: { ...look, heightCm: settings.heightCm }, focus: 'overview', rider: false, yaw: garage.yaw, zoom: k, cameraOffset: garage.offset, bareHead: false, v3Picker: V3_RIDERS };
      whenAtelierReady(() => !!garage && (atelier.set(only), true));
      return;
    }
    const st: AtelierState = {
      look: { ...look, heightCm: settings.heightCm },
      focus: 'overview',
      rider: true,
      trainer: menu.currentTrainer(),
      yaw: 0,
      cameraOffset: garage.offset,
      bareHead,
      v3Picker: V3_RIDERS,
      view: { cam: [0, 0, 0], look: [v.look[0], v.look[1] - (k - 1) * 0.35, v.look[2]], fov: v.fov },
    };
    // La caméra reste dans la pièce (murs à x = −3,2 / 3,4 et z = −3 / 3,4) : elle recule moins et l'angle de champ
    // s'élargit pour garder le même cadrage.
    const cam: [number, number, number] = [(v.cam[0] * c + v.cam[2] * sn) * k, v.cam[1] + (k - 1) * 0.3, (-v.cam[0] * sn + v.cam[2] * c) * k];
    const room = (val: number, neg: number, pos: number) => (val < 0 ? neg / -val : pos / val);
    const fit = Math.min(1, room(cam[0], 2.8, 3.2), room(cam[2], 2.6, 3.2));
    st.view = { cam: [cam[0] * fit, cam[1], cam[2] * fit], look: st.view!.look, fov: fit < 1 ? (2 * Math.atan(Math.tan((v.fov * Math.PI) / 360) / fit) * 180) / Math.PI : v.fov };
    const opened = performance.now();
    whenAtelierReady(() => {
      if (!garage) return false;
      atelier.set(st);
      const prepared = performance.now() - opened;
      // Mise en page du panneau, forcée ici pour la distinguer de la première image : si le panneau a déjà été
      // mis en page (préparation), cette lecture ne coûte presque rien.
      document.querySelector('[data-v3-garage]')?.getBoundingClientRect();
      const laid = performance.now() - opened;
      // Mesure visible aussi en production avec ?timings=1 (les autres sondes DEV restent masquées).
      if (import.meta.env.DEV || new URLSearchParams(location.search).has('timings')) {
        requestAnimationFrame(() => {
          console.info(`[garage] ouverture : préparation ${Math.round(prepared)} ms, mise en page`
            + ` ${Math.round(laid - prepared)} ms, première image ${Math.round(performance.now() - opened)} ms`);
        });
      }
      return true;
    });
  };
  menu.onV3Garage = (body, top) => atelier.setV3Container(body, top);
  menu.onV3Reveal = (id) => atelier.revealV3(id);
  menu.onV3Pick = (x, y) => atelier.pickV3(x, y);
  menu.onScene = (view, yaw, bikeOnly, zoom, offset) => {
    if (!inMenu || exploring) return;
    if (view !== 'poster') {
      menuVideo.stop();
      garage = { view, yaw, far: zoom, bikeOnly, offset };
      return showGarage(garageLook ?? menu.currentLook());
    }
    // Sortie du garage : photo du coureur pour « Prêt à rouler ? » prise tout de suite, en cache (ui/startRider.ts).
    if (garage) warmRiderPortrait({ renderer: scene.engine.renderer, look: settings.look, environment: scene.engine.scene.environment });
    garage = null;
    garageLook = null;
    atelier.set(null);
    // Accueil : la vidéo de la saison (attend le paysage si l'image 3D sert).
    if (menuVideo.show(settings.season)) return;
    menuVideo.stop();
    poster.setView('poster', yaw);
    // Écran d'attente tant que le paysage n'est pas prêt : `worldReady` est une promesse déjà « vraie » pendant qu'elle court.
    if (worldDone) return renderPoster();
    void withWorld(getLang() === 'fr' ? 'Chargement de l’accueil…' : tx('Loading the home screen…')).then(() => {
      if (!inMenu || exploring || garage) return;
      poster.setView('poster', yaw);
      renderPoster();
    });
  };
  menu.onTutorial = () => {
    void prepareAtelier();
    // Tutoriel terminé ou passé : retour à l'accueil, sans lancer de sortie.
    const preview = {
      show: (look: AvatarLook, bareHead = true) => {
        if (!inMenu) return;
        menuVideo.stop();
        garage = { view: '3q', yaw: 0, far: 1.45 };
        // Tête nue (teint et cheveux visibles), sauf quand on vient de choisir un casque.
        showGarage(look, bareHead);
      },
      hide: () => {
        garage = null;
        atelier.set(null);
      },
    };
    // Étape avatar : le vrai garage du menu (mêmes choix), le tutoriel pose son bandeau « Retour / Suivant » dessus.
    const tutoGarage = {
      open: () => menu.show('garage'),
      close: () => {
        menu.hide();
        preview.hide();
      },
    };
    // Fin du tutoriel : directement le menu (onglet Rouler), sans repasser par la page d'accueil et son bouton.
    tutorial = new Onboarding(ui, settings, devices.panel, () => ((tutorial = null), menu.show('ride')), preview, tutoGarage);
    tutorial.start();
  };
  // Tout ce qui se télécharge ou se compile pour l'accueil et le garage se fait ici, sous l'écran de chargement :
  // une fois le menu (et sa vidéo) affiché, « Rouler » est utilisable tout de suite.
  if (!autostart) {
    bootStep(50, BOOT('avatars'));
    await modelsReady.catch(() => undefined);
    // Garage (corps V3, pièce, compilation des shaders) : préparé ici, sous l'écran de chargement. Lancé
    // derrière l'accueil, il prenait le GPU pendant la boucle de saison, qui saccadait.
    bootStep(60, BOOT('garage'));
    await prepareAtelier();
  }
  // Île de Robert : installée en tâche de fond une fois le menu affiché (application de bureau).
  void installBackgroundZones();
  // Historique local (SQLite dans l'appli de bureau) : ouverture et import des anciennes données.
  void rideHistory.ready(settings.ftpWatts).catch((e) => console.warn('Historique indisponible', e));
  if (autostart) {
    bootDone();
    // Départ relancé par le jeu (nouvelle sortie, qualité changée) : écran des capteurs pendant la préparation.
    // Départ automatique d'un outil ou d'un banc (?autostart seul) : pas d'écran.
    const overlay = takeStartCheckNext() ? rideOverlay() : undefined;
    const savedRace = sessionStorage.getItem(RACE_START_KEY);
    sessionStorage.removeItem(RACE_START_KEY);
    const extras: RideStartExtras = savedRace ? JSON.parse(savedRace) : {};
    if (onlineRace(settings) && !extras.raceEquipment) extras.raceEquipment = await chooseRaceEquipment(settings) ?? undefined;
    if (onlineRace(settings) && !extras.raceEquipment) {
      sessionStorage.setItem(AFTER_RIDE_KEY, '1');
      const url = new URL(location.href);
      url.searchParams.delete('autostart');
      location.replace(url);
      return;
    }
    if (overlay) beginStartCheck(overlay, settings, extras, scene.engine, true);
    await withWorld(getLang() === 'fr' ? 'Préparation de la sortie…' : tx('Preparing the ride…'));
    void startRide(scene, settings, devices.source(), extras, overlay);
  } else {
    // L'atelier est déjà préparé (écran de chargement) ; aucune zone : l'accueil est une vidéo,
    // le paysage se prépare au clic sur « Rouler ».
    // Compte : session existante, sinon écran de connexion (sauf choix « sans compte »).
    let me: Me | null = await startupLogin(settings, session);
    if (me) applyProfile(me, settings);
    const afterLogin = () => {
      // Historique : synchronisé avec le compte connecté.
      rideHistory.setAccount(me?.id ?? null);
      menu.account = me ? { name: me.profile.displayName, level: me.progression.level, ...(me.atelier ? { credits: me.atelier.credits } : {}) } : null;
      // Retour de la liaison Strava : on revient sur la rubrique des Réglages qui l'affiche.
      const fromStrava = new URLSearchParams(location.search).has('strava');
      const stravaTab = fromStrava ? stravaReturnTab() : null;
      if (stravaTab === 'settings') menu.openSettingsSection('lang');
      // Toujours l'accueil d'abord : son bouton « Rouler » (visible une fois le garage chargé) donne le premier geste qui
      // autorise le son, puis ouvre le tutoriel au premier lancement (menu.onHomeRide) ou l'onglet Rouler.
      const afterRide = sessionStorage.getItem(AFTER_RIDE_KEY) !== null;
      sessionStorage.removeItem(AFTER_RIDE_KEY);
      menu.show(stravaTab ?? (afterRide ? 'ride' : 'home'));
      // Changement de style pendant le tutoriel : la page s'est rechargée, le tutoriel reprend à l'étape suivante sans
      // repasser par l'accueil (avant le 29/11/2026, il fallait recliquer sur « Rouler » : il semblait coupé).
      if (Onboarding.resuming()) {
        menu.hide();
        menu.onTutorial?.();
      }
      // Sortie interrompue (onglet fermé, plantage) : proposée une fois le menu affiché (invité : rien n'est gardé).
      if (!settings.guest) void offerRideRecovery(defaultDraftStore(), { save: (d) => saveRecoveredRide(d), fit: (d) => downloadRecoveredFit(d) });
    };
    menu.onHomeRide = () => {
      if (!Onboarding.needed()) return false;
      menu.hide();
      menu.onTutorial?.();
      return true;
    };
    menu.onLogin = () =>
      void showLogin(ui, settings, (m) => {
        me = m;
        afterLogin();
      });
    menu.onLogout = async () => {
      await logout();
      me = null;
      localStorage.removeItem('ar.skipLogin');
      afterLogin();
    };
    // Profil envoyé au compte une fois les réglages stabilisés (1,5 s sans changement).
    let pushTimer: ReturnType<typeof setTimeout> | undefined;
    // FTP changée à la main : notée dans l'historique des FTP une fois la valeur stable.
    let ftpTimer: ReturnType<typeof setTimeout> | undefined;
    menu.onSettingsSaved = (st) => {
      clearTimeout(ftpTimer);
      ftpTimer = setTimeout(() => void rideHistory.addFtp(st.ftpWatts, 'manual'), 2000);
      if (!me) return;
      clearTimeout(pushTimer);
      pushTimer = setTimeout(() => void pushProfile(st, me?.progression.level), 1500);
    };
    afterLogin();
    bootDone();
  }
}

/** Matériel du poste, repris par la salle d'attente des courses (posé au démarrage). */
let devicePanel: DevicePanel | null = null;
/** Une sortie est lancée : les boutons du cintre reviennent aux vitesses et à la pause. */
let rideActive = false;
/**
 * Écran de départ (capteurs en gros blocs) ouvert au clic sur « Rouler », par-dessus l'écran d'attente : le
 * chargement continue derrière, et `startRide` attend sa validation avant de lancer l'intro.
 */
let startCheck: StartCheckHandle | null = null;

/** Ouvre l'écran de départ si ce départ s'y prête (ni outil, ni invité, ni salle déjà partie, ni « ne plus afficher »). */
/** Le prochain départ automatique vient d'un rechargement voulu par le jeu : l'écran des capteurs y a sa place. */
const START_CHECK_NEXT = 'ar.startCheckNext';
function markStartCheckNext(): void {
  try {
    sessionStorage.setItem(START_CHECK_NEXT, '1');
  } catch {
    // Stockage interdit : départ sans l'écran, comme avant.
  }
}
function takeStartCheckNext(): boolean {
  try {
    const on = sessionStorage.getItem(START_CHECK_NEXT) === '1';
    sessionStorage.removeItem(START_CHECK_NEXT);
    return on;
  } catch {
    return false;
  }
}

function beginStartCheck(overlay: HTMLElement, s: Settings, extras: { inviteCode?: string; tutorial?: boolean; publicRoom?: boolean; nearFriend?: string }, engine: Engine, relaunched = false): void {
  startCheck?.close();
  startCheck = null;
  const panel = devicePanel;
  const q = new URLSearchParams(location.search);
  if (!panel || !startCheckWanted({ autostart: q.has('autostart') && !relaunched, nointro: q.has('nointro'), guest: !!s.guest, tutorial: !!extras.tutorial, joining: !!(extras.publicRoom || extras.nearFriend) })) return;
  const model = startCheckModel({ devices: panel.list() as CheckDevice[], live: panel.live?.(), simulatorOn: panel.simulatorOn(), loaded: true });
  if (skipStartCheck(model, startCheckSkipPref())) return;
  startCheck = openStartCheck(document.body, {
    panel,
    fr: getLang() === 'fr',
    loading: overlay,
    // La sortie n'a pas commencé : le menu revient par un rechargement, comme en fin de sortie.
    onLeave: () => {
      const url = new URL(location.href);
      url.searchParams.delete('autostart');
      location.href = url.toString();
    },
    // Le coureur du joueur, debout mains sur les hanches, à gauche des blocs (photographié une fois, voir startRider.ts).
    portrait: (closed: () => boolean) => riderPortrait({ renderer: engine.renderer, look: s.look, environment: engine.scene.environment, cancelled: closed }),
    // Échauffement avant la sortie (game/warmup.ts) : sorties libres et monde ouvert seulement.
    ...(warmupEligible(s.mode, !!(extras.publicRoom || extras.nearFriend)) ? { warmup: { minutes: warmupPref(), choices: WARMUP_CHOICES, onChange: setWarmupPref } } : {}),
  });
}

function collisionVersionMessage(reason = COLLISION_VERSION_ERROR): string {
  if (reason === COLLISION_PILOT_ERROR) return getLang() === 'fr' ? reason : tx('This room requires experimental collisions on the pilot route.');
  if (reason === COLLISION_PILOT_DISABLED) return getLang() === 'fr' ? reason : tx('Experimental collisions are disabled on this server.');
  return getLang() === 'fr' ? COLLISION_VERSION_ERROR : tx('Obstacle data is missing or incompatible. Update the game and the map.');
}

/** Contre-la-montre balisés des mondes Poly (identifiant en « chrono- ») : en course, toujours en chrono (sauf format tour). */
const TT_ROUTES = { has: (id: string) => id.startsWith('chrono-') };

/** Sortie jouée en contre-la-montre (format chrono ou étape chrono du tour, en local contre des IA, comme `timeTrial`). */
function isTtRide(s: Settings, aiMax: number, publicRoom: boolean, worldId: string, routeId: string): boolean {
  if (s.mode !== 'race' || publicRoom) return false;
  if (s.raceFormat !== 'tour') return (s.raceFormat === 'tt' || TT_ROUTES.has(routeId)) && Math.min(s.aiRiders, aiMax) > 0;
  const tour = tourToRide(s, worldId, routeId);
  return !!tour && nextStage(tour)?.kind === 'tt';
}

/** Tour de la zone, si le parcours lancé est bien son étape à courir (sinon, une course ordinaire). */
function tourToRide(s: Settings, worldId: string, routeId: string): Tour | null {
  if (s.mode !== 'race' || s.raceFormat !== 'tour') return null;
  const tour = loadTour(worldId);
  return tour && nextStage(tour)?.routeId === routeId ? tour : null;
}

async function startRide(scene: Scene3D, s: Settings, input: InputSource, extras: RideStartExtras, overlay?: HTMLElement): Promise<void> {
  const { engine, world, source } = scene;
  rideActive = true;
  // Écran gardé allumé pendant la sortie (rendu à Windows au retour au menu, qui recharge la page).
  keepAwake(true);
  // Le monde ouvert attend le graphe pour construire son itinéraire, la sortie sur tracé fixe peut déjà partir.
  const graphReady = openGraphReady(source);
  const graphOk = s.mode === 'open' && await graphReady;
  if (s.mode === 'open' && !graphOk) s.mode = 'free';
  // Monde ouvert : chemin construit au fil des carrefours (le même RouteTrack s'allonge).
  const nav =
    s.mode === 'open' && source.open && graphOk
      ? new OpenNavigator(
          source.open.graph,
          // Départ ailleurs qu'au point par défaut : choisi sur la carte du menu, ou ?x=…&z=… (repère monde, m).
          extras.openStart ?? (new URLSearchParams(location.search).has('x') ? { x: Number(new URLSearchParams(location.search).get('x')), z: Number(new URLSearchParams(location.search).get('z') ?? 0) } : source.open.start),
          getLang() === 'fr' ? `Monde ouvert — ${source.name}` : tx`Open world — ${source.name}`,
        )
      : null;
  const track = nav ? nav.track : scene.track;
  // Nom affiché et enregistré du parcours : dans la langue des menus.
  if (!nav && getLang() !== 'fr') Object.assign(track, { route: { ...track.route, name: routeTitle(track.route) } });
  // Monde ouvert : les abords (style jeu vidéo) suivent le tracé du navigateur.
  if (nav) world.setTrack(track);
  // Itinéraire fixe : petit panneau quand l'itinéraire tourne à un carrefour (pas dans les simples virages).
  const turnWarnings = nav
    ? null
    : new TurnWarnings(track, (x, z) => {
        if (!world.terrain.getTile(...world.terrain.tileCoord(x, z))) return null;
        const seen = new Set<string>();
        const roads = [];
        for (const [dx, dz] of [[0, 0], [-10, -10], [10, -10], [-10, 10], [10, 10]] as const) {
          const c = world.terrain.tileCoord(x + dx, z + dz);
          const k = c.join('_');
          if (seen.has(k)) continue;
          seen.add(k);
          const t = world.terrain.getTile(...c);
          if (t) roads.push(...t.features.roads);
        }
        return roads;
      });
  // Défi KOM : départ lancé avant le pied de la montée choisie, fantôme du record.
  const komSeg = s.mode === 'challenge' && !nav ? (track.route.segments.find((g) => g.kind === 'kom' && g.id === s.challengeSeg) ?? track.route.segments.find((g) => g.kind === 'kom')) : undefined;
  const challenge = komSeg ? new KomChallenge(engine.scene, track, komSeg, { ...s.look, heightCm: s.heightCm }) : null;
  let challengeResult: ChallengeResult | null = null;
  // L'accueil n'a préparé que le lieu de l'affiche : le paysage autour du départ doit être là avant le
  // premier rendu, sinon le HUD s'affiche sur un ciel vide. L'écran d'attente reste jusqu'à la première image :
  // c'est elle qui compile la chaîne de rendu complète (ombres, post-traitement) et fige le navigateur un moment.
  const startOverlay = overlay ?? rideOverlay();
  {
    const d0 = challenge?.startD ?? (nav ? 0 : Number(new URLSearchParams(location.search).get('d') ?? 0));
    const p0 = track.positionAt(d0, 1.2);
    performance.mark('ar:départ : tuiles');
    await world.preload(new THREE.Vector3(p0.x, p0.y, p0.z), (d, t) => t > 0 && tileStage(startOverlay, 0.55, 0.85)(d, t));
  }
  ui.innerHTML = '';
  // Le vélo roulé dépend de l'équipement porté au garage et des pièces de l'atelier (masse, traînée, pneus, roues).
  // Style V3 : vélo roulé calculé au garage V3 d'après le vélo et les accessoires portés (poids, traînée, pneus).
  const progress = loadProgress();
  const selected = extras.raceEquipment;
  const equipment = selected?.v3 ?? (V3_RIDERS ? readV3Equipment() : undefined);
  const equipped = { ...(selected?.equipped ?? progress.equipped) };
  const classic = tunedBike({ ...progress, equipped });
  const v3Setup = equipment ? await Promise.all([getV3Catalog(), getV3Gear()])
    .then(([catalog, gear]) => v3BikeEffect(equipment, catalog.bikes, gear, catalog.wheels).setup)
    .catch(() => selected ? undefined : readV3BikeSetup()) : undefined;
  const wheelTune = REAL_V3 ? realWheelTune(equipment?.wheels, v3Setup?.tyre) : undefined;
  if (equipment) {
    if (wheelTune) equipped.wheelset = wheelTune;
    else delete equipped.wheelset;
  }
  const tune = equippedTune({ ...progress, equipped });
  const bike = v3Setup ? tunedBikeSetup(v3Setup, tune.filter(id => id !== wheelTune)).bike : classic;
  const profile: RiderProfile = { id: 'local', displayName: s.name, massKg: s.massKg, heightCm: s.heightCm, ftpWatts: s.ftpWatts, bike };
  const params = new URLSearchParams(location.search);
  let startD = nav ? 0 : challenge ? challenge.startD : Number(params.get('d') ?? 0);
  const ride = new RideSession({
    profile,
    standWatts: s.standWatts,
    track,
    trainerDifficulty: s.trainerDifficulty,
    drivetrain: s.drivetrain,
    cassetteSpeeds: s.cassetteSpeeds,
    startDistM: startD,
    wind: { ms: s.windMs, from: 4.4 },
    inertiaFactor: s.inertia,
  });
  // Modèle du vélo (route, gravel, VTT) : celui du vélo équipé.
  // Tour à étapes : maillots distinctifs gagnés aux étapes précédentes (le mien, et ceux des IA plus bas).
  const tourBefore = extras.publicRoom || nav ? null : tourToRide(s, source.id, track.route.id);
  const tourJerseys = tourBefore ? tourLeaders(tourBefore) : {};
  // Réglages de la course : ceux du tour (coureurs, niveau, tours de boucle de l'étape), sinon ceux du menu.
  let raceLaps = tourBefore ? (nextStage(tourBefore)?.laps ?? 1) : raceLapsFor(s, track.route.id);
  /** Vélodrome : épreuve, chrono, poursuite ou exercice choisi (game/trackGame.ts), joué en local. */
  const trackPlay = !tourBefore && !extras.publicRoom && !nav && s.mode === 'race' && s.raceSolo && (s.raceFormat ?? 'road') === 'road' && isTrackRoute(track.route.id) && isTrackPlay(s.trackEvent) ? s.trackEvent : null;
  /** Épreuve contre le groupe des IA (game/trackEvent.ts) ; les autres jeux de piste placent eux-mêmes leurs coureurs. */
  const trackKind = isTrackEventKind(trackPlay) ? trackPlay : null;
  /** Tours aidés (derny, file, relais lancé à la main) : ni record de tour ni classement. */
  const aidedLaps = trackPlay === 'madison' || trackPlay === 'teampursuit' || trackPlay === 'drillderny' || trackPlay === 'drillrelay';
  const raceAiLevel = tourBefore?.aiLevel ?? s.aiLevel ?? 1;
  const myLead = tourJerseys.me;
  // Couvre-chef et vélo selon la sortie (game/headgear.ts) : casque toujours ; en course, casque obligatoire ; en
  // contre-la-montre (format chrono ou étape chrono du tour, joué contre les IA comme `timeTrial`), casque et vélo de
  // chrono pour tous.
  const ttStage = !onlineRace(s, extras.publicRoom) && isTtRide(s, engine.quality.aiRidersMax, !!extras.publicRoom, source.id, track.route.id);
  /** « Partir comme ça » : le joueur roule le chrono avec son matériel (casque obligatoire, comme en course). */
  const ttKeep = takeTtKeep() && ttStage;
  const gearKind: GearKind = s.mode === 'race' ? (ttStage ? 'tt' : 'race') : 'ride';
  const myGear: GearKind = ttKeep ? 'race' : gearKind;
  const riderLook = withHeadgear({ ...(selected?.look ?? s.look), tune, ...(myLead ? { jersey: LEADER_COLORS[myLead][0], jerseyAccent: LEADER_COLORS[myLead][1] } : {}), heightCm: s.heightCm, bikeType: profile.bike.tyre ?? 'road' }, myGear, 1, { keepCap: true, bikeIndex: 0 });
  const avatar = createAvatar(riderLook);
  avatar.setFootDown?.(true);
  engine.scene.add(avatar.root);
  const v3 = V3_RIDERS && avatar instanceof GltfRiderAvatar ? new V3Visual(hiddenV3Mount(avatar, REAL_V3), () => {}, (error) => console.warn(error), REAL_V3) : undefined;
  if (v3 && equipment) {
    const eq = REAL_V3 && ttStage && !ttKeep ? { ...equipment, bike: v3BikeFor('tt'), wheels: undefined } : equipment;
    const dressed = myLead ? { ...eq, kit: { ...eq.kit, CYCLING_JERSEY: { id: LEADER_V3_JERSEY[myLead], color: 0 } } } : eq;
    v3.set(riderLook, v3WithHeadgear(dressed, myGear, 1, { keepCap: true, bikeIndex: 0 }));
  }
  // Équipement V3 de cette sortie gardé pour les sorties sans connexion.
  if (v3) syncV3Offline(riderLook);
  // Phare avant (la nuit) : projecteur fixé au vélo, sans ombre portée (coût).
  // Faisceau route (headlightBeam.ts) : large et plat, coupure nette en haut, plus fort au loin qu'au pied du vélo
  // (le projecteur nu dessinait un rond devant la roue et éclairait le dos des coureurs et le feuillage).
  // Cône de ±24° (il était de ±34° : trop large et trop haut), axe sur le sol à 25 m, décroissance douce (0,8) pour
  // que la lumière porte au loin au lieu de faire une flaque autour de la roue.
  const headlight = new THREE.SpotLight(0xfff1d6, 0, 55, 0.42, 0.25, 0.8);
  headlight.map = headlightBeamTexture();
  headlight.position.set(0, 1.0, 0.6);
  headlight.target.position.set(0, 0, 25);
  avatar.root.add(headlight, headlight.target);
  // De jour, le phare et les lumières des lampadaires coûtaient à chaque pixel éclairé même éteints : masqués au départ
  // quand la nuit ne peut pas tomber pendant la sortie (voir NightLights), décidé juste avant la compilation du départ.
  const nightLights = new NightLights([headlight, world.network.lampLights.group]);
  // Séance structurée : fichier .zwo/.erg/.mrc ou test FTP (rampe) ; pas d'IA pendant une séance.
  let workout: WorkoutController | null = null;
  try {
    if (s.mode === 'workout' && extras.workoutFile) workout = new WorkoutController('file', s.ftpWatts, extras.workoutFile, undefined, s.workoutIntensity);
    else if (s.mode === 'workout' && s.workoutPreset) workout = new WorkoutController('library', s.ftpWatts, undefined, s.workoutPreset, s.workoutIntensity);
    else if (s.mode === 'ftpTest') workout = new WorkoutController(params.get('ftptest') === '20' ? 'ftp20' : ftpTestProtocolOf(s.ftpTestProtocol), s.ftpWatts);
  } catch (e) {
    console.warn('Séance illisible', e);
  }
  // Échauffement (game/warmup.ts) : préparé au premier instant où la sortie roule, avec la durée choisie sur
  // « Prêt à rouler ? » ; pendant ce temps le trainer est en ERG, puis la route reprend la main.
  let warmup: WorkoutController | null = null;
  let warmupPending = !workout && warmupEligible(s.mode, !!(extras.publicRoom || extras.nearFriend));
  let warmupT0 = 0;
  let warmupZone: WarmupZone | null = null;
  /** Entrée pendant l'échauffement : départ tout de suite. */
  let warmupSkip = false;
  const onWarmupKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && warmup && !ride.paused) warmupSkip = true;
  };
  const endWarmup = () => {
    warmup = null;
    warmupSkip = false;
    // Heure de départ recalée maintenant : le FIT et Strava commencent au vrai départ, pas à l'échauffement.
    ride.leaveWarmup();
    ride.ergTarget = null;
    hud.setWorkout(null);
    window.removeEventListener('keydown', onWarmupKey);
    hud.toast(getLang() === 'fr' ? 'Échauffé ! Départ, la route reprend la main.' : tx('Warmed up! Off you go, the road takes over.'));
  };
  // Sortie de groupe / course : le serveur fait rouler tout le monde (IA comprises).
  // Heure et météo de la sortie : réglages du coureur ; en groupe, celles de l'hôte (partagées).
  // ?hour=<h> (essais, captures) l'emporte sur l'heure réglée, sans être enregistré dans les réglages.
  const hourParam = Number(params.get('hour') ?? NaN);
  // Parcours de nuit des mondes Poly (identifiant en « -de-nuit », comme la montée du Phare) : toujours à 23 h.
  const startHour = Number.isFinite(hourParam) ? hourParam : track.route.id.endsWith('-de-nuit') ? 23 : s.hour;
  const season = rideSeason(params, s.season);
  if (world.env.state.season !== season) world.setSeason(season);
  const myWeather: RideWeather = { hour: startHour, clouds: s.clouds, rain: s.rain, fog: s.fog, windMs: s.windMs, evolving: s.weatherEvolves, seed: weatherSeed(`${Date.now()}`) };
  // Météo réelle du jour au départ, à l'heure choisie (Open-Meteo) ; sans réseau : conditions réglées.
  if (s.realWeather && source.originL93) {
    const p0 = track.positionAt(startD, 0);
    const l93 = source.originL93;
    const { lat, lon, city } = weatherPoint(l93, () => worldToWgs84(p0.x, p0.z, l93), s.city);
    const real = await fetchRealWeather(lat, lon, startHour);
    const L = getLang() === 'fr';
    if (real) Object.assign(myWeather, real, { evolving: false });
    setTimeout(
      () =>
        hud.toast(
          real
            ? L
              ? `Météo du jour${city ? ` à ${city}` : ''} : nuages ${Math.round(real.clouds * 100)} %, vent ${Math.round(real.windMs * 3.6)} km/h`
              : tx`Today's weather${city ? tx` in ${city}` : ''}: clouds ${Math.round(real.clouds * 100)} %, wind ${Math.round(real.windMs * 3.6)} km/h`
            : L
              ? 'Météo réelle indisponible : conditions réglées'
              : tx('Real weather unavailable: custom conditions'),
        ),
      700,
    );
  }
  let rideWeather = myWeather;
  let weatherOverridden = false;
  let mp: Multiplayer | null = null;
  let voice: VoiceChat | null = null;
  /** Micro de l'appli compagnon : téléphone relié à la voix de la sortie (`linked`), micro ouvert (`on`). */
  const phoneMic = { linked: false, on: false };
  const wantsCollisionPilot = params.get('collisionPilot') !== '0' && source.id === COLLISION_PILOT_WORLD && !source.zones && track.route.id === COLLISION_PILOT_ROUTE && !extras.publicRoom;
  let collisionData: Awaited<ReturnType<typeof loadRideCollisionData>>;
  let collisionSpawn: Awaited<ReturnType<Multiplayer['initialCollisionPose']>>;
  // Messages de connexion : affichés une fois l’écran « Préparation de la sortie… » retiré (sinon perdus dessous).
  const afterStart: string[] = [];
  // Contre-la-montre et tour à étapes : joués en local contre les IA du jeu (classements, départs décalés et sauvegarde
  // du tour n'existent pas dans les salles du serveur).
  const localRaceFormat = s.mode === 'race' && !onlineRace(s, extras.publicRoom) && !extras.publicRoom;
  const networkEquipment = {
    equipped: Object.fromEntries(Object.entries(equipped).filter((entry): entry is [string, string] => entry[0] !== 'trainer' && typeof entry[1] === 'string')),
    v3Equipment: equipment ? { ...equipment, style: REAL_V3 ? 'real' as const : 'beta' as const } : undefined,
  };
  if ((s.mode === 'group' || s.mode === 'race' || extras.publicRoom) && !localRaceFormat) {
    // Profil (avatar) envoyé au compte juste avant l'entrée : les autres te voient comme tu te vois.
    try {
      collisionData = await loadRideCollisionData(source.id, track.route);
      mp = new Multiplayer(engine.scene, track, s.name, () => pushProfile(s), collisionData?.fingerprint, wantsCollisionPilot);
      mp.gearKind = gearKind;
      // Monde ouvert : salle publique de la zone (celle des amis d'abord), sans code ni hôte.
      if (extras.publicRoom) {
        // Premier arrivé : son heure et sa météo ouvrent la salle, figées (sans évolution) pour tous ceux qui suivent.
        await mp.connectPublic(track.route.id, s.name, extras.nearFriend, { ...myWeather, evolving: false }, networkEquipment);
        if (mp.weather) rideWeather = mp.weather;
        const L = getLang() === 'fr';
        const here = mp.friendsHere.join(', ');
        setTimeout(() => hud.toast(here ? (L ? `Tes amis sont là : ${here}` : tx`Your friends are here: ${here}`) : L ? 'Monde ouvert : tu roules avec les coureurs connectés' : tx('Open world: you are riding with the riders online')), 600);
      } else {
      // Vélodrome : poursuite en direct (salle de course sans aspiration ni IA, 3 ou 4 km).
      const livePursuitLaps = s.mode === 'race' && isTrackRoute(track.route.id) && isPursuitKind(s.trackEvent) ? Math.round((s.trackEvent === 'pursuit3' ? 3000 : 4000) / track.length) : 0;
      const code = await mp.connect({ worldId: source.id, ...(extras.inviteCode ? { inviteCode: extras.inviteCode } : {}), mode: s.mode, guest: s.guest, aiRiders: livePursuitLaps ? 0 : s.aiRiders, aiLevel: s.aiLevel, ...(livePursuitLaps ? { draftingStrength: 0 } : {}), ...(s.groupTargetKmh ? { targetKmh: s.groupTargetKmh } : {}), laps: livePursuitLaps || raceLapsFor(s, track.route.id), trainerDifficulty: s.trainerDifficulty, name: s.name, weather: myWeather, ...networkEquipment, ...(s.equalEquipment !== undefined ? { equalEquipment: s.equalEquipment } : {}) });
      // Lien direct à envoyer (idée Tour du Pain) : copié dans le presse-papiers quand le navigateur le permet.
      const rideUrl = inDesktop ? rideShareUrl(code, `${DOWNLOADS_HOST}/`) : rideShareUrl(code);
      const copied = await navigator.clipboard?.writeText(rideUrl).then(() => true, () => false) ?? false;
      setTimeout(() => hud.toast(getLang() === 'fr' ? `Code d’invitation : ${code} · lien${copied ? ' copié' : ''} : ${rideUrl}` : tx`Invite code: ${code} · link${copied ? tx(' copied') : ''}: ${rideUrl}`), 500);
      if (mp.weather) rideWeather = mp.weather;
      // « Partir et inviter » depuis l'onglet Amis : invitations envoyées une fois la salle créée.
      if (extras.inviteFriends?.length) {
        void sendRideInvites(mp.net.roomId, extras.inviteFriends).then((n) => n && setTimeout(() => hud.toast(getLang() === 'fr' ? `Invitation envoyée à ${n} ami${n > 1 ? 's' : ''}` : tx`Invite sent to ${n} friend${n > 1 ? 's' : ''}`), 2500));
      }
      }
      // En salle le serveur fait foi : la prédiction locale prend ses conditions (voir RideSession.serverPhysics).
      ride.serverPhysics = true;
      const roomBike = mp.net.welcome?.bike ?? (mp.equalized ? EQUALIZED_BIKE : undefined);
      if (roomBike) {
        profile.bike = roomBike;
        const base = paramsFromBike(s.massKg, roomBike);
        Object.assign(ride.params, { ...base, inertiaFactor: ride.params.inertiaFactor });
        ride.setServerBike(base);
      }
      if (mp.net.welcome?.collisionPilot) {
        collisionSpawn = await mp.initialCollisionPose();
        if (!collisionSpawn) throw new Error('Pose de départ du serveur indisponible');
        if (Math.abs(collisionSpawn.distM - startD) > 80) {
          const p = track.positionAt(collisionSpawn.distM, collisionSpawn.lateral);
          await world.preload(new THREE.Vector3(p.x, p.y, p.z));
          collisionSpawn = await mp.initialCollisionPose() ?? collisionSpawn;
        }
        startD = collisionSpawn.distM;
      }
    } catch (e) {
      console.warn(extras.publicRoom ? 'Monde ouvert indisponible, sortie solo' : 'Serveur injoignable, sortie solo', e);
      const L = getLang() === 'fr';
      const reason = String((e as Error).message ?? e);
      const login = /Connexion requise|401/.test(reason);
      // Rejoindre un ami impossible (il est parti, sa salle est pleine) : le message du serveur.
      const friendMsg = reason === COLLISION_VERSION_ERROR || reason === COLLISION_PILOT_ERROR || reason === COLLISION_PILOT_DISABLED
        ? collisionVersionMessage(reason) : extras.nearFriend && !login ? reason : '';
      afterStart.push(friendMsg ? `${friendMsg.replace(/\.$/, '')}${L ? ' : sortie solo' : tx(': solo ride')}` : login ? (L ? 'Connecte-toi pour rouler en monde ouvert : sortie solo' : tx('Sign in to ride in the open world: solo ride')) : L ? 'Serveur injoignable : sortie solo' : tx('Server unreachable: solo ride'));
      if (mp?.net.welcome?.collisionPilot) await mp.net.leave();
      mp = null;
    }
  }
  if (wantsCollisionPilot && !mp && !collisionData) {
    try {
      collisionData = await loadRideCollisionData(source.id, track.route);
    } catch {
      afterStart.push(collisionVersionMessage());
    }
  }
  const aiBounds = { left: 0, right: 0 };
  const pilotCollision = wantsCollisionPilot && collisionData && (!mp || mp.net.welcome?.collisionPilot)
    ? createPilotBuildingCollision(collisionData.data.obstacles) : undefined;
  if (pilotCollision) {
    ride.enableBuildingCollisions(pilotCollision, collisionSpawn);
    mp?.enableBuildingCollisions(pilotCollision);
  }
  // Poids envoyé au trainer FE-C (Neo…) : celui du vélo réellement roulé, égalisé ou non en multijoueur.
  input.setRiderWeights?.(s.massKg, ride.params.massKg - s.massKg);
  // Équipiers IA : en sortie libre, le nombre choisi dans Réglages › Sortie (0 par défaut, chaque IA coûte des images par
  // seconde) ; en repli d'une sortie de groupe / course (serveur injoignable), celui de la sortie. Séance, test FTP, défi,
  // monde ouvert et multijoueur : pas d'IA locale.
  const wantedAi = s.mode === 'free' ? (s.soloAiRiders ?? 0) : isOwnField(trackPlay) ? 0 : trackKind === 'keirin' ? KEIRIN_RIDERS - 1 : trackKind === 'madison' ? Math.min(MADISON_FOES, Math.max(2, s.aiRiders)) + 1 : (tourBefore?.aiCount ?? s.aiRiders);
  const aiCount = workout || mp || challenge || (s.mode !== 'free' && s.mode !== 'group' && s.mode !== 'race') ? 0 : Math.min(Math.max(wantedAi, 0), engine.quality.aiRidersMax);
  // Course : les IA sont réparties en équipes ; la mienne porte mon maillot (Réel, Poly et V3).
  const myV3Jersey = readV3Equipment();
  /** Graine du tour (son nom) : les mêmes coureurs à chaque étape. */
  const tourSeed = (name: string) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1_000_003, 7);
  const raceTeams: RaceTeams | undefined =
    s.mode === 'race' ? { jersey: s.look.jersey, jerseyAccent: s.look.jerseyAccent, leaders: tourJerseys, ...(tourBefore ? { seed: tourSeed(tourBefore.name) } : {}), ...(myV3Jersey.kit?.CYCLING_JERSEY ? { v3: { piece: myV3Jersey.kit.CYCLING_JERSEY, ...(myV3Jersey.zip !== undefined ? { zip: myV3Jersey.zip } : {}) } } : {}) } : undefined;
  const peloton = new Peloton(engine.scene, track, aiCount, startD, s.ftpWatts * raceAiLevel, raceTeams, gearKind);
  /** Contre-la-montre local (idée NCT Ride) : départs décalés de 30 s, le joueur part en dernier, sans aspiration. */
  // Tour à étapes local (game/stageRace.ts) : étape à courir du tour créé dans le menu (ui/tourMenu.ts).
  let tour: Tour | null = null;
  if (tourBefore && aiCount > 0) {
    tour = enrol(tourBefore, peloton.riders.map((r) => ({ id: r.id, name: r.name })));
    saveTour(tour);
    // Fatigue des étapes précédentes : FTP du jour réduite.
    for (const [id, f] of Object.entries(tour.fatigue)) if (f > 0) peloton.setForm(id, 1 - f);
  }
  const tourStageKind: StageKind | null = tour ? (nextStage(tour)?.kind ?? 'road') : null;
  const timeTrial = ((s.mode === 'race' && (s.raceFormat === 'tt' || (s.raceFormat !== 'tour' && TT_ROUTES.has(track.route.id)))) || tourStageKind === 'tt') && aiCount > 0;
  // Épreuve de piste : tours imposés par l'épreuve (élimination selon le nombre de coureurs, keirin, sprints des points).
  if (trackKind && aiCount > 0) raceLaps = trackLaps(trackKind, raceLaps, aiCount + 1);
  // Chrono, poursuite, exercice : le jeu de piste donne l'arrivée lui-même.
  if (isOwnField(trackPlay)) raceLaps = 999;
  const raceLengthM = track.route.loop ? raceLaps * track.length : Math.max(500, track.length - startD);
  /** Moto chrono (world/raceMoto.ts) : seulement en course avec des IA, pas en contre-la-montre (?moto=0 pour l'enlever). */
  const raceMoto = s.mode === 'race' && aiCount > 0 && !timeTrial && !trackKind && new URLSearchParams(location.search).get('moto') !== '0' ? new RaceMoto(engine.scene, track) : null;
  /** La moto passe de temps en temps ; les écarts restent affichés discrètement tant que la course est cassée. */
  const motoSchedule = new MotoSchedule();
  /** Écarts à l'écran : en course, contre-la-montre compris (seul affichage des écarts en chrono, sans moto). */
  const raceGaps = s.mode === 'race' && aiCount > 0 && trackKind !== 'madison' ? new RaceGapsChip() : null;
  // Course hors ligne : les IA roulent à 82 % de leur propre FTP (niveau × FTP du joueur), pas à l'allure du joueur.
  if (s.mode === 'race' && aiCount > 0) peloton.paceFtpPct = 0.82 * raceAiLevel;
  if (timeTrial) peloton.setTimeTrial(startD, raceLengthM, 30);
  // Course locale : tout le monde sur la grille, sur la largeur de la route.
  else if (s.mode === 'race' && aiCount > 0) ride.lateral = peloton.placeOnGrid(startD);
  /** Vélodrome : place sur la largeur de la piste commandée depuis le compagnon (page Piste). */
  const trackLanes = isTrackRoute(track.route.id) && !nav ? new TrackLanes(ride) : null;
  const venue = nav ? null : trackVenue(track.route.id);
  /** Mise en scène du vélodrome : commissaire, porte de départ, présentation dans le noir, podium. */
  const trackStage = venue ? new TrackStage(engine.scene, track, venue) : null;
  if (venue) setScreenVenue(getLang() === 'fr' ? venue.name.fr : tx(venue.name.en), `${Math.round(venue.lapM)} m`);
  /** Messages d'une épreuve envoyés avant que l'interface existe : montrés au départ (afterStart). */
  let hudReady = false;
  const trackDeps: TrackGameDeps | null = trackStage && {
    scene: engine.scene, track, startD, params: ride.params, aiLevel: raceAiLevel, fr: getLang() === 'fr', stage: trackStage,
    me: { name: s.name, nationality: s.look.nationality, look: s.look, ftpWatts: s.ftpWatts, massKg: s.massKg },
    toast: (text) => (hudReady ? hud.toast(text) : void afterStart.push(text)),
    bellOut: () => (audio.isMuted() ? null : audio.audio.voiceOut()),
    lane: (m) => ride.setLaneIntent(m),
  };
  const trackEvent = ((): TrackGame | null => {
    if (!trackDeps || !trackPlay || mp) return null;
    if (trackKind) return aiCount > 0 ? new TrackEvent({ ...trackDeps, kind: trackKind, laps: raceLaps, peloton }) : null;
    if (isSoloKind(trackPlay)) {
      const rival = s.pursuitRival ?? 'ai';
      const ghostId = trackGhostId(track.route.id, trackPlay);
      const game = new SoloGame(trackDeps, trackPlay, rival, isPursuitKind(trackPlay) && rival === 'friend' ? fetchFriendGhost(ghostId) : undefined);
      // Poursuite : mon record est gardé sur le serveur, mes amis peuvent le défier.
      if (isPursuitKind(trackPlay)) game.onRecord = (lap) => void uploadGhost(ghostId, lap);
      return game;
    }
    if (trackPlay === 'teampursuit' || trackPlay === 'drillrelay') return new TeamGame(trackDeps, trackPlay);
    if (trackPlay === 'drillderny' || trackPlay === 'drillsprints') return new DrillGame(trackDeps, trackPlay);
    return null;
  })();
  /** Poursuite en direct contre un ami : salle de course du serveur, l'autre coureur est de l'autre côté de la piste. */
  const livePursuit = trackDeps && mp?.pursuitLaps ? new LivePursuit(trackDeps, mp.pursuitLaps) : null;
  if (trackStage) {
    const ownM = trackPlay ? { kilo: 1000, tt500: 500, pursuit3: 3000, pursuit4: 4000, teampursuit: 4000 }[trackPlay as string] : undefined;
    if (ownM) trackStage.laps(Math.ceil(ownM / track.length - 0.02));
    else if (trackKind) trackStage.laps(raceLaps);
  }
  if (livePursuit) ride.setLaneIntent(ride.lateral = TRACK_LANES.black);
  if (trackEvent) ride.lateral = trackEvent instanceof TrackEvent ? trackEvent.startLateral : trackPlay === 'teampursuit' ? teamLateral(1) : trackPlay === 'drillderny' ? TRACK_LANES.red : TRACK_LANES.black;
  /** Contre-la-montre : rampe de départ et compte à rebours de 10 s (?ramp=0 pour s'en passer). */
  const startRamp = timeTrial && params.get('ramp') !== '0' ? new StartRamp(engine.scene, track, startD, ride.lateral) : null;
  if (s.mode === 'race' && !timeTrial) peloton.raceSpan = { startD, lengthM: raceLengthM };
  if (tour) peloton.setRaceLog(startD, raceLengthM);
  let tourStageSaved = false;
  if (tour) {
    const k = currentStage(tour) + 1;
    const L = getLang() === 'fr';
    const kind = tourStageKind === 'tt' ? (L ? (k === 1 ? 'prologue contre-la-montre' : 'contre-la-montre') : tx('time trial')) : L ? 'course en ligne' : tx('road stage');
    const leader = tour.results.length ? standingsOf(tour).gc[0]?.name : null;
    const t = tour;
    setTimeout(() => hud.toast(`🏆 ${t.name} — ${L ? 'étape' : tx('stage')} ${k}/${t.stages.length} : ${kind}${leader ? ` · 🟡 ${leader}` : ''}`), 4000);
  }
  if (pilotCollision) peloton.enableBuildingCollisions(pilotCollision);
  const ghost = new Ghost(engine.scene, track, track.route.id, startD, withHeadgear({ ...s.look, heightCm: s.heightCm }, myGear, 1, { keepCap: true, bikeIndex: 0 }));
  // Fantôme d'un ami (compte connecté, tour complet depuis le départ) : son meilleur tour sur cette boucle.
  // Et son propre record est envoyé au serveur pour que ses amis le retrouvent.
  const ghostable = !s.guest && !mp && !nav && !workout && !challenge && startD === 0 && !track.route.id.startsWith(ITINERARY_PREFIX);
  let friendGhost: FriendGhost | null = null;
  let disposed = false;
  if (ghostable) {
    ghost.onSaved = (lap) => void uploadGhost(track.route.id, lap);
    const mine = ghost.bestLap();
    if (mine) void uploadGhost(track.route.id, mine);
    void fetchFriendGhost(track.route.id).then((g) => {
      if (!g || disposed) return;
      friendGhost = new FriendGhost(engine.scene, track, g, withHeadgear({ ...DEFAULT_LOOK, ...g.look }, gearKind, 1, { keepCap: true, bikeIndex: 1 }));
      friendGhost.setShown(s.showGhost !== false);
      const L = getLang() === 'fr';
      hud.toast(`${L ? 'Fantôme de' : tx('Ghost of')} ${g.name} · ${Math.floor(g.lapTimeS / 60)}:${String(Math.round(g.lapTimeS % 60)).padStart(2, '0')}`);
    });
  }
  // Montées contre un ami (idée Tour du Pain) : ses temps de passage tous les 200 m, fantôme et écart en direct.
  // Et ses propres passages, envoyés avec les temps de la sortie pour ses amis.
  const splitRec = new SplitRecorder();
  let friendClimb: FriendClimb | null = null;
  const climbable = !s.guest && !mp && !nav && !workout && !challenge && !track.route.id.startsWith(ITINERARY_PREFIX);
  if (climbable && track.route.segments.some((g) => g.kind === 'kom')) {
    void fetchFriendClimbs(rankRouteId(track.route.id)).then((efforts) => {
      if (disposed || !efforts.length) return;
      friendClimb = new FriendClimb({
        track,
        efforts,
        lang: getLang(),
        makeGhost: (look) => ghostAvatar(engine.scene, withHeadgear({ ...DEFAULT_LOOK, ...look }, gearKind, 1, { keepCap: true, bikeIndex: 1 })),
      });
      friendClimb.setShown(s.showGhost !== false);
    });
  }
  /** Meilleur temps à soi sur une montée (même lecture que l'annonce du sommet). */
  const ownSegBest = (seg: RouteSegment): number | null => {
    const prev = readZonedTime('ar.segbest', rankRouteId(track.route.id), seg.id) ?? NaN;
    return Number.isFinite(prev) && prev > 0 ? prev : (readKomRecord(rankRouteId(track.route.id), seg.id, { lenM: seg.endM - seg.startM })?.timeS ?? null);
  };
  peloton.shadowRiders = engine.quality.shadowRiders;
  // Matrices des coureurs mises à jour une fois par image, pas à chaque passe de rendu (hiddenMatrices.ts).
  setMatrixFrameClock(() => engine.renderer.info.frame);
  peloton.onWait = (name) => name && hud.toast(getLang() === 'fr' ? `On attend ${name}` : tx`Waiting for ${name}`);
  peloton.onFormation = (f, pref) => {
    const L = getLang() === 'fr';
    const label = { single: L ? 'file indienne' : tx('single file'), double: L ? 'deux files tournantes' : tx('double paceline'), echelon: L ? 'bordure' : tx('echelon') }[f];
    hud.toast(`${L ? 'Peloton' : tx('Group')} : ${label}${pref === 'auto' ? (L ? ' (auto)' : tx(' (auto)')) : ''}`);
  };
  peloton.onEscortEnd = (name, why) => {
    const L = getLang() === 'fr';
    hud.toast(why === 'cracked' ? (L ? `${name} est cramé, il ne peut plus rouler pour toi` : tx`${name} is cooked, can't pull any more`) : L ? `${name} a fini son relais pour toi` : tx`${name} is done pulling for you`);
  };
  peloton.onUTurn = (name) => hud.toast(getLang() === 'fr' ? `${name} fait demi-tour pour revenir au groupe` : tx`${name} turns back to rejoin the group`);
  // Source d'entrées après la ligne : mêmes capteurs, mais sans puissance ni pédalage.
  const coastInput: InputSource = Object.create(input, { read: { value: () => ({ ...input.read(), watts: 0, cadence: 0 }) } });
  const rig = new CameraRig(engine.camera, track, (x, z) => world.terrain.heightAt(x, z), engine.renderer.domElement);
  // Hauteur et inclinaison de la poursuite réglées sur le téléphone, gardées d'une sortie à l'autre.
  rig.tune = loadCameraTune();
  const footprints = world.buildings.footprints;
  rig.occlusion = (a, b) => footprints.firstHit(a.x, a.y, a.z, b.x, b.y, b.z);
  // Public sur les côtes et foule d'arrivée : seulement en course (pas en sortie libre, itinéraire, séance, défi…).
  const crowdGround = (x: number, z: number): number => {
    // Sur un trottoir, le dessus de la dalle (au-dessus du terrain) : sinon les spectateurs y sont enfoncés.
    const g = world.terrain.heightAt(x, z);
    const w = world.network.walkHeightAt(x, z);
    // +4 cm : la dalle est exacte, le décalage de −5 cm du public (terrain approximatif) y enfouirait les pieds.
    return Number.isFinite(w) && (!Number.isFinite(g) || w > g) ? w + 0.04 : g;
  };
  // Mode Poly en sortie libre : un public clairsemé au sommet des côtes, pancartes au prénom du coureur (pas de foule d'arrivée).
  const polyFans = s.mode !== 'race' && LOW_POLY && !nav && params.get('crowd') !== '0';
  const crowd = s.mode === 'race' || polyFans ? new Crowd(track, crowdGround, { riderName: s.name, density: engine.quality.crowdDensity * (polyFans ? 0.35 : 1), finish: !polyFans, inBuilding: (x, z) => world.buildings.footprints.contains(x, z, 0.4) }) : null;
  if (crowd) engine.scene.add(crowd.group);
  const campers = LOW_POLY && crowd?.spectatorPlaces.length
    ? new SpectatorCampers(track, crowd.spectatorPlaces,
        (x, z) => world.terrain.getTile(...world.terrain.tileCoord(x, z)),
        (x, z) => world.terrain.heightAt(x, z),
        (minX, minZ, maxX, maxZ) => world.treesIn(minX, minZ, maxX, maxZ))
    : null;
  if (campers) engine.scene.add(campers.group);
  engine.scene.add(new TownSigns(track, (x, z) => world.terrain.heightAt(x, z)).group);
  const banners = new FinishBanners(track, (x, z) => world.terrain.heightAt(x, z), (ax, ay, az, bx, by, bz) => world.buildings.footprints.firstHit(ax, ay, az, bx, by, bz), {
    // Contre-la-montre : arches des intermédiaires (1/3, 2/3), aux mêmes distances que les temps annoncés plus bas.
    ...(timeTrial ? { splitsM: [1, 2].map((k) => (startD + (raceLengthM * k) / 3) % track.length) } : {}),
  });
  engine.scene.add(banners.group);
  // Monde vivant (circulation, cyclistes croisés) : désactivable par ?traffic=0. Jamais en course : route fermée, seuls
  // les participants (et la moto des écarts) y roulent.
  const alive = s.mode !== 'race' && params.get('traffic') !== '0' && engine.quality.trafficDensity > 0;
  // Voitures, camions et tracteurs (modèles chargés à la demande ; primitives si indisponibles). Pas en style
  // Beta (V3) : seulement des cyclistes sur la route (demande du 17/11/2026). Jamais à Longchamp, quel que soit le
  // style : l'anneau est réservé aux vélos (demande du 26/11/2026).
  const vehiclesOn = alive && !V3_STYLE && source.id !== 'longchamp';
  // Rue fermée (course) ou sans voitures : pas de voitures garées non plus.
  world.network.parked.group.visible = vehiclesOn;
  world.network.passers.group.visible = vehiclesOn;
  // Lieux à découvrir des vrais mondes (ceux des mondes Poly : world.ts) ; rien pendant une course.
  const toFind = source.originL93 && !polyWorld(source.id) && s.mode !== 'race' ? realPlaces({ originL93: source.originL93, bounds: source.bounds }, source.open?.places) : [];
  const discovery = toFind.length ? new IslandDiscovery(getLang() === 'en' ? 'en' : 'fr', toFind, REAL_FOUND_KEY) : null;
  if (vehiclesOn) await loadVehicleModels();
  const traffic = vehiclesOn ? new Traffic(track, engine.quality.trafficDensity, startD, GltfRiderAvatar.lodScale) : null;
  traffic?.setPlaces(source.open?.places);
  // Une dizaine de bâtiments à moins de 120 m : bourg ou ville, pas de tracteur.
  traffic?.setTownTest((x, z) => world.buildings.footprints.countNear(x, z, 120) >= 10);
  // ?reglages : curseurs en direct sur la route, les trottoirs, la pluie et la nuit (dev/tuning.ts).
  openTuningPanel();
  if (traffic) engine.scene.add(traffic.group);
  if (import.meta.env.DEV && traffic) (globalThis as { __traffic?: Traffic }).__traffic = traffic;
  // Trains : départ quand on approche de l'endroit où la route longe ou croise une voie.
  const trains = new Trains(track, (x, z) => world.terrain.heightAt(x, z), () => world.terrain.loadedTiles());
  engine.scene.add(trains.group);
  if (import.meta.env.DEV && params.has('fakerail')) {
    // Développement : voie factice qui croise l'itinéraire 260 m devant le départ (1,4 km de long).
    const c = track.positionAt(startD + 260, 0);
    const pts: number[] = [];
    for (let k = -700; k <= 700; k += 20) pts.push(c.x - c.dirZ * k, c.z + c.dirX * k);
    trains.addRail(pts);
  }
  // Cyclistes croisés dans les deux sens (désactivables avec le monde vivant ou par ?cyclists=0).
  const cyclists = alive && params.get('cyclists') !== '0' ? new AmbientCyclists(engine.scene, track, startD) : null;
  if (cyclists && pilotCollision) cyclists.useCorridor(pilotCollision);
  if (cyclists) cyclists.heightAt = (x, z) => world.terrain.heightAt(x, z);
  if (cyclists) cyclists.shadowRange = engine.quality.shadowRiders >= 8 ? 35 : engine.quality.shadowRiders > 0 ? 20 : 0;
  // Les équipiers IA ne doublent par la gauche que si personne ne vient en face.
  // Cyclistes, voitures et tracteurs d'en face à moins de 200 m (ils arrivent vite : un dépassement prend plus
  // de 80 m) : sinon ils roulent à travers le doubleur, ou s'arrêtent devant le groupe et bloquent ceux qui le suivent.
  if (cyclists || traffic) peloton.oncoming = (d, range) => (cyclists?.oncomingAhead(d, Math.max(range, 200)) ?? false) || (traffic?.oncomingAhead(d, Math.max(range, 200)) ?? false);
  // HUD recopié dans l'overlay étendu (hudMirror.ts) : tout ce qu'il affiche se retrouve par-dessus la vidéo.
  const hud = hudMirror.wrap(new Hud(hudRoot, track, source.attribution), track.route, source.attribution);
  hudReady = true;
  // Mini-carte : fond Plan IGN quand le monde est calé en Lambert-93 ; bandeau « lieu » (commune, route).
  if (source.originL93) hud.setBasemap(source.originL93);
  hud.setPlaces(source.open?.places);
  const placeFinder = new PlaceFinder(source.open?.places, track.route.landmarks, track.length, !!track.route.loop, source.originL93);
  hud.setHidden(s.hudHidden ?? []);
  // Bouton « × » d'un panneau de droite : ses blocs rejoignent les blocs masqués des réglages (Réglages › Interface).
  hud.onHideBlocks = (ids) => {
    s.hudHidden = [...new Set([...(s.hudHidden ?? []), ...ids])];
    saveSettings(s);
    hud.setHidden(s.hudHidden);
    hud.toast(getLang() === 'fr' ? 'Panneau masqué · Réglages › Interface pour le réafficher' : tx('Panel hidden · Settings › Interface to show it again'), true, false);
  };
  /** Carte complète de la sortie (parcours libre ou itinéraire fixe), aussi ouverte et fermée depuis le compagnon. */
  let fullMap: { open(): void; close(): void; readonly isOpen: boolean } | null = null;
  // Monde ouvert : la mini-carte ouvre la carte complète ; on y choisit où aller (guidage) ou d'où repartir.
  if (nav && source.open) {
    const open = source.open;
    hud.setOpen(open.graph);
    const L = getLang() === 'fr';
    if (open.map) hud.setMapImage(open.map, source.bounds);
    const near = (x: number, z: number) => {
      let best: { name: string; d: number } | null = null;
      for (const p of open.places ?? []) {
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < 1500 && (!best || d < best.d)) best = { name: p.name, d };
      }
      return best;
    };
    const o93 = source.originL93 ?? { x: 0, y: 0 };
    // Toutes les zones chargées ensemble (voisines comprises).
    const areas = source.areas ?? [source.bounds];
    const allBounds = { minX: Math.min(...areas.map((a) => a.minX)), minZ: Math.min(...areas.map((a) => a.minZ)), maxX: Math.max(...areas.map((a) => a.maxX)), maxZ: Math.max(...areas.map((a) => a.maxZ)) };
    const wmap = new WorldMap({
      graph: open.graph,
      places: open.places ?? [],
      bounds: allBounds,
      ...(open.map ? { image: open.map } : source.originL93 ? { basemap: (b: { minX: number; minZ: number; maxX: number; maxZ: number }, px: number) => basemapUrl({ minE: o93.x + b.minX, minN: o93.y - b.maxZ, maxE: o93.x + b.maxX, maxN: o93.y - b.minZ }, px) } : {}),
      fr: L,
      snap: (x, z) => {
        const sn = snapToRoad(nav.net, x, z, 800);
        if (!sn) return null;
        const e = nav.net.edge(sn.edge);
        const road = e.name || e.ref || '';
        const pl = near(sn.x, sn.z);
        const name = pl && pl.d < 300 ? pl.name : road && pl ? `${road} (${L ? 'près de' : tx('near')} ${pl.name})` : road || (pl ? `${L ? 'Près de' : tx('Near')} ${pl.name}` : L ? 'Route' : tx('Road'));
        return { x: sn.x, z: sn.z, name };
      },
      // « Ramène-moi à … » : Saint-Robert sur l'île, sinon le point de départ de la sortie.
      home: source.id === 'ile-de-robert' ? { name: 'Saint-Robert', x: 300, z: -200 } : { name: L ? 'mon point de départ' : tx('my start'), ...(() => { const p = track.positionAt(0, 0); return { x: p.x, z: p.z }; })() },
      onGo: (p) => {
        if (nav.goTo(p.x, p.z, p.name, ride.state.distM)) hud.toast(`${L ? 'Cap sur' : tx('Heading to')} ${p.name} · ${(Math.max(0, (nav.destination?.d ?? 0) - ride.state.distM) / 1000).toFixed(1).replace('.', L ? ',' : tx('.'))} km`);
        else hud.toast(L ? 'Pas de route roulable jusque-là' : tx('No rideable road to there'));
        hud.destination = nav.destination;
      },
      onRestart: (p) => {
        const q = new URLSearchParams(location.search);
        q.set('world', source.id);
        q.set('x', String(Math.round(p.x)));
        q.set('z', String(Math.round(p.z)));
        q.set('autostart', '');
        q.set('nointro', '');
        // La nouvelle sortie repart en parcours libre, au point choisi.
        saveSettings({ ...s, mode: 'open' });
        location.search = q.toString();
      },
      onClear: () => {
        nav.clearDestination();
        hud.destination = null;
      },
    });
    // Guidage abandonné (autre sortie sans itinéraire possible…) : plus de drapeau.
    nav.onChange = () => (hud.destination = nav.destination);
    nav.onArrive = (name) => {
      hud.destination = null;
      hud.toast(`🏁 ${L ? 'Arrivé' : tx('Arrived')} : ${name}`);
    };
    const mapState = () => {
      const d = ride.state.distM;
      const end = Math.min(track.length, nav.destination ? nav.destination.d : d + 1500);
      const ahead: number[] = [];
      for (let x = d; x <= end; x += 20) {
        const q = track.sample(x);
        ahead.push(q.x, q.z);
      }
      const me = track.sample(d);
      return { me: { x: me.x, z: me.z }, ahead, destination: nav.destination };
    };
    const openMap = () => {
      if (wmap.isOpen) return;
      wmap.open(mapState());
      const tick = window.setInterval(() => {
        if (!wmap.isOpen) window.clearInterval(tick);
        else wmap.update(mapState());
      }, 1000);
    };
    hud.onMapClick = openMap;
    fullMap = { open: openMap, close: () => wmap.close(), get isOpen() { return wmap.isOpen; } };
  } else if (source.open) {
    // En attendant le graphe, la mini-carte affiche le tracé. La carte détaillée arrive en cours de chargement ou de sortie.
    const open = source.open;
    void graphReady.then((ready) => {
      if (!ready || disposed) return;
      hud.setLocalMap(open.graph);
      const o93 = source.originL93 ?? { x: 0, y: 0 };
      const areas = source.areas ?? [source.bounds];
      const allBounds = { minX: Math.min(...areas.map((a) => a.minX)), minZ: Math.min(...areas.map((a) => a.minZ)), maxX: Math.max(...areas.map((a) => a.maxX)), maxZ: Math.max(...areas.map((a) => a.maxZ)) };
      const wmap = new WorldMap({
        graph: open.graph,
        places: open.places ?? [],
        bounds: allBounds,
        ...(open.map ? { image: open.map } : source.originL93 ? { basemap: (b: { minX: number; minZ: number; maxX: number; maxZ: number }, px: number) => basemapUrl({ minE: o93.x + b.minX, minN: o93.y - b.maxZ, maxE: o93.x + b.maxX, maxN: o93.y - b.minZ }, px) } : {}),
        fr: getLang() === 'fr',
        viewOnly: true,
        snap: () => null,
        onGo: () => undefined,
        onRestart: () => undefined,
        onClear: () => undefined,
      });
      const mapState = () => {
        const d = track.wrap(ride.state.distM);
        // Parcours restant (le tour entier sur une boucle), un point tous les 25 m.
        const end = track.route.loop ? d + track.length : track.length;
        const ahead: number[] = [];
        for (let x = d; x <= end; x += 25) {
          const q = track.sample(x);
          ahead.push(q.x, q.z);
        }
        const me = track.sample(d);
        return { me: { x: me.x, z: me.z }, ahead, destination: null };
      };
      const openMap = () => {
        if (wmap.isOpen) return;
        wmap.open(mapState());
        const tick = window.setInterval(() => {
          if (!wmap.isOpen) window.clearInterval(tick);
          else wmap.update(mapState());
        }, 1000);
      };
      hud.onMapClick = openMap;
      fullMap = { open: openMap, close: () => wmap.close(), get isOpen() { return wmap.isOpen; } };
    }).catch((err) => console.warn('Carte de la sortie indisponible', err));
  }
  // Musique plus discrète en sortie ; titres Spotify annoncés dans le HUD.
  musicCtl.base = 0.6;
  music.setDuck(musicCtl.base);
  music.setMood('drive');
  musicCtl.onTrack = (label) => hud.toast(`♪ ${label}`);
  hud.ftp = s.ftpWatts;
  hud.setVisible(true);
  /** Course : compteurs masqués jusqu'à quelques secondes après le départ (hud/startHud.ts ; ?nointro : affichés tout de suite). */
  const holdStartHud = s.mode === 'race' && !params.has('nointro');
  hud.setStarting(hudHeldAtStart(holdStartHud, ride.elapsedS));
  /** Test FTP : FTP au départ, résultat (null tant qu'il n'y en a pas), choix du coureur, historique des FTP. */
  const ftpOutcome: { oldFtp: number; result: Omit<FtpResultInput, 'fr'> | null; decision: FtpDecision; history: Array<{ t: number; ftp: number; source: string }> } = {
    oldFtp: s.ftpWatts,
    result: null,
    decision: 'pending',
    history: [],
  };
  let closeFtpResult: (() => void) | null = null;
  if (workout && isFtpTestKind(workout.kind))
    void rideHistory
      .ftpHistory()
      .then((list) => (ftpOutcome.history = list.map((f) => ({ t: f.recordedAt, ftp: f.ftpWatts, source: f.source }))))
      .catch(() => undefined);
  /** Choix du coureur après un test FTP (fenêtre de fin de test ou bilan) : une seule fois. */
  const keepFtp = (keepNew: boolean) => {
    const ftp = ftpOutcome.result?.newFtp;
    if (ftpOutcome.decision !== 'pending' || !ftp || !workout) return;
    ftpOutcome.decision = keepNew ? 'new' : 'old';
    closeFtpResult?.();
    closeFtpResult = null;
    coach?.voice.say(coach.logic.decision(keepNew));
    if (!keepNew) return;
    s.ftpWatts = ftp;
    hud.ftp = ftp;
    saveSettings(s);
    void rideHistory.addFtp(ftp, workout.kind === 'ftp20' ? '20min' : 'ramp', ride.startT);
    hud.toast(getLang() === 'fr' ? `Nouvelle FTP : ${ftp} W` : tx`New FTP: ${ftp} W`);
  };
  // « Rouler avec » (idée Tour du Pain) : seul sur la route, on reste à hauteur d'un coureur IA ou d'un cycliste
  // d'ambiance choisi dans « À proximité », quelle que soit sa puissance (en groupe, c'est le groupe soudé du serveur).
  const along = new RideAlong();
  const alongTarget = (id: string): { distM: number; speedMs: number; name: string } | null => {
    const ai = peloton.riders.find((r) => r.id === id);
    if (ai) return { distM: ai.state.distM, speedMs: ai.state.speedMs, name: ai.name };
    const c = cyclists?.roster(ride.state.distM, 2000).find((x) => x.id === id);
    return c ? { distM: c.distM, speedMs: c.speedMs, name: c.name } : null;
  };
  hud.rideWithAvailable = !mp;
  hud.onRideWith = (id) => {
    const L = getLang() === 'fr';
    const tg = id ? alongTarget(id) : null;
    if (!id || !tg) {
      if (along.state !== 'off') hud.toast(L ? 'Tu roules de nouveau seul' : tx('Riding on your own again'), true);
      along.stop();
      hud.rideWithId = null;
      return;
    }
    along.start(id, tg.name);
    hud.rideWithId = id;
    hud.toast(L ? `🔗 Tu roules avec ${tg.name}. Sous 30 W pendant 5 s, tu lâches.` : tx`🔗 Riding with ${tg.name}. Under 30 W for 5 s and you drop.`, true);
  };
  // Passer le bloc (idée Tour du Pain) : avec plus de 2 min restantes dans le bloc, un second appui dans les 4 s confirme.
  let skipAskedAt = 0;
  const skipWorkoutBlock = () => {
    if (!workout?.canSkip) return;
    const L = getLang() === 'fr';
    const left = workout.stepRemainingS;
    if (left > 120 && performance.now() - skipAskedAt > 4000) {
      skipAskedAt = performance.now();
      hud.toast(L ? `Encore ${Math.ceil(left / 60)} min dans ce bloc : appuie encore pour le passer` : tx`${Math.ceil(left / 60)} min left in this block: press again to skip it`, true);
      return;
    }
    skipAskedAt = 0;
    if (workout.skipStep()) hud.toast(L ? '⏭ Bloc passé' : tx('⏭ Block skipped'), true);
  };
  hud.onWorkoutSkip = skipWorkoutBlock;
  if (workout) {
    workout.onMessage = (m) => hud.toast(workoutText(m));
    // Un tour du FIT par étape de séance (Strava, Garmin, intervals.icu affichent les intervalles), comme un compteur.
    ride.workoutLaps = true;
    workout.onStepChange = (_i, rideElapsedS) => {
      const tEnd = ride.startT + rideElapsedS * 1000;
      if (!ride.lapTimes.length || tEnd > ride.lapTimes.at(-1)!) ride.lapTimes.push(tEnd);
    };
    workout.onFinished = (ftp, end) => {
      const w = workout;
      if (!w || !isFtpTestKind(w.kind)) {
        hud.toast(t('segmentDone'));
        // Séance du plan d'entraînement : la case de la semaine est cochée (game/trainingPlan.ts).
        if (w?.kind === 'library' && s.workoutPreset && recordPlanWorkout(s.workoutPreset)) hud.toast(getLang() === 'fr' ? '📅 Séance du plan cochée' : tx('📅 Plan workout ticked'));
        return;
      }
      const L = getLang() === 'fr';
      if (!ftp) {
        hud.toast(L ? 'Effort trop court pour estimer ta FTP (au moins 3 paliers, ou les 20 minutes).' : tx('Effort too short to estimate your FTP (at least 3 steps, or the full 20 minutes).'));
        return;
      }
      // Résultat proposé, jamais imposé : le coureur garde la nouvelle FTP ou l'ancienne (ici ou sur le bilan).
      const live = w.liveEstimate();
      ftpOutcome.result = { oldFtp: ftpOutcome.oldFtp, newFtp: ftp, massKg: s.massKg, end, ...(live ? { basis: { kind: live.basis, watts: live.basisWatts } } : {}) };
      hud.toast(L ? `FTP estimée : ${ftp} W` : tx`Estimated FTP: ${ftp} W`);
      closeFtpResult = showFtpResult({ fr: L, ...ftpOutcome.result }, keepFtp);
    };
  }
  // Fantômes affichés ou non (Réglages › Sortie, pause, touche G, appli compagnon) ; cachés, ils enregistrent toujours le tour.
  const setGhostShown = (on: boolean, say = false) => {
    s.showGhost = on;
    saveSettings(s);
    ghost.setShown(on);
    friendGhost?.setShown(on);
    friendClimb?.setShown(on);
    if (say) hud.toast(getLang() === 'fr' ? (on ? 'Fantôme affiché' : 'Fantôme masqué') : on ? tx('Ghost shown') : tx('Ghost hidden'), true);
  };
  ghost.setShown(s.showGhost !== false && !isOwnField(trackPlay));
  // Cible de tour (boucle en solo) et meneur d'allure (sortie libre en solo) : idées de Golden Hour Ride.
  let lapTarget: LapTarget | null = null;
  const lapTargetKind = s.lapTarget ?? 'off';
  if (lapTargetKind !== 'off' && track.route.loop && !trackPlay && !mp && !workout && !challenge && !nav) {
    const gradeAt = (d: number) => track.sample(d).grade;
    const best = ghost.bestLap();
    const table =
      lapTargetKind === 'best'
        ? best
          ? recordedLapTable(best.dist, best.lapTimeS, track.length)
          : null
        : steadyLapTable(gradeAt, track.length, Math.round(s.ftpWatts * LAP_TARGET_FTP[lapTargetKind]), ride.params);
    if (table) {
      lapTarget = new LapTarget(lapTargetKind, table, track.length);
      lapTarget.begin(0, track.wrap(startD));
      const fr = getLang() === 'fr';
      setTimeout(() => hud.toast(`${fr ? 'Cible' : tx('Target')} : ${lapTargetName(lapTargetKind, fr)} · ${fmtLapTime((lapTarget as LapTarget).lapTimeS)}`, true), 5000);
    }
  }
  // Meneur de la semaine (choisi au menu pour ce parcours) : il passe avant celui des réglages.
  const weekWatts = s.mode === 'free' ? chosenWeekWatts(s.pacerWeek, source.id, track.route.id, s.ftpWatts) : 0;
  const pacerWatts = weekWatts || s.pacerWatts;
  const pacer = pacerWatts > 0 && !mp && !workout && !challenge && !tour ? new Pacer(engine.scene, track, pacerWatts, ride.params, withHeadgear({ ...DEFAULT_LOOK, jersey: '#ff9f1c', jerseyAccent: '#1d1f22', heightCm: 178 }, myGear, 1, { keepCap: true, bikeIndex: 2 }), weekWatts > 0) : null;
  if (pacer && weekWatts) setTimeout(() => !disposed && hud.toast(getLang() === 'fr' ? `Meneur de la semaine : ${weekWatts} W, reste avec lui !` : tx`Pacer of the week: ${weekWatts} W, stay with them!`, true), 5000);
  let pacerPrevD = ride.state.distM;
  let lastRideSummary: PairRideSummary | null = null;
  const lensSun = new THREE.Vector3();
  const lensSunPos = new THREE.Vector3();
  const lensFwd = new THREE.Vector3();
  // Fichier .fit envoyé au téléphone en morceaux (le relais refuse les messages de plus de 16 Ko), un toutes les 80 ms.
  const sendRideFileToPhone = (): void => {
    if (!lastRideSummary?.fileName || ride.records.length < 2) return;
    const bytes = fitBytes();
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const b64 = btoa(bin);
    const parts = Math.max(1, Math.ceil(b64.length / PAIR_FILE_CHUNK));
    const name = lastRideSummary.fileName;
    for (let part = 0; part < parts; part++) setTimeout(() => companion.sendEvent({ kind: 'rideFile', name, part, parts, data: b64.slice(part * PAIR_FILE_CHUNK, (part + 1) * PAIR_FILE_CHUNK) }), part * 80);
  };
  // Poteau de tour sur les boucles (pas en course : l'arche d'arrivée fait déjà ce travail).
  const lapPost = track.route.loop && !isTrackRoute(track.route.id) && !mp && !nav && params.get('lappost') !== '0' ? new LapPost(engine.scene, track) : null;
  ghost.onNewRecord = (lapS, prev) => hud.toast(`${t('newRecord')} ${Math.floor(lapS / 60)}:${String(Math.round(lapS % 60)).padStart(2, '0')}${prev ? ` (−${Math.round(prev - lapS)} s)` : ''}`);
  const keyboard = new KeyboardControls();
  // Caméra libre : les flèches déplacent la caméra, pas le coureur.
  keyboard.arrowsBlocked = () => rig.mode === 'free';
  // Monde ouvert : à l'approche d'un carrefour, ← / → choisissent la sortie au lieu de déporter.
  const choosing = () => !!nav?.next && !nav.next.locked && nav.next.d - ride.state.distM < 350;
  keyboard.steerBlocked = choosing;
  /** Gradins du vélodrome : attaques à moins d'un demi-tour, trois derniers tours d'une course. */
  const hallCrowd = () => ({
    attackers: peloton.attacking(120),
    finale: s.mode !== 'race' ? 0 : THREE.MathUtils.clamp(1 - (startD + raceLengthM - ride.state.distM) / (3 * track.length), 0, 1),
  });
  const hallMood = isTrackRoute(track.route.id) ? new HallMood() : null;
  let hallBelled = false;
  // Son de la sortie (ambiances, roulement, roue libre, souffle, public, trafic) : audio/rideSound.ts.
  const audio = new RideSound({ world, track, ride, traffic, ftpWatts: s.ftpWatts, crowd: (d) => raceCrowd(d), camera: engine.camera, trains, moto: raceMoto, hall: isTrackRoute(track.route.id) ? hallCrowd : null });
  // Voix de course : speaker, temps et records des segments, cris du public, bilan (audio/announcer.ts).
  const announcer = new Announcer(() => audio.audio.voiceOut());
  announcer.preload(['welcome', 'komStart', 'sprintStart', 'time', 'summit', 'sprintLine', 'allez', 'allezRobert', 'vasy']);
  // Un passant salue : il encourage de vive voix, de son côté de la rue.
  world.network.passers.walkers.onGreet = (w) => {
    const dx = w.x - avatar.root.position.x;
    const dz = w.z - avatar.root.position.z;
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(avatar.root.quaternion);
    const d = Math.hypot(dx, dz) || 1;
    if (!ride.paused) announcer.passer(d, (dz * f.x - dx * f.z) / d, ride.pose === 'standing');
  };
  // Test FTP : coach vocal (phrases enregistrées dans public/voice/coach, aucun appel d'API) qui accompagne et explique le test
  // (game/ftpCoach.ts décide quoi dire, audio/coachVoice.ts le dit). Coupé par le réglage ftpCoachVoice.
  const coach =
    workout && isFtpTestKind(workout.kind) && s.ftpCoachVoice !== false
      ? (() => {
          const lang = getVoiceLang();
          const c = { logic: new FtpCoach(workout.kind, lang), voice: new CoachVoice(() => audio.audio.voiceOut(), lang) };
          c.voice.preload(COACH_PRELOAD);
          const w = workout;
          const toast = w.onMessage;
          w.onMessage = (m) => {
            toast?.(m);
            c.voice.say(c.logic.message(m));
          };
          const done = w.onFinished;
          w.onFinished = (ftp, end) => {
            c.voice.say(c.logic.finished({ ftp, end, oldFtp: ftpOutcome.oldFtp, massKg: s.massKg, live: w.liveEstimate() }));
            done?.(ftp, end);
          };
          return c;
        })()
      : null;
  // Meilleur temps de chaque segment (voix : record battu ou écart) : ar.segbest, rangé par zone (sequences.ts).
  const voiceFlags = { start: false, half: false, lastKm: false };
  clearKomWeekCache();
  ride.onSegmentStart = (seg) => {
    splitRec.start(seg, ride.elapsedS);
    const rival = along.used ? null : friendClimb?.start(seg, ride.elapsedS, ownSegBest(seg));
    if (rival) hud.toast(`👥 ${getLang() === 'fr' ? 'Défi contre' : tx('Racing')} ${rival.name} · ${Math.floor(rival.elapsedMs / 60000)}:${String(Math.round((rival.elapsedMs / 1000) % 60)).padStart(2, '0')}`);
    if (seg.kind === 'kom') {
      void announcer.announce('kom');
      // Maillot à pois de la semaine (classement hebdo du serveur, idée Tour du Pain) ; hors ligne : rien.
      void weeklyKomLeader(track.route.id, seg.id).then((l) => {
        if (l && !disposed) hud.toast(komWeekToast(l));
      });
    } else if (seg.kind === 'sprint') void announcer.announce('sprint');
  };
  // Speaker de départ et d'arrivée et cris du public : seulement en course (au départ et à l'arrivée). Les annonces
  // de segments, de mi-parcours, du dernier kilomètre et de tour restent dans tous les modes.
  const raceVoice = s.mode === 'race';
  /** Public audible : au départ (quarante premières secondes) et à l'approche de la ligne d'arrivée. */
  const raceCrowd = (distM: number): number => {
    if (!raceVoice) return 0;
    const start = Math.max(0, 1 - ride.elapsedS / 45);
    const lapsLeft = track.route.loop ? ride.lap >= raceLaps : true;
    const finish = lapsLeft ? crowdLevel(distM, [], track.length, track.route.loop) : 0;
    return Math.max(start, finish);
  };
  // Sons positionnés (églises, prés, eau) : la liste suit les tuiles chargées.
  // Île de Robert : rumeur de la fête de l'Anneau et du marché de Saint-Robert (sans musique).
  const islandSounds: SoundSource[] = source.id === 'ile-de-robert' ? [{ kind: 'village', x: -4700, z: 900, range: 900 }, { kind: 'village', x: 300, z: -200, range: 450 }] : [];
  const refreshSources = () => audio.setSources([...world.soundSources.values()].flat().concat(islandSounds));
  refreshSources();
  const sourcesTimer = setInterval(refreshSources, 5000);

  const tutorial = extras.tutorial ? new RideTutorial() : null;
  let shifted = false;
  /** Vitesse changée : petite vibration de la manette qui sait le faire ; butée : vibration d'alerte. */
  const shiftFeel = (changed: boolean) => input.haptic?.(changed ? 'shift' : 'limit');
  const onShift = (a: string) => {
    // Manette OpenBikeControl : direction tenue (boutons ou angle du cintre) et levier de frein, à chaque changement.
    if (a.startsWith('steer:')) {
      keyboard.heldSteer = Math.max(-1, Math.min(1, Number(a.slice(6)) || 0));
      return;
    }
    if (a.startsWith('brake:')) {
      ride.brake = Math.max(0, Math.min(1, Number(a.slice(6)) || 0));
      return;
    }
    shifted = true;
    if (a === 'up') shiftFeel(ride.shift(1));
    else if (a === 'down') shiftFeel(ride.shift(-1));
    else if (a === 'frontUp') shiftFeel(ride.shift(12));
    else if (a === 'frontDown') shiftFeel(ride.shift(-12));
    // Boutons OpenBikeControl : braquet direct et commandes de la sortie (mêmes effets que les touches).
    else if (a.startsWith('gear:')) ride.selectGear(Number(a.slice(5)));
    else if (a === 'difficultyUp' || a === 'difficultyDown') {
      const up = a === 'difficultyUp';
      const fr = getLang() === 'fr';
      // Séance : l'intensité des cibles (80 à 120 %, comme au menu) ; sinon la difficulté du home trainer.
      if (workout && !workout.ended && !isFtpTestKind(workout.kind)) {
        const before = workout.runner.intensity;
        workout.runner.intensity = clampWorkoutIntensity(before + (up ? 0.05 : -0.05));
        input.haptic?.(workout.runner.intensity === before ? 'limit' : 'shift');
        hud.toast(`${fr ? 'Intensité de la séance' : tx('Workout intensity')} ${Math.round(workout.runner.intensity * 100)} %`);
      } else if (!workout) {
        const before = ride.trainerDifficulty;
        const v = ride.adjustTrainerDifficulty(up ? 1 : -1);
        input.haptic?.(v === before ? 'limit' : 'shift');
        hud.toast(`${fr ? 'Difficulté du home trainer' : tx('Trainer difficulty')} ${Math.round(v * 100)} %`);
      }
    } else if (a === 'emote') {
      // Ride On au coureur le plus proche (30 m), en sortie à plusieurs.
      const net = mp?.net;
      let best: string | null = null;
      let bestM = 30;
      if (mp && net) {
        for (const id of net.roster.keys()) {
          const d = id === net.selfId ? null : mp.distanceTo(id);
          if (d !== null && Math.abs(d) < bestM) {
            bestM = Math.abs(d);
            best = id;
          }
        }
      }
      if (net && best) {
        net.rideOn(best);
        input.haptic?.('success');
        hud.toast(`👍 → ${net.roster.get(best)?.name ?? ''}`);
      } else hud.toast(getLang() === 'fr' ? 'Personne à saluer à moins de 30 m' : tx('Nobody within 30 m to give a Ride On'));
    }
    else if ((a === 'steerLeft' || a === 'steerRight') && nav && choosing()) nav.select(a === 'steerLeft' ? -1 : 1, ride.state.distM);
    else if (a === 'skipBlock') {
      skipWorkoutBlock();
      input.haptic?.('confirm');
    }
    else if (a === 'uturn') uturn();
    else if (a === 'toggleHud') hud.toggle();
    else if (a === 'photo') photo();
    else if (a === 'cycleCamera') {
      const m = rig.cycle();
      hud.toast(t(m === 'free' ? 'freeCam' : m));
    }
  };
  keyboard.onShift(onShift);
  // Boutons du cintre, manette, télécommande : en roulant, les vitesses ; « menu » met en pause ; en pause et sur le
  // bilan, ils naviguent (haut/bas/gauche/droite, valider, retour) : plus besoin du clavier pour s'arrêter.
  const onHardwareAction = (a: string) => {
    const cmd = hardwareCommand(a, { paused: ride.paused, pauseOpen });
    if (cmd?.kind === 'togglePause') {
      togglePause();
      input.haptic?.('confirm');
    }
    else if (cmd?.kind === 'focus') {
      moveFocus(cmd.dir);
      if (pauseOpen) showHalo();
    }
    else if (cmd?.kind === 'activate') activateFocus();
    else if (cmd?.kind === 'shift') onShift(cmd.action);
  };
  input.onShift(onHardwareAction);
  input.onWarning?.((m) => hud.toast(m));
  const sequences = new RideSequences(document.getElementById('app') as HTMLElement, track);
  ride.onSegmentDone = (r) => {
    splitRec.finish(r);
    const vs = friendClimb?.finish(r, ride.elapsedS);
    if (vs) setTimeout(() => hud.toast(friendClimbText(vs, getLang() === 'fr'), true), 2500);
    if (r.seg.kind === 'kom' || r.seg.kind === 'sprint') {
      const prev = readZonedTime('ar.segbest', rankRouteId(track.route.id), r.seg.id) ?? NaN;
      const record = Number.isFinite(prev) && prev > 0 ? prev : readKomRecord(rankRouteId(track.route.id), r.seg.id, { lenM: r.seg.endM - r.seg.startM })?.timeS ?? null;
      // Au simulateur : temps dit et affiché, jamais gardé ni annoncé comme record.
      const counted = !s.guest && !ride.simulated && !along.used;
      if (counted || (record !== null && r.timeS >= record)) announcer.segmentResult(r.seg.kind, r.timeS, record);
      if (counted && (record === null || r.timeS < record)) writeZonedTime('ar.segbest', rankRouteId(track.route.id), r.seg.id, r.timeS);
    }
    // Séquence HyperFrames (KOM / sprint) ; toast texte si les séquences sont coupées.
    // Rang solo : classé seul (1 sur 1), la séquence masque alors le bloc du rang ; en multijoueur le serveur fournit le vrai rang.
    if (s.guest) return;
    // Sommet d'une côte : photo automatique (caméra courante, sans l'interface).
    if (r.seg.kind === 'kom' && ride.summitPhotos.length < 6) {
      engine.renderManual();
      ride.summitPhotos.push(engine.renderer.domElement.toDataURL('image/jpeg', 0.85));
    }
    // Côte close au passage de l'arrivée : l'écran du sommet la montre déjà, pas de séquence par-dessus.
    if (summitShown) return;
    if (sequences.enabled) sequences.segment(r, s.name, rankRouteId(track.route.id), 1, 1, !ride.simulated);
    else hud.toast(`${t('segmentDone')} · ${r.seg.name} · ${Math.floor(r.timeS / 60)}:${String(Math.round(r.timeS % 60)).padStart(2, '0')}`);
  };
  // Sortie à plusieurs : salle d'attente et compte à rebours (course), panneau en direct, résultats, allure du groupe.
  let room: RideRoomUi | null = null;
  if (mp) {
    const net = mp.net;
    const voiceCfg = fetchVoiceConfig();
    // Monde ouvert : ni salle d'attente, ni départ, ni hôte (pas d'interface de sortie organisée).
    if (!mp.isPublic) {
      const roomUi = new RideRoomUi({
        hudRoot,
        net,
        track,
        mode: s.mode === 'race' ? 'race' : 'group',
        lang: getLang(),
        toast: (m) => hud.toast(m),
        voice: voiceCfg,
      });
      room = roomUi;
      // Course pas lancée : le coureur reste sur la grille (le serveur le tient immobile).
      roomUi.onHoldChange = (hold) => (ride.paused = hold);
      roomUi.onLeave = () => finish();
      roomUi.onFinish = () => void announcer.announce('finish', 'pa');
      // Vainqueur : bras levés en V au passage de la ligne, quelques secondes.
      roomUi.onWin = () => {
        avatar.setCelebrating?.(true);
        setTimeout(() => avatar.setCelebrating?.(false), 7000);
      };
    }
    // Télémétrie à 10 Hz : puissance mesurée (ou virtuelle pour un invité), rapport, direction.
    net.startTelemetry(() => ({ watts: ride.inputs.watts, cadence: ride.inputs.cadence, ...(ride.inputs.hr !== undefined ? { hr: ride.inputs.hr } : {}), gear: ride.gearIndex, steer: ride.steeringTarget * ride.dir }));
    net.on('connection', ({ state, code, reason }) => {
      if (code === COLLISION_VERSION_CLOSE) hud.toast(collisionVersionMessage(reason));
      // Réseau perdu : bandeau tant que la liaison n'est pas revenue (le serveur garde la place quelques secondes).
      const L = getLang() === 'fr';
      hud.setAlert(
        'net',
        state === 'reconnecting' || state === 'connecting'
          ? L ? 'Connexion au groupe perdue : reconnexion…' : tx('Lost connection to the group: reconnecting…')
          : state === 'disconnected'
            ? L ? 'Déconnecté du groupe' : tx('Disconnected from the group')
            : null,
      );
    });
    net.on('event', (ev) => {
      if (ev.kind === 'segmentEnd' && ev.riderId === net.selfId && !s.guest) {
        const seg = track.route.segments.find((x) => x.id === ev.segmentId);
        if (seg) sequences.segment({ seg, timeS: ev.timeMs / 1000, avgWatts: ride.avgWatts() }, s.name, rankRouteId(track.route.id), ev.rank, net.roster.size);
      } else if (ev.kind === 'chat') hud.addChat(net.roster.get(ev.riderId)?.name ?? '?', ev.text);
      else if (ev.kind === 'rideOn' && ev.to === net.selfId) hud.toast(rideOnMessage(net.roster.get(ev.from)?.name ?? '', getLang()));
      // Amis : arrivée (jeu chargé, il est sur la route) et départ annoncés.
      else if (ev.kind === 'join' && net.friendIds.has(ev.riderId)) hud.toast(getLang() === 'fr' ? `★ Ton ami ${ev.name} vient d'arriver` : tx`★ Your friend ${ev.name} just joined`);
      else if (ev.kind === 'leave' && net.friendIds.has(ev.riderId)) {
        // Parti pendant le chargement : il n'avait pas été annoncé, son départ non plus.
        const r = net.roster.get(ev.riderId);
        const who = r && !r.loading ? r.name : '';
        if (who) hud.toast(getLang() === 'fr' ? `Ton ami ${who} est parti` : tx`Your friend ${who} left`);
      }
      else if (ev.kind === 'results') {
        const top = ev.results.filter((r) => r.rank > 0).sort((a, b) => a.rank - b.rank);
        void sequences.podium(top.map((r) => ({ name: r.name, timeS: r.timeMs / 1000, color: net.roster.get(r.riderId)?.avatar.jersey ?? '#ffd23f' })));
      }
    });
    // Chat vocal LiveKit (micro coupé à l'arrivée, V pour parler) et Ride On depuis la liste.
    voice = new VoiceChat();
    // Repli Discord : lien du salon proposé quand LiveKit est absent ou échoue.
    voice.onState = (st, detail) => void voiceCfg.then((cfg) => hud.setVoice({ connected: st === 'connected', micOn: phoneMic.linked ? phoneMic.on : (voice?.micOn ?? false), phone: phoneMic.linked, ...(detail ? { detail } : {}), discordUrl: cfg.discordInvite }));
    void voice.connect(net.roomId);
    // Monde ouvert : on n'entend que les coureurs proches.
    if (mp.isPublic && mp.proximity) {
      const near = mp.proximity;
      voice.setProximity({ distanceOf: (id) => mp?.distanceTo(id) ?? null, nearM: near.voiceNearM, farM: near.voiceFarM });
    }
    hud.onRideOn = (id) => {
      net.rideOn(id);
      hud.toast(`👍 → ${net.roster.get(id)?.name ?? ''}`);
    };
    mp.onCompanion((c) => {
      if (c.kind === 'shift') onShift(c.action);
      else if (c.kind === 'pause' || c.kind === 'resume') togglePause();
      else if (c.kind === 'camera') rig.setMode(c.camera);
      else if (c.kind === 'fan') input.setFan?.(c.percent);
      else if (c.kind === 'chat') net.chat(c.text);
      else if (c.kind === 'rideOn') net.rideOn(c.to);
    });
  }
  // Départ : intro + compte à rebours HyperFrames, la sortie démarre au « go » (?nointro pour les tests).
  // Course en ligne : le départ est donné par le serveur (compte à rebours synchronisé), pas par l'intro.
  /** Écran « Préparation de la sortie » retiré : le jeu est visible (le compte à rebours du chrono attend ce moment). */
  let markRideShown = () => {};
  const rideShown = new Promise<void>((r) => (markRideShown = r));
  /** Contre-la-montre : compte à rebours de 10 s sur l'horloge de la rampe, gros chiffres et bips les 5 dernières. */
  const ttCountdown = (ramp: StartRamp) => {
    ride.paused = true;
    void rideShown.then(() => waitForStart('tt')).then(() => runTtCountdown(ramp));
  };
  const runTtCountdown = (ramp: StartRamp) => {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;pointer-events:none;z-index:40';
    document.body.appendChild(el);
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
    } catch {
      ctx = null;
    }
    const beep = (long: boolean) => {
      if (!ctx) return;
      const o = ctx.createOscillator();
      const gain = ctx.createGain();
      o.frequency.value = long ? 1320 : 880;
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (long ? 0.9 : 0.25));
      o.connect(gain).connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + (long ? 0.9 : 0.25));
    };
    const t0 = performance.now();
    const TOTAL_S = 10;
    let shown = -1;
    const tick = () => {
      const left = TOTAL_S - (performance.now() - t0) / 1000;
      ramp.setClock(left);
      const n = Math.ceil(left);
      if (n !== shown) {
        shown = n;
        if (left > 0 && n <= 5) {
          el.innerHTML = `<div class="mp-countdown">${n}</div>`;
          beep(false);
        }
      }
      if (left <= 0) {
        el.innerHTML = `<div class="mp-countdown go">${getLang() === 'fr' ? 'Partez !' : tx('Go!')}</div>`;
        beep(true);
        ride.paused = false;
        setTimeout(() => {
          el.remove();
          void ctx?.close();
        }, 1500);
        return;
      }
      requestAnimationFrame(tick);
    };
    tick();
  };
  const playIntro = () => {
    if (startRamp) return ttCountdown(startRamp);
    ride.paused = true;
    const intro = () =>
      sequences
        .intro({ season: s.season, riders: peloton.riders.length + 1, rideType: s.mode })
        .finally(() => (ride.paused = false));
    // Course locale contre les IA : départ donné par le joueur, une fois installé (bouton « Lancer la course »).
    if (s.mode === 'race' && !mp && (peloton.riders.length || trackEvent)) void rideShown.then(() => waitForStart('race')).then(intro);
    else void intro();
  };
  // Écran de départ ouvert au clic sur « Rouler » : la sortie attend que le joueur valide ses capteurs.
  const check = startCheck;
  startCheck = null;
  const wantsIntro = !params.has('nointro') && !(mp && s.mode === 'race') && !mp?.isPublic;
  if (check && wantsIntro) {
    // Sortie en pause tant que l'écran est là ; l'intro (qui la relance) part à la validation.
    ride.paused = true;
    void check.confirmed.then(playIntro);
  } else if (check && room) {
    // Course : l'écran des capteurs reste par-dessus le salon (le serveur tient le coureur sur la grille) ; il se
    // ferme de lui-même au départ donné par le serveur, s'il n'a pas été validé avant.
    const onHold = room.onHoldChange;
    room.onHoldChange = (hold) => {
      onHold?.(hold);
      if (!hold) check.close();
    };
  } else if (wantsIntro) {
    // Monde ouvert : pas d'intro ni de compte à rebours — le coureur est déjà dans la salle (parfois dans la roue d'un ami) et doit rouler tout de suite.
    playIntro();
  }
  // Montée : annonce de chaque lacet numéroté ; arrivée au sommet d'un itinéraire aller simple.
  // Ressenti route du home trainer : motif envoyé à l'image en cours (montré au compagnon), alerte « très fort » déjà donnée.
  let roadFeelNow: ReturnType<typeof roadFeelFor>['surface'] = 'off';
  let roadFeelWarned = false;
  const hairpins = new HairpinWatcher(nav ? undefined : track.route.hairpins);
  let summitShown = false;
  const reachSummit = () => {
    summitShown = true;
    if (raceVoice) void announcer.announce('finish', 'pa');
    routeTimer.finish(ride.elapsedS);
    // Côte qui finit au bout de la route : close avant la pause (sinon absente du bilan, du défi et des trophées).
    ride.closeSegmentAtFinish();
    ride.state.distM = track.length;
    // Course finie au bout de la route (chrono, étape du tour) : classée avant la pause, qui arrête le relevé.
    if (peloton.riders.length) directeurTalk(0);
    if (komSeg && komSeg.endM >= track.length - 5) challenge?.update(0, Math.max(track.length, komSeg.endM) - startD, ride.elapsedS);
    ride.state.speedMs = 0;
    ride.paused = true;
    // Pied à terre (voir standDown) : la caméra de poursuite tourne sur le côté pour le montrer.
    rig.showArrival(true);
    hud.setVisible(false);
    input.sendTrainer({ kind: 'simulation', gradePercent: 0 });
    input.setRoadFeel?.({ surface: 'off', intensityPercent: 0 });
    const kom = ride.segmentResults.filter((r) => r.seg.kind === 'kom').at(-1);
    const stats = summitStats({
      elapsedS: ride.elapsedS,
      distanceM: ride.state.distM - startD,
      elevationGainM: ride.elevationGainM,
      avgWatts: ride.avgWatts(),
      massKg: s.massKg,
      ...(kom ? { kom: { name: kom.seg.name, timeS: kom.timeS, avgWatts: kom.avgWatts, climbM: track.sample(kom.seg.endM).y - track.sample(kom.seg.startM).y, recordS: readKomRecord(rankRouteId(track.route.id), kom.seg.id, { lenM: kom.seg.endM - kom.seg.startM })?.timeS ?? null } } : {}),
    });
    const flat = !!tour && !track.route.segments.some((g) => g.kind === 'kom' && g.endM > track.length - 300);
    showSummit(ui, { routeName: track.route.name, altitudeM: track.sample(track.length).y, stats, flat }, {
      onSummary: () => finish(),
      // XP, historique et records comptés comme à une fin normale, puis retour au menu.
      onMenu: () => {
        finish();
        teardown(false);
      },
    });
  };
  // Temps classés (sortie solo) : montées, sprints et parcours entier, pris du départ (0 m) jusqu'à
  // l'arrivée ou sur chaque tour complet, envoyés à chaque tour et à la fin. Pas en invité, en groupe (la salle les
  // enregistre), en séance ERG, en monde ouvert ni sur un itinéraire dessiné.
  const ranked = !aidedLaps && !s.guest && !mp && !nav && !workout && !track.route.id.startsWith(ITINERARY_PREFIX);
  const routeTimer = new RouteTimer(startD === 0 && !challenge);
  let sentSegments = 0;
  let sentRouteTimes = 0;
  // Un envoi par temps du parcours (chaque tour d'une boucle, dès la ligne passée), avec les
  // montées et sprints faits depuis l'envoi précédent.
  const sendEfforts = () => {
    // Sortie au simulateur (touches +/−) : aucun temps envoyé aux classements.
    // Porté par « Rouler avec » : rien pour les classements (seul ton propre effort compte).
    if (!ranked || ride.simulated || along.used) return;
    do {
      const segs = ride.segmentResults.slice(sentSegments);
      const routeS = routeTimer.times[sentRouteTimes];
      if (!segs.length && routeS === undefined) return;
      sentSegments = ride.segmentResults.length;
      if (routeS !== undefined) sentRouteTimes++;
      void postRideEfforts({
        // départ déplacé sur une boucle : mêmes montées et même tour, classés avec la boucle
        routeId: rankRouteId(track.route.id),
        rideId: String(ride.startT),
        segments: segs.map((r) => {
          const splitsMs = splitRec.splitsFor(r);
          return { segmentId: r.seg.id, elapsedMs: Math.round(r.timeS * 1000), ...(splitsMs ? { splitsMs } : {}) };
        }),
        ...(routeS !== undefined ? { routeTimeMs: Math.round(routeS * 1000) } : {}),
      });
    } while (sentRouteTimes < routeTimer.times.length);
  };
  ride.onLap = (lap) => {
    const done = routeTimer.lap(ride.elapsedS);
    // Vélodrome : un tour toutes les 20 s, le speaker ne l'annonce pas.
    if (!isTrackRoute(track.route.id)) void announcer.announce('lap', 'pa');
    const fr = getLang() === 'fr';
    // Épreuve de piste : le tableau donne déjà les tours et les temps.
    if (!trackEvent && !livePursuit) hud.toast(done ? `${t('lap')} ${lap - 1} · ${fmtLapTime(done.timeS)}${done.best ? (fr ? ' · meilleur tour' : tx(' · best lap')) : ''}` : `${t('lap')} ${lap}`);
    if (!aidedLaps) ghost.lap(ride.elapsedS, ride.state.distM);
    friendGhost?.lap(ride.elapsedS);
    lapPost?.lap();
    const lt = lapTarget?.lap(ride.elapsedS);
    if (lt && lapTarget) setTimeout(() => hud.toast(lapTargetText(lt, lapTargetName(lapTarget!.kind, fr), fr), true), 2500);
    sendEfforts();
  };

  // Fin de sortie : écran de stats par-dessus la scène figée. « Reprendre » relance la sortie (solo) ;
  // « Nouvelle sortie » et « Quitter » rendent la main au menu. XP, historique et records sont
  // enregistrés à chaque fin (sans double compte si la sortie a été reprise).
  const recordsBefore = readPowerRecords();
  // Sorties précédentes sur ce parcours (tout l'historique) pour « vs la dernière fois ».
  let pastRides: RideHistoryEntry[] = [];
  void rideHistory
    .rides({ routeId: track.route.id })
    .then((list) => (pastRides = list.map((r) => ({ routeId: r.routeId ?? track.route.id, date: r.startedAt, distanceM: r.distanceM, movingS: r.movingS, avgSpeedKmh: r.avgSpeedKmh ?? 0, avgWatts: r.avgWatts ?? 0, np: r.np ?? 0 }))))
    .catch(() => undefined);
  let credited: { distanceM: number; elevationM: number; movingS: number; workKJ: number } | undefined;
  const fileStem = () => `allez-robert-${new Date(ride.startT).toISOString().slice(0, 16).replace(/[:T]/g, '-')}`;
  const fitBytes = () => rideToFit(ride, { name: `Allez Robert ! — ${track.route.name}`, massKg: s.massKg, ftp: s.ftpWatts, ...(source.originL93 ? { originL93: source.originL93 } : {}), skipStrava: s.skipStrava });
  const saver = new RideSaver();
  const teardown = (autostart: boolean) => {
    // Second clic pendant l'attente de l'enregistrement.
    if (disposed) return;
    disposed = true;
    music.setHushed(false);
    friendClimb?.dispose(engine.scene);
    videoOverlay.provider = null;
    videoOverlay.profileProvider = null;
    hudMirror.clear();
    sensorsCheck?.close();
    rig.dispose();
    v3?.dispose();
    engine.renderer.setAnimationLoop(null);
    const raceHtml = room?.summaryHtml() ?? '';
    room?.dispose();
    campers?.dispose();
    clearInterval(sourcesTimer);
    clearInterval(sensorTimer);
    document.removeEventListener('visibilitychange', onVisibilityWake);
    background.stop();
    void mp?.dispose();
    void voice?.disconnect();
    coach?.voice.stop();
    directorVoice.stop();
    raceMoto?.dispose();
    raceGaps?.dispose();
    trackEvent?.dispose();
    livePursuit?.dispose();
    trackStage?.dispose();
    startRamp?.dispose();
    lapPost?.dispose();
    pacer?.dispose(engine.scene);
    releaseNearFade();
    tutorial?.stop();
    audio.dispose();
    input.sendTrainer({ kind: 'simulation', gradePercent: 0 });
    input.setRoadFeel?.({ surface: 'off', intensityPercent: 0 });
    const url = new URL(location.href);
    if (autostart) {
      url.searchParams.set('autostart', '1');
      // Tour à étapes : on repart sur l'étape à courir (la suivante, ou la même si elle n'est pas finie).
      const stage = tour && nextStage(tour);
      if (stage) {
        url.searchParams.set('route', stage.routeId);
        s.routeId = stage.routeId;
        saveSettings(s);
      }
      // « Nouvelle sortie » : départ direct, mais avec l'écran des capteurs comme une sortie lancée du menu.
      markStartCheckNext();
    } else {
      url.searchParams.delete('autostart');
      // « Quitter » : on revient dans le menu (onglet Rouler), pas sur la vidéo d'accueil et son bouton.
      sessionStorage.setItem(AFTER_RIDE_KEY, '1');
    }
    // Quitter attend l'écriture de l'historique (au plus 5 s). Écrite (ou trop courte) : plus rien à récupérer, le
    // brouillon est effacé. Sinon il reste, et la sortie est proposée au prochain passage par le menu.
    void saver
      .settled(5000)
      .then(async (state) => {
        if (state === 'failed' || state === 'saving') {
          await withTimeout(draft?.flush() ?? Promise.resolve(), 2000, undefined);
          draft?.stop();
        } else await withTimeout(draft?.discard(ride.startT) ?? Promise.resolve(), 2000, undefined);
      })
      .finally(() => (location.href = url.toString()));
  };
  /** Bilan du test FTP (écran de fin) : résultat, choix, puissance seconde par seconde, consignes, historique. */
  const ftpReportOf = (w: WorkoutController) => {
    const samples = w.powerSamples;
    const hrs = ride.records.map((r) => r.hr ?? 0).filter((h) => h > 0);
    const cads = ride.records.map((r) => r.cadence ?? 0).filter((c) => c > 0);
    let t = 0;
    const steps = w.workout.steps.map((st) => {
      const a = stepTargetWatts(st, 0, ftpOutcome.oldFtp);
      const b = stepTargetWatts(st, 1, ftpOutcome.oldFtp);
      const row = { startS: t, durationS: st.durationS, target: a === null || b === null ? null : ([a, b] as [number, number]) };
      t += st.durationS;
      return row;
    });
    const held = w.kind === 'ftp20' ? null : Math.max(0, w.position.stepIndex - 1);
    return buildFtpReport({
      protocol: w.kind as FtpTestProtocol,
      name: w.workout.name,
      result: ftpOutcome.result,
      decision: ftpOutcome.decision,
      oldFtp: ftpOutcome.oldFtp,
      massKg: s.massKg,
      samples: [...samples],
      steps,
      effortStartS: w.effortStart,
      stepsHeld: held,
      maxHr: hrs.length ? Math.max(...hrs) : null,
      avgCadence: cads.length ? cads.reduce((x, c) => x + c, 0) / cads.length : null,
      history: ftpOutcome.history,
      now: Date.now(),
    });
  };
  const rideKind: RideKind = workout ? (isFtpTestKind(workout.kind) ? 'ftp_test' : 'workout') : s.mode === 'race' ? 'race' : mp ? 'group' : 'free';
  const rideWorkout = workout ? { workoutId: workout.kind === 'library' ? (s.workoutPreset ?? null) : workout.kind === 'file' ? null : `ftp.${workout.kind}`, workoutName: workout.workout.name } : {};
  // Brouillon de la sortie (toutes les 30 s et à la fermeture de la page) : récupérable au lancement suivant
  // si la sortie ne se termine pas normalement (onglet fermé, plantage). Mesures enregistrées dans l'historique
  // à la dernière fin de sortie : une sortie terminée puis quittée n'a rien à récupérer.
  let draftRecorded: number | undefined;
  const draft = s.guest
    ? null
    : new DraftWriter(defaultDraftStore(), () => ({
        startT: ride.startT,
        name: track.route.name,
        routeId: track.route.id,
        kind: rideKind,
        ...rideWorkout,
        ftpWatts: s.ftpWatts,
        massKg: s.massKg,
        skipStrava: s.skipStrava,
        ...(source.originL93 ? { originL93: { x: source.originL93.x, y: source.originL93.y } } : {}),
        elapsedS: ride.elapsedS,
        distanceM: ride.state.distM - startD,
        elevationM: ride.elevationGainM,
        lapTimes: ride.lapTimes,
        simulated: ride.simulated,
        ...(credited ? { credited } : {}),
        ...(draftRecorded !== undefined ? { recordedCount: draftRecorded } : {}),
        records: ride.records,
      }));
  /** Bilan de fin à l'écran (« Reprendre » le referme) : la sortie ne se termine pas une seconde fois depuis le téléphone. */
  let summaryUp = false;
  const finish = () => {
    summaryUp = true;
    challengeEndDue = false;
    challengeEnded = !!challengeResult;
    // Test FTP quitté en cours : il se termine (la voix dit le résultat) ; sinon la voix redit le bilan.
    const ftpTestRide = !!workout && isFtpTestKind(workout.kind);
    const ftpEndedBefore = ftpTestRide && !!workout?.ended;
    // Course encore en cours au moment de terminer : c'est un abandon (le bilan le dit).
    const racingAtEnd = !!room?.racing;
    workout?.stop();
    // Le choix se fait sur le bilan : la fenêtre de fin de test se ferme.
    closeFtpResult?.();
    closeFtpResult = null;
    if (coach && ftpEndedBefore) coach.voice.say(coach.logic.report({ ftp: ftpOutcome.result?.newFtp ?? null, massKg: s.massKg, decision: ftpOutcome.decision }));
    ride.paused = true;
    hud.setVisible(false);
    trackEvent?.setVisible(false);
    livePursuit?.setVisible(false);
    raceGaps?.set(null);
    input.sendTrainer({ kind: 'simulation', gradePercent: 0 });
    input.setRoadFeel?.({ surface: 'off', intensityPercent: 0 });
    const done = { distanceM: ride.state.distM - startD, elevationM: ride.elevationGainM, movingS: ride.elapsedS, workKJ: ride.workKJ };
    // Invité : ni XP compétitive, ni segments, ni FIT.
    const xp = s.guest
      ? undefined
      : awardRide(done, credited, {
          segments: ride.segmentResults.length,
          koms: ride.segmentResults.filter((r) => r.seg.kind === 'kom').length,
          routeId: track.route.id,
          routeFinished: !nav && reachedFinish(track.route.loop, ride.dir, ride.state.distM, track.length),
          raceRank: room?.selfRank() || trackEvent?.myRank() || 0,
        });
    if (!s.guest) credited = done;
    sendEfforts();
    const stats = rideStats(ride.records, { ftp: s.ftpWatts, elevationGainM: ride.elevationGainM, elapsedS: ride.elapsedS });
    // Téléphone compagnon : le bilan de la sortie, puis le fichier .fit à la demande (commande « rideFile »).
    lastRideSummary = {
      routeName: track.route.name,
      distanceM: stats.distanceM,
      movingS: stats.movingS,
      elevationM: stats.elevationGainM,
      avgWatts: stats.avgWatts,
      np: stats.np,
      avgSpeedKmh: stats.avgSpeedKmh,
      kcal: stats.kcal,
      laps: [...routeTimer.times],
      notes: pacer ? [pacer.verdict(getLang() === 'fr')] : [],
      ...(ride.records.length > 1 ? { fileName: `${fileStem()}.fit` } : {}),
    };
    companion.sendEvent({ kind: 'rideSummary', summary: lastRideSummary });
    // Invité ou simulateur : aucun record de puissance.
    const records = s.guest || ride.simulated ? { previous: recordsBefore, beaten: [] } : updatePowerRecords(stats.curve, recordsBefore);
    const previous = s.guest
      ? null
      : previousComparable(pastRides, { routeId: track.route.id, date: ride.startT, distanceM: stats.distanceM, movingS: stats.movingS, avgSpeedKmh: stats.avgSpeedKmh, avgWatts: stats.avgWatts, np: stats.np });
    // Historique d'entraînement : la sortie, ses mesures et sa séance (une sortie reprise remplace la précédente).
    // État de la sauvegarde, montré sur le bilan : écrite, trop courte (moins d'une minute), en échec ou invité.
    let saved: SaveState | Promise<SaveState> = s.guest ? 'guest' : 'too_short';
    if (!s.guest && ride.records.length >= 60) {
      // Photographie de la sortie à cet instant : l'écriture peut attendre la précédente (« Reprendre » puis nouvelle fin).
      const samples = ride.records.slice();
      const entry = {
        startT: ride.startT,
        name: track.route.name,
        routeId: track.route.id,
        kind: rideKind,
        ...rideWorkout,
        durationS: Math.max(ride.elapsedS, ((samples.at(-1)?.t ?? ride.startT) - ride.startT) / 1000),
        movingS: ride.elapsedS,
        distanceM: done.distanceM,
        elevationM: done.elevationM,
        ftpWatts: s.ftpWatts,
        samples,
        noPowerRecords: ride.simulated,
      };
      const saving = saver.save(() => rideHistory.recordRide(entry));
      saved = saving;
      // Brouillon marqué « enregistré » seulement une fois l'écriture réussie ; il ne restera alors à récupérer que ce qui
      // serait roulé après « Reprendre ».
      void saving.then((state) => {
        if (state !== 'saved') return;
        draftRecorded = samples.length;
        void draft?.flush();
      });
    }
    const canResume = !mp;
    const rideEnd = rideEndOf({
      ftpTest: ftpTestRide,
      ftpHasResult: !!ftpOutcome.result,
      racingAtEnd,
      raceRank: room?.selfRank() || trackEvent?.myRank() || 0,
      challengeDone: !!challengeResult,
      workout: !!workout && !ftpTestRide,
      workoutFinished: !!workout?.position.finished,
      routeFinished: summitShown || (!nav && reachedFinish(track.route.loop, ride.dir, ride.state.distM, track.length)),
    });
    // XP déjà comptée (`credited`) écrite tout de suite dans le brouillon : une récupération ne la redonne pas.
    void draft?.flush();
    const L = getLang() === 'fr';
    const trophies = awardTrophies(
      {
        distanceM: done.distanceM,
        elevationGainM: done.elevationM,
        komsDone: ride.segmentResults.filter((r) => r.seg.kind === 'kom').length,
        recordsBeaten: records.beaten.length,
        rainSeen,
        nightSeen,
        openWorld: !!nav,
        draftS: ride.group.draftS,
        pulls: ride.group.pulls,
        workoutFinished: !!workout?.position.finished,
        guest: s.guest,
      },
      String(ride.startT),
    );
    const trophyXp = trophies.reduce((a, t) => a + t.xp, 0);
    const after = trophyXp && xp ? addXp(trophyXp) : null;
    // Bilan parlé à l'ouverture des statistiques : dans toutes les sorties (le reste de la voix de course ne sert qu'en course),
    // sauf le test FTP, dont le coach dit le bilan de la FTP.
    if (!ftpTestRide) announcer.summary({
      distanceKm: stats.distanceM / 1000,
      avgSpeedKmh: stats.avgSpeedKmh,
      records: records.beaten.length > 0,
      levelUp: !!xp?.levelUp,
      trophy: trophies.length > 0,
      previousSpeedKmh: previous?.avgSpeedKmh ?? null,
    });
    showRideSummary(
      ui,
      {
        ride,
        stats,
        routeName: track.route.name,
        ftp: s.ftpWatts,
        massKg: s.massKg,
        previous,
        records,
        withGroup: peloton.riders.length > 0 || !!mp || ride.group.draftS > 0,
        guest: s.guest,
        end: rideEndView(rideEnd, { fr: L, raceRank: room?.selfRank() || trackEvent?.myRank() || 0, oldFtp: ftpOutcome.oldFtp, canResume }),
        ...(raceForReport
          ? {
              race: raceReport({
                ...raceForReport,
                marks: raceForReport.segs,
                samples: ride.records,
                raceLengthM,
                lapM: track.route.loop ? track.length : null,
                massKg: s.massKg,
              }),
            }
          : {}),
        saved,
        trophies: trophies.map((t) => ({ name: tx(t.name[getLang()]), description: tx(t.description[getLang()]), xp: t.xp })),
        ...(challengeResult ? { challenge: challengeResult } : {}),
        ...(pacer ? { notes: [pacer.verdict(L)] } : {}),
        ...(ftpTestRide && workout ? { ftpTest: ftpReportOf(workout) } : {}),
        ...(xp
          ? {
              xp: {
                gained: xp.total + trophyXp,
                level: after?.level ?? xp.level,
                progress: after?.progress ?? xp.progress,
                levelUp: xp.levelUp,
                detail:
                  done.workKJ > 0
                    ? `${Math.round(1.2 * done.workKJ)} ${L ? 'effort' : tx('effort')} (${Math.round(done.workKJ)} kJ) · ${Math.round((4 * done.distanceM) / 1000)} ${tx('distance')}`
                    : `${Math.round((20 * done.distanceM) / 1000)} ${L ? 'distance' : tx('distance')} · ${Math.round(done.elevationM)} ${L ? 'dénivelé' : tx('climbing')} · ${Math.round((2 * done.movingS) / 60)} ${L ? 'temps' : tx('time')}`,
                unlocked: xp.unlocked.map((u) => tx(u.name[getLang()])),
                credits: xp.credits,
                won: xp.won.map((u) => tx(u.name[getLang()])),
              },
            }
          : {}),
      },
      {
        cardBlob: () => {
          const photo = ride.summitPhotos[0];
          return import('./ui/sharecard.ts').then((m) => m.shareCard(ride, { routeName: track.route.name, riderName: s.name, ftp: s.ftpWatts, ...(photo ? { photo } : {}) }));
        },
        onShareCard: async () => {
          const photo = ride.summitPhotos[0];
          const blob = await (await import('./ui/sharecard.ts')).shareCard(ride, { routeName: track.route.name, riderName: s.name, ftp: s.ftpWatts, ...(photo ? { photo } : {}) });
          download(new Uint8Array(await blob.arrayBuffer()), `${fileStem()}.png`, 'image/png');
        },
        onFit: () => download(fitBytes(), `${fileStem()}.fit`),
        onGpx: () => download(rideToGpx(ride, { name: `Allez Robert ! — ${track.route.name}`, ...(source.originL93 ? { originL93: source.originL93 } : {}) }), `${fileStem()}.gpx`, 'application/gpx+xml'),
        // Multijoueur : le serveur a pu terminer la sortie, on ne reprend pas.
        ...(mp
          ? {}
          : {
              onResume: () => {
                summaryUp = false;
                ui.innerHTML = '';
                hud.setVisible(true);
                trackEvent?.setVisible(true);
                livePursuit?.setVisible(true);
                ride.paused = false;
              },
            }),
        ...(ftpTestRide ? { onFtpDecision: keepFtp } : {}),
        onNewRide: () => teardown(true),
        onQuit: () => teardown(false),
        ...(s.guest
          ? {}
          : {
              onlineBox: (box: HTMLElement, onAccount: (state: AccountState) => void) =>
                void onlinePanel(box, ride, fitBytes, undefined, {
                  clientRideId: rideClientId(ride.startT),
                  kind: rideKind,
                  ...rideWorkout,
                  ftp: s.ftpWatts,
                  onAccount,
                  onSaved: () => void rideHistory.updateRide(rideClientId(ride.startT), { hasFit: true }),
                }),
              onFeedback: (f) => void rideHistory.updateRide(rideClientId(ride.startT), { feedback: f }),
            }),
      },
    );
  };
  /** Bilan du défi dû pendant une pause : il s'ouvre dès qu'on la quitte. */
  let challengeEndDue = false;
  /** Bilan déjà ouvert depuis la fin du défi (« Terminer » à la pause) : pas une seconde fois après « Reprendre ». */
  let challengeEnded = false;
  const endChallenge = () => {
    // Sommet : son écran mène déjà au bilan. Autre arrêt (bilan déjà ouvert) : rien à faire.
    if (disposed || summitShown || challengeEnded) return;
    if (!ride.paused) finish();
    else challengeEndDue = pauseOpen;
  };
  if (challenge) {
    challenge.counts = () => !ride.simulated;
    challenge.onDone = (r) => {
      challengeResult = r;
      if (raceVoice) void announcer.announce('finish', 'pa');
      const L = getLang() === 'fr';
      const t = `${Math.floor(r.timeS / 60)}:${String(Math.round(r.timeS % 60)).padStart(2, '0')}`;
      hud.toast(!r.counted ? `🏁 ${t} · ${L ? 'simulé, non retenu' : tx('simulated, not kept')}` : r.isRecord ? (r.previousS === null ? `🏁 ${t} · ${L ? 'premier record' : tx('first record')}` : `🏆 ${L ? 'Record battu' : tx('New record')} : ${t} (−${Math.round(r.previousS - r.timeS)} s)`) : `🏁 ${t} · ${L ? 'record' : tx('best')} ${Math.floor((r.previousS as number) / 60)}:${String(Math.round((r.previousS as number) % 60)).padStart(2, '0')}`);
      // Quelques secondes pour savourer, puis l'écran de fin.
      setTimeout(endChallenge, 4000);
    };
  }
  /** Écran de pause affiché (pas les autres arrêts : intro, salle d'attente, fin). */
  let pauseOpen = false;
  /** Dernier freinage avant virage signalé (ms). */
  let lastBrakeT = -Infinity;
  /** Écran des capteurs ouvert depuis la pause (mêmes blocs que « Prêt à rouler ? »). */
  let sensorsCheck: StartCheckHandle | null = null;
  /**
   * Capteurs depuis la pause : associer, reconnecter, passer au simulateur sans quitter la sortie (la source de la sortie
   * lit le même gestionnaire d'appareils, un capteur associé ici sert aussitôt). Invité : pas de capteurs, pas de bloc.
   * En course ou en groupe, la pause n'arrête que soi : l'écran marche pareil, les autres continuent.
   */
  const sensorsOption = (): { onOpen(): void; summary: { tone: 'ok' | 'info' | 'bad'; text: string } } | undefined => {
    const panel = devicePanel;
    if (!panel || s.guest) return undefined;
    const model = startCheckModel({ devices: panel.list() as CheckDevice[], live: panel.live?.(), simulatorOn: panel.simulatorOn(), loaded: true });
    return {
      summary: sensorsSummary(model, getLang() === 'fr'),
      onOpen: () => {
        sensorsCheck?.close();
        const check = openStartCheck(document.body, {
          panel,
          fr: getLang() === 'fr',
          inRide: true,
          // « Retour à la pause » : la pause est redessinée, avec l'état des capteurs à jour.
          onLeave: () => {
            if (sensorsCheck === check) sensorsCheck = null;
            if (pauseOpen && !disposed) showPauseScreen();
          },
        });
        sensorsCheck = check;
        // Bouton jaune : la sortie reprend tout de suite avec les capteurs associés.
        void check.confirmed.then(() => {
          if (sensorsCheck === check) sensorsCheck = null;
          if (pauseOpen && !disposed) togglePause();
        });
      },
    };
  };
  const setRideWeatherPreset = (preset: keyof typeof PAIR_WEATHER_VALUES) => {
    if (mp) return;
    rideWeather = { ...rideWeather, ...PAIR_WEATHER_VALUES[preset], evolving: false };
    weatherOverridden = true;
    condAcc = Infinity;
    companion.notify();
  };
  // « Couper tout le son » de la pause : jeu, voix et musique. Remettre le son d'où que ce soit (touche M, téléphone) rend tout.
  let allSoundOff = false;
  let spotifyStopped = false;
  const setAllSoundOff = (off: boolean) => {
    allSoundOff = off;
    if (audio.isMuted() !== off) audio.toggleMute();
    music.setHushed(off);
    if (musicSource() === 'spotify') {
      if (off) void spotify.nowPlaying().then((np) => {
        if (!np?.isPlaying || !allSoundOff) return;
        spotifyStopped = true;
        void spotify.toggleSmart();
      });
      else if (spotifyStopped) void spotify.toggleSmart();
    }
    if (!off) spotifyStopped = false;
    companion.notify();
  };
  const toggleGameSound = () => {
    if (!allSoundOff) return void audio.toggleMute();
    setAllSoundOff(false);
    // Bouton de la pause à jour quand le son revient par la touche M ou le téléphone.
    if (pauseOpen) showPauseScreen();
  };
  const showPauseScreen = () => {
    const sensors = sensorsOption();
    const elapsed = weatherElapsedS(rideWeather, ride.elapsedS, mp?.net.serverNow());
    const weather = weatherAt(rideWeather, elapsed);
    // En pleine course, « Terminer » = abandonner (classé DNF).
    showPause(ui, {
      ride: { elapsedS: ride.elapsedS, distanceM: ride.state.distM - startD, climbM: ride.elevationGainM },
      onResume: togglePause,
      onFinish: finish,
      onCompanion: () => companionQr().show(),
      allSound: { off: () => allSoundOff, toggle: () => setAllSoundOff(!allSoundOff) },
      ...(sensors ? { sensors } : {}),
      weather: {
        hour: weather.hour,
        preset: nearestPairWeather(weather),
        ...(!mp ? {
          onHour: (hour: number) => {
            // L'heure saisie s'applique maintenant, le temps déjà roulé reste compté.
            rideWeather = { ...rideWeather, hour: hour - ride.elapsedS / 3600 };
            condAcc = Infinity;
          },
          onPreset: setRideWeatherPreset,
        } : {}),
      },
      // Pour cette sortie seulement : le menu et la sortie suivante reprennent la saison des réglages.
      season: {
        value: world.env.state.season,
        onChange: (season) => {
          if (world.env.state.season !== season) world.setSeason(season);
        },
      },
      effects: {
        on: { ao: engine.quality.ao, bloom: engine.quality.bloom, taa: engine.quality.taa },
        onToggle: (k) => engine.rebuildPipeline({ ...engine.quality, [k]: !engine.quality[k] }),
      },
      // Panneaux montrés pendant la sortie : bascule immédiate, gardée dans les réglages (comme les boutons des panneaux).
      display: {
        hidden: s.hudHidden ?? [],
        onToggle: (ids, shown) => {
          const cur = new Set(s.hudHidden ?? []);
          for (const id of ids) {
            if (shown) cur.delete(id);
            else cur.add(id);
          }
          s.hudHidden = [...cur];
          saveSettings(s);
          hud.setHidden(s.hudHidden);
        },
        ...(ghost.hasBest || friendGhost ? { ghost: { shown: s.showGhost !== false, onToggle: (on: boolean) => setGhostShown(on) } } : {}),
      },
      ...(overlayAvailable() ? { overlay: { open: videoOverlay.isOpen, onToggle: () => void videoOverlay.toggle().then(() => pauseOpen && showPauseScreen(), () => undefined) } } : {}),
      ...(mp?.net.roomId ? { roomId: mp.net.roomId } : {}),
      ...(room?.racing ? { finishLabel: getLang() === 'fr' ? 'Abandonner la course' : tx('Abandon the race') } : {}),
    });
  };
  const togglePause = () => {
    ride.paused = !ride.paused;
    pauseOpen = ride.paused;
    if (ride.paused) showPauseScreen();
    else {
      hideHalo();
      // Reprise par une autre voie (cintre, compagnon) pendant que l'écran des capteurs est ouvert : il se referme.
      sensorsCheck?.close();
      sensorsCheck = null;
      ui.innerHTML = '';
      if (challengeEndDue) {
        challengeEndDue = false;
        finish();
      }
    }
  };
  // Home trainer ou capteur de puissance perdu : bandeau tant qu'il ne répond pas ; seul sur la route, la sortie se met
  // en pause au bout de 5 s (une seule fois par coupure) pour ne pas rouler en roue libre avec le chrono qui tourne.
  const sensorWatch = new SensorLossWatch(5);
  // Idées Tour du Pain : 0 W alors que les jambes tournent ; retour de veille du portable (capteurs relancés).
  const zeroWatch = new ZeroPowerWatch(15);
  const sleepWatch = new SleepDetector(15000);
  const sensorTimer = setInterval(() => {
    if (disposed) return;
    if (sleepWatch.tick()) {
      input.wake?.();
      hud.toast(getLang() === 'fr' ? 'Retour de veille : reconnexion des capteurs…' : tx('Back from sleep: reconnecting sensors…'), true);
    }
    const { alert, pause } = sensorWatch.tick(input.lostSensors?.() ?? [], !mp && !ride.paused);
    const zero = ride.paused ? null : zeroWatch.tick(ride.inputs);
    hud.setAlert('sensor', alert ? tx(alert[getLang()]) : zero ? tx(zero[getLang()]) : null);
    if (pause) togglePause();
  }, 1000);
  // Onglet revenu au premier plan après un long moment caché : mêmes relances (le navigateur a pu couper le Bluetooth).
  let hiddenAt = 0;
  const onVisibilityWake = () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 30000) input.wake?.();
  };
  document.addEventListener('visibilitychange', onVisibilityWake);
  /**
   * Demi-tour : on repart dans l'autre sens, à droite de la chaussée. Monde ouvert : nouveau
   * chemin ; itinéraire : on le remonte (pas en multijoueur, le serveur fait la course).
   */
  const uturn = () => {
    if (nav) {
      if (nav.uturn(ride.state.distM)) {
        ride.state.speedMs = Math.min(ride.state.speedMs, 3);
        hud.toast(getLang() === 'fr' ? '↶ Demi-tour' : tx('↶ U-turn'));
      }
    } else if (mp?.isPublic) {
      // Monde ouvert : le serveur décide (délai entre deux demi-tours) ; le jeu suit dès qu'il confirme le nouveau sens.
      mp.net.uturn();
    } else if (!mp && !workout) {
      ride.uturn();
      const L = getLang() === 'fr';
      hud.toast(ride.dir < 0 ? (L ? '↶ Demi-tour : à contresens de l’itinéraire' : tx('↶ U-turn: riding the route backwards')) : L ? '↷ Retour dans le sens de l’itinéraire' : tx('↷ Back on the route direction'));
    }
  };
  /**
   * Messages du groupe (façon NCT) : « À toi le relais » quand on passe en tête, « Le groupe reprend la tête »
   * quand un équipier repasse devant, « Ils s'organisent, ils reviennent sur toi ! » quand l'échappée fond.
   */
  const talk = new GroupTalk();
  /** Contre-la-montre en cours (cible du directeur sportif plus haute, conseils d'allure). */
  const dsTimeTrial = timeTrial;
  /** Ta puissance de chrono : tenable sur la durée prévue (même calcul que les IA, W′ moyen 80 J par watt de FTP). */
  const myTtWatts = ttPowerW(raceLengthM, s.ftpWatts, s.massKg, 80);
  /** Contre-la-montre : prochain repère du joueur (0, 1 = intermédiaires, 2 = arrivée, 3 = fini). */
  let ttMark = 0;
  const groupTalk = (dt: number) => {
    if (!peloton.riders.length || ride.dir < 0) return;
    let front = -Infinity;
    for (const r of peloton.riders) front = Math.max(front, r.state.distM);
    const line = talk.update(dt, ride.state.distM - front);
    if (line) hud.toast(tx(line[getLang()]));
    directeurTalk(dt);
  };
  /**
   * Directeur sportif (game/directeur.ts, idée NCT Ride) : dans l'oreillette en course et en sortie de groupe avec des
   * IA, et en contre-la-montre. Puissance cible d'après la FTP, attaques et défaillances, échappée, derniers mètres.
   * ?ds=0 pour le faire taire.
   */
  const directeur = new DirecteurSportif();
  /** Arrivée du contre-la-montre : classement (branché par le tour à étapes). */
  let onTimeTrialFinish = null as ((res: Array<{ name: string; t: number; me?: boolean }>) => void) | null;
  /** Course locale arrivée (étape du tour, contre-la-montre) : de quoi faire le bilan de course du résumé (game/raceReport.ts). */
  let raceForReport: { result: StageResult; segs: ReadonlyArray<{ kind: 'kom' | 'sprint'; name: string; atM: number; lengthM: number }>; riders: Record<string, { name: string; team?: string }> } | null = null;
  // Épreuve de piste finie : classement pour le bilan de course de l'écran de fin.
  if (trackEvent)
    trackEvent.onDone = () => {
      const result = trackEvent.report(track.route.name || track.route.id);
      if (result) raceForReport = { ...result, segs: [] };
      // Épreuve classée : le bilan s'ouvre après le podium (pas de tours à vide derrière).
      setTimeout(() => {
        if (!disposed && !ride.paused) finish();
      }, 12500);
    };
  const directorVoice = new DirectorVoice(() => audio.audio.voiceOut());
  const dsOn = new URLSearchParams(location.search).get('ds') !== '0';
  if (dsOn && peloton.riders.length) directorVoice.warm();
  const aiStates = new Map<string, string>();
  const directeurTalk = (dt: number) => {
    if (!dsOn || ride.paused) return;
    const attacks: string[] = [];
    const cracks: string[] = [];
    let ahead: number | null = null;
    let behind: number | null = null;
    for (const r of peloton.riders) {
      const prev = aiStates.get(r.id);
      const st = r.ai.state;
      if (prev !== undefined && prev !== st && Math.abs(r.state.distM - ride.state.distM) < 120) {
        if (st === 'attack') attacks.push(r.name);
        else if (st === 'cracked') cracks.push(r.name);
      }
      aiStates.set(r.id, st);
      const gap = r.state.distM - ride.state.distM;
      if (gap > 2 && (ahead === null || gap < ahead)) ahead = gap;
      if (gap < -2 && (behind === null || -gap < behind)) behind = -gap;
    }
    // Contre-la-montre : temps aux intermédiaires (1/3, 2/3) comparés aux IA parties avant, puis classement à l'arrivée.
    if (timeTrial && ttMark < 3) {
      const done = ride.state.distM - startD;
      const mark = ttMark < 2 ? (raceLengthM * (ttMark + 1)) / 3 : raceLengthM;
      if (done >= mark) {
        if (ttMark < 2) {
          const c = peloton.ttCheckpoint(ttMark, ride.elapsedS);
          const l = DirecteurSportif.checkpoint(c.deltaS, c.rival);
          hud.toast(`⏱ ${tx(l[getLang()])}`);
          if (dsOn) directorVoice.say(l);
        } else {
          const res = peloton.ttResults(s.name, ride.elapsedS);
          const rank = res.findIndex((x) => x.me) + 1;
          const best = res[0];
          const L = getLang() === 'fr';
          const gap = best && !best.me ? Math.round(ride.elapsedS - best.t) : 0;
          const l = DirecteurSportif.ttFinish(rank, gap, Math.round((res[1]?.t ?? ride.elapsedS) - ride.elapsedS), best?.name);
          hud.toast(`🏁 ${L ? l.fr : tx(l.en)}`);
          if (dsOn) directorVoice.say(l);
          onTimeTrialFinish?.(res);
          // Contre-la-montre seul (hors tour, dont l'étape est notée plus bas) : classement pour le bilan.
          if (!tour) {
            const id = (x: { name: string; me?: boolean }) => (x.me ? 'me' : x.name);
            raceForReport = {
              result: { kind: 'tt', route: track.route.name || track.route.id, times: Object.fromEntries(res.map((x) => [id(x), x.t])), order: res.map(id), marks: [] },
              segs: [],
              riders: Object.fromEntries(res.map((x) => [id(x), { name: x.name }])),
            };
          }
        }
        ttMark++;
      }
    }
    if (hallMood) {
      // Gradins : ils se lèvent sur les attaques, surtout là où passent les coureurs.
      hallMood.update(dt, { ftpFrac: ride.watts3s() / Math.max(s.ftpWatts, 1), speedMs: ride.state.speedMs, ...hallCrowd() });
      hallCheer(hallMood.level, avatar.root.position.x, avatar.root.position.z);
      // Course sans épreuve de piste (ou à plusieurs) : cloche et message quand le premier entre dans le dernier tour.
      if (!hallBelled && !trackEvent && !livePursuit && s.mode === 'race' && track.route.loop) {
        const lead = Math.max(ride.state.distM, ...(timeTrial ? [] : peloton.riders.map((r) => r.state.distM))) - startD;
        if (lead >= Math.max(15, raceLengthM - track.length)) {
          hallBelled = true;
          // Après le message du tour, qui s'affiche au même instant.
          setTimeout(() => hud.toast(getLang() === 'fr' ? 'Dernier tour !' : tx('Last lap!'), true), 300);
          ringBell(audio.isMuted() ? null : audio.audio.voiceOut());
        }
      }
    }
    // Tour à étapes : relevé du joueur, puis à l'arrivée l'étape est classée, sauvegardée et le podium s'affiche.
    if (tour && !tourStageSaved) {
      peloton.logRider('me', s.name, ride.state.distM, ride.elapsedS);
      if (ride.state.distM - startD >= raceLengthM) {
        tourStageSaved = true;
        const log = peloton.raceLog();
        if (log) {
          const result = stageResult(tourStageKind ?? 'road', track.route.name || track.route.id, log, ride.elapsedS);
          raceForReport = { result, segs: log.segs, riders: Object.fromEntries(tour.riders.map((r) => [r.id, { name: r.name, team: r.team }])) };
          tour = addStage(tour, result, peloton.fatigueOf());
          saveTour(tour);
          const t = tour;
          setTimeout(() => void showTourPanel(t, result), 2500);
        }
      }
    }
    const lines = directeur.update(dt, {
      watts3s: ride.watts3s(),
      ftpWatts: s.ftpWatts,
      gradePercent: sample.grade,
      timeTrial: dsTimeTrial,
      ...(dsTimeTrial ? { ttWatts: myTtWatts } : {}),
      gapAheadM: ahead,
      gapBehindM: behind,
      speedMs: ride.state.speedMs,
      remainingM: track.route.loop ? null : track.length - ride.state.distM,
      attacks,
      cracks,
    });
    directorVoice.muted = audio.isMuted();
    for (const l of lines) {
      hud.toast(`🎧 ${tx(l[getLang()])}`);
      directorVoice.say(l);
    }
  };
  /** Équipiers : allure du groupe en % de FTP (±5 %). */
  const changePace = (delta: number) => {
    if (!peloton.riders.length) return;
    peloton.paceFtpPct = Math.min(1.2, Math.max(0.5, (peloton.paceFtpPct ?? 0.75) + delta * 0.05));
    hud.toast(`${getLang() === 'fr' ? 'Allure du groupe' : tx('Group pace')} : ${Math.round(peloton.paceFtpPct * 100)} % FTP`);
  };
  hud.onGroupPace = changePace;
  const slowDown = () => {
    if (!peloton.riders.length) return;
    peloton.slowDown();
    hud.toast(getLang() === 'fr' ? '« Ralentissez ! »' : tx('“Ease up!”'));
  };
  /** « Attendez-moi » : les équipiers devant moi me laissent revenir (90 s). */
  const waitMe = () => {
    if (!peloton.riders.length) return;
    peloton.waitForMe();
    hud.toast(getLang() === 'fr' ? '« Attendez-moi ! »' : tx('“Wait for me!”'));
  };
  /** « Attaque ! » : l'équipier le plus frais attaque (touche A, compagnon). */
  const teamAttack = () => {
    if (!peloton.riders.length) return;
    const name = peloton.orderAttack();
    const L = getLang() === 'fr';
    hud.toast(name ? (L ? `« Vas-y ${name}, attaque ! »` : tx`“Go ${name}, attack!”`) : L ? 'Personne n’a assez de jus pour attaquer' : tx('Nobody has the legs to attack'));
  };
  /** « Roule pour moi » : l'équipier le plus frais vient rouler devant (touche E, compagnon). */
  const teamPull = () => {
    if (!peloton.riders.length) return;
    const name = peloton.orderPull();
    const L = getLang() === 'fr';
    hud.toast(name ? (L ? `« ${name}, roule pour moi ! » — reste dans sa roue` : tx`“${name}, pull for me!” — stay on the wheel`) : L ? 'Aucun équipier assez frais pour rouler' : tx('No teammate fresh enough to pull'));
  };
  /** Forme du peloton : auto → file indienne → deux files → bordure. */
  const cycleFormation = () => {
    if (!peloton.riders.length) return;
    const pref = peloton.cycleFormation();
    const L = getLang() === 'fr';
    hud.toast(`${L ? 'Forme demandée' : tx('Formation')} : ${{ auto: 'auto', single: L ? 'file indienne' : tx('single file'), double: L ? 'deux files' : tx('double paceline'), echelon: L ? 'bordure' : tx('echelon') }[pref]}`);
  };
  /** Photo : rendu immédiat puis lecture du canvas (sans l'interface). */
  const photo = () => {
    engine.renderManual();
    // Cadre, légende et filtre (ui/photoFrame.ts) ; la photo rejoint celles des sommets (bilan, partage, vidéo).
    const lang = getLang() === 'fr' ? 'fr' : 'en';
    const framed = framePhoto(engine.renderer.domElement, { place: source.name, route: track.route.name, km: ride.state.distM / 1000, lang });
    if (ride.summitPhotos.length < 12) ride.summitPhotos.push(framed);
    const jpg = atob(framed.split(',')[1] ?? '');
    const bytes = Uint8Array.from(jpg, (c) => c.charCodeAt(0));
    // Application Windows : directement dans Images\Allez Robert ; navigateur : téléchargement.
    download(bytes, `allez-robert-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.jpg`, 'image/jpeg');
    hud.toast('📷');
  };
  window.addEventListener('keyup', (e) => {
    if (e.key === 'x' || e.key === 'X') rig.lookBack = false;
  });
  onFocusLost(() => (rig.lookBack = false));
  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
    if ((e.key === 'r' || e.key === 'R') && !e.repeat && !e.ctrlKey && !e.metaKey && trackEvent?.relay) {
      e.preventDefault();
      trackEvent.relay();
      return;
    }
    if (nav && rig.mode !== 'free' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && choosing()) {
      e.preventDefault();
      nav.select(e.key === 'ArrowLeft' ? -1 : 1, ride.state.distM);
    }
    // Maj+P : filtre suivant du mode photo.
    if (e.shiftKey && (e.key === 'P' || e.key === 'p')) {
      hud.toast(`📷 ${cyclePhotoFilter(getLang() === 'fr' ? 'fr' : 'en')}`);
      return;
    }
    // Touches de la sortie (game/rideControls.ts) : la décision là-bas, l'exécution ici.
    const a = rideKeyAction(e);
    if (!a) return;
    const L = getLang() === 'fr';
    switch (a.kind) {
      case 'uturn':
        return uturn();
      case 'lookBack':
        rig.lookBack = true;
        return;
      case 'cycleCamera': {
        const m = rig.cycle();
        return hud.toast(t(m === 'free' ? 'freeCam' : m));
      }
      case 'camera':
        if (rig.mode !== a.mode) rig.setMode(a.mode);
        return hud.toast(t(a.mode === 'free' ? 'freeCam' : a.mode));
      case 'toggleHud':
        return hud.toggle();
      case 'mute':
        toggleGameSound();
        return;
      // Musique : B lecture / arrêt (Spotify s'il est connecté, sinon musique du jeu), N morceau suivant.
      case 'music':
        if (musicSource() === 'spotify') void spotify.toggleSmart().then((on) => hud.toast(on ? '♪ Spotify ▶' : '♪ Spotify ⏸'));
        else hud.toast(music.toggle() ? (L ? '♪ Musique activée' : tx('♪ Music on')) : L ? '♪ Musique coupée' : tx('♪ Music off'));
        return;
      case 'nextTrack':
        if (musicSource() === 'spotify') void spotify.next();
        else music.next();
        return;
      case 'chat':
        if (!mp) return;
        e.preventDefault();
        return hud.openChat((text) => mp?.net.chat(text));
      // V : micro du téléphone quand l'appli compagnon sert de micro, sinon celui de l'ordinateur.
      case 'mic':
        if (!voice) return;
        if (phoneMic.linked && companion.presence.phones) companion.sendEvent({ kind: 'phoneMic', on: !phoneMic.on });
        else
          void voice.toggleMic().then((on) => {
            hud.setVoice({ connected: true, micOn: on });
            if (voice?.micError) hud.toast(voice.micError);
          });
        return;
      // Équipiers : allure du groupe en % de FTP, « ralentissez », « attendez-moi », forme du peloton.
      case 'pace':
        return changePace(a.delta);
      case 'slowDown':
        return slowDown();
      case 'waitMe':
        return waitMe();
      case 'teamAttack':
        return teamAttack();
      case 'teamPull':
        return teamPull();
      case 'formation':
        return cycleFormation();
      case 'photo':
        return photo();
      case 'ghost':
        if (ghost.hasBest || friendGhost) setGhostShown(s.showGhost === false, true);
        return;
      // O : overlay par-dessus une vidéo (app de bureau, ou Picture-in-Picture du navigateur).
      case 'overlay':
        if (!overlayAvailable()) return hud.toast(L ? 'Overlay : app de bureau, Chrome ou Edge seulement' : tx('Overlay: desktop app, Chrome or Edge only'));
        void videoOverlay.toggle().then((open) => hud.toast(open ? (L ? 'Overlay ouvert (O pour le fermer)' : tx('Overlay open (O to close)')) : L ? 'Overlay fermé' : tx('Overlay closed')), () => hud.toast(L ? 'Overlay impossible à ouvrir' : tx('Could not open the overlay')));
        return;
      case 'skipBlock':
        return skipWorkoutBlock();
      case 'pause':
        e.preventDefault();
        return togglePause();
    }
  });

  // Téléphone, tablette : boutons de direction, de vitesses, de caméra et de pause (touches envoyées au clavier du jeu).
  if (isTouchDevice()) new TouchControls(document.body);

  const timer = new THREE.Timer();
  const background = new BackgroundClock((dt) => {
    if (!disposed) frame(dt, false);
  });
  timer.connect(document);
  const pos = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const sample = { x: 0, y: 0, z: 0, dirX: 1, dirZ: 0, grade: 0, d: 0 };
  const dustSample = { x: 0, y: 0, z: 0, dirX: 1, dirZ: 0, grade: 0, d: 0 };
  const eye = new THREE.Vector3();
  const hands = new THREE.Vector3();
  let hudAcc = 0;
  let remoteRiders: InterpolatedRider[] = [];
  let stageCamera = false;
  /** Compte à rebours d'un départ arrêté sur piste : le coureur reste immobile dans la porte, même si on pédale. */
  let heldAtStart = false;
  /** Coureurs présentés sous la poursuite avant le départ : les adversaires, puis moi. */
  const presentField = () => [
    ...(trackEvent instanceof TeamGame ? trackEvent.field() : []),
    ...peloton.riders.slice(0, 11).map((r) => ({ name: r.name, root: r.avatar.root as THREE.Object3D })),
    { name: s.name, root: avatar.root as THREE.Object3D },
  ];
  if (trackStage) trackStage.onPresent = (name) => setVerriereScreen(name ? { title: getLang() === 'fr' ? 'Au départ' : tx('On the start line'), big: name.split(' ').at(-1)!, lines: [name] } : null);
  // Chacun sa moitié de chaussée : le joueur ne passe pas sur celle de qui arrive en face (équipier, cycliste,
  // véhicule, autre joueur dans l'autre sens) ; voir lanes.ts.
  ride.oncoming = (d, dir, range) =>
    peloton.approaching(d, dir, range) ||
    (cyclists?.approaching(d, dir, range) ?? false) ||
    (dir > 0 && (traffic?.oncomingAhead(d, range) ?? false)) ||
    remoteRiders.some((r) => r.dir === -dir && facingWithin((r.unwrappedM - d) * dir, range));
  let prevHeading = Number.NaN;
  let bank = 0;
  // Monde ouvert : roues posées sur la chaussée du réseau (écart lissé au profil de l'itinéraire, et tangage).
  let roadDy = 0;
  let roadPitch = Number.NaN;
  /** Position affichée lissée dans les virages (voir LINE_PULL). */
  const linePos = new THREE.Vector3(Number.NaN, 0, 0);
  /**
   * Demi-tour : la physique repart d'un coup dans l'autre sens (itinéraire remonté, chemin inversé du monde
   * ouvert). Le coureur affiché, lui, le fait en roulant : un U à sa vitesse (avance, tourne vers la voie d'en
   * face sur UTURN_WIDTH_M au moins, s'incline), pendant que l'affichage reste en retard sur la physique le long
   * du tracé (showLag, m) ; ce retard se résorbe ensuite en roulant un peu plus vite (UTURN_CATCHUP de la vitesse).
   */
  const UTURN_WIDTH_M = 3;
  const UTURN_CATCHUP = 0.35;
  let turn: {
    /** angle parcouru sur le U (0 → π) */
    th: number;
    /** distance de la physique au moment du demi-tour */
    dFlip: number;
    fromHeading: number;
    delta: number;
    from: THREE.Vector3;
    fwdX: number;
    fwdZ: number;
    /** côté de la voie d'en face (unitaire) */
    sx: number;
    sz: number;
    /** largeur du U et avancée maximale (m) */
    w: number;
    reach: number;
  } | null = null;
  /** Retard de l'affichage sur la physique le long du tracé (m, ≥ 0) et écart restant à la sortie du U (m). */
  let showLag = 0;
  const lagOffset = new THREE.Vector3();
  const shownPos = new THREE.Vector3(Number.NaN, 0, 0);
  const shownDir = new THREE.Vector3();
  /** Caméra pendant un demi-tour : elle reste en place pendant que le vélo poursuit sa route et fait son arc, puis pivote doucement. */
  const camPos = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  let camTurn = false;
  let condAcc = Infinity;
  // Pour les trophées : pluie et nuit rencontrées pendant la sortie.
  let rainSeen = false;
  let nightSeen = false;
  // Panneau F3 : temps de chaque poste de l'image (ce qui n'est pas mesuré compte en « autre »). Hors de `frame` :
  // pas de fermeture recréée à chaque image.
  let tm = 0;
  const lap = (label: string | null) => {
    if (!frameStats.enabled) return;
    const now = performance.now();
    if (label) frameStats.add(label, now - tm);
    tm = now;
  };
  // Record du segment affiché au HUD (10 fois par seconde) : relu dans le stockage au plus toutes les 2 s.
  const komRecordSeen = { key: '', at: -Infinity, timeS: null as number | null };
  const komRecordS = (segId: string): number | null => {
    const now = performance.now();
    if (komRecordSeen.key !== segId || now - komRecordSeen.at > 2000) {
      komRecordSeen.key = segId;
      komRecordSeen.at = now;
      const seg = track.route.segments.find((g) => g.id === segId);
      komRecordSeen.timeS = readKomRecord(rankRouteId(track.route.id), segId, seg ? { lenM: seg.endM - seg.startM } : {})?.timeS ?? null;
    }
    return komRecordSeen.timeS;
  };
  const frame = (dt: number, render: boolean, manual = false) => {
    tm = performance.now();
    const steer = keyboard.update(dt);
    if (nav) {
      nav.update(ride.state.distM);
      track.route.roadWidthM = Math.max(3, nav.widthAt(ride.state.distM));
    }
    // Conditions sous les roues, 4 fois par seconde : heure et météo de la sortie (qui avancent ou
    // évoluent au fil du temps), revêtement, abri du vent, pluie.
    condAcc += dt;
    if (condAcc > 0.25) {
      condAcc = 0;
      // En salle : temps de la salle (horloge du serveur), le même ciel pour tous ; en solo : chrono de la sortie.
      const wNow = weatherAt(rideWeather, weatherElapsedS(rideWeather, ride.elapsedS, mp?.net.serverNow()));
      const envState = world.env.state;
      envState.hour = wNow.hour;
      envState.weather.clouds = wNow.clouds;
      envState.weather.rain = wNow.rain;
      envState.weather.fog = wNow.fog;
      envState.weather.windMs = wNow.windMs;
      envState.weather.windFrom = wNow.windFrom;
      // Rayons quand le soleil bas est dans le champ par ciel dégagé (pas en Poly).
      {
        sunDirection(wNow.hour, envState.season, lensSun);
        lensSunPos.copy(engine.camera.position).addScaledVector(lensSun, 1000).project(engine.camera);
        engine.camera.getWorldDirection(lensFwd);
        const inView = lensFwd.dot(lensSun) > 0 && Math.abs(lensSunPos.x) < 1.3 && Math.abs(lensSunPos.y) < 1.3;
        const low = THREE.MathUtils.smoothstep(lensSun.y, -0.02, 0.04) * (1 - THREE.MathUtils.smoothstep(lensSun.y, 0.25, 0.42));
        const rays = inView && !LOW_POLY ? low * (1 - wNow.clouds) * (1 - wNow.fog) * 0.35 : 0;
        engine.setLens(inView ? { x: lensSunPos.x * 0.5 + 0.5, y: 0.5 - lensSunPos.y * 0.5 } : null, rays);
      }
      // Île de Robert (mode Poly) : vent de mer plus fort près de la côte, brume du matin sur la lagune, averses
      // passagères sous un ciel chargé.
      if (LOW_POLY && source.id === 'ile-de-robert') {
        const p = track.positionAt(ride.state.distM, 0, sample);
        const islandMood = islandWeather(p.x, p.z, wNow.hour, ride.elapsedS, wNow.clouds, (x, z) => world.terrain.heightAt(x, z));
        envState.weather.windMs = wNow.windMs * islandMood.wind;
        envState.weather.fog = Math.max(wNow.fog, islandMood.fog);
        envState.weather.rain = Math.max(wNow.rain, islandMood.rain);
        wNow.windMs = envState.weather.windMs;
      }
      // Sans route réaliste (low poly, ?routefx=0), aucun matériau ne demande de reflet : pas de passe SSR.
      engine.setWetReflections(ROAD_FX && !LOW_POLY && envState.weather.rain > 0.05);
      ride.setWind(wNow.windMs, wNow.windFrom);
      const here = track.positionAt(ride.state.distM, ride.lateral, sample);
      const t = world.terrain.getTile(...world.terrain.tileCoord(here.x, here.z));
      ride.surface = nav?.surfaceAt(ride.state.distM) ?? track.surfaceAt(ride.state.distM) ?? roadSurfaceAt(t, here.x, here.z, ride.surface);
      ride.shelter = windShelterAt(t, here.x, here.z, here.dirX, here.dirZ);
      ride.rain = world.env.state.weather.rain;
      if (!ride.paused) {
        rainSeen ||= ride.rain > 0.2;
        nightSeen ||= world.nightFactor() > 0.6;
      }
      // Jantes lumineuses de l'atelier : pulsation plus marquée la nuit.
      rimGlow.night.value = 0.35 + 0.65 * world.nightFactor();
      // La nuit, la lune basse étirait les ombres des coureurs sur toute la chaussée (peu crédible et coûteux :
      // chaque coureur repasse dans chaque zone d'ombre). Ombres des coureurs et cyclistes coupées de nuit.
      const nightShadows = world.nightFactor() > 0.6;
      peloton.shadowRiders = nightShadows ? 0 : engine.quality.shadowRiders;
      if (cyclists) cyclists.shadowRange = nightShadows ? 0 : engine.quality.shadowRiders >= 8 ? 35 : engine.quality.shadowRiders > 0 ? 20 : 0;
    }
    if (workout) ride.ergTarget = workout.update(ride.elapsedS, ride.inputs.watts);
    else {
      if (warmupPending && !ride.paused) {
        warmupPending = false;
        const frW = getLang() === 'fr';
        warmup = createWarmup(warmupPref(), s.ftpWatts, frW ? 'fr' : 'en');
        warmupT0 = ride.warmupS;
        if (warmup) {
          warmup.onMessage = (m) => hud.toast(m);
          // Zone d'échauffement (world/warmupZone.ts) : le coureur pédale sur place sous le barnum, puis s'élance.
          ride.inPlace = true;
          warmupZone = new WarmupZone(track, ride.state.distM, ride.lateral, ride.dir, (x, z) => world.terrain.heightAt(x, z), { label: frW ? 'ZONE D’ÉCHAUFFEMENT' : 'WARM-UP ZONE' });
          engine.scene.add(warmupZone.group);
          window.addEventListener('keydown', onWarmupKey);
          setTimeout(() => warmup && hud.toast(frW ? 'Entrée : partir tout de suite' : 'Enter: start right away'), 9000);
        }
      }
      if (warmup) {
        // Horloge de l'échauffement : à part, hors temps de la sortie (RideSession.warmupS).
        ride.ergTarget = warmup.update(ride.warmupS - warmupT0, ride.inputs.watts);
        if (warmup.ended || warmupSkip) endWarmup();
      }
    }
    if (coach && workout && !ride.paused) {
      const w = workout;
      coach.voice.say(coach.logic.update({ elapsedS: w.workoutTime(ride.elapsedS), position: w.position, watts: ride.inputs.watts, cadence: ride.inputs.cadence, live: () => w.liveEstimate(), ended: w.ended }));
    }
    // Course au salon / compte à rebours : immobile sur la grille, à la place donnée par le serveur.
    if (room?.holding) {
      ride.paused = true;
      const me = mp?.net.getSelfSnapshot();
      if (me && !pilotCollision) {
        ride.state.distM = me.lap * track.length + me.distM;
        // Ma place sur la largeur aussi (start-grid.ts) : la direction envoyée au départ part de là.
        // Poursuite : à la corde, devant sa porte.
        ride.lateral = livePursuit ? TRACK_LANES.black : me.lateralM;
      }
    }
    lap('conditions');
    banners.setLap(ride.lap, s.mode === 'race' && !isOwnField(trackPlay) ? raceLaps : undefined);
    const prevD = ride.state.distM;
    // Ligne franchie en course : plus de pédalage, le coureur roule sur sa lancée.
    ride.update(dt, room?.finished ? coastInput : input, steer);
    if (along.state !== 'off' && !ride.paused && !ride.inPlace) {
      const ev = along.step(ride.state, along.targetId ? alongTarget(along.targetId) : null, ride.inputs.watts, dt);
      if (ev) {
        const L = getLang() === 'fr';
        const n = along.targetName;
        hud.toast(
          ev === 'dropped' ? (L ? `Lâché : pédale pour revenir avec ${n}` : tx`Dropped: pedal to get back with ${n}`)
          : ev === 'rejoined' ? (L ? `🔗 De nouveau avec ${n}` : tx`🔗 Back with ${n}`)
          : L ? 'Tu roules de nouveau seul' : tx('Riding on your own again'),
          true,
        );
        hud.rideWithId = along.targetId;
      }
    }
    if (pilotCollision && mp) ride.lateral = mp.reconcileCollisionPose(ride.state, ride.lateral, dt);
    // Ressenti route du home trainer (Tacx NEO) : motif du revêtement sous les roues, coupé en pause, à l'arrêt et après l'arrivée.
    const feel = roadFeelFor({ osmSurface: ride.surface, percent: s.roadFeelPercent, riding: !ride.paused && !room?.finished, speedMs: ride.state.speedMs });
    roadFeelNow = feel.surface;
    input.setRoadFeel?.(feel);
    if (!roadFeelWarned && roadFeelLevel(s.roadFeelPercent) === 'extreme' && input.roadFeelSupported?.()) {
      // Alerte une fois par sortie : intensité très forte réglée et trainer capable.
      roadFeelWarned = true;
      hud.toast(`${txAll(ROAD_FEEL_TEXT[getLang() === 'fr' ? 'fr' : 'en']).title} ${clampRoadFeel(s.roadFeelPercent)} % · ${txAll(ROAD_FEEL_TEXT[getLang() === 'fr' ? 'fr' : 'en']).extreme}`);
    }
    lap('physique');
    // Jeu chargé : arrivée annoncée aux autres. Monde ouvert : à la première image où l'on roule (le serveur place alors
    // le coureur dans la roue de son ami) ; sortie de groupe / course : dès la première image, salon d'attente compris.
    if (mp && (!mp.isPublic || !ride.paused)) mp.notifyReady();
    if (!ride.paused && ride.dir > 0) {
      const hp = hairpins.update(prevD, ride.state.distM);
      if (hp) hud.toast(hairpinToast(hp, getLang() === 'fr'), true);
      if (!summitShown && !nav && !mp && reachedFinish(track.route.loop, ride.dir, ride.state.distM, track.length)) reachSummit();
    }
    lapPost?.update(dt);
    if (pacer) {
      pacer.update(dt, ride.state.distM, ride.state.distM - pacerPrevD, ride.dir, ride.paused);
      pacerPrevD = ride.state.distM;
    }
    if (!ride.paused) {
      ghost.update(dt, ride.elapsedS, ride.state.distM);
      friendGhost?.update(dt, ride.elapsedS);
      const segRel = ride.segment ? ride.segment.progress * (ride.segment.seg.endM - ride.segment.seg.startM) : null;
      splitRec.update(ride.elapsedS, segRel);
      friendClimb?.update(dt, ride.elapsedS, segRel);
      const call = lapTarget?.update(ride.elapsedS, track.wrap(ride.state.distM));
      if (call && lapTarget) {
        const fr = getLang() === 'fr';
        hud.toast(lapTargetText(call, lapTargetName(lapTarget.kind, fr), fr), true);
      }
      challenge?.update(dt, ride.state.distM - startD, ride.elapsedS);
      tutorial?.update({ shifted, gradePercent: ride.gradePercent, inSegment: !!ride.segment, draft: ride.draft, distM: ride.state.distM - startD });
      if (mp) {
        // Prédiction locale + correction douce vers la position autoritaire du serveur.
        ride.draft = mp.selfDraft();
        // Monde ouvert : demi-tour confirmé par le serveur → le coureur repart dans l'autre sens.
        if (mp.isPublic) {
          const sd = mp.selfDir();
          if (sd !== null && sd !== ride.dir) {
            ride.uturn();
            hud.toast(ride.dir < 0 ? (getLang() === 'fr' ? '↶ Demi-tour' : tx('↶ U-turn')) : getLang() === 'fr' ? '↷ Demi-tour : retour dans le sens initial' : tx('↷ U-turn: back the original way'));
          }
        }
        if (!pilotCollision) ride.state.distM += mp.reconcileLocal(ride.dir, ride.state.distM, dt);
      } else {
        ride.draft = peloton.update(dt, { distM: ride.state.distM, lateral: ride.lateral, speedMs: ride.state.speedMs, watts: ride.inputs.watts, massKg: s.massKg, ftpWatts: s.ftpWatts, reversed: ride.dir < 0, headWindMs: ride.headWindMs, crossWindMs: ride.crossWindMs }, cyclists && ride.dir > 0 ? cyclists.sameWayBodies() : []);
        const behindDerny = trackEvent?.update(dt, ride.state.distM, ride.state.speedMs);
        heldAtStart = behindDerny?.speedMs === 0;
        trackLanes?.update(dt);
        if (behindDerny && ride.state.distM > behindDerny.maxDistM) {
          ride.state.distM = behindDerny.maxDistM;
          ride.state.speedMs = Math.min(ride.state.speedMs, behindDerny.speedMs);
        }
        // Américaine : élan du relais lancé à la main.
        if (behindDerny?.boostMs) ride.state.speedMs = Math.max(ride.state.speedMs, behindDerny.boostMs);
        if (trackEvent?.draft != null) ride.draft = trackEvent.draft;
        groupTalk(dt);
        // Fin du parcours : IA déjà rangées pied à terre sur la gauche ; le joueur glisse à leur droite pour finir.
        const minLateral = ride.dir > 0 ? peloton.playerMinLateral(ride.state.distM) : null;
        if (minLateral !== null && ride.lateral < minLateral) ride.lateral += (minLateral - ride.lateral) * (1 - Math.exp(-dt * 2));
      }
      // Relais : quelqu'un roule dans ma roue (0,5 à 4 m derrière, à moins d'un mètre de côté).
      const onWheel = (d: number, lat: number) => {
        const gap = ride.state.distM - d;
        return gap > 0.5 && gap < 4 && Math.abs(lat - ride.lateral) < 1;
      };
      ride.wheelFollowed = peloton.riders.some((r) => onWheel(r.state.distM, r.lateral)) || remoteRiders.some((r) => r.dir === ride.dir && onWheel(r.unwrappedM, r.lateralM));
      // Collisions : ni le joueur ni les IA ne traversent un autre coureur (les coureurs distants, imposés par le serveur, ne bougent pas).
      if (ride.dir > 0 && !(pilotCollision && mp)) {
        // IA rangées à l'arrivée : immobiles à leur place, hors séparation (le joueur passe à leur droite, voir plus haut).
        const mobile = peloton.riders.filter((r) => !r.uturn.active && !peloton.isParked(r));
        // Le joueur garde sa ligne : ce sont les IA qui s'écartent (ou qui sont retenues), jamais lui qui est déporté.
        const beforeD = ride.state.distM, beforeLateral = ride.lateral;
        // Celui que je rattrape, je le traverse (estompé, game/nearFade.ts) au lieu de le faire s'écarter d'un bond
        // ou d'être retenu derrière lui ; ?traverser=0 pour revenir à l'ancien comportement.
        const me: Body = { distM: beforeD, lateral: beforeLateral, speedMs: ride.state.speedMs, priority: true, passThrough: PASS_THROUGH };
        // Chaussée réelle du tronçon (et façades en pilote) : la séparation ne pousse pas une IA au-delà.
        const ais: Body[] = mobile.map((r) => {
          const b = (pilotCollision ?? sharedRoadCorridor()).steeringBounds(track, r.state.distM, r.state.speedMs, 1, aiBounds);
          return { distM: r.state.distM, lateral: r.lateral, speedMs: r.state.speedMs, minLateral: -b.left, maxLateral: b.right };
        });
        const far: Body[] = remoteRiders.filter((r) => r.dir === ride.dir).map((r) => ({ distM: r.unwrappedM, lateral: r.lateralM, speedMs: r.speedMs, fixed: true }));
        separateRiders([me, ...ais, ...far], roadHalfM(track.route.roadWidthM), dt);
        ride.state.distM = me.distM;
        ride.state.speedMs = me.speedMs;
        ride.lateral = me.lateral;
        if (pilotCollision) ride.constrainPosition(beforeD, beforeLateral, dt);
        mobile.forEach((r, i) => {
          const b = ais[i] as Body;
          const beforeD = r.state.distM, beforeLateral = r.lateral;
          r.state.distM = b.distM;
          r.state.speedMs = b.speedMs;
          r.lateral = pilotCollision ? pilotCollision.apply(track, beforeD, beforeLateral, r.state, b.lateral, roadHalfM(track.route.roadWidthM), dt) : b.lateral;
        });
        // Aucune IA entre la caméra de poursuite et mon coureur : elles doublent sur le côté ou restent en retrait.
        peloton.keepCameraClear({ distM: ride.state.distM, lateral: ride.lateral, speedMs: ride.state.speedMs }, dt);
      }
      // Abri derrière un tracteur ou une camionnette qui roule dans le même sens.
      if (traffic && ride.dir > 0) ride.draft = Math.max(ride.draft, traffic.draftFor(ride.state.distM, ride.lateral));
      if (cyclists) {
        const d = cyclists.update(dt, { distM: ride.state.distM, lateral: ride.lateral, speedMs: ride.state.speedMs }, engine.camera, peloton.riders.filter((r) => !r.uturn.active).map((r) => ({ distM: r.state.distM, lateral: r.lateral, speedMs: r.state.speedMs })), ride.dir);
        if (ride.dir > 0) ride.draft = Math.max(ride.draft, d);
      }
      // Contre-la-montre : pas d'aspiration pour le joueur non plus.
      if (timeTrial) ride.draft = 0;
    } else if (summitShown && !mp) {
      // Arrivée : sortie figée, mais les IA finissent leur course et vont se ranger pied à terre.
      peloton.settleAtFinish(dt);
    }
    lap('coureurs IA');
    remoteRiders = mp ? mp.render(dt, engine.camera, ride.state.distM) : [];
    if (livePursuit && !ride.paused) {
      const r = remoteRiders.find((x) => !x.isAI);
      livePursuit.update(dt, ride.elapsedS, ride.state.distM, r ? { name: r.name, distM: r.unwrappedM, speedMs: r.speedMs } : null);
    }
    if (!ride.paused) {
      trains.update(dt, ride.state.distM, ride.dir, ride.state.speedMs);
      // Public : il s'anime quand le coureur approche (style jeu vidéo).
      crowd?.update(ride.state.distM);
      if (traffic) {
        const push = traffic.yieldPush(ride.state.distM, ride.lateral, ride.dir);
        if (push) {
          const half = roadHalfM(track.route.roadWidthM);
          const beforeLateral = ride.lateral;
          ride.lateral = Math.max(-half, Math.min(half, ride.lateral + push * dt));
          if (pilotCollision) ride.constrainPosition(ride.state.distM, beforeLateral, dt);
        }
      }
      traffic?.update(dt, ride.state, [
        { distM: ride.state.distM, lateral: ride.lateral, speedMs: ride.state.speedMs },
        ...peloton.riders.map((r) => ({ distM: r.state.distM, lateral: r.lateral, speedMs: r.state.speedMs })),
        ...remoteRiders.map((r) => ({ distM: r.unwrappedM, lateral: r.lateralM, speedMs: r.speedMs })),
      ], ride.dir);
    }
    lap('trains, trafic');
    // Trajectoire d'affichage : virages pris en arc, cap progressif (la physique garde la distance sur le tracé).
    // Pendant et après un demi-tour : affichage en retard sur la physique (le vélo a fait son U en roulant).
    const lag = turn ? Math.max(0, (ride.state.distM - turn.dFlip) * ride.dir) : showLag;
    const shownD = ride.state.distM - ride.dir * lag;
    if (pilotCollision) track.positionAt(shownD, ride.lateral, sample);
    else track.linePositionAt(shownD, ride.lateral, ride.state.speedMs, sample);
    pos.set(sample.x, sample.y + 0.06, sample.z);
    // Sens de marche : après un demi-tour, on remonte l'itinéraire.
    dir.set(sample.dirX * ride.dir, 0, sample.dirZ * ride.dir);
    // Virages : position prédite selon le cap puis ramenée vers la trajectoire (voir LINE_PULL).
    if (!pilotCollision && !turn && !Number.isNaN(linePos.x) && dt > 0 && dt < 0.25 && Math.hypot(pos.x - linePos.x, pos.z - linePos.z) < 10) {
      const v = ride.state.speedMs;
      linePos.x += dir.x * v * dt;
      linePos.z += dir.z * v * dt;
      const k = 1 - Math.exp(-dt * LINE_PULL);
      linePos.x += (pos.x - linePos.x) * k;
      linePos.z += (pos.z - linePos.z) * k;
      const ex = linePos.x - pos.x;
      const ez = linePos.z - pos.z;
      const e = Math.hypot(ex, ez);
      if (e > LINE_MAX_DEV) {
        linePos.x = pos.x + (ex * LINE_MAX_DEV) / e;
        linePos.z = pos.z + (ez * LINE_MAX_DEV) / e;
      }
      pos.x = linePos.x;
      pos.z = linePos.z;
    } else linePos.copy(pos);
    const heading = Math.atan2(sample.dirX, sample.dirZ) + (ride.dir < 0 ? Math.PI : 0);
    if (Number.isNaN(prevHeading)) prevHeading = heading;
    if (Number.isNaN(shownPos.x)) shownPos.copy(pos);
    // Inclinaison en virage : ∝ v·(dψ/dt), bornée.
    let dh = heading - prevHeading;
    if (dh > Math.PI) dh -= Math.PI * 2;
    if (dh < -Math.PI) dh += Math.PI * 2;
    if (!pilotCollision && Math.abs(dh) > 2.4) {
      // Demi-tour : on tourne du côté où se trouve la nouvelle position (de l'autre côté de la chaussée).
      const side = (pos.x - shownPos.x) * Math.cos(prevHeading) - (pos.z - shownPos.z) * Math.sin(prevHeading);
      const fwdX = Math.sin(prevHeading);
      const fwdZ = Math.cos(prevHeading);
      // côté de la nouvelle position ; largeur : l'écart jusqu'à elle, UTURN_WIDTH_M au moins
      const sgn = side >= 0 ? 1 : -1;
      const w = Math.max(UTURN_WIDTH_M, Math.abs(side));
      turn = { th: 0, dFlip: ride.state.distM, fromHeading: prevHeading, delta: sgn * Math.PI, from: shownPos.clone(), fwdX, fwdZ, sx: sgn * Math.cos(prevHeading), sz: -sgn * Math.sin(prevHeading), w, reach: Math.max(0.6 * w, 0.5 * ride.state.speedMs) };
      lagOffset.set(0, 0, 0);
      dh = 0;
    }
    prevHeading = heading;
    // Inclinaison en virage : physique (vitesse² × courbure de la trajectoire), comme les autres coureurs.
    let lean = track.leanAt(ride.state.distM, ride.state.speedMs, ride.dir);
    let shownHeading = heading;
    shownPos.copy(pos);
    if (turn) {
      // U : P(θ) = départ + côté·(w/2)(1 − cos θ) + avant·reach·sin θ, parcouru à la vitesse du coureur.
      const v = Math.max(1.5, ride.state.speedMs);
      const r = turn.w / 2;
      const speedAt = (th: number) => Math.hypot(r * Math.sin(th), turn!.reach * Math.cos(th)) || 1e-3;
      turn.th = Math.min(Math.PI, turn.th + (v * dt) / speedAt(turn.th));
      const th = turn.th;
      const t = th / Math.PI;
      const lat = r * (1 - Math.cos(th));
      const fwd = turn.reach * Math.sin(th);
      shownPos.set(turn.from.x + turn.sx * lat + turn.fwdX * fwd, pos.y, turn.from.z + turn.sz * lat + turn.fwdZ * fwd);
      const tx = turn.sx * r * Math.sin(th) + turn.fwdX * turn.reach * Math.cos(th);
      const tz = turn.sz * r * Math.sin(th) + turn.fwdZ * turn.reach * Math.cos(th);
      shownHeading = Math.atan2(tx, tz);
      // Penché selon la vitesse et le rayon (≈ 23° au plus), surtout au milieu du U.
      lean = -Math.sign(turn.delta) * Math.min(0.4, Math.atan((v * v) / (9.81 * r))) * Math.sin(th);
      // Caméra : immobile jusqu'à 45 % du demi-tour (l'image « s'arrête », on voit le vélo traverser la chaussée en
      // arc), puis elle rejoint doucement la nouvelle position et le nouveau cap (arrivée sur `pos` et `dir` : pas de
      // saut à la fin). Vue embarquée : la caméra sort derrière le coureur le temps du demi-tour (CameraTarget.uturn).
      const c = Math.min(1, Math.max(0, (t - 0.45) / 0.55));
      const cs = c * c * (3 - 2 * c);
      camPos.lerpVectors(turn.from, pos, cs);
      const camHeading = turn.fromHeading + turn.delta * cs;
      camDir.set(Math.sin(camHeading), 0, Math.cos(camHeading));
      camTurn = true;
      if (th >= Math.PI) {
        // Sortie du U : le retard sur la physique est gardé et se résorbe en roulant ; l'écart restant (voie, avancée) s'efface.
        showLag = lag;
        lagOffset.set(shownPos.x - pos.x, 0, shownPos.z - pos.z);
        turn = null;
      }
    } else {
      camTurn = false;
      if (showLag > 0) showLag = Math.max(0, showLag - Math.max(0.6, UTURN_CATCHUP * ride.state.speedMs) * dt);
      if (lagOffset.lengthSq() > 1e-6) {
        lagOffset.multiplyScalar(Math.exp(-dt * 2.5));
        shownPos.add(lagOffset);
      }
    }
    bank += (lean - bank) * Math.min(1, dt * 3);
    shownDir.set(Math.sin(shownHeading), 0, Math.cos(shownHeading));
    let pitch = Math.atan((sample.grade * ride.dir) / 100);
    if (world.roadHeight) {
      // Monde ouvert : la chaussée visible est celle du réseau des tuiles (coudes arrondis), qui s'écarte du profil de
      // l'itinéraire dans les virages, les épingles et en pente (±10 cm, jusqu'à 28 cm) : roues posées dessus.
      const fx = Math.sin(shownHeading);
      const fz = Math.cos(shownHeading);
      const ref = shownPos.y - 0.06;
      const slope = Math.tan(pitch);
      const yF = world.roadHeight.surfaceAt(shownPos.x + fx * WHEEL_FRONT_M, shownPos.z + fz * WHEEL_FRONT_M, ref + slope * WHEEL_FRONT_M);
      const yR = world.roadHeight.surfaceAt(shownPos.x - fx * WHEEL_REAR_M, shownPos.z - fz * WHEEL_REAR_M, ref - slope * WHEEL_REAR_M);
      let dy = 0;
      let p = pitch;
      if (Number.isFinite(yF) && Number.isFinite(yR)) {
        dy = yR + ((yF - yR) * WHEEL_REAR_M) / (WHEEL_FRONT_M + WHEEL_REAR_M) - ref;
        p = Math.atan((yF - yR) / (WHEEL_FRONT_M + WHEEL_REAR_M));
      } else if (Number.isFinite(yF)) dy = yF - slope * WHEEL_FRONT_M - ref;
      else if (Number.isFinite(yR)) dy = yR + slope * WHEEL_REAR_M - ref;
      // Lissé (un changement de route au carrefour ne fait pas sauter le vélo) ; assez vif pour suivre la chaussée.
      const kRoad = Math.min(1, dt * 15);
      roadDy += (dy - roadDy) * kRoad;
      roadPitch = Number.isNaN(roadPitch) ? p : roadPitch + (p - roadPitch) * kRoad;
      shownPos.y = ref + roadDy;
      pitch = roadPitch;
    }
    if (startRamp) {
      // Rampe du contre-la-montre : en haut de la plateforme au départ, puis la descente.
      startRamp.update(ride.state.distM);
      const lift = startRamp.liftAt(ride.state.distM);
      shownPos.y += lift.dy;
      pitch += lift.pitch * ride.dir;
    }
    avatar.root.position.copy(shownPos);
    avatar.root.rotation.set(0, 0, 0);
    avatar.root.rotateY(shownHeading);
    avatar.root.rotateX(-pitch);
    avatar.setEffort?.(ride.inputs.watts / Math.max(50, s.ftpWatts), ride.inputs.hr !== undefined ? ride.inputs.hr / 190 : undefined);
    (avatar as { setSprint?(on: boolean): void }).setSprint?.(ride.segment?.seg.kind === 'sprint' || ride.inputs.watts > 1.4 * s.ftpWatts);
    // À l'arrêt, la cadence du capteur ou du simulateur arrive déjà : elle ne fait pas pédaler le coureur (pied à terre).
    // Porte de départ d'un vélodrome : les deux pieds sur les pédales, immobile jusqu'au top.
    if (trackStage) avatar.setFootDown?.(!trackStage.gated);
    const halted = summitShown || heldAtStart || (ride.paused && ride.state.speedMs < 0.4);
    avatar.update(dt, halted ? 0 : ride.inputs.cadence, halted ? 0 : ride.state.speedMs, ride.pose, bank);
    // Voix de course : speaker au départ, mi-parcours et dernier kilomètre (itinéraire), cris du public.
    if (!ride.paused) {
      if (!voiceFlags.start && ride.elapsedS > 1.5) {
        voiceFlags.start = true;
        if (raceVoice) void announcer.announce('start', 'pa');
      }
      const routeLen = track.length;
      if (!track.route.loop && !nav && routeLen > 4000 && ride.dir > 0) {
        const at = ride.state.distM;
        if (!voiceFlags.half && at > routeLen / 2 && at < routeLen / 2 + 200) {
          voiceFlags.half = true;
          void announcer.announce('halfway', 'plain', true);
        }
        if (!voiceFlags.lastKm && at > routeLen - 1000 && at < routeLen - 800) {
          voiceFlags.lastKm = true;
          void announcer.announce('lastKm', 'pa', true);
        }
      }
      announcer.crowd(raceCrowd(track.wrap(ride.state.distM)), ride.pose === 'standing');
    }
    const computer = { speedKmh: ride.state.speedMs * 3.6, watts: ride.inputs.watts, cadence: ride.inputs.cadence, hr: ride.inputs.hr, timeS: ride.elapsedS };
    (avatar as { setComputer?(d: typeof computer): void }).setComputer?.(computer);
    // Style Réel : le vélo V3 remplace le vélo réel, c'est donc son compteur de cintre qu'on allume.
    v3?.setComputer(computer);
    // Vue subjective et caméra embarquée : on garde le vélo, les bras et les mains, mais pas la tête.
    // (pendant un demi-tour, la caméra sort derrière le coureur : la tête redevient visible)
    const onboard = (rig.mode === 'cockpit' || rig.mode === 'action' || rig.mode === 'gopro') && !rig.lookBack && !camTurn;
    avatar.setHeadVisible(!onboard);
    // Arrivée d'un parcours : arrêté, il déclipse et pose le pied à terre (la cadence simulée resterait sinon à ≈ 30 tr/min
    // à l'arrêt, le coureur pédalait sur place). Même chose avant le départ (intro, compte à rebours, grille de course) :
    // la sortie attend, immobile, mais la cadence du capteur ou du simulateur arrive déjà ; il attend pied à terre et
    // clipse au premier coup de pédale après le « go ».
    const standDown = summitShown || (ride.paused && ride.state.speedMs < 0.4);
    v3?.update(dt, standDown ? 0 : ride.inputs.cadence, standDown ? 0 : ride.state.speedMs, ride.pose, { head: !onboard, helmet: !riderLook.noHelmet, effort: ride.inputs.watts / Math.max(1, s.ftpWatts), transitions: true });
    // Ombre de mon coureur : deux formes simplifiées (corps animé + vélo) au lieu de ~30 pièces (riderShadows.ts).
    if (v3) applyRiderShadows(avatar.root, true, (v3 as unknown as { group: THREE.Object3D }).group);
    lap('mon coureur');
    peloton.render(dt, engine.camera);
    // Moto de l'ardoisier (world/raceMoto.ts) : de temps en temps devant mon groupe quand la course est cassée ;
    // écarts en une ligne discrète à l'écran.
    if (raceMoto || raceGaps) {
      const groups = ride.dir > 0 ? raceGroups([{ distM: ride.state.distM, me: true }, ...peloton.riders.filter((r) => !r.uturn.active).map((r) => ({ distM: r.state.distM }))]) : null;
      const visit = motoSchedule.update(dt, groups !== null);
      raceMoto?.update(dt, visit ? groups : null, ride.state.speedMs, ride.lateral);
      // Bilan ouvert : la pastille reste cachée (elle passait par-dessus).
      raceGaps?.set(summaryUp || hudHeldAtStart(holdStartHud, ride.elapsedS) ? null : gapsLine(groups, ride.state.speedMs, getLang() === 'fr'));
    }
    lap('coureurs IA (animation)');
    // Poussière des roues sur les chemins non revêtus (coureur et coureurs IA), voir world/dust.ts.
    if (!ride.paused) {
      world.kickDust('me', pos.x, pos.y, pos.z, sample.dirX, sample.dirZ, ride.state.speedMs, dt);
      for (const r of peloton.riders) {
        const p = track.positionAt(r.state.distM, r.lateral, dustSample);
        world.kickDust(r.id, p.x, p.y, p.z, p.dirX, p.dirZ, r.state.speedMs, dt);
      }
    }

    const eyeOk = (rig.mode === 'cockpit' || rig.mode === 'action') && !!avatar.eyeWorld;
    if (eyeOk) avatar.eyeWorld?.(eye, hands);
    // Pendant un demi-tour, la caméra reste d'abord en place puis pivote doucement (voir camPos / camDir).
    // Rampe du contre-la-montre : la caméra monte avec le coureur sur la plateforme.
    if (startRamp) pos.y += startRamp.liftAt(ride.state.distM).dy;
    rig.update(dt, { position: camTurn ? camPos : pos, dir: camTurn ? camDir : dir, distM: ride.state.distM, speedMs: ride.state.speedMs, sign: ride.dir, buzz: buzzLevel(ride.surface), uturn: camTurn, subject: shownPos, ...(eyeOk ? { eye, hands } : {}) });
    // Vélodrome : présentation dans le noir avant le premier coup de pédale, podium à la fin (caméra de la scène).
    if (trackStage) {
      trackStage.update(dt);
      trackStage.night(world.nightFactor());
      const waiting = ride.paused && !summaryUp && s.mode === 'race' && ride.elapsedS < 1 && rig.mode !== 'free' && !mp;
      trackStage.present(dt, waiting, waiting ? presentField() : []);
      const held = !summaryUp && rig.mode !== 'free' && trackStage.camera(engine.camera);
      // Retour à la caméra du jeu : recalée d'un coup, sans balayage à travers la piste.
      if (stageCamera && !held) rig.setMode(rig.mode);
      stageCamera = held;
    }
    // Coureurs collés à la caméra ou entre elle et mon coureur : estompés (game/nearFade.ts), caméra à jour.
    updateNearFade(dt, engine.camera, rig.mode === 'free' || stageCamera ? null : shownPos, (function* () {
      for (const r of peloton.riders) yield r.avatar.root;
      if (mp) yield* mp.roots();
      if (cyclists) yield* cyclists.roots();
    })());
    lap('poussière, caméra');
    // Les tuiles se chargent autour de la caméra libre, où qu'elle aille ; sinon autour du coureur.
    world.update(dt, rig.mode === 'free' ? engine.camera.position : pos);
    if (!ride.paused) discovery?.check(pos.x, pos.z);
    campers?.update(dt, rig.mode === 'free' ? engine.camera.position : pos);
    // Le monde mesure lui-même ses postes (tuiles, végétation) : pas de total ici, pour ne pas compter deux fois.
    lap(null);
    // 80 (et non plus 120) : avec la décroissance plus douce, la même puissance éblouissait au pied du vélo.
    headlight.intensity = world.nightFactor() * 80;
    // Nuit arrivée alors que les lumières de nuit étaient masquées (sortie très longue, heure changée par l'hôte) :
    // rétablies une fois, scène recompilée avec elles (le rendu attend la fin, voir compilePass).
    if (nightLights.update(world.nightFactor())) void engine.compileScene();
    // Sol proche sans microrelief la nuit : sous le phare, en lumière rasante, il scintillait (terrain.ts).
    world.terrain.night.value = world.nightFactor();
    if (!render) return;
    engine.exposure.value = world.env.exposure() * (trackStage?.exposure ?? 1);
    world.env.grade(engine.grade);
    if (manual) engine.renderManual();
    else engine.render();
    // Le rendu est mesuré à part (« rendu ») par le panneau.
    lap(null);

    audio.update(dt, pos, heading);
    lap('son');

    hudAcc += dt;
    if (hudAcc > 0.1) {
      hudAcc = 0;
      // Freinage automatique avant un virage serré : dit à l'écran (une fois par freinage), entendu au son des patins.
      if (ride.braking && !ride.paused) {
        if (performance.now() - lastBrakeT > 5000) hud.toast(getLang() === 'fr' ? 'Virage serré : freinage' : tx('Tight bend: braking'), true, false);
        lastBrakeT = performance.now();
      }
      // Habillage TV synchronisé avec la caméra « réalisation TV ».
      const rank = 1 + peloton.riders.filter((r) => r.state.distM > ride.state.distM).length;
      // Roue juste devant (même voie à 1,5 m près, à moins de 30 m) : écart roue arrière → roue avant.
      const wheelGap = (): number | null => {
        let best: number | null = null;
        const consider = (d: number, lat: number) => {
          const gap = (d - ride.state.distM) * ride.dir - 1.75;
          if (gap > -0.5 && gap < 30 && Math.abs(lat - ride.lateral) < 1.5 && (best === null || gap < best)) best = Math.max(0, gap);
        };
        for (const r of peloton.riders) consider(r.state.distM, r.lateral);
        for (const r of remoteRiders) consider(r.unwrappedM, r.lateralM);
        return best;
      };
      // Vent ressenti : d'où il vient pour le coureur ; par vent de côté, l'abri est sous le vent.
      const windInfo = () => {
        const h = ride.headWindMs;
        const c = ride.crossWindMs;
        const from: 'face' | 'dos' | 'gauche' | 'droite' = Math.abs(h) >= Math.abs(c) ? (h > 0 ? 'face' : 'dos') : c > 0 ? 'gauche' : 'droite';
        return { kmh: Math.hypot(h, c) * 3.6, from, shelter: Math.abs(c) > 2 ? (c > 0 ? ('right' as const) : ('left' as const)) : null };
      };
      room?.update({ distM: ride.state.distM, speedMs: ride.state.speedMs, wkg: ride.watts3s() / s.massKg });
      sequences.tv(rig.mode === 'tv', { riderName: s.name, color: s.look.jersey, position: rank, wkg: ride.watts3s() / s.massKg, watts: ride.watts3s() });
      const i = ride.inputs;
      hud.setStarting(hudHeldAtStart(holdStartHud, ride.elapsedS));
      hud.update(
        {
          watts3s: ride.watts3s(),
          watts: i.watts,
          ...(i.hr !== undefined ? { hr: i.hr } : {}),
          cadence: i.cadence,
          speedKmh: ride.state.speedMs * 3.6,
          distM: ride.state.distM - startD,
          lapDistM: track.wrap(ride.state.distM),
          elapsedS: ride.elapsedS,
          elevationGainM: ride.elevationGainM,
          gradePercent: ride.gradePercent,
          avgWatts: ride.avgWatts(),
          np: ride.normalizedPower(),
          ftp: s.ftpWatts,
          gearLabel: ride.gearLabel,
          gearIndex: ride.gearIndex,
          gearCount: ride.gears.length,
          ...(i.balanceLeft !== undefined ? { balanceLeft: i.balanceLeft } : {}),
          draftPct: ride.draft * 100,
          draftW: ride.draftSavedW,
          wheelGapM: wheelGap(),
          wind: windInfo(),
          altitudeM: sample.y,
          lap: ride.lap,
          ...(() => {
            const town = placeFinder.at(pos.x, pos.z, track.route.loop ? ride.state.distM % Math.max(track.length, 1) : ride.state.distM);
            const road = nav?.roadName(ride.state.distM);
            return town ? { place: { town, ...(road ? { road } : {}) } } : road ? { place: { town: road } } : {};
          })(),
          riders: [
            { id: 'me', name: s.name, distM: ride.state.distM, x: pos.x, z: pos.z, me: true, isAI: false, isGuest: false, color: '#ffd23f', km: ride.state.distM / 1000, watts: ride.watts3s(), wkg: ride.watts3s() / s.massKg, level: levelOfFtpWkg(s.ftpWatts / s.massKg), cadence: ride.inputs.cadence, ...(s.look.nationality ? { nationality: s.look.nationality } : {}) },
            ...remoteRiders.map((r) => {
              const p = track.sample(r.unwrappedM);
              const mass = mp?.net.roster.get(r.id)?.massKg ?? 75;
              return { id: r.id, name: r.name, distM: r.unwrappedM, x: p.x, z: p.z, me: false, isAI: r.isAI, isGuest: r.isGuest, color: r.avatar.jersey, online: !r.isAI, friend: mp?.net.friendIds.has(r.id) ?? false, speaking: voice?.speaking.has(r.name) ?? false, km: r.unwrappedM / 1000, watts: r.watts, wkg: r.watts / mass, ...(r.avatar.nationality ? { nationality: r.avatar.nationality } : {}), ...(r.energy !== undefined ? { energy: r.energy } : {}), ...(r.effort ? { effort: r.effort } : {}) };
            }),
            ...(cyclists
              ? cyclists.roster(ride.state.distM, 400).map((c) => {
                  const mine = s.ftpWatts / s.massKg;
                  const follow: 'easy' | 'ok' | 'hard' = c.wkg > mine * 1.0 ? 'hard' : c.wkg < mine * 0.6 ? 'easy' : 'ok';
                  return { id: c.id, name: c.name, distM: c.distM, x: c.x, z: c.z, me: false, isAI: true, isGuest: false, color: c.color, wkg: c.wkg, km: c.km, watts: c.watts, cadence: c.cadence, ambient: { level: c.level, follow } };
                })
              : []),
            ...peloton.riders.map((r) => {
              const p = track.sample(r.state.distM);
              return { id: r.id, name: r.name, distM: r.state.distM, x: p.x, z: p.z, me: false, isAI: true, isGuest: false, color: r.color, km: r.state.distM / 1000, watts: r.watts, wkg: r.watts / r.massKg, nationality: r.nationality, level: levelOfFtpWkg(r.ftp / r.massKg), cadence: r.cadence, group: true, energy: energyPercent(r.ai.wPrime.fraction), ...(aiEffortTag(r.ai.state) ? { effort: aiEffortTag(r.ai.state)! } : {}) };
            }),
          ],
          ...(ride.segment
            ? {
                segment: {
                  seg: ride.segment.seg,
                  progress: ride.segment.progress,
                  elapsedS: (ride.startT + ride.elapsedS * 1000 - ride.segment.startT) / 1000,
                  recordS: komRecordS(ride.segment.seg.id),
                  gainLeftM: track.sample(ride.segment.seg.endM).y - track.sample(ride.state.distM).y,
                },
              }
            : {}),
          ...(() => {
            // Prochain KOM ou sprint à moins de 600 m (sens de l'itinéraire seulement).
            if (ride.segment || ride.dir < 0) return {};
            const at = ride.state.distM % track.length;
            const next = track.route.segments.find((g) => (g.kind === 'kom' || g.kind === 'sprint') && g.startM > at && g.startM - at < 600);
            return next ? { nextSegment: { seg: next, inM: next.startM - at, recordS: komRecordS(next.id) } } : {};
          })(),
          ...(peloton.riders.length ? { groupPace: { ftpPct: peloton.paceFtpPct, watts: peloton.groupWatts() } } : {}),
          devices: input.status(),
          ...(nav
            ? {
                open: {
                  distM: ride.state.distM,
                  road: nav.roadName(ride.state.distM),
                  junction: nav.next
                    ? {
                        inM: nav.next.d - ride.state.distM,
                        selected: nav.next.selected,
                        locked: nav.next.locked,
                        choices: nav.next.choices.map((c) => ({ dir: c.dir, name: c.name, unpaved: !/^(asphalt|paved|concrete|chipseal)/.test(c.surface) })),
                      }
                    : null,
                },
              }
            : {}),
          ...(turnWarnings ? { turn: turnWarnings.next(ride.state.distM, ride.dir) } : {}),
        },
        s.massKg,
      );
      hud.setChallenge(challenge ? challenge.info(ride.state.distM - startD) : (friendClimb?.info(ride.elapsedS) ?? null));
      if (workout) {
        const w = workout.position;
        const next = workout.workout.steps[w.stepIndex + 1];
        // Test FTP : estimation en direct et cadence conseillée du palier.
        const est = workout.liveEstimate();
        const frL = getLang() === 'fr';
        const cad = w.step?.cadenceLow && w.step.cadenceHigh ? `${w.step.cadenceLow}–${w.step.cadenceHigh} ${frL ? 'tr/min' : tx('rpm')}` : '';
        const extra = isFtpTestKind(workout.kind)
          ? [est ? `${frL ? 'FTP estimée' : 'Est. FTP'} ${est.ftp} W` : '', !workout.ended ? cad : ''].filter(Boolean).join(' · ')
          : '';
        hud.setWorkout({
          name: workout.workout.name,
          targetWatts: w.targetWatts,
          watts3s: ride.watts3s(),
          stepIndex: w.stepIndex,
          stepCount: workout.workout.steps.length,
          stepRemainingS: w.stepRemainingS,
          remainingS: w.remainingS,
          ...(next && !workout.ended ? { next: `${Math.round(((next.powerStart + next.powerEnd) / 2) * (next.powerUnit === 'ftp' ? s.ftpWatts * workout.runner.intensity : 1))} W` } : {}),
          ...(extra ? { extra } : {}),
          canSkip: workout.canSkip,
          waiting: !workout.started,
          profile: workout.profile(s.ftpWatts),
          elapsedS: workout.workoutTime(ride.elapsedS),
          totalS: workout.durationS,
        });
      } else if (warmup) {
        // Échauffement : même bandeau qu'une séance, sur son propre chrono.
        const w = warmup.position;
        hud.setWorkout({
          name: warmup.workout.name,
          targetWatts: w.targetWatts,
          watts3s: ride.watts3s(),
          stepIndex: w.stepIndex,
          stepCount: warmup.workout.steps.length,
          stepRemainingS: w.stepRemainingS,
          remainingS: w.remainingS,
          profile: warmup.profile(s.ftpWatts),
          elapsedS: ride.warmupS - warmupT0,
          totalS: warmup.durationS,
        });
      }
      lap('affichage (HUD)');
    }
  };
  // Pipelines des objets ajoutés pour la sortie (coureur, groupe, circulation) compilés avant la première image,
  // au lieu de figer la première image du jeu.
  // Bêta : coureurs V3 (joueur et groupe) chargés et affichés avant cette compilation (v3Crowd.ts, settleV3).
  // Fantôme compris : chargé après coup, il était compilé en direct à sa première apparition (≈ 1,5 s figée après l'intro).
  if (V3_RIDERS) await settleV3([v3, ghost.v3, ...peloton.riders.map((r) => r.v3)]);
  ghost.refresh();
  performance.mark('ar:départ : objets de la sortie');
  // Phare et lampadaires : gardés seulement si la nuit est là ou peut tomber dans les huit heures (heure de la sortie).
  {
    const season = world.env.state.season;
    const hourNow = weatherAt(rideWeather, weatherElapsedS(rideWeather, ride.elapsedS, mp?.net.serverNow())).hour;
    nightLights.start(world.nightFactor() > 0 || nightWithin((h) => sunDirection(h, season).y, hourNow));
  }
  // Moto de l'ardoisier : modèle chargé et montré le temps de la compilation (sinon à-coup à sa première apparition).
  if (raceMoto) {
    await raceMoto.ready;
    raceMoto.root.visible = true;
  }
  // Témoins de ce qui n'apparaît qu'en roulant (premier train, premier coureur lointain en version légère) : compilés
  // avec la scène puis retirés ; leurs shaders restent prêts.
  const warmups = new THREE.Group();
  warmups.add(trains.warmup(), riderLightWarmup(), riderMidWarmup());
  warmups.position.copy(engine.camera.position);
  engine.scene.add(warmups);
  // Cyclistes d'ambiance : tous masqués au départ (trop loin), donc sautés par la précompilation ; le premier à
  // apparaître compilait une dizaine de shaders en direct. Un seul suffit : les autres partagent ses shaders.
  const cyclistSample = cyclists ? [...cyclists.roots()][0] : undefined;
  if (cyclistSample) cyclistSample.userData.precompile = true;
  await engine.compileScene(tileStage(startOverlay, 0.85, 1));
  warmups.removeFromParent();
  performance.mark('ar:départ : objets compilés');
  // Laisse l'écran d'attente se peindre, puis fait les premières images (lentes) derrière lui : la première
  // compile la passe de scène, les suivantes les ombres (redessinées une image sur deux) et le post-traitement.
  await new Promise<void>((r) => setTimeout(r, 50));
  // Fondu des coureurs proches (game/nearFade.ts) : copies tramées compilées derrière l'écran de chargement, puis gardées
  // toute la sortie. Sinon le premier coureur estompé figeait l'image. Un coureur par matériau encore jamais vu suffit :
  // les shaders se partagent d'une copie à l'autre. Compilées en arrière-plan après le départ (avant le 29/11/2026),
  // elles faisaient tomber l'image à 2–8 images/s pendant les 6 premières secondes de la sortie (Bêta, Longchamp).
  // Plafond de 10 s : au-delà, la sortie part quand même et la fin se compile en roulant.
  {
    const seenMats = new Set<string>();
    const fadeRoots = [...peloton.riders.map((r) => r.avatar.root), ...(cyclists ? cyclists.roots() : [])].filter((root) => {
      let fresh = false;
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (!(o as THREE.Mesh).isMesh || !m) return;
        for (const mat of Array.isArray(m) ? m : [m]) {
          const key = `${mat.type}|${mat.name}|${(o as THREE.SkinnedMesh).isSkinnedMesh ? 1 : 0}`;
          if (!seenMats.has(key)) (seenMats.add(key), (fresh = true));
        }
      });
      return fresh;
    });
    const fade = engine.compileDetached(nearFadeProxies(fadeRoots)).then(() => performance.mark('ar:fondu compilé'));
    await Promise.race([fade, new Promise<void>((r) => setTimeout(r, 10_000))]);
  }
  // Tout est dessiné, hors du champ compris : les ombres (végétation, banderoles) se compilent ici et non en roulant.
  for (let i = 0; i < 4; i++) engine.renderUnculled();
  // Deux images comme en jeu (tri hors champ compris), puis attente que la carte graphique ait tout fini, toujours
  // derrière l'écran de chargement. Sans elles, la toute première image de la sortie bloquait l'affichage ≈ 2 s
  // (1,9 à 2,8 s, tous styles et préréglages, mesuré le 29/11/2026) : le pilote finissait de la préparer pendant
  // que l'on roulait. Coût : ≈ 3 s de chargement en plus. ?prechauffe=0 pour comparer. Plafond de 8 s.
  if (new URLSearchParams(location.search).get('prechauffe') !== '0') {
    for (let i = 0; i < 2; i++) engine.renderManual();
    const gpu = (engine.renderer.backend as unknown as { device?: GPUDevice }).device;
    if (gpu) await Promise.race([gpu.queue.onSubmittedWorkDone(), new Promise<void>((r) => setTimeout(r, 8000))]);
    performance.mark('ar:départ : carte graphique prête');
  }
  performance.mark('ar:départ : ombres préparées');
  performance.mark('ar:premières images');
  if (raceMoto) raceMoto.root.visible = false;
  // Désormais, ce qui arrive dans la scène (tuiles, cyclistes) est compilé à l'avance avant d'être dessiné.
  engine.watchNewObjects(true);
  // Coureurs : niveau de détail choisi d'après la caméra de la sortie, niveaux masqués non recalculés.
  GltfRiderAvatar.camera = engine.camera;
  // Repère pour les outils de mesure (tools/perf) : la sortie commence.
  performance.mark('ar:ride-start');
  startOverlay.remove();
  markRideShown();
  for (const text of afterStart) hud.toast(text);
  engine.renderer.setAnimationLoop(() => {
    background.drawn();
    timer.update();
    frame(Math.min(timer.getDelta(), 0.1), true);
  });
  // Onglet masqué ou fenêtre réduite : la sortie avance sans être dessinée (game/rideControls.ts, BackgroundClock).
  background.start();
  draft?.start();
  // GPU perdu en pleine sortie (pilote planté, veille) : le brouillon est écrit, puis la page se recharge ; la sortie
  // est proposée à la récupération au lancement.
  onGpuLost(() => {
    void Promise.resolve(draft?.flush()).finally(() => location.reload());
  });

  // Appli compagnon (QR code) : état de la sortie poussé au téléphone, ses commandes appliquées
  // comme les touches du clavier. Marche en solo ; en groupe, chat et Ride On passent par la salle.
  let fanPercent: number | undefined;
  // Origine Lambert-93 de la zone : le téléphone demande le même fond de plan IGN que la mini-carte du jeu.
  const pairOrigin = source.originL93 && !source.open?.map ? { originL93: { x: source.originL93.x, y: source.originL93.y } } : {};
  const sendPairRoute = () => {
    const pts = track.route.points;
    if (nav) {
      // Monde ouvert : le chemin s'allonge, on n'envoie que les abords (1,5 km derrière, la suite devant).
      const d = ride.state.distM;
      companion.sendRoute({ name: track.route.name, loop: false, lengthM: track.length, open: true, points: decimateRoute(pts.filter((p) => p.d > d - 1500 && p.d < d + 1000)), ...pairOrigin });
    } else companion.sendRoute({ name: track.route.name, loop: track.route.loop, lengthM: track.length, points: decimateRoute(pts), ...pairOrigin });
  };
  // Recherche de destination depuis le téléphone (parcours libre) : index des lieux et des routes bâti à la première demande.
  let placeIndex: PlaceIndex | null = null;
  const companionPlaceSearch = (query: string): void => {
    const open = nav ? source.open : undefined;
    if (!open) return companion.sendEvent({ kind: 'placeResults', query, items: [], error: 'unavailable' });
    placeIndex ??= buildPlaceIndex(open.places, open.graph);
    if (!placeIndex.places.length && !placeIndex.roads.length) return companion.sendEvent({ kind: 'placeResults', query, items: [], error: 'unavailable' });
    const me = track.sample(ride.state.distM);
    companion.sendEvent({ kind: 'placeResults', query, items: searchPlaces(placeIndex, query, { x: me.x, z: me.z }, getLang() === 'fr' ? 'fr' : 'en') });
  };
  /** Destination choisie sur le téléphone : même effet que « Y aller » sur la grande carte. */
  const companionGoTo = (x: number, z: number, name: string): void => {
    if (!nav) return;
    const L = getLang() === 'fr';
    const sn = snapToRoad(nav.net, x, z, 800);
    if (sn && nav.goTo(sn.x, sn.z, name, ride.state.distM)) hud.toast(`${L ? 'Cap sur' : tx('Heading to')} ${name} · ${(Math.max(0, (nav.destination?.d ?? 0) - ride.state.distM) / 1000).toFixed(1).replace('.', L ? ',' : tx('.'))} km`);
    else hud.toast(L ? 'Pas de route roulable jusque-là' : tx('No rideable road to there'));
    hud.destination = nav.destination;
  };
  sendPairRoute();
  if (nav) setInterval(sendPairRoute, 5000);
  let phones = companion.presence.phones;
  companion.listen(() => {
    if (companion.presence.phones > phones) hud.toast(getLang() === 'fr' ? 'Appli compagnon connectée' : tx('Companion app connected'), true);
    // Téléphone parti : le micro de l'ordinateur reprend la main (touche V).
    if (!companion.presence.phones && phoneMic.linked) {
      phoneMic.linked = phoneMic.on = false;
      if (voice?.connected) hud.setVoice({ connected: true, micOn: voice.micOn });
    }
    phones = companion.presence.phones;
  });
  hud.onToast = (text) => companion.sendEvent({ kind: 'toast', text });
  hud.onChat = (who, text) => companion.sendEvent({ kind: 'chat', who, text });
  // Overlay par-dessus une vidéo : l'essentiel de la sortie ~4 fois par seconde, profils toutes les ~5 s (overlayHost.ts).
  videoOverlay.provider = (): OverlayState => {
    const i = ride.inputs;
    const d = ride.state.distM;
    const lang = getLang() === 'fr' ? 'fr' : 'en';
    const wp = workout?.position;
    const posM = nav ? d : track.wrap(d);
    return {
      phase: pauseOpen ? 'paused' : 'ride',
      lang,
      title: workout ? workout.workout.name : track.route.name,
      watts: ride.watts3s(),
      ...(i.hr !== undefined ? { hr: i.hr } : {}),
      cadence: i.cadence,
      speedKmh: ride.state.speedMs * 3.6,
      elapsedS: ride.elapsedS,
      distM: d - startD,
      ftp: s.ftpWatts,
      hidden: s.hudHidden ?? [],
      workout: workout && wp ? overlayWorkout({ name: workout.workout.name, steps: workout.workout.steps, position: wp, durationS: workout.durationS, ftp: s.ftpWatts, intensity: workout.runner.intensity }, lang) : null,
      route: {
        name: track.route.name,
        posM,
        gradePercent: ride.gradePercent,
        remainingM: nav ? (nav.destination ? Math.max(0, nav.destination.d - d) : null) : Math.max(0, track.length - posM),
        ...(track.route.loop ? { lap: ride.lap } : {}),
      },
    };
  };
  videoOverlay.profileProvider = () => {
    const pts = track.route.points;
    const d = ride.state.distM;
    return {
      key: `${track.route.name}|${workout?.workout.name ?? ''}`,
      ...(workout ? { workout: workoutRows(workout.profile(s.ftpWatts), workout.workout.steps), trace: powerTrace(workout.powerSamples, 5), traceStepS: 5 } : {}),
      // Monde ouvert : le chemin s'allonge, on n'envoie que les abords (comme au téléphone).
      route: routeProfile(nav ? pts.filter((p) => p.d > d - 1500 && p.d < d + 3000) : pts),
    };
  };
  companion.provider = (): PairState => {
    const i = ride.inputs;
    const d = ride.state.distM;
    const me = { id: mp?.net.selfId || 'me', name: s.name, gapM: 0, wkg: ride.watts3s() / s.massKg, color: s.look.jersey, me: true };
    const others = [
      ...remoteRiders.map((r) => ({ id: r.id, name: r.name, gapM: r.unwrappedM - d, wkg: r.watts / (mp?.net.roster.get(r.id)?.massKg ?? 75), color: r.avatar.jersey, ai: r.isAI, online: !r.isAI, ...(r.energy !== undefined ? { energy: r.energy } : {}), ...(r.effort ? { effort: r.effort } : {}) })),
      ...peloton.riders.map((r) => {
        const effort = aiEffortTag(r.ai.state);
        return { id: r.id, name: r.name, gapM: r.state.distM - d, wkg: r.watts / r.massKg, color: r.color, ai: true, energy: energyPercent(r.ai.wPrime.fraction), ...(effort ? { effort } : {}) };
      }),
    ];
    // Les 11 plus proches, dans l'ordre de la course.
    const riders = [me, ...others.sort((a, b) => Math.abs(a.gapM) - Math.abs(b.gapM)).slice(0, 11)].sort((a, b) => b.gapM - a.gapM);
    const w = workout?.position;
    const wNext = w && workout ? workout.workout.steps[w.stepIndex + 1] : undefined;
    return {
      phase: pauseOpen ? 'paused' : 'ride',
      // Pause : le téléphone devient la télécommande de son écran, comme dans les menus.
      ...(pauseOpen ? { menu: menuNavState() } : {}),
      ...(!summaryUp && !disposed ? { finish: room?.racing ? ('abandon' as const) : ('end' as const) } : {}),
      ...(awaitedStart() ? { awaitingStart: awaitedStart()! } : checkAwaitingStart() ? { awaitingStart: 'ride' as const } : {}),
      routeName: track.route.name,
      ...(nav ? { road: nav.roadName(d), open: true } : {}),
      multiplayer: !!mp,
      // Épreuve de piste : les IA sont des adversaires, pas d'ordres d'équipe sur le téléphone.
      team: peloton.riders.length > 0 && !trackEvent,
      metrics: {
        speedKmh: ride.state.speedMs * 3.6,
        watts: i.watts,
        watts3s: ride.watts3s(),
        avgWatts: ride.avgWatts(),
        np: ride.normalizedPower(),
        cadence: i.cadence,
        ...(i.hr !== undefined ? { hr: i.hr } : {}),
        distM: d - startD,
        elapsedS: ride.elapsedS,
        elevationGainM: ride.elevationGainM,
        gradePercent: ride.gradePercent,
        altitudeM: track.sample(d).y,
        routeM: nav ? d : track.wrap(d),
        lap: ride.lap,
        draftPct: ride.draft * 100,
        ftp: s.ftpWatts,
        wkg: ride.watts3s() / s.massKg,
        // Énergie mécanique (kJ) ≈ calories dépensées (rendement musculaire ~24 %).
        kcal: (ride.avgWatts() * ride.elapsedS) / 1000,
        gearLabel: ride.gearLabel,
        gearIndex: ride.gearIndex,
        gearCount: ride.gears.length,
        ...(i.balanceLeft !== undefined ? { balanceLeft: i.balanceLeft } : {}),
      },
      pos: { x: pos.x, z: pos.z, heading: Number.isFinite(prevHeading) ? prevHeading : 0 },
      camera: rig.mode === 'free' ? 'chase' : rig.mode,
      cameraTune: rig.tune,
      ...(fanPercent !== undefined ? { fanPercent } : {}),
      ...(input.fanMode ? { fanMode: input.fanMode() } : {}),
      roadFeel: { percent: clampRoadFeel(s.roadFeelPercent), supported: input.roadFeelSupported?.() ?? false, surface: roadFeelNow },
      hudVisible: hud.visible,
      ...(inDesktop ? videoOverlay.pairState() : {}),
      // Fantôme : null quand cette sortie n'en a pas (le téléphone masque alors le bouton).
      ghost: ghost.hasBest || friendGhost ? s.showGhost !== false : null,
      weather: mp || (s.realWeather && !weatherOverridden) ? null : nearestPairWeather(rideWeather),
      ...(fullMap ? { mapOpen: (fullMap as { isOpen: boolean }).isOpen } : {}),
      muted: audio.isMuted(),
      shifter: !!devicePanel?.list().some((d) => d.ok && !d.simulated && !!d.kinds?.includes('shifter')),
      sounds: Object.fromEntries(PAIR_SOUND_BUSES.map((b) => [b, busOn(getMix(), b)])) as Record<PairSoundBus, boolean>,
      lookBack: rig.lookBack,
      ...(peloton.riders.length ? { groupPacePct: Math.round((peloton.paceFtpPct ?? 0.75) * 100) } : {}),
      music: companionMusic(),
      ...(nav ? { destination: nav.destination ? { name: nav.destination.name, remainingM: Math.max(0, Math.round(nav.destination.d - d)), x: Math.round(nav.destination.x), z: Math.round(nav.destination.z) } : null } : {}),
      junction:
        nav?.next && nav.next.d - d < JUNCTION_SHOW_M
          ? { inM: nav.next.d - d, selected: nav.next.selected, locked: nav.next.locked, choices: nav.next.choices.map((c) => ({ dir: c.dir, name: c.name, unpaved: !/^(asphalt|paved|concrete|chipseal)/.test(c.surface) })) }
          : null,
      segment: ride.segment ? { name: ride.segment.seg.name, kind: ride.segment.seg.kind, progress: ride.segment.progress, elapsedS: (ride.startT + ride.elapsedS * 1000 - ride.segment.startT) / 1000 } : null,
      workout:
        w && workout
          ? { name: workout.workout.name, targetWatts: w.targetWatts, stepRemainingS: w.stepRemainingS, remainingS: w.remainingS, ...(wNext ? { next: `${Math.round(((wNext.powerStart + wNext.powerEnd) / 2) * (wNext.powerUnit === 'ftp' ? s.ftpWatts : 1))} W` } : {}) }
          : null,
      riders,
      ...(voice ? { voice: { available: voice.connected, phoneMic: phoneMic.linked && phoneMic.on } } : {}),
      ...(trackLanes ? { track: { ...trackLanes.state(ride.lateral), ...trackEventPhone() } } : {}),
    };
  };
  /** Épreuve de piste résumée pour la page Piste du téléphone. */
  const trackEventPhone = () => {
    const v = (trackEvent ?? livePursuit)?.lastView;
    if (!v) return {};
    const rank = v.rows.find((r) => r.me)?.rank;
    return { event: { title: v.title, big: v.big, unit: v.bigUnit, info: v.dangerText || v.info, danger: v.danger, ...(rank ? { rank } : {}) } };
  };
  companion.onCommand = (c) => {
    if (companionMusicCommand(c)) return;
    const d = ride.state.distM;
    switch (c.kind) {
      case 'shift':
        onShift(c.action);
        break;
      case 'pause':
        if (!ride.paused) togglePause();
        break;
      case 'resume':
        if (pauseOpen) togglePause();
        break;
      case 'nav':
        // Retour = Échap : ferme les capteurs ou le code du téléphone s'ils sont ouverts, sinon reprend la sortie.
        if (!pauseOpen) break;
        menuNav(c.action, {
          back: () => (document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })), true),
          active: () => pauseOpen && !disposed,
        });
        setTimeout(() => companion.refresh(), 60);
        break;
      case 'finishRide':
        // « Terminer la sortie » du téléphone : comme « Terminer » à la pause (abandon en pleine course).
        if (summaryUp || disposed) break;
        sensorsCheck?.close();
        sensorsCheck = null;
        finish();
        break;
      case 'camera':
        rig.setMode(c.camera);
        break;
      case 'cameraTune':
        rig.tune = stepCameraTune(rig.tune, c);
        saveCameraTune(rig.tune);
        break;
      case 'fan':
        fanPercent = c.percent;
        input.setFan?.(c.percent);
        break;
      case 'fanMode':
        input.setFanMode?.(c.mode);
        break;
      case 'roadFeel': {
        // Réglage depuis le téléphone : enregistré comme dans les réglages ; alerte en jeu au-delà du seuil « fort ».
        const before = roadFeelLevel(s.roadFeelPercent);
        s.roadFeelPercent = clampRoadFeel(c.percent);
        saveSettings(s);
        const level = roadFeelLevel(s.roadFeelPercent);
        if (level !== before && (level === 'strong' || level === 'extreme')) {
          const L = txAll(ROAD_FEEL_TEXT[getLang() === 'fr' ? 'fr' : 'en']);
          hud.toast(`${L.title} ${s.roadFeelPercent} % · ${L[level]}`);
        }
        break;
      }
      case 'chat':
        mp?.net.chat(c.text);
        break;
      case 'rideOn':
        if (mp) hud.onRideOn?.(c.to);
        break;
      case 'turn':
        if (nav?.next && choosing()) nav.select(c.index !== undefined ? c.index - nav.next.selected : (c.delta ?? 0), d);
        break;
      case 'uturn':
        uturn();
        break;
      case 'placeSearch':
        companionPlaceSearch(c.query);
        break;
      case 'goTo':
        companionGoTo(c.x, c.z, c.name);
        break;
      case 'map': {
        const m = fullMap as { open(): void; close(): void; isOpen: boolean } | null;
        if (m) {
          if (c.open ?? !m.isOpen) m.open();
          else m.close();
        }
        break;
      }
      case 'clearDestination':
        if (nav) {
          nav.clearDestination();
          hud.destination = null;
        }
        break;
      case 'hud':
        hud.toggle();
        break;
      case 'overlay':
        // Ouvrir ou fermer, ou piloter l'overlay ouvert (taille, transparence, verrou) depuis le téléphone.
        void (c.act ? videoOverlay.command(c.act) : videoOverlay.request(c.open));
        break;
      case 'ghost':
        setGhostShown(c.on ?? s.showGhost === false, true);
        break;
      case 'weather':
        // Solo seulement : le ciel de la sortie change (transition douce par l'environnement), sans évolution.
        if (!s.realWeather || weatherOverridden) setRideWeatherPreset(c.preset);
        break;
      case 'rideFile':
        sendRideFileToPhone();
        break;
      case 'lookBack':
        rig.lookBack = c.on;
        break;
      case 'mute':
        toggleGameSound();
        break;
      case 'sound':
        // Un type de son coupé ou remis depuis le téléphone (même réglage que Réglages › Son).
        setBusOn(c.bus, c.on);
        break;
      case 'photo':
        photo();
        break;
      case 'slowDown':
        slowDown();
        break;
      case 'pace':
        changePace(c.delta);
        break;
      case 'waitMe':
        waitMe();
        break;
      case 'teamAttack':
        teamAttack();
        break;
      case 'startRace':
        // Écran « Prêt à rouler ? » encore ouvert : « C'est parti » le valide ; sinon, départ de la course attendu.
        if (!confirmCheck()) triggerStart();
        break;
      case 'teamPull':
        teamPull();
        break;
      case 'formation':
        cycleFormation();
        break;
      case 'trackLane':
        // Relais : l'épreuve le prend (poursuite par équipes, américaine), sinon on monte puis on redescend.
        if (c.lane !== 'swing' || !trackEvent?.relay?.()) trackLanes?.command(c.lane);
        break;
      case 'phoneMic': {
        // Le téléphone sert de micro : le jeu, qui a un compte, lui obtient un jeton vocal (publication seule).
        if (!voice) break;
        if (c.req) {
          const req = c.req;
          void voice.phoneToken().then((g) => companion.sendEvent({ kind: 'voiceToken', req, ...g }));
          break;
        }
        phoneMic.linked = c.linked !== false;
        phoneMic.on = phoneMic.linked && c.on;
        // Une seule voix : le micro de l'ordinateur se coupe quand celui du téléphone s'ouvre.
        if (phoneMic.on) void voice.muteLocal();
        if (voice.connected) hud.setVoice({ connected: true, micOn: phoneMic.linked ? phoneMic.on : voice.micOn, phone: phoneMic.linked });
        break;
      }
    }
  };
  // Crochet de test : avance la simulation à pas fixe (1/60 s) sans dépendre de l'affichage.
  const advance = (seconds: number) => {
    const n = Math.round(seconds * 60);
    for (let k = 0; k < n; k++) frame(1 / 60, k === n - 1, true);
  };
  /** Capture du canvas (rendu immédiat puis lecture dans la même tâche) envoyée au serveur de dev. */
  const shot = async (name: string) => {
    frame(1 / 60, false);
    // Rendu manuel puis lecture du canvas dans la même tâche (avant présentation).
    engine.exposure.value = world.env.exposure();
    world.env.grade(engine.grade);
    engine.renderManual();
    const url = engine.renderer.domElement.toDataURL('image/jpeg', 0.9);
    const res = await fetch(`/__shot?name=${encodeURIComponent(name)}`, { method: 'POST', body: url });
    return res.text();
  };
  (window as unknown as { __ar: unknown }).__ar = { engine, world, ride, rig, track, peloton, traffic, cyclists, input, finish, advance, hud, shot, avatar, audio, room, pacer, lapTarget, lapPost, trackLanes, trackEvent, trackStage };
  // Contrôle visuel du monde (?worldcheck=1, développement) : une capture tous les 500 m de l'itinéraire.
  if (params.has('worldcheck')) {
    void (async () => {
      for (let d = 0; d < track.length; d += 500) {
        ride.state.distM = d;
        rig.setMode('chase'); // recale la caméra sans lissage après le saut
        advance(0.2);
        // Laisse le temps aux tuiles autour du nouveau point de se charger.
        await new Promise((r) => setTimeout(r, 6000));
        advance(1);
        await shot(`worldcheck-${track.route.id}-${String(Math.round(d)).padStart(5, '0')}`);
      }
      hud.toast('Contrôle visuel terminé : docs/screenshots/worldcheck-*');
    })();
  }
}

boot().catch((err) => {
  console.error(err);
  bootError(String((err as Error).message ?? err));
  ui.innerHTML = `<div class="loading">Erreur : ${String((err as Error).message ?? err)}</div>`;
});
