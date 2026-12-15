import * as THREE from 'three/webgpu';
import type { CameraMode, PairCameraTune, RouteTrack } from '@allezrobert/shared';
import { FreeFlyCamera } from './freecam.ts';
import { getLang, tx } from '../i18n/index.ts';
import { buzzOffset } from './roadBuzz.ts';
import { LOW_POLY } from '../engine/style.ts';
import { CameraBoom, keepInFrame, type Occlusion } from './chaseFraming.ts';
import { cameraTuneOffsets } from './cameraTune.ts';

/** Modes de la caméra du jeu : ceux du protocole (appli compagnon) plus la caméra libre, locale. */
export type RigMode = CameraMode | 'free';

export interface CameraTarget {
  position: THREE.Vector3;
  /** Direction de marche (unitaire, plan horizontal). */
  dir: THREE.Vector3;
  distM: number;
  speedMs: number;
  /** Sens de marche sur l'itinéraire (−1 après un demi-tour) : « devant » = distM − x. */
  sign?: 1 | -1;
  /** Yeux du coureur (repère monde), pour la vue subjective ; à défaut, position estimée. */
  eye?: THREE.Vector3;
  /** Milieu des mains sur les cocottes (repère monde) : la vue subjective garde le cintre en bas de l'image. */
  hands?: THREE.Vector3;
  /** Vibration du revêtement sous les roues (0 = lisse, 1 = pavés), voir roadBuzz.ts. */
  buzz?: number;
  /** Demi-tour en cours : vue de poursuite élargie, même depuis une vue embarquée (on voit le vélo tourner). */
  uturn?: boolean;
  /** Coureur tel qu'il est affiché (arc du demi-tour) : la caméra le suit du regard pendant le demi-tour. */
  subject?: THREE.Vector3;
}

const _up = new THREE.Vector3(0, 1, 0);
const _center = new THREE.Vector3();
// Vecteurs de travail de CameraRig.update (aucune allocation par image).
const _desired = new THREE.Vector3();
const _look = new THREE.Vector3();
const _tmp = new THREE.Vector3();
/**
 * Vues embarquées (cockpit, caméra casque) : caméra placée par rapport aux yeux animés du coureur (tête
 * masquée), `up` m au-dessus (négatif : dessous), `back` m en arrière ; regard **dans l'axe du vélo** (le
 * cintre reste droit à l'écran, même en roulant sur le côté de la route ou en virage), baissé pour poser
 * les mains à `handsAt` de la hauteur de l'image ; grand angle `hfov`° en horizontal (focale verticale déduite).
 * Mesuré sur le modèle : mains ≈ 66 cm sous les yeux et seulement 16 cm devant (presque à la verticale).
 * Pour voir le cintre devant soi, la caméra descend à hauteur de poitrine, derrière les mains.
 * En développement, `window.__arOnboard` permet de régler ces valeurs en direct.
 */
interface OnboardView {
  up: number;
  back: number;
  hfov: number;
  handsAt: number;
}
const ONBOARD: Record<'cockpit' | 'action', OnboardView> = {
  /** Cockpit : à hauteur des avant-bras, juste derrière les mains (cintre sur la moitié de la largeur, compteur au centre). */
  // Style jeu vidéo : plus haut et plus en retrait (tout le cintre, les cocottes et le compteur dans le bas de l'image).
  cockpit: LOW_POLY ? { up: -0.4, back: 0.3, hfov: 95, handsAt: 0.8 } : { up: -0.57, back: 0.07, hfov: 100, handsAt: 0.62 },
  /** Caméra casque : plus haut et plus en retrait (épaules et manches dans les coins hauts), plus grand angle, plus de route. */
  action: { up: -0.4, back: 0.3, hfov: 110, handsAt: 0.72 },
};
if (import.meta.env?.DEV && typeof window !== 'undefined') (window as unknown as { __arOnboard: typeof ONBOARD }).__arOnboard = ONBOARD;
/** Poursuite : recul derrière le coureur et hauteur au-dessus du sol (m). Rapprochée (elle était à 5,2 m et 2,1 m). */
// Plus près et plus bas qu'à l'origine (3,5 m / 1,75 m) : le sol défile au premier plan, la vitesse se sent.
const CHASE_BACK = 3.0;
const CHASE_UP = 1.5;
const CHASE_MIN_ZOOM = 0.62;
const CHASE_MAX_ZOOM = 4;
const WHEEL_VIEWS: readonly RigMode[] = ['cockpit', 'gopro', 'action', 'chase', 'photo', 'drone', 'tv', 'free'];
const WHEEL_VIEW_STEP = 90;
/** Orbite de la caméra photo et du drone : toujours dans l'arc derrière le coureur (rad de part et d'autre). */
const PHOTO_MAX_YAW = 1.2;
/**
 * Vue d'arrivée : angle de l'orbite (rad, négatif = vers la gauche du coureur), recul et hauteur (m). Trois-quarts avant
 * gauche : on voit le pied gauche posé (clip pied à terre) et, derrière, les IA rangées sur la gauche.
 */
