import * as THREE from 'three/webgpu';
import { Color, IcosahedronGeometry } from 'three/webgpu';
import { dernyTemplate } from '../derny.ts';
import { box, MeshBuilder, part, template, type Template } from '../lowPolyKit.ts';
import type { SiteContext } from '../polySites.ts';
import { VERRIERE_FLOOR, VERRIERE_OUTER, VERRIERE_RING, verriereHeight } from './verriereTrack.ts';

/**
 * Vie du vélodrome de la Verrière, autour des épreuves de piste (game/trackEvent.ts) : box des équipes nationales au
 * centre (drapeau, vélo sur pied, mécanicien), podium, derny garée, cabine des commentateurs en haut de la tribune,
 * bandeaux de sponsors sur la balustrade (marques inventées, nommées d'après le Val des Lanternes) et
 * écran géant à quatre faces suspendu au-dessus du centre, qui montre l'épreuve en cours (`setVerriereScreen`).
 */

const WHITE = new Color(0xffffff);
const { x, z, radius } = VERRIERE_RING;
const DECK = VERRIERE_FLOOR + 0.13;

/** Drapeaux simplifiés en bandes (v = verticales, h = horizontales) ; croix pour le Danemark et la Suisse. */
export const FLAGS: Record<string, { dir: 'v' | 'h' | 'cross'; bands: string[] }> = {
  FR: { dir: 'v', bands: ['#0055a4', '#ffffff', '#ef4135'] },
  BE: { dir: 'v', bands: ['#1d1d1b', '#fdda24', '#ef3340'] },
  IT: { dir: 'v', bands: ['#009246', '#ffffff', '#ce2b37'] },
  NL: { dir: 'h', bands: ['#ae1c28', '#ffffff', '#21468b'] },
  DE: { dir: 'h', bands: ['#1d1d1b', '#dd0000', '#ffce00'] },
  CO: { dir: 'h', bands: ['#fcd116', '#fcd116', '#003893', '#ce1126'] },
  ES: { dir: 'h', bands: ['#aa151b', '#f1bf00', '#f1bf00', '#aa151b'] },
  DK: { dir: 'cross', bands: ['#c8102e', '#ffffff'] },
  IE: { dir: 'v', bands: ['#169b62', '#ffffff', '#ff883e'] },
  AT: { dir: 'h', bands: ['#ed2939', '#ffffff', '#ed2939'] },
  PL: { dir: 'h', bands: ['#ffffff', '#dc143c'] },
  UA: { dir: 'h', bands: ['#0057b7', '#ffd700'] },
  AR: { dir: 'h', bands: ['#74acdf', '#ffffff', '#74acdf'] },
  PE: { dir: 'v', bands: ['#d91023', '#ffffff', '#d91023'] },
  HU: { dir: 'h', bands: ['#cd2a3e', '#ffffff', '#436f4d'] },
  RO: { dir: 'v', bands: ['#002b7f', '#fcd116', '#ce1126'] },
  EE: { dir: 'h', bands: ['#0072ce', '#000000', '#ffffff'] },
  LU: { dir: 'h', bands: ['#ed2939', '#ffffff', '#00a1de'] },
  CH: { dir: 'cross', bands: ['#d52b1e', '#ffffff'] },
  SE: { dir: 'cross', bands: ['#006aa7', '#fecc00'] },
};

/** Drapeau plat (épaisseur 4 cm) de w × h, centré en (0, cy, cz), face vers +z. */
export function flagParts(code: string, w: number, h: number, cy: number, cz: number): THREE.BufferGeometry[] {
  const f = FLAGS[code] ?? FLAGS.FR!;
  if (f.dir === 'cross') {
    return [
      part(box(w, h, 0.04, 0, cy, cz), f.bands[0]!),
      part(box(w, h * 0.16, 0.05, 0, cy, cz), f.bands[1]!),
      part(box(h * 0.16, h, 0.05, -w * 0.14, cy, cz), f.bands[1]!),
    ];
  }
  const n = f.bands.length;
  return f.bands.map((c, i) =>
    f.dir === 'v'
      ? part(box(w / n, h, 0.04, -w / 2 + (i + 0.5) * (w / n), cy, cz), c)
      : part(box(w, h / n, 0.04, 0, cy + h / 2 - (i + 0.5) * (h / n), cz), c),
  );
}

