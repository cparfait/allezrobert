import * as THREE from 'three/webgpu';
import { emissive, mrt, normalView, output, packNormalToRGB, pass, sample, unpackRGBToNormal, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { BIKE_REFERENCE, DEFAULT_LOOK, DEFAULT_TRAINER, PLAIN_BIKE_FAMILY, bikeById, bikeOfLook, type AvatarLook, type BikeFamily, type TuneSlot } from '@allezrobert/shared';
import { createAvatar, GltfRiderAvatar, type RiderAvatarLike, type RiderPose } from '../rider/gltfAvatar.ts';
import { V3_RIDERS, REAL_V3 } from '../engine/style.ts';

/** Mesures de préparation du garage : en développement, ou en production avec `?timings=1`. */
const TIMINGS = import.meta.env.DEV || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('timings'));
import { createV3Garage } from '../v3/garage.ts';
import { getV3Catalog, loadV3DisplayBike, readV3Equipment, V3Visual, type V3Equipment } from '../v3/visuals.ts';
import { V3ThumbnailStudio } from '../v3/thumbnails.ts';
import { BikeMaterials, loadBikeFamily, loneWheel, onBikeFamilyLoaded } from '../rider/bikes.ts';
import { assembleRoubaix, isRoubaixLook, loadRoubaix, roubaixOption, roubaixSizeForRider, type RoubaixBike, type RoubaixDress } from '../rider/roubaix.ts';
import { compilePass, isCompiling, type Engine } from '../engine/renderer.ts';
import { box, buildRoom, cyl, mat, rod, WALL_WHEELS } from './atelierRoom.ts';
import { buildPosters, POSTER_RIDERS, RIDER_BOX, type PosterArt } from './atelierPosters.ts';
import { buildTools } from './atelierTools.ts';
import { buildHomeTrainer, TRAINER_AXLE_Y } from './homeTrainers.ts';

/**
 * Atelier du garage : le vélo du joueur sur un pied d'atelier, dans une pièce procédurale (établi,
 * panneau perforé et outils, râtelier à roues, lampe chaude, home trainer dans un coin). Scène et
 * chaîne de rendu propres (bloom des jantes lumineuses), rendue à la demande comme l'image
 * d'accueil : seulement quand quelque chose change (pièce essayée, caméra, surbrillance) ou tant
 * qu'un effet animé est monté (film irisé, jantes lumineuses, décors holographiques).
 */

/** Ce que le menu demande à l'atelier. */
export interface AtelierState {
  look: AvatarLook;
  /** Affiche les commandes V3 dans le garage principal. */
  v3Picker?: boolean;
  /** Emplacement mis en avant (caméra) ; « overview » : tout le vélo. */
  focus: TuneSlot | 'overview';
  /** Coureur en selle (vélo posé au sol) ou vélo seul sur le pied. */
  rider: boolean;
  /** Home trainer du garage (catalogue « trainer ») : coureur en selle, vélo monté dessus, roue arrière retirée. */
  trainer?: string;
  /** Rotation de la vue autour du vélo (rad). */
  yaw: number;
  /** Distance de la caméra (molette) : 1 = cadrage normal, moins = plus près. */
  zoom?: number;
  cameraOffset?: { pitch: number; panX: number; panY: number };
  /** Matériaux à faire briller brièvement (pièce qui vient d'être changée). */
  pulse?: readonly string[];
  /** Tête nue (éditeur de visage : casque retiré le temps de l'aperçu). */
  bareHead?: boolean;
  /** Cadrage imposé (bancs d'essai) : remplace celui de `focus`, sans rotation ni recul. */
  view?: Shot;
  /** Pose du coureur (bancs d'essai) : `frames` images à 60 i/s dans cette pose, à cette cadence. */
  pose?: { pose: RiderPose; cadence: number; frames: number; speed?: number };
}

/** Matériaux du vélo concernés par chaque emplacement (surbrillance). */
export const SLOT_PARTS: Record<TuneSlot, readonly string[]> = {
  wheelset: ['rim', 'rim_decal', 'disc_face', 'spokes', 'hub', 'tire', 'tire_wall'],
  tyres: ['tire', 'tire_wall'],
  cockpit: ['bar_tape', 'spacers', 'topcap'],
  aerobars: ['aerobar', 'aerobar_pad'],
  groupset: ['chain', 'chainring', 'crank', 'cassette', 'pulley', 'caliper'],
  crank: ['crank', 'chainring'],
  cassette: ['cassette'],
  pulleys: ['pulley'],
  rotors: ['rotor'],
  saddle: ['saddle'],
  seatpost: ['seatpost'],
  finish: ['frame'],
  paint: ['frame'],
  sticker: ['frame'],
  number: ['frame'],
  rimdecal: ['rim_decal'],
  spokes: ['spokes'],
  rimglow: ['rim_decal'],
  valves: ['valve'],
  tape: ['bar_tape'],
  bottles: ['bottle', 'cage'],
  topcap: ['topcap'],
  spacers: ['spacers'],
  bolts: ['bolts'],
  computer: ['computer'],
  chain: ['chain'],
};

export type Shot = { cam: [number, number, number]; look: [number, number, number]; fov: number };

/** Vue basse depuis la transmission, assez large pour inclure le tapis et le home trainer. */
export const REAL_ATELIER_ENTRANCE: Shot = { cam: [-2.8, 0.92, 1.23], look: [0, 0.795, 0.04], fov: 49 };
/** Cadrages (repère du vélo : +z avant, +x à gauche, côté transmission en −x). */
const SHOTS: Record<'overview' | 'wheel' | 'cockpit' | 'drive' | 'rotor' | 'saddle' | 'frame' | 'bottles', Shot> = {
  overview: { cam: [2.05, 1.3, 1.65], look: [0, 0.7, 0], fov: 36 },
  wheel: { cam: [1.5, 0.78, 1.55], look: [0, 0.48, 0.55], fov: 34 },
  cockpit: { cam: [0.95, 1.5, 1.5], look: [0, 1.0, 0.5], fov: 32 },
  drive: { cam: [-1.55, 0.92, 0.55], look: [0, 0.42, -0.12], fov: 34 },
  rotor: { cam: [1.15, 0.66, 1.25], look: [0.04, 0.4, 0.58], fov: 30 },
  saddle: { cam: [1.35, 1.32, -1.15], look: [0, 0.95, -0.2], fov: 30 },
  frame: { cam: [2.7, 1.15, 0.45], look: [0, 0.68, 0.08], fov: 36 },
  bottles: { cam: [1.6, 1.0, 0.95], look: [0, 0.6, 0.15], fov: 32 },
};
const SLOT_SHOT: Record<TuneSlot | 'overview', keyof typeof SHOTS> = {
  overview: 'overview',
  wheelset: 'wheel',
  tyres: 'wheel',
  rimdecal: 'wheel',
  spokes: 'wheel',
  rimglow: 'wheel',
  valves: 'wheel',
  cockpit: 'cockpit',
  aerobars: 'cockpit',
  tape: 'cockpit',
  topcap: 'cockpit',
  spacers: 'cockpit',
  computer: 'cockpit',
  groupset: 'drive',
  crank: 'drive',
  cassette: 'drive',
  pulleys: 'drive',
  chain: 'drive',
  rotors: 'rotor',
  saddle: 'saddle',
  seatpost: 'saddle',
  number: 'saddle',
  paint: 'frame',
  finish: 'frame',
  sticker: 'frame',
  bottles: 'bottles',
  bolts: 'bottles',
};