const ARRIVAL_YAW = -1.9;
const ARRIVAL_BACK = 3.6;
const ARRIVAL_UP = 1.25;

/**
 * Caméras : poursuite (par défaut), cockpit (vue subjective), caméra embarquée, drone,
 * réalisation TV (plans fixes en bord de route qui se succèdent), mode photo (orbite à la
 * souris), caméra libre (vol au clavier et à la souris, voir FreeFlyCamera).
 */
export class CameraRig {
  mode: RigMode = 'chase';
  /** Caméra libre (mode « free ») : vol indépendant du coureur. */
  readonly free: FreeFlyCamera;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly track: RouteTrack;
  private readonly groundAt: (x: number, z: number) => number;
  private readonly smoothPos = new THREE.Vector3();
  private readonly smoothLook = new THREE.Vector3();
  private initialized = false;
  private tvSpot: { pos: THREE.Vector3; untilD: number } | null = null;
  private droneAngle = 0;
  /** Ouverture du champ due à la vitesse (°), lissée. */
  private fovBoost = 0;
  /** Demi-tour : 0 → 1, la poursuite recule et monte (lissé). */
  private uturnPull = 0;
  private readonly aheadSample = { x: 0, y: 0, z: 0, dirX: 1, dirZ: 0, grade: 0, d: 0 };
  private photo = { yaw: 0, pitch: 0.15, dist: 3 };
  private readonly chaseMouse = { yaw: 0, pitch: 0, zoom: 1 };
  private readonly chaseView = { yaw: 0, pitch: 0, zoom: 1 };
  private readonly mouseEvents = new AbortController();
  private readonly dom: HTMLElement;
  private dragId: number | null = null;
  private pointerX = 0;
  private pointerY = 0;
  private wheelTravel = 0;
  private lastWheelAt = -Infinity;
  private lastWheelModeAt = -Infinity;
  /** Regarder derrière soi (touche X maintenue) : caméra devant le coureur, tournée vers l'arrière. */
  lookBack = false;
  /** Objets qui bloquent la vue (bâtiments) : la caméra TV cherche un plan dégagé. */
  /**
   * Obstacles entre deux points (bâtiments) : fraction du segment a → b au premier obstacle, null si dégagé.
   * Branché sur les emprises des bâtiments (voir FootprintIndex).
   */
  occlusion: Occlusion | null = null;
  /** Bras de la poursuite et du coup d'œil en arrière : la caméra s'arrête avant le premier bâtiment (voir chaseFraming.ts). */
  private readonly boom = new CameraBoom();
  /** Centre du coureur pour le recadrage, lissé (≈ 0,1 s) : un saut de la trajectoire d'affichage ne fait pas sauter le décor. */
  private readonly subjectCenter = new THREE.Vector3();
  private subjectInit = false;
  /** Côté du coureur par rapport au regard, gardé d'une image à l'autre (voir keepInFrame). */
  private readonly frameHint = { side: 0 };
  /**
   * Poursuite : cap de la caméra (rad), lissé. Placée derrière le cap instantané, la caméra
   * balayait un arc de 5 m en un quart de seconde dans les virages serrés.
   */
  private chaseYaw = 0;
  /** Virage : 0 → 1, la poursuite recule et monte un peu le temps que le vélo tourne (lissé, retour plus lent). */
  private turnPull = 0;
  /**
   * Arrivée d'un parcours : la poursuite tourne lentement vers l'avant gauche du coureur arrêté (pied à terre, IA rangées
   * derrière lui à gauche), un peu plus loin et plus bas ; 0 → 1, lissé.
   */
  private arrival = false;
  private arrivalBlend = 0;
  /**
   * Réglage de la poursuite choisi sur le téléphone (crans de hauteur et d'inclinaison, voir cameraTune.ts). Les
   * décalages suivent la valeur choisie en ≈ 0,5 s (lissés) : un appui ne fait pas sauter l'image.
   */
  tune: PairCameraTune = { height: 0, tilt: 0 };
  private tuneUp = 0;
  private tuneTilt = 0;

