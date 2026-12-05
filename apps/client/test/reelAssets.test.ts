/**
 * Garde des ressources du style Réel (`apps/client/public/models/avatar/v3/`).
 *
 * Le style Réel ne charge pas le catalogue Zwift de Bêta : il a ses propres fichiers, réduits à ce qu'on
 * livre. Ces contrôles protègent les conventions sur lesquelles repose tout le reste, et qu'un changement
 * de données peut casser sans qu'aucun test ne s'en aperçoive :
 *
 *  - la tenue (`base-gear.json`) ne contient que nos six pièces, et son coloris 0 est celui de la tenue de
 *    base (`withRealBaseKit` choisit `color: 0`) ;
 *  - chaque coloris générique porte une teinte (`swatch`), sinon choisir une couleur ne changerait rien ;
 *  - la texture du maillot est NEUTRE (gris) : c'est ce qui permet de la teinter sans générer une texture
 *    par couleur ; une texture colorée remettrait un maillot figé ;
 *  - les cinq corps que `resolvedBody` et `riderId` peuvent demander existent, avec leur casque ;
 *  - le catalogue (`catalogue.json`) ne liste que des vélos réellement livrés.
 */
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { V3_BIKE_COLORS, paintColor, v3BikeFor } from '../src/v3/visuals.ts';

const V3 = fileURLToPath(new URL('../public/models/avatar/v3/', import.meta.url));
const has = (rel: string): boolean => existsSync(V3 + rel);
const json = <T>(rel: string): T => JSON.parse(readFileSync(V3 + rel, 'utf8')) as T;

type Color = { name: string; hue?: number; swatch?: string; diffuse?: boolean };
type Gear = {
  id: number; type: string; name: string; variant: string; model: boolean; pair: boolean;
  colors: Color[]; group?: number | null; sex?: string;
};

/** Tenue de base : les pièces que `withRealBaseKit` choisit (et qui portent un coloris). */
const KIT = [9001, 9002, 1987, 1965, 1937, 9000];
/**
 * Personnage : barbes et casque branchés sur la géométrie déjà dans le corps, sans aucun fichier à livrer.
 * Les barbes montrent un groupe intégré (24 à 30), le casque du modèle se retire par une pièce « aucun ».
 * Les têtes, elles, livrent une planche de carnation (18 origines) et les coupes un modèle (voir plus bas).
 */
const CHARACTER = [9110, 9111, 9112, 9113, 9114, 9115, 9116, 9117, 9120];
/** Origines : 3 origines × 3 teints, pour chaque sexe (`tools/import_v3_heads.py`). */
const ORIGINS = ['Caucasian', 'Asian', 'African'];
const TONES = ['Fair', 'Tan', 'Dark'];
/**
 * Maillots livrés avec les textures d'origine — équipes pro et maillots distinctifs du Tour : une seule
 * finition chacun, sans coloris générique, car ce sont leurs couleurs qui comptent et non une teinte de
 * matériau.
 */
const TEAM_JERSEYS = [
  17, 89, 100, 171, 175, 245,
  // Maillots distinctifs : jaune (général), vert (points), à pois (montagne), blanc (jeune), champion du monde.
  450, 451, 452, 453, 957,
  // Maillot UAE Team Emirates XRG 2026 peint par l'utilisateur (tools/v3_kits/uae2026).
  9004,
];
/** Corps que le jeu peut demander : trois corpulences d'homme, deux de femme (« fort » ramené au standard). */
const BODIES = ['homme', 'homme-mince', 'homme-fort', 'femme', 'femme-mince'];