/** Emplacement d'atelier d'une pièce du vélo touchée (noms renvoyés par AtelierHost.pick), sinon null. */
export function slotOfPicked(names: readonly string[]): TuneSlot | null {
  const byMaterial: Record<string, TuneSlot> = {
    tire: 'tyres', tire_wall: 'tyres', rim: 'wheelset', hub: 'wheelset', rim_decal: 'rimdecal', spokes: 'spokes', valve: 'valves',
    rotor: 'rotors', caliper: 'rotors', cassette: 'cassette', chain: 'chain', chainring: 'crank', crank: 'crank', pulley: 'pulleys',
    bar_tape: 'tape', computer: 'computer', computer_screen: 'computer', topcap: 'topcap', spacers: 'spacers', bolts: 'bolts',
    saddle: 'saddle', seatpost: 'seatpost', frame: 'paint', bottle: 'bottles', cage: 'bottles',
  };
  const direct = byMaterial[names[0] ?? ''];
  if (direct) return direct;
  // Matériaux partagés (composants, chrome) : on lit le groupe de la pièce.
  for (const n of names) {
    if (n.startsWith('cockpit')) return 'cockpit';
    if (n.startsWith('crankset') || n.startsWith('pedal')) return 'crank';
    if (n.startsWith('opt_derailleur')) return 'groupset';
    if (n.startsWith('opt_brakes') || n.includes('_rotor')) return 'rotors';
    if (n.startsWith('opt_bottle')) return 'bottles';
    if (n.startsWith('saddle')) return 'saddle';
    if (n.startsWith('wheel_')) return 'wheelset';
    if (n === 'frame' || n.startsWith('frame_')) return 'paint';
  }
  return null;
}

/** Hauteur du vélo sur le pied d'atelier (roues décollées). */
const LIFT = 0.5;

/**
 * Environnement de studio (reflets et lumière ambiante, préfiltré par PMREM) : pièce chaude et
 * sombre, grande boîte à lumière avant droite (lumière principale), panneau au plafond, deux bandes
 * de contre-jour derrière le coureur qui dessinent sa silhouette, fenêtre froide à droite.
 */
export function studioEnvironment(renderer: THREE.WebGPURenderer): THREE.Texture {
  const env = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 10), new THREE.MeshBasicNodeMaterial({ color: '#6d6358', side: THREE.BackSide }));
  room.position.y = 2.6;
  env.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshBasicNodeMaterial({ color: '#4a3c30' }));
  floor.rotation.x = -Math.PI / 2;
  env.add(floor);
  const panel = (w: number, h: number, hex: string, power: number, pos: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(hex).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 1.1, 0);
    env.add(m);
  };
  panel(2.4, 1.8, '#fff3e4', 7, [-2.4, 2.9, 2.4]); // boîte à lumière principale
  panel(3, 3, '#ffeedd', 2.2, [0, 5.4, 0.3]); // plafond
  panel(0.6, 3.2, '#e8f0ff', 9, [-2.4, 2.2, -3.2]); // contre-jour gauche
  panel(0.6, 3.2, '#e8f0ff', 7, [2.4, 2.2, -3.2]); // contre-jour droit
  panel(1.6, 1.2, '#cfe0ff', 2.5, [4.8, 2.0, -0.5]); // fenêtre
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(env, 0.02);
  pm.dispose();
  return rt.texture;
}

/**
 * Pied de réparation : trépied noir à entretoises et patins, mât télescopique à bagues turquoise,
 * plateau à outils, bras horizontal et mâchoire à levier sur la tige de selle (vélo suspendu par la selle).
 */
function buildStand(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'atelier_stand';
  const black = mat('#17181b', 0.45, 0.6);
  const rubber = mat('#0c0c0e', 0.9);
  const teal = mat('#1fb5a3', 0.55);
  const steel = mat('#aeb4bb', 0.3, 0.9);
  // Mât juste à côté du tube de selle ; le bras part vers lui.
  const clamp = new THREE.Vector3(-0.04, 0.7 + LIFT, -0.13);
  const mast = new THREE.Vector3(-0.5, 0, clamp.z);
  const topY = clamp.y + 0.05;
  g.add(rod(new THREE.Vector3(mast.x, 0.2, mast.z), new THREE.Vector3(mast.x, topY, mast.z), 0.019, black));
  // Trépied : trois jambes inclinées, patins en caoutchouc, entretoises entre elles.
  const hub = new THREE.Vector3(mast.x, 0.24, mast.z);
  const feet: THREE.Vector3[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2 + 0.35;
    const foot = new THREE.Vector3(mast.x + Math.cos(a) * 0.52, 0.025, mast.z + Math.sin(a) * 0.52);
    feet.push(foot);
    g.add(rod(hub, foot, 0.013, black));
    g.add(box(0.07, 0.03, 0.05, rubber, foot.x, 0.015, foot.z));
  }
  for (let i = 0; i < 3; i++) {
    const a = feet[i] as THREE.Vector3;
    const b = feet[(i + 1) % 3] as THREE.Vector3;
    g.add(rod(new THREE.Vector3(hub.x + (a.x - hub.x) * 0.55, 0.13, hub.z + (a.z - hub.z) * 0.55), new THREE.Vector3(hub.x + (b.x - hub.x) * 0.55, 0.13, hub.z + (b.z - hub.z) * 0.55), 0.007, black));
  }
  g.add(cyl(0.03, 0.05, black, mast.x, 0.24, mast.z, 16));
  // Bagues turquoise du réglage de hauteur, plateau à outils.
  g.add(cyl(0.027, 0.03, teal, mast.x, 0.34, mast.z, 16));
  g.add(cyl(0.027, 0.03, teal, mast.x, 0.78, mast.z, 16));
  g.add(box(0.24, 0.012, 0.17, black, mast.x + 0.02, 0.92, mast.z));
  for (const s of [-1, 1]) g.add(box(0.24, 0.02, 0.008, black, mast.x + 0.02, 0.932, mast.z + s * 0.081));
  // Té, bras horizontal, bouton de serrage, mâchoire à levier.
  g.add(box(0.06, 0.06, 0.06, black, mast.x, topY, mast.z));
  g.add(rod(new THREE.Vector3(mast.x, topY, mast.z), new THREE.Vector3(clamp.x - 0.05, topY, clamp.z), 0.016, black));
  g.add(cyl(0.022, 0.03, black, mast.x - 0.05, topY, mast.z, 14).rotateZ(Math.PI / 2));
  g.add(box(0.06, 0.05, 0.075, black, clamp.x - 0.03, topY, clamp.z));
  g.add(box(0.016, 0.07, 0.085, steel, clamp.x + 0.015, topY, clamp.z)); // mâchoire côté vélo
  g.add(rod(new THREE.Vector3(clamp.x - 0.03, topY + 0.03, clamp.z), new THREE.Vector3(clamp.x - 0.08, topY + 0.085, clamp.z), 0.007, steel)); // levier
  g.traverse((o) => {
    (o as THREE.Mesh).castShadow = true;
  });
  return g;
}

