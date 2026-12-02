"""Cherche des pédales dans le maillage du pédalier : deux petites plateformes aux extrémités des manivelles.

    blender -b --factory-startup --python tools/blender/bikes/inspect_crank.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base.glb
"""
import bpy
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


BIKE = arg('--bike')

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=BIKE)
objs = [o for o in bpy.data.objects if o not in before]
print('BIKE', BIKE)

for o in objs:
    if o.type != 'MESH' or not o.name.startswith('Crank') or o.name.endswith(('.001', '.002')):
        continue
    pts = [o.matrix_world @ v.co for v in o.data.vertices]
    outer = [p for p in pts if abs(p.y) > 0.055]
    print(f'--- {o.name} : {len(pts)} sommets | y max {round(max(abs(p.y) for p in pts), 3)}')
    print(f'    sommets au-delà de |y| > 5,5 cm (extrémités des manivelles) : {len(outer)}')
    if not outer:
        continue
    for side in (-1, 1):
        side_pts = [p for p in outer if (p.y < 0) == (side < 0)]
        if not side_pts:
            continue
        lo = [min(p[i] for p in side_pts) for i in range(3)]
        hi = [max(p[i] for p in side_pts) for i in range(3)]
        size = [round(hi[i] - lo[i], 3) for i in range(3)]
        print(f'    côté y {"négatif" if side < 0 else "positif"} : {len(side_pts)} sommets |'
              f' taille x {size[0]} y {size[1]} z {size[2]} | centre x {round((lo[0] + hi[0]) / 2, 3)}'
              f' z {round((lo[2] + hi[2]) / 2, 3)}')
