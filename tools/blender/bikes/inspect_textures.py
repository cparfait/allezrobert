"""Couleur moyenne des textures d'un modèle : dit si la livrée d'origine est sombre ou claire.

    blender -b --factory-startup --python tools/blender/bikes/inspect_textures.py -- \
        --bike out/v3/bike/canyonluxmountainbike2019-0-d37334c1d41a.glb

Sans ça, impossible de savoir si « garder la texture d'origine » sur une pièce (fourche, selle,
cintre) donnera du noir ou du blanc : on lit les pixels et on affiche la moyenne.
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


BIKE = arg('--bike')
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=BIKE)

print('BIKE', BIKE)
for image in bpy.data.images:
    if not image.pixels or image.size[0] == 0:
        continue
    px = list(image.pixels)
    count = len(px) // 4
    if not count:
        continue
    step = max(1, count // 40000)
    r = g = b = n = 0.0
    for i in range(0, count, step):
        r += px[i * 4]
        g += px[i * 4 + 1]
        b += px[i * 4 + 2]
        n += 1
    print(f'  {image.name:24s} {image.size[0]}x{image.size[1]} | moyenne '
          f'R {r / n:.3f} V {g / n:.3f} B {b / n:.3f}')

print('--- matériaux : couleur de base et texture')
for material in bpy.data.materials:
    if not material.use_nodes:
        continue
    bsdf = next((n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    base = [round(v, 3) for v in bsdf.inputs['Base Color'].default_value[:3]] if bsdf else None
    textures = [n.image.name for n in material.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image]
    print(f'  {material.name:38s} couleur {base} | textures {textures}')
