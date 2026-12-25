import * as THREE from 'three/webgpu';
import { attribute, float, mix, texture, uniform, uv, vec3 } from 'three/tsl';
import { LOW_POLY } from '../engine/style.ts';
import { CURB_H, type StreetIndex } from './sidewalks.ts';
import { TRADES, boardY, type Shop } from './shopPlan.ts';

/**
 * Enseignes des boutiques (shopPlan.ts) : bandeau au nom de la boutique au-dessus de la vitrine et, pour quelques métiers,
 * enseigne en drapeau (croix de pharmacie, carotte de tabac…) qui se voit de loin en roulant. Un maillage par tuile et un
 * seul atlas (lettres et dessins) pour tout le monde : chaque lettre est un rectangle opaque du bandeau, qui mêle la
 * couleur du fond et celle de l'encre ; au loin les mipmaps les fondent, sans scintiller.
 */

/** `?enseignes=0` : anciennes lettres illisibles du nuanceur (buildings.ts), pour comparer. */
export const SHOP_SIGNS = !LOW_POLY && typeof document !== 'undefined' && new URLSearchParams(location.search).get('enseignes') !== '0';

const CELL = 64;
const COLS = 16;
const ROWS = 8;
const LETTERS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŒÆÑÁÍÓÚÃÕß&'’-–.,!?/+()°\":";
const ICONS = ['croissant', 'cup', 'cutlery', 'cross', 'carrot', 'flower', 'scissors', 'book', 'glasses', 'bike'] as const;

/** Rectangle de l'atlas (u0, v0, u1, v1) et largeur rapportée à la hauteur du bandeau. */
export interface Glyph {
  uv: readonly [number, number, number, number];
  width: number;
}
export type Glyphs = (key: string) => Glyph;

/** Bandeau et drapeau (m). */
const BOARD_H = 0.52;
const BOARD_OUT = 0.07;
const BLADE = 0.62;

class Sink {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uvs: number[] = [];
  readonly back: number[] = [];
  readonly ink: number[] = [];

  /** Rectangle vu de face : coin bas gauche, vecteurs vers la droite et vers le haut. */
  quad(o: THREE.Vector3, r: THREE.Vector3, up: number, n: THREE.Vector3, [u0, v0, u1, v1]: Glyph['uv'], back: THREE.Color, ink: THREE.Color): void {
    const P = [
      [o.x, o.y, o.z, u0, v0], [o.x + r.x, o.y + r.y, o.z + r.z, u1, v0], [o.x + r.x, o.y + r.y + up, o.z + r.z, u1, v1], [o.x, o.y + up, o.z, u0, v1],
    ] as const;
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const p = P[k] as (typeof P)[number];
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n.x, n.y, n.z);
      this.uvs.push(p[3], p[4]);
      this.back.push(back.r, back.g, back.b);
      this.ink.push(ink.r, ink.g, ink.b);
    }
  }

  geometry(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setAttribute('signBack', new THREE.Float32BufferAttribute(this.back, 3));
    g.setAttribute('signInk', new THREE.Float32BufferAttribute(this.ink, 3));
    g.computeBoundingSphere();
    return g;
  }
}

const NO_INK = (g: Glyphs): Glyph['uv'] => {
  // Milieu de l'espace : une case vide.
  const [u0, v0, u1, v1] = g(' ').uv;
  return [(u0 + u1) / 2, (v0 + v1) / 2, (u0 + u1) / 2, (v0 + v1) / 2];
};

