"""Inventaire d'un vélo livré : objets, matériaux, textures, et repérage du cintre.

    blender -b --factory-startup --python tools/blender/bikes/inspect_bike.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base-mtb.glb

Sert à voir quels éléments existent (cadre, fourche, suspension, cintre) et quels matériaux portent
encore une texture (donc une marque) au lieu d'une couleur unie.
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


BIKE = arg('--bike')

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=BIKE)
objs = [o for o in bpy.data.objects if o not in before]
print('BIKE', BIKE)

for o in sorted(objs, key=lambda o: o.name):
    if o.type != 'MESH':
        print(f'[{o.type}] {o.name}')
        continue
    mesh = o.data
    lo = [min((o.matrix_world @ v.co)[i] for v in mesh.vertices) for i in range(3)] if mesh.vertices else [0, 0, 0]
    hi = [max((o.matrix_world @ v.co)[i] for v in mesh.vertices) for i in range(3)] if mesh.vertices else [0, 0, 0]
    counts = {}
    for poly in mesh.polygons:
        slot = mesh.materials[poly.material_index] if poly.material_index < len(mesh.materials) else None
        name = slot.name if slot else '?'
        counts[name] = counts.get(name, 0) + 1
    print(f'[{o.name}] {len(mesh.vertices)} sommets | bbox x {round(lo[0], 3)}..{round(hi[0], 3)}'
          f' y {round(lo[1], 3)}..{round(hi[1], 3)} z {round(lo[2], 3)}..{round(hi[2], 3)}')
    for name, faces in sorted(counts.items(), key=lambda kv: -kv[1]):
        material = bpy.data.materials.get(name)
        textures = []
        if material and material.use_nodes:
            textures = [n.image.name for n in material.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image]
        base = None
        if material and material.use_nodes:
            bsdf = next((n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            if bsdf:
                base = [round(v, 3) for v in bsdf.inputs['Base Color'].default_value[:3]]
        print(f'    {name:34s} {faces:5d} faces | couleur {base} | textures {textures if textures else "aucune"}')

print('--- nœuds dont le nom parle du cintre / de la suspension')
for o in objs:
    if any(k in o.name.lower() for k in ('bar', 'stem', 'cockpit', 'susp', 'shock', 'fork')):
        print('   ', o.name, '| type', o.type,
              '| sommets', len(o.data.vertices) if o.type == 'MESH' else '-')
