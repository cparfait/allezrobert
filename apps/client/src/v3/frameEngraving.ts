import { CanvasTexture, Color, MeshStandardNodeMaterial, type Mesh, type MeshStandardMaterial, type Object3D } from 'three/webgpu';
import { bumpMap, float, materialColor, materialRoughness, mix, positionGeometry, step, texture, uniform, vec2, vec4 } from 'three/tsl';

/** Reprend les glyphes du modèle en masque. Le rendu se fait dans la peinture, sur la surface du tube. */
export function frameEngraving(scene: Object3D) {
  const left = scene.getObjectByName('LimogesMark') as Mesh | undefined;
  const right = scene.getObjectByName('LimogesMarkR') as Mesh | undefined;
  if (!left?.isMesh || !right?.isMesh || typeof document === 'undefined') return undefined;
  const g = left.geometry;
  const points = g.getAttribute('position');
  g.computeBoundingBox();
  const bounds = g.boundingBox;
  if (!points || !bounds) return undefined;
  scene.updateMatrixWorld(true);

  // Les lettres sont dessinées dans le plan local XZ du maillage, dont l'épaisseur est en Y.
  const inset = 0.006;
  const minX = bounds.min.x - inset, minZ = bounds.min.z - inset;
  const width = bounds.max.x - minX + inset, height = bounds.max.z - minZ + inset;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  context.fillStyle = '#000000';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#ffffff';
  context.beginPath();
  const index = g.getIndex();
  const ux = (i: number) => (points.getX(i) - minX) / width * canvas.width;
  const vy = (i: number) => (points.getZ(i) - minZ) / height * canvas.height;
  for (let i = 0; i + 2 < (index?.count ?? points.count); i += 3) {
    const a = index?.getX(i) ?? i;
    const b = index?.getX(i + 1) ?? i + 1;
    const c = index?.getX(i + 2) ?? i + 2;
    // Une seule face de la lettre suffit. L'autre a la même silhouette et le sens inverse.
    const area = (ux(b) - ux(a)) * (vy(c) - vy(a)) - (ux(c) - ux(a)) * (vy(b) - vy(a));
    if (area <= 0) continue;
    context.moveTo(ux(a), vy(a));
    context.lineTo(ux(b), vy(b));
    context.lineTo(ux(c), vy(c));
    context.closePath();
  }
  context.fill();
  const stencil = new CanvasTexture(canvas);
  stencil.flipY = false;
  stencil.anisotropy = 4;
  const leftInverse = left.matrixWorld.clone().invert();
  const rightInverse = right.matrixWorld.clone().invert();
  const sceneInverse = scene.matrixWorld.clone().invert();
  const tint = uniform(new Color('#101318'));
  let users = 0;
  return {
    color: tint.value,
    wrap(source: MeshStandardMaterial, mesh: Mesh): MeshStandardNodeMaterial {
      const projection = (inverse: typeof leftInverse) => {
        const transform = uniform(inverse.clone().multiply(mesh.matrixWorld));
        const local = transform.mul(vec4(positionGeometry, 1));
        return vec2(local.x.sub(minX).div(width), local.z.sub(minZ).div(height));
      };
      const frame = uniform(sceneInverse.clone().multiply(mesh.matrixWorld)).mul(vec4(positionGeometry, 1));
      const side = step(float(0), frame.z);
      const coords = mix(projection(rightInverse), projection(leftInverse), side);
      const engraving = texture(stencil, coords).r;
      const material = new MeshStandardNodeMaterial();
      material.setValues({
        name: source.name, color: source.color, metalness: source.metalness, roughness: source.roughness,
        map: source.map, metalnessMap: source.metalnessMap, roughnessMap: source.roughnessMap, side: source.side,
      });
      material.colorNode = mix(materialColor.rgb, tint, engraving.mul(0.82));
      material.roughnessNode = mix(materialRoughness, float(0.72), engraving);
      material.normalNode = bumpMap(engraving, float(-0.2));
      left.visible = right.visible = false;
      users++;
      material.addEventListener('dispose', () => { if (--users === 0) stencil.dispose(); });
      return material;
    },
  };
}