/** Enseignes d'une tuile (repère du monde). */
export function buildShopSigns(shops: readonly Shop[], street: Pick<StreetIndex, 'inBuilding'>, groundAt: (x: number, z: number) => number, glyphs: Glyphs): THREE.BufferGeometry | null {
  const sink = new Sink();
  const plain = NO_INK(glyphs);
  for (const s of shops) {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    const mx = (s.ax + s.bx) / 2;
    const mz = (s.az + s.bz) / 2;
    const dx = (s.bx - s.ax) / len;
    const dz = (s.bz - s.az) / len;
    let nx = -dz;
    let nz = dx;
    if (street.inBuilding(mx + nx * 0.6, mz + nz * 0.6)) {
      nx = -nx;
      nz = -nz;
      // Mur pris entre deux bâtiments : personne ne verrait l'enseigne.
      if (street.inBuilding(mx + nx * 0.6, mz + nz * 0.6)) continue;
    }
    const g = groundAt(mx + nx * 0.5, mz + nz * 0.5);
    if (!Number.isFinite(g)) continue;
    const look = TRADES[s.trade];
    const board = new THREE.Color(look.board);
    const ink = new THREE.Color(look.ink);
    const y = g + CURB_H + boardY(s.rdc);
    const n = new THREE.Vector3(nx, 0, nz);
    // De gauche à droite pour qui regarde la façade.
    const rx = nz;
    const rz = -nx;
    const L = len - 0.3;
    const at = (a: number, out: number, h: number) => new THREE.Vector3(mx + rx * a + nx * out, h, mz + rz * a + nz * out);
    const run = (w: number) => new THREE.Vector3(rx * w, 0, rz * w);
    const text = [...s.name.toLocaleUpperCase('fr')].map((c) => glyphs(c));
    const natural = text.reduce((t, c) => t + c.width, 0) * BOARD_H;
    // Nom trop long : lettres resserrées, puis plus basses (jamais illisibles).
    const k = Math.min(1, (L - 0.3) / natural);
    const h = BOARD_H * Math.min(1, Math.max(0.55, k * 1.25));
    const W = natural * k;
    const y0 = y + (BOARD_H - h) / 2;
    sink.quad(at(-L / 2, BOARD_OUT, y0), run((L - W) / 2), h, n, plain, board, ink);
    let a = -W / 2;
    for (const c of text) {
      const w = c.width * BOARD_H * k;
      sink.quad(at(a, BOARD_OUT, y0), run(w), h, n, c.uv, board, ink);
      a += w;
    }
    sink.quad(at(W / 2, BOARD_OUT, y0), run((L - W) / 2), h, n, plain, board, ink);
    // Tranche du bandeau : dessous et côtés, contre le mur.
    const edge = board.clone().multiplyScalar(0.6);
    for (const e of [-1, 1]) sink.quad(at((e * L) / 2, e < 0 ? 0 : BOARD_OUT, y0), new THREE.Vector3(nx * BOARD_OUT * -e, 0, nz * BOARD_OUT * -e), h, new THREE.Vector3(rx * e, 0, rz * e), plain, edge, edge);
    if (!look.icon) continue;
    // Drapeau, perpendiculaire à la façade, au bout du bandeau : une face pour chaque sens de la rue.
    const icon = glyphs(look.icon);
    const white = look.icon === 'cross';
    const b = white ? new THREE.Color('#0b8f45') : board;
    const c = white ? new THREE.Color('#f4fff6') : ink;
    const yb = y + BOARD_H + 0.12;
    const end = L / 2 - 0.1;
    for (const e of [-1, 1]) {
      const out0 = e < 0 ? 0.12 : 0.12 + BLADE;
      sink.quad(at(end + e * 0.03, out0, yb), new THREE.Vector3(nx * BLADE * -e, 0, nz * BLADE * -e), BLADE, new THREE.Vector3(rx * e, 0, rz * e), icon.uv, b, c);
    }
    for (const top of [0, 1]) sink.quad(at(end - 0.03, 0.12 + BLADE, yb + top * BLADE - 0.015), new THREE.Vector3(rx * 0.06, 0, rz * 0.06), 0.03, n, plain, b, b);
  }
  return sink.geometry();
}

/** Dessins des drapeaux, dans une case de 64 × 64. */
function drawIcon(c: CanvasRenderingContext2D, name: (typeof ICONS)[number]): void {
  c.lineWidth = 5;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const line = (...p: number[]) => {
    c.beginPath();
    c.moveTo(p[0] as number, p[1] as number);
    for (let i = 2; i < p.length; i += 2) c.lineTo(p[i] as number, p[i + 1] as number);
    c.stroke();
  };
  const ring = (x: number, y: number, r: number, a0 = 0, a1 = Math.PI * 2, fill = false) => {
    c.beginPath();
    c.arc(x, y, r, a0, a1);
    if (fill) c.fill();
    else c.stroke();
  };
  switch (name) {
    case 'cross':
      c.fillRect(25, 9, 14, 46);
      c.fillRect(9, 25, 46, 14);
      break;
    case 'carrot':
      // Losange allongé des débits de tabac.
      c.beginPath();
      for (const [x, y] of [[32, 5], [47, 32], [32, 59], [17, 32]] as const) c.lineTo(x, y);
      c.fill();
      break;
    case 'croissant':
      c.beginPath();
      c.arc(32, 40, 25, Math.PI, 0);
      c.quadraticCurveTo(48, 36, 32, 34);
      c.quadraticCurveTo(16, 36, 7, 40);
      c.fill();
      c.globalCompositeOperation = 'destination-out';
      c.lineWidth = 3;
      line(22, 16, 25, 34);
      line(42, 16, 39, 34);
      c.globalCompositeOperation = 'source-over';
      break;
    case 'cup':
      c.beginPath();
      c.moveTo(13, 26);
      c.lineTo(43, 26);
      c.quadraticCurveTo(42, 48, 28, 48);
      c.quadraticCurveTo(14, 48, 13, 26);
      c.fill();
      ring(44, 33, 7, -Math.PI / 2, Math.PI / 2);
      line(12, 54, 46, 54);
      line(23, 18, 23, 10);
      line(34, 18, 34, 10);
      break;
    case 'cutlery':
      line(22, 56, 22, 32);
      line(14, 10, 14, 26, 22, 32, 30, 26, 30, 10);
      line(22, 10, 22, 30);
      line(44, 56, 44, 10);
      c.beginPath();
      c.ellipse(44, 21, 7, 13, 0, 0, Math.PI * 2);
      c.fill();
      break;
    case 'flower':
      for (let i = 0; i < 5; i++) ring(32 + Math.sin((i * Math.PI * 2) / 5) * 12, 23 - Math.cos((i * Math.PI * 2) / 5) * 12, 8, 0, Math.PI * 2, true);
      line(32, 36, 32, 58);
      line(32, 52, 44, 44);
      break;
    case 'scissors':
      ring(19, 48, 8);
      ring(45, 48, 8);
      line(23, 41, 44, 9);
      line(41, 41, 20, 9);
      break;
    case 'book':
      line(32, 18, 32, 52);
      line(32, 18, 20, 13, 8, 16, 8, 50, 20, 47, 32, 52, 44, 47, 56, 50, 56, 16, 44, 13, 32, 18);
      break;
    case 'glasses':
      ring(18, 34, 11);
      ring(46, 34, 11);
      line(29, 32, 35, 32);
      break;
    case 'bike':
      c.lineWidth = 4;
      ring(16, 42, 11);
      ring(48, 42, 11);
      line(16, 42, 26, 24, 42, 24, 30, 42, 16, 42);
      line(30, 42, 24, 18, 20, 18);
      line(48, 42, 41, 17, 47, 17);
      break;
  }
}

