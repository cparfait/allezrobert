"""Ajoute les pédales aux vélos V3, qui n'en ont pas (les manivelles s'arrêtent net à 6 cm de l'axe).

    python tools/add_pedals.py [--dir apps/client/public/models/avatar/v3/bike] [--only base]

Les pédales manquaient sur **tous** les vélos : la manivelle s'arrête à |y| 0,06-0,07 m, sans corps de pédale.
Le script ajoute un boîtier de 8,5 × 5,5 × 1,6 cm au bout de chaque manivelle, une copie par niveau de détail,
en **enfant du nœud `Crank`** : la pédale tourne donc avec le pédalier (le jeu applique la rotation de ce nœud).

Il travaille directement dans le GLB (bloc binaire complété, nouveaux accesseurs), ce qui marche aussi sur les
fichiers compressés en meshopt : la géométrie ajoutée est minuscule, inutile de tout réencoder. La position de
l'extrémité de manivelle est lue dans les bornes de l'accesseur POSITION (les manivelles sont à l'horizontale au
repos, x = ±(rayon), y = 0, z = ±(largeur du bras)).
"""
import argparse
import json
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DIR = ROOT / 'apps/client/public/models/avatar/v3/bike'
PEDAL_LONG = 0.085      # longueur (avant-arrière, x)
PEDAL_WIDE = 0.055      # largeur (latéral, z)
PEDAL_THICK = 0.016     # épaisseur (haut, y)
AXLE = 0.010            # longueur d'axe visible entre la manivelle et le boîtier
MATERIAL = 'carbone|pedale'


def read_glb(path):
    data = path.read_bytes()
    tag, version, length, size = struct.unpack_from('<4sIII', data)
    if tag != b'glTF' or version != 2 or length != len(data):
        raise ValueError(f'GLB invalide : {path.name}')
    return json.loads(data[20:20 + size]), bytearray(data[28 + size:])


