"""Quels matériaux couvrent le cintre, la guidoline et les freins (zone haute du poste de pilotage).

    blender -b --factory-startup --python tools/blender/bikes/inspect_cockpit.py -- \
        --bike apps/client/public/models/avatar/v3/bike/base.glb
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


BIKE = arg('--bike')
MIN_Z = float(arg('--z', '0.83'))

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=BIKE)
objs = [o for o in bpy.data.objects if o not in before]
print('BIKE', BIKE, '| zone z >', MIN_Z)

for o in objs:
    if o.type != 'MESH' or o.name.split('.')[0] not in ('Fork', 'Handlebar', 'Stem', 'cockpit'):
        continue
    mesh = o.data
    names = [m.name if m else '?' for m in mesh.materials]
    stats = {}
    for poly in mesh.polygons:
        c = o.matrix_world @ poly.center
        if c.z < MIN_Z:
            continue
        key = names[poly.material_index] if poly.material_index < len(names) else '?'
        s = stats.setdefault(key, {'n': 0, 'xmin': 9, 'xmax': -9, 'zmin': 9, 'zmax': -9})
        s['n'] += 1
        s['xmin'] = min(s['xmin'], c.x)
        s['xmax'] = max(s['xmax'], c.x)
        s['zmin'] = min(s['zmin'], c.z)
        s['zmax'] = max(s['zmax'], c.z)
    if not stats:
        continue
    print('---', o.name)
    for key, s in sorted(stats.items(), key=lambda kv: -kv[1]['n']):
        print(f'    {key:34s} {s["n"]:5d} faces | x {round(s["xmin"], 3)} -> {round(s["xmax"], 3)}'
              f' | z {round(s["zmin"], 3)} -> {round(s["zmax"], 3)}')
