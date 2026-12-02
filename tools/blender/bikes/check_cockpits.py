"""Cherche les vélos livrés auxquels il manque un cintre.

    blender -b --factory-startup --python tools/blender/bikes/check_cockpits.py -- \
        --dir apps/client/public/models/avatar/v3/bike [--pattern base*.glb]

Un cintre, à hauteur de guidon (z > 0,85 m), est nécessairement large : au moins 30 cm d'un bout à l'autre
(|y| > 0,15). Sans ça, le coureur roule les mains dans le vide — c'est ce qui est arrivé au Colnago V3RS,
dont le modèle n'a ni cintre ni potence, et au Canyon Lux (deux fils de 45 cm seulement).
"""
import bpy
import glob
import os
import sys

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


DIRECTORY = arg('--dir', 'apps/client/public/models/avatar/v3/bike')
PATTERN = arg('--pattern', '*.glb')
MIN_Y = float(arg('--min-y', '0.15'))
MIN_Z = float(arg('--min-z', '0.85'))

files = sorted(glob.glob(os.path.join(DIRECTORY, PATTERN)))
print(f'{len(files)} fichier(s) dans {DIRECTORY}')
missing = []
for path in files:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    widest = 0.0
    where = ''
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        world = o.matrix_world
        best = 0.0
        for v in o.data.vertices:
            p = world @ v.co
            if p.z > MIN_Z and abs(p.y) > best:
                best = abs(p.y)
        if best > widest:
            widest = best
            where = o.name
    name = os.path.basename(path)
    if widest < MIN_Y:
        missing.append(name)
        print(f'  SANS CINTRRE  {name:44s} | max |y| à z > {MIN_Z} : {widest:.3f} m ({where})')
    else:
        print(f'  ok            {name:44s} | max |y| à z > {MIN_Z} : {widest:.3f} m ({where})')

print(f'--- {len(missing)} vélo(s) sans cintre : {", ".join(missing) if missing else "aucun"}')