let atlas: { map: THREE.CanvasTexture; glyphs: Glyphs } | null = null;
function signAtlas(): NonNullable<typeof atlas> {
  if (atlas) return atlas;
  const canvas = document.createElement('canvas');
  canvas.width = CELL * COLS;
  canvas.height = CELL * ROWS;
  const c = canvas.getContext('2d') as CanvasRenderingContext2D;
  c.fillStyle = c.strokeStyle = '#fff';
  c.textBaseline = 'alphabetic';
  const cells = new Map<string, Glyph>();
  const box = (k: number, x0: number, x1: number): Glyph['uv'] => {
    const cx = (k % COLS) * CELL;
    const cy = Math.floor(k / COLS) * CELL;
    return [(cx + x0) / canvas.width, 1 - (cy + CELL - 1) / canvas.height, (cx + x1) / canvas.width, 1 - (cy + 1) / canvas.height];
  };
  const letters = [...LETTERS];
  letters.forEach((ch, k) => {
    // Corps réduit pour que les capitales accentuées tiennent dans la case ; W et Œ resserrés.
    c.font = '700 42px Georgia, "Times New Roman", serif';
    const w = c.measureText(ch).width;
    const shown = Math.min(w, CELL - 10);
    c.save();
    c.translate((k % COLS) * CELL + CELL / 2, Math.floor(k / COLS) * CELL + 48);
    c.scale(shown / w, 1);
    c.fillText(ch, -w / 2, 0);
    c.restore();
    const half = shown / 2 + 2;
    cells.set(ch, { uv: box(k, CELL / 2 - half, CELL / 2 + half), width: (2 * half) / CELL });
  });
  ICONS.forEach((name, i) => {
    const k = letters.length + i;
    c.save();
    c.translate((k % COLS) * CELL, Math.floor(k / COLS) * CELL);
    drawIcon(c, name);
    c.restore();
    cells.set(name, { uv: box(k, 1, CELL - 1), width: 1 });
  });
  const map = new THREE.CanvasTexture(canvas);
  map.anisotropy = 8;
  const space = cells.get(' ') as Glyph;
  // Lettre d'un autre alphabet ou accent rare : sans son accent, sinon un blanc.
  const glyphs: Glyphs = (key) => cells.get(key) ?? cells.get(key.normalize('NFD').charAt(0)) ?? space;
  return (atlas = { map, glyphs });
}

export const shopGlyphs = (): Glyphs => signAtlas().glyphs;

/** `night` : 1 la nuit, les enseignes sont éclairées. */
export function createSignMaterial(night: ReturnType<typeof uniform<'float', number>>): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  const col = mix(attribute<'vec3'>('signBack', 'vec3'), attribute<'vec3'>('signInk', 'vec3'), texture(signAtlas().map, uv()).a);
  m.colorNode = col;
  m.emissiveNode = vec3(col).mul(float(night)).mul(0.55);
  m.roughness = 0.6;
  return m;
}
