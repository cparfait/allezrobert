"""Répartition d'un maillage par tranches de hauteur : où sont les éléments hauts (cintre, potence, selle).

    blender -b --factory-startup --python tools/blender/bikes/inspect_bands.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base-mtb.glb --object Fork --object Frame

Donne, pour chaque tranche de 4 cm, l'étendue en largeur (y) et en longueur (x) : un cintre se voit à une
tranche haute et large, une potence à une tranche haute et étroite.
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


def args(name):
    return [argv[i + 1] for i, v in enumerate(argv) if v == name]


BIKE = arg('--bike')
WANTED = args('--object') or ['Fork', 'Frame']
STEP = float(arg('--step', '0.04'))

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=BIKE)
objs = [o for o in bpy.data.objects if o not in before]
print('BIKE', BIKE)

for o in objs:
    if o.type != 'MESH' or o.name.split('.')[0] not in WANTED:
        continue
    pts = [o.matrix_world @ v.co for v in o.data.vertices]
    zs = [p.z for p in pts]
    print(f'--- {o.name} | hauteur {round(min(zs), 3)} -> {round(max(zs), 3)}')
    band = round(max(zs), 2)
    while band > min(zs):
        low = band - STEP
        band_pts = [p for p in pts if low < p.z <= band]
        if band_pts:
            print(f'   z {low:.2f}-{band:.2f} : {len(band_pts):5d} sommets | largeur y'
                  f' {round(max(abs(p.y) for p in band_pts), 3):.3f} | x {round(min(p.x for p in band_pts), 3)}'
                  f' -> {round(max(p.x for p in band_pts), 3)}')
        band = round(low, 2)