/** Personnage debout (staff, mécanicien) : t-shirt `top`, bras le long du corps ou tendus vers le vélo. */
function person(top: string, skin: string, reach: boolean): THREE.BufferGeometry[] {
  return [
    ...[-1, 1].map((s) => part(box(0.13, 0.82, 0.15, s * 0.1, 0.41, 0), '#2c3340')),
    part(box(0.36, 0.56, 0.22, 0, 1.1, 0), top),
    ...[-1, 1].map((s) => part(box(0.1, 0.5, 0.11).rotateX(reach ? -1.1 : 0).translate(s * 0.23, reach ? 1.16 : 1.05, reach ? 0.2 : 0), top)),
    part(new IcosahedronGeometry(0.13, 1).translate(0, 1.55, 0), skin),
  ];
}

/** Vélo de piste sur son pied d'atelier : roue pleine à l'arrière, cadre aux couleurs de l'équipe. */
function standBike(frame: string): THREE.BufferGeometry[] {
  const wheel = (zz: number, disc: boolean) => part(new THREE.CylinderGeometry(0.34, 0.34, disc ? 0.05 : 0.02, 16).rotateZ(Math.PI / 2).translate(0, 0.62, zz), disc ? '#1f2326' : '#2b2f33');
  return [
    wheel(0.5, false), wheel(-0.5, true),
    part(box(0.04, 0.04, 0.82, 0, 0.86, 0), frame),
    part(box(0.04, 0.5, 0.04, 0, 0.62, -0.12).rotateX(-0.25), frame),
    part(box(0.04, 0.46, 0.04, 0, 0.66, 0.42).rotateX(0.2), frame),
    part(box(0.1, 0.04, 0.24, 0, 1.08, -0.2), '#1a1a1a'),
    part(box(0.4, 0.04, 0.05, 0, 1.0, 0.52), '#1a1a1a'),
    // Pied d'atelier.
    part(box(0.05, 0.62, 0.05, 0, 0.31, -0.62), '#59636a'),
    part(box(0.5, 0.04, 0.05, 0, 0.02, -0.62), '#59636a'),
  ];
}

/** Box d'une équipe nationale (6 × 3,4 m), ouvert vers +z. */
function teamBox(code: string): Template {
  const f = FLAGS[code] ?? FLAGS.FR!;
  const team = f.bands[f.dir === 'cross' ? 0 : Math.min(1, f.bands.length - 1)]!;
  const trim = f.bands[0]!;
  return template([
    // Cloisons basses sombres liserées aux couleurs de l'équipe : le centre reste visible depuis la piste.
    part(box(6, 0.03, 3.4, 0, 0.015, 0), '#2b3a48'),
    part(box(6, 1.5, 0.1, 0, 0.75, -1.7), '#22303d'),
    part(box(6.04, 0.12, 0.14, 0, 1.54, -1.7), team === '#ffffff' ? trim : team),
    ...[-1, 1].map((s) => part(box(0.08, 1.0, 3.4, s * 3, 0.5, 0), '#22303d')),
    ...[-1, 1].map((s) => part(box(0.1, 0.1, 3.42, s * 3, 1.04, 0), trim)),
    // Drapeau sur la cloison, des deux côtés (vu du box et de la piste).
    ...flagParts(code, 1.9, 1.05, 0.78, -1.63),
    ...flagParts(code, 1.9, 1.05, 0.78, -1.77),
    ...standBike(team === '#ffffff' ? trim : team).map((g) => g.translate(-1.8, 0, 0.1)),
    ...standBike(trim).map((g) => g.translate(1.9, 0, -0.2)),
    // Rouleaux, table de massage et caisse à outils.
    part(box(2, 0.7, 0.7, 0.2, 0.75, -1.05), '#e9e4d6'),
    ...[-0.7, 0.7].map((dx) => part(box(0.08, 0.7, 0.6, 0.2 + dx, 0.35, -1.05), '#3d474a')),
    part(box(0.6, 0.42, 0.4, 2.4, 0.21, -1.2), '#b8312f'),
    ...person(trim === '#ffffff' ? team : trim, ['#eac39d', '#9c694d', '#cc966f'][code.charCodeAt(0) % 3]!, true).map((g) => g.translate(-1.2, 0, 0.45)),
  ]);
}

