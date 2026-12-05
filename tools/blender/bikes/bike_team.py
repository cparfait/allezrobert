"""Vélo d'équipe « Limoges By Robert » à partir d'un modèle V3 (Zwift) : débadge le cadre et les jantes,
met les pneus en noir uni sans marque, et pose l'inscription sur le tube oblique.

Rien n'est écrit en dur : le tube oblique est pris entre le pédalier (noeud Crank) et la couronne de
fourche (noeud Fork), la surface latérale est trouvée au lancer de rayon sur le cadre, et le matériau du
cadre est celui qui couvre le plus de faces (tous les vélos ne l'appellent pas PAINT). La même recette
marche donc sur les quatre familles (route, CLM, gravel, VTT). Contrôle après export avec
out/check_mark2.cjs, qui vérifie que la plaque dépasse bien de la surface du cadre.

Usage :
  blender -b --factory-startup --python tools/blender/bikes/bike_team.py -- \
      --bike <source.glb> --out <sortie.glb> [--color "#d1d4d9"] [--mark "LIMOGES By Robert"] \
      [--text-size 0.045] [--render <apercu.png>] [--no-mark] [--markers-only] [--fork-solid] [--seatpost-solid]
"""
import bpy
import math
import sys
from mathutils import Euler, Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    if name in argv:
        return argv[argv.index(name) + 1]
    return default


def flag(name):
    return name in argv


def hex_rgb(value):
    value = value.lstrip('#')
    return tuple(int(value[i:i + 2], 16) / 255.0 for i in (0, 2, 4)) + (1.0,)


SRC = arg('--bike')
OUT = arg('--out')
MARK = arg('--mark', 'LIMOGES By Robert')
TEXT_SIZE = float(arg('--text-size', '0.045'))
COVER = float(arg('--cover', '0.62'))           # part de la longueur du tube occupée par l'inscription
MARK_RISE = float(arg('--mark-rise', '-0.011')) # décalage transversal pour centrer l'inscription sur la face du tube (m)
MARK_TILT = float(arg('--mark-tilt', '-3.5'))   # correction d'inclinaison par rapport à l'axe du tube (°)
MARK_FORWARD = float(arg('--mark-forward', '0.13')) # décalage le long du tube vers la direction (m)
COLOR = hex_rgb(arg('--color', '#d1d4d9'))     # peinture du cadre, gris clair
RIM = (0.05, 0.05, 0.06, 1.0)                  # jantes unies, très foncées
CARBON = (0.085, 0.085, 0.095, 1.0)             # carbone uni : cintre, potence, pédalier, sans marque
TYRE = (0.045, 0.045, 0.05, 1.0)               # pneus noirs unis, sans marque
DO_MARK = not flag('--no-mark')
RENDER = arg('--render')
EXTRUDE = 0.0008                               # demi-épaisseur de la plaque (m)
CLEARANCE = 0.0015                             # jeu entre la plaque et le tube (m)

if not SRC or not OUT:
    raise SystemExit('Il faut --bike <source.glb> et --out <sortie.glb>.')

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=SRC)
objs = [o for o in bpy.data.objects if o not in before]
print('SOURCE', SRC)
print('objets importés', len(objs))

# Relancer le script sur un vélo déjà marqué ne doit pas empiler deux inscriptions : les plaques
# précédentes sont retirées, le marquage est refait à l'identique.
old_marks = [o for o in objs if o.name.startswith('LimogesMark')]
for o in old_marks:
    objs.remove(o)
    bpy.data.objects.remove(o, do_unlink=True)
if old_marks:
    print('inscriptions précédentes retirées :', len(old_marks))


def plain(material, color, metallic, roughness, label):
    """Couleur unie : retire toutes les textures du matériau (donc ses logos)."""
    material.use_nodes = True
    nt = material.node_tree
    bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    removed = 0
    for n in list(nt.nodes):
        if n.type == 'TEX_IMAGE':
            nt.nodes.remove(n)
            removed += 1
    if bsdf:
        bsdf.inputs['Base Color'].default_value = color
        bsdf.inputs['Metallic'].default_value = metallic
        bsdf.inputs['Roughness'].default_value = roughness
    print(f'  {label}: {material.name} ({removed} texture(s) retirée(s))')


