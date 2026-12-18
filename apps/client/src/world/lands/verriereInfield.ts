import { POLY_SPONSORS } from '../polySponsors.ts';
import * as THREE from 'three/webgpu';
import { Color } from 'three/webgpu';
import { dernyTemplate } from '../derny.ts';
import { box, MeshBuilder, part, prism, template, type Template } from '../lowPolyKit.ts';
import type { SiteContext } from '../polySites.ts';
import { bikeStand, figure, seatedRider, trackBike } from './verrierePeople.ts';
import { VERRIERE_FLOOR, VERRIERE_OUTER, VERRIERE_RING, verriereHeight } from './verriereTrack.ts';

/**
 * Vie du vélodrome de la Verrière, autour des épreuves de piste (game/trackEvent.ts) : stands des équipes nationales au
 * centre, ouverts sur la piste, podium, derny garée, cabine des commentateurs en haut de la tribune,
 * bandeaux de sponsors sur la balustrade (enseignes parodiques, world/polySponsors.ts) et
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

/**
 * Stand d'une équipe nationale (6,4 × 3,4 m), ouvert sur la piste (+z) : mur du fond au drapeau encadré, deux vélos
 * (un sur pied d'atelier avec son mécanicien, un contre la cloison), coureur assis, entraîneur chronomètre en main.
 */
export function teamBox(code: string, k: number): Template {
  const f = FLAGS[code] ?? FLAGS.FR!;
  const strong = f.bands.filter((b) => b !== '#ffffff' && b !== '#1d1d1b' && b !== '#000000');
  const team = strong[0] ?? '#0055a4', trim = strong[strong.length - 1] ?? team;
  const skins = ['#eac39d', '#cc966f', '#9c694d', '#eac39d', '#684936', '#cc966f'], hairs = ['#3a2a1e', '#1d1a18', '#7a5230', '#c79a55'];
  const skin = (i: number) => skins[(k + i) % skins.length]!, hair = (i: number) => hairs[(k + i) % hairs.length]!;
  const at = (list: THREE.BufferGeometry[], dx: number, dz: number, yaw = 0) => list.map((g) => g.rotateY(yaw).translate(dx, 0.05, dz));
  const wall = '#26333f', metal = '#aab2b8';
  return template([
    // Estrade, liseré à la couleur de l'équipe côté piste.
    part(box(6.4, 0.05, 3.4, 0, 0.025, 0), '#39485a'),
    part(box(6.4, 0.055, 0.14, 0, 0.0275, 1.66), team),
    // Mur du fond : deux bandes de couleur, bandeau haut, drapeau dans un cadre clair (devant et derrière).
    part(box(6.4, 2.3, 0.1, 0, 1.15, -1.65), wall),
    part(box(6.44, 0.26, 0.14, 0, 2.3, -1.65), team),
    part(box(6.42, 0.08, 0.12, 0, 2.12, -1.65), trim),
    ...[-1, 1].map((s) => part(box(2.1, 1.16, 0.03, 0, 1.4, -1.65 + s * 0.065), '#8e99a3')),
    ...flagParts(code, 1.98, 1.04, 1.4, -1.57),
    ...flagParts(code, 1.98, 1.04, 1.4, -1.73),
    // Cloisons basses qui descendent vers la piste, poteaux et lisse.
    ...[-1, 1].flatMap((s) => [
      part(box(0.06, 0.9, 3.2, s * 3.17, 0.45, -0.05), wall),
      part(box(0.08, 0.07, 3.24, s * 3.17, 0.93, -0.05), team),
      part(prism(0.035, 0.035, 0, 2.44, 6, s * 3.17, -1.6), metal),
      part(prism(0.03, 0.03, 0, 0.98, 6, s * 3.17, 1.56), metal),
    ]),
    // Roues de rechange accrochées au mur.
    ...[1.55, 2.3].map((dx) => part(new THREE.TorusGeometry(0.31, 0.024, 4, 18).translate(dx, 1.42, -1.55), '#17191c')),
    part(new THREE.CylinderGeometry(0.3, 0.3, 0.02, 18).rotateX(Math.PI / 2).translate(2.3, 1.42, -1.55), '#39424b'),
    part(new THREE.CylinderGeometry(0.09, 0.09, 0.03, 10).rotateX(Math.PI / 2).translate(2.3, 1.42, -1.55), team),
    // Vélo sur pied d'atelier, de profil vu de la piste, et son mécanicien derrière, face à la piste.
    ...at([...trackBike(team, trim, 0.42), ...bikeStand(0.42)], -1.75, 0.45, Math.PI / 2),
    ...at(figure({ skin: skin(0), pants: '#2c3340', top: '#3d4a57', hair: hair(0), cap: team, pose: 'work' }), -1.6, -0.12),
    // Second vélo contre la cloison.
    ...at(trackBike(trim, team, 0), 2.75, 0.1),
    // Servante d'atelier, caisse et bidons.
    part(box(0.62, 0.72, 0.42, -2.65, 0.45, -1.2), '#b8312f'),
    ...[0.28, 0.47, 0.66].map((y) => part(box(0.54, 0.02, 0.02, -2.65, y, -0.98), '#e8e2d2')),
    part(box(0.66, 0.04, 0.46, -2.65, 0.83, -1.2), '#2b2f33'),
    ...[0, 1, 2].map((i) => part(prism(0.035, 0.035, 0.85, 1.02, 6, -2.82 + i * 0.13, -1.2), i % 2 ? team : '#f2f2f0')),
    // Coureur assis et entraîneur, tournés vers la piste.
    ...at(seatedRider(team, '#ffffff', skin(1), hair(1)), 0.35, -0.55),
    ...at(figure({ skin: skin(2), pants: '#c9b48a', top: trim === team ? '#f2f2f0' : trim, hair: hair(2), pose: k % 2 ? 'crossed' : 'watch' }), 1.35, 0.85),
  ]);
}

