"""Ramène le cintre à la largeur des mains du coureur (le perso doit attraper le guidon).

    blender -b --factory-startup --python tools/blender/bikes/fit_cockpit.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base-mtb.glb \
        --out out/bikes/fit/base-mtb.glb --half-width 0.35

Le coureur V3 pose ses mains à une largeur fixe, donnée par les clips du garage : 0,35 m de demi-largeur sur
la posture VTT (CyclistSeatedHoodsMountain), 0,20 m sur la route (cyclistSeatedHoods). Un cintre de VTT de
84 cm laisse donc les mains 8 cm à l'intérieur des poignées. Le script comprime latéralement la partie
« cintre » de la fourche (tout ce qui est au-dessus de z 0,86 m et au-delà de |y| 0,06 m : barre, poignées,
leviers, gaines) pour que son extrémité tombe à la largeur demandée. Rien d'autre ne bouge : fourche, pivot,
potence, compteur et cadre sont intacts.
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


BIKE = arg('--bike')
OUT = arg('--out', BIKE)
HALF = float(arg('--half-width', '0.35'))
MIN_Z = float(arg('--min-z', '0.86'))
MIN_Y = float(arg('--min-y', '0.06'))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=BIKE)

moved = 0
for obj in [o for o in bpy.data.objects if o.type == 'MESH' and o.data.name.startswith('Fork_LOD')]:
    world = obj.matrix_world
    mesh = obj.data
    # Largeur actuelle de la partie cintre, dans le repère du vélo.
    far = 0.0
    for vertex in mesh.vertices:
        point = world @ vertex.co
        if point.z > MIN_Z and abs(point.y) > far:
            far = abs(point.y)
    if far <= HALF + 0.005:
        print(f'{obj.name} : cintre déjà à {far:.3f} m, rien à faire')
        continue
    factor = HALF / far
    inverse = world.inverted()
    for vertex in mesh.vertices:
        point = world @ vertex.co
        if point.z <= MIN_Z or abs(point.y) <= MIN_Y:
            continue
        local = inverse @ type(point)((point.x, point.y * factor, point.z))
        before = vertex.co.copy()
        vertex.co = local
        if (vertex.co - before).length > 1e-6:
            moved += 1
    print(f'{obj.name} : cintre ramené de {far:.3f} m à {HALF:.3f} m (facteur {factor:.3f}, {moved} sommets cumulés)')

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format='GLB', export_apply=False, export_yup=True)
print('exporté:', OUT, '|', moved, 'sommets déplacés')