# --- Cadre : ses objets et le matériau qui couvre le plus de faces. Le cadre ne s'appelle PAINT que sur
# certains vélos (le VTT porte carbone|CanyonLuxMountainBike2019D). Les emplacements du cadre contiennent
# aussi la chaîne et le pédalier : les prendre tous repeindrait la transmission en gris.
frame_objs = [o for o in objs if o.type == 'MESH' and o.data.name.startswith('Frame_LOD0')]
if not frame_objs:
    raise SystemExit('Aucun maillage Frame_LOD0 : vélo inattendu.')
face_count = {}
for o in frame_objs:
    for poly in o.data.polygons:
        slot = o.material_slots[poly.material_index] if poly.material_index < len(o.material_slots) else None
        if slot and slot.material:
            face_count[slot.material.name] = face_count.get(slot.material.name, 0) + 1
frame_mat_name = max(face_count, key=face_count.get) if face_count else None
print('cadre : objets', len(frame_objs), '| faces par matériau', sorted(face_count.items(), key=lambda kv: -kv[1]))
print('cadre : matériau retenu', frame_mat_name)
# Le jeu teinte le matériau nommé PAINT (visuals.ts, loadBike) : sans ce nom, le cadre, la fourche, la
# suspension et le cintre gardaient la couleur fixe du fichier — le gravel et le VTT ne changeaient donc
# jamais de coloris.
frame_material = bpy.data.materials.get(frame_mat_name) if frame_mat_name else None
if frame_material and frame_material.name != 'PAINT':
    # Un autre matériau du modèle peut déjà porter ce nom (décalques texturés du cadre, sur le gravel) :
    # il est débrandé comme le cadre et prend un autre nom, pour que PAINT reste celui que le jeu teinte.
    decal = bpy.data.materials.get('PAINT')
    if decal is not None and decal is not frame_material:
        print('cadre :', decal.name, 'renommé PAINT_decal (décalques du cadre)')
        decal.name = 'PAINT_decal'
    print('cadre : matériau renommé PAINT (était', frame_material.name + ')')
    frame_material.name = 'PAINT'
    frame_mat_name = frame_material.name

# Selle et tige de selle : copie du matériau d'origine (textures comprises) AVANT d'aplatir la peinture du
# cadre. Ces deux pièces gardent ainsi leur matière d'origine — un noir uni ne rendait pas bien.
selle_material = frame_material.copy() if frame_material is not None else None
if selle_material is not None:
    selle_material.name = 'selle|origine'
    print('selle : matériau d’origine copié (textures gardées)')

# Pièces rangées dans d'AUTRES objets mais qui partagent le matériau du cadre : fourche, couronne, pivot,
# potence, cintre, suspension arrière. Sur le VTT, Zwift donne un seul matériau à tout le vélo : renommer ce
# matériau en PAINT repeignait donc la fourche et le cintre de la couleur du cadre, et le VTT livré était blanc
# de partout. Ces objets reçoivent une copie du matériau d'origine avant l'aplatissement ; seul le cadre reste
# teintable. `--no-pieces` désactive cette copie : la fourche et le cintre suivent alors le coloris du cadre,
# comme sur un vélo d'équipe de route (c'est le cas des quatre vélos de base hors VTT).
frame_prefix = 'Frame'
parts_material = None if flag('--no-pieces') else (frame_material.copy() if frame_material is not None else None)
if parts_material is not None:
    parts_material.name = 'pieces|origine'
    moved = 0
    for o in objs:
        if o.type != 'MESH' or o.data.name.startswith(frame_prefix):
            continue
        slots = [i for i, s in enumerate(o.material_slots) if s.material is frame_material]
        if not slots:
            continue
        o.data.materials.append(parts_material)
        new_slot = len(o.data.materials) - 1
        for poly in o.data.polygons:
            if poly.material_index in slots:
                poly.material_index = new_slot
                moved += 1
        print(f'pièces : {o.name} garde la matière d’origine ({moved} faces cumulées)')
    if moved:
        print('pièces : fourche / cintre / potence ne prendront pas la couleur du cadre')