/** Podium en trois marches (2 – 1 – 3), dossier aux couleurs du vélodrome. */
export function podium(): Template {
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
export function commentaryBooth(): Template {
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
      ...figure({ skin: i ? '#cc966f' : '#eac39d', pants: '#2c3340', top: i ? '#2b4f7a' : '#7a2b2b', hair: i ? '#1d1a18' : '#7a5230', pose: 'work' }).map((g) => g.scale(1, 0.82, 1).translate(dx, 0, 0.2)),
      part(box(0.36, 0.06, 0.06, dx, 1.42, 0.27), '#111111'),
      part(box(0.1, 0.3, 0.08, dx, 1.2, 0.62), '#3a3a3a'),
      part(box(0.38, 0.26, 0.03, dx, 1.22, 0.55).rotateX(-0.4), '#121417'),
    ]),
  ]);
}

// ————————————————————————————————————————————— Bandeaux de sponsors

/** Les mêmes enseignes parodiques que sur les routes du monde Poly : nom, slogan, fond, encre, accent. */
export const SPONSORS: ReadonlyArray<readonly [string, string, string, string, string]> = [['ALLEZ ROBERT !', '', '#14202c', '#ffd23f', '#ffd23f'], ...POLY_SPONSORS];
const SLOT_H = 128;

export function sponsorAtlas(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = SLOT_H * SPONSORS.length;
  const g = cv.getContext('2d');
  if (!g) return null;
  SPONSORS.forEach(([name, slogan, bg, fg, accent], i) => {
    const y = i * SLOT_H;
    g.fillStyle = bg;
    g.fillRect(0, y, 1024, SLOT_H);
    g.fillStyle = accent;
    g.fillRect(0, y, 1024, 8);
    g.fillRect(0, y + SLOT_H - 8, 1024, 8);
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.fillStyle = fg;
    g.font = '900 84px "Arial Black", Arial, sans-serif';
    // Nom en grand à gauche, slogan sur deux lignes à droite, dans la couleur d'accent.
    g.fillText(name, slogan ? 345 : 512, y + SLOT_H / 2 + 3, slogan ? 600 : 960);
    if (slogan) {
      const words = slogan.split(' ');
      let cut = 1;
      for (let k = 1; k < words.length; k++) if (Math.abs(words.slice(0, k).join(' ').length - slogan.length / 2) < Math.abs(words.slice(0, cut).join(' ').length - slogan.length / 2)) cut = k;
      g.fillStyle = accent;
      g.font = '800 38px Arial, sans-serif';
      g.fillText(words.slice(0, cut).join(' '), 835, y + SLOT_H / 2 - 19, 330);
      g.fillText(words.slice(cut).join(' '), 835, y + SLOT_H / 2 + 24, 330);
    }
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
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ map, color: 0xd2d2d2, roughness: 0.85, metalness: 0 }));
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
  /** Classement en direct (quatre lignes au plus) : place, nom, valeur. */
  rows?: Array<{ rank: number; name: string; value: string; me?: boolean }>;
}

