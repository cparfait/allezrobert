"""Mesure l'inscription « LIMOGES By Robert » sur un vélo livré.

    blender -b --factory-startup --python tools/blender/bikes/inspect_marks.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base.glb

Pour chaque face marquée : orientation (longueur le long du tube ou en travers), normale de la plaque,
et part de la plaque réellement posée sur le cadre (points sans tube derrière = texte dans le vide).
"""
import bpy
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


BIKE = arg('--bike')

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=BIKE)
objs = [o for o in bpy.data.objects if o not in before]
print('BIKE', BIKE, '| objets', len(objs))


def world_loc(prefix):
    for o in objs:
        if o.name.startswith(prefix):
            return o.matrix_world.translation.copy()
    return None


bb = world_loc('Crank')
crown = world_loc('Fork')
axis = (crown - bb).normalized()
length = (crown - bb).length
mid = bb.lerp(crown, 0.5)
# Perpendiculaire dans le plan du cadre (x-z)
per = Vector((axis.z, 0.0, -axis.x)).normalized()
print('tube : longueur', round(length, 4), '| axe', [round(v, 3) for v in axis])
frame_objs = [o for o in objs if o.type == 'MESH' and o.data.name.startswith('Frame_LOD0')]


def hit_along(origin, direction, max_dist):
    """Distance au premier point du cadre atteint depuis `origin` (None si rien dans max_dist)."""
    best = None
    for o in frame_objs:
        inv = o.matrix_world.inverted()
        ok, loc, _n, _i = o.ray_cast(inv @ origin, (inv.to_3x3() @ direction).normalized())
        if not ok:
            continue
        d = ((o.matrix_world @ loc) - origin).length
        if best is None or d < best:
            best = d
    return best if best is not None and best <= max_dist else None


for o in objs:
    if not o.name.startswith('Limoges'):
        continue
    corners = [o.matrix_world @ v.co for v in o.data.vertices]
    along = [(c - mid).dot(axis) for c in corners]
    lateral = [(c - mid).dot(per) for c in corners]
    ys = [c.y for c in corners]
    side = -1 if sum(ys) < 0 else 1
    # Normale de la plaque : celle qui s'éloigne du cadre
    normal = Vector((0.0, -1.0, 0.0)) if side < 0 else Vector((0.0, 1.0, 0.0))
    along_len = max(along) - min(along)
    per_len = max(lateral) - min(lateral)
    orient = 'LE LONG du tube' if along_len > per_len else 'EN TRAVERS du tube'
    # Points posés : on tire vers le cadre depuis la plaque
    centre = sum(corners, Vector()) / len(corners)
    unsupported = 0
    tested = 0
    for i in range(9):
        for k in range(3):
            p = centre + axis * (min(along) + along_len * (i / 8.0) - (max(along) + min(along)) / 2) \
                + per * (min(lateral) + per_len * (k / 2.0) - (max(lateral) + min(lateral)) / 2)
            p = Vector((p.x, centre.y + (0.02 if side > 0 else -0.02), p.z))
            d = hit_along(p, -normal, 0.06)
            tested += 1
            if d is None:
                unsupported += 1
    print('---', o.name, '| côté y', round(min(ys), 4), '->', round(max(ys), 4))
    print('  ', orient, '| long', round(along_len, 4), '| travers', round(per_len, 4))
    print('   points sans cadre derrière :', unsupported, '/', tested)
