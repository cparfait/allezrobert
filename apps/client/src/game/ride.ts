import * as THREE from 'three/webgpu';
import { brakeForCorners, cornerGrip } from './cornerBrake.ts';
import type { ActivityRecord, RiderProfile, RouteSegment, RouteTrack, VirtualGearing } from '@allezrobert/shared';
import { DEFAULT_GEARING } from '@allezrobert/shared';
import {
  bestGearForCadence,
  buildGearTable,
  cadenceForSpeed,
  computeTrainerGrade,
  createRiderState,
  difficultyScaledGrade,
  neutralGearIndex,
  paramsFromProfile,
  shiftGear,
  stepRider,
  headwindAlong,
  poseCdaFactor,
  rideParams,
  rideStepConditions,
  roadHalfM,
  rightLaneM,
  trainerModelFor,
  FOOT_DOWN_SPEED_MS,
  PowerSmoother,
  PoseController,
  TrainerGradeSmoother,
  NormalizedPowerAccumulator,
  PILOT_LATERAL_SPEED_MS,
  clampToOwnHalf,
  oncomingLookM,
  sharedRoadCorridor,
  type RouteBuildingCollision,
  type RouteObstaclePose,
  type Gear,
  type Environment,
  type RiderPhysicsParams,
  type RiderState,
} from '@allezrobert/physics';
import type { InputSource, RideInputs } from './inputs.ts';

/** Vitesse de déplacement latéral à la direction (m/s), hors pilote. */
const CLASSIC_LATERAL_SPEED_MS = 1.8;
/** Freinage à fond (levier de frein d'une manette OpenBikeControl), m/s² : environ 0,5 g, roues qui ne bloquent pas. */
const BRAKE_DECEL_MS2 = 5;
/** Difficulté du home trainer réglable en roulant : pas et bornes (0 = plat, 1 = pente réelle). */
const TRAINER_DIFFICULTY_STEP = 0.1;

export interface RideOptions {
  profile: RiderProfile;
  /** Danseuse au-delà de cette puissance (W), en plus des règles automatiques ; 0 ou absent : automatique. */
  standWatts?: number;
  track: RouteTrack;
  trainerDifficulty: number;
  gearing?: VirtualGearing;
  /** Rapport réel monté sur le trainer (Cog 14 dents par défaut). */
  referenceRatio?: number;
  /**
   * Transmission réelle : `cog` (pignon unique, Zwift Cog) = vitesses virtuelles actives ;
   * `cassette` = le coureur change de vitesse sur son vrai vélo (Di2…), le trainer reçoit la pente
   * sans modulation et les commandes de vitesses ne changent rien. Défaut `cog`.
   */
  drivetrain?: 'cog' | 'cassette';
  /** Nombre de pignons de la cassette réelle (affiché avec le rapport lu sur la commande). */
  cassetteSpeeds?: number;
  /** Vent météo à 10 m (m/s, d'où il vient en radians, 0 = nord). */
  wind?: { ms: number; from: number };
  startDistM?: number;
  /** Fraction de l'inertie appliquée aux accélérations (0,6–1), 1 par défaut. */
  inertiaFactor?: number;
}

export interface SegmentEffort {
  seg: RouteSegment;
  startT: number;
  progress: number;
}

export interface SegmentResult {
  seg: RouteSegment;
  timeS: number;
  avgWatts: number;
}

/**
 * Session de sortie locale : intègre la physique à partir de la puissance mesurée,
 * pilote le home trainer (pente simulée × rapport virtuel × difficulté), suit les
 * segments et enregistre à 1 Hz pour le FIT. La vitesse est TOUJOURS celle du jeu.
 */
