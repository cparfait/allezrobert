// Ajoute les pédales aux vélos V3, qui n'en ont pas (les manivelles s'arrêtent net à 6 cm de l'axe).
//
//   node tools/blender/add_pedals.mjs [--dir apps/client/public/models/avatar/v3/bike] [--only base]
//
// La pédale est un boîtier de 8,5 × 5,5 × 1,6 cm posé au bout de chaque manivelle, une copie par niveau de
// détail, **enfant du nœud Crank** : elle tourne donc avec le pédalier (le jeu applique la rotation de ce nœud).
//
// L'extrémité de la manivelle se lit dans la géométrie, pas dans la boîte englobante : les manivelles du VTT
// sont à 2 h et 8 h, pas à 3 h et 9 h, et une boîte donnait une pédale flottant 25 cm devant le pédalier.
// glTF-Transform décode le meshopt et réécrit le fichier sans toucher aux textures (WebP conservé).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

const PEDAL = { long: 0.085, thick: 0.016, wide: 0.055, axle: 0.010 };

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const dir = option('--dir', 'apps/client/public/models/avatar/v3/bike');
const only = option('--only', null);
const dryRun = args.includes('--dry-run');

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/** Boîtier : 24 sommets (normales franches) et 36 indices, centré sur `centre`, en mètres. */
function boxGeometry(centre, size) {
  const half = size.map((value) => value / 2);
  const faces = [
    [[0, 0, 1], [[1, -1, 1], [1, 1, 1], [-1, 1, 1], [-1, -1, 1]]],
    [[0, 0, -1], [[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]]],
    [[0, 1, 0], [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]]],
    [[0, -1, 0], [[1, -1, -1], [1, -1, 1], [-1, -1, 1], [-1, -1, -1]]],
    [[1, 0, 0], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]],
    [[-1, 0, 0], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]]],
  ];
  const positions = [];
  const normals = [];
  const indices = [];
  for (const [normal, corners] of faces) {
    const base = positions.length / 3;
    for (const corner of corners) {
      for (let i = 0; i < 3; i++) positions.push(centre[i] + corner[i] * half[i]);
      normals.push(...normal);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices) };
}

const files = readdirSync(dir).filter((name) => name.endsWith('.glb') && (!only || name === only + '.glb'));
let total = 0;
for (const name of files) {
  const path = join(dir, name);
  const doc = await io.read(path);
  const root = doc.getRoot();
  // Idempotence : on retire les pédales d'un passage précédent.
  for (const node of root.listNodes()) {
    if (!(node.getName() ?? '').startsWith('Pedale')) continue;
    const mesh = node.getMesh();
    node.dispose();
    mesh?.dispose();
  }
  const material = doc.createMaterial('carbone|pedale')
    .setBaseColorFactor([0.05, 0.05, 0.055, 1])
    .setMetallicFactor(0.3)
    .setRoughnessFactor(0.6);
  let added = 0;
  for (const mesh of root.listMeshes()) {
    if (!(mesh.getName() ?? '').startsWith('Crank_LOD')) continue;
    const crank = root.listNodes().find((node) => node.getMesh() === mesh);
    if (!crank) continue;
    const level = mesh.getName().split('_LOD').pop();
    // Échelle du nœud : les vélos importés sont quantifiés, la géométrie est dans [-1, 1].
    const scale = crank.getScale()[0] || 1;
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION');
      if (!position) continue;
      const array = position.getArray();
      const count = position.getCount();
      const components = position.getElementSize();
      // Axe du pédalier : x et y à zéro ; on garde, de chaque côté, le sommet le plus éloigné de cet axe.
      const best = new Map();
      for (let i = 0; i < count; i++) {
        const x = array[i * components] * scale;
        const y = array[i * components + 1] * scale;
        const z = array[i * components + 2] * scale;
        if (Math.abs(z) < 0.03) continue; // dans l'axe : bras du pédalier, pas la manivelle
        const side = z > 0 ? 1 : -1;
        const distance = Math.hypot(x, y);
        const current = best.get(side);
        if (!current || distance > current.distance) best.set(side, { distance, x, y, z, sign: side });
      }
      for (const tip of best.values()) {
        const sign = tip.sign;
        // Le boîtier se pose au bout de la manivelle, décalé vers l'extérieur de l'axe (AXLE + demi-largeur).
        const outward = (Math.abs(tip.z) + PEDAL.axle + PEDAL.wide / 2) * sign;
        const geometry = boxGeometry([0, 0, outward], [PEDAL.long, PEDAL.thick, PEDAL.wide]);
        const pedalMesh = doc.createMesh(`Pedale_LOD${level}_${sign > 0 ? 'd' : 'g'}`);
        const pedalPrimitive = doc.createPrimitive()
          .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(geometry.positions))
          .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(geometry.normals))
          .setIndices(doc.createAccessor().setType('SCALAR').setArray(geometry.indices))
          .setMaterial(material);
        pedalMesh.addPrimitive(pedalPrimitive);
        const node = doc.createNode(pedalMesh.getName())
          .setMesh(pedalMesh)
          // Le nœud du pédalier porte l'échelle : on la neutralise pour que la pédale reste à sa taille réelle.
          .setScale([1 / scale, 1 / scale, 1 / scale])
          .setTranslation([tip.x / scale, tip.y / scale, 0]);
        crank.addChild(node);
        added++;
      }
    }
  }
  if (added && !dryRun) {
    // Même compression qu'à l'import : meshopt (le décodeur est enregistré côté client pour le style Réel).
    if (doc.getRoot().listExtensionsUsed().some((extension) => extension.extensionName === 'EXT_meshopt_compression')) {
      doc.createExtension(EXTMeshoptCompression).setRequired(true)
        .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
    }
    await io.write(path, doc);
  }
  console.log(`  ${basename(path).padEnd(32)} ${String(added).padStart(3)} pédale(s)${dryRun ? ' (à blanc)' : ''} | ${(statSync(path).size / 1e6).toFixed(2)} Mo`);
  total += added;
}
console.log(`--- ${total} pédale(s) sur ${files.length} vélo(s)`);
