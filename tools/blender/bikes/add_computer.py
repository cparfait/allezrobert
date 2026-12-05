"""Ajoute le compteur du vélo réel (Garmin du cintre) sur un vélo V3.

Le compteur vient du modèle du vélo réel (`computer` + `computer_screen`, dans le maillage `cockpit`) ; il est
monté sur un bras déporté devant la partie centrale du cintre, écran vers le haut.
`--no-mount` conserve la pose directe sur le dessus du cintre.

Repères : les deux vélos sont en mètres et en Y vers le haut, mais l'avant du vélo réel est +Z (axle_front à
z +0,59) et celui du V3 est +X (FrontWheel à x +0,577). Le passage de l'un à l'autre est donc un quart de
tour, qui devient -90° autour de Z dans Blender.

Usage :
  blender -b --factory-startup --python tools/blender/bikes/add_computer.py -- \
      --bike <velo-v3.glb> --source <velo-reel.glb> --out <sortie.glb>
"""
import bpy
import bmesh
import math
import re
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def flag(name):
    return name in argv


def arg(name, default=None):
    if name in argv:
        return argv[argv.index(name) + 1]
    return default


TARGET = arg('--bike')
SOURCE = arg('--source', 'apps/client/public/models/bikes/aero.glb')
OUT = arg('--out', TARGET)
LIFT = float(arg('--lift', '0.003'))
if not TARGET:
    raise SystemExit('Il faut --bike <velo-v3.glb>.')

# --- 1. Poste de pilotage du vélo V3 (en Blender : X avant, Y latéral, Z haut)
bpy.ops.wm.read_factory_settings(use_empty=True)
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=TARGET)
target_objs = [o for o in bpy.data.objects if o not in before]

# Idempotence : si le vélo porte déjà un compteur (deuxième passage), on l'enlève d'abord, sinon il
# serait ajouté une deuxième fois et les matériaux de la source arriveraient renommés en .001.
for o in [o for o in target_objs if o.type == 'MESH']:
    if not any(s.material and (s.material.name or '').split('.')[0] in ('computer', 'computer_screen') for s in o.material_slots):
        continue
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bm = bmesh.from_edit_mesh(o.data)
    gone = {i for i, m in enumerate(o.data.materials) if m and (m.name or '').split('.')[0] in ('computer', 'computer_screen')}
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in gone], context='FACES')
    bmesh.update_edit_mesh(o.data)
    bpy.ops.object.mode_set(mode='OBJECT')
    o.select_set(False)
    print('compteur déjà présent, retiré de', o.name, '| faces restantes', len(o.data.polygons))
    if not o.data.polygons:
        target_objs.remove(o)
        bpy.data.objects.remove(o, do_unlink=True)

# Le cintre est dans le noeud Fork (le cadre ne contient que le tube de direction). --cockpit permet de
# restreindre la recherche à un autre objet quand le poste de pilotage est rangé ailleurs.
COCKPIT = arg('--cockpit', r'^(Fork|Frame|Handlebar|Bars?|Stem|Cockpit)')
cockpit = [o for o in target_objs if o.type == 'MESH' and re.match(COCKPIT, o.name)]
pts = []
for o in cockpit:
    mw = o.matrix_world
    for v in o.data.vertices:
        pts.append(mw @ v.co)
central = [p for p in pts if abs(p.y) < 0.04 and p.x > 0.30]
if not central:
    raise SystemExit('Cintre introuvable : aucun sommet haut dans l’axe.')

# Dégagement entre le dos du boîtier et le bord avant de la partie centrale du cintre.
GAP = float(arg('--gap', '0.012'))
wide = [p for p in pts if p.z > 0.85 and abs(p.y) < 0.25 and p.x > 0.30]
if not wide:
    raise SystemExit('Poste de pilotage introuvable : aucun sommet haut autour de l’axe.')
bar_front = max(p.x for p in wide)
top = max(p.z for p in central)
# Plat du cintre : plus longue plage CONTIGUË au niveau du dessus. Indispensable pour reposer le
# compteur sans support, le cintre du V3 plongeant de 9 cm juste devant la potence.
STEP = 0.02
profile = {}
for p in central:
    k = round(math.floor(p.x / STEP) * STEP, 2)
    profile[k] = max(profile.get(k, -9.0), p.z)
best, run = [], []
for k in sorted(profile):
    if profile[k] >= top - 0.005:
        run.append(k)
        continue
    if len(run) > len(best):
        best = run
    run = []
if len(run) > len(best):
    best = run
if not best:
    raise SystemExit('Aucun plat sur le cintre.')
