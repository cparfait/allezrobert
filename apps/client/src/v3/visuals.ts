import { V3_SWAY } from './sway.ts';
import { lookSex, type AvatarLook } from '@allezrobert/shared';
import { Box3, BufferAttribute, Color, FrontSide, Group, Matrix4, MeshStandardMaterial, MeshStandardNodeMaterial, Quaternion, type Raycaster, Sphere, SRGBColorSpace, Texture, TextureLoader, Vector3, type Bone, type Material, type Mesh, type Object3D, type SkinnedMesh } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { RefCache } from './assetCache.ts';
import { abs, clamp, float, materialColor, mix, positionGeometry, step, uniform, vec3 } from 'three/tsl';
import type { RiderPose } from '../rider/gltfAvatar.ts';
import { rootNeutral, sampleV3, sampleV3At, type V3Clip } from './animation.ts';
import { loadSettings } from '../ui/settings.ts';
import { AERO_COAST_FULL, AERO_SPEED, AERO_SPEED_OUT, HARD_EFFORT } from '../rider/poseThresholds.ts';
import { recoverV3Access, v3Resource } from '../engine/v3Access.ts';
import { REAL_V3 } from '../engine/style.ts';
import { type Rgb, shiftHue } from './swatch.ts';
import { strings } from '../i18n/index.ts';
import { ComputerScreen, type ComputerData } from '../rider/computerScreen.ts';

const base = REAL_V3 ? '/models/avatar/v3/' : v3Resource('');
/** Vélo de départ du style Beta. */
export const V3_DEFAULT_BIKE = 'canyonaeroad2024';
/** Style Réel : vélos d'équipe Limoges By Robert livrés en public, un par type de vélo du jeu (modèles V3
 *  de vraies marques, débrandés et marqués : voir tools/blender/bikes/bike_team.py). */
const REAL_V3_BIKES = { road: 'base', tt: 'base-tt', gravel: 'base-gravel', mtb: 'base-mtb' } as const;
/** Vélos d'équipes pro livrés en public : modèle et marque d'origine, sans débadgeage. */
const TEAM_V3_BIKES = [
  'pinarellodogmaf122020', 'colnagov3rs2020', 'specializedtarmacpro',
  'ridleyhelium', 'cervelor5', 'gianttcradvancedsl2021',
] as const;
const SHIPPED_V3_BIKES = new Set<string>([...Object.values(REAL_V3_BIKES), ...TEAM_V3_BIKES]);
/**
 * Vélos réellement livrés, catalogue compris : en Réel, tout vélo du catalogue a son GLB dans public. La liste
 * ci-dessus ne couvre que les quatre vélos d'équipe et les six vélos pros écrits à la main ; les autres
 * arrivent avec le catalogue (150 modèles Zwift importés par tools/import_v3_bikes.ps1).
 */
let catalogueBikes: Set<string> | undefined;
/**
 * Coloris génériques des vélos du style Réel : la peinture du cadre (matériau PAINT) est teintée par le
 * moteur, comme les pièces de tenue — aucune texture ni variante de fichier par couleur.
 */
export const V3_BIKE_COLORS: V3Color[] = [
  // `hue: 0` : la teinte du coloris est réglable (curseur « couleur principale » du garage). Le gris, le blanc
  // et le noir n'ont presque pas de saturation : le décalage ne les change pas, comme en Bêta.
  { name: 'Gris équipe', swatch: '#d1d4d9', hue: 0 },
  { name: 'Blanc', swatch: '#f2f2f2', hue: 0 },
  { name: 'Noir', swatch: '#1a1a1e', hue: 0 },
  { name: 'Rouge', swatch: '#c62828', hue: 0 },
  { name: 'Bleu', swatch: '#1e5ba8', hue: 0 },
  { name: 'Jaune', swatch: '#fdd800', hue: 0 },
  { name: 'Vert', swatch: '#2e7d32', hue: 0 },
  { name: 'Orange', swatch: '#ef6c00', hue: 0 },
];

/**
 * Couleur d'un coloris, décalée d'une fraction de tour de teinte (curseur du garage) : c'est ce que le plugin
 * V3 fait à la texture en Bêta ; en Réel la peinture est une teinte de matériau, donc on décale la couleur.
 */
export function paintColor(swatch: string, turn = 0): Rgb {
  const plain = swatch.replace('#', '');
  const rgb: Rgb = [parseInt(plain.slice(0, 2), 16), parseInt(plain.slice(2, 4), 16), parseInt(plain.slice(4, 6), 16)];
  return turn ? shiftHue(rgb, turn) : rgb;
}

/** Vélo V3 (vraie marque) qui représente un type de vélo Réel. */
export function v3BikeFor(kind: 'road' | 'tt' | 'gravel' | 'mtb'): string {
  return REAL_V3_BIKES[kind] ?? REAL_V3_BIKES.road;
}
// Style Réel : le vélo par défaut est le vélo de base Limoges By Robert, sinon le coureur IA et le peloton
// demandaient canyonaeroad2024, le Canyon encore marqué.
const defaultBike = REAL_V3 ? REAL_V3_BIKES.road : V3_DEFAULT_BIKE;
const axis = new Vector3(0, 0, 1);
const wheelRotation = new Quaternion();
const facing = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2);
const roll = new Quaternion();
const swayRest = new Quaternion();
const up = new Vector3(0, 1, 0);
const forward = new Vector3();
const footRight = new Vector3();
const footLeft = new Vector3();
const pivot = new Vector3();
const hinge = new Vector3();
const pivotTurned = new Vector3();
const swing = new Quaternion();
const inverse = new Quaternion();
const frame = new Quaternion();
/**
 * Groupes de géométrie montrés d'origine. Maillot fermé (3, col jusqu'à la base du cou) ; le corps a aussi un maillot
 * ouvert en V sur la poitrine (40). Les groupes 8 à 12 sont les poches arrière, plus ou moins garnies (non montrées).
 */
const cycling = new Set([1, 3, 5, 13, 15, 18, 20, 24, 31]);
/** Chaussures par défaut du coureur V3 (variante du catalogue) : S-Works SP7, chaussures de vélo de route. */
const DEFAULT_SHOES = 'SworksSpSevenL';
export const V3_DEFAULT_SHOES = DEFAULT_SHOES;
/**
 * Tenue de départ du style Bêta : maillot blanc du Tour de France (validé pour le film d'accueil) et
 * chaussettes noires unies ; casque et chaussures d'origine. « D'origine » dans le vestiaire y revient.
 */
export const V3_DEFAULT_KIT: Readonly<Record<string, V3GearSelection>> = {
  CYCLING_JERSEY: { id: 452, color: 0 },
  SOCKS: { id: 2037, color: 0 },
};

/** Libellés du garage et de la penderie (postures, coupes, poches, couleurs de cheveux), lus à l'affichage. */
const S = strings(
  {
    cyclistSeatedHoods: 'Assis · cocottes',
    cyclistSeatedDrops: 'Assis · bas du cintre',
    cyclistStandingHoods: 'En danseuse · cocottes',
    cyclistSprint: 'Sprint',
    cyclistSprint_alt: 'Sprint · variante',
    cyclistSeatedDrops_TT: 'Aéro · chrono',
    cyclistSuperAero: 'Super-aéro · roue libre',
    zipShort: 'Courtes',
    zipLong: 'Longues',
    pocketsEmpty: 'Vides',
    pocketsFew: 'Peu',
    pocketsMedium: 'Moyennes',
    pocketsFilled: 'Remplies',
    pocketsFull: 'Pleines',
    closed: 'Fermé',
    open: 'Ouvert',
    hairChestnut: 'Châtain',
    hairBlond: 'Blond',
    hairRed: 'Roux',
    hairDark: 'Brun foncé',
    hairGrey: 'Gris',
    hairBlue: 'Bleu',
  },
  {
    cyclistSeatedHoods: 'Seated · hoods',
    cyclistSeatedDrops: 'Seated · drops',
    cyclistStandingHoods: 'Standing · hoods',
    cyclistSprint: 'Sprint',
    cyclistSprint_alt: 'Sprint · alternate',
    cyclistSeatedDrops_TT: 'Aero · time trial',
    cyclistSuperAero: 'Super tuck · coasting',
    zipShort: 'Short',
    zipLong: 'Long',
    pocketsEmpty: 'Empty',
    pocketsFew: 'Light',
    pocketsMedium: 'Medium',
    pocketsFilled: 'Loaded',
    pocketsFull: 'Full',
    closed: 'Closed',
    open: 'Open',
    hairChestnut: 'Chestnut',
    hairBlond: 'Blond',
    hairRed: 'Red',
    hairDark: 'Dark brown',
    hairGrey: 'Grey',
    hairBlue: 'Blue',
  },
);
type V3LabelKey = Parameters<typeof S>[0];
/** Liste de libellés traduits à la lecture (mêmes index, même forEach qu'un tableau ordinaire). */
const labelList = (keys: V3LabelKey[]): string[] => {
  const list: string[] = [];
  keys.forEach((key, i) => Object.defineProperty(list, i, { get: () => S(key), enumerable: true }));
  return list;
};

const POSE_IDS = ['cyclistSeatedHoods', 'cyclistSeatedDrops', 'cyclistStandingHoods', 'cyclistSprint', 'cyclistSprint_alt', 'cyclistSeatedDrops_TT', 'cyclistSuperAero'] as const;
export const V3_POSES: Record<string, string> = Object.defineProperties(
  {},
  Object.fromEntries(POSE_IDS.map((id) => [id, { get: () => S(id), enumerable: true }])),
) as Record<string, string>;

export type V3Bike = {
  id: string; name: string; brand: string; type: string; preview?: boolean; weightG?: number; cdaBias?: number;
  /** Roues d'origine : paire du catalogue (si elle y figure), poids (g) et bonus de traînée (m²) compris dans le vélo. */
  wheels?: { id?: string; weightG: number; cdaBias: number };
};
/** Paire de roues (avant + arrière) : famille, poids total (g) et bonus de traînée (m²). */
export type V3Wheel = { id: string; name: string; brand: string; kind: 'route' | 'gravel' | 'vtt'; weightG: number; cdaBias: number; preview?: boolean };
export type V3Object = { id: string; name: string; category: string; path: string };
export type V3Catalog = { bikes: V3Bike[]; objects: V3Object[]; wheels?: V3Wheel[] };

/**
 * Roues proposées selon le type de vélo : roues de route et de gravel sur les vélos de route, de
 * chrono et de gravel ; les autres (VTT, ville, concept, tricycle, handbike, couché) gardent leurs roues.
 */
export function wheelsFor(type: string | undefined, wheels: readonly V3Wheel[]): V3Wheel[] {
  return type === 'route' || type === 'chrono' || type === 'gravel' ? wheels.filter(wheel => wheel.kind !== 'vtt') : [];
}

/** Roues montées : celles choisies si elles vont sur ce vélo, sinon aucune (roues d'origine). */
export function mountedWheel(equipment: V3Equipment, bike: V3Bike | undefined, wheels: readonly V3Wheel[]): V3Wheel | undefined {
  if (!equipment.wheels || !bike || equipment.wheels === bike.wheels?.id) return undefined;
  return wheelsFor(bike.type, wheels).find(wheel => wheel.id === equipment.wheels);
}
/**
 * Coloris d'un article. `hue` fait tourner une teinte du modèle d'origine (catalogue Bêta, converti par le
 * serveur) ; `swatch` est une couleur unie générique appliquée par le moteur, sur une texture neutre, ce
 * qui permet des coloris sans générer une texture par couleur (style Réel, fichiers statiques).
 */
export type V3Color = { name: string; hue?: number; swatch?: string };
export type V3GearSelection = { id: number; color: number; hue?: number };
export type V3SockHeight = 'low' | 'mid' | 'high';
export type V3Body = 'standard' | 'skinny' | 'big';

