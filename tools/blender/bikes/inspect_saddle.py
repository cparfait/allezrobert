"""Repère la selle et la tige de selle dans le maillage du cadre (à peindre en noir).

    blender -b --factory-startup --python tools/blender/bikes/inspect_saddle.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base.glb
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

for o in objs:
    if o.type != 'MESH' or o.name != 'Frame':
        continue
    print('--- Frame :', len(o.data.polygons), 'faces')
    bands = {}
    for poly in o.data.polygons:
        c = o.matrix_world @ poly.center
        if c.z < 0.80:
            continue
        k = round(c.z / 0.02) * 0.02
        b = bands.setdefault(round(k, 2), {'n': 0, 'xmin': 9, 'xmax': -9, 'ymax': 0})
        b['n'] += 1
        b['xmin'] = min(b['xmin'], c.x)
        b['xmax'] = max(b['xmax'], c.x)
        b['ymax'] = max(b['ymax'], abs(c.y))
    for k in sorted(bands):
        b = bands[k]
        print(f'   z {k:.2f} : {b["n"]:4d} faces | x {round(b["xmin"], 3)} -> {round(b["xmax"], 3)}'
              f' | |y| max {round(b["ymax"], 3)}')
