import { FrontSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, Raycaster, Vector3, type Object3D } from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** Un appui sur la surface centrale du cockpit, au-dessus du pneu et à proximité de la potence. */
function cockpitContact(scene: Object3D, detail: Object3D): Vector3 | undefined {
  const fork = detail.children.find(node => /^Fork(?:_|$)/.test(node.name));
  const front = detail.children.find(node => /^FrontWheel(?:_|$)/.test(node.name));
  if (!fork || !front) return undefined;
  const cockpit = detail.children.filter(node => /^(Fork|Frame|Handlebar|Bar|Stem|Cockpit)/i.test(node.name));
  scene.updateMatrixWorld(true);
  const steering = scene.worldToLocal(fork.getWorldPosition(new Vector3()));
  const axle = scene.worldToLocal(front.getWorldPosition(new Vector3()));
  const ray = new Raycaster();
  const down = new Vector3(0, -1, 0).transformDirection(scene.matrixWorld);
  let best: Vector3 | undefined;
  let rating = -Infinity;
  const rayHeight = Math.max(steering.y, axle.y) + 1.2;
  function findContact(start: number, end: number, minHeight: number): void {
    for (const z of [0, -0.024, 0.024, -0.047, 0.047, -0.075, 0.075]) {
      for (let x = start; x <= end; x += 0.01) {
        ray.set(scene.localToWorld(new Vector3(x, rayHeight, z)), down);
        const nearest = ray.intersectObjects(cockpit, true)[0];
        if (!nearest) continue;
        const point = scene.worldToLocal(nearest.point);
        if (point.y < minHeight) continue;
        const score = point.y + 0.12 * (point.x - steering.x) - 0.72 * Math.abs(z);
        if (score <= rating) continue;
        best = point;
        rating = score;
      }
    }
  }
  findContact(steering.x - 0.05, axle.x + 0.085, axle.y + 0.36);
  // Sur certains cadres, le pivot de fourche est décalé devant le cockpit ou la roue est un repère invisible.
  if (!best) findContact(steering.x - 0.26, steering.x + 0.15, Math.max(steering.y, axle.y + 0.36));
  return best;
}

/** Monte le compteur sur la surface mesurée du cockpit, sauf support déjà intégré au modèle. */
export function mountBikeComputer(scene: Object3D, detail: Object3D, aero = false): void {
  if (scene.getObjectByName('ComputerMount')) return;
  const integrated: Mesh[] = [];
  scene.traverse(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (materials.every(material => material.name === 'computer' || material.name === 'computer_screen')) integrated.push(mesh);
  });
  const contact = cockpitContact(scene, detail);
  if (!contact) return;
  // Les trois Limoges non-route avaient un compteur intégré sans bras. Le modèle d'origine reste dans le cache GLB.
  const unused = new Set(integrated.flatMap(mesh => mesh.material));
  for (const mesh of integrated) mesh.removeFromParent();
  for (const material of unused) material.dispose();

  const group = new Group();
  group.name = 'FittedComputer';
  group.position.copy(contact);
  const body = new MeshStandardMaterial({ name: 'computer', color: '#181c21', roughness: 0.48 });
  const screen = new MeshStandardMaterial({ name: 'computer_screen', color: '#19333d', roughness: 0.22, side: FrontSide });
  function box(name: string, w: number, h: number, d: number, rounding: number, x: number, y: number): void {
    const mesh = new Mesh(new RoundedBoxGeometry(w, h, d, 2, rounding), body);
    mesh.name = name;
    mesh.position.set(x, y, 0);
    mesh.castShadow = true;
    group.add(mesh);
  }
  box('ComputerClamp', 0.036, 0.030, 0.032, 0.005, -0.004, -0.004);
  const drop = aero ? -0.024 : 0;
  box('ComputerArm', 0.076, 0.010, 0.021, 0.003, 0.026, 0.012 + drop);
  box('ComputerDock', 0.032, 0.012, 0.034, 0.004, 0.052, 0.019 + drop);
  box('ComputerBody', 0.090, 0.017, 0.053, 0.005, 0.064, 0.030 + drop);
  const display = new Mesh(new PlaneGeometry(0.042, 0.069).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2), screen);
  display.position.set(0.066, 0.0386 + drop, 0);
  group.add(display);
  scene.add(group);
}
