"""Rendu d'aperçu d'une coupe de cheveux livrée, pour la nommer et vérifier sa forme.

    blender -b --factory-startup --python tools/blender/avatar/render_hair.py -- \
        --hair out/v3/gear/1679-model-0-4e16fe0eddfb.glb --out out/apercu-coupe.png [--size 320]

Rendu Workbench, trois quarts avant : la forme seule importe (les coupes n'ont ni texture ni couleur à ce stade).
"""
import bpy
import math
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


HAIR = arg('--hair')
OUT = arg('--out', 'out/apercu-coupe.png')
SIZE = int(arg('--size', '320'))
if not HAIR:
    raise SystemExit('Il faut --hair <fichier.glb>.')

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=HAIR)

points = []
for o in bpy.data.objects:
    if o.type != 'MESH':
        continue
    mw = o.matrix_world
    points.extend(mw @ v.co for v in o.data.vertices)
lo = Vector((min(p.x for p in points), min(p.y for p in points), min(p.z for p in points)))
hi = Vector((max(p.x for p in points), max(p.y for p in points), max(p.z for p in points)))
centre = (lo + hi) / 2
size = max(hi.x - lo.x, hi.z - lo.z, hi.y - lo.y) or 0.01
print('emprise', [round(v, 3) for v in lo], [round(v, 3) for v in hi])

scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
shading = scene.display.shading
shading.light = 'STUDIO'
shading.color_type = 'SINGLE'
shading.single_color = (0.32, 0.22, 0.16)
shading.show_cavity = True
shading.show_shadows = True
scene.world = bpy.data.worlds.new('w')
scene.world.color = (0.9, 0.9, 0.92)
scene.render.resolution_x = SIZE
scene.render.resolution_y = SIZE
scene.render.film_transparent = False

cam_data = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.lens = 70
# Les coupes du modèle sont dans le repère du corps : X vers l'avant, Y vers le haut, Z latéral (comme les
# accessoires). Trois quarts avant, un peu au-dessus.
cam.location = (centre.x + size * 1.9, centre.y + size * 0.5, centre.z - size * 0.9)
aim = bpy.data.objects.new('aim', None)
scene.collection.objects.link(aim)
aim.location = centre
track = cam.constraints.new('TRACK_TO')
track.target = aim
track.track_axis = 'TRACK_NEGATIVE_Z'
track.up_axis = 'UP_Y'

scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print('aperçu', OUT)
