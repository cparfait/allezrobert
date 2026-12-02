// Contrôle d'un vélo livré : lecture par glTF-Transform (décode meshopt), textures ré-encodables, noms des
// nœuds et présence de géométrie. Sert après tools/import_v3_bikes.ps1 : un bloc binaire mal recalculé passait
// inaperçu (vélos sans textures, géométrie lue à côté) et aucun test côté client ne lit le binaire.
//
//   node tools/blender/check_bike_glb.mjs apps/client/public/models/avatar/v3/bike/trekmadone.glb [autre.glb …]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

/**
 * Signature d'une image encodée. Les positions sont quantifiées (KHR_mesh_quantization) : leurs bornes sont en
 * unités entières et ne disent rien de l'échelle, on juge donc sur les textures, les noms et la géométrie.
 */
function signature(bytes) {
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57) return 'webp';
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpeg';
  return 'inconnu';
}

let failures = 0;
for (const path of process.argv.slice(2)) {
  const doc = await io.read(path);
  const root = doc.getRoot();
  const meshes = root.listMeshes();
  const textures = root.listTextures();
  const nodes = root.listNodes().map((node) => node.getName());
  const materials = root.listMaterials();
  const formats = new Set(textures.map((texture) => signature([...(texture.getImage() ?? [])].slice(0, 12))));
  let vertices = 0;
  let unbounded = 0;
  for (const mesh of meshes) {
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION');
      if (!position) continue;
      vertices += position.getCount();
      const values = position.getMin([]).concat(position.getMax([]));
      if (values.some((value) => !Number.isFinite(value))) unbounded++;
    }
  }
  const problems = [];
  if (!nodes.some((name) => /^LOD[0-2]$/.test(name ?? ''))) problems.push('pas de niveaux de détail');
  if (!materials.length) problems.push('aucun matériau');
  if (!textures.length) problems.push('aucune texture');
  if (formats.has('inconnu')) problems.push('texture illisible');
  if (vertices < 1000) problems.push(`géométrie famélique (${vertices} sommets)`);
  if (unbounded) problems.push(`${unbounded} primitive(s) sans bornes`);
  if (problems.length) failures++;
  console.log(
    `${path.split(/[\\/]/).pop().padEnd(30)} ${String(meshes.length).padStart(3)} maillages |` +
    ` ${String(textures.length).padStart(2)} textures [${[...formats].join(',')}] |` +
    ` ${String(vertices).padStart(6)} sommets | ${problems.length ? 'PROBLÈME : ' + problems.join(', ') : 'ok'}`,
  );
}
process.exit(failures ? 1 : 0);