  showArrival(on: boolean): void {
    this.arrival = on;
  }

  constructor(camera: THREE.PerspectiveCamera, track: RouteTrack, groundAt: (x: number, z: number) => number, dom: HTMLElement) {
    this.camera = camera;
    this.track = track;
    this.groundAt = groundAt;
    this.dom = dom;
    this.free = new FreeFlyCamera(camera, dom, groundAt, true);
    this.free.exitHint = getLang() === 'fr'
      ? '<kbd>molette</kbd> changer de vue · <kbd>1</kbd> poursuite'
      : tx('<kbd>wheel</kbd> change view · <kbd>1</kbd> chase');
    const { signal } = this.mouseEvents;
    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary || (this.mode !== 'chase' && this.mode !== 'photo')) return;
      this.dragId = e.pointerId;
      this.pointerX = e.clientX;
      this.pointerY = e.clientY;
      dom.setPointerCapture(e.pointerId);
    }, { signal });
    dom.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.dragId) return;
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) {
        this.endDrag();
        return;
      }
      const dx = e.clientX - this.pointerX;
      const dy = e.clientY - this.pointerY;
      this.pointerX = e.clientX;
      this.pointerY = e.clientY;
      if (this.mode === 'photo') {
        this.photo.yaw = THREE.MathUtils.clamp(this.photo.yaw - dx * 0.005, -PHOTO_MAX_YAW, PHOTO_MAX_YAW);
        this.photo.pitch = THREE.MathUtils.clamp(this.photo.pitch + dy * 0.004, -0.2, 1.3);
      } else {
        const sensitivity = 1 / Math.sqrt(Math.max(1, this.chaseMouse.zoom));
        this.chaseMouse.yaw -= dx * 0.005 * sensitivity;
        this.chaseMouse.pitch = THREE.MathUtils.clamp(this.chaseMouse.pitch + dy * 0.004 * sensitivity, -0.45, 0.9);
      }
    }, { signal });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      dom.addEventListener(event, (e) => {
        if (e.pointerId === this.dragId) this.endDrag();
      }, { signal });
    }
    window.addEventListener('blur', () => this.endDrag(), { signal });
    dom.addEventListener('dblclick', (e) => {
      if (e.button !== 0 || this.mode !== 'chase') return;
      this.chaseMouse.yaw = Math.round(this.chaseView.yaw / (2 * Math.PI)) * 2 * Math.PI;
      this.chaseMouse.pitch = 0;
      this.chaseMouse.zoom = 1;
    }, { signal });
    dom.addEventListener('wheel', (e) => this.onWheel(e), { signal, passive: false });
  }

  private onWheel(e: WheelEvent): void {
    const delta = e.deltaY || (e.shiftKey ? e.deltaX : 0);
    if (e.ctrlKey || !delta || (!e.shiftKey && Math.abs(e.deltaX) > Math.abs(delta))) return;
    if (e.shiftKey && this.mode !== 'photo') return;
    e.preventDefault();
    const pixels = delta * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? this.dom.clientHeight : 1);
    const factor = Math.exp(THREE.MathUtils.clamp(pixels, -240, 240) * 0.0016);
    if (this.mode === 'photo' && e.shiftKey) {
      this.photo.dist = THREE.MathUtils.clamp(this.photo.dist * factor, 0.8, 25);
      return;
    }

    const outward = pixels > 0;
    const limit = outward ? CHASE_MAX_ZOOM : CHASE_MIN_ZOOM;
    if (this.mode === 'chase' && this.chaseMouse.zoom !== limit) {
      this.chaseMouse.zoom = THREE.MathUtils.clamp(this.chaseMouse.zoom * factor, CHASE_MIN_ZOOM, CHASE_MAX_ZOOM);
      this.wheelTravel = 0;
      return;
    }
    // Un geste de pavé tactile produit plusieurs événements, parfois après le premier changement de vue.
    if (e.timeStamp - this.lastWheelAt > 420 || Math.sign(this.wheelTravel) !== Math.sign(pixels)) this.wheelTravel = 0;
    this.lastWheelAt = e.timeStamp;
    this.wheelTravel += pixels;
    if (Math.abs(this.wheelTravel) < WHEEL_VIEW_STEP || e.timeStamp - this.lastWheelModeAt < 140) return;

    const index = WHEEL_VIEWS.indexOf(this.mode);
    const next = WHEEL_VIEWS[(index + (outward ? 1 : -1) + WHEEL_VIEWS.length) % WHEEL_VIEWS.length]!;
    if (next === 'photo' && this.mode === 'chase') this.photo.dist = CHASE_BACK * CHASE_MAX_ZOOM;
    if (next === 'chase') this.chaseMouse.zoom = outward ? CHASE_MIN_ZOOM : CHASE_MAX_ZOOM;
    this.setMode(next);
    this.lastWheelModeAt = e.timeStamp;
  }

  private endDrag(): void {
    const id = this.dragId;
    this.dragId = null;
    if (id !== null && this.dom.hasPointerCapture(id)) this.dom.releasePointerCapture(id);
  }

  dispose(): void {
    this.endDrag();
    this.mouseEvents.abort();
    this.free.disable();
  }

  setMode(mode: RigMode): void {
    this.endDrag();
    this.wheelTravel = 0;
    if (mode === 'free') this.free.enable();
    else this.free.disable();
    this.mode = mode;
    this.tvSpot = null;
    this.initialized = false;
    this.subjectInit = false;
    this.frameHint.side = 0;
    this.boom.reset();
  }

  /** Recadrage sur le coureur (`subject`, au sol) depuis la caméra déjà placée : regard lissé ramené dans le cadre. */
  private frameSubject(subject: THREE.Vector3, dt: number): void {
    const cam = this.camera;
    if (!this.subjectInit) {
      this.subjectCenter.copy(subject);
      this.subjectInit = true;
    } else this.subjectCenter.lerp(subject, 1 - Math.exp(-dt * 10));
    _center.copy(this.subjectCenter).y += 0.9;
    // Le regard lissé lui-même est ramené (pas seulement l'image) : après l'épingle, il repart du coureur, pas de derrière la caméra.
    keepInFrame(cam.position, this.smoothLook, _center, cam.fov, cam.aspect, this.frameHint);
    cam.lookAt(this.smoothLook);
  }

  cycle(): RigMode {
    const order: RigMode[] = ['chase', 'cockpit', 'action', 'gopro', 'drone', 'tv', 'photo', 'free'];
    this.setMode(order[(order.indexOf(this.mode) + 1) % order.length] as RigMode);
    return this.mode;
  }

  private ground(x: number, z: number, fallback: number): number {
    const h = this.groundAt(x, z);
    return Number.isFinite(h) ? h : fallback;
  }

  /** Focale verticale (°) par défaut, et celle de la vue subjective (bornée à 120° en horizontal sur écran très large). */
  private fovFor(mode: RigMode): number {
    const cam = this.camera;
    // Vues embarquées : grand angle fixe en horizontal (focale verticale déduite, bornée sur écran étroit).
    if (mode === 'cockpit' || mode === 'action') return Math.min(88, 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(ONBOARD[mode].hfov / 2)) / cam.aspect) * THREE.MathUtils.RAD2DEG);
    if (mode === 'free') return cam.aspect > 2.5 ? 55 : 70;
    return cam.aspect > 2.5 ? 48 : 62;
  }

  update(dt: number, t: CameraTarget): void {
    const cam = this.camera;
    if (this.mode !== 'tv') {
      // Poursuite : le champ s'ouvre avec la vitesse dès 5 km/h (+6° vers 43 km/h ; +9° rapetissait trop le coureur),
      // lissé : sensation de vitesse. Ouvert plus tôt le 29/11/2026 (+3,6° à 27 km/h au lieu de +2°) : à 25-30 km/h,
      // on avait l'impression de rouler au ralenti.
      const boost = this.mode === 'chase' ? 6 * THREE.MathUtils.smoothstep(t.speedMs, 1.5, 12) : 0;
      this.fovBoost += (boost - this.fovBoost) * (1 - Math.exp(-dt * 1.2));
      const fov = this.fovFor(this.mode) + this.fovBoost;
      if (Math.abs(cam.fov - fov) > 0.01) {
        cam.fov = fov;
        cam.updateProjectionMatrix();
      }
    }
    if (this.mode === 'free') {
      this.free.update(dt);
      return;
    }
    const desired = _desired.set(0, 0, 0);
    const look = _look.set(0, 0, 0);
    let stiffness = 6;
    // Vibration de la route en poursuite (m) : ajoutée à la caméra après le lissage, qui la filtrerait sinon.
    let vib = 0;
    if (this.lookBack && this.mode !== 'tv' && this.mode !== 'photo' && this.mode !== 'drone') {
      // Coup d'œil en arrière : qui arrive, l'équipier lâché, la voiture qui va doubler.
      desired.copy(t.position).addScaledVector(t.dir, 5);
      desired.y += 1.9;
      look.copy(t.position).addScaledVector(t.dir, -12);
      look.y += 1.0;
      if (!this.initialized) {
        this.smoothPos.copy(desired);
        this.smoothLook.copy(look);
        this.initialized = true;
      }
      this.smoothPos.lerp(desired, 1 - Math.exp(-dt * 10));
      this.smoothLook.lerp(look, 1 - Math.exp(-dt * 10));
      // Dans un virage, le point 5 m devant tombe dans la façade extérieure : le bras s'arrête avant, coureur dans le cadre.
      this.boom.update(t.position, this.smoothPos, dt, this.occlusion, cam.position);
      this.frameSubject(t.position, dt);
      return;
    }
    // Demi-tour : poursuite, même depuis une vue embarquée (retour à la vue choisie à la fin).
    const onboardTurn = !!t.uturn && (this.mode === 'cockpit' || this.mode === 'action' || this.mode === 'gopro');
    switch (onboardTurn ? 'chase' : this.mode) {
      case 'chase': {
        // Derrière et au-dessus, regard vers un point devant le coureur (anticipe les virages), pris sur la
        // trajectoire d'affichage (sur le tracé, il sautait à chaque sommet : la caméra balayait par à-coups).
        const ahead = this.track.linePositionAt(t.distM + 18 * (t.sign ?? 1), 0, t.speedMs, this.aheadSample);
        // Cap lissé (≈ 0,5 s, par le plus court chemin) : la caméra suit le virage sans fouetter. Dans un virage
        // serré (gros écart), elle rattrape plus vite (jusqu'à ≈ 0,25 s) : en retard, elle se retrouvait de côté,
        // dans l'angle des façades, et ne cadrait plus le vélo.
        const yaw = Math.atan2(t.dir.x, t.dir.z);
        if (!this.initialized) this.chaseYaw = yaw;
        const dYaw = Math.atan2(Math.sin(yaw - this.chaseYaw), Math.cos(yaw - this.chaseYaw));
        // Virage (19/11/2026) : la caméra prend du recul le temps que le vélo tourne, puis revient doucement. Collée à
        // 3 m, elle pivotait sec autour du coureur (effet « robot »). Intensité : angle entre le cap du vélo et le point
        // visé 18 m devant (≈ la moitié du virage à venir), ou retard du cap de la caméra s'il est plus grand.
        const bearing = Math.atan2(ahead.x - t.position.x, ahead.z - t.position.z);
        const dAhead = Math.abs(Math.atan2(Math.sin(bearing - yaw), Math.cos(bearing - yaw)));
        const turnTarget = t.uturn || this.arrival ? 0 : THREE.MathUtils.smoothstep(Math.max(dAhead, Math.abs(dYaw)), 0.18, 0.6);
        // Recul en ≈ 0,6 s à l'entrée, retour en ≈ 1,7 s à la sortie : pas de « pompage » dans les enchaînements.
        const turnRate = turnTarget > this.turnPull ? 1.6 : 0.6;
        this.turnPull += (turnTarget - this.turnPull) * (1 - Math.exp(-dt * turnRate));
        // En recul, la caméra n'a plus besoin de rattraper le cap aussi vite pour garder le vélo : virage plus coulé.
        const yawRate = 2 + 2 * THREE.MathUtils.smoothstep(Math.abs(dYaw), 0.35, 1.1) * (1 - 0.4 * this.turnPull);
        this.chaseYaw += dYaw * (1 - Math.exp(-dt * yawRate));
        // Demi-tour : recul et hauteur en plus (tout l'arc dans le cadre), regard sur le coureur affiché.
        this.uturnPull += ((t.uturn ? 1 : 0) - this.uturnPull) * (1 - Math.exp(-dt * 2.5));
        // Arrivée : orbite d'environ 110° vers l'avant gauche en ≈ 3 s, regard sur le coureur.
        this.arrivalBlend += ((this.arrival ? 1 : 0) - this.arrivalBlend) * (1 - Math.exp(-dt * 0.8));
        const side = this.arrivalBlend;
        const mouse = this.chaseMouse;
        const view = this.chaseView;
        const mouseBlend = this.initialized ? 1 - Math.exp(-dt * 16) : 1;
        view.yaw += (mouse.yaw - view.yaw) * mouseBlend;
        view.pitch += (mouse.pitch - view.pitch) * mouseBlend;
        view.zoom += (mouse.zoom - view.zoom) * mouseBlend;
        const manual = (1 - side) * (1 - this.uturnPull);
        const mouseYaw = Math.atan2(Math.sin(view.yaw), Math.cos(view.yaw)) * manual;
        const orbit = this.chaseYaw + ARRIVAL_YAW * side + mouseYaw;
        const tp = this.turnPull;
        const back = CHASE_BACK * (1 + 0.7 * this.uturnPull + 0.5 * tp) + (ARRIVAL_BACK - CHASE_BACK) * side;
        // Réglage du téléphone : hauteur en plus (retirée à l'arrivée, qui a son propre plan).
        const tune = cameraTuneOffsets(this.tune);
        // (recalage sans lissage : départ, changement de vue)
        const kTune = this.initialized ? 1 - Math.exp(-dt * 6) : 1;
        this.tuneUp += (tune.upM - this.tuneUp) * kTune;
        this.tuneTilt += (tune.tiltRad - this.tuneTilt) * kTune;
        const up = CHASE_UP + this.tuneUp * (1 - side) + 0.9 * this.uturnPull + 0.45 * tp + (ARRIVAL_UP - CHASE_UP) * side;
        const radius = Math.hypot(back, up - 0.9) * (1 + (view.zoom - 1) * manual);
        const pitch = THREE.MathUtils.clamp(Math.atan2(up - 0.9, back) + view.pitch * manual, -0.2, 1.3);
        const reach = radius * Math.cos(pitch);
        desired.set(t.position.x - Math.sin(orbit) * reach, t.position.y + 0.9 + radius * Math.sin(pitch), t.position.z - Math.cos(orbit) * reach);
        // En virage, le regard se pose un peu plus sur le coureur (moins sur la sortie) : il reste au centre du cadre.
        const offAxis = THREE.MathUtils.smoothstep(1 - Math.cos(mouseYaw), 0.01, 0.28);
        look.set(ahead.x, ahead.y + 1.0, ahead.z).lerp(_tmp.copy(t.position).setY(t.position.y + 1.1), Math.min(1, 0.55 + 0.15 * tp + 0.45 * side + 0.45 * offAxis));
        if (t.uturn && t.subject) look.set(t.subject.x, t.subject.y + 1.0, t.subject.z);
        stiffness = 5;
        // Retard du lissage compensé (16/11/2026) : à vitesse v, une poursuite lissée au taux 5 traîne de v / 5 m derrière
        // sa cible (≈ 3 m de plus à 55 km/h : le coureur paraissait loin). La cible est avancée de 85 % de ce retard : la
        // caméra reste à ≈ CHASE_BACK m quelle que soit l'allure, avec un léger jeu (comme Zwift ou MyWhoosh).
        desired.addScaledVector(t.dir, (0.85 * t.speedMs) / stiffness);
        // (collision avec les bâtiments : après le lissage, sur la position réelle de la caméra, voir plus bas)
        // Vibration de la route : quelques millimètres, plus vive avec la vitesse (sensation de vitesse). Appliquée
        // en fin d'update : ajoutée ici à la cible, le lissage (taux 5) n'en laissait passer que ≈ 2 % à 37 Hz.
        const now = performance.now() * 0.001;
        vib = (Math.sin(now * 37) * 0.6 + Math.sin(now * 23.3 + 1.7) * 0.4) * 0.006 * Math.min(1, t.speedMs / 9);
        break;
      }
      case 'cockpit':
      case 'action': {
        // Solidaire de la tête (balancement du coup de pédale compris), dans l'axe du vélo.
        const v = ONBOARD[this.mode as 'cockpit' | 'action'];
        if (t.eye) desired.copy(t.eye).addScaledVector(t.dir, -v.back).addScaledVector(_up, v.up);
        else desired.copy(t.position).addScaledVector(t.dir, 0.1).addScaledVector(_up, 1.6 + v.up);
        // Position aéro (tête basse, mains près des yeux) : la caméra ne descend pas sous les mains, sinon elle les
        // verrait d'en dessous et regarderait le ciel ; elle reste juste au-dessus d'elles, sous les yeux.
        if (t.eye && t.hands && desired.y < t.hands.y + 0.08) desired.y = Math.min(t.hands.y + 0.08, t.eye.y - 0.02);
        // Tête au-dessus des mains (aéro) : la caméra recule pour garder les mains à 32 cm devant elle au moins,
        // sinon elle les regarderait de tout près et plongerait vers la roue.
        if (t.hands) {
          const gap = (t.hands.x - desired.x) * t.dir.x + (t.hands.z - desired.z) * t.dir.z;
          if (gap < 0.32) desired.addScaledVector(t.dir, gap - 0.32);
        }
        const bikePitch = Math.atan(this.track.sample(t.distM).grade * (t.sign ?? 1) / 100);
        let pitch = bikePitch - 0.35;
        if (t.hands) {
          // Mains à v.handsAt de la hauteur de l'image : angle sous l'horizontale des mains, moins l'écart
          // entre le centre et cette hauteur (projection perspective : par la tangente).
          const hx = t.hands.x - desired.x;
          const hz = t.hands.z - desired.z;
          const ahead = Math.max(0.05, hx * t.dir.x + hz * t.dir.z);
          const handsBelow = Math.atan2(desired.y - t.hands.y, ahead);
          const vfov = THREE.MathUtils.degToRad(this.fovFor(this.mode));
          const offset = Math.atan((v.handsAt - 0.5) * 2 * Math.tan(vfov / 2));
          pitch = -THREE.MathUtils.clamp(handsBelow - offset, -0.2, 0.9);
        }
        look.set(desired.x + t.dir.x * Math.cos(pitch) * 10, desired.y + Math.sin(pitch) * 10, desired.z + t.dir.z * Math.cos(pitch) * 10);
        stiffness = 12;
        break;
      }
      case 'gopro': {
        // Caméra embarquée sur la poitrine : bras et cintre dans le champ, vibrations de la route.
        const shake = Math.sin(performance.now() * 0.031) * 0.006 * Math.min(t.speedMs / 8, 1);
        desired.copy(t.position).addScaledVector(t.dir, 0.42);
        desired.y += 1.22 + shake;
        const ahead = this.track.sample(t.distM + 12 * (t.sign ?? 1));
        look.set(ahead.x, ahead.y + 0.4, ahead.z);
        stiffness = 30;
        break;
      }
      case 'drone': {
        // Balayage lent de part et d'autre de l'axe, jamais devant le coureur.
        this.droneAngle += dt * 0.2;
        const r = 28;
        const a = Math.atan2(t.dir.x, t.dir.z) + Math.PI + Math.sin(this.droneAngle) * PHOTO_MAX_YAW;
        desired.set(t.position.x + Math.sin(a) * r, t.position.y + 16, t.position.z + Math.cos(a) * r);
        look.copy(t.position);
        look.y += 1;
        stiffness = 2;
        break;
      }
      case 'tv': {
        // Plan fixe en bord de route, 60 à 90 m devant ; on change quand le coureur l'a dépassé.
        const sg = t.sign ?? 1;
        if (!this.tvSpot || (t.distM - this.tvSpot.untilD) * sg > 0) {
          // Plusieurs emplacements candidats ; on garde le premier qui voit la route sans bâtiment devant.
          for (let attempt = 0; attempt < 10; attempt++) {
            const d = t.distM + (55 + Math.random() * 40) * sg;
            const side = attempt % 2 ? 1 : -1;
            const s = this.track.positionAt(d, side * (6 + Math.random() * 6));
            const y = this.ground(s.x, s.z, s.y) + 1.6 + Math.random() * 2.5 + attempt * 0.8;
            const pos = new THREE.Vector3(s.x, y, s.z);
            const road = this.track.positionAt(d - 25 * sg, 0);
            const blocked = !!this.occlusion && this.occlusion(pos, new THREE.Vector3(road.x, road.y + 1, road.z)) !== null;
            if (!blocked || attempt === 9) {
              this.tvSpot = { pos, untilD: d + 15 * sg };
              break;
            }
          }
          this.initialized = false;
        }
        if (this.tvSpot) desired.copy(this.tvSpot.pos);
        look.copy(t.position);
        look.y += 1;
        stiffness = 50;
        // Zoom : focale plus serrée quand le coureur est loin.
        const dist = desired.distanceTo(t.position);
        cam.fov = THREE.MathUtils.clamp(2 * Math.atan(6 / dist) * (180 / Math.PI), 8, 55);
        cam.updateProjectionMatrix();
        break;
      }
      case 'photo': {
        // Sans main sur la souris, la caméra revient derrière le coureur.
        if (this.dragId === null) {
          this.photo.yaw -= this.photo.yaw * (1 - Math.exp(-dt * 1.5));
          this.photo.pitch += (0.15 - this.photo.pitch) * (1 - Math.exp(-dt * 0.8));
        }
        const { yaw, pitch, dist } = this.photo;
        const base = Math.atan2(t.dir.x, t.dir.z) + Math.PI + yaw;
        desired.set(t.position.x + Math.sin(base) * Math.cos(pitch) * dist, t.position.y + 0.9 + Math.sin(pitch) * dist, t.position.z + Math.cos(base) * Math.cos(pitch) * dist);
        look.copy(t.position);
        look.y += 1;
        stiffness = 12;
        break;
      }
    }
    // La caméra ne passe jamais sous le terrain.
    const minY = this.ground(desired.x, desired.z, desired.y - 2) + 0.6;
    if (desired.y < minY) desired.y = minY;
    if (!this.initialized) {
      this.smoothPos.copy(desired);
      this.smoothLook.copy(look);
      this.initialized = true;
    }
    const k = 1 - Math.exp(-dt * stiffness);
    // Vues embarquées : la caméra est solidaire du coureur (un retard ferait « nager » le cintre).
    if ((this.mode === 'cockpit' || this.mode === 'action' || this.mode === 'gopro') && !onboardTurn) this.smoothPos.copy(desired);
    else this.smoothPos.lerp(desired, k);
    // Poursuite : le regard suit au même rythme que la position (plus vite, il pivotait d'un coup en virage).
    this.smoothLook.lerp(look, Math.min(1, this.mode === 'chase' ? k : k * 1.5));
    cam.position.copy(this.smoothPos);
    if (this.mode === 'chase' || onboardTurn) {
      // Poursuite : coureur toujours visible. Le bras s'arrête avant le premier bâtiment entre le coureur et la
      // caméra (testé à chaque image, depuis la position lissée), et le regard ne quitte jamais le coureur de plus
      // d'une fraction du champ (le point visé, devant dans le virage, partait sur le côté dans les épingles).
      const subject = t.uturn && t.subject ? t.subject : t.position;
      this.boom.update(subject, this.smoothPos, dt, this.occlusion, cam.position);
      this.frameSubject(subject, dt);
      // Inclinaison choisie sur le téléphone : après le cadrage (qui la ramènerait sinon), lissée plus haut ; retirée à l'arrivée.
      if (this.tuneTilt !== 0) cam.rotateX(-this.tuneTilt * (1 - this.arrivalBlend));
    } else cam.lookAt(this.smoothLook);
    cam.position.y += vib;
    // Vibration du revêtement : forte en vue embarquée (solidaire du vélo), légère en poursuite.
    const share = this.mode === 'gopro' ? 1.3 : this.mode === 'action' ? 1.15 : this.mode === 'cockpit' ? 1 : this.mode === 'chase' ? 0.3 : 0;
    if (share > 0 && t.buzz) {
      const { dy, pitch } = buzzOffset(performance.now() / 1000, t.speedMs, t.buzz * share);
      cam.position.y += dy;
      cam.rotateX(pitch);
    }
  }
}
