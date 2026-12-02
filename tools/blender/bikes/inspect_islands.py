"""Îlots de géométrie (pièces soudées entre elles) d'un objet, avec leur emprise et leur matériau.

    blender -b --factory-startup --python tools/blender/bikes/inspect_islands.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base-mtb.glb --object Frame

Un vélo Zwift range souvent plusieurs pièces (cadre, amortisseur, selle, tige de selle, Suspension)
dans un seul objet et un seul matériau. Les îlots permettent de retrouver ces pièces pour leur
redonner une matière réaliste sans peindre tout le vélo de la même couleur.
"""
import bpy
import bmesh
import sys

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


BIKE = arg('--bike')
ONLY = arg('--object')
MIN_Y = float(arg('--min-y-span', '0'))   # ne garder que les îlots larges (un cintre fait 60 à 80 cm)
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=BIKE)
objs = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
print('BIKE', BIKE)

for o in sorted(objs, key=lambda o: o.name):
    if ONLY and o.name != ONLY and not o.name.startswith(ONLY):
        continue
    world = o.matrix_world
    mesh = o.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    seen = set()
    islands = []
    for face in bm.faces:
        if face.index in seen:
            continue
        stack = [face]
        group = []
        seen.add(face.index)
        while stack:
            current = stack.pop()
            group.append(current)
            for vert in current.verts:
                for linked in vert.link_faces:
                    if linked.index not in seen:
                        seen.add(linked.index)
                        stack.append(linked)
        islands.append(group)
    print(f'[{o.name}] {len(islands)} îlot(s)')
    rows = []
    for group in islands:
        points = [world @ v.co for f in group for v in f.verts]
        lo = [min(p[i] for p in points) for i in range(3)]
        hi = [max(p[i] for p in points) for i in range(3)]
        if hi[1] - lo[1] < MIN_Y:
            continue
        mats = {}
        for f in group:
            slot = mesh.materials[f.material_index] if f.material_index < len(mesh.materials) else None
            name = slot.name if slot else '?'
            mats[name] = mats.get(name, 0) + 1
        main = max(mats.items(), key=lambda kv: kv[1])
        rows.append((len(group), lo, hi, main, mats))
    for faces, lo, hi, main, mats in sorted(rows, key=lambda r: -r[0])[:40]:
        size = [round(hi[i] - lo[i], 3) for i in range(3)]
        print(f'    {faces:5d} faces | x {lo[0]:+.3f}..{hi[0]:+.3f} y {lo[1]:+.3f}..{hi[1]:+.3f}'
              f' z {lo[2]:+.3f}..{hi[2]:+.3f} | taille {size} | {main[0]} ({main[1]})'
              + (f' + {len(mats) - 1} autre(s)' if len(mats) > 1 else ''))
    if len(rows) > 40:
        print(f'    … {len(rows) - 40} îlot(s) plus petits')
    bm.free()