let IDLE: VerriereScreen = { title: 'VÉLODROME DE LA VERRIÈRE', big: '250 m', lines: ['Val des Lanternes'] };
let screen: VerriereScreen = IDLE;
let screenVersion = 0;

/** Ce que montre l'écran géant (null = écran d'accueil). Appelé par l'épreuve en cours. */
export function setVerriereScreen(next: VerriereScreen | null): void {
  const s = next ?? IDLE;
  const flat = (v: VerriereScreen) => [v.title, v.big, v.tone, ...v.lines, ...(v.rows ?? []).flatMap((r) => [r.rank, r.name, r.value])].join('|');
  if (flat(s) === flat(screen)) return;
  screen = s;
  screenVersion++;
}

/** Écran d'accueil du vélodrome où l'on roule (nom et longueur de la piste). */
export function setScreenVenue(title: string, big: string): void {
  const showing = screen === IDLE;
  IDLE = { title, big, lines: ['Val des Lanternes'] };
  if (showing) {
    screen = IDLE;
    screenVersion++;
  }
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
  const rows = s.rows?.slice(0, 4) ?? [];
  g.fillStyle = s.tone === 'bell' ? '#ff5a4a' : '#ffd23f';
  if (rows.length) {
    // Classement en direct : le chiffre en bandeau, puis une ligne par coureur.
    g.font = '800 62px system-ui, sans-serif';
    g.fillText(s.big, W / 2, 98, W - 30);
    rows.forEach((r, i) => {
      const y = 152 + i * 39;
      if (r.me) {
        g.fillStyle = '#ffd23f';
        g.fillRect(10, y - 18, W - 20, 37);
      }
      g.fillStyle = r.me ? '#0b1118' : '#f2f5f8';
      g.font = '800 31px system-ui, sans-serif';
      g.textAlign = 'left';
      g.fillText(String(r.rank), 22, y + 1, 40);
      g.fillText(r.name, 66, y + 1, W - 230);
      g.textAlign = 'right';
      g.fillText(r.value, W - 20, y + 1, 140);
    });
    return;
  }
  g.font = '800 120px system-ui, sans-serif';
  g.fillText(s.big, W / 2, 140, W - 30);
  g.fillStyle = '#dfe6ef';
  g.font = '700 34px system-ui, sans-serif';
  s.lines.slice(0, 2).forEach((l, i) => g.fillText(l, W / 2, 228 + i * 40, W - 30));
}

/** Écran en direct (une texture par panneau), redessiné quand l'épreuve en cours change. */
export function liveScreen(): { material: THREE.MeshStandardNodeMaterial; step: () => void; dispose: () => void } | null {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 300;
  const g = cv.getContext('2d');
  if (!g) return null;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  // Écran lumineux : il se voit dans l'ombre de la tribune et de nuit.
  const material = new THREE.MeshStandardNodeMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.85, roughness: 0.6 });
  let drawn = -1;
  return {
    material,
    step: () => {
      if (drawn === screenVersion) return;
      drawn = screenVersion;
      drawScreen(g, screen);
      tex.needsUpdate = true;
    },
    dispose: () => {
      material.dispose();
      tex.dispose();
    },
  };
}

function bigScreen(): { object: THREE.Object3D; step: () => void; dispose: () => void } | null {
  const live = liveScreen();
  if (!live) return null;
  const face = live.material;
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
  return {
    object: group,
    step: live.step,
    dispose: () => {
      cube.geometry.dispose();
      mast.geometry.dispose();
      frame.dispose();
      live.dispose();
    },
  };
}

// ————————————————————————————————————————————— Construction

export function* verriereExtras(c: SiteContext): Generator<void> {
  // Stands des équipes nationales le long de la ligne droite opposée, ouverts sur la piste.
  const nations = ['FR', 'BE', 'NL', 'IT', 'DE', 'CO'];
  nations.forEach((code, i) => c.mesh.put(teamBox(code, i), x - 26.5 + i * 10.6, DECK, z - 13.4, Math.PI, 1, 1, 1, WHITE));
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