export class RideSession {
  readonly state: RiderState;
  readonly params: RiderPhysicsParams;
  readonly gears: Gear[];
  gearIndex: number;
  private lateralM = 1.2;
  /** Décalage latéral (m, positif = à droite dans le sens de marche). Hors pilote, le déplacer change aussi la voie voulue. */
  get lateral(): number {
    return this.lateralM;
  }
  set lateral(value: number) {
    if (!this.collision && value !== this.lateralM) this.lateralIntent = value;
    this.lateralM = value;
  }
  private collision?: RouteBuildingCollision;
  private readonly bounds = { left: 0, right: 0 };
  private lateralIntent = 0;
  /**
   * Quelqu'un arrive en face de qui roule dans le sens `dir` à `distM` (entre 8 m derrière et `rangeM` devant) :
   * équipier IA ou cycliste à contresens, autre joueur dans l'autre sens. Branché par le jeu.
   */
  oncoming: ((distM: number, dir: 1 | -1, rangeM: number) => boolean) | null = null;
  /** Quelqu'un arrive en face (dernier pas) : la direction est bornée à sa moitié de chaussée (lanes.ts). */
  facing = false;
  pose: 'seated' | 'standing' | 'coasting' = 'seated';
  inputs: RideInputs = { watts: 0, cadence: 0, steer: 0 };
  paused = false;
  /** Force de freinage demandée (0 à 1), tenue tant que le levier l'est. */
  brake = 0;
  /**
   * Échauffement sur place (zone d'échauffement, game/warmup.ts) : le temps passe, les jambes tournent et la roue
   * aussi (vitesse virtuelle sur le plat, comme sur des rouleaux), mais le coureur n'avance pas et ne braque pas.
   * L'échauffement ne compte pas dans la sortie : ni temps (`elapsedS`), ni travail, ni puissance moyenne ou NP, ni
   * mesures enregistrées (FIT, historique, records), ni segments. Son temps est compté à part dans `warmupS`.
   */
  inPlace = false;
  /** Temps passé à s'échauffer sur place (s), hors sortie. */
  warmupS = 0;
  /**
   * Mesures de l'échauffement (1 Hz), à part de `records` : hors statistiques du jeu, écrites dans le FIT comme premier
   * tour (ui/ridepanels.ts) pour que Strava ou intervals.icu comptent l'effort. Distance virtuelle, comme sur des rouleaux.
   */
  readonly warmupRecords: ActivityRecord[] = [];
  private warmupClock0: number | null = null;
  private warmupAcc = 0;
  private warmupDistM = 0;
  elapsedS = 0;
  elevationGainM = 0;
  gradePercent = 0;
  /** Consigne ERG imposée par une séance (W) ; null = simulation de pente. */
  ergTarget: number | null = null;
  private ergAcc = 0;
  /**
   * Sens de marche sur l'itinéraire : 1 = sens normal, −1 = après un demi-tour (on remonte
   * l'itinéraire, la pente et le vent s'inversent ; ni segment ni tour comptés).
   */
  dir: 1 | -1 = 1;
  /** Économie due à l'aspiration (0–1), fournie par le serveur, les coureurs IA ou les véhicules proches. */
  draft = 0;
  /** Revêtement OSM sous les roues (tenu à jour par la boucle de jeu). */
  surface = 'asphalt';
  /** Abri du vent 0–1 (rue de village, sous-bois). */
  shelter = 0;
  /** Pluie 0–1 (chaussée mouillée). */
  rain = 0;
  /** Freinage avant un virage serré pris trop vite (vrai pendant le freinage). */
  braking = false;
  /** Coefficient de roulement effectif au dernier pas. */
  crr: number;
  /** Vent de face ressenti à hauteur du coureur (m/s), au dernier pas. */
  windMs = 0;
  /** Vent latéral (m/s, positif : souffle vers la droite de la route dans le sens de marche). */
  crossWindMs = 0;
  /** Vent de face hors abri (m/s, négatif : vent de dos), pour les coureurs IA qui roulent sur la même route. */
  headWindMs = 0;
  /** Puissance économisée par l'aspiration en ce moment (W). */
  draftSavedW = 0;
  /** En groupe : temps dans les roues (s), énergie économisée (J), relais pris. */
  readonly group = { draftS: 0, savedJ: 0, pulls: 0 };
  /** Quelqu'un est dans ma roue (tenu à jour par la boucle de jeu). */
  wheelFollowed = false;
  private pullS = 0;
  private pullCounted = false;
  /** Puissance après lissage (volant d'inertie), celle qui fait avancer le vélo. */
  readonly smoothedPower = new PowerSmoother(0.5);
  lap = 1;
  readonly records: ActivityRecord[] = [];
  private startMs = Date.now();
  /** Heure de départ de la sortie (ms) : FIT, historique, Strava ; recalée à la fin d'un échauffement sur place. */
  get startT(): number {
    return this.startMs;
  }