/** IMC du joueur (poids et taille des Mensurations), arrondi au dixième. */
export function riderBmi(): number | undefined {
  try {
    const { massKg, heightCm } = loadSettings();
    const metres = heightCm / 100;
    return massKg > 0 && metres > 0 ? Math.round((massKg / (metres * metres)) * 10) / 10 : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Corps par défaut selon l'IMC : mince sous 21, fort au-delà de 26 (coureur seulement, pas de silhouette forte
 * féminin), standard entre les deux. Seuils resserrés par rapport à 20,5 / 27 : avec les anciens, un joueur de
 * corpulence ordinaire restait « standard » quelle que soit son poids et le corps semblait ne pas suivre l'IMC.
 */
export function bodyForBmi(bmi: number | undefined, sex: 'male' | 'female'): V3Body {
  if (bmi === undefined) return 'standard';
  if (bmi < 21) return 'skinny';
  if (bmi > 26 && sex === 'male') return 'big';
  return 'standard';
}

/** Corps montré : celui choisi dans le garage, sinon celui de l'IMC ; jamais « fort » pour la coureuse. */
export function resolvedBody(equipment: V3Equipment, sex: 'male' | 'female'): V3Body {
  const body = equipment.body ?? bodyForBmi(riderBmi(), sex);
  return body === 'big' && sex === 'female' ? 'standard' : body;
}
export type V3Equipment = {
  bike: string; color: number; hue?: number; sex?: 'male' | 'female'; kit?: Record<string, V3GearSelection>; sockHeight?: V3SockHeight;
  /**
   * Manches du maillot : 0 courtes, col en V (maillot 3 du modèle, d'origine), 1 longues, col rond (maillot 40).
   * Nom `zip` gardé pour les réglages déjà enregistrés.
   */
  zip?: number;
  /** Compteur du cintre affiché (défaut) ou masqué : réglage du garage, enregistré avec la tenue. */
  computer?: boolean;
  /** Poches du maillot, dans le dos : 0 vides (d'origine) à 4 pleines (pièces 9 à 12 du modèle, 55 à 58 en manches longues). */
  pockets?: number;
  /** Maillot ouvert (fermeture éclair descendue sur la poitrine), manches courtes comme longues ; fermé d'origine. */
  open?: boolean;
  /** Silhouette : standard, mince ou fort (fort : coureur seulement). */
  body?: V3Body;
  /** Couleurs des cheveux et de la barbe : case 0 à 5 des planches de textures. */
  hairColor?: number;
  beardColor?: number;
  /** Couleur libre (palette) des cheveux et de la barbe, « #rrggbb » : prime sur la case de la planche. */
  hairTint?: string;
  beardTint?: string;
  /** Roues choisies (paire du catalogue) ; absent : roues d'origine du vélo. */
  wheels?: string;
  /** Home trainer du garage (catalogue du jeu) ; null : aucun ; absent : celui par défaut. */
  trainer?: string | null;
};

/** Six couleurs des planches de cheveux et de barbe (2 colonnes × 3 lignes), dans l'ordre des cases. */
export const V3_HAIR_COLORS: Array<{ name: string; swatch: string }> = [
  { get name() { return S('hairChestnut'); }, swatch: '#6b4a2b' }, { get name() { return S('hairBlond'); }, swatch: '#c9a25a' }, { get name() { return S('hairRed'); }, swatch: '#b5562a' },
  { get name() { return S('hairDark'); }, swatch: '#2e2520' }, { get name() { return S('hairGrey'); }, swatch: '#b8b4ad' }, { get name() { return S('hairBlue'); }, swatch: '#2f7f93' },
];
const hairCell = (index = 0): [number, number] => [(index % 2) * 0.5, Math.floor(Math.min(5, Math.max(0, index)) / 2) / 3];

/**
 * Barbes et moustaches intégrées au visage du coureur (groupes de géométrie 24 à 30, matériau HAIR, à hauteur de
 * bouche et de menton) : la moustache 24 est montrée d'origine. « Sans barbe » les masque toutes.
 */
export const BUILT_IN_BEARDS = [24, 25, 26, 27, 28, 29, 30];
/** Barbe du catalogue → pièce du visage (mêmes formes, appariées une à une par leur emprise). */
const BEARD_GROUPS: Record<string, number> = {
  MaleFacialHair01: 24, MaleFacialHair02: 25, MaleFacialHair03: 26, MaleFacialHair04: 27, MaleFacialHair05: 28, MaleFacialHair07: 29, MaleFacialHair08: 30,
};

/**
 * Posture adaptée au type de vélo : variantes VTT (Mountain), ville (_Buffalo), concept, chrono (_TT),
 * couché (Recumbent) et handbike (Handcycle) ; la posture de base si la variante n'existe pas.
 */
/**
 * Clips d'arrêt et de départ selon le type de vélo : pied à terre (en boucle), clip-in au premier coup de pédale,
 * clip-out à l'arrêt. Sans variante pour le type, le clip du vélo de route ; absent (couché, handbike) : pas de transition.
 */
const TRANSITIONS: Record<'idle' | 'clipIn' | 'clipOut', Record<string, string[]>> = {
  idle: {
    '': ['cyclistFootDownIdle'], vtt: ['CyclistFootDownIdleMountain'], cruiser: ['cyclistFootDownIdle_Buffalo'],
    concept: ['cyclist_clipOutIdleConcept'], 'couché': ['CyclistIdleRecumbent'], handbike: ['CyclistIdleHandcycle'],
  },
  clipIn: {
    '': ['cyclistClipIn'], vtt: ['CyclistClipInMountain'], cruiser: ['cyclistClipIn_Buffalo'], concept: ['cyclist_clipInConcept'],
    chrono: ['cyclist_clipIn_TT'], 'couché': [], handbike: [],
  },
  clipOut: {
    '': ['cyclistClipOut'], vtt: ['CyclistClipOutMountain'], cruiser: ['cyclistClipOut_Buffalo'], concept: ['cyclist_clipOutConcept'],
    'couché': [], handbike: [],
  },
};

export function transitionClip(kind: 'idle' | 'clipIn' | 'clipOut', type: string | undefined, exists: (name: string) => boolean): string | undefined {
  const table = TRANSITIONS[kind];
  return (table[type ?? ''] ?? table[''] ?? []).find(exists);
}

export function clipForBike(wanted: string, type: string | undefined, exists: (name: string) => boolean): string {
  const kind = /superaero/i.test(wanted) ? 'aero' : /sprint.*alt/i.test(wanted) ? 'sprintAlt' : /sprint/i.test(wanted) ? 'sprint'
    : /standing/i.test(wanted) ? 'standing' : /drops/i.test(wanted) ? 'drops' : 'hoods';
  const variants: Record<string, Partial<Record<string, string[]>>> = {
    vtt: { hoods: ['CyclistSeatedHoodsMountain'], drops: ['CyclistSeatedDropsMountain'], standing: ['CyclistStandingHoodsMountain'],
      sprint: ['CyclistSprintMountain'], sprintAlt: ['CyclistSprintMountain_alt', 'CyclistSprintAltMountain'], aero: ['CyclistSeatedDropsMountain'] },
    cruiser: { hoods: ['cyclistSeatedHoods_Buffalo'], drops: ['cyclistSeatedDrops_Buffalo'], standing: ['cyclistStandingHoods_Buffalo'],
      sprint: ['cyclistSprint_Buffalo'], sprintAlt: ['cyclistSprint_alt_Buffalo'], aero: ['cyclistSeatedDrops_Buffalo'] },
    concept: { hoods: ['cyclist_SeatedDrops_Concept'], drops: ['cyclist_SeatedDrops_Concept'], aero: ['cyclist_SeatedDrops_Concept'] },
    chrono: { hoods: ['cyclistSeatedDrops_TT'], drops: ['cyclistSeatedDrops_TT'], standing: ['cyclistStandingHoods_TT'], aero: ['cyclistSuperAero'] },
    'couché': { hoods: ['CyclistSeatedHoodsRecumbent'], drops: ['CyclistSeatedDropsRecumbent'], standing: ['CyclistSprintRecumbent'],
      sprint: ['CyclistSprintRecumbent'], sprintAlt: ['CyclistSprintRecumbent'], aero: ['CyclistSeatedDropsRecumbent'] },
    handbike: { hoods: ['CyclistSeatedHoodsHandcycle'], drops: ['CyclistSeatedDropsHandcycle'], standing: ['CyclistSprintHandcycle'],
      sprint: ['CyclistSprintHandcycle'], sprintAlt: ['CyclistSprintHandcycle'], aero: ['CyclistSeatedDropsHandcycle'] },
  };
  // Posture déjà propre à un type de vélo (choisie dans « Variantes ») : gardée telle quelle.
  if (/Mountain|_Buffalo|Concept|_TT|Recumbent|Handcycle/i.test(wanted)) return wanted;
  // Pose debout à l'arrêt (CyclistStandingIdle01, portrait de « Prêt à rouler ? ») : hors du vélo, la même pour tous ;
  // sans cela, « Standing » la faisait prendre pour la danseuse du vélo (sprint du handbike, du couché…).
  if (/Idle/i.test(wanted)) return wanted;
  const found = (variants[type ?? ''] ?? {})[kind]?.find(exists);
  return found ?? wanted;
}
/** Hauteurs de chaussettes du coureur V3 : trois maillages (bord à 14, 20 et 31 cm du sol), la texture reste la même. */
const SOCK_GROUPS: Record<V3SockHeight, number> = { low: 5, mid: 6, high: 7 };

/** Montre la chaussette de la hauteur choisie (basse par défaut, comme le coureur d'origine). */
/**
 * Sexe d'un article pour les listes et les tirages : celui du catalogue, sinon celui que son nom indique (beaucoup
 * d'articles « pour tous » sont des tenues d'équipe féminine ou masculine : « … Femmes », « Ladies », « Équipe masculine »).
 */
const FEMALE_NAME = /femme|women|woman|wmn|f[ée]minin|ladies|female/i;
const MALE_NAME = /homme|\bmen\b|men.s\b|\bmens\b|masculin|\bmale\b/i;
export function itemSex(item: Pick<V3Gear, 'sex' | 'name' | 'variant'>): 'male' | 'female' | 'tous' {
  if (item.sex === 'male' || item.sex === 'female') return item.sex;
  const text = item.name + ' ' + item.variant;
  const female = FEMALE_NAME.test(text);
  const male = MALE_NAME.test(text);
  return female && !male ? 'female' : male && !female ? 'male' : 'tous';
}

/** Article « None » du catalogue (gants, casque, lunettes, chaussettes) : la pièce est retirée. */
export function isBare(item: Pick<V3Gear, 'variant'>): boolean {
  return /^none$/i.test(item.variant ?? '');
}

/** Article proposé pour cette silhouette (listes du garage, tirages au hasard). */
export function itemFits(item: Pick<V3Gear, 'sex' | 'name' | 'variant'>, sex: 'male' | 'female'): boolean {
  const own = itemSex(item);
  return own === 'tous' || own === sex;
}

/** Coupe du maillot : les deux maillots du modèle, manches courtes et col en V (3) ou manches longues et col rond (40). */
const ZIP_JERSEYS = [3, 40];
export const V3_ZIPS = labelList(['zipShort', 'zipLong']);
/** Contenu des poches arrière (pièces du modèle posées sur le maillot, de plus en plus remplies). */
export const V3_POCKETS = labelList(['pocketsEmpty', 'pocketsFew', 'pocketsMedium', 'pocketsFilled', 'pocketsFull']);
export const V3_OPENINGS = labelList(['closed', 'open']);
const POCKETS_SHORT = [9, 10, 11, 12];
const POCKETS_LONG = [55, 56, 57, 58];

/**
 * Ouverture du maillot : le modèle n'a pas de maillot ouvert (ni morphose, ni pièce) et pas de peau sous le haut
 * du maillot. L'ouverture est donc dessinée : un V de peau sous le col, sur le devant, bordé d'une fermeture éclair
 * sombre. Le dessin suit la pose de repos (positionGeometry), donc les animations, et vaut pour les deux maillots.
 */
const openingUniforms = () => ({ on: uniform(0), skin: uniform(new Color(0.78, 0.58, 0.46)) });
type Opening = ReturnType<typeof openingUniforms> & { bottom: number; top: number; width: number };
/**
 * Donne au maillot la texture et le coloris voulus (sans argument : ceux du modèle, corps déshabillé). Le
 * matériau n'est reconstruit que si la texture change : le coloris, lui, est relu à chaque image.
 */
export function refreshJersey(rider: RiderVisual, map?: Texture | null, tint?: Color): void {
  for (const slot of rider.jerseys) {
    const wanted = map ?? slot.source.map;
    const color = tint ?? slot.source.color;
    if (slot.material.map === wanted && slot.material.color.equals(color)) continue;
    const normal = slot.material.normalMap;
    const material = openableJersey(slot.source, rider.opening, rider.closing, rider.kit);
    material.name = slot.source.name;
    material.map = wanted;
    material.normalMap = map === undefined ? normal : (normal ?? null);
    material.color.copy(color);
    for (const mesh of slot.meshes) mesh.material = material;
    slot.material = material;
  }
}

/** Coloris neutre (blanc) : aucun coloris appliqué (maillot d'origine du modèle). */
function blankColor(color: Color): boolean {
  return color.r > 0.995 && color.g > 0.995 && color.b > 0.995;
}

/** Copie d'un matériau du corps en matériau à nœuds (même texture, relief et réglages). */
function nodeCopy(source: MeshStandardMaterial): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  material.name = source.name;
  material.map = source.map;
  material.normalMap = source.normalMap;
  material.normalScale.copy(source.normalScale);
  material.color.copy(source.color);
  material.roughness = source.roughness;
  material.metalness = source.metalness;
  material.roughnessMap = source.roughnessMap;
  material.metalnessMap = source.metalnessMap;
  material.side = source.side;
  material.transparent = source.transparent;
  material.opacity = source.opacity;
  material.alphaTest = source.alphaTest;
  return material;
}

function openableJersey(source: MeshStandardMaterial, opening: Opening, closing: Closing, kit: Kit): MeshStandardNodeMaterial {
  const material = nodeCopy(source);
  const p = positionGeometry;
  const top = float(opening.top);
  const bottom = float(opening.bottom);
  // V : demi-largeur `width` au col, quelques millimètres en bas de la fermeture.
  const t = clamp(top.sub(p.y).div(top.sub(bottom)), 0, 1);
  const half = mix(float(opening.width), float(0.004), t);
  const zone = step(bottom, p.y).mul(step(float(0), p.x)).mul(opening.on);
  const skin = step(abs(p.z), half).mul(zone);
  const zip = step(abs(p.z), half.add(0.0055)).mul(zone).sub(skin);
  // Col fermé : la bordure sombre du col en V, peinte dans la texture du maillot le long du V, passe aussi à la
  // couleur du maillot ; sinon le V comblé (closableSkin) reste cerné de gris et le maillot paraît ouvert de loin.
  const v = clamp(p.y.sub(COLLAR_V.bottom).div(COLLAR_V.top - COLLAR_V.bottom), 0, 1);
  const trim = step(abs(p.z), mix(float(COLLAR_TRIM.base), float(COLLAR_V.half), v).add(COLLAR_TRIM.band))
    .mul(step(float(COLLAR_V.bottom - COLLAR_TRIM.below), p.y))
    .mul(step(p.y, float(COLLAR_V.top + COLLAR_TRIM.above)))
    .mul(step(float(COLLAR_V.back), p.x)).mul(closing.on);
  material.colorNode = mix(mix(mix(materialColor.rgb, vec3(0.07, 0.07, 0.08), zip), opening.skin, skin), closing.color, trim);
  // Maillot à manches longues du style Réel : sa cartographie ne tombe pas sur la texture du maillot (une manche
  // sortait noire), le maillot est donc peint en aplat de sa couleur, et le cuissard — mappé clair sur ce
  // maillot — repeint en sombre. Réglages nuls ailleurs (Bêta, manches courtes, maillot ouvert).
  material.colorNode = mix(material.colorNode, kit.flatColor, kit.flat);
  material.colorNode = mix(material.colorNode, kit.shortsColor, kit.shorts.mul(step(p.y, float(SHORTS_TOP))));
  return material;
}

/**
 * Col fermé du maillot à col en V (groupe 3, le seul de la coureuse) : le modèle n'a pas de version fermée. Le V de peau
 * sous le col (cou et haut du sternum, matériaux FLESH) prend la couleur dominante du devant du maillot, comme si la
 * fermeture était remontée. Même dessin sur la pose de repos que l'ouverture.
 */
const closingUniforms = () => ({ on: uniform(0), color: uniform(new Color(0.5, 0.5, 0.5)) });
/** Haut du cuissard (mètres, pose de repos) : sous cette hauteur, le maillot teinté est peint en noir. */
const SHORTS_TOP = 0.985;
// Couleur en sRGB puis convertie : écrite en linéaire, elle sortait gris clair à l'écran (0,16 linéaire = 0,44 sRGB).
const SHORTS_COLOR = new Color().setRGB(0.085, 0.09, 0.1, SRGBColorSpace);
/** Teinte du maillot en aplat et cuissard noir : réglages du maillot teinté (style Réel). */
const kitUniforms = () => ({
  color: uniform(new Color(1, 1, 1)),
  flat: uniform(0), flatColor: uniform(new Color(1, 1, 1)), shorts: uniform(0), shortsColor: uniform(SHORTS_COLOR.clone()),
});
type Kit = ReturnType<typeof kitUniforms>;
/**
 * Maillot d'un coureur : le matériau qui dessine le col et l'ouverture est reconstruit dès que la texture du
 * maillot porté change — une texture remplacée sur un matériau à nœuds n'est pas relue (la couleur reste celle de
 * la compilation), donc le maillot gardait la texture d'origine du modèle, jaune et grise, quel que soit l'article.
 */
type JerseySlot = { source: MeshStandardMaterial; meshes: Mesh[]; material: MeshStandardNodeMaterial };
type Closing = ReturnType<typeof closingUniforms>;
/**
 * Zone du col fermé (pose de repos, mètres) : gorge et haut du sternum. Mesurée sur les corps livrés par
 * tools/blender/bikes/inspect_jersey.py — la pièce de gorge (groupe 31) va de 1,425 à 1,571 m et mesure
 * 5,9 cm de demi-largeur dès 1,46 m, alors que le V d'avant s'élargissait de 0 à 7 cm seulement entre 1,43
 * et 1,50 m : deux bandes de peau restaient visibles de chaque côté du col, et le maillot paraissait ouvert.
 * `back` : la gorge commence juste derrière le plan avant (x −0,006 m).
 */
const COLLAR_V = { bottom: 1.31, top: 1.5, half: 0.075, back: -0.02 };
/**
 * Bordure du col en V peinte dans la texture du maillot (texture d'origine), reprise à la couleur du maillot
 * quand il est fermé : bande le long du V mesuré sur le maillot, un peu sous la pointe et jusqu'au départ de
 * l'anneau du col. `base` : demi-largeur en bas du V — la gorge commence à 1,425 m, plus large que la pointe.
 */
const COLLAR_TRIM = { band: 0.02, base: 0.03, below: 0.02, above: 0.04 };

/**
 * Haut du remplissage du col fermé, quand la hauteur du maillot n'a pas pu être mesurée (repli).
 * La vraie valeur vient de jerseyCollarTop : le col n'est pas à la même hauteur d'un corps à l'autre, et une
 * valeur écrite en dur laissait une bande de peau à nu sous le menton (col de la coureuse à 1,527 m,
 * remplissage arrêté à 1,475 m ; col de l'homme à 1,533 m, remplissage à 1,50 m).
 */
const COLLAR_SKIN_TOP = { male: 1.533, female: 1.527 } as const;

/**
 * Haut du col fermé : le dernier rang du maillot porté, en pose de repos. C'est la limite juste — la peau
 * de la gorge monte plus haut (1,57 m chez l'homme, 1,55 m chez la femme), mais elle est bien plus claire
 * que le cou (215,147,120 contre 60,34,31) et la peindre fermerait le col jusqu'au menton : 58 sommets du
 * visage tombent dans la zone, le dessous du menton deviendrait jaune.
 */
function jerseyCollarTop(scene: Object3D): number | undefined {
  let top: number | undefined;
  scene.traverse(node => {
    if (!/^LOD0_g0?3$/.test(node.name)) return;
    const mesh = node as Mesh;
    if (!mesh.isMesh || !/^CyclistKIT$/i.test(((mesh.material as Material)?.name) ?? '')) return;
    const position = mesh.geometry.getAttribute('position');
    if (!position) return;
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      if (top === undefined || y > top) top = y;
    }
  });
  return top;
}

function closableSkin(source: MeshStandardMaterial, closing: Closing, top: number): MeshStandardNodeMaterial {
  const material = nodeCopy(source);
  const p = positionGeometry;
  const inside = step(abs(p.z), float(COLLAR_V.half)).mul(step(float(COLLAR_V.bottom), p.y)).mul(step(p.y, float(top)))
    .mul(step(float(COLLAR_V.back), p.x)).mul(closing.on);
  material.colorNode = mix(materialColor.rgb, closing.color, inside);
  return material;
}

