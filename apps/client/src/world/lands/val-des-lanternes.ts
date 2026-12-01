import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three/webgpu';
import { box, part, template } from '../lowPolyKit.ts';
import type { Site, SiteContext } from '../polySites.ts';
import type { PolyGround, PolyLand } from './types.ts';

// Coordinates match the authored road network in tools/val-des-lanternes/build.ts.
const ring = { x: -1040, z: 575, half: 27, radius: (250 - 108) / (2 * Math.PI) };
const white = new Color(0xffffff);
const block = (x: number, y: number, z: number, colour: string) => template([part(box(x, y, z), colour)]);
const lanternPaint = new MeshBasicMaterial({
  vertexColors: true, transparent: true, opacity: 0.63, blending: AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
});

function* village(c: SiteContext): Generator<void> {
  const mast = block(0.14, 5.9, 0.14, '#4d564c');
  const colours = ['#d98c45', '#336866', '#a44846', '#f4dbae'].map((value) => new Color(value));
  for (let x = -217; x <= 186; x += 31) {
    const y = c.probe.heightAt(x, 375);
    for (const z of [369, 381]) c.mesh.put(mast, x, y + 2.81, z, 0, 1, 1, 1, white);
    for (let i = 0; i < 10; i++) {
      const z = 369.5 + 1.1 * i;
      const h = y + 5.65 - Math.sin(Math.PI * i / 9) * 0.52;
      const colour = colours[(i + Math.round(x / 31) + 32) % colours.length]!;
      c.mesh.tri(x, h, z, x, h, z + 0.58, x - 0.17, h - 0.49, z + 0.29, colour);
      c.mesh.tri(x, h, z + 0.58, x, h, z, x - 0.17, h - 0.49, z + 0.29, colour);
    }
    yield;
  }
}