  /**
   * Fin de l'échauffement sur place : le coureur s'élance et l'heure de départ de la sortie devient maintenant,
   * pour que le FIT (et Strava) ne commence pas au début de l'échauffement. Rien n'a été enregistré pendant
   * l'échauffement ; si des mesures existent déjà, l'heure de départ ne bouge pas.
   */
  leaveWarmup(nowMs = Date.now()): void {
    this.inPlace = false;
    if (this.records.length || this.elapsedS > 0) return;
    // Après la dernière mesure d'échauffement : les tours du FIT se suivent sans chevauchement.
    const lastWarm = this.warmupRecords.at(-1)?.t;
    this.startMs = lastWarm !== undefined ? Math.max(nowMs, lastWarm + 1) : nowMs;
  }
  segment: SegmentEffort | null = null;
  readonly segmentResults: SegmentResult[] = [];
  /** Photos automatiques au sommet des côtes (data URL JPEG), pour l'image de partage et la vidéo résumé. */
  readonly summitPhotos: string[] = [];
  /** Fins de tour (epoch ms), pour les tours du FIT. */
  readonly lapTimes: number[] = [];
  /** Séance en cours : les tours du FIT suivent les étapes de la séance, pas les tours de boucle. */
  workoutLaps = false;
  onSegmentDone?: (r: SegmentResult) => void;
  /** Départ d'un segment (KOM, sprint) franchi. */
  onSegmentStart?: (seg: RouteSegment) => void;
  onLap?: (lap: number) => void;

  private readonly opts: RideOptions;
  private readonly poseCtl = new PoseController();
  private readonly smoother = new TrainerGradeSmoother(0);
  private readonly np = new NormalizedPowerAccumulator();
  private readonly power3s: Array<{ t: number; w: number }> = [];
  private totalWork = 0;
  private lastY: number | null = null;
  private recAcc = 0;
  private trainerAcc = 0;
  private segWatts = 0;
  private segSamples = 0;
  private readonly referenceRatio: number;
  /** Cadence calculée quand elle n'est pas mesurée (lissée) et battement léger autour. */
  private simCadence = 0;
  private simBeat = 0;
  private readonly sample = { x: 0, y: 0, z: 0, dirX: 1, dirZ: 0, grade: 0, d: 0 };
  private readonly env: Environment = { airDensity: 1.2, windSpeedMs: 0 };
  /** Paramètres vus par le serveur (inertie entière) : servent à la prédiction locale en salle. */
  private readonly serverParams: RiderPhysicsParams;
  /**
   * Sortie en salle : le serveur fait foi. La prédiction locale prend alors exactement ses conditions
   * (pas d'abri du vent, inertie entière) pour ne pas diverger de la position autoritaire.
   */
  serverPhysics = false;

  /** Vélo imposé par la salle (équipement égalisé) : la prédiction en salle reprend les paramètres du serveur. */
  setServerBike(base: RiderPhysicsParams): void {
    Object.assign(this.serverParams, rideParams(base, this.opts.profile.heightCm, this.opts.profile.massKg));
  }

  constructor(opts: RideOptions) {
    this.opts = opts;
    // Tout à droite de la chaussée, l'axe du vélo à ≈ 50 cm de la ligne de rive (code de la route).
    // Voie voulue : celle de droite ; la position de départ reste sur la chaussée réelle du tronçon.
    this.lateralIntent = Math.min(roadHalfM(opts.track.route.roadWidthM), Math.max(0.6, rightLaneM(opts.track.route.roadWidthM) - 0.3));
    const start = sharedRoadCorridor().steeringBounds(opts.track, opts.startDistM ?? 0, 0, 1, this.bounds);
    this.lateralM = THREE.MathUtils.clamp(this.lateralIntent, -start.left, start.right);
    // Morphologie : le CdA du vélo vaut pour un coureur de 1,78 m et 75 kg.
    const base = paramsFromProfile(opts.profile);
    this.params = rideParams(base, opts.profile.heightCm, opts.profile.massKg, opts.inertiaFactor ?? 1);
    this.serverParams = rideParams(base, opts.profile.heightCm, opts.profile.massKg);
    this.crr = this.params.crr;
    const gearing = opts.gearing ?? DEFAULT_GEARING;
    this.gears = buildGearTable(gearing);
    this.referenceRatio = opts.referenceRatio ?? gearing.referenceRatio;
    this.gearIndex = neutralGearIndex(gearing, this.gears);
    this.state = createRiderState({ distM: opts.startDistM ?? 0 });
  }