# Route : finition unie sur les fourreaux, sous la direction. Le cintre et le frein gardent leurs matières.
if flag('--fork-solid'):
    fork_material = bpy.data.materials.new('fourche|anthracite')
    plain(fork_material, (0.022, 0.022, 0.027, 1.0), 0.1, 0.46, 'fourreaux')
    source_material = parts_material or frame_material
    front_axle = next(o for o in objs if o.name == 'FrontWheel')
    fork_top_z = front_axle.matrix_world.translation.z + 0.375
    for o in [x for x in objs if x.type == 'MESH' and x.data.name.startswith('Fork_LOD')]:
        o.data.materials.append(fork_material)
        slot = len(o.data.materials) - 1
        for poly in o.data.polygons:
            if o.data.materials[poly.material_index] is source_material and (o.matrix_world @ poly.center).z < fork_top_z:
                poly.material_index = slot

for m in bpy.data.materials:
    base = m.name.split('.')[0]
    if m.name == frame_mat_name:
        plain(m, COLOR, 0.15, 0.35, 'cadre')
    elif base == 'roue' or base.lower().startswith(('pneu', 'tyre', 'tire')):
        # Pneus : noir uni, sans marque (demande explicite). Les jantes, elles, gardent leur matière d'origine.
        plain(m, TYRE, 0.0, 0.7, 'pneu')
    # Pièces carbone (pédalier, cintre, potence) et jantes : elles gardent leur matière d'origine — un aplat
    # gris foncé ne rendait pas la finition du carbone.
    elif base == 'PAINT_decal':
        # Décalques du cadre (autocollants texturés) : peints comme le cadre, donc sans marque.
        plain(m, COLOR, 0.15, 0.35, 'décalques du cadre')

