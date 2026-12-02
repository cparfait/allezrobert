"""Étendue de la peau dessinée dans le maillage du maillot (le V visible sous le col).

    blender -b --factory-startup --python tools/blender/bikes/inspect_jersey.py -- \
        --rider apps/client/public/models/avatar/v3/rider/homme.glb

Pour chaque maillage qui porte à la fois le maillot (CyclistKIT) et de la peau (FLESH), donne
l'étendue des faces de peau : hauteur, demi-largeur, et position avant. C'est exactement la zone que
le col fermé doit repeindre.
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


RIDER = arg('--rider')

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=RIDER)
objs = [o for o in bpy.data.objects if o not in before]
print('RIDER', RIDER)

for o in sorted(objs, key=lambda o: o.name):
    if not o.name.startswith('LOD0_g'):
        continue
    mesh = o.data
    if not mesh.polygons:
        continue
    names = [m.name if m else '?' for m in mesh.materials]
    if not any(n.startswith('CyclistKIT') for n in names):
        continue
    print('---', o.name, sorted(set(names)))
    for slot, name in enumerate(names):
        pts = []
        for poly in mesh.polygons:
            if poly.material_index != slot:
                continue
            centre = o.matrix_world @ poly.center
            pts.append((centre.x, centre.z, -centre.y))  # jeu : x avant, y haut, z latéral
        if not pts:
            continue
        print(f'   {name:14s} {len(pts):5d} faces | y {round(min(p[1] for p in pts), 3)} ->'
              f' {round(max(p[1] for p in pts), 3)} | |z| max {round(max(abs(p[2]) for p in pts), 3)}'
              f' | x {round(min(p[0] for p in pts), 3)} -> {round(max(p[0] for p in pts), 3)}')