  /** Itinéraire de la sortie. */
  get route(): RouteTrack['route'] {
    return this.opts.track.route;
  }

  get gear(): Gear {
    return this.gears[this.gearIndex] as Gear;
  }

  enableBuildingCollisions(collision: RouteBuildingCollision, initial?: RouteObstaclePose): void {
    this.collision = collision;
    if (initial) {
      this.opts.startDistM = this.state.distM = initial.distM;
      this.state.speedMs = initial.speedMs;
      this.lateral = initial.lateral;
      if (this.opts.track.route.loop) this.lap = Math.max(1, Math.floor(initial.distM / this.opts.track.length) + 1);
    }
    const bounds = collision.steeringBounds(this.opts.track, this.state.distM, 0, this.dir, this.bounds);
    this.lateral = THREE.MathUtils.clamp(this.lateral, -bounds.left, bounds.right);
    if (!collision.isClear(this.opts.track, this.state.distM, this.lateral)) this.lateral = 0;
    this.lateralIntent = this.lateral;
  }

  /** Place voulue sur la largeur (m, repère du tracé) ; la position la rejoint à la vitesse de la direction. */
  get laneIntent(): number {
    return this.lateralIntent;
  }

  setLaneIntent(m: number): void {
    const half = roadHalfM(this.opts.track.route.roadWidthM);
    this.lateralIntent = THREE.MathUtils.clamp(m, -half, half);
  }

  get steeringTarget(): number {
    return this.collision ? this.lateralIntent : this.lateral;
  }

  constrainPosition(prevD: number, prevLateral: number, dt: number): void {
    const track = this.opts.track;
    if (this.collision) this.lateral = this.collision.apply(track, prevD, prevLateral, this.state, this.lateral, roadHalfM(track.route.roadWidthM), dt);
  }

  /** Demi-tour sur place : on repart dans l'autre sens, sur la voie de droite. */
  uturn(): void {
    const prevLateral = this.lateral;
    this.dir = this.dir > 0 ? -1 : 1;
    this.lateral = -this.lateral;
    this.state.speedMs = Math.min(this.state.speedMs, 3);
    this.constrainPosition(this.state.distM, prevLateral, 0);
    this.lateralIntent = this.lateral;
    this.smoothedPower.reset(this.inputs.watts);
  }

  /** Vitesses virtuelles actives (Zwift Cog) ; faux avec une cassette réelle. */
  get virtualShifting(): boolean {
    return this.opts.drivetrain !== 'cassette';
  }

  /** Libellé du rapport pour le HUD : virtuel (« 50×17 ») ou réel (rapport lu sur la commande si elle le donne). */
  get gearLabel(): string {
    if (this.virtualShifting) return `${this.gear.chainring}×${this.gear.cog}`;
    const g = this.inputs.realGear;
    return g ? `${g.front}·${g.rear}${this.opts.cassetteSpeeds ? `/${this.opts.cassetteSpeeds}` : ''}` : 'cassette';
  }

  /** Change de vitesse ; renvoie faux si rien n'a changé (butée, cassette réelle). */
  shift(delta: number): boolean {
    // Cassette réelle : le dérailleur change la vitesse du volant d'inertie, rien à simuler.
    if (!this.virtualShifting) return false;
    const before = this.gearIndex;
    this.gearIndex = shiftGear(this.gearIndex, delta, this.gears);
    return this.gearIndex !== before;
  }

  /** Difficulté du home trainer : part de la pente ressentie (0 à 1). */
  get trainerDifficulty(): number {
    return this.opts.trainerDifficulty;
  }

  /** Difficulté du home trainer (part de la pente ressentie) changée d'un pas en roulant ; renvoie la nouvelle valeur. */
  adjustTrainerDifficulty(dir: 1 | -1): number {
    const v = Math.round((this.opts.trainerDifficulty + dir * TRAINER_DIFFICULTY_STEP) * 20) / 20;
    this.opts.trainerDifficulty = Math.max(0, Math.min(1, v));
    return this.opts.trainerDifficulty;
  }

  /** Braquet choisi directement (manette OpenBikeControl), compté depuis 0, borné à la table des braquets. */
  selectGear(index: number): void {
    if (!this.virtualShifting || !Number.isFinite(index)) return;
    this.gearIndex = Math.max(0, Math.min(this.gears.length - 1, Math.round(index)));
  }