export class AtelierHost {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.05, 40);
  private pipeline: THREE.RenderPipeline | null = null;
  /** Passe de scène de l'atelier : précompilée pour sa cible et son MRT. */
  private scenePass: ReturnType<typeof pass> | null = null;
  /** Shaders du coureur V3 compilés hors écran (une fois par session). */
  private v3Compiled = false;
  /** Photographies de vignettes d'avance, différées après l'ouverture du garage. */
  private prewarmTimer: ReturnType<typeof setTimeout> | undefined;
  private avatar: RiderAvatarLike | null = null;
  private readonly bikeRoot = new THREE.Group();
  private stand: THREE.Group | null = null;
  /**
   * Roubaix Sport 2020 dédié par taille (rider/roubaix.ts, étape I-4a) : remplace le vélo générique quand le vélo est seul
   * sur le pied, que le joueur a choisi ce modèle et que sa taille tombe dans une taille modélisée (aujourd'hui le 44,
   * 142–155 cm), ou avec ?roubaix=<taille>. Le coureur ne s'y ajuste pas encore (étape I-4b) : jamais avec le coureur en selle.
   */
  private roubaix: { key: string; group: THREE.Group; dress: RoubaixDress; materials: BikeMaterials } | null = null;
  private readonly roubaixAssets = new Map<string, RoubaixBike | 'chargement' | 'absent'>();
  /** Home trainer monté (garage) et sa cale de roue avant ; roues arrière masquées pendant le montage. */
  private trainer: { id: string; group: THREE.Group; front: THREE.Group } | null = null;
  private readonly hiddenWheels = new Set<THREE.Object3D>();
  /** Arrivée dans l'atelier : avancement 0 → 1 de l'entrée de caméra et de l'allumage des lumières. */
  private intro = 1;
  private readonly lamps: Array<[THREE.Light, number]> = [];
  private lookKey = '';
  private state: AtelierState | null = null;
  /** Images à rendre (0 : rien ne bouge). */
  private frames = 0;
  /** Caméra : position et cible courantes, interpolées vers le cadrage demandé. */
  private readonly camPos = new THREE.Vector3(2.5, 1.6, 2.1);
  private readonly camLook = new THREE.Vector3(0, 0.9, 0);
  private readonly cameraRight = new THREE.Vector3();
  private readonly cameraUp = new THREE.Vector3();
  private readonly cameraDelta = new THREE.Vector3();
  private camFov = 36;
  private readonly goalPos = new THREE.Vector3();
  private readonly goalLook = new THREE.Vector3();
  private goalFov = 36;
  private pulseT = 1;
  private pulseParts: readonly string[] = [];
  private lastT = 0;
  /** Effet animé monté (film irisé, jantes lumineuses, lettres holographiques) : rendu continu. */
  private animated = false;
  private lastAnimRender = 0;
  private v3?: V3Visual;
  private v3Panel?: ReturnType<typeof createV3Garage>;
  private v3Container: HTMLElement | null = null;
  private v3Top: HTMLElement | null = null;
  /** Pièce à montrer au garage Beta (page Progression) quand le panneau n'est pas encore créé. */
  private v3Reveal?: string;
  private v3Studio?: V3ThumbnailStudio;
  private v3Pose?: string;
  /**
   * Équipement Beta montré en ce moment (essai d'un article compris), donné par le garage Beta : réappliqué à chaque
   * redessin (rotation du coureur…) au lieu de la tenue enregistrée, qui annulait l'essai dès qu'on tournait le coureur.
   */
  private v3Shown?: V3Equipment;
  private v3Playing = false;
  /** Garage V3, Personnage › Cheveux : casque retiré pour voir la coiffure. */
  private v3BareHead = false;

  /** Emplacements du panneau du garage V3 (corps et tête), recréés à chaque rendu du menu. */
  /** Studio des vignettes V3 (créé à la première vignette) ; ne travaille d'avance que garage ouvert. */
  private studio(): V3ThumbnailStudio {
    if (!this.v3Studio) {
      this.v3Studio = new V3ThumbnailStudio(this.engine.renderer, this.scene.environment);
      this.v3Studio.active = () => this.state !== null;
    }
    return this.v3Studio;
  }

  setV3Container(container: HTMLElement | null, top: HTMLElement | null = null): void {
    // Banc de développement : `await __v3PhotographAll()` dans la console photographie tout ce qui manque au studio.
    if (import.meta.env.DEV) (window as unknown as { __v3PhotographAll?: V3ThumbnailStudio['photographAll'] }).__v3PhotographAll = progress => this.studio().photographAll(progress);
    this.v3Container = container;
    this.v3Top = top;
    if (!this.v3Panel) return;
    if (container && this.v3Panel.panel.parentElement !== container) container.replaceChildren(this.v3Panel.panel);
    if (top && this.v3Panel.top.parentElement !== top) top.replaceChildren(this.v3Panel.top);
    // « Effet sur la route » à gauche du panneau du garage, comme dans les styles Réel et Poly.
    const side = container?.closest('.gr-panel');
    if (side && this.v3Panel.road.nextElementSibling !== side) side.before(this.v3Panel.road);
  }

  /** Récompense Beta choisie dans la page Progression (`gear:…`, `bike:…`, `wheel:…`) : montrée au garage. */
  revealV3(id: string): void {
    if (this.v3Panel) void this.v3Panel.reveal(id).catch((error: unknown) => this.v3Panel?.report(error));
    else this.v3Reveal = id;
  }

  /** Panneau du garage, créé une seule fois. */
  private ensurePanel() {
    if (!V3_RIDERS || this.v3Panel) return this.v3Panel;
    this.v3Panel = createV3Garage({
        equipment: equipment => {
          this.v3Shown = equipment;
          if (import.meta.env.DEV) {
            console.info('[garage] équipement reçu', {
              sexe: equipment.sex, corps: equipment.body, velo: equipment.bike,
              etatAtelier: !!this.state, coureurV3: !!this.v3,
            });
          }
          if (!this.state) return;
          this.v3?.set(this.state.look, equipment);
          // Home trainer de l'équipement reçu : il n'est enregistré qu'après cet appel (garage.ts, apply), relire
          // la sauvegarde remontait l'ancien. Image redessinée aussitôt (dé, choix dans la liste), sans attendre
          // un mouvement de caméra.
          this.mountTrainer(this.state.rider ? this.v3TrainerId(equipment) : undefined);
          this.frames = Math.max(this.frames, 3);
        },
        pose: pose => { this.v3Pose = pose; this.frames = Math.max(this.frames, 2); },
        playing: on => { this.v3Playing = on; this.frames = Math.max(this.frames, 2); },
        highlight: (target, delayed) => this.v3?.highlight(target, delayed),
        sex: () => this.v3?.riderSex(),
        bareHead: on => { this.v3BareHead = on; this.frames = Math.max(this.frames, 2); },
        photoBike: (id, wanted) => this.studio().photoBike(id, wanted),
        photoWheel: (id, wanted) => this.studio().photoWheel(id, wanted),
        photo: (item, sex, wanted) => this.studio().photo(item, sex, wanted),
    });
    return this.v3Panel;
  }

  /**
   * Construit le panneau du garage et le fait mettre en page hors écran, pendant le chargement : sa première
   * mise en page (grand DOM et feuilles de style) coûtait 400 ms à la première ouverture du garage.
   */
  private warmPanel(): void {
    if (this.state) return;
    const panel = this.ensurePanel();
    if (!panel || typeof document === 'undefined') return;
    const started = performance.now();
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-20000px;top:0;width:380px;visibility:hidden;pointer-events:none';
    document.body.append(host);
    host.append(panel.panel, panel.top);
    void host.getBoundingClientRect();
    host.remove();
    if (TIMINGS) {
      console.info(`[atelier] panneau du garage mis en page en ${Math.round(performance.now() - started)} ms`);
    }
  }

  private setV3(st: AtelierState): void {
    if (!V3_RIDERS || !(this.avatar instanceof GltfRiderAvatar)) return;
    if (st.v3Picker) {
      // Le panneau a pu être construit d'avance (warmPanel, puis détaché) : il est rattaché à chaque ouverture.
      this.ensurePanel();
      this.setV3Container(this.v3Container, this.v3Top);
      if (this.v3Reveal) {
        this.revealV3(this.v3Reveal);
        this.v3Reveal = undefined;
      }
    }
    if (this.v3Panel) this.v3Panel.panel.hidden = this.v3Panel.top.hidden = !st.v3Picker;
    // Garage V3 ouvert : toutes les vignettes manquantes sont photographiées d'avance, une seule fois (gardées sur le serveur).
    if (st.v3Picker) {
      // Photographies d'avance (catalogue Bêta : des milliers d'articles). En style Réel, 29 articles se
      // photographient à la demande quand leur pastille est visible : 29 prises d'avance coûtaient 3,2 s de GPU
      // dans le garage, qui saccadait.
      clearTimeout(this.prewarmTimer);
      if (!REAL_V3) this.prewarmTimer = setTimeout(() => this.studio().prewarm(this.v3?.riderSex() ?? 'male'), 2000);
      this.studio().resume();
    }
    const v3 = this.ensureV3();
    if (!v3) return;
    // Garage Beta fermé : plus d'essai en cours, c'est la tenue enregistrée qui compte.
    if (!st.v3Picker) this.v3Shown = undefined;
    v3.set(st.look, this.v3Shown);
  }

  constructor(private readonly engine: Engine) {
    this.scene.add(this.bikeRoot);
    onBikeFamilyLoaded(() => {
      if (this.state) this.frames = Math.max(this.frames, 2);
    });
  }

  /**
   * Style Beta : clic sur la vue du garage. La pièce du coureur ou du vélo V3 sous le pointeur ouvre sa rubrique du
   * garage Beta et pulse ; `false` si rien d'interchangeable n'est touché.
   */
  pickV3(clientX: number, clientY: number): boolean {
    if (!this.v3 || !this.v3Panel) return false;
    const canvas = this.engine.renderer.domElement;
    const r = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    this.camera.updateMatrixWorld();
    ray.setFromCamera(ndc, this.camera);
    // Home trainer (monté par l'atelier, hors du coureur V3) : le plus proche des deux s'il est devant.
    const trainerHit = this.trainer ? ray.intersectObject(this.trainer.group, true).find(hit => (hit.object as THREE.Mesh).isMesh && hit.object.visible) : undefined;
    const part = this.v3.partAt(ray);
    if (trainerHit && this.trainer && (!part || trainerHit.distance < part.distance)) {
      this.v3.highlight({ kind: 'object', root: this.trainer.group });
      void this.v3Panel.focusPart({ kind: 'trainer' }).catch((error: unknown) => this.v3Panel?.report(error));
      return true;
    }
    if (!part) return false;
    void this.v3Panel.focusPart(part).catch((error: unknown) => this.v3Panel?.report(error));
    return true;
  }

  /**
   * Pièce du vélo sous le pointeur (coordonnées écran) : noms du maillage touché, de son matériau
   * et de ses parents, du plus précis au plus général ; null si rien du vélo n'est touché.
   */
  pick(clientX: number, clientY: number): string[] | null {
    if (!this.state || !this.avatar) return null;
    const canvas = this.engine.renderer.domElement;
    const r = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    // Le décalage de vue (panneau à droite) change la projection : la caméra courante en tient compte.
    this.camera.updateMatrixWorld();
    ray.setFromCamera(ndc, this.camera);
    const shown = (o: THREE.Object3D) => {
      let inBike = false;
      for (let p: THREE.Object3D | null = o; p; p = p.parent) {
        if (!p.visible) return false;
        if (p.name === 'bike') inBike = true;
      }
      return inBike;
    };
    // Le vélo seul (pas le coureur et ses maillages à squelette, bien plus lourds à tester).
    const bike = this.avatar.root.getObjectByName('bike');
    if (!bike) return null;
    const h = ray.intersectObject(bike, true).find((x) => (x.object as THREE.Mesh).isMesh && shown(x.object));
    if (!h) return null;
    const names: string[] = [];
    const mesh = h.object as THREE.Mesh;
    const m = mesh.material as THREE.Material | undefined;
    if (m?.name) names.push(m.name);
    if (mesh.userData.matKey) names.push(String(mesh.userData.matKey));
    for (let o: THREE.Object3D | null = mesh; o && o !== this.avatar.root; o = o.parent) if (o.name) names.push(o.name);
    return names;
  }

  get active(): boolean {
    return this.state !== null;
  }

  /**
   * Photos des coureurs des affiches : vrai coureur, vraie tenue, vrai vélo du catalogue, rendus
   * hors écran (fond transparent, caméra orthographique de côté, éclairage de studio), relus,
   * tonalisés et détourés, puis posés dans les affiches à la place des silhouettes.
   */
  private async shootPosterRiders(setArt: (art: PosterArt) => void): Promise<void> {
    const renderer = this.engine.renderer;
    const families = new Set<BikeFamily>();
    for (const r of Object.values(POSTER_RIDERS)) {
      const f = bikeById(r.look.bikeModel)?.family;
      if (f) families.add(f);
    }
    await Promise.all([...families].map((f) => loadBikeFamily(f).catch(() => false)));
    const { halfWidth, bottom, top } = RIDER_BOX;
    // Largeur multiple de 32 : lignes relues sans remplissage (RGBA demi-flottants, 256 octets).
    const w = 512;
    const h = Math.round(((top - bottom) * w) / (2 * halfWidth));
    const rt = new THREE.RenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
    const studio = new THREE.Scene();
    studio.environment = this.scene.environment;
    studio.environmentIntensity = 0.5;
    studio.add(new THREE.HemisphereLight(0xfff4e6, 0x4a4036, 0.9));
    const sun = new THREE.DirectionalLight(0xfff1e2, 3.2);
    sun.position.set(4, 5, 2.5);
    const back = new THREE.DirectionalLight(0xdfe8ff, 1.6);
    back.position.set(-3, 3, -3);
    studio.add(sun, back);
    const cam = new THREE.OrthographicCamera(-halfWidth, halfWidth, top, bottom, 0.1, 30);
    cam.position.set(8, 0, 0);
    cam.lookAt(0, 0, 0);
    const clear = renderer.getClearColor(new THREE.Color());
    const clearAlpha = renderer.getClearAlpha();
    const art = new Map<string, CanvasImageSource>();
    // AgX approché (filmique) puis sRGB : même rendu doux que le jeu.
    const tone = (x: number) => {
      const y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
      return Math.round(255 * Math.min(1, Math.max(0, y)) ** (1 / 2.2));
    };
    for (const [key, spec] of Object.entries(POSTER_RIDERS)) {
      const a = createAvatar({ ...DEFAULT_LOOK, ...spec.look });
      a.setShadows(false);
      a.root.rotation.y = spec.yaw;
      studio.add(a.root);
      // Pose installée (pédalage), visage et textures arrivés.
      for (let i = 0; i < 45; i++) a.update(1 / 30, spec.pose === 'standing' ? 70 : 92, 10, spec.pose);
      await new Promise((r) => setTimeout(r, 250));
      const prev = renderer.getRenderTarget();
      // Sans MRT : la précompilation de l'atelier (compilePass), souvent en cours, laisse le sien actif.
      // Rendu avec, la photo sort des shaders sans sortie et vide le MRT partagé de l'atelier
      // (coureur et vélos sans peau, maillot ni cadre).
      const prevMrt = renderer.getMRT();
      renderer.setMRT(null);
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(studio, cam);
      renderer.setRenderTarget(prev);
      renderer.setMRT(prevMrt);
      renderer.setClearColor(clear, clearAlpha);
      const px = (await renderer.readRenderTargetPixelsAsync(rt, 0, 0, w, h)) as Uint16Array;
      studio.remove(a.root);
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const g = cv.getContext('2d') as CanvasRenderingContext2D;
      const img = g.createImageData(w, h);
      const half = THREE.DataUtils.fromHalfFloat;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const o = i;
          const al = Math.min(1, half(px[i + 3] as number));
          if (al <= 0.002) continue;
          // Bords anticrénelés : couleur prémultipliée par la couverture.
          img.data[o] = tone(half(px[i] as number) / al);
          img.data[o + 1] = tone(half(px[i + 1] as number) / al);
          img.data[o + 2] = tone(half(px[i + 2] as number) / al);
          img.data[o + 3] = Math.round(al * 255);
        }
      }
      g.putImageData(img, 0, 0);
      art.set(key, cv);
    }
    rt.dispose();
    setArt(art);
    this.frames = Math.max(this.frames, 2);
  }

  /** Vélos du jeu (sans coureur) posés sur la lisse du mur de gauche, de profil, comme dans un vrai rack. */
  private hangBikes(): void {
    if (V3_RIDERS) {
      void this.hangV3Bikes();
      this.hangWheels();
      return;
    }
    const slots: Array<[number, string]> = [[-1.6, 'myth-pinarello-dogma-f12'], [0.1, 'myth-colnago-v4rs'], [1.8, 'myth-specialized-tarmac-sl7']];
    for (const [x, bikeModel] of slots) {
      const a = createAvatar({ ...DEFAULT_LOOK, bikeModel });
      (a as RiderAvatarLike & { setRiderVisible?(on: boolean): void }).setRiderVisible?.(false);
      a.update(0, 0, 0, 'coasting');
      a.setShadows(false);
      a.root.rotation.y = -Math.PI / 2;
      a.root.position.set(x, 1.3, 3.22);
      this.scene.add(a.root);
    }
    // Gravel sur la lisse du mur de bois, de profil.
    {
      const a = createAvatar({ ...DEFAULT_LOOK, bikeModel: undefined, bikeType: 'gravel', bike: '#5b6b3a' });
      (a as RiderAvatarLike & { setRiderVisible?(on: boolean): void }).setRiderVisible?.(false);
      a.update(0, 0, 0, 'coasting');
      a.setShadows(false);
      a.root.rotation.y = Math.PI / 2;
      a.root.position.set(1.85, 1.3, -2.82);
      this.scene.add(a.root);
    }
    // Quatrième vélo sur la lisse du mur du fond (le long de z), de profil.
    {
      const a = createAvatar({ ...DEFAULT_LOOK, bikeModel: 'myth-colnago-c40-mapei' });
      (a as RiderAvatarLike & { setRiderVisible?(on: boolean): void }).setRiderVisible?.(false);
      a.update(0, 0, 0, 'coasting');
      a.setShadows(false);
      a.root.position.set(-2.9, 1.3, 2.15);
      this.scene.add(a.root);
    }
    // Deux vélos posés au sol, appuyés contre le mur de bois (fond) et celui de droite.
    const leaning: Array<[string, number, number, number, number, number]> = [
      // modèle, x, z, rotation y du vélo (de profil, le long du mur), axe d'inclinaison (x ou z : roulis vers le mur), angle
      ['myth-pinarello-dogma-651', -0.7, -2.62, Math.PI / 2, 0, -0.1],
      ['myth-cervelo-s5-gen1', 3.02, -1.7, 0, 1, -0.1],
      ['myth-bianchi-specialissima-acier', 3.02, 0.9, 0, 1, -0.1],
      // VTT au sol contre le mur de bois, sous le gravel : cintre large (≈ 78 cm), le bout du cintre touche le mur.
      ['vtt', 1.9, -2.5, Math.PI / 2, 0, -0.08],
    ];
    for (const [bikeModel, x, z, ry, axis, lean] of leaning) {
      const a = createAvatar(bikeModel === 'vtt' ? { ...DEFAULT_LOOK, bikeModel: undefined, bikeType: 'mtb', bike: '#d9531e' } : { ...DEFAULT_LOOK, bikeModel });
      (a as RiderAvatarLike & { setRiderVisible?(on: boolean): void }).setRiderVisible?.(false);
      a.update(0, 0, 0, 'coasting');
      a.setShadows(false);
      a.root.rotation.y = ry;
      const pivot = new THREE.Group();
      pivot.position.set(x, 0, z);
      if (axis === 0) pivot.rotation.x = lean;
      else pivot.rotation.z = lean;
      pivot.add(a.root);
      this.scene.add(pivot);
    }
    this.hangWheels();
  }

  /**
   * Style V3 : vélos du catalogue V3 aux mêmes emplacements que ceux du jeu (lisses des murs, appuyés au sol).
   * Choix par identifiant préféré, sinon le premier vélo libre du même type.
   */
  private async hangV3Bikes(): Promise<void> {
    const catalog = await getV3Catalog().catch((e: unknown) => { console.warn('garage V3 : catalogue des vélos', e); return undefined; });
    if (!catalog) return;
    const known = new Set(catalog.bikes.map((b) => b.id));
    const used = new Set<string>();
    const pick = (type: string, preferred: string[]) => {
      const id = preferred.find((p) => known.has(p) && !used.has(p)) ?? catalog.bikes.find((b) => b.type === type && !used.has(b.id))?.id;
      if (id) used.add(id);
      return id;
    };
    const lean = (x: number, z: number, ry: number, axis: 0 | 1, angle: number) => (node: THREE.Object3D) => {
      node.rotation.y = ry;
      const pivot = new THREE.Group();
      pivot.position.set(x, 0, z);
      if (axis === 0) pivot.rotation.x = angle;
      else pivot.rotation.z = angle;
      pivot.add(node);
      this.scene.add(pivot);
    };
    const hang = (x: number, y: number, z: number, ry: number) => (node: THREE.Object3D) => {
      node.rotation.y = ry;
      node.position.set(x, y, z);
      this.scene.add(node);
    };
    // Mêmes places que hangBikes : lisse du mur de gauche (3), mur de bois (gravel), mur du fond, puis au sol.
    const slots: Array<[string, string[], (node: THREE.Object3D) => void, string?]> = [
      ['route', ['pinarellodogmaf122020'], hang(-1.6, 1.3, 3.22, -Math.PI / 2)],
      ['route', ['colnagov3rs2020'], hang(0.1, 1.3, 3.22, -Math.PI / 2)],
      ['route', ['specializedtarmac2021', 'cervelos52026'], hang(1.8, 1.3, 3.22, -Math.PI / 2)],
      ['gravel', ['canyongrail2025', 'canyongrailgravel'], REAL_V3 ? hang(-2.94, 1.3, -0.9, 0) : hang(1.85, 1.3, -2.82, Math.PI / 2)],
      ['route', ['bmcteammachine2022'], hang(-2.9, 1.3, 2.15, 0)],
      ['route', ['cannondalesupersixevo2026', 'cannondalesupersixevo2020'], lean(-0.7, -2.62, Math.PI / 2, 0, -0.1)],
      // Deux vélos de marque contre le mur (à la place du vélo de chrono et du Factor) : un ancien
      // (Pinarello Dogma 65.1, freins sur jante) et un récent à roue pleine (Tarmac SL9, roues Princeton Mach / Blur).
      ['route', ['dogma65-1', 'pinarellof8'], lean(3.02, -1.7, 0, 1, -0.1)],
      ['route', ['specializedtarmacsl92026', 'sworkstarmacsl82024'], lean(3.02, 0.9, 0, 1, -0.1), 'princetoncarbonworks-machtsv2blur'],
      ['vtt', ['scottsparkmtb2022'], REAL_V3 ? lean(-2.64, -0.9, 0, 1, 0.08) : lean(1.9, -2.5, Math.PI / 2, 0, -0.08)],
    ];
    await Promise.all(slots.map(async ([type, preferred, place, wheels]) => {
      const id = pick(type, preferred);
      if (!id) return;
      try {
        const node = await loadV3DisplayBike(id, wheels);
        place(node);
        this.frames = Math.max(this.frames, 2);
      } catch (e) {
        console.warn('garage V3 : vélo exposé', id, e);
      }
    }));
  }

  /** Roues haut de gamme de l'atelier (ENVE, DT Swiss, Zipp, HED, Campagnolo, Roval) accrochées aux crochets des murs. */
  private hangWheels(): void {
    WALL_WHEELS.forEach(([tune, rear, x, y, z, ry]) => {
      const w = loneWheel(tune, rear);
      if (!w) return;
      w.position.set(x, y, z);
      w.rotation.y = ry;
      w.traverse((o) => ((o as THREE.Mesh).castShadow = true));
      this.scene.add(w);
    });
  }

  /** Construction paresseuse : pièce, lumières, environnement, chaîne de rendu. */
  private build(): void {
    if (this.pipeline) return;
    this.scene.background = new THREE.Color('#3a342e');
    this.scene.environment = studioEnvironment(this.engine.renderer);
    this.scene.environmentIntensity = 0.75;
    const posters = buildPosters();
    this.scene.add(buildRoom(REAL_V3, buildTools()), posters.group);
    this.scene.add(new THREE.HemisphereLight(0xfff0dc, 0x6a5a48, 0.6));
    // Éclairage de studio : lumière principale douce de côté (à droite du coureur, à l'opposé des
    // caméras de l'atelier : le volume se lit), plafonnier (ombre au sol), contre-jours froids qui
    // détachent la silhouette du fond, débouchage léger côté caméra.
    const key = new THREE.SpotLight(0xfff1e2, 80, 12, 0.5, 1, 1.4);
    key.position.set(-2.4, 3.0, 2.2);
    key.target.position.set(0, 0.95, 0.1);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0004;
    key.shadow.radius = 6;
    this.scene.add(key, key.target);
    const lamp = new THREE.SpotLight(0xffd6a0, 10, 9, 0.85, 0.7, 1.6);
    lamp.position.set(0, 2.45, 0);
    lamp.target.position.set(0, 0, 0);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(2048, 2048);
    lamp.shadow.bias = -0.0004;
    lamp.shadow.radius = 8;
    this.scene.add(lamp, lamp.target);
    for (const [x, power] of [[-1.6, 4], [1.6, 2.8]] as const) {
      const rim = new THREE.DirectionalLight(0xe6eeff, power);
      rim.position.set(x, 2.4, -3.0);
      rim.target.position.set(0, 1.0, 0);
      this.scene.add(rim, rim.target);
    }
    const benchLight = new THREE.PointLight(0xffc58a, 4, 4, 1.5);
    if (REAL_V3) benchLight.position.set(1.6, 1.9, -2.2);
    else benchLight.position.set(-2.4, 1.9, -0.9);
    this.scene.add(benchLight);
    const fill = new THREE.PointLight(0xfff0dc, 2, 6, 1.2);
    fill.position.set(2.4, 1.4, 2.4);
    this.scene.add(fill);
    this.scene.traverse((o) => {
      if ((o as THREE.Light).isLight) this.lamps.push([o as THREE.Light, (o as THREE.Light).intensity]);
    });
    this.hangBikes();
    void this.shootPosterRiders(posters.setArt).catch((e: unknown) => console.warn('atelier : photos des affiches', e));
    // Home trainer rangé dans le coin, côté transmission tourné vers la pièce : un Wahoo KICKR.
    const spare = buildHomeTrainer('trainer-kickr').group;
    spare.position.set(2.55, 0, 2.55);
    spare.rotation.y = -Math.PI / 4;
    this.scene.add(spare);
    this.stand = buildStand();
    this.scene.add(this.stand);
    this.pipeline = new THREE.RenderPipeline(this.engine.renderer);
    const scenePass = pass(this.scene, this.camera);
    this.scenePass = scenePass;
    scenePass.setMRT(mrt({ output, emissive, normal: packNormalToRGB(normalView) }));
    scenePass.getTexture('normal').type = THREE.UnsignedByteType;
    const col = scenePass.getTextureNode('output');
    // Occlusion ambiante (plis du tissu, aisselles, contact avec le sol), comme en jeu.
    const normalTex = scenePass.getTextureNode('normal');
    const aoPass = ao(scenePass.getTextureNode('depth'), sample((uvNode) => unpackRGBToNormal(normalTex.sample(uvNode))), this.camera);
    aoPass.radius.value = 0.35;
    aoPass.distanceExponent.value = 1;
    aoPass.thickness.value = 1;
    const occ = aoPass.getTextureNode().r.mul(0.7).add(0.3);
    const glow = bloom(scenePass.getTextureNode('emissive'), 0.55, 0.35, 0);
    this.pipeline.outputNode = vec4(col.rgb.mul(occ), col.a).add(glow);
  }

  /** Nouvel état demandé par le menu (null : l'atelier se ferme). */
  /**
   * Prépare la pièce et le coureur à l'avance, sans les afficher : construction et compilation des
   * shaders en coulisse, pour que la première ouverture du garage ou de l'aperçu du tutoriel soit
   * immédiate (pièce et coureur restent gardés ensuite). `onProgress(fait, total)` suit la compilation.
   */
  /** Coureur et vélo V3 du garage (style Bêta), créés une seule fois. */
  private ensureV3(): V3Visual | undefined {
    if (!V3_RIDERS || !(this.avatar instanceof GltfRiderAvatar)) return undefined;
    // Vélo V3 chargé ou changé : home trainer recalé sur ses roues.
    this.v3 ??= new V3Visual(this.avatar.v3Mount(), () => {
      if (REAL_V3) this.v3?.setComputer({ speedKmh: 0, watts: 0, cadence: 0 });
      this.frames = Math.max(this.frames, 2);
      if (this.trainer) this.fitTrainer();
    }, error => this.v3Panel?.report(error));
    return this.v3;
  }

  async prepare(look: AvatarLook, onProgress?: (done: number, total: number) => void): Promise<void> {
    this.build();
    if (!this.avatar) {
      this.avatar = createAvatar(look);
      this.bikeRoot.add(this.avatar.root);
      this.lookKey = JSON.stringify(look);
    }
    // Coureur, tenue et vélo V3 : demandés dès maintenant, puis attendus plus bas (ils arrivent par le
    // réseau). set() reprend ensuite le même coureur sans rien recharger.
    const v3 = this.state ? undefined : this.ensureV3();
    v3?.set(look);
    // Home trainer monté dès maintenant : construit à la première ouverture du garage, il apportait sa
    // géométrie et ses shaders à compiler à l'écran. Il est recalé sur les roues à chaque chargement.
    if (!this.state && V3_RIDERS) this.mountTrainer(this.v3TrainerId());
    // 1) Pièce, home trainer et chaîne de rendu : compilés tout de suite, pendant que le corps V3 se
    //    télécharge (réseau d'un côté, GPU de l'autre : les deux étapes se chevauchaient mal).
    const roomJob = this.compileScene(undefined, onProgress);
    // 2) Corps, tenue et vélo V3 : attendus (borné) pendant cette compilation. Sans cette attente, le menu
    //    s'affichait pendant que le coureur arrivait encore et la première ouverture du garage l'attendait.
    let ready = false;
    if (v3) {
      const started = performance.now();
      ready = await v3.whenSettled(8000);
      if (TIMINGS) {
        console.info(`[atelier] coureur V3 ${ready ? 'prêt' : 'incomplet'} en ${Math.round(performance.now() - started)} ms`);
      }
    }
    await roomJob;
    // 3) Coureur V3, tenue, vélo : seule la part qui reste à compiler (la pièce l'est déjà).
    this.v3Compiled = ready ? await this.compileScene(v3) : false;
    // Coureur arrivé après l'attente : il se compile en fond, sans bloquer la suite.
    if (v3 && !ready) setTimeout(() => void this.compileV3(), 200);
    // Panneau du garage prêt et déjà mis en page : la première ouverture n'aura plus à le faire.
    this.warmPanel();
  }

  /**
   * Compile la scène du garage et dessine une image, hors écran (l'écran de chargement couvre la toile).
   * Le corps MPFB, masqué en permanence en style Réel, est écarté : compiler ses matériaux ne servait à rien.
   * Renvoie false si la scène n'est pas encore construite.
   */
  private async compileScene(v3?: V3Visual, onProgress?: (done: number, total: number) => void): Promise<boolean> {
    const scenePass = this.scenePass;
    if (!scenePass) return false;
    const mpfb = REAL_V3 ? this.avatar?.root : undefined;
    const mpfbShown = mpfb?.visible ?? true;
    const started = performance.now();
    const run = async () => {
      if (mpfb) mpfb.visible = false;
      // Un seul niveau de détail : c'est celui que le garage dessine.
      v3?.onlyCurrentLevel();
      try {
        // Le garage ne montre qu'un niveau de détail : compiler les autres (corps, tenue et vélo V3 en ont
        // trois) allongeait la préparation sans servir.
        await compilePass(this.engine.renderer, scenePass, onProgress, { allLevels: false });
      } finally {
        if (mpfb) mpfb.visible = mpfbShown;
      }
    };
    try {
      if (v3) await v3.withVisibleAsync(run);
      else await run();
      if (TIMINGS) {
        console.info(`[atelier] pièce${v3 ? ' et coureur V3' : ''} compilés en ${Math.round(performance.now() - started)} ms`);
      }
      return true;
    } catch (error) {
      if (import.meta.env.DEV) console.warn('[atelier] compilation de la scène', error);
      return false;
    }
  }

  /**
   * Compile hors écran le corps, la tenue, le vélo et le casque V3, une seule fois. Le groupe est montré le
   * temps de la compilation : `compileAsync` suit le parcours de rendu et ignore un objet invisible.
   */
  private async compileV3(): Promise<void> {
    const v3 = this.v3;
    if (!v3 || this.v3Compiled || this.state) return;
    for (let waited = 0; !v3.settled && waited < 20000 && this.v3 === v3; waited += 150) {
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    if (this.v3 !== v3 || !v3.settled) return;
    this.v3Compiled = await this.compileScene(v3);
  }

  set(st: AtelierState | null): void {
    if (!st) {
      this.state = null;
      if (this.v3Panel) this.v3Panel.panel.hidden = this.v3Panel.top.hidden = true;
      return;
    }
    this.build();
    const first = !this.state;
    const openingRider = st.v3Picker && !this.state?.v3Picker;
    this.state = st;
    const key = JSON.stringify(st.look);
    if (!this.avatar) {
      this.avatar = createAvatar(st.look);
      this.bikeRoot.add(this.avatar.root);
      this.lookKey = key;
    } else if (key !== this.lookKey) {
      this.avatar.setLook(st.look);
      this.lookKey = key;
    }
    const av = this.avatar as RiderAvatarLike & { setRiderVisible?(on: boolean): void };
    av.setRiderVisible?.(st.rider);
    (this.avatar as RiderAvatarLike).setBareHead?.(!!st.bareHead);
    // Coureur en selle : vélo au sol (pied replié) ; sinon sur le pied d'atelier, roues décollées.
    this.bikeRoot.position.y = st.rider ? 0 : LIFT;
    if (this.stand) this.stand.visible = !st.rider;
    this.mountTrainer(st.rider ? (V3_RIDERS ? this.v3TrainerId() : st.trainer) : undefined);
    if (!V3_RIDERS) this.updateRoubaix(st);
    this.setV3(st);
    if (openingRider) this.v3Panel?.resetRide();
    if (st.pose) for (let i = 0; i < st.pose.frames; i++) this.avatar.update(1 / 60, st.pose.cadence, st.pose.speed ?? 5, st.pose.pose);
    else for (let i = 0; i < 4; i++) this.avatar.update(1 / 60, 0, 0, 'coasting');
    if (st.pulse?.length) {
      this.pulseParts = st.pulse;
      this.pulseT = 0;
    }
    const tune = st.look.tune ?? [];
    this.animated = tune.some((id) => /^tune-(gl-|ev-streak30|fi-irise|rd-holo|pa-aurore)/.test(id));
    this.aim(first);
    if (first) {
      this.intro = REAL_V3 && st.v3Picker ? 1 : 0;
      if (this.intro === 1) for (const [light, intensity] of this.lamps) light.intensity = intensity;
    }
    this.frames = Math.max(this.frames, 3);
  }

  /**
   * Taille du Roubaix dédié à montrer, null pour le vélo générique : vélo seul sur le pied, modèle du catalogue choisi, et
   * taille du joueur dans la tranche d'une taille modélisée (du début de sa tranche du guide Specialized au début de la
   * suivante : 44 → 142–155 cm). `?roubaix=<taille>` force une taille modélisée, quelle que soit la taille du joueur.
   */
  private roubaixSize(st: AtelierState): string | null {
    if (st.rider || !isRoubaixLook(st.look.bikeModel)) return null;
    const opt = roubaixOption(typeof location !== 'undefined' ? location.search : null);
    return opt.enabled ? roubaixSizeForRider(st.look.heightCm, opt.forced, st.look.bikeModel) : null;
  }

  /** Montre le Roubaix dédié à la place du vélo générique (chargé à la demande), ou revient au vélo générique. */
  private updateRoubaix(st: AtelierState): void {
    const size = this.roubaixSize(st);
    const generic = this.avatar?.root;
    if (!size) {
      this.dropRoubaix();
      if (generic) generic.visible = true;
      return;
    }
    const asset = this.roubaixAssets.get(size);
    if (asset === undefined) {
      this.roubaixAssets.set(size, 'chargement');
      void Promise.all([loadRoubaix(size), loadBikeFamily(PLAIN_BIKE_FAMILY)]).then(([b]) => {
        this.roubaixAssets.set(size, b ?? 'absent');
        if (this.state) this.updateRoubaix(this.state);
        this.frames = Math.max(this.frames, 3);
      });
      return;
    }
    // Pendant le chargement, ou si les fichiers manquent : vélo générique.
    if (asset === 'chargement' || asset === 'absent') return;
    const key = JSON.stringify([size, st.look]);
    if (this.roubaix?.key !== key) {
      this.dropRoubaix();
      this.roubaix = this.buildRoubaix(asset, st.look, key);
      if (this.roubaix) this.bikeRoot.add(this.roubaix.group);
    }
    if (generic) generic.visible = !this.roubaix;
  }

  /**
   * Roubaix dédié habillé comme le vélo du joueur, monté par assembleRoubaix (rider/roubaix.ts, partagé avec le coureur) :
   * livrée et inscriptions du catalogue, roues du look avec les disques de la taille, pédalier et pédales de série au
   * boîtier du Roubaix, manivelle du contrat. Échelle 1. Null si la famille de base n'est pas chargée.
   */
  private buildRoubaix(asset: RoubaixBike, look: AvatarLook, key: string): { key: string; group: THREE.Group; dress: RoubaixDress; materials: BikeMaterials } | null {
    const build = bikeOfLook(look);
    const materials = new BikeMaterials(build, look, PLAIN_BIKE_FAMILY);
    const a = assembleRoubaix(asset, 0, build, materials);
    if (!a) {
      materials.dispose();
      return null;
    }
    a.group.name = 'roubaix';
    return { key, group: a.group, dress: a.dress, materials };
  }

  private dropRoubaix(): void {
    if (!this.roubaix) return;
    this.roubaix.group.removeFromParent();
    this.roubaix.dress.dispose();
    this.roubaix.materials.dispose();
    this.roubaix = null;
  }

  /** Home trainer du garage V3 : celui choisi dans la rubrique Vélo (aucun si « Aucun »). */
  private v3TrainerId(equipment = readV3Equipment()): string | undefined {
    const chosen = equipment.trainer;
    return chosen === null ? undefined : chosen ?? DEFAULT_TRAINER;
  }

  /** Monte le vélo sur le home trainer `id` (construit à la demande) ; sans id, le démonte (roue arrière remise). */
  private mountTrainer(id: string | undefined): void {
    if (this.trainer && this.trainer.id !== id) {
      this.scene.remove(this.trainer.group, this.trainer.front);
      this.trainer.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.trainer.front.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.trainer = null;
    }
    if (!id) {
      for (const w of this.hiddenWheels) w.visible = true;
      this.hiddenWheels.clear();
      return;
    }
    if (!this.trainer) {
      this.trainer = { id, ...buildHomeTrainer(id) };
      this.scene.add(this.trainer.group, this.trainer.front);
    }
    this.fitTrainer();
  }

  /**
   * Cale le home trainer sur l'axe arrière du vélo et la cale sous la roue avant, et masque la roue
   * arrière (à refaire après chaque reconstruction du vélo : famille chargée, tenue changée).
   */
  private fitTrainer(): void {
    const tr = this.trainer;
    if (!tr || !this.avatar) return;
    const root = this.avatar.root;
    root.updateMatrixWorld(true);
    const wheels: Record<'front' | 'rear', THREE.Object3D[]> = { front: [], rear: [] };
    // Vélo V3 (roues « RearWheel » / « FrontWheel ») prioritaire : celui du jeu est alors masqué.
    const v3Wheels: Record<'front' | 'rear', THREE.Object3D[]> = { front: [], rear: [] };
    root.traverse((o) => {
      if (o.name === 'wheel_rear') wheels.rear.push(o);
      else if (o.name === 'wheel_front') wheels.front.push(o);
      else if (/^RearWheel(?:_|$)/.test(o.name) && !(o as THREE.Mesh).isMesh) v3Wheels.rear.push(o);
      else if (/^FrontWheel(?:_|$)/.test(o.name) && !(o as THREE.Mesh).isMesh) v3Wheels.front.push(o);
    });
    if (V3_RIDERS && v3Wheels.rear.length) {
      wheels.rear = v3Wheels.rear;
      wheels.front = v3Wheels.front;
    }
    // Coureur low poly : roues sans nom, rangées dans `wheels` (arrière : axe derrière le pédalier).
    const own = (this.avatar as unknown as { wheels?: unknown }).wheels;
    if (Array.isArray(own)) for (const w of own) if (w instanceof THREE.Object3D && !wheels.rear.includes(w) && !wheels.front.includes(w)) wheels[w.position.z < 0 ? 'rear' : 'front'].push(w);
    const axle = (list: THREE.Object3D[], fallback: THREE.Vector3) => (list[0] ? this.bikeRoot.worldToLocal(list[0].getWorldPosition(new THREE.Vector3())) : fallback);
    // Replis sans roue trouvée : axe arrière du vélo de référence ; axe avant à 0,6 (valeur historique, conservée).
    const rear = axle(wheels.rear, new THREE.Vector3(0, TRAINER_AXLE_Y, BIKE_REFERENCE.rearAxle[2]));
    const front = axle(wheels.front, new THREE.Vector3(0, TRAINER_AXLE_Y, 0.6));
    // Axe du home trainer sur celui du vélo (écart de hauteur de roue borné : les pieds restent au sol).
    tr.group.position.set(0, THREE.MathUtils.clamp(rear.y - TRAINER_AXLE_Y, -0.02, 0.02), rear.z);
    tr.front.position.set(0, 0, front.z);
    for (const w of wheels.rear) {
      if (w.visible) this.hiddenWheels.add(w);
      w.visible = false;
    }
  }

  /** Cadrage demandé : imposé (`view`) ou celui de l'emplacement. */
  private aim(snap: boolean): void {
    const st = this.state;
    if (!st) return;
    if (st.view) {
      this.goalPos.set(...st.view.cam);
      this.goalLook.set(...st.view.look);
      this.goalFov = st.view.fov;
    } else this.aimShot(st);
    const offset = st.cameraOffset;
    if (offset) {
      const direction = this.cameraDelta.subVectors(this.goalPos, this.goalLook);
      this.cameraRight.set(direction.z, 0, -direction.x).normalize();
      const elevation = Math.atan2(direction.y, Math.hypot(direction.x, direction.z));
      const pitch = THREE.MathUtils.clamp(elevation + offset.pitch, -0.3, 1.25) - elevation;
      direction.applyAxisAngle(this.cameraRight, -pitch);
      const scale = direction.length() * Math.tan(this.goalFov * Math.PI / 360);
      this.cameraUp.crossVectors(direction, this.cameraRight).normalize();
      this.goalLook.addScaledVector(this.cameraRight, offset.panX * scale).addScaledVector(this.cameraUp, offset.panY * scale);
      this.goalPos.copy(this.goalLook).add(direction);
    }
    if (offset || (!st.view && st.zoom && st.zoom !== 1)) {
      this.goalPos.clampScalar(-3.2, 3.2);
      this.goalPos.y = THREE.MathUtils.clamp(this.goalPos.y, 0.12, 2.85);
      this.goalPos.x = Math.max(-2.8, this.goalPos.x);
      this.goalPos.z = Math.max(-2.6, this.goalPos.z);
    }
    if (snap) {
      this.camPos.copy(this.goalPos);
      this.camLook.copy(this.goalLook);
      this.camFov = this.goalFov;
    }
  }

  /** Cadrage de l'emplacement demandé, tourné de `yaw` autour du vélo. */
  private aimShot(st: AtelierState): void {
    const shot = SHOTS[SLOT_SHOT[st.focus] ?? 'overview'];
    const lift = st.rider ? 0 : LIFT;
    const c = Math.cos(st.yaw);
    const s = Math.sin(st.yaw);
    const [x, y, z] = shot.cam;
    // Coureur affiché : un peu plus de recul.
    const k = st.rider && SLOT_SHOT[st.focus] === 'overview' ? 1.15 : 1;
    this.goalPos.set((x * c + z * s) * k, y + lift + (k - 1) * 0.4, (-x * s + z * c) * k);
    this.goalLook.set(shot.look[0], shot.look[1] + lift + (k - 1) * 0.25, shot.look[2]);
    // Gros plans : un peu de recul, pour que la pièce reste entière avec son environnement dans l'espace libre.
    if (SLOT_SHOT[st.focus] !== 'overview') {
      const back = 1.08;
      this.goalPos.sub(this.goalLook).multiplyScalar(back).add(this.goalLook);
    }
    if (st.zoom && st.zoom !== 1) this.goalPos.sub(this.goalLook).multiplyScalar(st.zoom).add(this.goalLook);
    this.goalFov = shot.fov;
  }

  /** À appeler à chaque image de la boucle du menu ; rend si besoin. Renvoie vrai si l'atelier est ouvert. */
  tick(now = performance.now()): boolean {
    if (!this.state || !this.pipeline) return false;
    if (isCompiling()) return true;
    const dt = Math.min((now - (this.lastT || now)) / 1000, 0.1);
    this.lastT = now;
    if (this.v3Playing && this.state.v3Picker) this.frames = Math.max(this.frames, 1);
    // Arrivée : la caméra entre dans la pièce (arc depuis le fond, recul et hauteur qui se résorbent)
    // pendant que les lumières s'allument ; ensuite, approche amortie du cadrage demandé.
    if (this.intro < 1) {
      this.intro = Math.min(1, this.intro + dt / 1.9);
      const e = 1 - (1 - this.intro) ** 3;
      const rest = 1 - e;
      const off = this.goalPos.clone().sub(this.goalLook);
      // Arc d'entrée du côté de la caméra (côté transmission : arc inversé).
      const ang = rest * 0.9 * (off.x < 0 ? -1 : 1);
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      off.set(off.x * c + off.z * s, off.y, -off.x * s + off.z * c);
      // Recul de l'arrivée borné à la pièce (Bêta : caméra côté transmission, près du mur des établis) : sinon la caméra
      // partait derrière l'établi et le traversait.
      const room = (v: number, neg: number, pos: number) => (v < 0 ? neg / -v : v > 0 ? pos / v : Infinity);
      const back = V3_RIDERS ? Math.max(1, Math.min(1 + rest * 0.85, room(off.x, 2.5, 3.0), room(off.z, 2.4, 3.0))) : 1 + rest * 0.85;
      off.multiplyScalar(back);
      off.y += rest * 0.55;
      this.camPos.copy(this.goalLook).add(off);
      this.camLook.copy(this.goalLook);
      this.camFov = this.goalFov + rest * 7;
      const glow = 0.12 + 0.88 * Math.min(1, this.intro * 1.6) ** 2;
      for (const [l, base] of this.lamps) l.intensity = base * glow;
      this.frames = Math.max(this.frames, 1);
    }
    const k = 1 - Math.exp(-dt * 7);
    const moving = this.camPos.distanceToSquared(this.goalPos) > 1e-6 || this.camLook.distanceToSquared(this.goalLook) > 1e-6 || Math.abs(this.camFov - this.goalFov) > 0.01;
    if (moving && this.intro >= 1) {
      this.camPos.lerp(this.goalPos, k);
      this.camLook.lerp(this.goalLook, k);
      this.camFov += (this.goalFov - this.camFov) * k;
      this.frames = Math.max(this.frames, 1);
    }
    // Surbrillance de la pièce changée : éclat bref (0,7 s).
    if (this.pulseT < 1) {
      this.pulseT = Math.min(1, this.pulseT + dt / 0.7);
      const a = Math.sin(Math.PI * this.pulseT) ** 2;
      (this.avatar as { highlightBike?(n: readonly string[], a: number): void } | null)?.highlightBike?.(this.pulseParts, this.pulseT >= 1 ? 0 : a);
      this.frames = Math.max(this.frames, 1);
    }
    // Effets animés : ~30 images/s suffisent.
    if (this.animated && now - this.lastAnimRender > 33) this.frames = Math.max(this.frames, 1);
    if (this.frames <= 0) return true;
    this.frames--;
    this.lastAnimRender = now;
    this.render(dt);
    return true;
  }

  private render(dt = 0): void {
    if (this.v3 && this.avatar && this.state) {
      this.v3.update(this.v3Playing && this.state.v3Picker ? dt : 0, 90, 0, 'seated', {
        rider: this.state.rider, helmet: !this.state.bareHead && !this.v3BareHead, clip: this.v3Pose,
        // Démonstration « Pédaler » : le vélo balance comme en sortie (danseuse, effort).
        rock: this.v3Playing && this.state.v3Picker,
        // Sur home trainer, le vélo pivote autour de l'axe arrière serré et du pneu avant calé.
        trainer: !!this.trainer,
      });
      if (this.v3Panel) {
        const equipment = this.v3.activeEquipment();
        this.v3Panel.panel.dataset.v3Bike = equipment ? equipment.bike + ':' + equipment.color : '';
      }
    }
    const canvas = this.engine.renderer.domElement;
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    const cam = this.camera;
    cam.aspect = w / h;
    // Écran large : le vélo à gauche du panneau de l'atelier (à droite).
    if (cam.aspect > 1.2) {
      // Centre du vélo au milieu de l'espace libre à gauche du panneau (mesuré), repli : 7 % de la largeur.
      const panel = document.querySelector('.mm-side, .ob-side')?.getBoundingClientRect();
      const free = panel && panel.left > w * 0.4 ? panel.left - 8 : w * 0.86;
      cam.setViewOffset(w, h, (w - free) / 2, 0, w, h);
    }
    else cam.clearViewOffset();
    cam.fov = cam.aspect > 1.2 ? this.camFov : this.camFov * 1.45;
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);
    cam.updateProjectionMatrix();
    if (this.trainer) this.fitTrainer();
    this.pipeline?.render();
  }

  /** Rendu immédiat hors boucle d'animation (onglet masqué, captures) : comme engine.renderManual. */
  renderManual(): void {
    if (!this.state || !this.pipeline) return;
    this.camPos.copy(this.goalPos);
    this.camLook.copy(this.goalLook);
    this.camFov = this.goalFov;
    const r = this.engine.renderer as unknown as { _nodes: { nodeFrame: { update(): void; frameId: number } }; info: { frame: number } };
    r._nodes.nodeFrame.update();
    r.info.frame = r._nodes.nodeFrame.frameId;
    this.render();
  }
}
