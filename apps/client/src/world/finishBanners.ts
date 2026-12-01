import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { climbCategory, climbCategoryLabel, komPoints, type RouteTrack } from '@allezrobert/shared';
import { groundChange, settleWhileVisible } from './groundSettle.ts';
import { raceTrussParts } from './raceTruss.ts';
import { isVerriereRoute } from './lands/verriereTrack.ts';

type Kind = 'finish' | 'start' | 'km10' | 'km1' | 'summit' | 'komStart' | 'sprintStart' | 'sprintEnd' | 'split';

/** Sommet d'une côte classée : nom, catégorie et points du classement de la montagne. */
interface Summit {
  name: string;
  category: string;
  points: string;
}

/** Texture d'une banderole en travers de la route (`ratio` = largeur / hauteur). */
function bannerTexture(kind: Kind, ratio: number, summit?: Summit, label = 'ARRIVÉE'): THREE.CanvasTexture {
  const H = 256;
  const W = Math.round(H * ratio);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const font = (px: number) => `900 ${px}px "DIN Alternate", "Arial Black", Impact, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (kind === 'finish' || kind === 'start') {
    ctx.fillStyle = '#111c2c';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#f6c642';
    ctx.fillRect(0, H - 11, W, 11);
    ctx.fillRect(W * 0.035, H * 0.18, 8, H * 0.61);
    for (let i = 0; i < 3; i++) {
      const x = W * 0.91 + i * W * 0.019;
      ctx.beginPath();
      ctx.moveTo(x, H * 0.24);
      ctx.lineTo(x + 9, H * 0.24);
      ctx.lineTo(x - 25, H * 0.73);
      ctx.lineTo(x - 34, H * 0.73);
      ctx.fill();
    }
    ctx.font = font(40);
    ctx.fillText('ALLEZ ROBERT !', W * 0.16, H * 0.48, W * 0.2);
    ctx.fillStyle = '#f8f6ec';
    ctx.font = font(summit ? 115 : 151);
    ctx.fillText(label, W * 0.56, H * (summit ? 0.37 : 0.5), W * 0.56);
    if (summit) {
      ctx.font = font(48);
      ctx.fillText(`${summit.name.toUpperCase()} · ${summit.category.toUpperCase()} · ${summit.points}`, W * 0.56, H * 0.75, W * 0.59);
    }
  } else if (kind === 'summit' && summit) {
    // Maillot à pois : fond blanc, pois rouges, bandeau central lisible.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#d4141c';
    for (let row = 0, y = 20; y < H + 30; row++, y += 52) for (let x = row % 2 ? 0 : 26; x < W + 30; x += 52) {
      ctx.beginPath();
      ctx.arc(x, y, 17, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.93)';
    ctx.fillRect(W * 0.04, H * 0.12, W * 0.92, H * 0.76);
    ctx.fillStyle = '#d4141c';
    ctx.font = font(96);
    ctx.fillText(`SOMMET · ${summit.category.toUpperCase()}`, W / 2, H * 0.32, W * 0.88);
    ctx.fillStyle = '#111';
    ctx.font = font(70);
    ctx.fillText(summit.name.toUpperCase(), W / 2, H * 0.58, W * 0.88);
    ctx.fillStyle = '#d4141c';
    ctx.font = font(52);
    ctx.fillText(summit.points, W / 2, H * 0.79, W * 0.88);
  } else if (kind === 'komStart' || kind === 'sprintStart' || kind === 'sprintEnd') {
    // Départ de KOM (rouge), départ et ligne de sprint (vert) : titre, nom du segment en dessous.
    const kom = kind === 'komStart';
    ctx.fillStyle = kom ? '#e5322d' : '#22a04b';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, 12);
    ctx.fillRect(0, H - 12, W, 12);
    ctx.font = font(118);
    ctx.fillText(kom ? 'DÉPART KOM' : kind === 'sprintStart' ? 'DÉPART SPRINT' : 'SPRINT', W / 2, H * 0.4, W * 0.9);
    ctx.font = font(62);
    ctx.fillText((summit?.name ?? label).toUpperCase(), W / 2, H * 0.78, W * 0.9);
  } else if (kind === 'split') {
    // Intermédiaire du contre-la-montre (orange) : numéro du pointage, « CHRONO » en dessous.
    ctx.fillStyle = '#f08a1c';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, 12);
    ctx.fillRect(0, H - 12, W, 12);
    ctx.font = font(118);
    ctx.fillText(label, W / 2, H * 0.4, W * 0.9);
    ctx.font = font(62);
    ctx.fillText('CONTRE-LA-MONTRE', W / 2, H * 0.78, W * 0.9);
  } else {
    ctx.fillStyle = kind === 'km1' ? '#c8102e' : '#1f4f9c';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, 14);
    ctx.fillRect(0, H - 14, W, 14);
    ctx.font = font(150);
    ctx.fillText(kind === 'km1' ? '1 KM' : '10 KM', W / 2, H * 0.4, W * 0.9);
    ctx.font = font(70);
    ctx.fillText('DE L’ARRIVÉE', W / 2, H * 0.8, W * 0.9);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Triangle rouge de la flamme rouge (1 km), suspendu au milieu du portique. */
function flameGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const v = new Float32Array([-0.55, 0, 0, 0.55, 0, 0, 0, -1.1, 0]);
  g.setAttribute('position', new THREE.BufferAttribute(v, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  return g;
}

/**
 * Portiques en travers de la route comme dans les vraies courses : banderole « 10 km » et
 * banderole « 1 km » avec la flamme rouge au-dessus de la chaussée, puis le portique d'arrivée.
 * Posés sur la route, face aux coureurs qui arrivent.
 */
export class FinishBanners {
  readonly group = new THREE.Group();
  /** Panneau côté arrivée de l'arche d'une boucle : « ARRIVÉE » au dernier tour, sinon les kilomètres parcourus. */
  private loopFront: { mat: THREE.MeshStandardNodeMaterial; ratio: number; text: string } | null = null;
  private lapLengthM = 0;

  /**
   * Boucle de plusieurs tours : à chaque passage de la ligne, « ARRIVÉE » seulement au dernier tour ;
   * avant, la distance parcourue (`lap` = tour en cours, 1 à `laps`). `laps` absent : sortie libre, jamais « ARRIVÉE ».
   */
  setLap(lap: number, laps?: number): void {
    const lf = this.loopFront;
    if (!lf) return;
    const text = laps !== undefined && lap >= laps ? 'ARRIVÉE' : `${((lap * this.lapLengthM) / 1000).toFixed(1).replace('.', ',')} KM`;
    if (text === lf.text) return;
    lf.text = text;
    lf.mat.map?.dispose();
    lf.mat.map = lf.mat.emissiveMap = bannerTexture('finish', lf.ratio, undefined, text);
    lf.mat.needsUpdate = true;
  }

  /**
   * `blocked` : premier bâtiment sur un segment (fraction 0–1 ou null, voir BuildingFootprints.firstHit) ; sert à
   * rétrécir l'arche dans une rue étroite, sinon un montant disparaît dans la façade (l'arche semble coupée).
   */
  constructor(track: RouteTrack, groundAt: (x: number, z: number) => number, blocked?: (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => number | null, opts: { splitsM?: readonly number[] } = {}) {
    this.group.name = 'finish-banners';
    if (isVerriereRoute(track.route.id)) return;
    const len = track.length;
    this.lapLengthM = len;
    // Boucle : une seule arche, départ et arrivée ; sinon une arche de départ 6 m après la ligne de départ.
    const loop = track.route.loop;
    const spots: Array<{ d: number; kind: Kind; summit?: Summit; label?: string; backLabel?: string }> = [{ d: len - 0.5, kind: 'finish', label: 'ARRIVÉE', backLabel: loop ? 'DÉPART' : 'ARRIVÉE' }];
    if (!loop) spots.push({ d: 6, kind: 'start', label: 'DÉPART', backLabel: 'DÉPART' });
    if (len > 3000) spots.push({ d: len - 1000, kind: 'km1' });
    if (len > 15000) spots.push({ d: len - 10000, kind: 'km10' });
    // Contre-la-montre : arche orange à chaque intermédiaire (mêmes distances que les temps annoncés).
    (opts.splitsM ?? []).forEach((d, i) => spots.push({ d, kind: 'split', label: `INTERMÉDIAIRE ${i + 1}` }));
    // Sommet de chaque côte, comme les banderoles du Grand Prix de la montagne.
    for (const seg of track.route.segments) {
      if (seg.kind !== 'kom') continue;
      const cat = climbCategory(seg);
      const pts = komPoints(cat);
      const summit = { name: seg.name, category: climbCategoryLabel(cat), points: `GRIMPEUR : ${pts.join(' · ')} PTS` };
      const finish = spots[0]!;
      if (!loop && Math.abs(seg.endM - finish.d) < 1.5 && !finish.summit) finish.summit = summit;
      else spots.push({ d: seg.endM, kind: 'summit', summit });
    }
    // Départ des KOM, départ et ligne des sprints.
    for (const seg of track.route.segments) {
      if (seg.kind === 'kom' && seg.startM > 8) spots.push({ d: seg.startM, kind: 'komStart', label: seg.name });
      if (seg.kind === 'sprint') {
        if (seg.startM > 8) spots.push({ d: seg.startM, kind: 'sprintStart', label: seg.name });
        spots.push({ d: seg.endM, kind: 'sprintEnd', label: seg.name });
      }
    }
    const half = track.route.roadWidthM / 2;
    const span = half + 1.2; // poteaux à 1,2 m du bord de la chaussée
    const flameMat = new THREE.MeshStandardNodeMaterial({ color: '#d4141c', roughness: 0.6, side: THREE.DoubleSide });
    const legLength = 5;
    const beamDepth = 0.54;
    const footHeight = 0.28;
    const footHalf = 0.45;
    const legGeo = mergeGeometries(raceTrussParts(legLength, 0.48, 0.48))!;
    const footGeo = new THREE.BoxGeometry(2 * footHalf, footHeight, 0.88).translate(0, footHeight / 2, 0);
    const footMat = new THREE.MeshStandardNodeMaterial({ color: '#63676b', roughness: 0.9 });
    const steel = new THREE.MeshStandardNodeMaterial({ color: '#aabac4', metalness: 0.5, roughness: 0.48 });
    const housing = new THREE.MeshStandardNodeMaterial({ color: '#20262b', roughness: 0.72 });
    const lens = new THREE.MeshStandardNodeMaterial({ color: '#e8e2c9', emissive: '#ad9053', emissiveIntensity: 0.28, roughness: 0.5 });
    for (const { d, kind, summit, label, backLabel } of spots) {
      const p = track.positionAt(d, 0);
      const ground = groundAt(p.x, p.z);
      const y = Number.isFinite(ground) ? ground : p.y;
      const g = new THREE.Group();
      g.name = `race-gantry-${kind}`;
      const H = kind === 'km1' || kind === 'km10' ? 5.05 : 5.2;
      const roadHalf = track.widthAt(d) / 2;
      const len2 = Math.hypot(p.dirX, p.dirZ) || 1;
      let hw = roadHalf + 1.1;
      if (blocked) {
        const reach = hw + footHalf + 0.1;
        for (const side of [-1, 1]) {
          // La façade peut être en biais : vérifier aux deux extrémités du socle.
          for (const along of [-footHalf, footHalf]) {
            const x = p.x + (along * p.dirX) / len2;
            const z = p.z + (along * p.dirZ) / len2;
            const hit = blocked(x, y + 1.5, z, x - (side * reach * p.dirZ) / len2, y + 1.5, z + (side * reach * p.dirX) / len2);
            if (hit !== null) hw = Math.min(hw, Math.max(hit * reach - footHalf - 0.08, roadHalf + footHalf + 0.06));
          }
        }
      }
      const beamY = H - 0.47;
      const beam = new THREE.Mesh(mergeGeometries(raceTrussParts(2 * hw + 0.53, 0.8, beamDepth))!, steel);
      beam.position.set(hw + 0.265, beamY, 0);
      beam.rotation.z = Math.PI / 2;
      beam.castShadow = true;
      g.add(beam);
      const feet: Array<{ x: number; z: number; leg: THREE.Mesh; foot: THREE.Mesh }> = [];
      for (const sx of [-1, 1]) {
        // Axe x local de l'arche après rotation (voir g.rotation.y plus bas) : (−dirZ, dirX) normalisé.
        const fx = p.x + (sx * hw * -p.dirZ) / len2;
        const fz = p.z + (sx * hw * p.dirX) / len2;
        const leg = new THREE.Mesh(legGeo, steel);
        leg.position.x = sx * hw;
        leg.castShadow = true;
        const foot = new THREE.Mesh(footGeo, footMat);
        foot.position.x = sx * hw;
        foot.receiveShadow = true;
        g.add(leg, foot);
        feet.push({ x: fx, z: fz, leg, foot });
      }
      // Sol mesuré à la construction, puis de nouveau tant que l'arche est à l'écran : la tuile pouvait ne pas
      // être chargée (arche posée à l'altitude de l'itinéraire) ou être remplacée par un maillage plus fin.
      const settle = () => {
        const yc = groundChange(g.position.y, groundAt(p.x, p.z));
        if (yc !== null) g.position.y = yc;
        for (const f of feet) {
          const fg = groundAt(f.x, f.z);
          const base = Number.isFinite(fg) ? THREE.MathUtils.clamp(fg - g.position.y, -30, beamY - footHeight - 0.1) : 0;
          f.foot.position.y = base;
          f.leg.position.y = base + footHeight;
          f.leg.scale.y = (beamY - f.leg.position.y) / legLength;
        }
      };
      settleWhileVisible(beam, settle);
      const bw = 2 * hw - 0.8;
      const bh = 1.06;
      const fascia = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, beamDepth + 0.06), housing);
      fascia.position.y = beamY;
      fascia.castShadow = true;
      g.add(fascia);
      const makePanel = (text?: string): THREE.MeshStandardNodeMaterial => {
        const map = bannerTexture(kind, bw / bh, summit, text);
        const lit = kind === 'start' || kind === 'finish';
        return new THREE.MeshStandardNodeMaterial({
          map, roughness: 0.7,
          ...(lit ? { emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.32 } : {}),
        });
      };
      const bannerMat = makePanel(label);
      if (kind === 'finish' && loop) this.loopFront = { mat: bannerMat, ratio: bw / bh, text: label ?? '' };
      // Verso : sur une boucle, les coureurs qui viennent de partir voient « DÉPART », ceux qui arrivent « ARRIVÉE ».
      const backMat = backLabel && backLabel !== label ? makePanel(backLabel) : bannerMat;
      const front = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), bannerMat);
      front.position.set(0, beamY, beamDepth / 2 + 0.034);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), backMat);
      back.position.set(0, beamY, -beamDepth / 2 - 0.034);
      back.rotation.y = Math.PI;
      g.add(front, back);
      if (kind === 'start' || kind === 'finish') {
        const mounts: THREE.BufferGeometry[] = [];
        const lenses: THREE.BufferGeometry[] = [];
        for (const fraction of [-0.77, -0.26, 0.26, 0.77]) {
          mounts.push(new THREE.BoxGeometry(0.31, 0.17, 0.24).translate(hw * fraction, beamY - bh / 2 - 0.055, 0.14));
          lenses.push(new THREE.BoxGeometry(0.24, 0.025, 0.18).translate(hw * fraction, beamY - bh / 2 - 0.144, 0.14));
        }
        g.add(new THREE.Mesh(mergeGeometries(mounts)!, housing), new THREE.Mesh(mergeGeometries(lenses)!, lens));
      }
      if (kind === 'km1') {
        const flame = new THREE.Mesh(flameGeometry(), flameMat);
        flame.position.set(0, beamY - bh / 2 - 0.1, 0);
        g.add(flame);
      }
      g.position.set(p.x, y, p.z);
      // Face vers les coureurs : la normale pointe à l'opposé de la direction de marche.
      g.rotation.y = Math.atan2(-p.dirX, -p.dirZ);
      settle();
      this.group.add(g);
    }
    this.addFlags(track, groundAt, span);
  }

  /**
   * Haies de drapeaux des deux côtés de la route sur 40 m autour du départ et de l'arrivée de chaque KOM
   * (rouges et blancs) et sprint (verts et blancs), comme dans les courses : un seul maillage, couleurs par
   * sommet, drapeaux légèrement tournés vers la route.
   */
  private addFlags(track: RouteTrack, groundAt: (x: number, z: number) => number, span: number): void {
    const parts: THREE.BufferGeometry[] = [];
    const paint = (g: THREE.BufferGeometry, hex: string) => {
      const n = g.getAttribute('position').count;
      const c = new THREE.Color(hex);
      const cols = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.toArray(cols, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      return g;
    };
    // Pied de chaque drapeau et ses sommets dans le maillage fusionné (premier sommet, nombre) : re-posé plus tard.
    const bases: Array<{ x: number; z: number; y: number; start: number; count: number }> = [];
    let vertices = 0;
    for (const seg of track.route.segments) {
      if (seg.kind !== 'kom' && seg.kind !== 'sprint') continue;
      const colA = seg.kind === 'kom' ? '#e5322d' : '#22a04b';
      for (const at of [seg.startM, seg.endM]) {
        for (let d = at - 40; d <= at + 40; d += 6) {
          if (d < 2 || d > track.length - 2 || Math.abs(d - at) < 4) continue;
          for (const side of [-1, 1]) {
            const p = track.positionAt(d, side * (span + 1.4));
            const gy = groundAt(p.x, p.z);
            const y = Number.isFinite(gy) ? gy : p.y;
            const k = Math.round(d / 6) + (side > 0 ? 1 : 0);
            const col = k % 2 ? colA : '#f4f4f4';
            const yaw = Math.atan2(p.dirX, p.dirZ) + (side > 0 ? -Math.PI / 2 : Math.PI / 2) + 0.35 * side;
            const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(p.x, y, p.z);
            const pole = paint(new THREE.CylinderGeometry(0.03, 0.035, 3.2, 5).translate(0, 1.6, 0).toNonIndexed(), '#d8d8d8');
            const flag = paint(new THREE.BoxGeometry(0.02, 0.62, 0.95).translate(0, 2.8, -0.5).toNonIndexed(), col);
            let count = 0;
            for (const g of [pole, flag]) {
              g.deleteAttribute('uv');
              g.applyMatrix4(m);
              parts.push(g);
              count += g.getAttribute('position').count;
            }
            bases.push({ x: p.x, z: p.z, y, start: vertices, count });
            vertices += count;
          }
        }
      }
    }
    if (!parts.length) return;
    const merged = mergeGeometries(parts) as THREE.BufferGeometry;
    const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
    mat.flatShading = true;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = 'segment-flags';
    mesh.castShadow = true;
    // Mâts posés sur le sol affiché dès qu'il est connu (tuile chargée après coup, maillage plus fin).
    const pos = merged.getAttribute('position') as THREE.BufferAttribute;
    settleWhileVisible(mesh, () => {
      let moved = false;
      for (const b of bases) {
        const y = groundChange(b.y, groundAt(b.x, b.z));
        if (y === null) continue;
        const dy = y - b.y;
        for (let i = b.start; i < b.start + b.count; i++) pos.setY(i, pos.getY(i) + dy);
        b.y = y;
        moved = true;
      }
      if (!moved) return;
      pos.needsUpdate = true;
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
    });
    this.group.add(mesh);
  }
}