/** Couleur dominante du maillot porté sur le devant de la poitrine (teinte la plus fréquente de sa texture à cet endroit). */
const collarColors = new WeakMap<object, Color>();
function collarColor(rider: RiderVisual): Color | undefined {
  let mesh: Mesh | undefined;
  rider.groups.find(group => group.id === 3 && /^LOD0_/.test(group.node.name))?.node.traverse(node => {
    if (!mesh && (node as Mesh).isMesh && /^CyclistKIT$/i.test(((node as Mesh).material as Material).name)) mesh = node as Mesh;
  });
  const map = (mesh?.material as MeshStandardMaterial | undefined)?.map;
  const image = map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!mesh || !image?.width || typeof document === 'undefined') return;
  const known = collarColors.get(image);
  if (known) return known;
  const position = mesh.geometry.getAttribute('position');
  const uv = mesh.geometry.getAttribute('uv');
  if (!position || !uv) return;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  ctx.drawImage(image, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;
  // Échantillons répartis dans les triangles du devant (les sommets seuls tombent souvent sur les coutures et les
  // bordures), puis couleur la plus fréquente (teintes regroupées par pas de 16) : une inscription ou une bande de
  // couleur sur la poitrine ne l'emporte plus sur le fond du maillot, contrairement au pixel médian.
  const inChest = (i: number) => {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    return x >= 0.02 && Math.abs(z) <= 0.09 && y >= 1.22 && y <= 1.42;
  };
  const index = mesh.geometry.getIndex();
  const vertex = (k: number) => (index ? index.getX(k) : k);
  const count = index ? index.count : position.count;
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  const WEIGHTS = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1 / 3, 1 / 3, 1 / 3], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6]] as const;
  for (let k = 0; k + 2 < count; k += 3) {
    const a = vertex(k), b = vertex(k + 1), c = vertex(k + 2);
    if (!inChest(a) || !inChest(b) || !inChest(c)) continue;
    for (const [wa, wb, wc] of WEIGHTS) {
      const u0 = uv.getX(a) * wa + uv.getX(b) * wb + uv.getX(c) * wc;
      const v0 = uv.getY(a) * wa + uv.getY(b) * wb + uv.getY(c) * wc;
      const u = u0 - Math.floor(u0), v = v0 - Math.floor(v0);
      const at = (Math.min(size - 1, Math.floor(v * size)) * size + Math.min(size - 1, Math.floor(u * size))) * 4;
      const r = data[at]!, g = data[at + 1]!, bl = data[at + 2]!;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (bl >> 4);
      const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      bucket.n++; bucket.r += r; bucket.g += g; bucket.b += bl;
      buckets.set(key, bucket);
    }
  }
  if (!buckets.size) return;
  const best = [...buckets.values()].reduce((x, y) => (y.n > x.n ? y : x));
  const r = best.r / best.n, g = best.g / best.n, b = best.b / best.n;
  // La couleur du matériau s'applique toujours : le maillot porte un MeshStandardNodeMaterial, pour
  // lequel `instanceof MeshStandardMaterial` est faux — sans ce test de propriété, le col comblé prenait la
  // couleur brute de la texture (blanche depuis les coloris génériques) au lieu du coloris choisi.
  const material = mesh.material as MeshStandardMaterial | MeshStandardNodeMaterial | undefined;
  const color = new Color().setRGB(r / 255, g / 255, b / 255, SRGBColorSpace).multiply(material?.color ?? new Color(1, 1, 1));
  collarColors.set(image, color);
  return color;
}

/**
 * Teinte de peau du coureur pour le V du maillot ouvert : prise sur le cou lui-même (devant, juste au-dessus du col),
 * dans les triangles des pièces FLESH visibles de la tête portée, teinte la plus fréquente. L'ancienne mesure (pixel
 * clair de toute la planche du visage) tombait sur le blanc des yeux, les dents ou le fond de la planche : V gris pâle.
 */
const skinTones = new WeakMap<object, Color>();
function skinTone(rider: RiderVisual): Color {
  const neck = neckTone(rider);
  if (neck) return neck;
  return atlasSkinTone(rider);
}

/** Cou devant, pose de repos (mètres) : du haut du V du col au menton. */
const NECK_ZONE = { bottom: 1.42, top: 1.53, half: 0.045 };
function neckTone(rider: RiderVisual): Color | undefined {
  if (typeof document === 'undefined') return;
  const meshes: Mesh[] = [];
  for (const { node } of rider.groups) {
    if (!node.visible || !/^LOD0_/.test(node.name)) continue;
    node.traverse(child => {
      const mesh = child as Mesh;
      if (mesh.isMesh && !Array.isArray(mesh.material) && /^FLESH/i.test((mesh.material as Material).name)) meshes.push(mesh);
    });
  }
  const material = meshes[0]?.material as MeshStandardMaterial | undefined;
  const image = material?.map?.image as (CanvasImageSource & { width: number }) | undefined;
  if (!material || !image?.width) return;
  const known = skinTones.get(image);
  if (known) return known.clone().multiply(material.color);
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  ctx.drawImage(image, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  const WEIGHTS = [[1 / 3, 1 / 3, 1 / 3], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6]] as const;
  for (const mesh of meshes) {
    if ((mesh.material as MeshStandardMaterial).map?.image !== image) continue;
    const position = mesh.geometry.getAttribute('position');
    const uv = mesh.geometry.getAttribute('uv');
    if (!position || !uv) continue;
    const inNeck = (i: number) => {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      return x >= 0 && Math.abs(z) <= NECK_ZONE.half && y >= NECK_ZONE.bottom && y <= NECK_ZONE.top;
    };
    const index = mesh.geometry.getIndex();
    const vertex = (k: number) => (index ? index.getX(k) : k);
    const count = index ? index.count : position.count;
    for (let k = 0; k + 2 < count; k += 3) {
      const a = vertex(k), b = vertex(k + 1), c = vertex(k + 2);
      if (!inNeck(a) || !inNeck(b) || !inNeck(c)) continue;
      for (const [wa, wb, wc] of WEIGHTS) {
        const u0 = uv.getX(a) * wa + uv.getX(b) * wb + uv.getX(c) * wc;
        const v0 = uv.getY(a) * wa + uv.getY(b) * wb + uv.getY(c) * wc;
        const u = u0 - Math.floor(u0), v = v0 - Math.floor(v0);
        const at = (Math.min(size - 1, Math.floor(v * size)) * size + Math.min(size - 1, Math.floor(u * size))) * 4;
        if (data[at + 3]! < 200) continue;
        const r = data[at]!, g = data[at + 1]!, bl = data[at + 2]!;
        const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (bl >> 4);
        const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
        bucket.n++; bucket.r += r; bucket.g += g; bucket.b += bl;
        buckets.set(key, bucket);
      }
    }
  }
  if (!buckets.size) return;
  const best = [...buckets.values()].reduce((x, y) => (y.n > x.n ? y : x));
  const tone = new Color().setRGB(best.r / best.n / 255, best.g / best.n / 255, best.b / best.n / 255, SRGBColorSpace);
  skinTones.set(image, tone);
  return tone.clone().multiply(material.color);
}

const atlasTones = new WeakMap<object, Color>();
/** Repli : pixel clair de la planche du visage d'origine (sans géométrie de cou exploitable). */
function atlasSkinTone(rider: RiderVisual): Color {
  const fallback = new Color(0.78, 0.58, 0.46);
  const flesh = rider.originalMaterials.find(({ material }) => /^FLESH$/i.test(material.name))?.material.map
    ?? rider.originalMaterials.find(({ material }) => /^FLESH/i.test(material.name))?.material.map;
  const image = flesh?.image as (CanvasImageSource & { width: number }) | undefined;
  if (!image?.width || typeof document === 'undefined') return fallback;
  const known = atlasTones.get(image);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return fallback;
  ctx.drawImage(image, 0, 0, 32, 32);
  const data = ctx.getImageData(0, 0, 32, 32).data;
  const pixels: Array<[number, number, number, number]> = [];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 200) continue;
    pixels.push([0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!, data[i]!, data[i + 1]!, data[i + 2]!]);
  }
  if (!pixels.length) return fallback;
  pixels.sort((a, b) => a[0] - b[0]);
  const [, r, g, b] = pixels[Math.floor(pixels.length * 0.8)]!;
  const tone = new Color().setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
  atlasTones.set(image, tone);
  return tone;
}

/** Coloris porté par le maillot (teinte du matériau) : repli quand sa texture n'est pas encore lisible. */
function tintedCollar(rider: RiderVisual): Color | undefined {
  let color: Color | undefined;
  rider.groups.find(group => group.id === 3 && /^LOD0_/.test(group.node.name))?.node.traverse(node => {
    const mesh = node as Mesh;
    if (color || !mesh.isMesh) return;
    const material = mesh.material as MeshStandardMaterial;
    if (!/^CyclistKIT$/i.test(material?.name ?? '')) return;
    // Texture propre à l'article (maillots d'équipe) : la teinte du matériau reste blanche, elle ne dirait rien.
    const tint = material.color;
    if (Math.max(tint.r, tint.g, tint.b) - Math.min(tint.r, tint.g, tint.b) > 0.04 || Math.max(tint.r, tint.g, tint.b) < 0.92) {
      color = tint.clone();
    }
  });
  return color;
}

/** Essais déjà faits par coureur pour combler le col (la texture arrive en général dans la seconde). */
const collarTries = new WeakMap<RiderVisual, number>();
function retryCollar(rider: RiderVisual, zip: number, pockets: number): void {
  const tries = collarTries.get(rider) ?? 0;
  if (tries >= 6) return;
  collarTries.set(rider, tries + 1);
  setTimeout(() => {
    if (collarColor(rider)) showZip(rider, zip, pockets, false);
    else retryCollar(rider, zip, pockets);
  }, 250 * (tries + 1));
}

/**
 * Montre le maillot à manches courtes (d'origine) ou longues et ses poches ; la texture du maillot porté s'applique
 * à toutes ces pièces.
 */
export function showZip(rider: RiderVisual, zip = 0, pockets = 0, open = false): void {
  rider.worn.zip = zip;
  rider.worn.pockets = pockets;
  rider.worn.open = open;
  rider.opening.on.value = open ? 1 : 0;
  if (open) rider.opening.skin.value.copy(skinTone(rider));
  // Corps féminin : pas de manches longues (son groupe 40 est le déguisement de dinosaure) ; corps fort
  // masculin : pas de groupe 40 du tout (manches courtes gardées, sinon le coureur n'aurait plus de haut).
  const long = zip > 0 && rider.sex === 'male' && rider.groups.some(group => group.id === 40);
  const shown = ZIP_JERSEYS[long ? 1 : 0];
  for (const { id, node } of rider.groups) if (ZIP_JERSEYS.includes(id)) node.visible = id === shown;
  // Col fermé : le V du maillot à manches courtes est comblé à la couleur du maillot (le col rond n'en a pas besoin).
  // La texture du maillot peut ne pas être encore décodée au premier passage : on reprend la teinte du matériau
  // (style Réel : texture neutre colorisée) et on refait la passe dès que la texture est lisible.
  const collar = !open && !long ? (collarColor(rider) ?? tintedCollar(rider)) : undefined;
  if (!open && !long && !collar) retryCollar(rider, zip, pockets);
  else collarTries.delete(rider);
  if (!open && !long && !collar && import.meta.env.DEV) {
    console.warn('[maillot] col fermé : aucune couleur de maillot mesurable, la texture n’est pas encore lisible');
  }
  rider.closing.on.value = collar ? 1 : 0;
  if (collar) rider.closing.color.value.copy(collar);
  // Maillot à manches longues du style Réel : sa cartographie ne tombe pas sur la texture du maillot (une manche
  // sortait noire, et le cuissard sur une zone claire). Le maillot est donc peint en aplat de sa couleur — celle
  // mesurée sur la texture pour le col — et le cuissard repeint en sombre. Ailleurs (Bêta, manches courtes,
  // maillot ouvert) les deux réglages restent nuls : le maillot garde sa texture.
  // Coloris neutre (blanc) : le maillot n'a pas encore sa texture, rien à aplatir — sinon le maillot partait
  // en aplat sombre, la couleur mesurée sur la texture d'origine du modèle.
  const tinted = !blankColor(rider.kit.color.value);
  const tint = REAL_V3 && long && !open && tinted
    ? (collarColor(rider) ?? rider.kit.color.value.clone())
    : undefined;
  rider.kit.flat.value = tint ? 1 : 0;
  rider.kit.shorts.value = tint ? 1 : 0;
  if (tint) rider.kit.flatColor.value.copy(tint);
  const pocket = pockets > 0 ? (long ? POCKETS_LONG : POCKETS_SHORT)[Math.min(pockets, 4) - 1] : undefined;
  for (const { id, node } of rider.groups) if (POCKETS_SHORT.includes(id) || POCKETS_LONG.includes(id)) node.visible = id === pocket;
}

export function showSockHeight(rider: RiderVisual, height: V3SockHeight = 'low'): void {
  const shown = SOCK_GROUPS[height];
  for (const { id, node } of rider.groups) if (Object.values(SOCK_GROUPS).includes(id)) node.visible = id === shown;
}
export type V3Gear = {
  id: number; type: string; category: string; name: string; variant: string; sex: string; sport?: string; group?: number;
  model: boolean; pair: boolean; bone?: string; pairBone?: string;
  offset: [number, number, number]; rotation: [number, number, number];
  pairOffset?: [number, number, number]; pairRotation?: [number, number, number];
  /** Poids (grammes) et bonus de traînée (m²) du catalogue. */
  weightG?: number;
  cdaBias?: number;
  /** Couvre-chef : géométrie de coiffure à montrer dessous (1 libre, 2 bandeau ou visière, 3 tassée) ; casque : aucune. */
  hairGeom?: number;
  colors: (V3Color & { diffuse?: boolean; normal?: boolean; femaleNormal?: boolean; preview?: boolean; icon?: boolean })[];
};
export type V3Mount = {
  parent: Group;
  level(): number;
  replace(bike: boolean, rider: boolean): void;
};
const equipmentKey = 'ar.v3.equipment';

export function readV3Equipment(): V3Equipment {
  // Style Réel : la tenue de base sert de fond, et les choix faits au garage la remplacent. Les pièces
  // qui ne sont pas livrées en public sont écartées plus loin (withRealBaseKit, wornItems).
  if (REAL_V3) {
    try {
      const value = JSON.parse(localStorage.getItem(equipmentKey) ?? 'null') as V3Equipment | null;
      if (value && typeof value.bike === 'string' && Number.isInteger(value.color)) return { ...value, kit: { ...value.kit } };
    } catch { /* stockage indisponible */ }
    return { bike: defaultBike, color: 0, kit: {} };
  }
  try {
    const value = JSON.parse(localStorage.getItem(equipmentKey) ?? 'null') as V3Equipment | null;
    // Pièce jamais choisie (ou remise « d'origine ») : celle de la tenue de départ.
    if (value && typeof value.bike === 'string' && Number.isInteger(value.color)) return { ...value, kit: { ...V3_DEFAULT_KIT, ...value.kit } };
  } catch { /* stockage indisponible */ }
  return { bike: defaultBike, color: 0, kit: { ...V3_DEFAULT_KIT } };
}

/** Style Réel : tenue de base (tête, cheveux, lunettes, chaussures, chaussettes, maillot) complétée selon le sexe ;
 *  une pièce déjà choisie (casque du jour, maillot de leader) la remplace. */
function withRealBaseKit(equipment: V3Equipment, sex: 'male' | 'female'): V3Equipment {
  const female = sex === 'female';
  // Tête, cheveux et barbe : ceux intégrés au corps (comme le style Bêta de base) ; les ajouter en
  // pièces du vestiaire faisait doublon et abîmait le cou.
  const base: NonNullable<V3Equipment['kit']> = {
    GLASSES: { id: 1937, color: 0 },
    // Tête et coupe de départ : carnation claire de chaque origine blanche (le teint du modèle), cheveux courts
    // pour l'homme, mi-longs pour la coureuse ; les 9 origines et les 21 coupes restent à choisir au vestiaire.
    HEAD_TYPE: { id: female ? 1709 : 1700, color: 0 },
    HAIR: { id: female ? 1691 : 1679, color: 0 },
    CYCLING_SHOES: { id: female ? 1965 : 1987, color: 0 },
    CYCLING_JERSEY: { id: 9001, color: 0 },
    SOCKS: { id: 9002, color: 0 },
    GLOVES: { id: 9000, color: 0 },
  };
  // Vélo gardé s'il fait partie des vélos V3 livrés (un par type) ; les profils IA pointent vers des vélos
  // non livrés : on les ramène au vélo route livré.
  // Le garde-fou s'appuie sur le catalogue dès qu'il est chargé (catalogueBikes), sinon sur la liste statique.
const known = catalogueBikes ? catalogueBikes.has(equipment.bike) : SHIPPED_V3_BIKES.has(equipment.bike);
const bike = known ? equipment.bike : defaultBike;
  // Maillot à manches courtes (groupe 3) : c'est le seul dont la cartographie place le cuissard sur la
  // zone sombre de la texture. Le maillot manches longues (groupe 40) mappe le bassin sur la zone claire et
  // donnerait un cuissard jaune. Le col en V du maillot court est comblé au coloris (closableSkin).
  // Chaussettes semi-montantes (le modèle a trois hauteurs : basse 5, mi-hauteur 6, haute 7).
  // Corps : les trois que Zwift propose sont livrés (standard, mince, fort), donc le corps suit l'IMC du
  // joueur comme en Bêta. La coureuse n'a pas de variante « fort » : resolvedBody la ramène au standard.
  // Hauteur de chaussettes : mi-hauteur par défaut (le kit demandé), mais le réglage du vestiaire
  // (basse / mi-hauteur / haute) est respecté — il était forcé ici et ne faisait donc rien.
  // Ouverture : toujours fermée. Le modèle n'a pas de maillot ouvert ; le V serait dessiné (peau + fermeture
  // sombre) et ne ressemble à rien de réel — c'est ce qui apparaissait au col.
  // Manches : longues chez l'homme (groupe 40, col rond d'origine — le col est donc juste, sans comblement) ;
  // courtes chez la coureuse, dont le groupe 40 est le déguisement de dinosaure.
  return {
    ...equipment, sex, bike, open: false, zip: female ? 0 : 1,
    sockHeight: equipment.sockHeight ?? 'mid', kit: { ...base, ...equipment.kit },
  };
}