  /** Puissance moyenne sur 3 s (affichage). */
  watts3s(): number {
    if (!this.power3s.length) return 0;
    return this.power3s.reduce((s, p) => s + p.w, 0) / this.power3s.length;
  }

  avgWatts(): number {
    return this.elapsedS > 0 ? this.totalWork / this.elapsedS : 0;
  }

  /** Travail produit depuis le départ (kJ) : sert à l'XP. */
  get workKJ(): number {
    return this.totalWork / 1000;
  }

  /** Secondes enregistrées avec la puissance du simulateur (touches +/−, aucun vrai capteur). */
  simulatedS = 0;
  /** Sortie pédalée au simulateur (plus de 10 % du temps) : hors classements et records. */
  get simulated(): boolean {
    return this.records.length > 0 && this.simulatedS > this.records.length * 0.1;
  }

  normalizedPower(): number {
    return this.np.value;
  }

  /** Vent météo (m/s) qui change pendant la sortie (météo évolutive). */
  setWind(ms: number, from?: number): void {
    this.opts.wind = { ms, from: from ?? this.opts.wind?.from ?? 4.4 };
  }

  /** Vent apparent de face (m/s) selon la direction de la route. */
  private headwind(dirX: number, dirZ: number): number {
    const w = this.opts.wind;
    return w ? headwindAlong(w.ms, w.from, dirX, dirZ) : 0;
  }

  /** Vent latéral (m/s) : composante vers la droite du sens de marche (droite de (x, z) = (−z, x)). */
  private crosswind(dirX: number, dirZ: number): number {
    const w = this.opts.wind;
    if (!w || w.ms <= 0) return 0;
    return (-Math.sin(w.from) * -dirZ + Math.cos(w.from) * dirX) * w.ms;
  }

  /** Freinage avant les virages serrés pris trop vite (voir cornerBrake.ts). */
  private brakeForCorners(prevDist: number, dt: number): void {
    const v = this.state.speedMs;
    this.state.speedMs = brakeForCorners(this.opts.track, prevDist, this.dir, v, cornerGrip(this.rain, this.surface), dt);
    this.braking = this.state.speedMs < v;
  }

