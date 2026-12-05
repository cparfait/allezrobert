import { Box3, Matrix4, Quaternion, Vector3, type Bone, type Mesh, type Object3D } from 'three/webgpu';

export type PedalSide = 'L' | 'R';
export const ROAD_PEDAL_NODE = 'CliplessPedal_';

const shoeContacts = new WeakMap<Object3D, Vector3>();

/** Appui sous l'avant-pied, dans le repère du modèle de chaussure (+X vers les orteils). */
function shoeContact(shoe: Object3D): Vector3 {
  const cached = shoeContacts.get(shoe);
  if (cached) return cached;
  shoe.updateWorldMatrix(true, true);
  const toShoe = shoe.matrixWorld.clone().invert();
  const transform = new Matrix4(), point = new Vector3(), bounds = new Box3();
  const vertices: Vector3[] = [];
  shoe.traverse(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    transform.multiplyMatrices(toShoe, mesh.matrixWorld);
    const positions = mesh.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(transform);
      vertices.push(point.clone());
      bounds.expandByPoint(point);
    }
  });
  const contact = new Vector3(0.126, -0.10, 0);
  if (!bounds.isEmpty()) {
    contact.x = bounds.min.x + (bounds.max.x - bounds.min.x) * 0.68;
    const forefoot = new Box3();
    for (const vertex of vertices) if (Math.abs(vertex.x - contact.x) < 0.018) forefoot.expandByPoint(vertex);
    if (!forefoot.isEmpty()) {
      contact.y = forefoot.min.y;
      contact.z = (forefoot.min.z + forefoot.max.z) * 0.5;
    }
  }
  shoeContacts.set(shoe, contact);
  return contact;
}

const hip = new Vector3(), knee = new Vector3(), ankle = new Vector3();
const target = new Vector3(), direction = new Vector3(), bend = new Vector3(), kneeGoal = new Vector3();
const before = new Vector3(), after = new Vector3();
const footBasis = new Quaternion(), jointBasis = new Quaternion(), correction = new Quaternion();

function aimBone(bone: Object3D, from: Vector3, toward: Vector3): void {
  const parent = bone.parent;
  if (!parent) return;
  parent.getWorldQuaternion(jointBasis).invert();
  correction.setFromUnitVectors(from.normalize().applyQuaternion(jointBasis), toward.normalize().applyQuaternion(jointBasis));
  bone.quaternion.premultiply(correction);
}

/** Conserve les longueurs de jambe et le plan de flexion du clip, puis plaque la cale sur la pédale. */
export function seatShoeOnPedal(foot: Bone, shoe: Object3D, pedal: Object3D, side: PedalSide): void {
  const shin = foot.parent, thigh = shin?.parent;
  if (!shin || !thigh) return;
  thigh.getWorldPosition(hip);
  shin.getWorldPosition(knee);
  foot.getWorldPosition(ankle);
  foot.getWorldQuaternion(footBasis);
  // Plateau de la pédale de bibliothèque : 33 mm vers l'extérieur de l'axe, 11 mm au-dessus.
  pedal.localToWorld(target.set(0, 0.011, side === 'L' ? -0.033 : 0.033));
  target.add(ankle).sub(shoe.localToWorld(before.copy(shoeContact(shoe))));
  const upper = hip.distanceTo(knee), lower = knee.distanceTo(ankle);
  direction.subVectors(target, hip);
  const distance = Math.min(upper + lower - 0.0001, Math.max(Math.abs(upper - lower) + 0.0001, direction.length()));
  if (distance <= 0 || direction.lengthSq() < 1e-8) return;
  direction.normalize();
  bend.subVectors(knee, hip);
  bend.addScaledVector(direction, -bend.dot(direction));
  if (bend.lengthSq() < 1e-8) return;
  bend.normalize();
  const along = (distance * distance + upper * upper - lower * lower) / (2 * distance);
  const height = Math.sqrt(Math.max(0, upper * upper - along * along));
  kneeGoal.copy(hip).addScaledVector(direction, along).addScaledVector(bend, height);
  target.copy(hip).addScaledVector(direction, distance);
  aimBone(thigh, before.subVectors(knee, hip), after.subVectors(kneeGoal, hip));
  shin.getWorldPosition(knee);
  foot.getWorldPosition(ankle);
  aimBone(shin, before.subVectors(ankle, knee), after.subVectors(target, knee));
  foot.quaternion.copy(shin.getWorldQuaternion(jointBasis).invert().multiply(footBasis));
}

/** Centres des axes de pédales, dans le repère du niveau de détail (en mètres). */
export function pedalSpindles(crank: Object3D): Partial<Record<PedalSide, Vector3>> {
  if (!crank.parent) return {};
  crank.updateWorldMatrix(true, true);
  const toLevel = crank.parent.matrixWorld.clone().invert();
  const transform = new Matrix4(), point = new Vector3();
  const arms: Record<PedalSide, Vector3[]> = { L: [], R: [] };
  crank.traverse(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh || /^(Pedale|CliplessPedal)/.test(node.name) || /^(Pedale|CliplessPedal)/.test(node.parent?.name ?? '')) return;
    transform.multiplyMatrices(toLevel, mesh.matrixWorld);
    const positions = mesh.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(transform).sub(crank.position);
      const length = Math.hypot(point.x, point.y);
      if (Math.abs(point.z) >= 0.035 && length > 0.09 && length < 0.26) arms[point.z < 0 ? 'L' : 'R'].push(point.clone());
    }
  });
  const spindles: Partial<Record<PedalSide, Vector3>> = {};
  for (const side of ['L', 'R'] as const) {
    const points = arms[side];
    if (!points.length) continue;
    const sign = side === 'L' ? -1 : 1;
    const outside = Math.max(...points.map(p => sign * p.z));
    // Le plateau peut s'étendre presque aussi loin que la manivelle, mais il est plus près de l'axe latéral.
    const faces = points.filter(p => sign * p.z > outside - 0.021);
    const tip = faces.reduce((a, b) => Math.hypot(b.x, b.y) > Math.hypot(a.x, a.y) ? b : a);
    const length = Math.hypot(tip.x, tip.y);
    const x = tip.x / length, y = tip.y / length;
    const end = faces.filter(p => p.x * x + p.y * y > length - 0.026);
    const across = end.map(p => p.y * x - p.x * y);
    const middle = (Math.min(...across) + Math.max(...across)) / 2;
    const outward = Math.max(...end.map(p => p.z * sign)) - 0.001;
    // Le filetage est au centre du logement, légèrement en retrait de son bord externe.
    const radius = length - 0.015;
    spindles[side] = new Vector3(x * radius - y * middle, y * radius + x * middle, outward * sign).add(crank.position);
  }
  return spindles;
}