export function saveV3Equipment(equipment: V3Equipment): void {
  // Stockage indisponible (navigation privée, quota) : la tenue vaut pour la session au lieu de faire
  // échouer l'appelant — c'était le cas avant, et une exception ici bloquait la mise à jour du coureur.
  try {
    localStorage.setItem(equipmentKey, JSON.stringify(equipment));
  } catch { /* stockage indisponible */ }
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(base + path);
  if (response.status === 403) {
    void recoverV3Access();
    throw new Error('Session V3 expirée. Saisis à nouveau le code pour retrouver le catalogue.');
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? `Ressource V3 indisponible (HTTP ${response.status}).`);
  }
  return response.json() as Promise<T>;
}

let catalog: Promise<V3Catalog> | undefined;
let clips: Promise<V3Clip[]> | undefined;
let gear: Promise<V3Gear[]> | undefined;
// Style Réel : catalogue livré en public — les quatre vélos d'équipe, les six vélos pros et les 148 modèles
// du catalogue Zwift importés par tools/import_v3_bikes.ps1 (aucune roue ni objet). Le catalogue Zwift complet
// (vêtements, casques, roues, décors) reste au style Bêta.
export const getV3Catalog = () => catalog ??= get<V3Catalog>(REAL_V3 ? 'catalogue.json' : 'catalogue')
  .then((value) => {
    // Tout vélo du catalogue est livré : il passe le garde-fou de withRealBaseKit sans liste écrite à la main.
    catalogueBikes = new Set(value.bikes.map((bike) => bike.id));
    for (const id of catalogueBikes) SHIPPED_V3_BIKES.add(id);
    return value;
  })
  .catch(error => { catalog = undefined; throw error; });
export const getV3Clips = () => clips ??= get<V3Clip[]>(REAL_V3 ? 'clips.json' : 'clips').catch(error => { clips = undefined; throw error; });
export const getV3Gear = () => gear ??= (REAL_V3
  ? get<V3Gear[]>('base-gear.json')
  : get<V3Gear[]>('gear')
  .then(items => {
    // Accessories.xml déclare certains articles deux fois à l'identique (43 maillots) : on garde le premier.
    const seen = new Set<string>();
    return items.filter(item => {
      if (item.sport ? item.sport !== 'cycling' && item.sport !== 'any' : item.type.startsWith('RUNNING_')) return false;
      // Mascottes de série (Scotty, récompense des séries de semaines) : rubrique retirée du V3.
      if (item.type === 'STREAK_FLAIR') return false;
      const key = item.type + '|' + item.variant + '|' + item.sex;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map(item => {
      // Barbes du catalogue : leurs modèles sont enfoncés de quelques millimètres dans le visage (invisibles) ;
      // ce sont exactement les pièces 24 à 30 du visage, bien placées : la barbe est montrée par sa pièce.
      const group = BEARD_GROUPS[item.variant];
      return item.type === 'FACIAL_HAIR' && group ? { ...item, group, model: false } : item;
    });
  })
  .catch(error => { gear = undefined; throw error; }));
export const getV3Colors = (id: string) => REAL_V3
  // Style Réel : pas de fichier de coloris par vélo, la peinture se teinte (V3_BIKE_COLORS).
  ? Promise.resolve({ colors: V3_BIKE_COLORS })
  : get<{ colors: V3Color[] }>('bike/' + id + '.json');

function colorQuery(color: number, hue?: number): string {
  // Style Réel : coloris génériques par teinte du matériau, donc une seule texture par pièce.
  if (REAL_V3) return '';
  return '?color=' + color + (hue === undefined ? '' : '&hue=' + hue);
}

/**
 * Géométries et textures des ressources gardées en cache : partagées par tous les coureurs qui portent la même pièce,
 * jamais détruites par `free` (seulement quand le dernier utilisateur rend la ressource, voir assetCache.ts).
 */
const shared = new WeakSet<object>();
/** Copie d'un modèle du cache → ce qui rend sa part du modèle d'origine. */
const releases = new WeakMap<Object3D, () => void>();

function texturesOf(material: Material): Texture[] {
  return Object.values(material).filter((value): value is Texture => value instanceof Texture);
}

/** Modèles analysés, par chemin : un seul fichier lu et une seule géométrie sur la carte graphique par pièce. */
const templates = new RefCache<Group>(scene => {
  const materials = new Set<Material>();
  scene.traverse(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(material);
  });
  for (const material of materials) {
    texturesOf(material).forEach(map => map.dispose());
    material.dispose();
  }
});

/** Textures d'article (maillot, peau, chaussettes…), par chemin : une seule copie pour tous les coureurs. */
const textures = new RefCache<Texture>(map => map.dispose());
const textureReleases = new WeakMap<Texture, Array<() => void>>();

async function sharedTexture(path: string, srgb: boolean): Promise<Texture> {
  const lease = await textures.acquire(path + (srgb ? '|srgb' : '|lin'), async () => {
    const map = await new TextureLoader().loadAsync(base + path);
    map.flipY = false;
    if (srgb) map.colorSpace = SRGBColorSpace;
    shared.add(map);
    return map;
  });
  const list = textureReleases.get(lease.value);
  if (list) list.push(lease.release);
  else textureReleases.set(lease.value, [lease.release]);
  return lease.value;
}

/** Rend une texture prise par `sharedTexture` (une part par appel) ; toute autre texture est détruite. */
function releaseTexture(map: Texture | undefined): void {
  if (!map) return;
  const release = textureReleases.get(map)?.pop();
  if (release) release();
  else if (!shared.has(map)) map.dispose();
}

async function loadTemplate(path: string): Promise<Group> {
  const result = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(base + path);
  result.scene.traverse(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
  // Pneus unis : inscriptions claires des flancs (marques, tailles) effacées, roues des vélos et paires de roues.
  if (path.startsWith('bike/') || path.startsWith('wheel/')) plainTyres(result.scene, path.startsWith('wheel/'));
  result.scene.traverse(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    shared.add(mesh.geometry);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) texturesOf(material).forEach(map => shared.add(map));
  });
  return result.scene;
}

/**
 * Copie d'un modèle du cache : hiérarchie, squelette et matériaux propres à l'appelant (il les modifie : textures de
 * la tenue, couleurs, visibilité), géométries et textures partagées avec les autres copies. `free` rend la copie.
 */
async function model(path: string): Promise<Group> {
  const lease = await templates.acquire(path, () => loadTemplate(path));
  const scene = cloneSkinned(lease.value) as Group;
  const copies = new Map<Material, Material>();
  const copy = (material: Material) => {
    let own = copies.get(material);
    if (!own) copies.set(material, own = material.clone());
    return own;
  };
  scene.traverse(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copy) : copy(mesh.material);
  });
  releases.set(scene, lease.release);
  return scene;
}

/**
 * Textures d'un matériau décalées par coureur (case de couleur des cheveux et de la barbe) : copies propres à ce
 * matériau quand elles viennent du cache, pour ne pas décaler celles des autres coureurs. L'image reste partagée.
 */
function ownMaps(material: MeshStandardMaterial): void {
  if (material.map && shared.has(material.map)) material.map = material.map.clone();
  if (material.normalMap && shared.has(material.normalMap)) material.normalMap = material.normalMap.clone();
}

/** Rayon du talon d'une roue de 700c (jante ISO 622) : au-delà, c'est le pneu. */
const TYRE_BEAD = 0.3105;
/** Triangle du pneu : tous ses sommets au-delà du talon et son centre nettement dehors (pas l'arête de la jante). */
const TYRE_CENTER = 0.3135;

/**
 * Pneus sans inscriptions : dans les textures des roues, le pneu partage souvent la planche de la jante (lettrage blanc
 * de la jante étiré sur les flancs). Les triangles du pneu sont retrouvés par la géométrie ; si la zone de texture
 * qu'ils lisent porte du lettrage clair, ils passent sur un matériau de gomme unie (couleur ordinaire de cette zone).
 * Les pneus sans lettrage (flancs bruns de la roue classique) gardent leur texture ; jante et rayons ne changent pas.
 */
function plainTyres(root: Object3D, whole: boolean): void {
  const found: Array<{ mesh: Mesh; map: Texture; tyre: number[] }> = [];
  const uvTriangles = new Map<Texture, number[][]>();
  root.traverse(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    if (!whole) {
      let wheel = false;
      for (let at: Object3D | null = mesh; at && !wheel; at = at.parent) wheel = /^(FrontWheel|RearWheel)(?:_|$)/.test(at.name);
      if (!wheel) return;
    }
    const map = (mesh.material as MeshStandardMaterial).map;
    const position = mesh.geometry.getAttribute('position');
    const uv = mesh.geometry.getAttribute('uv');
    if (!map?.image || !position || !uv) return;
    // Axe de la roue : la plus petite dimension du modèle (les deux autres portent le rayon).
    mesh.geometry.computeBoundingBox();
    const size = mesh.geometry.boundingBox!.getSize(new Vector3());
    if (Math.max(size.x, size.y, size.z) / 2 < TYRE_BEAD + 0.005) return;
    const axis = size.x < size.y && size.x < size.z ? 0 : size.y < size.z ? 1 : 2;
    const center = mesh.geometry.boundingBox!.getCenter(new Vector3());
    const radius = (i: number) => {
      const q = [position.getX(i) - center.x, position.getY(i) - center.y, position.getZ(i) - center.z];
      q[axis] = 0;
      return Math.hypot(q[0]!, q[1]!, q[2]!);
    };
    const index = mesh.geometry.getIndex();
    const count = index ? index.count : position.count;
    const tyre: number[] = [];
    const triangles = uvTriangles.get(map) ?? [];
    for (let t = 0; t + 2 < count; t += 3) {
      const ids = [0, 1, 2].map(k => (index ? index.getX(t + k) : t + k));
      const r = ids.map(radius);
      if (r.some(value => value <= TYRE_BEAD) || (r[0]! + r[1]! + r[2]!) / 3 <= TYRE_CENTER) continue;
      tyre.push(t);
      triangles.push(ids.flatMap(i => [uv.getX(i), uv.getY(i)]));
    }
    if (!tyre.length) return;
    uvTriangles.set(map, triangles);
    found.push({ mesh, map, tyre });
  });
  const rubbers = new Map<Texture, MeshStandardMaterial | null>();
  for (const { mesh, map, tyre } of found) {
    if (!rubbers.has(map)) {
      const color = letteredTyreColor(map, uvTriangles.get(map)!);
      rubbers.set(map, color ? new MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, name: 'pneu uni' }) : null);
    }
    const rubber = rubbers.get(map);
    if (!rubber) continue;
    // Index refait : triangles ordinaires d'abord (matériau d'origine), puis ceux du pneu (gomme unie).
    const geometry = mesh.geometry;
    const index = geometry.getIndex();
    const count = index ? index.count : geometry.getAttribute('position').count;
    const isTyre = new Uint8Array(count / 3);
    for (const t of tyre) isTyre[t / 3] = 1;
    const order: number[] = [];
    for (const pass of [0, 1]) for (let t = 0; t + 2 < count; t += 3) {
      if (isTyre[t / 3] !== pass) continue;
      for (let k = 0; k < 3; k++) order.push(index ? index.getX(t + k) : t + k);
    }
    geometry.setIndex(order);
    geometry.clearGroups();
    geometry.addGroup(0, count - tyre.length * 3, 0);
    geometry.addGroup(count - tyre.length * 3, tyre.length * 3, 1);
    mesh.material = [mesh.material as Material, rubber];
  }
}

/**
 * Couleur de gomme d'un pneu si la zone de texture qu'il lit porte du lettrage clair (sinon `null` : texture gardée).
 * Zone retrouvée en posant ses triangles dans l'espace de la texture (coordonnées répétées ramenées dans [0, 1[).
 */
function letteredTyreColor(map: Texture, triangles: number[][]): Color | null {
  const image = map.image as CanvasImageSource & { width: number; height: number };
  const w = Math.min(512, image.width);
  const h = Math.min(512, image.height);
  if (!w || !h || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = w;
  maskCanvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const mask = maskCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || !mask) return null;
  ctx.drawImage(image, 0, 0, w, h);
  mask.fillStyle = '#fff';
  for (const tri of triangles) {
    const du = Math.floor(Math.min(tri[0]!, tri[2]!, tri[4]!));
    const dv = Math.floor(Math.min(tri[1]!, tri[3]!, tri[5]!));
    for (const ox of [0, -1]) for (const oy of [0, -1]) {
      mask.beginPath();
      for (let k = 0; k < 3; k++) {
        const x = (tri[k * 2]! - du + ox) * w;
        const y = (tri[k * 2 + 1]! - dv + oy) * h;
        if (k === 0) mask.moveTo(x, y);
        else mask.lineTo(x, y);
      }
      mask.closePath();
      mask.fill();
    }
  }
  const inside = mask.getImageData(0, 0, w, h).data;
  const data = ctx.getImageData(0, 0, w, h).data;
  const lums: number[] = [];
  const pixels: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!inside[i * 4]) continue;
    pixels.push(i * 4);
    lums.push(0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!);
  }
  if (pixels.length < 64) return null;
  const sorted = [...lums].sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1]!;
  // Lettrage : pixels nettement plus clairs que la gomme et peu colorés (blanc, gris).
  let letters = 0;
  let r = 0, g = 0, b = 0, n = 0;
  pixels.forEach((at, k) => {
    const sat = Math.max(data[at]!, data[at + 1]!, data[at + 2]!) - Math.min(data[at]!, data[at + 1]!, data[at + 2]!);
    if (lums[k]! - median >= 60 && sat <= 60) letters++;
    else if (Math.abs(lums[k]! - median) < 25) { r += data[at]!; g += data[at + 1]!; b += data[at + 2]!; n++; }
  });
  if (letters < pixels.length * 0.004 || !n) return null;
  return new Color().setRGB(r / n / 255, g / n / 255, b / n / 255, SRGBColorSpace);
}

function free(scene: Object3D): void {
  const materials = new Set<Material>();
  const maps = new Set<Texture>();
  const leases: Array<() => void> = [];
  scene.traverse(node => {
    // Copies de modèles du cache dans cet arbre (le modèle lui-même, casque, pièces montées) : part rendue plus bas.
    const release = releases.get(node);
    if (release) {
      releases.delete(node);
      leases.push(release);
    }
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    // Géométries et textures du cache : partagées avec d'autres coureurs, détruites avec le dernier utilisateur.
    if (!shared.has(mesh.geometry)) mesh.geometry.dispose();
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      materials.add(material);
      for (const map of texturesOf(material)) if (!shared.has(map)) maps.add(map);
    }
  });
  maps.forEach(map => map.dispose());
  materials.forEach(material => material.dispose());
  scene.removeFromParent();
  leases.forEach(release => release());
}

export async function prepareV3Object(id: string, extentLimit: number, lod = 0): Promise<Group> {
  const node = await model('object/' + encodeURIComponent(id) + '.glb?color=' + lod);
  const box = new Box3().setFromObject(node);
  const size = box.getSize(new Vector3());
  const extent = Math.max(size.x, size.y, size.z);
  if (!Number.isFinite(extent) || extent <= 0) { free(node); throw new Error('Maillage sans volume exploitable.'); }
  const scale = Math.min(1, extentLimit / extent);
  const center = box.getCenter(new Vector3());
  node.scale.setScalar(scale);
  node.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  return node;
}

