"""Ajoute un cintre plat à un vélo qui n'en a pas (le VTT du catalogue V3 n'a que des bouts de poignées).

    blender -b --factory-startup --python tools/blender/bikes/add_bar.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base-mtb.glb \
        --out out/bikes/marks/base-mtb.glb [--show]

Le cintre est posé sur les éléments déjà présents dans le modèle : les bouts larges du VTT (108 faces,
34,8 cm²) sont centrés à x 0,556 / z 0,893 et vont jusqu'à ±21,6 cm ; la potence et le pivot sont centrés
à x 0,507 / z 0,921. La barre reprend cette largeur et cette position, avec une potence qui la relie au
pivot. Elle prend la peinture du cadre (matériau PAINT, donc le coloris choisi) et des poignées noires.

Le script est idempotent : relancé sur un vélo qui a déjà la barre, il la remplace.
"""
import bpy
import math
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


def flag(name):
    return name in argv


BIKE = arg('--bike')
OUT = arg('--out')
# Position mesurée sur le VTT (voir la docstring) : surchargeable pour un autre modèle.
BAR_X = float(arg('--bar-x', '0.556'))
BAR_Z = float(arg('--bar-z', '0.893'))
BAR_HALF = float(arg('--half', '0.216'))
BAR_RADIUS = float(arg('--radius', '0.011'))
STEM_X = float(arg('--stem-x', '0.500'))
STEM_Z = float(arg('--stem-z', '0.930'))
GRIP = float(arg('--grip', '0.017'))

if not BIKE or not OUT:
    raise SystemExit('Il faut --bike <entrée.glb> et --out <sortie.glb>.')

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=BIKE)
objs = [o for o in bpy.data.objects if o not in before]
print('BIKE', BIKE)

# Reprise d'un fichier déjà muni de la barre : on l'enlève d'abord.
for o in [o for o in objs if o.name.startswith('Handlebar')]:
    objs.remove(o)
    bpy.data.objects.remove(o, do_unlink=True)

paint = bpy.data.materials.get('PAINT')
if paint is None:
    raise SystemExit('Pas de matériau PAINT : lancer bike_team.py d’abord (il nomme la peinture).')
grip = bpy.data.materials.get('poignee')
if grip is None:
    grip = bpy.data.materials.new('poignee')
    grip.use_nodes = True
    bsdf = next((n for n in grip.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf:
        bsdf.inputs['Base Color'].default_value = (0.02, 0.02, 0.022, 1.0)
        bsdf.inputs['Roughness'].default_value = 0.75
        bsdf.inputs['Metallic'].default_value = 0.0

lods = {node.name: node for node in objs if node.type == 'EMPTY' and node.name.startswith('LOD')}
if not lods:
    raise SystemExit('Aucun nœud LOD dans le fichier.')


def add_part(name, radius, depth, location, rotation=(0.0, 0.0, 0.0), vertices=16):
    bpy.ops.mesh.primitive_cylinder_add(radius=radius, depth=depth, vertices=vertices,
                                        location=location, rotation=rotation)
    part = bpy.context.active_object
    part.name = name
    return part


pieces = []
# La barre : un cylindre couché sur l'axe latéral (y), du côté gauche au côté droit.
pieces.append(add_part('bar', BAR_RADIUS, BAR_HALF * 2, (BAR_X, 0.0, BAR_Z), (math.radians(90), 0.0, 0.0)))
# Poignées : deux manchons plus épais aux extrémités.
for side in (-1.0, 1.0):
    pieces.append(add_part('grip', GRIP, 0.09, (BAR_X, side * (BAR_HALF - 0.045), BAR_Z), (math.radians(90), 0.0, 0.0)))
# Potence : du pivot jusqu'à la barre.
start = Vector((STEM_X, 0.0, STEM_Z))
end = Vector((BAR_X, 0.0, BAR_Z))
axis = end - start
stem = add_part('stem', 0.016, axis.length, (start + end) / 2)
stem.rotation_mode = 'QUATERNION'
stem.rotation_quaternion = Vector((0.0, 0.0, 1.0)).rotation_difference(axis.normalized())
pieces.append(stem)

# Un seul maillage, deux matières : peinture du cadre pour la barre et la potence, noir pour les poignées.
bpy.ops.object.select_all(action='DESELECT')
for part in pieces:
    part.select_set(True)
bpy.context.view_layer.objects.active = pieces[0]
bpy.ops.object.join()
bar = bpy.context.active_object
bar.name = 'Handlebar'
bar.data.materials.clear()
bar.data.materials.append(paint)
bar.data.materials.append(grip)
# Les poignées sont les deux cylindres les plus épais : repérés par leur distance à l'axe central.
for poly in bar.data.polygons:
    # Repère du vélo : les centres de faces sont locaux à l'objet fusionné.
    centre = bar.matrix_world @ poly.center
    poly.material_index = 1 if abs(centre.y) > BAR_HALF - 0.10 and abs(centre.x - BAR_X) < 0.05 else 0

# Une copie par niveau de détail, sous le nœud LOD correspondant : le vélo montre toujours la barre.
copies = [bar]
for name in sorted(lods):
    if name == 'LOD0':
        bar.name = 'Handlebar_LOD0'
        bar.parent = lods[name]
        continue
    copy = bar.copy()
    copy.data = bar.data.copy()
    copy.name = 'Handlebar_' + name
    copy.parent = lods[name]
    bpy.context.scene.collection.objects.link(copy)
    copies.append(copy)
print('cintre posé : largeur', round(BAR_HALF * 2 * 100), 'cm | hauteur', BAR_Z, '| avancement', BAR_X)

# --- Export (mêmes options que bike_team.py)
bpy.ops.object.select_all(action='DESELECT')
for o in objs:
    o.select_set(True)
for o in copies:
    o.select_set(True)
    o.hide_set(False)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format='GLB', export_apply=False, export_yup=True)
print('exporté:', OUT)