# --- Poste de pilotage mis en carbone noir : sur le chrono, la base bar, les prolongateurs, les repose-bras et
# la potence sont dans le même matériau que le cadre (PAINT). Repeints avec le cadre, ils sortaient blancs — un
# vélo de chrono tout blanc, sans le carbone du poste de pilotage. Au-dessus de --cockpit-carbon (0,79 m sur le
# Speedmax : le haut du pivot et de la couronne est plus bas), les faces de la fourche passent en carbone uni.
COCKPIT_Z = float(arg('--cockpit-carbon', '0'))
if COCKPIT_Z > 0:
    cockpit_material = bpy.data.materials.new('carbone|cockpit')
    cockpit_material.use_nodes = True
    bsdf = next((n for n in cockpit_material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf:
        bsdf.inputs['Base Color'].default_value = CARBON
        bsdf.inputs['Metallic'].default_value = 0.25
        bsdf.inputs['Roughness'].default_value = 0.45
    total = 0
    for o in [x for x in objs if x.type == 'MESH' and x.data.name.startswith('Fork_LOD')]:
        o.data.materials.append(cockpit_material)
        slot = len(o.data.materials) - 1
        o.data.materials.append(frame_material)
        paint_slot = len(o.data.materials) - 1
        moved = 0
        for poly in o.data.polygons:
            # Au-dessus : carbone du poste de pilotage. En dessous : la fourche, peinte avec le cadre (elle
            # suivait sinon la livrée d'origine et ne changeait plus de coloris).
            poly.material_index = slot if (o.matrix_world @ poly.center).z > COCKPIT_Z else paint_slot
            moved += 1 if poly.material_index == slot else 0
        total += moved
        print(f'poste de pilotage : {moved} faces en carbone sur {o.name} (le reste de la fourche en PAINT)')
    print('poste de pilotage : zone z >', COCKPIT_Z, '|', total, 'faces au total')

# --- Repère du tube oblique : du pédalier (Crank) à la couronne de fourche (Fork)
def world_loc(prefix):
    for o in objs:
        if o.name.startswith(prefix):
            return o.matrix_world.translation.copy()
    return None


bb = world_loc('Crank')
crown = world_loc('Fork')
if bb is None or crown is None:
    if DO_MARK:
        raise SystemExit('Noeuds Crank/Fork introuvables : impossible de placer le marquage.')
    # Sans inscription, ces nœuds ne servent qu'à orienter le texte : on prend un repère de route par défaut.
    bb, crown = Vector((0.0, 0.0, 0.27)), Vector((0.38, 0.0, 0.78))
    print('nœuds Crank/Fork absents : marquage sans objet, repère par défaut')
print('pédalier (Crank)', [round(v, 3) for v in bb])
print('couronne (Fork) ', [round(v, 3) for v in crown])

pts = [o.matrix_world @ v.co for o in frame_objs for v in o.data.vertices]
lo = Vector(tuple(min(p[i] for p in pts) for i in range(3)))
hi = Vector(tuple(max(p[i] for p in pts) for i in range(3)))
print('cadre bbox', [round(v, 3) for v in lo], [round(v, 3) for v in hi])

# --- Selle et tige de selle : noires. Elles font partie du maillage du cadre et partagent sa peinture :
# sans ça, la selle prenait la couleur du coloris. Repère relatif : le haut du cadre, dans sa moitié arrière.
selle = selle_material
saddle_z = hi.z - 0.12
saddle_x = lo.x + (hi.x - lo.x) * 0.45
seatpost = None
if flag('--seatpost-solid'):
    seatpost = bpy.data.materials.new('tige|anthracite')
    plain(seatpost, (0.022, 0.022, 0.027, 1.0), 0.1, 0.46, 'tige de selle')
# Tous les niveaux de détail du cadre, pas seulement le premier.
for o in [x for x in objs if x.type == 'MESH' and x.data.name.startswith('Frame_LOD')]:
    o.data.materials.append(selle)
    slot = len(o.data.materials) - 1
    if seatpost is not None:
        o.data.materials.append(seatpost)
    painted = 0
    for poly in o.data.polygons:
        c = o.matrix_world @ poly.center
        # Le pied a de longs triangles verticaux dont le centre arrive à hauteur du tube supérieur.
        if seatpost is not None and 0.765 < c.z < hi.z - 0.035 and -0.235 < c.x < -0.132 and abs(c.y) < 0.0157 and max((o.matrix_world @ o.data.vertices[i].co).z for i in poly.vertices) > 0.808:
            poly.material_index = slot + 1
        elif c.z > saddle_z and c.x < saddle_x:
            poly.material_index = slot
            painted += 1
    print('selle :', painted, 'faces avec la matière d’origine sur', o.name)
print('selle : zone z >', round(saddle_z, 3), '| x <', round(saddle_x, 3))

# --- Suspension arrière, biellettes et pivots : sur un tout-suspendu ils sont soudés au maillage du cadre et
# partagent donc sa peinture — un amortisseur de la couleur du cadre ne ressemble à rien. Ce sont les seuls
# îlots compacts (toutes dimensions < 0,16 m) situés à l'intérieur du triangle avant ; les tubes, eux,
# mesurent au moins 30 cm. Le tube de direction est compact lui aussi, mais il est en avant (x > 0,38) : il
# reste peint. Option `--inner-parts` : sur un vélo de route ou un chrono, les pièces compactes du triangle
# sont des boîtes de rangement ou des supports, pas une suspension, et leur livrée d'origine restait blanche
# au milieu d'un cadre colorié — on ne l'active donc que pour le VTT.
INNER_X = (0.05, 0.38)
INNER_Z = (0.60, 0.92)
COMPACT = 0.16
if parts_material is not None and flag('--inner-parts'):
    import bmesh

    total = 0
    for o in [x for x in objs if x.type == 'MESH' and x.data.name.startswith('Frame_LOD')]:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.verts.ensure_lookup_table()
        bm.faces.ensure_lookup_table()
        seen = set()
        picks = []
        for face in bm.faces:
            if face.index in seen:
                continue
            stack, group = [face], []
            seen.add(face.index)
            while stack:
                current = stack.pop()
                group.append(current)
                for vert in current.verts:
                    for linked in vert.link_faces:
                        if linked.index not in seen:
                            seen.add(linked.index)
                            stack.append(linked)
            points = [o.matrix_world @ v.co for f in group for v in f.verts]
            lo_i = [min(p[i] for p in points) for i in range(3)]
            hi_i = [max(p[i] for p in points) for i in range(3)]
            if max(hi_i[i] - lo_i[i] for i in range(3)) >= COMPACT:
                continue
            cx = (lo_i[0] + hi_i[0]) / 2
            cz = (lo_i[2] + hi_i[2]) / 2
            if INNER_X[0] <= cx <= INNER_X[1] and INNER_Z[0] <= cz <= INNER_Z[1]:
                picks.extend(f.index for f in group)
        bm.free()
        if not picks:
            continue
        o.data.materials.append(parts_material)
        slot = len(o.data.materials) - 1
        for index in picks:
            o.data.polygons[index].material_index = slot
        total += len(picks)
        print(f'suspension : {len(picks)} faces avec la matière d’origine sur {o.name}')
    print('suspension :', total, 'faces au total (amortisseur, biellettes) | zone x', INNER_X, 'z', INNER_Z)


# Extrémité haute du tube oblique : le bas du tube de direction, pas la couronne de fourche (plus haute).
# La hauteur de ce bas est mesurée sur la colonne de sommets du cadre alignée sur la couronne ; l'extrémité
# est prise sur la corde à cette hauteur, pour garder l'inclinaison du tube (la prendre au point bas de la
# colonne inclinait l'axe à 46° au lieu de 53° et sortait du tube).
top = crown
for dx in (0.05, 0.04, 0.03, 0.02):
    column = [p for p in pts if abs(p.x - crown.x) <= dx and bb.z + 0.15 < p.z < crown.z - 0.04]
    if len(column) >= 8:
        head_bottom = min(column, key=lambda p: p.z).z
        part = (head_bottom - bb.z) / (crown.z - bb.z)
        if 0.5 < part < 1.0:
            top = bb.lerp(crown, part)
            print('tube oblique : bas du tube de direction à z', round(head_bottom, 3),
                  '-> extrémité haute', [round(v, 3) for v in top])
        break
if (top - bb).length < 0.3:
    print('tube oblique : jonction non mesurée, repli sur la couronne de fourche')
    top = crown

mid = bb.lerp(top, 0.5)
angle = math.degrees(math.atan2(top.z - bb.z, top.x - bb.x))
# Axe du tube (longueur du texte) et sa perpendiculaire dans le plan du cadre (hauteur du texte).
axis_dir = (top - bb).normalized()
lat_dir = Vector((axis_dir.z, 0.0, -axis_dir.x)).normalized()
print('milieu du tube', [round(v, 3) for v in mid], '| inclinaison', round(angle, 1), '°',
      '| longueur', round((top - bb).length, 3))


def frame_hit_y(x, z, sign):
    """Premier point du cadre atteint depuis l'extérieur à hauteur (x, z), du côté demandé.

    La chaîne et la cassette sont dans les maillages du cadre : leurs faces sont écartées, sinon un point de
    l'inscription posé près du pédalier touchait la chaîne et la plaque était repoussée hors du tube.
    """
    best = None
    origin_y = (lo.y - 2.0) if sign < 0 else (hi.y + 2.0)
    direction = Vector((0.0, 1.0 if sign < 0 else -1.0, 0.0))
    for o in frame_objs:
        inv = o.matrix_world.inverted()
        ok, loc, _nor, idx = o.ray_cast(inv @ Vector((x, origin_y, z)), (inv.to_3x3() @ direction).normalized())
        if not ok:
            continue
        if idx is not None and idx < len(o.data.polygons):
            slot = o.material_slots[o.data.polygons[idx].material_index] if o.material_slots else None
            name = slot.material.name if slot and slot.material else ''
            if name.split('.')[0].lower().startswith(('metal|', 'metal')):
                continue
        y = (o.matrix_world @ loc).y
        if best is None or (y < best if sign < 0 else y > best):
            best = y
    return best


marks = []
if DO_MARK:
    # Le marquage va des DEUX côtés du cadre : sur un vélo, une inscription se lit de chaque côté du tube.
    # La face +Y reçoit un demi-tour de plus autour de sa normale (spin 180°) : sans lui, le texte se
    # lirait à l'envers depuis l'autre côté.
    mark_material = bpy.data.materials.new('limoges_mark')
    mark_material.use_nodes = True
    bsdf = next((n for n in mark_material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf:
        bsdf.inputs['Base Color'].default_value = (0.06, 0.07, 0.09, 1)
        bsdf.inputs['Roughness'].default_value = 0.5

    # Emplacement mesuré depuis le milieu du tube oblique. Le balayage du cadre contrôle l'appui du texte.
    def supported(s: float) -> bool:
        probe = mid + axis_dir * s
        for side_sign in (-1, 1):
            if not all(frame_hit_y((probe + lat_dir * row).x, (probe + lat_dir * row).z, side_sign) is not None
                       for row in (-0.015, 0.0, 0.015)):
                return False
        return True

    # L'inscription suit le milieu de la face visible du tube, relevé entre ses deux bords.
    centre = mid + axis_dir * MARK_FORWARD - lat_dir * MARK_RISE
    plate_angle = angle + MARK_TILT
    tube_half = (top - bb).length / 2.0
    steps = [round(-0.24 + 0.01 * i, 3) for i in range(49)]
    covered = sum(1 for s in steps if supported(s))
    print('tube : position de l’inscription', [round(v, 3) for v in centre],
          f'| {covered}/{len(steps)} tranches de 1 cm portent du cadre des deux côtés')

    for sign, name in ((-1, 'LimogesMark'), (1, 'LimogesMarkR')):
        side = 'gauche (-Y)' if sign < 0 else 'droite (+Y)'
        surface = frame_hit_y(centre.x, centre.z, sign)
        if surface is None:
            raise SystemExit(f'aucun cadre sous le marquage ({side})')
        print(f'tube {side} : surface', round(surface, 4))

        txt = bpy.data.curves.new('limoges_' + name, 'FONT')
        txt.body = MARK
        txt.align_x = 'CENTER'
        txt.align_y = 'CENTER'
        txt.size = TEXT_SIZE
        txt.extrude = EXTRUDE
        tobj = bpy.data.objects.new(name, txt)
        sc.collection.objects.link(tobj)
        # Repère de la plaque, colonne par colonne : longueur du texte (X), hauteur (Y), normale (Z).
        # 90° autour de X amène la normale sur -Y (face -Y), puis -angle autour de Y aligne la longueur
        # du texte sur l'axe du tube. La face +Y reprend le MÊME repère tourné d'un demi-tour autour de
        # la hauteur (Y local) : la normale passe en +Y, la longueur s'inverse — le texte se lit alors
        # dans le même sens vu de l'autre côté, et reste couché le long du tube. Un demi-tour autour de
        # Z (spin) le redressait en travers du tube : la plaque sortait du cadre (27 points sur 27 dans
        # le vide sur le vélo de base). Vérifié par tools/blender/bikes/inspect_marks.py.
        flat = Euler((math.radians(90), math.radians(-plate_angle), 0.0), 'XYZ').to_matrix()
        facing = flat if sign < 0 else flat @ Matrix.Diagonal((-1.0, 1.0, -1.0)).to_4x4().to_3x3()
        tobj.rotation_mode = 'XYZ'
        tobj.rotation_euler = facing.to_euler('XYZ')
        gap = CLEARANCE + EXTRUDE
        tobj.location = (centre.x, surface + (gap if sign > 0 else -gap), centre.z)
        bpy.context.view_layer.objects.active = tobj
        tobj.select_set(True)
        bpy.ops.object.convert(target='MESH')
        tobj.data.materials.append(mark_material)

        # --- Taille : l'inscription reste dans la partie plane du tube. Elle en occupait 86 % : ses extrémités
        # tombaient sur les jonctions, où le cadre se referme — les dernières lettres rentraient dans le cadre.
        pts = [tobj.matrix_world @ v.co for v in tobj.data.vertices]
        half = max(max((p - centre).dot(axis_dir) for p in pts), -min((p - centre).dot(axis_dir) for p in pts))
        room = tube_half * COVER
        if half > room:
            fit = max(0.35, room / half)
            tobj.scale = (fit, fit, fit)
            bpy.context.view_layer.update()
            print(f'réduction {side} : x{fit:.2f} (texte de {round(half * 2, 3)} m pour un tube de'
                  f' {round(tube_half * 2, 3)} m)')

        # --- Auto-contrôle du placement. Le rayon lancé sur l'axe du tube ne voit pas forcément le point
        # le plus large (tube plus gros sur le VTT), donc on vérifie chaque point du texte : depuis
        # l'extérieur, on lance un rayon vers le cadre et on mesure de combien la plaque dépasse. Tant
        # qu'un point est enterré, on écarte la plaque ; on s'arrête quand tout dépasse.
        wanted = CLEARANCE + EXTRUDE
        plate = []
        for attempt in range(8):
            plate = [tobj.matrix_world @ v.co for v in tobj.data.vertices]
            clearances = []
            for v in plate[::8]:
                hit = frame_hit_y(v.x, v.z, sign)
                if hit is None:
                    continue
                # > 0 : le cadre est derrière la plaque, donc la plaque dépasse
                clearances.append((hit - v.y) if sign < 0 else (v.y - hit))
            if not clearances:
                print(f'contrôle {side} : aucun impact, placement non vérifiable')
                break
            # Dégagement jugé sur les 90 % de points les plus enfoncés : un sommet en relief isolé (bossage
            # près du tube de direction) écartait sinon toute la plaque et l'inscription flottait.
            clearances.sort()
            worst = clearances[max(0, int(0.1 * (len(clearances) - 1)))]
            print(f'contrôle {side} {attempt + 1} : {len(clearances)} points, dégagement médian'
                  f' {worst * 1000:.2f} mm (pire {clearances[0] * 1000:.2f} mm)')
            if worst >= wanted:
                break
            delta = (wanted - worst) + 0.0005
            tobj.location.y += -delta if sign < 0 else delta
            bpy.context.view_layer.update()  # sans ça, matrix_world reste en retard d un tour
        if clearances and clearances[0] < 0:
            print(f'ATTENTION {side} : {round(-clearances[0] * 1000, 1)} mm du texte restent enterrés')
        print(f'décalage {side} : y', round(tobj.location.y, 4), '| plaque y',
              round(min(p.y for p in plate), 4), '->', round(max(p.y for p in plate), 4))
        marks.append(tobj)
    print('emprise du texte : x', round(min(p.x for p in plate), 3), '->', round(max(p.x for p in plate), 3),
          '| z', round(min(p.z for p in plate), 3), '->', round(max(p.z for p in plate), 3))
    print('inscription posée sur les deux côtés du tube')
else:
    print('inscription désactivée')

# --- Export
bpy.ops.object.select_all(action='DESELECT')
if not flag('--markers-only'):
    for o in objs:
        o.select_set(True)
        o.hide_set(False)
for mark in marks:
    mark.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format='GLB', export_apply=False, export_yup=True)
print('exporté:', OUT)

# --- Aperçu (rendu Workbench, vue de côté, cadrage calculé sur la boîte du cadre)
if RENDER:
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'MATERIAL'
    sh.show_cavity = True
    sc.world = bpy.data.worlds.new('w')
    sc.world.color = (0.9, 0.9, 0.9)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = max(hi.x - lo.x, hi.z - lo.z) * 1.35
    centre = (lo + hi) / 2
    cam.location = (centre.x, lo.y - 6.0, centre.z)
    cam.rotation_euler = (math.radians(90), 0, 0)
    sc.render.resolution_x, sc.render.resolution_y = 1400, 900
    sc.render.filepath = RENDER
    bpy.ops.render.render(write_still=True)
    print('aperçu', RENDER)

print('DONE')