flat_back = best[0]
flat_front = best[-1] + STEP
bar_x = (flat_back + flat_front) / 2
print('cintre : avant', round(bar_front, 3), '| dessus max', round(top, 3),
      '| plat', round(flat_back, 3), '->', round(flat_front, 3))

# --- 2. Le compteur du vélo réel
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=SOURCE)
source_objs = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
def comp_mat(name):
    """Nom de matériau sans le suffixe .001 que Blender ajoute en cas de doublon."""
    return (name or '').split('.')[0] in ('computer', 'computer_screen')


computer = []
for o in source_objs:
    if any(s.material and comp_mat(s.material.name) for s in o.material_slots):
        computer.append(o)
print('candidats compteur :', [o.name for o in computer])
if not computer:
    raise SystemExit('Aucun maillage avec les matériaux computer / computer_screen.')

# --- 3. On ne garde que les faces du compteur, dans un objet à part
bpy.ops.object.select_all(action='DESELECT')
parts = []
for o in computer:
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bm = bmesh.from_edit_mesh(o.data)
    keep = {i for i, m in enumerate(o.data.materials) if m and comp_mat(m.name)}
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index not in keep], context='FACES')
    bmesh.update_edit_mesh(o.data)
    bpy.ops.object.mode_set(mode='OBJECT')
    o.select_set(False)
    if o.data.polygons:
        parts.append(o)
if not parts:
    raise SystemExit('Le compteur est vide après découpe.')
print('maillages du compteur :', [(o.name, len(o.data.polygons)) for o in parts])

# --- 4. Quart de tour (repère vélo réel -> repère V3) puis pose sur le cintre
# L'importateur glTF met les objets en rotation quaternion : sans repasser en euler, rotation_euler est
# ignoré. L'avant du vélo réel est +Z, ce qui devient -Y dans Blender ; c'est donc +90° autour de Z qui
# amène cet avant sur +X, l'avant du vélo V3. Avec -90° le boîtier reste dans l'axe mais à l'envers, et
# l'écran se lit la tête en bas.
for o in parts:
    o.rotation_mode = 'XYZ'
    o.rotation_euler = (0.0, 0.0, math.radians(90))
bpy.context.view_layer.update()

# Témoin de sens : le sommet le plus en avant du modèle d'origine (glTF +Z, donc -Y dans Blender) doit
# finir du côté +X, c'est-à-dire vers l'avant du vélo V3.
front_local = min((v.co for o in parts for v in o.data.vertices), key=lambda c: c.y, default=None)
if front_local is not None:
    o0 = parts[0]
    mw = o0.matrix_world
    p0 = mw @ front_local
    print('témoin avant (repère local)', [round(c, 3) for c in front_local], '-> après rotation X', round(p0.x, 3),
          '(doit être positif)')

allpts = []
for o in parts:
    mw = o.matrix_world
    for v in o.data.vertices:
        allpts.append(mw @ v.co)
lo = Vector((min(p.x for p in allpts), min(p.y for p in allpts), min(p.z for p in allpts)))
hi = Vector((max(p.x for p in allpts), max(p.y for p in allpts), max(p.z for p in allpts)))
print('compteur tourné : X', round(lo.x, 3), '->', round(hi.x, 3), '| Y', round(lo.y, 3), '->', round(hi.y, 3),
      '| Z', round(lo.z, 3), '->', round(hi.z, 3))

# --- 5. Pose : centré sur le plat du cintre, posé sur la surface SOUS son emprise
if flag('--no-mount'):
    # Sans support, le compteur repose sur le cintre et son bord AVANT vient au bout du plat central :
    # au milieu du plat il paraît trop en arrière, au-delà le cintre du V3 n'existe plus.
    dx = flat_front - hi.x
    print('pose : bord avant au bout du plat', round(flat_front, 3))
else:
    dx = flat_front + GAP - lo.x
dy = -(lo.y + hi.y) / 2
foot = [p for p in pts if abs(p.y) < 0.04 and lo.x + dx - 0.005 <= p.x <= hi.x + dx + 0.005]
surface = max((p.z for p in foot), default=top) if flag('--no-mount') else top
print('surface sous le compteur :', round(surface, 3), '|', len(foot), 'sommets du cintre dans l’emprise')
dz = (surface + LIFT) - lo.z
for o in parts:
    o.location = Vector((o.location.x + dx, o.location.y + dy, o.location.z + dz))
bpy.context.view_layer.update()
print('décalage', [round(v, 4) for v in (dx, dy, dz)])

def vertical_hit(objects, x, y, z, direction):
    """Hauteur du premier contact dans la coupe verticale, repère monde."""
    hits = []
    for obj in objects:
        inverse = obj.matrix_world.inverted()
        origin = inverse @ Vector((x, y, z))
        ray = (inverse.to_3x3() @ Vector((0, 0, direction))).normalized()
        hit, point, _, _ = obj.ray_cast(origin, ray)
        if hit:
            hits.append((obj.matrix_world @ point).z)
    if hits:
        return min(hits) if direction > 0 else max(hits)
    return None