  update(dt: number, source: InputSource, steer: number): void {
    this.inputs = source.read();
    // Cadence non mesurée (simulateur, invité) : celle qu'imposent la vitesse et le rapport engagé. Gros braquet en
    // côte, elle tombe ; petit braquet, elle remonte. Un léger battement évite une valeur figée.
    // Le coureur simulé change de rapport comme un vrai : celui qui donne ≈ 90 tr/min, quel que soit le rapport
    // virtuel affiché (rien ne le passait : 129 tr/min à 60 km/h, 30 tr/min en côte). Au-delà de 125 tr/min même sur
    // le plus grand braquet (descente très rapide), il arrête de pédaler : roue libre.
    if (this.inputs.cadenceSimulated) {
      const ratio = (this.gears[bestGearForCadence(this.state.speedMs, 90, this.gears)] as Gear | undefined)?.ratio ?? this.referenceRatio;
      const cad = cadenceForSpeed(this.state.speedMs, ratio);
      const target = this.inputs.watts > 5 && cad <= 125 ? Math.max(30, cad) : 0;
      this.simCadence += (target - this.simCadence) * Math.min(1, dt * 4);
      this.simBeat += dt;
      this.inputs = { ...this.inputs, cadence: target > 0 ? this.simCadence + Math.sin(this.simBeat * 0.7) * 1.5 : 0 };
    }
    if (this.paused) return;
    if (this.inPlace) {
      steer = 0;
      this.warmupS += dt;
    } else this.elapsedS += dt;
    // Horloge de la sortie : temps en mouvement (pauses exclues), indépendante de la cadence d'affichage.
    const now = this.startT + this.elapsedS * 1000;
    const track = this.opts.track;
    const s = track.sample(this.state.distM, this.sample);
    // Pente dans le sens de marche (inversée après un demi-tour).
    const grade = this.inPlace ? 0 : s.grade * this.dir;
    this.gradePercent = grade;
    this.headWindMs = this.headwind(s.dirX * this.dir, s.dirZ * this.dir);
    this.crossWindMs = this.crosswind(s.dirX * this.dir, s.dirZ * this.dir);
    // Mêmes conditions que le serveur (rideStepConditions) ; en salle, sans l'abri du vent ni le réglage
    // d'inertie, que le serveur ne connaît pas : la prédiction locale suit alors la vitesse qui fait foi.
    const env = this.env;
    const params = this.serverPhysics ? this.serverParams : this.params;
    this.crr = rideStepConditions(env, params, { altitudeM: s.y, headwindMs: this.headWindMs, shelter: this.serverPhysics ? 0 : this.shelter, rain: this.rain, surface: this.surface, tyre: this.opts.profile.bike.tyre, standardAtmosphere: this.serverPhysics });
    this.windMs = env.windSpeedMs;
    const cdaFactor = (1 - this.draft) * poseCdaFactor(this.pose, grade, this.state.speedMs);
    const prevDist = this.state.distM;
    // Statistiques de groupe : aspiration et relais.
    {
      const va = this.state.speedMs + env.windSpeedMs;
      this.draftSavedW = this.draft > 0.01 ? Math.max(0, this.draft * 0.5 * env.airDensity * this.params.cda * va * Math.abs(va) * this.state.speedMs) : 0;
    }
    if (this.draft > 0.05) {
      this.group.draftS += dt;
      this.group.savedJ += this.draftSavedW * dt;
    }
    if (this.wheelFollowed && this.draft < 0.05 && this.state.speedMs > 3) {
      this.pullS += dt;
      if (this.pullS >= 10 && !this.pullCounted) {
        this.group.pulls++;
        this.pullCounted = true;
      }
    } else {
      this.pullS = 0;
      this.pullCounted = false;
    }
    stepRider(
      this.state,
      {
        watts: this.smoothedPower.update(this.inputs.watts, dt),
        gradePercent: grade,
        params,
        env,
        cdaFactor,
        crr: this.crr,
        footDownBelowMs: FOOT_DOWN_SPEED_MS,
      },
      dt,
    );
    this.brakeForCorners(prevDist, dt);
    if (this.brake > 0) this.state.speedMs = Math.max(0, this.state.speedMs - this.brake * BRAKE_DECEL_MS2 * dt);
    // Sens inverse : stepRider avance toujours ; on recule d'autant sur l'itinéraire.
    if (this.dir < 0) {
      this.state.distM = prevDist - (this.state.distM - prevDist);
      if (!track.route.loop && this.state.distM < 0) {
        this.state.distM = 0;
        this.state.speedMs = 0;
      }
    }
    // Échauffement sur place : la vitesse reste (roue et jambes animées), la position non.
    if (this.inPlace) this.state.distM = prevDist;
    // Direction dans le repère du tracé. La consigne reste distincte de la pose au contact.
    const half = roadHalfM(track.route.roadWidthM);
    // Quelqu'un arrive en face : on ne passe pas sur sa moitié ; déjà dessus, on la quitte à la vitesse de la direction.
    this.facing = !!this.oncoming?.(this.state.distM, this.dir, oncomingLookM(this.state.speedMs));
    if (this.collision) {
      const prevLateral = this.lateral;
      const step = PILOT_LATERAL_SPEED_MS * dt;
      this.lateralIntent = THREE.MathUtils.clamp(this.lateralIntent + steer * this.dir * step, -half, half);
      if (this.facing) this.lateralIntent = clampToOwnHalf(this.lateralIntent, this.dir, -half, half);
      // Rester sur la chaussée et contourner les façades à venir ; la consigne reprend ensuite.
      const bounds = this.collision.steeringBounds(track, this.state.distM, this.state.speedMs, this.dir, this.bounds);
      let target = THREE.MathUtils.clamp(this.lateralIntent, -bounds.left, bounds.right);
      if (this.facing) target = clampToOwnHalf(target, this.dir, -bounds.left, bounds.right);
      this.lateral += THREE.MathUtils.clamp(target - this.lateral, -step, step);
      this.lateral = THREE.MathUtils.clamp(this.lateral, -bounds.left, bounds.right);
      this.constrainPosition(prevDist, prevLateral, dt);
    }
    // Tour de boucle.
    if (this.dir > 0 && track.route.loop && Math.floor(this.state.distM / track.length) > Math.floor(prevDist / track.length)) {
      this.lap++;
      if (!this.workoutLaps) this.lapTimes.push(this.startT + this.elapsedS * 1000);
      this.onLap?.(this.lap);
    }
    if (!this.collision) {
      // Tous les parcours : la direction règle la voie voulue ; la position la suit sans sortir de la chaussée
      // réelle du tronçon (rétrécissements anticipés), puis regagne cette voie quand la route s'élargit.
      const step = CLASSIC_LATERAL_SPEED_MS * dt;
      this.lateralIntent = THREE.MathUtils.clamp(this.lateralIntent + steer * this.dir * step, -half, half);
      if (this.facing) this.lateralIntent = clampToOwnHalf(this.lateralIntent, this.dir, -half, half);
      const bounds = sharedRoadCorridor().steeringBounds(track, this.state.distM, this.state.speedMs, this.dir, this.bounds);
      let target = THREE.MathUtils.clamp(this.lateralIntent, -bounds.left, bounds.right);
      if (this.facing) target = clampToOwnHalf(target, this.dir, -bounds.left, bounds.right);
      this.lateralM += THREE.MathUtils.clamp(target - this.lateralM, -step, step);
      this.lateralM = THREE.MathUtils.clamp(this.lateralM, -bounds.left, bounds.right);
    }
    this.pose = this.poseCtl.update(
      { watts: this.inputs.watts, cadence: this.inputs.cadence, gradePercent: grade, ftpWatts: this.opts.profile.ftpWatts, speedMs: this.state.speedMs, standWatts: this.opts.standWatts, sensorPose: this.inputs.riderPosition, sprint: this.segment?.seg.kind === 'sprint' },
      dt,
    );

    if (!this.inPlace) this.totalWork += this.inputs.watts * dt;
    // Puissance 3 s (affichage) : sur l'horloge qui avance aussi pendant l'échauffement.
    const clock = this.startT + (this.elapsedS + this.warmupS) * 1000;
    this.power3s.push({ t: clock, w: this.inputs.watts });
    while (this.power3s.length && (this.power3s[0] as { t: number }).t < clock - 3000) this.power3s.shift();
    const y = s.y;
    if (this.lastY !== null && y > this.lastY) this.elevationGainM += y - this.lastY;
    this.lastY = y;

    // Home trainer : pente lissée, au plus 4 commandes/s.
    this.trainerAcc += dt;
    const target = computeTrainerGrade({
      gradePercent: grade,
      speedMs: this.state.speedMs,
      gearRatio: this.virtualShifting ? this.gear.ratio : this.referenceRatio,
      referenceRatio: this.referenceRatio,
      // Le trainer simule le vélo sur enrobé sec : le revêtement et la pluie se sentent en plus.
      params: this.crr === this.params.crr ? this.params : { ...this.params, crr: this.crr },
      trainer: trainerModelFor(this.params, env),
      env,
      cdaFactor,
      trainerDifficulty: this.opts.trainerDifficulty,
    });
    if (this.ergTarget !== null) {
      // Séance : consigne ERG renvoyée chaque seconde (le power match corrige côté DeviceManager).
      this.ergAcc += dt;
      if (this.ergAcc >= 1) {
        this.ergAcc = 0;
        source.sendTrainer({ kind: 'erg', watts: Math.round(this.ergTarget) });
      }
      this.smoother.reset(target);
    } else {
      const send = this.smoother.update(target, dt);
      if (send !== null) {
        source.sendTrainer({
          kind: 'simulation',
          gradePercent: send,
          windSpeedMs: 0,
          crr: this.params.crr,
          cw: 0.5 * env.airDensity * this.params.cda,
          // Zwift Hub (braquet et pente au trainer) ou trainer sans pente (ERG d'après cadence et braquet).
          virtualGear: {
            roadGradePercent: difficultyScaledGrade(grade, this.opts.trainerDifficulty),
            ...(this.virtualShifting ? { gearRatio: this.gear.ratio } : {}),
            totalMassKg: this.params.massKg,
          },
        });
      }
    }

    // Ventilateur : consigne calculée par la source selon le mode choisi (vitesse, FC, pente, manuel).
    source.updateFan?.({ speedKmh: this.state.speedMs * 3.6, gradePercent: s.grade, ...(this.inputs.hr !== undefined ? { heartRateBpm: this.inputs.hr } : {}) });

    // Échauffement sur place : rien n'est compté dans la sortie ; les mesures vont à part (premier tour du FIT).
    if (this.inPlace) {
      this.warmupClock0 ??= Date.now() - (this.warmupS - dt) * 1000;
      this.warmupDistM += this.state.speedMs * dt;
      this.warmupAcc += dt;
      if (this.warmupAcc >= 1) {
        this.warmupAcc -= 1;
        this.warmupRecords.push(this.sampleRecord(this.warmupClock0 + this.warmupS * 1000, this.warmupDistM, 0, s));
      }
      return;
    }
    this.updateSegments(now);

    // Enregistrement 1 Hz.
    this.recAcc += dt;
    if (this.recAcc >= 1) {
      this.recAcc -= 1;
      this.np.add(this.inputs.watts);
      const i = this.inputs;
      if (i.cadenceSimulated) this.simulatedS++;
      this.records.push(this.sampleRecord(now, this.state.distM - (this.opts.startDistM ?? 0), grade, s));
    }
  }

