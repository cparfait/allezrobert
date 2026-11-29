/**
 * Zone d'échauffement au départ (idée reprise d'icTrainer, où la vidéo attend la fin de l'échauffement) : un barnum
 * jaune à banderole « ZONE D'ÉCHAUFFEMENT », un tapis sous le vélo et quatre plots, posés autour du coureur sur le
 * bord droit de la chaussée. Le coureur y pédale sur place (RideSession.inPlace) jusqu'à la fin de l'échauffement,
 * puis s'élance ; la zone reste au départ comme un décor de village-départ.
 */
import * as THREE from 'three/webgpu';
import type { RouteTrack } from '@allezrobert/shared';
import { groundChange, settleWhileVisible } from './groundSettle.ts';

/** Banderole du barnum : texte noir sur fond jaune, liseré noir. */
function bannerTexture(text: string, ratio: number): THREE.CanvasTexture {
  const H = 128;
  const W = Math.round(H * ratio);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#14181f';
  ctx.fillRect(0, 0, W, 10);
  ctx.fillRect(0, H - 10, W, 10);
  ctx.font = `900 ${Math.round(H * 0.5)}px "DIN Alternate", "Arial Black", Impact, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, H / 2 + 3, W - 24);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export interface WarmupZoneOptions {
  /** Texte de la banderole (« ZONE D'ÉCHAUFFEMENT » ou « WARM-UP ZONE »). */
  label: string;
}

export class WarmupZone {
  readonly group = new THREE.Group();

  /**
   * `distM`, `lateral`, `dir` : où se tient le coureur (`lateral` comme `RideSession.lateral`, `dir` son sens de marche).
   * Le barnum est décalé vers l'extérieur pour laisser la voie de gauche libre.
   */
  constructor(track: RouteTrack, distM: number, lateral: number, dir: 1 | -1, groundAt: (x: number, z: number) => number, opts: WarmupZoneOptions) {
    this.group.name = 'warmup-zone';
    // Même convention que la position du coureur dans le jeu : décalage dans le repère du tracé (ride.lateral).
    const p = track.positionAt(distM, lateral);
    const dx = p.dirX * dir;
    const dz = p.dirZ * dir;
    const len = Math.hypot(dx, dz) || 1;
    const g = this.group;
    // Repère local : +z dans le sens de marche ; la droite du coureur est en −x (voir ride.ts : droite de (x, z) = (−z, x)).
    g.rotation.y = Math.atan2(dx / len, dz / len);
    const ground = groundAt(p.x, p.z);
    g.position.set(p.x, Number.isFinite(ground) ? ground : p.y, p.z);

    const RIGHT = -1; // signe de x local vers la droite du coureur
    const W = 3.2; // largeur du barnum (en travers)
    const L = 3.4; // longueur (le long de la route)
    const H = 3.2; // hauteur sous toit : la jupe reste au-dessus du champ de la caméra de poursuite
    const cx = RIGHT * 0.5; // centre décalé de 0,5 m vers l'extérieur

    const poleMat = new THREE.MeshStandardNodeMaterial({ color: '#d9dde3', roughness: 0.35, metalness: 0.6 });
    const roofMat = new THREE.MeshStandardNodeMaterial({ color: '#ffd23f', roughness: 0.75, side: THREE.DoubleSide });
    const poleGeo = new THREE.CylinderGeometry(0.035, 0.035, H, 8).translate(0, H / 2, 0);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(cx + (sx * W) / 2, 0, (sz * L) / 2);
        pole.castShadow = true;
        g.add(pole);
      }
    }
    // Toit en pyramide basse, et jupe (lambrequin) tout autour.
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(W, L) / 2, 0.7, 4, 1, true).rotateY(Math.PI / 4).scale(W / Math.hypot(W, L) * Math.SQRT2, 1, L / Math.hypot(W, L) * Math.SQRT2), roofMat);
    roof.position.set(cx, H + 0.35, 0);
    roof.castShadow = true;
    g.add(roof);
    const skirtH = 0.32;
    const front = new THREE.MeshStandardNodeMaterial({ map: bannerTexture(opts.label, W / skirtH), roughness: 0.7, side: THREE.DoubleSide });
    const side = new THREE.MeshStandardNodeMaterial({ map: bannerTexture(opts.label, L / skirtH), roughness: 0.7, side: THREE.DoubleSide });
    for (const sz of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(W, skirtH), front);
      m.position.set(cx, H - skirtH / 2, (sz * L) / 2);
      if (sz < 0) m.rotation.y = Math.PI;
      g.add(m);
    }
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(L, skirtH), side);
      m.position.set(cx + (sx * W) / 2, H - skirtH / 2, 0);
      m.rotation.y = (sx * Math.PI) / 2;
      g.add(m);
    }
    // Tapis sous le vélo.
    const mat = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.02, 2.2), new THREE.MeshStandardNodeMaterial({ color: '#23272e', roughness: 0.95 }));
    mat.position.set(0, 0.01, 0);
    mat.receiveShadow = true;
    g.add(mat);
    // Plots orange et blancs aux coins de la zone, côté chaussée.
    const coneMat = new THREE.MeshStandardNodeMaterial({ color: '#ff7a1a', roughness: 0.6 });
    const coneGeo = new THREE.ConeGeometry(0.16, 0.5, 12).translate(0, 0.25, 0);
    for (const sz of [-1, 1]) {
      for (const ox of [0, 1]) {
        const cone = new THREE.Mesh(coneGeo, coneMat);
        cone.position.set(cx - RIGHT * (W / 2 + 0.3), 0, sz * (L / 2 + 0.6 + ox * 1.4));
        cone.castShadow = true;
        g.add(cone);
      }
    }
    // Sol mesuré tant que la zone est à l'écran (tuile chargée plus tard ou remplacée par un maillage plus fin).
    const settle = () => {
      const yc = groundChange(g.position.y, groundAt(p.x, p.z));
      if (yc !== null) g.position.y = yc;
    };
    settleWhileVisible(roof, settle);
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const x of mats) {
        (x as THREE.MeshStandardNodeMaterial).map?.dispose();
        x.dispose();
      }
    });
    this.group.removeFromParent();
  }
}
