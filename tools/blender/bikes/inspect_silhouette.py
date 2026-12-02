"""Silhouette d'un vélo par tranches de hauteur : détecte un cintre (élément large et haut à l'avant).

    blender -b --factory-startup --python tools/blender/bikes/inspect_silhouette.py -- \
        --bike out/v3/bike/canyonluxmountainbike2019-0-d37334c1d41a.glb

Pour chaque tranche de z (10 cm) on donne l'emprise x et y de tous les sommets, plus la largeur
latérale dans la zone avant (x > 0,35) : un cintre se voit comme une tranche haute dont la largeur
dépasse nettement celle du cadre (qui fait ~0,15 m).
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
points = []
for o in objs:
    world = o.matrix_world
    points.extend(world @ v.co for v in o.data.vertices)
print('BIKE', BIKE, '|', len(points), 'sommets')

step = 0.05
top = max(p.z for p in points)
for i in range(int(top / step) + 1):
    z0, z1 = i * step, (i + 1) * step
    band = [p for p in points if z0 <= p.z < z1]
    if not band:
        continue
    front = [p for p in band if p.x > 0.35]
    width = (min(p.y for p in band), max(p.y for p in band))
    fwidth = ((min(p.y for p in front), max(p.y for p in front)) if front else (0, 0))
    print(f'  z {z0:+.2f}..{z1:+.2f} | {len(band):5d} pts | y {width[0]:+.3f}..{width[1]:+.3f}'
          f' ({width[1] - width[0]:.3f} m) | avant y {fwidth[0]:+.3f}..{fwidth[1]:+.3f}'
          f' ({fwidth[1] - fwidth[0]:.3f} m) | x {min(p.x for p in band):+.3f}..{max(p.x for p in band):+.3f}')
