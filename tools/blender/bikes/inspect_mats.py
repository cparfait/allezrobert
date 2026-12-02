"""Boîte englobante par matériau, pour savoir quelle matière couvre quelle zone du vélo.

    blender -b --factory-startup --python tools/blender/bikes/inspect_mats.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base-mtb.glb

Sert à répondre à des questions du genre « la selle est-elle peinte en couleur cadre ? » ou
« le cintre existe-t-il encore ? » sans regarder une image : pour chaque objet on liste, matériau par
matériau, le nombre de faces et l'emprise réelle (x avant/arrière, y latéral, z hauteur).
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


BIKE = arg('--bike')
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=BIKE)
objs = [o for o in bpy.data.objects if o not in before]
print('BIKE', BIKE)


def bbox(points):
    if not points:
        return None
    lo = [min(p[i] for p in points) for i in range(3)]
    hi = [max(p[i] for p in points) for i in range(3)]
    return lo, hi


def fmt(box):
    lo, hi = box
    return (f'x {lo[0]:+.3f}..{hi[0]:+.3f} y {lo[1]:+.3f}..{hi[1]:+.3f} '
            f'z {lo[2]:+.3f}..{hi[2]:+.3f}')


for o in sorted([o for o in objs if o.type == 'MESH'], key=lambda o: o.name):
    mesh = o.data
    world = o.matrix_world
    per_mat = {}
    for poly in mesh.polygons:
        slot = mesh.materials[poly.material_index] if poly.material_index < len(mesh.materials) else None
        name = slot.name if slot else '?'
        entry = per_mat.setdefault(name, [0, []])
        entry[0] += 1
        for vi in poly.vertices:
            entry[1].append(world @ mesh.vertices[vi].co)
    print(f'[{o.name} | {o.data.name}]')
    for name, (faces, points) in sorted(per_mat.items(), key=lambda kv: -kv[1][0]):
        box = bbox(points)
        print(f'    {name:34s} {faces:5d} faces | {fmt(box)}')

print('--- zones utiles (repère Blender du vélo : x avant, y latéral, z haut)')
probes = {
    'selle (arrière haut)': lambda p: p.z > 0.94 and p.x < -0.15,
    'cintre (avant haut, large)': lambda p: p.z > 0.93 and p.x > 0.35 and abs(p.y) > 0.12,
    'potence/axe direction': lambda p: p.z > 0.93 and p.x > 0.35 and abs(p.y) <= 0.12,
}
for label, test in probes.items():
    buckets = {}
    for o in objs:
        if o.type != 'MESH':
            continue
        mesh = o.data
        world = o.matrix_world
        for poly in mesh.polygons:
            slot = mesh.materials[poly.material_index] if poly.material_index < len(mesh.materials) else None
            name = (o.name, slot.name if slot else '?')
            hit = [world @ mesh.vertices[vi].co for vi in poly.vertices]
            if all(test(p) for p in hit):
                entry = buckets.setdefault(name, [0, []])
                entry[0] += 1
                entry[1].extend(hit)
    print(f'  {label} :')
    if not buckets:
        print('      (aucune face)')
    for (obj, mat), (faces, points) in sorted(buckets.items(), key=lambda kv: -kv[1][0]):
        print(f'      {obj:20s} {mat:30s} {faces:5d} faces | {fmt(bbox(points))}')
