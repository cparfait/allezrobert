"""Lisse les normales d'un GLB converti : les sommets confondus dont les normales font moins de `angle` degrés
reçoivent leur normale moyenne (facettes supprimées), les vraies arêtes (au-delà) restent vives.
Usage : python tools/v3_smooth_glb.py <entrée.glb> <sortie.glb> [angle=50] [--material-prefix FLESH]
        [--face-reference <référence.glb>]
Sert aux casques par défaut du style V3 et au coureur Standard du mode Réel."""
import argparse
import collections
import json
import math
import struct
from pathlib import Path


def load(source: Path):
    data = bytearray(source.read_bytes())
    length = struct.unpack_from('<I', data, 12)[0]
    return data, json.loads(data[20:20 + length]), 28 + length


def view(model, start: int, index: int, width: int = 3):
    accessor = model['accessors'][index]
    buffer_view = model['bufferViews'][accessor['bufferView']]
    offset = start + buffer_view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
    return offset, buffer_view.get('byteStride', width * 4), accessor['count']


def vectors(data, model, start: int, accessor: int, width: int = 3):
    offset, stride, count = view(model, start, accessor, width)
    return [struct.unpack_from(f'<{width}f', data, offset + i * stride) for i in range(count)]


def face_primitives(model):
    for mesh in model['meshes']:
        if not mesh.get('name', '').endswith(('_g01', '_g32', '_g36')):
            continue
        for primitive in mesh['primitives']:
            name = model['materials'][primitive['material']]['name']
            if name.startswith('FLESH'):
                yield mesh['name'], primitive['attributes']


def transfer_face_normals(data, model, start: int, reference: Path) -> int:
    donor, donor_model, donor_start = load(reference)
    faces = dict(face_primitives(donor_model))
    changed = 0
    for name, attributes in face_primitives(model):
        if name not in faces:
            continue
        source = faces[name]
        positions = vectors(data, model, start, attributes['POSITION'])
        uvs = vectors(data, model, start, attributes['TEXCOORD_0'], 2)
        donor_positions = vectors(donor, donor_model, donor_start, source['POSITION'])
        donor_uvs = vectors(donor, donor_model, donor_start, source['TEXCOORD_0'], 2)
        donor_normals = vectors(donor, donor_model, donor_start, source['NORMAL'])
        by_uv = collections.defaultdict(list)
        for index, uv in enumerate(donor_uvs):
            by_uv[tuple(round(value, 5) for value in uv)].append(index)
        offset, stride, _ = view(model, start, attributes['NORMAL'])
        for i, (position, uv) in enumerate(zip(positions, uvs)):
            current = struct.unpack_from('<3f', data, offset + i * stride)
            # Les UV distinguent les lèvres et les paupières. Au LOD éloigné, ils peuvent être différents.
            nearby = by_uv.get(tuple(round(value, 5) for value in uv), range(len(donor_positions)))
            match = min(nearby, key=lambda j: (
                math.dist(position, donor_positions[j]), -sum(a * b for a, b in zip(current, donor_normals[j])),
            ))
            if math.dist(position, donor_positions[match]) <= 0.006 and current != donor_normals[match]:
                struct.pack_into('<3f', data, offset + i * stride, *donor_normals[match])
                changed += 1
    return changed


def smooth(source: Path, target: Path, angle: float = 50.0, material_prefix: str | None = None,
           face_reference: Path | None = None) -> tuple[int, int]:
    data, model, start = load(source)
    limit = math.cos(math.radians(angle))
    changed = total = 0

    for mesh in model.get('meshes', []):
        for primitive in mesh['primitives']:
            if material_prefix is not None:
                material = primitive.get('material')
                if material is None or not model['materials'][material].get('name', '').startswith(material_prefix):
                    continue
            attributes = primitive['attributes']
            if 'POSITION' not in attributes or 'NORMAL' not in attributes:
                continue
            n_off, n_stride, _ = view(model, start, attributes['NORMAL'])
            positions = vectors(data, model, start, attributes['POSITION'])
            normals = vectors(data, model, start, attributes['NORMAL'])
            groups = collections.defaultdict(list)
            for i, p in enumerate(positions):
                groups[(round(p[0], 5), round(p[1], 5), round(p[2], 5))].append(i)
            for members in groups.values():
                if len(members) < 2:
                    continue
                for i in members:
                    near = [normals[j] for j in members if sum(a * b for a, b in zip(normals[i], normals[j])) >= limit]
                    x, y, z = (sum(n[k] for n in near) for k in range(3))
                    size = math.sqrt(x * x + y * y + z * z) or 1.0
                    new = (x / size, y / size, z / size)
                    total += 1
                    if sum(a * b for a, b in zip(new, normals[i])) < 0.9999:
                        changed += 1
                    struct.pack_into('<3f', data, n_off + i * n_stride, *new)
    if face_reference is not None:
        changed += transfer_face_normals(data, model, start, face_reference)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(bytes(data))
    return changed, total


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Lisse les normales aux sommets confondus d’un GLB.')
    parser.add_argument('source', type=Path)
    parser.add_argument('target', type=Path)
    parser.add_argument('angle', type=float, nargs='?', default=50.0)
    parser.add_argument('--material-prefix')
    parser.add_argument('--face-reference', type=Path)
    args = parser.parse_args()
    done, seen = smooth(args.source, args.target, args.angle, args.material_prefix, args.face_reference)
    print(json.dumps({'normales_modifiees': done, 'sommets_partages': seen}))
