import * as THREE from 'three/webgpu';
import type { RouteTrack } from '@allezrobert/shared';
import { roadHalfM } from '@allezrobert/physics';

/**
 * Poteau de tour : là où la boucle commence, un poteau clair sur le bas-côté. Il porte une bande dorée par tour
 * bouclé pendant la sortie (jusqu'à huit), et la plus récente brille quelques secondes au passage de la ligne :
 * un repère dans le paysage plutôt qu'une bannière. (Idée reprise de Golden Hour Ride, MIT, Jamie Marsland.)
 */
const MAX_BANDS = 8;
const POST_H = 1.5;
const GLOW_S = 5;

export class LapPost {
  readonly root = new THREE.Group();
  private readonly bands: THREE.Mesh[] = [];
  private readonly glowMat: THREE.MeshStandardNodeMaterial;
  private readonly bandMat: THREE.MeshStandardNodeMaterial;
  private laps = 0;
  private glow = 0;

  constructor(scene: THREE.Scene, track: RouteTrack) {
    const off = roadHalfM(track.route.roadWidthM) + 1.1;
    const p = track.positionAt(0, off);
    this.root.position.set(p.x, p.y - 0.15, p.z);
    this.root.rotation.y = Math.atan2(p.dirX, p.dirZ);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, POST_H, 0.14).translate(0, POST_H / 2, 0), new THREE.MeshStandardNodeMaterial({ color: '#e9e4d8', roughness: 0.85 }));
    post.castShadow = true;
    this.root.add(post);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.18).translate(0, POST_H + 0.025, 0), new THREE.MeshStandardNodeMaterial({ color: '#3a3d42', roughness: 0.6 }));
    this.root.add(cap);
    this.bandMat = new THREE.MeshStandardNodeMaterial({ color: '#d9a92e', roughness: 0.35, metalness: 0.6 });
    this.glowMat = new THREE.MeshStandardNodeMaterial({ color: '#ffd23f', roughness: 0.3, metalness: 0.4, emissive: '#ffb000', emissiveIntensity: 0 });
    const geo = new THREE.BoxGeometry(0.16, 0.06, 0.16);
    for (let i = 0; i < MAX_BANDS; i++) {
      const band = new THREE.Mesh(geo, this.bandMat);
      band.position.y = POST_H - 0.12 - i * 0.12;
      band.visible = false;
      this.root.add(band);
      this.bands.push(band);
    }
    // Ligne usée en travers de la chaussée, au départ.
    const w = roadHalfM(track.route.roadWidthM) * 2;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.12).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: '#d8d4c8', roughness: 0.95, transparent: true, opacity: 0.55, depthWrite: false }));
    line.position.set(-off, 0.17, 0);
    line.renderOrder = 2;
    line.receiveShadow = true;
    this.root.add(line);
    scene.add(this.root);
  }

  /** Ligne franchie : une bande de plus, qui brille un moment. */
  lap(): void {
    const prev = this.bands[Math.min(this.laps, MAX_BANDS) - 1];
    if (prev) prev.material = this.bandMat;
    this.laps++;
    const band = this.bands[Math.min(this.laps, MAX_BANDS) - 1] as THREE.Mesh;
    band.visible = true;
    band.material = this.glowMat;
    this.glow = GLOW_S;
  }

  update(dt: number): void {
    if (this.glow <= 0) return;
    this.glow = Math.max(0, this.glow - dt);
    this.glowMat.emissiveIntensity = 2.5 * (this.glow / GLOW_S) * (0.75 + 0.25 * Math.sin(this.glow * 9));
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    this.bandMat.dispose();
    this.glowMat.dispose();
  }
}
