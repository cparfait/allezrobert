"""Liste compacte des objets d'un vélo : nom, maillage, faces, et emprise (x, y, z).

    blender -b --factory-startup --python tools/blender/bikes/inspect_objects.py -- \
        --bike apps/client/public/models/avatar/v3/bike/colnagov3rs2020.glb

Une ligne par objet, pour repérer d'un coup d'œil ce qui manque à un niveau de détail : un cintre, c'est un
objet (ou une partie d'objet) large en y (±0,20 m et plus) et haut (z > 0,85), présent dans LOD0 / LOD1 / LOD2.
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
for o in sorted([x for x in bpy.data.objects if x not in before], key=lambda x: (x.type != 'MESH', x.name)):
    if o.type != 'MESH':
        print(f'  [{o.type}] {o.name}')
        continue
    world = o.matrix_world
    points = [world @ v.co for v in o.data.vertices]
    if not points:
        print(f'  {o.name:20s} {o.data.name:18s}     0 faces | (vide)')
        continue
    lo = [min(p[i] for p in points) for i in range(3)]
    hi = [max(p[i] for p in points) for i in range(3)]
    print(f'  {o.name:20s} {o.data.name:18s} {len(o.data.polygons):5d} faces |'
          f' x {lo[0]:+.3f}..{hi[0]:+.3f} y {lo[1]:+.3f}..{hi[1]:+.3f} z {lo[2]:+.3f}..{hi[2]:+.3f}'
          f' | y max {max(abs(lo[1]), abs(hi[1])):.3f}')