// ——— Chemins des ressources (relatifs à /__v3/) : partagés par les chargements et par la préparation hors ligne.
const bikePath = (equipment: V3Equipment) => 'bike/' + encodeURIComponent(equipment.bike) + '.glb' + colorQuery(equipment.color, equipment.hue);
const wheelPaths = (id: string) => ['wheel/' + id + '-av.glb', 'wheel/' + id + '-ar.glb'];
const riderId = (sex: 'male' | 'female', body: V3Body) =>
  (sex === 'male' ? 'homme' : 'femme') + (body === 'skinny' ? '-mince' : body === 'big' && sex === 'male' ? '-fort' : '');
const hairAtlasName = (item: V3Gear) => /^curly/i.test(item.variant) ? 'male02' : item.sex === 'female' ? 'female01' : 'male01';

/** Fichiers d'un article porté : modèle, modèle de la paire, texture et relief (relief féminin s'il existe). */
function gearFiles(item: V3Gear, selection: V3GearSelection, sex?: 'male' | 'female') {
  const color = item.colors[selection.color];
  const query = colorQuery(selection.color, selection.hue);
  const path = 'gear/' + item.id + '/';
  return {
    model: item.model ? path + 'model.glb' + query : undefined,
    pair: item.pair ? path + 'pair.glb' + query : undefined,
    diffuse: color?.diffuse ? path + 'diffuse.png' + query : undefined,
    normal: sex === 'female' && color?.femaleNormal ? path + 'female-normal.png' + query
      : color?.normal ? path + 'normal.png' + query : undefined,
  };
}

/**
 * Articles chargés pour cette tenue et cette silhouette, et pièces retirées (article « None ») : sans chaussures
 * choisies, chaussures de vélo de route (le modèle du corps n'a que des chaussures de course).
 */
function wornItems(items: readonly V3Gear[], kit: Record<string, V3GearSelection>, sex: 'male' | 'female' | undefined) {
  const ownShoes = !!kit.CYCLING_SHOES || !!kit.RUNNING_SHOES;
  const shoes = ownShoes ? undefined : items.find(row => row.variant === DEFAULT_SHOES);
  const bare = new Set<string>();
  const worn = [...Object.values(kit), ...(shoes ? [{ id: shoes.id, color: 0 }] : [])].flatMap(selection => {
    const item = items.find(row => row.id === selection.id);
    if (!item || (item.sex !== 'tous' && item.sex !== sex)) return [];
    if (isBare(item)) { bare.add(item.type); return []; }
    return [{ item, selection }];
  });
  return { worn, bare };
}

/**
 * Ressources V3 d'une sortie (chemins « /__v3/… » tels que la page les demande) : catalogues et animations, puis pour
 * chaque coureur son vélo, ses roues, son corps, son casque, les articles de sa tenue et les planches de cheveux.
 * L'application de bureau les copie sur le disque pour rouler en V3 sans connexion (v3/offline.ts).
 */
export async function v3RidePaths(riders: readonly { equipment: V3Equipment; sex: 'male' | 'female' }[]): Promise<string[]> {
  const [catalog, items] = await Promise.all([getV3Catalog(), getV3Gear()]);
  const paths = new Set<string>(['catalogue', 'gear', 'clips']);
  for (const { equipment, sex } of riders) {
    paths.add(bikePath(equipment));
    const wheel = mountedWheel(equipment, catalog.bikes.find(bike => bike.id === equipment.bike), catalog.wheels ?? []);
    if (wheel) wheelPaths(wheel.id).forEach(path => paths.add(path));
    const id = riderId(sex, resolvedBody(equipment, sex));
    paths.add('rider/' + id + '.glb');
    paths.add('helmet/' + id + '.glb');
    for (const { item, selection } of wornItems(items, equipment.kit ?? {}, sex).worn) {
      for (const path of Object.values(gearFiles(item, selection, sex))) if (path) paths.add(path);
      if (item.type === 'HAIR' && item.model) for (const part of ['diffuse', 'normal']) paths.add('hair/' + hairAtlasName(item) + '/' + part + '.png');
    }
  }
  return [...paths].map(path => '/__v3/' + path);
}

type BikeVisual = Awaited<ReturnType<typeof loadBike>>;
export type RiderVisual = Awaited<ReturnType<typeof loadRider>>;
export type MountedGear = Awaited<ReturnType<typeof loadGearItem>>;
const boneIndex: Record<string, number> = { HEAD: 15, FOOT_LEFT: 6, FOOT_RIGHT: 10, SPINE_1: 2 };

export async function loadGearItem(item: V3Gear, selection: V3GearSelection, sex?: 'male' | 'female') {
  const files = gearFiles(item, selection, sex);
  const texture = sharedTexture;
  const parts = await Promise.allSettled([
    files.model ? model(files.model) : undefined,
    files.pair ? model(files.pair) : undefined,
    files.diffuse ? texture(files.diffuse, true) : undefined,
    files.normal ? texture(files.normal, false) : undefined,
  ] as const);
  const value = <T>(part: PromiseSettledResult<T>) => part.status === 'fulfilled' ? part.value : undefined;
  const left = value(parts[0]);
  if (item.type === 'HAIR' && left) {
    // Coupe convertie sans texture (matériau presque noir) : planche de couleur, décalée sur la case choisie et
    // teintée (applyHairColors). Le matériau est copié pour ce coureur : celui du modèle est partagé par le cache.
    const atlas = await hairAtlas(item).catch(() => undefined);
    if (atlas) left.traverse(node => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) return;
      const material = (mesh.material as MeshStandardMaterial).clone();
      material.map = atlas.map.clone();
      material.normalMap = atlas.normal?.clone() ?? null;
      material.color.set(0xffffff);
      material.needsUpdate = true;
      mesh.material = material;
    });
  }
  // Barbe en modèle : sa texture est décalée par coureur (case de couleur), donc copie propre à ce coureur.
  if (item.type === 'FACIAL_HAIR' && left) materialsOf(left).forEach(ownMaps);
  const chosen = item.colors[selection.color];
  return { item, left, right: value(parts[1]), diffuse: value(parts[2]), normal: value(parts[3]),
    tint: chosen?.swatch ?? '#ffffff',
    incomplete: parts.some(part => part.status === 'rejected') };
}

/** Planche de texture d'une coiffure : bouclée, féminine ou masculine (les modèles convertis n'en ont pas). */
const hairAtlases = new Map<string, Promise<{ map: Texture; normal?: Texture }>>();
function hairAtlas(item: V3Gear): Promise<{ map: Texture; normal?: Texture }> {
  const name = hairAtlasName(item);
  let job = hairAtlases.get(name);
  if (!job) {
    const load = async (part: string, srgb: boolean) => {
      const map = await new TextureLoader().loadAsync(base + 'hair/' + name + '/' + part + '.png');
      map.flipY = false;
      if (srgb) map.colorSpace = SRGBColorSpace;
      return map;
    };
    job = Promise.all([load('diffuse', true), load('normal', false).catch(() => undefined)]).then(([map, normal]) => ({ map, normal }));
    job.catch(() => hairAtlases.delete(name));
    hairAtlases.set(name, job);
  }
  return job;
}

/** Matériaux d'un modèle d'article. */
function materialsOf(node: Object3D | undefined): MeshStandardMaterial[] {
  const list: MeshStandardMaterial[] = [];
  node?.traverse(child => {
    const mesh = child as Mesh;
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) list.push(material as MeshStandardMaterial);
  });
  return list;
}

/** Place chaque planche de cheveux ou de barbe sur la case de couleur choisie. */
/** Case grise claire de la planche : base des couleurs libres (teinte multipliée par la couleur choisie). */
const TINT_CELL = 4;

export function applyHairColors(rider: RiderVisual, kit: MountedGear[], hair = 0, beard = 0, hairTint?: string, beardTint?: string): void {
  const paint = (material: MeshStandardMaterial, index: number, tint?: string) => {
    for (const map of [material.map, material.normalMap]) {
      if (!map) continue;
      const [u, v] = hairCell(tint ? TINT_CELL : index);
      map.offset.set(u, v);
      map.needsUpdate = true;
    }
    // Couleur libre : la case grise est teintée ; sinon couleur neutre (la planche porte la couleur).
    material.color.set(tint ?? 0xffffff);
  };

  for (const gear of kit) {
    if (gear.item.type === 'HAIR') materialsOf(gear.left).forEach(material => paint(material, hair, hairTint));
    if (gear.item.type === 'FACIAL_HAIR') materialsOf(gear.left).forEach(material => paint(material, beard, beardTint));
  }
  // Matériau HAIR du corps : barbes et moustaches intégrées au visage, donc couleur de barbe.
  for (const { material } of rider.originalMaterials) if (/^HAIR$/i.test(material.name)) paint(material, beard, beardTint);
}

export function freeGear(gear: MountedGear): void {
  if (gear.left) free(gear.left);
  if (gear.right) free(gear.right);
  releaseTexture(gear.diffuse);
  releaseTexture(gear.normal);
}

/**
 * Coordonnées de texture de l'écran du compteur (le maillage n'en a pas) : projection à plat sur la face de
 * l'écran, l'axe le plus fin du maillage étant la normale, la largeur sur le plus petit des deux autres axes
 * et la hauteur sur le plus grand. Même règle que le vélo réel (rider/bikes.ts), d'où le même canevas.
 */
function screenUv(mesh: Mesh): void {
  const geometry = mesh.geometry;
  if (geometry.getAttribute('uv')) return;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const position = geometry.getAttribute('position');
  if (!box || !position) return;
  const size = box.getSize(new Vector3()).toArray();
  const order = [0, 1, 2].sort((i, j) => (size[i] as number) - (size[j] as number));
  const [, wi, hi] = order as [number, number, number];
  const min = box.min.toArray();
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const p = [position.getX(i), position.getY(i), position.getZ(i)];
    uv[i * 2] = 1 - ((p[wi] as number) - (min[wi] as number)) / Math.max(size[wi] as number, 1e-6);
    uv[i * 2 + 1] = ((p[hi] as number) - (min[hi] as number)) / Math.max(size[hi] as number, 1e-6);
  }
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
}

async function loadBike(equipment: V3Equipment) {
  const [scene, catalog] = await Promise.all([
    model(bikePath(equipment)),
    getV3Catalog().catch(() => undefined),
  ]);
  // Coloris du cadre : la peinture est teintée, sur une copie du matériau (la scène vient du cache et le
  // matériau est partagé entre les trois niveaux de détail du même vélo).
  const swatch = REAL_V3 ? V3_BIKE_COLORS[equipment.color]?.swatch : undefined;
  const paints: MeshStandardMaterial[] = [];
  if (swatch) {
    const [r, g, b] = paintColor(swatch, equipment.hue ?? 0);
    const copies = new Map<Material, MeshStandardMaterial>();
    scene.traverse(node => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) return;
      const wrap = (material: Material): Material => {
        if (!/^PAINT$/i.test(material.name)) return material;
        let copy = copies.get(material);
        if (!copy) {
          copy = (material as MeshStandardMaterial).clone();
          copy.color.setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
          copies.set(material, copy);
          paints.push(copy);
        }
        return copy;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(wrap) : wrap(mesh.material);
    });
  }
  const levels = scene.children.filter(node => /^LOD[0-2]$/.test(node.name));
  const info = catalog?.bikes.find(bike => bike.id === equipment.bike);
  const wheel = mountedWheel(equipment, info, catalog?.wheels ?? []);
  // Roues indisponibles (conversion en échec) : le vélo garde les siennes.
  if (wheel) await mountWheels(levels, wheel.id).catch((error: unknown) => console.warn('V3 · roues', error));
  const parts = levels.map(level => level.children.flatMap(node => {
    const part = /^(FrontWheel|RearWheel|Crank)(?:_|$)/.exec(node.name)?.[1];
    if (!part) return [];
    const box = new Box3().setFromObject(node);
    return [{ node, part, rest: node.quaternion.clone(), radius: Math.max(0.1, (box.max.y - box.min.y) / 2), bottom: box.min.y }];
  }));
  const wheels = parts[0]?.filter(part => part.part !== 'Crank') ?? [];
  scene.position.y = wheels.length ? -Math.min(...wheels.map(part => part.bottom)) : 0;
  // Compteur du cintre (pièce du modèle du vélo réel) : UV à plat, prêts pour le canevas de l'écran.
  const screens: Mesh[] = [];
  // Compteur entier (boîtier « computer » + écran « computer_screen ») : le réglage du garage le masque en une fois.
  const computer: Mesh[] = [];
  scene.traverse(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    const name = (mesh.material as Material | undefined)?.name ?? '';
    if (name === 'computer' || name === 'computer_screen') computer.push(mesh);
    if (name !== 'computer_screen') return;
    screenUv(mesh);
    screens.push(mesh);
  });
  return { scene, levels, parts, equipment, type: info?.type, screens, computer, paint: paints };
}

/**
 * Roues choisies montées à la place de celles d'origine, sur chaque niveau de détail : même moyeu (origine des nœuds
 * FrontWheel / RearWheel), même nom, donc même rotation et même calage sur le home trainer.
 */
async function mountWheels(levels: Object3D[], id: string): Promise<void> {
  const [av, ar] = wheelPaths(id) as [string, string];
  // Une copie du cache par niveau de détail (géométrie partagée) : `free` du vélo rend chacune.
  const sets = await Promise.all(levels.map(() => Promise.all([model(av), model(ar)])));
  levels.forEach((level, i) => {
    const [front, rear] = sets[i] as [Group, Group];
    for (const [part, source] of [['FrontWheel', front], ['RearWheel', rear]] as const) {
      const original = level.children.find(node => new RegExp('^' + part + '(?:_|$)').test(node.name));
      if (!original) { free(source); continue; }
      const mount = new Group();
      mount.name = part;
      mount.position.copy(original.position);
      mount.quaternion.copy(original.quaternion);
      mount.add(source);
      level.add(mount);
      level.remove(original);
      free(original);
    }
  });
}

/** Roue avant d'une paire (vignette du studio pour les roues sans icône dans le catalogue). */
export async function loadV3DisplayWheel(id: string): Promise<Group> {
  const wheel = await model('wheel/' + id + '-av.glb');
  wheel.traverse(node => { node.castShadow = false; });
  const mount = new Group();
  mount.name = 'v3-wheel-' + id;
  mount.add(wheel);
  return mount;
}

export async function loadV3DisplayBike(id: string, wheels?: string): Promise<Group> {
  const bike = await loadBike({ bike: id, color: 0, wheels });
  const detail = bike.levels[1] ?? bike.levels[0];
  for (const level of bike.levels) level.visible = level === detail;
  bike.scene.traverse(node => { node.castShadow = false; });
  const mount = new Group();
  mount.name = 'v3-wall-' + id;
  bike.scene.rotation.y = -Math.PI / 2;
  mount.add(bike.scene);
  return mount;
}

/** Marge (m) autour du squelette au repos : pied à terre, danseuse, sprint et balancement restent dans la sphère. */
const RIDER_BOUNDS_MARGIN = 1.5;

/**
 * Sphère englobante fixe et large de chaque maillage animé du coureur : le squelette au repos plus une marge, exprimé
 * dans le repère du maillage. Le test hors champ de three (caméra et cascades d'ombre, chacune avec son champ) écarte
 * alors le coureur entier d'un coup ; la sphère déborde largement, un coureur visible n'est donc jamais écarté.
 */
function wideRiderBounds(scene: Object3D, joints: Iterable<Bone>): void {
  scene.updateMatrixWorld(true);
  const box = new Box3();
  const at = new Vector3();
  for (const joint of joints) box.expandByPoint(joint.getWorldPosition(at));
  if (box.isEmpty()) {
    scene.traverse(node => { if ((node as SkinnedMesh).isSkinnedMesh) node.frustumCulled = false; });
    return;
  }
  const world = box.getBoundingSphere(new Sphere());
  world.radius += RIDER_BOUNDS_MARGIN;
  const toLocal = new Matrix4();
  scene.traverse(node => {
    const mesh = node as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    mesh.boundingSphere = world.clone().applyMatrix4(toLocal.copy(mesh.matrixWorld).invert());
    // Repère pour la fusion des pièces (game/riderMerge.ts) : la pièce fusionnée reprend cette sphère.
    mesh.userData.wideBounds = true;
  });
}