  /** Mesure enregistrée à l'instant `t` (sortie ou échauffement). */
  private sampleRecord(t: number, distanceM: number, grade: number, s: { x: number; z: number; y: number }): ActivityRecord & { x: number; z: number } {
    const i = this.inputs;
    return {
      t,
      distanceM,
      speedMs: this.state.speedMs,
      altitudeM: s.y,
      watts: Math.round(i.watts),
      cadence: Math.round(i.cadence),
      ...(i.hr !== undefined ? { hr: Math.round(i.hr) } : {}),
      ...(i.balanceLeft !== undefined ? { balanceLeft: i.balanceLeft } : {}),
      ...(i.teLeft !== undefined ? { teLeft: i.teLeft, teRight: i.teRight } : {}),
      ...(i.psLeft !== undefined ? { psLeft: i.psLeft, psRight: i.psRight } : {}),
      gradePercent: grade,
      x: s.x,
      z: s.z,
    } as ActivityRecord & { x: number; z: number };
  }

  /**
   * Arrivée d'un itinéraire aller simple : la sortie s'arrête au bout de la route, avant que le segment en cours
   * (montée qui finit au sommet) ait été dépassé. On le clôt au temps présent s'il se termine à moins de `marginM`
   * de l'arrivée ; renvoie le résultat (ou null).
   */
  closeSegmentAtFinish(marginM = 5): SegmentResult | null {
    const seg = this.segment?.seg;
    if (!this.segment || !seg || this.opts.track.route.loop) return null;
    if (seg.endM < this.opts.track.length - marginM) return null;
    const res = { seg, timeS: (this.startT + this.elapsedS * 1000 - this.segment.startT) / 1000, avgWatts: this.segWatts / Math.max(this.segSamples, 1) };
    this.segmentResults.push(res);
    this.segment = null;
    this.onSegmentDone?.(res);
    return res;
  }