function* summit(c: SiteContext): Generator<void> {
  const post = block(0.13, 2.64, 0.13, '#3f413b');
  const lamp = block(0.28, 0.32, 0.28, '#ffbe63');
  const cap = block(0.36, 0.13, 0.36, '#493d32');
  const pos: number[] = [];
  const colours: number[] = [];
  const cast: ReadonlyArray<readonly [number, number]> = [
    [1017, -1646], [1018, -1625], [1020, -1607], [1021, -1587],
    [1023, -1566], [1022, -1548], [1018, -1527], [1010, -1508],
  ];
  for (const [px, z] of cast) {
    for (const side of [-1, 1]) {
      const x = px + side * 4.65;
      const base = c.probe.heightAt(x, z);
      c.mesh.put(post, x, base + 1.24, z, 0, 1, 1, 1, white);
      c.mesh.put(lamp, x, base + 2.53, z, 0, 1, 1, 1, white);
      c.mesh.put(cap, x, base + 2.74, z, 0, 1, 1, 1, white);
      const tint = new Color('#e09653');
      const vertex = (i: number, j: number) => {
        const dx = i * 0.7;
        const dz = j * 0.85;
        const opacity = Math.max(0, 1 - Math.hypot(i, j) / 5) ** 2 * 0.42;
        pos.push(x + dx, c.probe.heightAt(x + dx, z + dz) + 0.13, z + dz);
        colours.push(tint.r * opacity, tint.g * opacity, tint.b * opacity);
      };
      for (let j = -5; j < 5; j++) {
        for (let i = -5; i < 5; i++) {
          vertex(i, j); vertex(i, j + 1); vertex(i + 1, j);
          vertex(i + 1, j); vertex(i, j + 1); vertex(i + 1, j + 1);
        }
      }
    }
    yield;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  const wash = new Mesh(geometry, lanternPaint);
  c.moving.push({ object: wash, step: () => undefined });
}

function* velodrome(c: SiteContext): Generator<void> {
  const { x, z, half, radius } = ring;
  const floor = c.probe.heightAt(x, z);
  // The measured 250 m line stays centered on the route while the track's outside rises.
  const strips: Array<[number, string]> = [
    [-3.4, '#2d7377'], [-2.7, '#c58a56'], [-2.45, '#262523'], [-2.41, '#c38a56'],
    [-1.65, '#923b36'], [-1.60, '#c8915e'], [-0.6, '#c48d57'], [0.4, '#bd8550'],
    [0.6, '#3f6376'], [0.65, '#c58b57'], [1.6, '#be8551'], [2.4, '#c58d58'],
    [2.75, '#d7c4a2'], [2.84, '#b37a48'], [3.42, '#b37a48'],
  ];
  const contour = (r: number): Array<[number, number]> => {
    const points: Array<[number, number]> = [];
    for (const side of [1, -1]) {
      for (let i = 0; i <= 55; i++) {
        const theta = Math.PI / 2 - Math.PI * i / 55 + (side < 0 ? Math.PI : 0);
        points.push([x + side * half + r * Math.cos(theta), z + r * Math.sin(theta)]);
      }
    }
    return [...points, points[0]!];
  };
  const peak = (offset: number) => floor + 0.16 + 0.08 * Math.max(0, offset - 2.7);
  for (let i = 0; i < strips.length - 1; i++) {
    const [inside, shade] = strips[i]!;
    const [outside] = strips[i + 1]!;
    const inner = contour(radius + inside);
    const outer = contour(radius + outside);
    const a = peak(inside);
    const b = peak(outside);
    const colour = new Color(shade);
    inner.slice(1).forEach(([bx, bz], j) => {
      const [ax, az] = inner[j]!;
      const [cx, cz] = outer[j]!;
      const [dx, dz] = outer[j + 1]!;
      c.mesh.triUp(ax, a, az, bx, a, bz, cx, b, cz, colour);
      c.mesh.triUp(bx, a, bz, dx, b, dz, cx, b, cz, colour);
    });
    yield;
  }
  for (const side of [-1, 1]) {
    for (let row = 0; row < 7; row++) {
      const step = block(76, 0.55, 1.14, row % 2 ? '#516b69' : '#6d827c');
      c.mesh.put(step, x, floor + 0.33 + row * 0.49, z + side * (radius + 7.7 + row * 1.15), 0, 1, 1 + row * 1.85, 1, white);
    }
    const panel = block(9.2, 0.22, 8.8, '#5e968d');
    const beam = block(0.24, 6.7, 0.27, '#384e4c');
    for (let s = -37; s <= 37; s += 9.25) {
      c.mesh.put(panel, x + s, floor + 6.55, z + side * (radius + 12), 0, 1, 1, 1, white);
      c.mesh.put(beam, x + s, floor + 3.23, z + side * (radius + 15.6), 0, 1, 1, 1, white);
    }
    yield;
  }
}

function ground(forest: string, field: string, field2: string, meadow: string): PolyGround {
  return { forest, field, field2, meadow, urban: '#a99b84', dirt: '#b2a183' };
}

export const VAL_DES_LANTERNES: PolyLand = {
  world: {
    id: 'val-des-lanternes',
    title: { fr: 'Le Val des Lanternes', en: 'Lantern Valley' },
    hint: { fr: 'Village, col et vélodrome', en: 'Village, mountain pass and velodrome' },
    map: { fr: 'Carte du Val des Lanternes', en: 'Map of Lantern Valley' },
    atlasBounds: { minX: -1500, minZ: -2000, width: 3500, height: 3000 },
    priority: ['criterium-de-saint-avel', 'col-des-lanternes', 'velodrome-de-la-verriere'],
    places: [
      { x: -30, z: 375, label: 'Saint-Avel', labelEn: 'Saint-Avel', route: 'criterium-de-saint-avel' },
      { x: 1015, z: -1670, label: 'Col des Lanternes', labelEn: 'Lantern Pass', route: 'col-des-lanternes' },
      { x: ring.x, z: ring.z, label: 'La Verrière', labelEn: 'The Glasshouse', route: 'velodrome-de-la-verriere' },
    ],
    discover: [
      { id: 'lanternes-saint-avel', name: { fr: 'Grand’Rue de Saint-Avel', en: 'Saint-Avel High Street' }, x: -30, z: 375, r: 95 },
      { id: 'lanternes-col', name: { fr: 'Col des Lanternes', en: 'Lantern Pass' }, x: 1015, z: -1670, r: 85 },
      { id: 'lanternes-verriere', name: { fr: 'Vélodrome de la Verrière', en: 'Glasshouse Velodrome' }, x: ring.x, z: ring.z, r: 70 },
    ],
    foundKey: 'ar-val-des-lanternes-discovered',
    tour: { fr: 'Tour du Val', en: 'Tour of the Valley' },
    tags: { coast: '', ring: 'velodrome-de-la-verriere', climb: 'col-des-lanternes' },
  },
  theme: {
    ground: {
      spring: ground('#657d3d', '#96a351', '#acac68', '#8fa34b'),
      summer: ground('#5a7137', '#a4a358', '#b7ac69', '#809345'),
      autumn: ground('#80734a', '#a89561', '#af9e6d', '#8e8f4e'),
      winter: ground('#776c59', '#a6a296', '#b4ab96', '#a5a18e'),
    },
    sand: ['#9b9080', '#bcb09a'],
    rock: '#918c84',
    snowLine: { spring: 670, summer: 1200, autumn: 620, winter: 350 },
    water: '#488b96',
    light: { horizon: '#d8b7a0', horizonMix: 0.35, warmth: 0.32 },
  },
  biome: {
    grass: 0.38,
    grassColours: {
      spring: ['#536c32', '#809348'],
      summer: ['#53652f', '#7b8b45'],
      autumn: ['#5f6536', '#888451'],
      winter: ['#677151', '#939878'],
    },
  },
  ring,
  sites: (): Site[] => [
    { id: 'saint-avel', x: -30, z: 375, reach: 360, needs: [[-217, 375], [186, 375]], build: village },
    { id: 'col-des-lanternes', x: 1015, z: -1620, reach: 175, needs: [[1015, -1670], [1010, -1508]], build: summit },
    { id: 'verriere', x: ring.x, z: ring.z, reach: 145, needs: [[ring.x - 55, ring.z], [ring.x + 55, ring.z]], build: velodrome },
  ],
};