export async function loadRider(sex: 'male' | 'female', body: V3Body = 'standard') {
  const id = riderId(sex, body);
  const scene = await model('rider/' + id + '.glb');
  const joints = new Map<number, Bone>();
  const levels: Object3D[] = [];
  const groups: { id: number; node: Object3D }[] = [];
  const materials = new Set<MeshStandardMaterial>();
  // Ouverture du maillot : col à 1,50 m, fermeture descendue jusqu'au sternum (moins bas pour la coureuse).
  const opening: Opening = { ...openingUniforms(), top: 1.5, bottom: sex === 'female' ? 1.37 : 1.32, width: 0.038 };
  const jerseys = new Map<MeshStandardMaterial, MeshStandardNodeMaterial>();
  const jerseySources: JerseySlot[] = [];
  const closing = closingUniforms();
  const kitUniformsValue = kitUniforms();
  // Col fermé jusqu'au vrai col du maillot : sans ça, la peau du cou reste apparente sous le maillage.
  const collarTop = jerseyCollarTop(scene) ?? COLLAR_SKIN_TOP[sex];
  scene.traverse(node => {
    const match = /^os_(\d+)$/.exec(node.name);
    if (match) joints.set(Number(match[1]), node as Bone);
    if (/^LOD\d+$/.test(node.name)) levels.push(node);
    const group = /^LOD\d+_g(\d+)$/.exec(node.name);
    if (group) {
      const id = Number(group[1]);
      node.visible = cycling.has(id);
      groups.push({ id, node });
    }
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    // Maillages animés : écartés hors champ par une sphère large autour du coureur (wideRiderBounds, plus bas) ;
    // sans elle three testerait la sphère de la pose de repos, fausse dès que le coureur bouge.
    mesh.frustumCulled = (mesh as SkinnedMesh).isSkinnedMesh === true;
    // Maillot : matériau à ouverture dessinée (voir openableJersey), un par matériau d'origine.
    if (!Array.isArray(mesh.material) && /^CyclistKIT$/i.test(mesh.material.name)) {
      const source = mesh.material as MeshStandardMaterial;
      let slot = jerseySources.find(entry => entry.source === source);
      if (!slot) {
        const material = openableJersey(source, opening, closing, kitUniformsValue);
        jerseySources.push(slot = { source, meshes: [], material });
        jerseys.set(source, material);
      }
      slot.meshes.push(mesh);
      mesh.material = slot.material;
    } else if (!Array.isArray(mesh.material) && /^FLESH/i.test(mesh.material.name)) {
      // Peau de la gorge et du cou seulement : le matériau à col fermé dessine le col comblé (closableSkin).
      // Le visage et le corps gardent leur peau tels quels.
      const group = /^LOD\d+_g(\d+)$/.exec(mesh.name) ?? /^LOD\d+_g(\d+)$/.exec(mesh.parent?.name ?? '');
      if (group && CLOSE_SKIN_GROUPS.has(Number(group[1]))) {
        const source = mesh.material as MeshStandardMaterial;
        let skin = jerseys.get(source);
        if (!skin) jerseys.set(source, skin = closableSkin(source, closing, collarTop));
        mesh.material = skin;
      }
    }
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if ((material as MeshStandardMaterial).isMeshStandardMaterial) materials.add(material as MeshStandardMaterial);
    }
  });
  jerseys.forEach((_, source) => source.dispose());
  // Barbes et moustaches intégrées (matériau HAIR) : texture décalée par coureur, donc copie propre à ce coureur.
  for (const material of materials) if (/^HAIR$/i.test(material.name)) ownMaps(material);
  wideRiderBounds(scene, joints.values());
  const rest = [...joints.values()].map(node => ({ node, position: node.position.clone(), rotation: node.quaternion.clone() }));
  const head = joints.get(15);
  if (!head) { free(scene); throw new Error('Squelette V3 incomplet.'); }
  const worldBasis = scene.getWorldQuaternion(new Quaternion());
  const shoeBasis = new Map<Bone, Quaternion>();
  // Les chaussures GDE sont orientées dans le repère neutre de l’avatar, avec leur origine à la cheville.
  // Les deux os ont des repères différents. Le changement de base précède la rotation de l’animation.
  for (const id of [boneIndex.FOOT_LEFT!, boneIndex.FOOT_RIGHT!]) {
    const ankle = joints.get(id);
    if (ankle) shoeBasis.set(ankle, ankle.getWorldQuaternion(new Quaternion()).invert().multiply(worldBasis));
  }
  const helmet = await model('helmet/' + id + '.glb').catch(() => null);
  if (helmet) {
    // Monde Réel : casque de base blanc uni, sans marque (le casque livré pour l'homme est noir).
    if (REAL_V3) whiteHelmet(helmet);
    head.add(helmet);
  }
  const originalMaterials = [...materials].map(material => ({ material, map: material.map, normal: material.normalMap, color: material.color.clone() }));
  return {
    scene, joints, rest, levels, head, helmet, groups, originalMaterials, sex, body, shoeBasis, opening, closing,
    kit: kitUniformsValue, jerseys: jerseySources,
    // Coupe demandée (manches, poches, ouverture) : restoreRider remet les pièces du modèle, il la réapplique.
    worn: { zip: 0, pockets: 0, open: false },
  };
}

/**
 * Hauteur, dans le repère local du casque, qui sépare la coque du berceau. Les deux casques livrés n'ont
 * qu'UN matériau pour tout : la coque occupe le haut et un vide net se trouve vers -0,065 (le berceau et
 * les sangles descendent jusqu'à -0,149, soit au niveau du cou).
 */
const HELMET_SHELL_Y = -0.065;

/**
 * Casque de base du monde Réel : coque blanche, berceau et sangles sombres, sans marque. Le casque livré
 * pour l'homme porte un matériau sombre (carbone|GiroSyntheDif, baseColor 0.04), celui de la coureuse est
 * blanc — mais tous deux n'ont qu'un seul matériau, et passer le maillage entier en blanc faisait une
 * collerette blanche autour du cou. La couleur est donc choisie par la hauteur locale du sommet.
 */
function whiteHelmet(helmet: Object3D): void {
  const shell = uniform(new Color(0xf2f2f2));
  const frame = uniform(new Color(0x0a0a0c));
  helmet.traverse(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    const source = mesh.material as MeshStandardMaterial | undefined;
    const material = new MeshStandardNodeMaterial();
    material.name = 'helmet';
    material.roughness = 0.45;
    material.metalness = 0;
    material.side = source?.side ?? FrontSide;
    // Coque au-dessus de la ligne, berceau en dessous : step(seuil, y) vaut 1 dans la coque.
    material.colorNode = mix(frame, shell, step(float(HELMET_SHELL_Y), positionGeometry.y));
    mesh.material = material;
  });
}

function materialsFor(item: V3Gear): RegExp | undefined {
  switch (item.type) {
    case 'HEAD_TYPE': return /^FLESH/i;
    case 'CYCLING_JERSEY': return /^CyclistKIT$/i;
    case 'SOCKS': return /^SockKIT$/i;
    case 'GLOVES': return /^GloveKIT$/i;
    default: return undefined;
  }
}

export function restoreRider(rider: RiderVisual): void {
  const shirt = rider.originalMaterials.find(({ material }) => /^CyclistKIT$/i.test(material.name));
  if (shirt) rider.kit.color.value.copy(shirt.color);
  refreshJersey(rider);
  for (const { material, map, normal, color } of rider.originalMaterials) {
    material.map = map;
    material.normalMap = normal;
    material.color.copy(color);
    material.needsUpdate = true;
  }
  for (const { id, node } of rider.groups) node.visible = cycling.has(id);
  // Pièces du modèle remises : la coupe demandée (manches longues, poches) est réappliquée après.
  showZip(rider, rider.worn.zip, rider.worn.pockets, rider.worn.open);
}

/**
 * Une coiffure contient trois géométries : cheveux libres, variante bandeau ou visière, version tassée.
 * Le couvre-chef choisit (hairGeomOverride 1, 2 ou 3) ; sous un casque (sans valeur), la version tassée.
 * Sans couvre-chef, cheveux libres. Une seule géométrie visible à la fois.
 */
export function showHairGeometry(hair: Object3D | undefined, headgear: 'none' | 'helmet' | number): void {
  if (!hair) return;
  const parts: Object3D[] = [];
  hair.traverse(node => { if ((node as Mesh).isMesh) parts.push(node); });
  if (parts.length < 3) return;
  const index = headgear === 'none' ? 0 : headgear === 'helmet' ? 2 : Math.min(2, Math.max(0, headgear - 1));
  parts.forEach((part, i) => { part.visible = i === index; });
}

/**
 * Pièces de peau à combler quand le col est fermé : la gorge et le cou de chaque origine (la tête n'en fait
 * pas partie — sans cette liste, le comblement peignait aussi le visage à la couleur du maillot).
 */
const CLOSE_SKIN_GROUPS = new Set([2, 21, 3, 40, 31, 18, 33, 34, 37, 38]);
/** Maillages de la tête par origine (visage, cou, troisième pièce) : caucasienne, asiatique, africaine. */
const HEAD_SETS: Record<number, number[]> = { 1: [1, 31, 18], 32: [32, 33, 34], 36: [36, 37, 38] };
/**
 * Matière de peau de chaque teint. Le corps n'a qu'une peau (matériau FLESH, celle des bras et des jambes) :
 * choisir un teint ne changeait donc que la tête, et le cou tranchait sur des bras restés clairs. La peau du
 * corps prend maintenant la texture du teint choisi — même disposition d'atlas, seule la carnation change.
 */
const TONE_MATERIAL: Record<number, string> = { 1: 'FLESH', 32: 'FLESHASIAN', 36: 'FLESHAFRICAN' };

export function attachKit(rider: RiderVisual, kit: MountedGear[]): void {
  const worn = new Map(kit.map(gear => [gear.item.type, gear]));
  function showGroup(ids: number[], shown: boolean) {
    for (const { id, node } of rider.groups) if (ids.includes(id)) node.visible = shown;
  }
  const head = worn.get('HEAD_TYPE')?.item.group;
  if (head !== undefined && head !== null) {
    // Une tête = visage, cou et troisième pièce de la même origine ; sans cette pièce (coureuse), la pièce commune 18.
    const set = HEAD_SETS[head] ?? [head];
    const present = new Set(rider.groups.map(group => group.id));
    showGroup(Object.values(HEAD_SETS).flat(), false);
    showGroup(set.map(id => (present.has(id) ? id : 18)), true);
  }
  // Teint de peau : les groupes de la tête changent (ci-dessus), mais la peau du corps est une seule
  // matière (FLESH) — on lui donne la texture du teint choisi pour que bras, jambes et cou suivent.
  const tone = head === undefined || head === null ? undefined : TONE_MATERIAL[head];
  if (tone && tone !== 'FLESH') {
    const source = rider.originalMaterials.find(entry => entry.material.name === tone);
    if (source) for (const entry of rider.originalMaterials) {
      if (!/^FLESH$/i.test(entry.material.name)) continue;
      entry.material.map = source.map;
      entry.material.normalMap = source.normal;
      entry.material.needsUpdate = true;
    }
  } else if (tone === 'FLESH') {
    // Retour au teint d'origine : on rend à chaque peau sa propre texture (restoreRider l'a déjà fait, mais
    // un teint précédent a pu la remplacer).
    for (const entry of rider.originalMaterials) {
      if (!/^FLESH$/i.test(entry.material.name)) continue;
      entry.material.map = entry.map;
      entry.material.normalMap = entry.normal;
      entry.material.needsUpdate = true;
    }
  }
  if (worn.get('CYCLING_SHOES')?.left && worn.get('CYCLING_SHOES')?.right) showGroup([14, 19, 20], false);
  // Barbe choisie (« sans barbe » compris) : les barbes intégrées au visage sont masquées, sauf celle choisie.
  if (worn.has('FACIAL_HAIR')) {
    showGroup(BUILT_IN_BEARDS, false);
    const builtIn = worn.get('FACIAL_HAIR')?.item.group;
    if (builtIn !== undefined && builtIn !== null && BUILT_IN_BEARDS.includes(builtIn)) showGroup([builtIn], true);
  }
  for (const { item, left, right, diffuse, normal, tint } of kit) {
    if (item.type === 'CYCLING_SHOES' && (!left || !right)) continue;
    const matcher = materialsFor(item);
    if (matcher && (diffuse || normal)) for (const { material } of rider.originalMaterials) {
      if (!matcher.test(material.name)) continue;
      // Coloris générique : la texture est neutre et la teinte vient du matériau (le col fermé, lui, se
      // mesure sur la texture puis se multiplie par cette couleur : il suit donc le coloris).
      if (diffuse) {
        material.map = diffuse;
        material.color.set(tint);
        // Coloris du maillot porté, retenu pour le maillot à manches longues du style Réel (aplat).
        if (item.type === 'CYCLING_JERSEY') rider.kit.color.value.set(tint);
      }
      if (normal) material.normalMap = normal;
      material.needsUpdate = true;
    }
    // Maillot dessiné (col, ouverture) : matériau reconstruit avec la texture de l'article.
    if (item.type === 'CYCLING_JERSEY' && diffuse) refreshJersey(rider, diffuse, new Color(tint));
    // Pièces à modèle (chaussures, lunettes) : la teinte va sur le matériau du modèle. Le matériau est
    // copié — il vient du cache, partagé par tous les coureurs qui portent la pièce.
    if (diffuse === undefined && tint !== '#ffffff') for (const root of [left, right]) root?.traverse(node => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) return;
      const source = mesh.material as MeshStandardMaterial;
      if (source.userData.v3Tint === tint) return;
      const material = source.clone();
      material.color.set(tint);
      material.userData.v3Tint = tint;
      mesh.material = material;
    });
    for (const [mesh, bone, offset, rotation] of [
      [left, item.bone, item.offset, item.rotation], [right, item.pairBone, item.pairOffset, item.pairRotation],
    ] as const) {
      const joint = bone ? rider.joints.get(boneIndex[bone] ?? Number(bone.replace(/^os_/, ''))) : undefined;
      if (!mesh || !joint) continue;
      if (offset) mesh.position.fromArray(offset).multiplyScalar(0.01);
      if (rotation) mesh.rotation.set(rotation[0] * Math.PI / 180, rotation[1] * Math.PI / 180, rotation[2] * Math.PI / 180);
      const basis = item.type === 'CYCLING_SHOES' ? rider.shoeBasis.get(joint) : undefined;
      if (basis) mesh.quaternion.premultiply(basis);
      joint.add(mesh);
    }
  }
}

/** Pièce à faire pulser sur le coureur (récompense venue de la page Progression, clic sur la vue du garage). */
export type V3Glow = { kind: 'bike'; id: string } | { kind: 'wheel'; id: string } | { kind: 'gear'; item: V3Gear }
  /** Emplacement porté, quel que soit l'article (gants ou maillot d'origine du corps compris). */
  | { kind: 'slot'; type: string }
  /** Objet de la scène du garage hors coureur et vélo (home trainer). */
  | { kind: 'object'; root: Object3D };
/** Pièce cliquée sur la vue du garage : le vélo, ses roues, ou un emplacement de la tenue ou du personnage. */
export type V3Part = { kind: 'bike' } | { kind: 'wheel' } | { kind: 'trainer' } | { kind: 'slot'; type: string };
/** Matériaux du corps et emplacement qu'ils habillent. */
const PART_OF_MATERIAL: Array<[RegExp, string]> = [
  [/^CyclistKIT$/i, 'CYCLING_JERSEY'], [/^SockKIT$/i, 'SOCKS'], [/^GloveKIT$/i, 'GLOVES'], [/^HAIR$/i, 'HAIR'], [/^FLESH/i, 'HEAD_TYPE'],
];
const GLOW_COLOR = new Color(0xffd23f);
/** Un seul flash : montée puis retombée, en moins d'une seconde. */
const GLOW_PERIOD = 0.65;      // cadence des clignotements de la Bêta (atelierPanel.blink : 650 ms)
const GLOW_PULSES = 4;         // nombre de pulsations : la pièce clignote, elle ne s'allume pas une fois
const GLOW_SECONDS = GLOW_PERIOD * GLOW_PULSES;
/** Délai avant la première pulsation : la caméra du garage a fini d'arriver sur le coureur. */
const GLOW_DELAY_MS = 1400;
/** Matériau du corps habillé par chaque emplacement (pièces portées sans modèle à part). */
const SLOT_MATERIAL: Record<string, RegExp> = { CYCLING_JERSEY: /^CyclistKIT$/i, SOCKS: /^SockKIT$/i, GLOVES: /^GloveKIT$/i, HEAD_TYPE: /^FLESH/i };