/** Podium en trois marches (2 – 1 – 3), dossier aux couleurs du vélodrome. */
function podium(): Template {
  return template([
    part(box(1.6, 0.9, 1.4, 0, 0.45, 0), '#f2efe6'),
    part(box(1.6, 0.62, 1.4, -1.65, 0.31, 0), '#f2efe6'),
    part(box(1.6, 0.44, 1.4, 1.65, 0.22, 0), '#f2efe6'),
    part(box(1.62, 0.06, 1.42, 0, 0.92, 0), '#e4b53b'),
    part(box(1.62, 0.06, 1.42, -1.65, 0.64, 0), '#c7ccd2'),
    part(box(1.62, 0.06, 1.42, 1.65, 0.46, 0), '#c98a4f'),
    part(box(6.4, 2.8, 0.14, 0, 1.4, -1.3), '#2e5f6a'),
    part(box(6.4, 0.28, 0.16, 0, 2.66, -1.28), '#e4b53b'),
  ]);
}

/** Cabine des commentateurs : vitrée sur l'avant, deux commentateurs au micro. */
function commentaryBooth(): Template {
  return template([
    // Poteaux jusqu'au sol, derrière le dernier rang.
    ...[-2.4, 2.4].flatMap((dx) => [-1.1, 1.1].map((dz) => part(box(0.2, 3.9, 0.2, dx, -1.95, dz), '#384e4c'))),
    part(box(5.2, 0.12, 2.6, 0, 0.06, 0), '#4a5557'),
    part(box(5.2, 2.4, 0.12, 0, 1.2, -1.3), '#5d6a6c'),
    ...[-1, 1].map((s) => part(box(0.12, 2.4, 2.6, s * 2.6, 1.2, 0), '#5d6a6c')),
    part(box(5.4, 0.16, 2.8, 0, 2.46, 0), '#64968e'),
    part(box(5.2, 1.0, 0.1, 0, 0.5, 1.25), '#5d6a6c'),
    // Vitre (teinte bleutée) et pupitre.
    part(box(5.0, 1.1, 0.04, 0, 1.6, 1.26), '#8fb4c4'),
    part(box(4.6, 0.08, 0.6, 0, 1.05, 0.85), '#2c3436'),
    ...[-0.9, 0.9].flatMap((dx, i) => [
      ...person(i ? '#2b4f7a' : '#7a2b2b', i ? '#cc966f' : '#eac39d', true).map((g) => g.scale(1, 0.82, 1).translate(dx, 0, 0.25)),
      part(box(0.36, 0.06, 0.06, dx, 1.42, 0.27), '#111111'),
      part(box(0.1, 0.3, 0.08, dx, 1.2, 0.62), '#3a3a3a'),
      part(box(0.38, 0.26, 0.03, dx, 1.22, 0.55).rotateX(-0.4), '#121417'),
    ]),
  ]);
}

// ————————————————————————————————————————————— Bandeaux de sponsors

export const SPONSORS: ReadonlyArray<readonly [string, string, string]> = [
  ['LANTERNES ROBERT', '#ffd23f', '#14202c'],
  ['Fromagerie du Val', '#f3efe2', '#2e5f6a'],
  ['CYCLES VERRIÈRE', '#c43a2c', '#ffffff'],
  ['Café de Pralune', '#3a2a22', '#f2d7a6'],
  ['ALLEZ ROBERT !', '#14202c', '#ffd23f'],
  ['Port-Verrier Assurances', '#21468b', '#ffffff'],
  ['Boulangerie Saint-Avel', '#e9b872', '#5a2e16'],
  ['GLACIER BLEU', '#dff1f7', '#1b6b8c'],
];
const SLOT_H = 128;

