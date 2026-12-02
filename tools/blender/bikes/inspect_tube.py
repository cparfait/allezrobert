"""Mesure le tube oblique d'un cadre : ses deux extrémités réelles, pour centrer une inscription dessus.

    blender -b --factory-startup --python tools/blender/bikes/inspect_tube.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base.glb

Le tube va du pédalier (nœud Crank) au bas du tube de direction, et non à la couronne de fourche : cette
dernière est plus haut, d'où une inscription trop levée. Le bas du tube de direction est mesuré comme le
point le plus bas de la colonne de sommets du cadre alignée sur la couronne.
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


def world_loc(prefix):
    for o in objs:
        if o.name.startswith(prefix):
            return o.matrix_world.translation.copy()
    return None


bb = world_loc('Crank')
crown = world_loc('Fork')
frame_objs = [o for o in objs if o.type == 'MESH' and o.data.name.startswith('Frame_LOD0')]
pts = [o.matrix_world @ v.co for o in frame_objs for v in o.data.vertices]
print('pédalier', [round(v, 3) for v in bb], '| couronne', [round(v, 3) for v in crown])
print('cadre :', len(pts), 'sommets, bbox z', round(min(p.z for p in pts), 3), '->', round(max(p.z for p in pts), 3))

# Colonne du tube de direction : sommets du cadre proches en x de la couronne, au-dessus du tube oblique.
for dx in (0.02, 0.03, 0.04, 0.05):
    column = [p for p in pts if abs(p.x - crown.x) <= dx and p.z > (bb.z + crown.z) / 2 - 0.12]
    if not column:
        continue
    low = min(column, key=lambda p: p.z)
    print(f'  colonne du tube de direction (|x - couronne| <= {dx}) : {len(column)} sommets,'
          f' bas à z {round(low.z, 3)} (x {round(low.x, 3)})')

# Épaisseur du cadre le long de la corde : le tube oblique est large, ses jonctions moins.
mid = bb.lerp(crown, 0.5)
dirv = (crown - bb)
length = dirv.length
dirv = dirv / length
print('corde pédalier-couronne : longueur', round(length, 3), 'inclinaison',
      round(__import__('math').degrees(__import__('math').atan2(dirv.z, dirv.x)), 1), '°')
for i in range(11):
    s = i / 10.0
    p = bb + dirv * (length * s)
    near = [q for q in pts if abs(q.x - p.x) < 0.02 and abs(q.z - p.z) < 0.02]
    if near:
        print(f'  à {int(s * 100):3d} % : x {round(p.x, 3)} z {round(p.z, 3)} |'
              f' demi-épaisseur y {round(max(abs(q.y) for q in near), 4)} | {len(near)} sommets')