def rounded_mount(name, centre, dimensions, material):
    bpy.ops.mesh.primitive_cube_add(size=1, location=centre)
    piece = bpy.context.active_object
    piece.name = name
    piece.scale = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel = piece.modifiers.new('Bords arrondis', 'BEVEL')
    bevel.width = 0.0035
    bevel.segments = 3
    bpy.ops.object.modifier_apply(modifier=bevel.name)
    piece.data.materials.append(material)
    return piece


# --- 5 bis. Le bras s'ancre dans le cintre et le disque rejoint le dos du boîtier.
mounts = []
if not flag('--no-mount'):
    puck_x = (lo.x + hi.x) / 2 + dx
    anchor_x = flat_front - 0.024
    anchor_top = vertical_hit(cockpit, anchor_x, 0, top + 0.12, -1)
    puck_hits = [vertical_hit(parts, puck_x + shift, 0, surface - 0.08, 1)
                 for shift in (-0.009, 0, 0.009)]
    if anchor_top is None or any(hit is None for hit in puck_hits):
        raise SystemExit('Aucun appui sous le support du compteur.')

    arm_back = anchor_x - 0.014
    arm_front = puck_x + 0.012
    arm_top = surface + LIFT - 0.005
    arm_bottom = arm_top - 0.010
    anchor_bottom = min(anchor_top, arm_bottom) - 0.007
    anchor_end = arm_top - 0.001
    puck_bottom = arm_top - 0.001
    puck_top = max(puck_hits) + 0.0015
    arm_mat = next(m for o in parts for m in o.data.materials if m and m.name.split('.')[0] == 'computer')
    mounts.append(rounded_mount('ComputerMount',
                                ((arm_front + arm_back) / 2, 0, (arm_top + arm_bottom) / 2),
                                (arm_front - arm_back, 0.023, arm_top - arm_bottom), arm_mat))
    mounts.append(rounded_mount('ComputerMountClamp',
                                (anchor_x, 0, (anchor_end + anchor_bottom) / 2),
                                (0.028, 0.030, anchor_end - anchor_bottom), arm_mat))
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.019, depth=puck_top - puck_bottom,
                                      location=(puck_x, 0, (puck_top + puck_bottom) / 2))
    puck = bpy.context.active_object
    puck.name = 'ComputerMountPuck'
    puck.data.materials.append(arm_mat)
    mounts.append(puck)
    print('contacts du support : dessus du cintre', round(anchor_top, 4),
          '| dos du boîtier', [round(hit, 4) for hit in puck_hits], '| haut du disque', round(puck_top, 4))

moved = []
for o in parts:
    mw = o.matrix_world
    for v in o.data.vertices:
        moved.append(mw @ v.co)
if front_local is not None:
    where = (parts[0].matrix_world @ front_local).x
    span = (min(p.x for p in moved), max(p.x for p in moved))
    ok = abs(where - span[1]) < 0.02
    print('témoin avant posé : X', round(where, 3), '| avant du boîtier', round(span[1], 3),
          '| sens', 'CORRECT' if ok else 'INVERSÉ')
print('compteur posé : X', round(min(p.x for p in moved), 3), '->', round(max(p.x for p in moved), 3),
      '| Y', round(min(p.y for p in moved), 3), '->', round(max(p.y for p in moved), 3),
      '| Z', round(min(p.z for p in moved), 3), '->', round(max(p.z for p in moved), 3))

# --- 6. Export : tout le vélo V3 + le compteur
bpy.ops.object.select_all(action='DESELECT')
for o in target_objs:
    o.select_set(True)
    o.hide_set(False)
for o in parts:
    o.select_set(True)
    o.hide_set(False)
for mount in mounts:
    mount.select_set(True)
for o in source_objs:
    if o not in parts:
        bpy.data.objects.remove(o, do_unlink=True)
# --- Noms de matières attendus par le jeu : « computer » et « computer_screen » exactement (visuals.ts
# repère l'écran sur ce nom). Un second passage sur le même vélo produisait computer.001, écran éteint.
part_materials = {m for obj in parts for m in obj.data.materials if m}
for base in ('computer', 'computer_screen'):
    material = next((m for m in part_materials if m.name.split('.')[0] == base), None)
    if material is None:
        continue
    holder = bpy.data.materials.get(base)
    if holder is not None and holder is not material:
        holder.name = base + '_ancien'
    material.name = base

bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format='GLB', export_apply=False, export_yup=True)
print('exporté:', OUT)
print('DONE')