export class V3Visual {
  private readonly group = new Group();
  /** Pulsation jaune d'une pièce : attendue (chargement en cours), puis un seul flash, et matériaux rendus tels quels. */
  private glow?: { target: V3Glow; asked: number; delay: number; start: number; materials: Array<{ material: MeshStandardMaterial; emissive: Color; intensity: number; map: Texture | null }> };
  private bike?: BikeVisual;
  private rider?: RiderVisual;
  private equipment?: V3Equipment;
  private sex?: 'male' | 'female';
  private body?: V3Body;
  private clips: V3Clip[] = [];
  private clip?: V3Clip;
  private turns = 0;
  private distance = 0;
  private bikeRequest = 0;
  private riderRequest = 0;
  /** Prochain instant où retenter un corps dont le chargement a échoué (évite une tempête de requêtes). */
  private riderRetryAt = 0;
  private kitRequest = 0;
  private kitKey = '';
  /** Corps rechargé mais tenue pas encore appliquée : il porte encore la tenue d'origine du modèle (Zwift). */
  private dressed = true;
  private kit: MountedGear[] = [];
  /** Article et coloris montés, par emplacement : une pièce inchangée est gardée telle quelle. */
  private pieceKeys = new Map<string, string>();
  private ready = false;
  /** Balancement du vélo (garage) : part de danseuse et de pédalage, lissées ; pieds du coureur repérés. */
  private stance = 0;
  private pedalled = 0;
  /** Chargements en cours (vélo, coureur, tenue) : le film d'accueil attend qu'il n'y en ait plus. */
  private loading = 0;
  /** Écran du compteur du cintre (créé à la première donnée : seuls les coureurs du joueur en ont un). */
  private screen?: ComputerScreen;

  /**
   * Données du compteur du cintre (coureur du joueur) : au premier appel, l'écran du vélo reçoit le canevas
   * du compteur en couleur et en émission ; ensuite il est simplement redessiné (4 fois par seconde au plus).
   */
  /** Affiche ou masque le compteur du cintre (boîtier et écran) : réglage du garage. */
  setComputerVisible(on: boolean): void {
    for (const mesh of this.bike?.computer ?? []) mesh.visible = on;
  }

  setComputer(d: ComputerData): void {
    const screens = this.bike?.screens;
    if (!screens?.length) return;
    this.screen ??= new ComputerScreen();
    // Copie du matériau par vélo : le modèle est en cache, un écran partagé afficherait les données du
    // joueur sur les vélos de tous les autres coureurs. Le contrôle porte sur la texture, pas sur la
    // création de l'écran : le vélo est rechargé quand la tenue ou la couleur change, et ses écrans
    // reviennent alors au matériau d'origine (éteint).
    for (const mesh of screens) {
      const current = mesh.material as MeshStandardMaterial;
      if (current.map === this.screen.texture) continue;
      const material = current.clone();
      material.map = this.screen.texture;
      material.emissiveMap = this.screen.texture;
      material.color.set(0xffffff);
      material.emissive.set(0xffffff);
      material.emissiveIntensity = 1;
      mesh.material = material;
    }
    this.screen.set(d);
  }

  /** Vélo, coureur, clips et tenue chargés (rien en attente). */
  get settled(): boolean {
    return this.ready && !!this.bike && !!this.rider && this.loading === 0;
  }
  /** Mis en posture par `update` depuis le dernier chargement (voir `posed`). */
  private posedOk = false;

  /**
   * Coureur complet (vélo, coureur, tenue) ET mis en posture depuis son dernier chargement : il peut être figé en
   * version légère (riderLight.ts). Sans cela, un cycliste lointain était figé dès l'arrivée de son modèle, debout
   * bras en croix, parfois sans vélo, et restait ainsi tant qu'il était à plus de 60 m de la caméra (caméra TV).
   */
  get posed(): boolean {
    return this.posedOk && this.settled && this.group.visible;
  }

  private startLoading(): void {
    this.loading++;
    this.posedOk = false;
  }
  private feet?: { rider: RiderVisual; right: Bone; left: Bone };

  /**
   * Montre le groupe le temps d'une action (compilation hors écran des shaders) : `compileAsync` suit le
   * parcours de rendu, il ignore un objet invisible — un coureur jamais affiché ne serait donc jamais compilé.
   */
  withVisible<T>(run: () => T): T {
    const was = this.group.visible;
    this.group.visible = true;
    try {
      return run();
    } finally {
      this.group.visible = was;
    }
  }

  /**
   * Même chose pour une action asynchrone (compilation puis image de la scène) : le groupe reste visible
   * jusqu'à la fin, pour que ses textures soient téléversées elles aussi.
   */
  async withVisibleAsync<T>(run: () => Promise<T>): Promise<T> {
    const was = this.group.visible;
    this.group.visible = true;
    try {
      return await run();
    } finally {
      this.group.visible = was;
    }
  }

  /**
   * Ne garde visible que le niveau de détail courant (LOD0) : le garage n'en dessine qu'un, et compiler les
   * deux autres — corps, tenue et vélo compris — allongeait la préparation pour des pipelines jamais utilisés.
   * La première `update` rétablit le niveau voulu.
   */
  onlyCurrentLevel(): void {
    this.bike?.levels.forEach((node, i) => { node.visible = i === 0; });
    for (const node of this.rider?.levels ?? []) node.visible = node.name === 'LOD0';
  }

  activeEquipment(): V3Equipment | undefined {
    return this.group.visible ? this.bike?.equipment : undefined;
  }

  constructor(private readonly mount: V3Mount, private readonly redraw = () => {}, private readonly report = (error: unknown) => console.warn(error), private readonly riderOnly = false) {
    // Repère de mise au point : la console du navigateur en développement (outils/perf y lisent le coureur monté).
    if (import.meta.env.DEV) {
      const store = globalThis as { __arV3?: V3Visual[] };
      (store.__arV3 ??= []).push(this);
    }
    this.group.rotation.y = -Math.PI / 2;
    // Masqué jusqu'à la première mise à jour complète (`update`) : un modèle tout juste chargé est en pose de repos.
    this.group.visible = false;
    this.mount.parent.add(this.group);
    void getV3Clips().then(clips => { this.clips = clips; this.ready = true; this.redraw(); }).catch(this.report);
  }

  /**
   * Teinte seule (curseur « couleur principale » du garage) : la peinture du vélo est re-teintée en place, sans
   * recharger son modèle — c'est le matériau PAINT copié au chargement qui porte la couleur.
   */
  private repaint(): void {
    const bike = this.bike;
    const choice = REAL_V3 ? V3_BIKE_COLORS[this.equipment?.color ?? 0] : undefined;
    if (!bike?.paint.length || !choice?.swatch) return;
    const [r, g, b] = paintColor(choice.swatch, this.equipment?.hue ?? 0);
    for (const material of bike.paint) material.color.setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
    this.redraw();
  }

  set(look: AvatarLook, equipment = readV3Equipment()): void {
    // Style Réel : tenue de base (tête, cheveux, lunettes, chaussures, chaussettes, maillot) injectée.
    if (REAL_V3) equipment = withRealBaseKit(equipment, equipment.sex ?? lookSex(look));
    const previous = this.equipment;
    this.equipment = equipment;
    // Compteur : réglage indépendant du modèle, appliqué sans recharger le vélo.
    this.setComputerVisible(equipment.computer !== false);
    const sameModel = equipment.bike === previous?.bike && equipment.color === previous.color
      && equipment.wheels === previous.wheels;
    if (sameModel && equipment.hue !== previous?.hue) {
      // Curseur de teinte : seule la peinture change, le vélo n'est pas rechargé.
      this.repaint();
    }
    if (!sameModel) {
      const request = ++this.bikeRequest;
      this.startLoading();
      void loadBike(equipment).then(bike => {
        if (request !== this.bikeRequest) { free(bike.scene); return; }
        if (this.bike) free(this.bike.scene);
        this.bike = bike;
        // Réel en refonte : le vélo V3 ne sert que de repère de positionnement (roues, pédalier) ; on garde le vrai vélo.
        bike.scene.visible = true;
        this.setComputerVisible(equipment.computer !== false);
        this.group.add(bike.scene);
        this.redraw();
      }).catch(error => {
        if (request !== this.bikeRequest) return;
        // Le vélo demandé n'a pas pu être chargé (fichier absent, service qui refuse) : on retombe sur le vélo
        // de base, sinon le garage restait sans vélo ET sans coureur (le rendu n'était pas relancé).
        if (equipment.bike !== defaultBike) {
          console.warn('[V3] vélo', equipment.bike, 'indisponible, repli sur', defaultBike, error);
          this.set(look, { ...equipment, bike: defaultBike, color: 0, hue: undefined });
          return;
        }
        this.report(error);
      }).finally(() => { this.loading--; });
    }
    const sex = equipment.sex ?? lookSex(look);
    const body = resolvedBody(equipment, sex);
    if ((sex !== this.sex || body !== this.body) && performance.now() >= this.riderRetryAt) {
      this.sex = sex;
      this.body = body;
      if (import.meta.env.DEV) console.info('[V3] chargement du corps', sex, body);
      const request = ++this.riderRequest;
      this.startLoading();
      void loadRider(sex, body).then(rider => {
        if (request !== this.riderRequest) { free(rider.scene); return; }
        if (this.rider) {
          this.clearKit(this.rider);
          free(this.rider.scene);
        }
        this.rider = rider;
        this.clip = undefined;
        // La tenue s'applique juste après : d'ici là, le corps porterait le maillot d'origine du modèle.
        this.dressed = false;
        rider.scene.visible = false;
        this.group.add(rider.scene);
        this.applyKit();
        this.redraw();
      }).catch(error => {
        if (request !== this.riderRequest) return;
        // Échec du chargement : on oublie la silhouette demandée. Sinon `set` la croirait déjà chargée et ne
        // réessaierait plus jamais — changer de sexe restait alors sans effet jusqu'au rechargement de la page.
        this.sex = undefined;
        this.body = undefined;
        this.riderRetryAt = performance.now() + 3000;
        this.report(error);
      }).finally(() => { this.loading--; });
    }
    if (this.rider?.sex === sex && this.rider.body === body) {
      this.applyKit();
      this.applyHairColors();
      showZip(this.rider, equipment.zip, equipment.pockets, equipment.open);
      this.redraw();
    }
  }

  /**
   * Attend que le corps, la tenue et le vélo soient arrivés (au plus `timeoutMs`) : la préparation de
   * l'atelier s'en sert pour que la première ouverture du garage n'ait plus rien à charger.
   */
  async whenSettled(timeoutMs = 8000): Promise<boolean> {
    const until = performance.now() + timeoutMs;
    while (!this.settled && performance.now() < until) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return this.settled;
  }

  /** Coureur monté (mise au point : textures et uniformes du maillot). */
  get debugRider(): RiderVisual | undefined {
    return this.rider;
  }

  /** Racine montée (mise au point : visibilité de l'instance dans la scène). */
  get debugGroup(): Object3D {
    return this.group;
  }

  /** Silhouette effective du coureur (choisie, sinon celle du profil). */
  riderSex(): 'male' | 'female' | undefined {
    return this.sex;
  }

  /** Couleurs des cheveux (coiffure portée ou intégrée) et de la barbe : case de la planche de textures. */
  private applyHairColors(): void {
    const rider = this.rider;
    if (!rider) return;
    applyHairColors(rider, this.kit, this.equipment?.hairColor, this.equipment?.beardColor, this.equipment?.hairTint, this.equipment?.beardTint);
    this.redraw();
  }

  private clearKit(rider: RiderVisual): void {
    ++this.kitRequest;
    this.kitKey = '';
    this.pieceKeys.clear();
    if (this.kit.length) restoreRider(rider);
    this.kit.forEach(freeGear);
    this.kit = [];
  }

  /** Casque retiré (article « None ») : ni casque d'origine ni couvre-chef. */
  private bareHead = false;

  private applyKit(): void {
    const rider = this.rider;
    if (!rider) return;
    const kit = this.equipment?.kit ?? {};
    const sockHeight = this.equipment?.sockHeight;
    const key = JSON.stringify(kit) + (sockHeight ?? '');
    if (this.kitKey === key) return;
    this.kitKey = key;
    const request = ++this.kitRequest;
    this.startLoading();
    // Pièces retirées (article « None ») : rien à charger, la pièce du corps est cachée.
    const bare = new Set<string>();
    const loaded = getV3Gear().then(items => {
      const kept = wornItems(items, kit, this.sex);
      kept.bare.forEach(type => bare.add(type));
      // Pièce portée, inchangée (même article, même coloris) : gardée telle quelle. Changer de maillot
      // rechargeait sinon chaussettes, chaussures, gants, lunettes et casque — plusieurs secondes pour rien.
      const wearing = new Map(this.kit.map(gear => [gear.item.type, gear]));
      const keys = new Map<string, string>();
      return Promise.all(kept.worn.map(({ item, selection }) => {
        const key = item.id + ':' + (selection.color ?? 0);
        keys.set(item.type, key);
        const same = wearing.get(item.type);
        return same && this.pieceKeys.get(item.type) === key ? same : loadGearItem(item, selection, this.sex);
      })).then(next => ({ next, keys }));
    });
    void loaded.then(({ next, keys }) => {
      if (request !== this.kitRequest) {
        // Demande dépassée : seules les pièces venues d'être chargées sont libérées (celles reprises au
        // coureur lui appartiennent encore).
        next.forEach(gear => { if (!this.kit.includes(gear)) freeGear(gear); });
        return;
      }
      restoreRider(rider);
      // Seules les pièces remplacées sont libérées.
      const worn = new Set(next);
      for (const gear of this.kit) if (!worn.has(gear)) freeGear(gear);
      this.kit = next;
      this.pieceKeys = keys;
      attachKit(rider, next);
      showSockHeight(rider, sockHeight);
      showZip(rider, this.equipment?.zip, this.equipment?.pockets, this.equipment?.open);
      // Mains et chevilles nues : la peau du corps (groupe 15) est dessous.
      for (const { id, node } of rider.groups) {
        if ((bare.has('GLOVES') && id === 13) || (bare.has('SOCKS') && Object.values(SOCK_GROUPS).includes(id))) node.visible = false;
      }
      this.bareHead = bare.has('HEAD_GEAR');
      this.applyHairColors();
      this.dressed = true;
      rider.scene.visible = true;
      this.redraw();
      const missing = next.filter(item => item.incomplete).map(item => item.item.name);
      if (missing.length) this.report(new Error('Ressources manquantes · ' + missing.join(', ')));
    }).catch(error => {
      // Tenue impossible à charger : mieux vaut montrer le corps tel quel que rien du tout.
      this.dressed = true;
      rider.scene.visible = true;
      if (request === this.kitRequest) this.report(error);
    }).finally(() => { this.loading--; });
  }

  /**
   * Phase de sortie : arrêt pied à terre, départ (clip-in), en selle, arrivée (clip-out). Au départ d'un parcours,
   * le coureur attend pied à terre le premier coup de pédale.
   */
  private phase: 'idle' | 'clipIn' | 'ride' | 'clipOut' = 'idle';
  private phaseT = 0;
  private dropsOn = false;
  private tuckOn = false;

  private enter(phase: 'idle' | 'clipIn' | 'ride' | 'clipOut'): void {
    this.phase = phase;
    this.phaseT = 0;
  }

  /**
   * Posture en selle selon l'allure et l'effort, aux seuils de l'avatar du jeu (poseThresholds.ts) : cocottes, bas du
   * cintre vite ou fort, super-aéro en roue libre rapide (descente), danseuse, sprint en danseuse à forte puissance.
   * Le type de vélo choisit ensuite la variante (clipForBike).
   */
  private ridingClip(pose: RiderPose, speed: number, cadence: number, effort: number, type: string | undefined): string {
    if (pose === 'standing') return effort > 1.5 ? 'cyclistSprint' : 'cyclistStandingHoods';
    const coasting = pose === 'coasting' || cadence < 5;
    this.tuckOn = coasting && (speed > AERO_COAST_FULL || (this.tuckOn && speed > AERO_SPEED));
    if (this.tuckOn && (type === 'route' || type === 'chrono' || type === 'gravel')) return 'cyclistSuperAero';
    // Bas du cintre seulement vite (45 km/h, retour sous 41), comme l'avatar du jeu : à allure basse, haut du cintre,
    // même en forçant (l'effort fort ne compte qu'au-delà de 45 km/h).
    this.dropsOn = speed > AERO_SPEED || (this.dropsOn && speed > AERO_SPEED_OUT) || (speed > AERO_SPEED_OUT && effort > HARD_EFFORT);
    return this.dropsOn ? 'cyclistSeatedDrops' : 'cyclistSeatedHoods';
  }

