"""Couleur réellement rendue par zone du vélo, lue dans la texture à l'UV de chaque face.

    blender -b --factory-startup --python tools/blender/bikes/inspect_zone_color.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base-mtb.glb

Permet de répondre sans image à « la selle est-elle noire ? » : pour chaque zone (selle, cintre,
potence, fourche, cadre, roues) on donne le matériau, le nombre de faces et la couleur moyenne
échantillonnée dans la texture (ou la couleur unie du matériau s'il n'y a pas de texture).
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


BIKE = arg('--bike')
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=BIKE)
objs = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
print('BIKE', BIKE)

ZONES = {
    'selle': lambda c: c.z > 0.94 and c.x < -0.15,
    'tube de selle (sous la selle)': lambda c: -0.25 < c.x < -0.02 and 0.78 < c.z < 0.93 and abs(c.y) < 0.06,
    'suspension (intérieur du cadre)': lambda c: 0.05 < c.x < 0.38 and 0.60 < c.z < 0.92 and abs(c.y) < 0.06,
    'cintre (large)': lambda c: c.z > 0.84 and abs(c.y) > 0.12,
    'potence / pivot': lambda c: c.z > 0.93 and c.x > 0.35 and abs(c.y) <= 0.12,
    'fourche (bas)': lambda c: c.x > 0.62 and c.z < 0.8,
    'cadre': lambda c: abs(c.y) <= 0.12 and 0.35 < c.z < 0.9 and -0.6 < c.x < 0.5,
    'roue avant': lambda c: c.x > 0.6 and c.z < 0.72,
}

samplers = {}


def sampler_for(material):
    if material.name in samplers:
        return samplers[material.name]
    image = None
    if material.use_nodes:
        node = next((n for n in material.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image), None)
        image = node.image if node else None
    if image is not None:
        try:
            image.colorspace_settings.name = 'sRGB'
            image.reload()
        except Exception:
            pass
    samplers[material.name] = (image, list(image.pixels) if image is not None else None,
                               image.size[0] if image is not None else 0,
                               image.size[1] if image is not None else 0)
    return samplers[material.name]


def sample(material, u, v):
    image, px, w, h = sampler_for(material)
    if image is None or not px or not w or not h:
        return None
    x = int((u % 1.0) * (w - 1))
    y = int((v % 1.0) * (h - 1))
    i = (y * w + x) * 4
    return px[i], px[i + 1], px[i + 2]


for label, test in ZONES.items():
    stats = {}
    for o in objs:
        mesh = o.data
        world = o.matrix_world
        uvs = mesh.uv_layers.active.data if mesh.uv_layers.active else None
        for poly in mesh.polygons:
            centre = world @ poly.center
            if not test(centre):
                continue
            slot = mesh.materials[poly.material_index] if poly.material_index < len(mesh.materials) else None
            key = (o.name, slot.name if slot else '?')
            entry = stats.setdefault(key, [0, [0.0, 0.0, 0.0], 0])
            entry[0] += 1
            if slot is not None and uvs is not None:
                loop_uv = uvs[poly.loop_start].uv
                colour = sample(slot, loop_uv[0], loop_uv[1])
                if colour:
                    entry[1] = [entry[1][i] + colour[i] for i in range(3)]
                    entry[2] += 1
    print(f'  {label} :')
    if not stats:
        print('      (aucune face)')
    for (obj, mat), (faces, acc, n) in sorted(stats.items(), key=lambda kv: -kv[1][0]):
        if n:
            avg = ', '.join(f'{v / n:.2f}' for v in acc)
            detail = f'texture ~({avg})'
        else:
            material = bpy.data.materials.get(mat)
            bsdf = next((x for x in material.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'), None) \
                if material and material.use_nodes else None
            base = ', '.join(f'{v:.2f}' for v in bsdf.inputs['Base Color'].default_value[:3]) if bsdf else '?'
            detail = f'uni ({base})'
        print(f'      {obj:18s} {mat:26s} {faces:5d} faces | {detail}')
