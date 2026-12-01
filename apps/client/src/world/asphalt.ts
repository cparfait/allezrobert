import * as THREE from 'three/webgpu';
import { LOW_POLY } from '../engine/style.ts';
import { positionWorld, dot, vec2, vec3, float, smoothstep, fwidth, max, mx_noise_float } from 'three/tsl';
import { LazyTexture } from '../engine/textures.ts';

/** Texture photo d'asphalte CC0 (Poly Haven `asphalt_02`, 3 m), partagée par toutes les routes. */
const map = new LazyTexture('/assets/textures/asphalt_02/diffuse.jpg', {
  wrap: THREE.RepeatWrapping,
  colorSpace: THREE.SRGBColorSpace,
  anisotropy: 8,
});

/** Grain de l'enrobé (≈ 1 en moyenne) projeté en coordonnées monde, à multiplier à la couleur. */
export function asphaltGrain(): ReturnType<typeof vec3> {
  // Le style jeu vidéo dose le grain dans polyAsphaltTone.
  if (LOW_POLY) return vec3(1, 1, 1) as unknown as ReturnType<typeof vec3>;
  const c = map.sample(positionWorld.xz.div(3)).rgb;
  // Luminance relative à la moyenne de la photo (≈ 0,2 en linéaire) : seul le grain est gardé.
  const l = dot(c, vec3(0.299, 0.587, 0.114)).div(0.2);
  return vec3(l, l, l).clamp(0.6, 1.5) as unknown as ReturnType<typeof vec3>;
}

/**
 * Enrobé Poly : grain mat et irrégulier, ancré au sol pour que le défilement se lise sous les roues.
 * Les détails s'atténuent selon leur taille à l'écran pour limiter le scintillement au loin.
 */
export function polyAsphaltTone() {
  const p = positionWorld.xz;
  const pix = max(fwidth(p.x), fwidth(p.y));
  const mottling = mx_noise_float(p.mul(0.36)).mul(0.17)
    .mul(float(1).sub(smoothstep(0.28, 1.15, pix)));
  const patches = mx_noise_float(p.mul(3.8).add(vec2(37.5, 14.2))).mul(0.12)
    .mul(float(1).sub(smoothstep(0.055, 0.23, pix)));
  // Écarte les grandes traces de la photo qui se répéteraient le long de la route.
  const photo = map.sample(p.div(3));
  const grain = dot(photo.rgb.sub(photo.bias(float(3)).rgb), vec3(0.299, 0.587, 0.114))
    .clamp(-0.09, 0.09).mul(1.35)
    .mul(float(1).sub(smoothstep(0.02, 0.10, pix)));
  return float(1).add(mottling).add(patches).add(grain);
}