  /**
   * Pieds du coureur : les deux os les plus bas de la pose en cours (pieds sur les pédales), un de chaque côté du vélo
   * (côté droit = avant × haut).
   * Les os du coureur V3 ne sont que numérotés.
   */
  private findFeet(rider: RiderVisual, ahead: Vector3): { rider: RiderVisual; right: Bone; left: Bone } | undefined {
    if (this.feet?.rider === rider) return this.feet;
    rider.scene.updateMatrixWorld(true);
    const side = new Vector3().crossVectors(ahead, up);
    const bones = [...rider.joints.values()].map(bone => {
      const at = rider.scene.worldToLocal(bone.getWorldPosition(new Vector3()));
      return { bone, y: at.y, side: at.dot(side) };
    }).sort((a, b) => a.y - b.y);
    const right = bones.find(bone => bone.side > 0.03);
    const left = bones.find(bone => bone.side < -0.03);
    this.feet = right && left ? { rider, right: right.bone, left: left.bone } : undefined;
    return this.feet;
  }

  /** Groupe V3 droit, sans balancement. */
  private steady(): void {
    this.group.quaternion.copy(facing);
    this.group.position.set(0, 0, 0);
  }

  /**
   * Balancement du vélo et du coureur, d'un bloc. Les clips de danseuse et de sprint font osciller tout le coureur
   * par l'os racine (os_0) : le vélo suit le mouvement. L'écart à sa pose moyenne est retiré de l'os racine et appliqué au
   * groupe (vélo + coureur), les mains restent donc sur le cintre et les pieds sur les pédales.
   * Au garage (« Pédaler »), s'y ajoute en selle un léger balancement (≈ 1°, un peu plus en forçant, comme l'avatar du
   * jeu), à l'opposé de la jambe qui appuie (phase tirée des pieds du coureur).
   * Charnière : au sol, la ligne des deux contacts des pneus ; sur un home trainer, la ligne de l'axe arrière (serré) au
   * contact du pneu avant (calé) : rien ne décroche.
   */
  private sway(dt: number, cadence: number, effort: number, clip: string, steady: boolean, extra: boolean, trainer: boolean): void {
    const { bike, rider } = this;
    const front = bike?.parts[0]?.find(part => part.part === 'FrontWheel');
    const rear = bike?.parts[0]?.find(part => part.part === 'RearWheel');
    if (!bike || !rider || !front || !rear) { this.steady(); return; }
    pivot.copy(rear.node.position).add(bike.scene.position);
    if (!trainer) pivot.y -= rear.radius;
    hinge.copy(front.node.position).add(bike.scene.position);
    hinge.y -= front.radius;
    forward.subVectors(hinge, pivot);
    if (forward.lengthSq() < 1e-6) { this.steady(); return; }
    forward.normalize();
    // Oscillation de l'os racine (écart à sa pose de repos), exprimée dans le repère du groupe, puis os remis au repos.
    swing.identity();
    const root = rider.joints.get(0);
    const neutral = this.clip && rootNeutral(this.clip);
    if (root && neutral) {
      swing.copy(root.quaternion).multiply(inverse.copy(neutral).invert());
      root.quaternion.copy(neutral);
      if (root.parent) {
        this.group.updateMatrixWorld(true);
        root.parent.getWorldQuaternion(frame).premultiply(this.group.getWorldQuaternion(inverse).invert());
        swing.premultiply(frame).multiply(frame.invert());
      }
      // Amplitude réglable de l'oscillation des clips (voir sway.ts).
      if (V3_SWAY !== 1) swing.copy(swayRest.identity().slerp(swing, V3_SWAY));
    }
    let angle = 0;
    if (extra) {
      const flat = hinge.copy(forward).setY(0).normalize();
      const feet = this.findFeet(rider, flat);
      const k = 1 - Math.exp(-dt * 4);
      this.stance += ((/standing|sprint/i.test(clip) ? 1 : 0) - this.stance) * k;
      this.pedalled += ((steady && cadence >= 5 && !/superaero/i.test(clip) ? 1 : 0) - this.pedalled) * k;
      if (feet && this.pedalled > 0.001) {
        rider.scene.updateMatrixWorld(true);
        rider.scene.worldToLocal(feet.right.getWorldPosition(footRight));
        rider.scene.worldToLocal(feet.left.getWorldPosition(footLeft));
        const push = Math.max(-1, Math.min(1, footRight.sub(footLeft).dot(flat) / 0.3));
        const seated = 0.014 + 0.01 * Math.max(0, Math.min(0.6, effort - 0.6));
        // En danseuse et en sprint, le clip donne déjà l'oscillation.
        angle = -push * seated * (1 - this.stance) * this.pedalled;
      }
    }
    // Rotation autour de la charnière : la position compense pour que son point d'appui ne bouge pas.
    this.group.quaternion.copy(facing).multiply(swing).multiply(roll.setFromAxisAngle(forward, angle));
    pivotTurned.copy(pivot).applyQuaternion(this.group.quaternion);
    this.group.position.copy(pivot).applyQuaternion(facing).sub(pivotTurned);
  }

  /**
   * La pièce clignote en jaune sur le coureur (ou le vélo) quelques secondes, dès qu'elle est chargée
   * (quatre pulsations de 650 ms, la cadence de la Bêta). Arrivée depuis la
   * page Progression : `delayed`, la caméra du garage finit d'abord d'arriver ; clic sur la vue : tout de suite.
   */
  highlight(target: V3Glow, delayed = false): void {
    this.endGlow();
    this.glow = { target, asked: performance.now(), delay: delayed ? GLOW_DELAY_MS : 0, start: -1, materials: [] };
    this.redraw();
  }

  /** Matériaux de la pièce, une fois l'équipement voulu chargé (sinon `undefined` : on attend). */
  private glowMaterials(target: V3Glow): MeshStandardMaterial[] | undefined {
    const { bike, rider } = this;
    if (this.loading > 0 || !bike || !rider) return;
    const found = new Set<MeshStandardMaterial>();
    const take = (node: Object3D) => {
      const material = (node as Mesh).material as Material | Material[] | undefined;
      for (const one of Array.isArray(material) ? material : material ? [material] : []) {
        if ((one as MeshStandardMaterial).emissive) found.add(one as MeshStandardMaterial);
      }
    };
    const wheel = (node: Object3D) => {
      for (let at: Object3D | null = node; at; at = at.parent) if (/^(FrontWheel|RearWheel)(?:_|$)/.test(at.name)) return true;
      return false;
    };
    if (target.kind === 'object') {
      target.root.traverse(take);
    } else if (target.kind === 'bike') {
      if (target.id && bike.equipment.bike !== target.id) return;
      bike.scene.traverse(node => { if (!wheel(node)) take(node); });
    } else if (target.kind === 'wheel') {
      if (target.id && bike.equipment.wheels !== target.id) return;
      bike.scene.traverse(node => { if (wheel(node)) take(node); });
    } else if (target.kind === 'slot') {
      const pattern = SLOT_MATERIAL[target.type];
      if (pattern) {
        for (const { material } of rider.originalMaterials) {
          if (pattern.test(material.name) && (material as MeshStandardMaterial).emissive) found.add(material as MeshStandardMaterial);
        }
      }
      for (const gear of this.kit) if (gear.item.type === target.type) { gear.left?.traverse(take); gear.right?.traverse(take); }
      if (target.type === 'HEAD_GEAR' && !this.kit.some(gear => gear.item.type === 'HEAD_GEAR')) rider.helmet?.traverse(take);
    } else {
      if (this.equipment?.kit?.[target.item.type]?.id !== target.item.id) return;
      const pattern = materialsFor(target.item);
      if (pattern) {
        for (const { material } of rider.originalMaterials) {
          if (pattern.test(material.name) && (material as MeshStandardMaterial).emissive) found.add(material as MeshStandardMaterial);
        }
      } else {
        const mounted = this.kit.find(gear => gear.item.id === target.item.id);
        mounted?.left?.traverse(take);
        mounted?.right?.traverse(take);
      }
    }
    return found.size ? [...found] : undefined;
  }

  /** Pièce du vélo ou du coureur sous le rayon (clic sur la vue du garage) ; `undefined` si rien n'est touché. */
  partAt(ray: Raycaster): (V3Part & { distance: number }) | undefined {
    if (!this.group.visible) return;
    const shown = (node: Object3D) => {
      for (let at: Object3D | null = node; at; at = at.parent) if (!at.visible) return false;
      return true;
    };
    const hit = ray.intersectObject(this.group, true).find(one => (one.object as Mesh).isMesh && shown(one.object));
    if (!hit) return;
    const mesh = hit.object as Mesh;
    const within = (root: Object3D | null | undefined) => {
      for (let at: Object3D | null = mesh; at; at = at.parent) if (at === root) return true;
      return false;
    };
    const distance = hit.distance;
    if (this.bike && within(this.bike.scene)) {
      for (let at: Object3D | null = mesh; at; at = at.parent) if (/^(FrontWheel|RearWheel)(?:_|$)/.test(at.name)) return { kind: 'wheel', distance };
      return { kind: 'bike', distance };
    }
    const gear = this.kit.find(one => within(one.left) || within(one.right));
    if (gear) return { kind: 'slot', type: gear.item.type, distance };
    if (this.rider && within(this.rider.helmet)) return { kind: 'slot', type: 'HEAD_GEAR', distance };
    const material = Array.isArray(mesh.material) ? mesh.material[hit.face?.materialIndex ?? 0] : mesh.material;
    const type = PART_OF_MATERIAL.find(([pattern]) => pattern.test(material?.name ?? ''))?.[1];
    // Peau du corps (bras, jambes) : rien à changer ; seule la tête renvoie au visage.
    if (type === 'HEAD_TYPE' && this.rider && hit.point.y < this.rider.head.getWorldPosition(new Vector3()).y - 0.12) return;
    return type ? { kind: 'slot', type, distance } : undefined;
  }

  private tickGlow(): void {
    const glow = this.glow;
    if (!glow) return;
    const now = performance.now();
    if (glow.start < 0) {
      // Pièce introuvable après 20 s (chargement en échec) : abandon.
      if (now - glow.asked > 20000) { this.glow = undefined; return; }
      const found = now - glow.asked < glow.delay ? undefined : this.glowMaterials(glow.target);
      if (!found) { this.redraw(); return; }
      glow.materials = found.map(material => ({ material, emissive: material.emissive.clone(), intensity: material.emissiveIntensity, map: material.emissiveMap }));
      glow.start = now;
    }
    const t = (now - glow.start) / 1000;
    if (t > GLOW_SECONDS) { this.endGlow(); return; }
    // Une pulsation par tranche de GLOW_PERIOD : allumée sur la première moitié, éteinte sur la seconde
    // (sinus positif seulement), comme le clignotement de la Bêta.
    const k = Math.max(0, Math.sin(((t % GLOW_PERIOD) / GLOW_PERIOD) * Math.PI * 2));
    for (const { material } of glow.materials) {
      material.emissive.copy(GLOW_COLOR);
      material.emissiveMap = null;
      material.emissiveIntensity = 0.85 * k;
    }
    this.redraw();
  }

  private endGlow(): void {
    for (const { material, emissive, intensity, map } of this.glow?.materials ?? []) {
      material.emissive.copy(emissive);
      material.emissiveIntensity = intensity;
      material.emissiveMap = map;
    }
    this.glow = undefined;
    this.redraw();
  }

  update(dt: number, cadence: number, speed: number, pose: RiderPose, options: { rider?: boolean; head?: boolean; helmet?: boolean; clip?: string; effort?: number; transitions?: boolean; rock?: boolean; trainer?: boolean; crank?: number } = {}): void {
    this.tickGlow();
    const { bike, rider } = this;
    const showRider = this.ready && !!rider && options.rider !== false;
    // Vélo ou coureur V3 pas encore chargé : rien plutôt que le coureur et le vélo du jeu (mode Réel) en attendant.
    if (!bike || (options.rider !== false && !showRider)) {
      this.mount.replace(!this.riderOnly, true);
      this.group.visible = false;
      this.posedOk = false;
      return;
    }
    this.group.visible = true;
    this.mount.replace(true, showRider);
    if (rider) rider.scene.visible = showRider && this.dressed;
    const level = Math.min(this.mount.level(), 2);
    const rigName = this.sex === 'female' ? 'Female' : 'Male';
    const exists = (n: string) => this.clips.some(c => c.name === n && c.rig === rigName) || this.clips.some(c => c.name === n);
    // Sortie : pied à terre à l'arrêt, clip-in au premier coup de pédale, clip-out en s'arrêtant.
    let wanted = options.clip;
    let at: number | undefined;
    let loop = false;
    if (!wanted && options.transitions) {
      const stopped = speed < 0.4 && cadence < 5;
      this.phaseT += dt;
      if (this.phase === 'ride' && stopped) this.enter('clipOut');
      else if ((this.phase === 'idle' || this.phase === 'clipOut') && !stopped) this.enter('clipIn');
      if (this.phase === 'clipIn' || this.phase === 'clipOut') {
        const transition = transitionClip(this.phase, bike.type, exists);
        const clip = transition ? this.clips.find(c => c.name === transition) : undefined;
        if (!clip || this.phaseT >= clip.duration) this.enter(this.phase === 'clipIn' ? 'ride' : 'idle');
        else { wanted = transition; at = this.phaseT; }
      }
      if (this.phase === 'idle') {
        const idle = transitionClip('idle', bike.type, exists);
        if (idle) { wanted = idle; at = this.phaseT; loop = true; }
      }
    }
    wanted ??= this.ridingClip(pose, speed, cadence, options.effort ?? 0.7, bike.type);
    const name = at === undefined ? clipForBike(wanted, bike.type, exists) : wanted;
    // Angle du pédalier imposé (radians, film d'accueil), sinon intégré de la cadence.
    this.turns = options.crank !== undefined ? (((options.crank / (2 * Math.PI)) % 2) + 2) % 2 : (this.turns + dt * Math.max(0, cadence) / 60) % 2;
    this.distance += dt * speed;
    bike.levels.forEach((node, i) => { node.visible = i === level; });
    for (const { node, part, rest, radius } of bike.parts[level] ?? []) {
      const angle = part === 'Crank' ? (name === 'cyclistSuperAero' ? 0 : this.turns * 2 * Math.PI) : this.distance / radius;
      node.quaternion.copy(rest).premultiply(wheelRotation.setFromAxisAngle(axis, -angle));
    }
    if (!rider || !showRider) { this.steady(); return; }
    // Le vélo est posé sur le sol par ses pneus (voir loadBike) : le coureur suit le même décalage vertical,
    // sinon il flotte au-dessus de la selle sur les vélos dont les pneus ne touchent pas z = 0 (VTT : 3,3 cm).
    rider.scene.position.y = this.bike?.scene.position.y ?? 0;
    const rig = this.sex === 'female' ? 'Female' : 'Male';
    const clip = this.clips.find(c => c.name === name && c.rig === rig) ?? this.clips.find(c => c.name === name);
    if (clip && clip !== this.clip) {
      for (const { node, rotation, position } of rider.rest) {
        node.quaternion.copy(rotation);
        node.position.copy(position);
      }
      this.clip = clip;
    }
    if (clip && at !== undefined) sampleV3At(clip, rider.joints, at, loop);
    else if (clip) sampleV3(clip, rider.joints, this.turns);
    rider.head.scale.setScalar(options.head === false ? 0.001 : 1);
    const helmetGear = this.kit.find(gear => gear.item.type === 'HEAD_GEAR');
    if (rider.helmet) rider.helmet.visible = options.helmet !== false && !helmetGear && !this.bareHead;
    if (helmetGear?.left) helmetGear.left.visible = options.helmet !== false;
    // Coiffure adaptée au couvre-chef porté (casque d'origine ou article du vestiaire) ; tête nue : cheveux libres.
    const covered = options.helmet !== false && (!!helmetGear?.left || (!!rider.helmet && !this.bareHead));
    showHairGeometry(this.kit.find(gear => gear.item.type === 'HAIR')?.left,
      !covered ? 'none' : helmetGear?.item.hairGeom ?? 'helmet');
    rider.levels.forEach(node => { node.visible = node.name === ['LOD0', 'LOD2', 'LOD5'][level]; });
    this.sway(dt, cadence, options.effort ?? 0.7, name, at === undefined, !!options.rock, !!options.trainer);
    if (clip && this.loading === 0) this.posedOk = true;
  }

  dispose(): void {
    this.screen?.texture.dispose();
    this.screen = undefined;
    ++this.bikeRequest;
    ++this.riderRequest;
    this.mount.replace(false, false);
    if (this.bike) free(this.bike.scene);
    if (this.rider) {
      this.clearKit(this.rider);
      free(this.rider.scene);
    }
    this.group.removeFromParent();
  }
}