describe('tenue du style Réel', () => {
  const items = json<Gear[]>('base-gear.json');

  it('contient la tenue de base, le personnage, les maillots et le matériel de marque', () => {
    const ids = items.map(item => item.id);
    for (const id of [...KIT, ...CHARACTER, ...TEAM_JERSEYS]) expect(ids, String(id)).toContain(id);
    // Aucun doublon, et chaque article appartient à une famille connue du vestiaire.
    expect(new Set(ids).size).toBe(ids.length);
    const known = ['HEAD_TYPE', 'HAIR', 'FACIAL_HAIR', 'HEAD_GEAR', 'GLASSES', 'GLOVES', 'SOCKS', 'CYCLING_JERSEY', 'CYCLING_SHOES'];
    for (const item of items) expect(known, `${item.id} ${item.name}`).toContain(item.type);
    // Matériel de marque importé par tools/import_v3_gear.py : casques et lunettes livrés en nombre.
    expect(items.filter(item => item.type === 'HEAD_GEAR' && item.model).length).toBeGreaterThan(50);
    expect(items.filter(item => item.type === 'GLASSES' && item.model).length).toBeGreaterThan(10);
  });

  it('donne un coloris 0 aux pièces de la tenue, sauf les gants « aucun »', () => {
    for (const item of items) {
      if (!KIT.includes(item.id) || item.id === 9000) continue;
      expect(item.colors.length, `${item.id} ${item.name}`).toBeGreaterThan(0);
    }
  });

  it('branche le personnage sur la géométrie du corps, sans fichier', () => {
    for (const item of items) {
      if (!CHARACTER.includes(item.id)) continue;
      expect(item.model || item.pair, `${item.id} ${item.name}`).toBe(false);
      expect(item.colors.length, `${item.id} ${item.name}`).toBe(0);
      // Barbe : un groupe du corps ; « sans barbe » et « sans casque » n'en ont pas.
      if ([9111, 9112, 9113, 9114, 9115, 9116, 9117].includes(item.id)) {
        expect(typeof item.group, `${item.id} ${item.name}`).toBe('number');
      }
    }
    // Le casque se retire par une pièce « aucun » (isBare lit la variante).
    expect(items.find(item => item.type === 'HEAD_GEAR')?.variant).toBe('None');
  });

  it('livre les 9 origines par sexe, chacune avec sa planche de carnation', () => {
    const heads = items.filter(item => item.type === 'HEAD_TYPE');
    expect(heads).toHaveLength(ORIGINS.length * TONES.length * 2);
    for (const [sex, prefix] of [['male', 'Male'], ['female', 'Female']] as const) {
      const own = heads.filter(item => item.sex === sex);
      expect(own, sex).toHaveLength(ORIGINS.length * TONES.length);
      // Chaque combinaison origine × teint est présente une fois, et pointe la géométrie de son origine.
      const wanted = ORIGINS.flatMap(origin => TONES.map(tone => `${prefix}${origin}${tone}`));
      expect(own.map(item => item.variant).sort()).toEqual(wanted.sort());
      for (const origin of ORIGINS) {
        for (const item of own.filter(row => row.variant.startsWith(`${prefix}${origin}`))) {
          expect(typeof item.group, `${item.id} ${item.name}`).toBe('number');
          expect([1, 32, 36], `${item.id} ${item.name}`).toContain(item.group);
          // La carnation est une planche appliquée au corps : sans elle, tous les teints se ressemblent.
          expect(item.colors.some(color => color.diffuse), `${item.id} ${item.name}`).toBe(true);
        }
      }
    }
  });

  it('livre les coupes de cheveux et leurs planches de couleur', () => {
    const hair = items.filter(item => item.type === 'HAIR');
    // 21 coupes (6 d'homme, 6 bouclées, 9 de femme) et la coupe vide qui les retire.
    expect(hair.filter(item => item.model).length).toBeGreaterThanOrEqual(20);
    expect(hair.some(item => /^none$/i.test(item.variant))).toBe(true);
    for (const item of hair.filter(row => row.model)) {
      expect(has(`gear/${item.id}/model.glb`), `gear/${item.id}/model.glb`).toBe(true);
      // Les coupes d'homme et de femme sont livrées pour leur sexe (les bouclées servent aux deux).
      expect(['male', 'female'], `${item.id} ${item.name}`).toContain(item.sex);
      // Le libellé décrit la coupe : les noms du catalogue (« GQ », « CHARTED »…) ne disent rien.
      expect(item.name, `${item.id}`).not.toMatch(/^[A-Z0-9 ]+$/);
    }
    // Planches de couleur (2 × 3 cases : châtain, blond, roux, noir, gris, bleu), une par famille de coupe.
    for (const name of ['male01', 'male02', 'female01']) {
      for (const part of ['diffuse', 'normal']) {
        expect(has(`hair/${name}/${part}.png`), `hair/${name}/${part}.png`).toBe(true);
      }
    }
  });

  it('donne une teinte à chaque coloris génériques', () => {
    for (const item of items) {
      // Les pièces importées gardent leur finition d'origine (texture du modèle), comme les lunettes Poc : la
      // teinte réglable ne concerne que la tenue de base et les maillots d'équipe.
      if (item.id === 1937 || item.id === 9000) continue;
      if (TEAM_JERSEYS.includes(item.id)) continue;
      if (!KIT.includes(item.id)) continue;
      for (const color of item.colors) {
        expect(color.swatch, `${item.id} « ${color.name} »`).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it('livre les fichiers de chaque pièce', () => {
    for (const item of items) {
      if (item.model) expect(has(`gear/${item.id}/model.glb`), `gear/${item.id}/model.glb`).toBe(true);
      if (item.pair) expect(has(`gear/${item.id}/pair.glb`), `gear/${item.id}/pair.glb`).toBe(true);
      if (item.colors.some(color => color.diffuse)) {
        expect(has(`gear/${item.id}/diffuse.png`), `gear/${item.id}/diffuse.png`).toBe(true);
      }
    }
  });
});

describe('texture du maillot', () => {
  it('est neutre, pour que la teinte du matériau fasse le coloris', () => {
    const png = decodePng(readFileSync(V3 + 'gear/9001/diffuse.png'));
    let coloured = 0;
    let dark = 0;
    let total = 0;
    for (let i = 0; i < png.width * png.height; i++) {
      const at = i * png.channels;
      const r = png.data[at] ?? 0, g = png.data[at + 1] ?? 0, b = png.data[at + 2] ?? 0;
      total++;
      // Un pixel coloré a un écart net entre canaux : la texture neutre n'en a aucun.
      if (Math.max(r, g, b) - Math.min(r, g, b) > 24) coloured++;
      if (Math.max(r, g, b) < 70) dark++;
    }
    expect(coloured / total).toBeLessThan(0.02);
    // La texture porte aussi le cuissard : sa zone sombre doit rester majoritaire, sinon le maillot teinté
    // rend les cuisses de la couleur du maillot (arrivé en passant au maillot à manches longues, dont les
    // UV du bassin tombent sur la zone claire).
    expect(dark / total).toBeGreaterThan(0.2);
  });
});

describe('corps et casques', () => {
  it('livre les cinq corps que le jeu peut demander, avec leur casque', () => {
    for (const body of BODIES) {
      expect(has(`rider/${body}.glb`), `rider/${body}.glb`).toBe(true);
      expect(has(`helmet/${body}.glb`), `helmet/${body}.glb`).toBe(true);
    }
  });
});

describe('catalogue des vélos', () => {
  const catalog = json<{ bikes: Array<{ id: string; type: string }> }>('catalogue.json');

  it('liste les quatre vélos d’équipe et les vélos des équipes pro', () => {
    const ids = catalog.bikes.map(bike => bike.id);
    for (const base of ['base', 'base-gravel', 'base-mtb', 'base-tt']) expect(ids).toContain(base);
    // Aucun doublon, et chaque vélo listé est livré en fichier.
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(has('bike/' + id + '.glb'), id).toBe(true);
  });

  /**
   * Le catalogue Réel reprend tout le catalogue Zwift sauf les vélos de la marque Zwift (`zwiftcarbon`,
   * `zwiftaero`…), modèles fictifs du jeu d'origine : ils sont importés par `tools/import_v3_bikes.ps1`, une
   * variante complète par famille.
   */
  it('importe tout le catalogue Zwift, sauf les vélos de la marque Zwift', () => {
    const ids = catalog.bikes.map(bike => bike.id);
    expect(ids.length).toBeGreaterThan(100);
    expect(ids.some(id => id.startsWith('zwift'))).toBe(false);
    // Les quatre familles de base sont en tête : le garage ouvre sur les vélos du joueur.
    expect(ids.slice(0, 4).sort()).toEqual(['base', 'base-gravel', 'base-mtb', 'base-tt']);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  it('donne des coloris de cadre génériques, sans fichier par couleur', () => {
    expect(V3_BIKE_COLORS.length).toBeGreaterThan(1);
    for (const color of V3_BIKE_COLORS) {
      expect(color.name.length).toBeGreaterThan(0);
      expect(color.swatch).toMatch(/^#[0-9a-f]{6}$/i);
      // Teinte réglable : sans `hue`, le curseur de teinte du garage reste caché pour ce coloris.
      expect(color.hue, color.name).toBe(0);
    }
    // Une seule peinture par vélo : le coloris est une teinte de matériau, pas une variante de fichier.
    for (const bike of catalog.bikes) expect(has(`bike/${bike.id}.json`)).toBe(false);
  });

  it('décale la teinte d’un coloris sur un tour complet, sans toucher aux gris', () => {
    const rouge = paintColor('#c62828');
    expect(rouge).toEqual([198, 40, 40]);
    expect(paintColor('#c62828', 0)).toEqual(rouge);
    // Un demi-tour amène le rouge sur son complémentaire, à saturation et luminosité égales.
    const [r, g, b] = paintColor('#c62828', 0.5) as [number, number, number];
    expect(Math.max(r, g, b)).toBe(198);
    expect(Math.min(r, g, b)).toBe(40);
    // Un tour entier redonne la couleur de départ ; un gris presque neutre (saturation 3 %) ne bouge que de
    // quelques unités, sans changer d'aspect — comme en Bêta, où noir, gris et blanc ne se règlent pas.
    expect(paintColor('#c62828', 1)).toEqual(rouge);
    const gris = paintColor('#d1d4d9');
    const decale = paintColor('#d1d4d9', 0.37);
    for (let i = 0; i < 3; i++) expect(Math.abs((decale[i] as number) - (gris[i] as number))).toBeLessThanOrEqual(10);
  });

  it('fait correspondre chaque famille de vélo du jeu à un vélo livré', () => {
    for (const kind of ['road', 'tt', 'gravel', 'mtb'] as const) {
      const id = v3BikeFor(kind);
      expect(has(`bike/${id}.glb`), `bike/${id}.glb`).toBe(true);
      expect(catalog.bikes.some(bike => bike.id === id), `catalogue : ${id}`).toBe(true);
    }
  });

  /**
   * Le cintre est la pièce la plus large du vélo (40 cm sur un vélo de route, 85 cm sur un VTT) : sa largeur
   * se lit dans les bornes des accesseurs POSITION des maillages (glTF : x avant, y haut, z latéral), sans
   * charger la géométrie. Un vélo dont aucun maillage n'atteint 30 cm est un vélo sans poste de pilotage —
   * c'est ce qui est arrivé au Colnago V3RS livré dans sa variante « cadre seul » : ni cintre, ni potence, ni
   * même le haut du tube de direction, donc un coureur les mains dans le vide.
   */
  it('livre un cintre sur chaque vélo (aucun cadre seul)', () => {
    for (const bike of catalog.bikes) {
      expect(widestMesh(`bike/${bike.id}.glb`), bike.id).toBeGreaterThan(0.3);
    }
  });

  /**
   * Sur le chrono, la base bar, les prolongateurs, les repose-bras et la potence sont dans le même matériau que
   * le cadre : repeints avec lui, ils sortaient blancs et le vélo n'avait aucun carbone. `bike_team.py
   * --cockpit-carbon` leur donne un matériau propre, sombre.
   */
  it('met le poste de pilotage du chrono en carbone, pas de la couleur du cadre', () => {
    const gltf = glbJson('bike/base-tt.glb') as { materials?: Array<{ name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[] } }> };
    const cockpit = (gltf.materials ?? []).find((material) => material.name === 'carbone|cockpit');
    expect(cockpit, 'matériau carbone|cockpit').toBeDefined();
    const [r, g, b] = cockpit?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
    expect(Math.max(r as number, g as number, b as number)).toBeLessThan(0.2);
  });
});

/**
 * JSON d'un GLB du dossier V3 : on ne lit que l'en-tête et le bloc « JSON ». Le catalogue compte 150 vélos de
 * 1 à 3 Mo ; les charger en entier dans les tests coûterait des centaines de mégaoctets pour rien.
 */
function glbJson(rel: string): unknown {
  const handle = openSync(V3 + rel, 'r');
  try {
    const header = Buffer.alloc(12);
    readSync(handle, header, 0, 12, 0);
    expect(header.toString('ascii', 0, 4), `${rel} : en-tête GLB`).toBe('glTF');
    let offset = 12;
    for (let guard = 0; guard < 8; guard++) {
      const chunk = Buffer.alloc(8);
      if (readSync(handle, chunk, 0, 8, offset) < 8) break;
      const length = chunk.readUInt32LE(0);
      const type = chunk.readUInt32LE(4);
      if (type === 0x4e4f534a) { // « JSON »
        const block = Buffer.alloc(length);
        readSync(handle, block, 0, length, offset + 8);
        return JSON.parse(block.toString('utf8'));
      }
      offset += 8 + length;
    }
  } finally {
    closeSync(handle);
  }
  throw new Error(`${rel} : bloc JSON absent`);
}

/**
 * Largeur (m) du maillage le plus large d'un GLB, lue dans les bornes `min`/`max` des accesseurs POSITION.
 * Les maillages des vélos sont tous à l'échelle 1 m, sans transformation de nœud : la largeur locale est la
 * largeur réelle.
 */
function widestMesh(rel: string): number {
  const gltf = glbJson(rel) as { meshes?: Array<{ primitives?: Array<{ attributes?: { POSITION?: number } }> }>; accessors?: Array<{ min?: number[]; max?: number[] }> };
  let widest = 0;
  for (const mesh of gltf.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      const index = primitive.attributes?.POSITION;
      const accessor = index === undefined ? undefined : gltf.accessors?.[index];
      if (!accessor?.min || !accessor?.max) continue;
      widest = Math.max(widest, (accessor.max[2] as number) - (accessor.min[2] as number));
    }
  }
  return widest;
}

/** Décodeur PNG minimal (8 bits, RVB ou RVBA, sans entrelacement) : fichiers du dépôt uniquement. */
function decodePng(buffer: Buffer): { width: number; height: number; channels: number; data: Buffer } {
  let offset = 8;
  let width = 0, height = 0, colorType = 0;
  const chunks: Buffer[] = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const body = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      colorType = body[9] ?? 0;
    } else if (type === 'IDAT') {
      chunks.push(body);
    } else if (type === 'IEND') break;
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const data = Buffer.alloc(height * stride);
  let at = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[at++];
    const line = raw.subarray(at, at + stride);
    at += stride;
    const previous = y > 0 ? data.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    const current = data.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? current[x - channels] ?? 0 : 0;
      const up = previous[x] ?? 0;
      const corner = x >= channels ? previous[x - channels] ?? 0 : 0;
      let value = line[x] ?? 0;
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) {
        const guess = left + up - corner;
        const dl = Math.abs(guess - left), du = Math.abs(guess - up), dc = Math.abs(guess - corner);
        value += dl <= du && dl <= dc ? left : du <= dc ? up : corner;
      }
      current[x] = value & 255;
    }
  }
  return { width, height, channels, data };
}
