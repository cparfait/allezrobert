"""Mesure la zone du cintre d'un vélo : position des poignées existantes et dessus de la potence.

    blender -b --factory-startup --python tools/blender/bikes/inspect_bar.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base-mtb.glb

Sert à poser un cintre au bon endroit (hauteur, avancement, largeur) quand le modèle n'en a pas.
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


BIKE = arg('--bike')
MIN_Z = float(arg('--z', '0.85'))

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=BIKE)
objs = [o for o in bpy.data.objects if o not in before]
print('BIKE', BIKE)

for o in objs:
    if o.type != 'MESH' or o.name.split('.')[0] != 'Fork' or o.name != 'Fork':
        continue
    mesh = o.data
    wide = [o.matrix_world @ poly.center for poly in mesh.polygons
            if (o.matrix_world @ poly.center).z >= MIN_Z and abs((o.matrix_world @ poly.center).y) >= 0.10]
    narrow = [o.matrix_world @ poly.center for poly in mesh.polygons
              if (o.matrix_world @ poly.center).z >= MIN_Z and abs((o.matrix_world @ poly.center).y) < 0.10]
    if wide:
        n = len(wide)
        print('  éléments larges (côté cintre) :', n, 'faces')
        print('    x moyen', round(sum(p.x for p in wide) / n, 3),
              '| z moyen', round(sum(p.z for p in wide) / n, 3),
              '| y max', round(max(abs(p.y) for p in wide), 3))
        print('    x', round(min(p.x for p in wide), 3), '->', round(max(p.x for p in wide), 3),
              '| z', round(min(p.z for p in wide), 3), '->', round(max(p.z for p in wide), 3))
    if narrow:
        n = len(narrow)
        print('  éléments centraux (potence, pivot) :', n, 'faces')
        print('    x moyen', round(sum(p.x for p in narrow) / n, 3),
              '| z moyen', round(sum(p.z for p in narrow) / n, 3))
        print('    x', round(min(p.x for p in narrow), 3), '->', round(max(p.x for p in narrow), 3),
              '| z', round(min(p.z for p in narrow), 3), '->', round(max(p.z for p in narrow), 3))