  private updateSegments(now: number): void {
    const track = this.opts.track;
    // À contresens : segment en cours abandonné, aucun nouveau.
    if (this.dir < 0) {
      this.segment = null;
      return;
    }
    const d = track.wrap(this.state.distM);
    // Distance depuis le début d'un segment : repliée sur une boucle, signée sinon (wrap bornerait
    // les distances négatives à 0 et ouvrirait le segment dès le départ).
    const relTo = (startM: number) => (track.route.loop ? track.wrap(d - startM) : d - startM);
    if (this.segment) {
      const seg = this.segment.seg;
      const len = seg.endM - seg.startM;
      const rel = relTo(seg.startM);
      this.segWatts += this.inputs.watts;
      this.segSamples++;
      if (rel > len || rel < 0) {
        const res = { seg, timeS: (now - this.segment.startT) / 1000, avgWatts: this.segWatts / Math.max(this.segSamples, 1) };
        this.segmentResults.push(res);
        this.segment = null;
        this.onSegmentDone?.(res);
      } else this.segment.progress = rel / len;
      return;
    }
    for (const seg of track.route.segments) {
      const rel = relTo(seg.startM);
      if (rel >= 0 && rel < 4) {
        this.segment = { seg, startT: now, progress: 0 };
        this.segWatts = 0;
        this.segSamples = 0;
        this.onSegmentStart?.(seg);
        break;
      }
    }
  }
}
