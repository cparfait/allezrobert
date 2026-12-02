"""Rendu d'aperçu d'un vélo livré, pour vérifier de l'œil ce que les mesures décrivent.

    blender -b --factory-startup --python tools/blender/bikes/render_bike.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base-mtb.glb --out out/apercu-mtb.png \
        [--view three-quarter|side|front] [--size 900]

Rendu Workbench (couleur des matériaux, occlusion) : c'est la couleur des matières qu'on veut voir — la
fourche, le cintre et la selle doivent rester noirs quand le cadre est colorié.
"""
import bpy
import math
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


BIKE = arg('--bike')
OUT = arg('--out', 'out/apercu.png')
VIEW = arg('--view', 'three-quarter')
SIZE = int(arg('--size', '900'))
COLOUR = arg('--frame-color')
if not BIKE:
    raise SystemExit('Il faut --bike <fichier.glb>.')

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=BIKE)

# Le jeu teinte le matériau PAINT : on fait pareil pour voir le vélo tel qu'il apparaît dans le garage.
if COLOUR:
    value = COLOUR.lstrip('#')
    tone = tuple(int(value[i:i + 2], 16) / 255.0 for i in (0, 2, 4)) + (1.0,)
    paint = bpy.data.materials.get('PAINT')
    if paint and paint.use_nodes:
        bsdf = next((n for n in paint.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf:
            bsdf.inputs['Base Color'].default_value = tone
            print('cadre teinté', COLOUR)

points = []
for o in bpy.data.objects:
    if o.type != 'MESH':
        continue
    mw = o.matrix_world
    points.extend(mw @ v.co for v in o.data.vertices)
lo = Vector((min(p.x for p in points), min(p.y for p in points), min(p.z for p in points)))
hi = Vector((max(p.x for p in points), max(p.y for p in points), max(p.z for p in points)))
centre = (lo + hi) / 2
size = max(hi.x - lo.x, hi.z - lo.z)
print('emprise', [round(v, 3) for v in lo], [round(v, 3) for v in hi])

scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
shading = scene.display.shading
shading.light = 'STUDIO'
# TEXTURE : c'est la texture (ou la couleur unie) qui dit si une pièce est noire ou blanche ; MATERIAL ne
# montre que la couleur de base du nœud BSDF, à 0,8 sur presque tous les vélos Zwift.
shading.color_type = 'TEXTURE'
shading.show_cavity = True
shading.show_shadows = True
scene.world = bpy.data.worlds.new('w')
scene.world.color = (0.86, 0.87, 0.88)
scene.render.film_transparent = False
scene.render.resolution_x = SIZE
scene.render.resolution_y = SIZE

cam_data = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.lens = 60

if VIEW == 'side':
    cam.location = (centre.x, lo.y - size * 2.4, centre.z + 0.05)
    cam.rotation_euler = (math.radians(90), 0, 0)
elif VIEW == 'front':
    cam.location = (hi.x + size * 1.6, centre.y, centre.z + 0.15)
    cam.rotation_euler = (math.radians(90), 0, math.radians(90))
else:
    # Trois quarts arrière gauche, comme la capture qui a servi à discuter du VTT.
    cam.location = (centre.x - size * 0.95, lo.y - size * 1.15, centre.z + size * 0.55)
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
