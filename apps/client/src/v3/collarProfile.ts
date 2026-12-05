import { MathUtils, Ray, Vector3, type BufferGeometry, type SkinnedMesh } from 'three/webgpu';

/** Profil de la poitrine en pose de repos, mesuré sur le tissu, devant le cou. */
function chestDepth(geometry: BufferGeometry, height: number, across: number): number {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const count = index?.count ?? position.count;
  const vertex = (i: number) => index ? index.getX(i) : i;
  const ray = new Ray(new Vector3(1, height, across), new Vector3(-1, 0, 0));
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3();
  let front = 0;
  for (let i = 0; i + 2 < count; i += 3) {
    a.fromBufferAttribute(position, vertex(i));
    b.fromBufferAttribute(position, vertex(i + 1));
    c.fromBufferAttribute(position, vertex(i + 2));
    if (ray.intersectTriangle(a, b, c, false, hit)) front = Math.max(front, hit.x);
  }
  return front;
}

/** Ajuste le col rond sur la coupe courte cible et le lie à son squelette. */
export function fitRoundCollar(collar: BufferGeometry, donorJersey: BufferGeometry, donorBones: string[], jersey: SkinnedMesh): SkinnedMesh {
  const geometry = collar.clone();
  const position = geometry.getAttribute('position');
  const bottom = chestDepth(jersey.geometry, 1.416, 0.045) - chestDepth(donorJersey, 1.416, 0.045);
  const top = chestDepth(jersey.geometry, 1.441, 0.056) - chestDepth(donorJersey, 1.441, 0.056);
  for (let i = 0; i < position.count; i++) {
    const height = position.getY(i);
    const t = MathUtils.smoothstep(height, 1.416, 1.48);
    // Un léger jeu au bord du cou garde le tissu devant la peau quand la tête s'incline.
    position.setX(i, position.getX(i) + MathUtils.lerp(bottom, top + 0.003, t));
  }

  const indices = geometry.getAttribute('skinIndex');
  const targets = new Map(jersey.skeleton.bones.map((bone, index) => [bone.name, index]));
  const boneIndex = (index: number) => targets.get(donorBones[index] ?? '') ?? 0;
  for (let i = 0; i < indices.count; i++) {
    indices.setXYZW(i, boneIndex(indices.getX(i)), boneIndex(indices.getY(i)), boneIndex(indices.getZ(i)), boneIndex(indices.getW(i)));
  }

  const fitted = jersey.clone(false);
  fitted.geometry = geometry;
  return fitted;
}