def write_glb(path, model, binary):
    binary.extend(bytes(-len(binary) % 4))
    model['buffers'][0]['byteLength'] = len(binary)
    header = json.dumps(model, ensure_ascii=True, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    with path.open('wb') as output:
        output.write(struct.pack('<4sIIII', b'glTF', 2, 28 + len(header) + len(binary), len(header), 0x4E4F534A))
        output.write(header)
        output.write(struct.pack('<II', len(binary), 0x004E4942))
        output.write(binary)


def box(center, size):
    """Boîtier : 24 sommets (4 par face, normales franches) et 36 indices."""
    half = [s / 2 for s in size]
    faces = [
        ((0, 0, 1), [(+1, -1, +1), (+1, +1, +1), (-1, +1, +1), (-1, -1, +1)]),
        ((0, 0, -1), [(-1, -1, -1), (-1, +1, -1), (+1, +1, -1), (+1, -1, -1)]),
        ((0, 1, 0), [(-1, +1, -1), (-1, +1, +1), (+1, +1, +1), (+1, +1, -1)]),
        ((0, -1, 0), [(+1, -1, -1), (+1, -1, +1), (-1, -1, +1), (-1, -1, -1)]),
        ((1, 0, 0), [(+1, -1, -1), (+1, +1, -1), (+1, +1, +1), (+1, -1, +1)]),
        ((-1, 0, 0), [(-1, -1, +1), (-1, +1, +1), (-1, +1, -1), (-1, -1, -1)]),
    ]
    positions, normals, indices = [], [], []
    for normal, corners in faces:
        base = len(positions)
        for corner in corners:
            positions.append([center[i] + corner[i] * half[i] for i in range(3)])
            normals.append(list(normal))
        indices += [base, base + 1, base + 2, base, base + 2, base + 3]
    return positions, normals, indices


def add_accessor(model, binary, values, component_type, kind, with_bounds=False):
    """Ajoute un accesseur : `values` est une liste de sommets (VEC3) ou une liste d'indices (SCALAR)."""
    if component_type == 5125:  # indices : une seule liste plate
        data = struct.pack('<' + 'I' * len(values), *values)
        count = len(values)
    else:
        data = b''.join(struct.pack('<' + 'f' * len(value), *value) for value in values)
        count = len(values)
    binary.extend(bytes(-len(binary) % 4))
    view = {'buffer': 0, 'byteOffset': len(binary), 'byteLength': len(data)}
    binary.extend(data)
    model['bufferViews'].append(view)
    accessor = {'bufferView': len(model['bufferViews']) - 1, 'componentType': component_type,
                'count': count, 'type': kind}
    if with_bounds:
        accessor['min'] = [min(value[i] for value in values) for i in range(3)]
        accessor['max'] = [max(value[i] for value in values) for i in range(3)]
    model['accessors'].append(accessor)
    return len(model['accessors']) - 1


def pedal_material(model):
    for index, material in enumerate(model.get('materials', [])):
        if material.get('name') == MATERIAL:
            return index
    model.setdefault('materials', []).append({
        'name': MATERIAL,
        'pbrMetallicRoughness': {'baseColorFactor': [0.05, 0.05, 0.055, 1.0], 'metallicFactor': 0.3, 'roughnessFactor': 0.6},
    })
    return len(model['materials']) - 1


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--dir', default=str(DEFAULT_DIR))
    parser.add_argument('--only', default=None)
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()

    files = sorted(Path(args.dir).glob((args.only + '.glb') if args.only else '*.glb'))
    total = 0
    for path in files:
        model, binary = read_glb(path)
        meshes = model.get('meshes', [])
        material = None
        added = 0
        for node in model.get('nodes', []):
            mesh_index = node.get('mesh')
            if mesh_index is None or not (meshes[mesh_index].get('name') or '').startswith('Crank_LOD'):
                continue
            if any(model['nodes'][child].get('name', '').startswith('Pedale') for child in node.get('children', [])):
                continue  # déjà équipé (script relançable)
            primitive = meshes[mesh_index]['primitives'][0]
            accessor = model['accessors'][primitive['attributes']['POSITION']]
            low, high = accessor.get('min'), accessor.get('max')
            if not low or not high:
                continue
            # Les vélos importés sont quantifiés (KHR_mesh_quantization) : les positions sont normalisées dans
            # [-1, 1] (entiers 16 bits) et c'est le nœud qui porte l'échelle (0,19 m = rayon de manivelle). On
            # lit donc en mètres puis on repasse en unités locales pour écrire dans le nœud.
            scale = (node.get('scale') or [1.0, 1.0, 1.0])[0]
            norm = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}.get(accessor.get('componentType'), 1.0)
            if not accessor.get('normalized'):
                norm = 1.0
            to_metres = lambda value: value / norm * scale  # noqa: E731
            radius = min(abs(low[0]), abs(high[0])) * scale / norm - 0.006
            arm = max(abs(low[2]), abs(high[2])) * scale / norm
            material = pedal_material(model)
            level = meshes[mesh_index]['name'].split('_LOD')[-1]
            for side, sign in (('g', -1.0), ('d', 1.0)):
                centre = [sign * radius, 0.0, sign * (arm + AXLE + PEDAL_WIDE / 2)]
                positions, normals, indices = box(centre, [PEDAL_LONG, PEDAL_THICK, PEDAL_WIDE])
                # unités locales du nœud (l'échelle du nœud s'applique à la géométrie enfant)
                positions = [[value / scale for value in position] for position in positions]
                if args.dry_run:
                    added += 1
                    continue
                position = add_accessor(model, binary, positions, 5126, 'VEC3', with_bounds=True)
                normal = add_accessor(model, binary, normals, 5126, 'VEC3')
                index = add_accessor(model, binary, indices, 5125, 'SCALAR')
                name = f'Pedale_LOD{level}_{side}'
                model['meshes'].append({
                    'name': name,
                    'primitives': [{'attributes': {'POSITION': position, 'NORMAL': normal},
                                    'indices': index, 'material': material, 'mode': 4}],
                })
                model['nodes'].append({'name': name, 'mesh': len(model['meshes']) - 1})
                node.setdefault('children', []).append(len(model['nodes']) - 1)
                added += 1
        if added and not args.dry_run:
            write_glb(path, model, binary)
        print(f'  {path.name:34s} {added} pédale(s)' + (' (à blanc)' if args.dry_run else ''))
        total += added

    print(f'--- {total} pédale(s) ajoutée(s) sur {len(files)} vélo(s)')


if __name__ == '__main__':
    main()