export function sponsorAtlas(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = SLOT_H * SPONSORS.length;
  const g = cv.getContext('2d');
  if (!g) return null;
  SPONSORS.forEach(([name, bg, fg], i) => {
    const y = i * SLOT_H;
    g.fillStyle = bg;
    g.fillRect(0, y, 1024, SLOT_H);
    g.fillStyle = fg;
    g.fillRect(0, y, 1024, 8);
    g.fillRect(0, y + SLOT_H - 8, 1024, 8);
    g.font = `800 ${name.length > 18 ? 62 : 76}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name, 512, y + SLOT_H / 2 + 3);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Bandeaux sur la face intérieure de la balustrade, le long des lignes droites (dévers constant). */
function adBoards(): THREE.Mesh | null {
  const map = sponsorAtlas();
  if (!map) return null;
  const pos: number[] = [];
  const uv: number[] = [];
  const W = 5.8;
  let k = 0;
  for (const side of [1, -1]) {
    for (let i = -3; i < 3; i++) {
      const x0 = x + i * 6 + 0.1, x1 = x0 + W;
      const y0 = verriereHeight(x0, VERRIERE_OUTER) + 0.08, y1 = y0 + 0.66;
      const zz = z + side * (radius + VERRIERE_OUTER - 0.035);
      const slot = k++ % SPONSORS.length;
      const v1 = 1 - slot / SPONSORS.length, v0 = 1 - (slot + 1) / SPONSORS.length;
      // Lisible depuis la piste : le texte va de gauche à droite pour qui regarde la balustrade.
      const [ua, ub] = side > 0 ? [1, 0] : [0, 1];
      const quad = [
        [x0, y0, ua, v0], [x1, y0, ub, v0], [x1, y1, ub, v1],
        [x0, y0, ua, v0], [x1, y1, ub, v1], [x0, y1, ua, v1],
      ] as const;
      const order = side > 0 ? [0, 2, 1, 3, 5, 4] : [0, 1, 2, 3, 4, 5];
      for (const j of order) {
        const [px, py, u, v] = quad[j]!;
        pos.push(px, py, zz);
        uv.push(u, v);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ map, roughness: 0.75, metalness: 0 }));
  mesh.name = 'verriere-sponsors';
  return mesh;
}

// ————————————————————————————————————————————— Écran géant

export interface VerriereScreen {
  title: string;
  big: string;
  lines: string[];
  /** Couleur du gros texte (jaune par défaut, rouge pour la cloche ou l'élimination). */
  tone?: 'info' | 'bell';
}

const IDLE: VerriereScreen = { title: 'VÉLODROME DE LA VERRIÈRE', big: '250 m', lines: ['Val des Lanternes'] };
let screen: VerriereScreen = IDLE;
let screenVersion = 0;

/** Ce que montre l'écran géant (null = écran d'accueil). Appelé par l'épreuve en cours. */
export function setVerriereScreen(next: VerriereScreen | null): void {
  const s = next ?? IDLE;
  if (s.title === screen.title && s.big === screen.big && s.tone === screen.tone && s.lines.join('|') === screen.lines.join('|')) return;
  screen = s;
  screenVersion++;
}

function drawScreen(g: CanvasRenderingContext2D, s: VerriereScreen): void {
  const W = g.canvas.width, H = g.canvas.height;
  g.fillStyle = '#0b1118';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#16324a';
  g.fillRect(0, 0, W, 62);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '800 40px system-ui, sans-serif';
  g.fillText(s.title.toUpperCase(), W / 2, 33, W - 30);
  g.fillStyle = s.tone === 'bell' ? '#ff5a4a' : '#ffd23f';
  g.font = '800 120px system-ui, sans-serif';
  g.fillText(s.big, W / 2, 140, W - 30);
  g.fillStyle = '#dfe6ef';
  g.font = '700 34px system-ui, sans-serif';
  s.lines.slice(0, 2).forEach((l, i) => g.fillText(l, W / 2, 228 + i * 40, W - 30));
}

function bigScreen(): { object: THREE.Object3D; step: () => void; dispose: () => void } | null {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 300;
  const g = cv.getContext('2d');
  if (!g) return null;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  // Écran lumineux : il se voit dans l'ombre de la tribune et de nuit.
  const face = new THREE.MeshStandardNodeMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.85, roughness: 0.6 });
  const frame = new THREE.MeshStandardNodeMaterial({ color: 0x1c2328, roughness: 0.7 });
  const group = new THREE.Group();
  group.name = 'verriere-ecran';
  const cube = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.3, 5.6), [face, face, frame, frame, face, face]);
  // Suspendu sous le toit de la salle (verriereHall.ts, plafond à DECK + 16,5) par quatre câbles.
  cube.position.set(x, DECK + 10.6, z - 1.5);
  const mast = new THREE.Mesh(new THREE.BoxGeometry(0.06, 4.6, 0.06).translate(0, 2.3, 0), frame);
  mast.position.set(x, DECK + 12.25, z - 1.5);
  for (const [dx, dz] of [[-2.6, -2.6], [2.6, -2.6], [2.6, 2.6]] as const) {
    const cable = new THREE.Mesh(mast.geometry, frame);
    cable.position.set(x + dx, DECK + 12.25, z - 1.5 + dz);
    group.add(cable);
  }
  mast.position.x -= 2.6;
  mast.position.z += 2.6;
  group.add(cube, mast);
  let drawn = -1;
  return {
    object: group,
    step: () => {
      if (drawn === screenVersion) return;
      drawn = screenVersion;
      drawScreen(g, screen);
      tex.needsUpdate = true;
    },
    dispose: () => {
      cube.geometry.dispose();
      mast.geometry.dispose();
      face.dispose();
      frame.dispose();
      tex.dispose();
    },
  };
}

// ————————————————————————————————————————————— Construction

export function* verriereExtras(c: SiteContext): Generator<void> {
  // Box des équipes nationales, au fond du centre (côté sud), ouverts vers la piste du milieu.
  const nations = ['FR', 'BE', 'NL', 'IT', 'DE', 'CO'];
  nations.forEach((code, i) => c.mesh.put(teamBox(code), x - 26.5 + i * 10.6, DECK, z - 13.4, 0, 1, 1, 1, WHITE));
  yield;
  // Podium au bout du centre, derny garée à côté.
  c.mesh.put(podium(), x + 33, DECK, z + 1.5, -Math.PI / 2, 1, 1, 1, WHITE);
  c.mesh.put(dernyTemplate(false), x + 30.5, DECK, z - 4.8, 0.3, 1, 1, 1, WHITE);
  c.mesh.put(dernyTemplate(false), x + 32.2, DECK, z - 5.3, 0.3, 1, 1, 1, WHITE);
  // Cabine des commentateurs au-dessus du haut des gradins de la ligne d'arrivée (côté +z), face à la piste
  // (gradins : verriereHall.ts, 12 rangs de 0,95 m et 0,5 m depuis la balustrade).
  // Sans ombre portée : la salle est couverte, le soleil n'y entre pas (verriereHall.ts).
  const booth = new MeshBuilder(2048);
  booth.put(commentaryBooth(), x - 1, verriereHeight(x - 1, VERRIERE_OUTER) + 0.82 + 11 * 0.5 + 1.4, z + radius + VERRIERE_OUTER + 12 * 0.95 - 1.4, Math.PI, 1, 1, 1, WHITE);
  const boothGeo = booth.geometry();
  if (boothGeo) {
    const m = new THREE.Mesh(boothGeo, c.mat);
    m.name = 'verriere-cabine';
    m.receiveShadow = true;
    c.moving.push({ object: m, step: () => {}, dispose: () => boothGeo.dispose() });
  }
  c.flush();
  yield;
  const boards = adBoards();
  if (boards) c.moving.push({ object: boards, step: () => {}, dispose: () => { boards.geometry.dispose(); const m = boards.material as THREE.MeshStandardNodeMaterial; m.map?.dispose(); m.dispose(); } });
  const scr = bigScreen();
  if (scr) c.moving.push(scr);
}
