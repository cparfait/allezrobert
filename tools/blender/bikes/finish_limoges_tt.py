"""Sépare les finitions du Chrono dans un GLB exporté par bike_team.py.

python tools/blender/bikes/finish_limoges_tt.py apps/client/public/models/avatar/v3/bike/base-tt.glb

Seuls les matériaux et les index de triangles changent. Les positions, normales,
UV, textures, pochoirs et transformations d'origine sont conservés.
"""

import argparse
from collections import defaultdict
import json
from pathlib import Path
import struct


def read_accessor(gltf, binary, index):
    accessor = gltf["accessors"][index]
    view = gltf["bufferViews"][accessor["bufferView"]]
    fmt = {5123: "H", 5125: "I", 5126: "f"}[accessor["componentType"]]
    cols = {"SCALAR": 1, "VEC3": 3}[accessor["type"]]
    row = struct.Struct("<" + fmt * cols)
    start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    stride = view.get("byteStride", row.size)
    return [row.unpack_from(binary, start + i * stride) for i in range(accessor["count"])]


def islands(points, triangles):
    """Relie aussi les sommets dupliqués aux coutures UV du GLB."""
    roots = list(range(len(points)))
    coincident = {}
    for i, point in enumerate(points):
        roots[i] = coincident.setdefault(tuple(round(v, 5) for v in point), i)

    def root(index):
        while roots[index] != index:
            roots[index] = roots[roots[index]]
            index = roots[index]
        return index

    for triangle in triangles:
        a, b, c = map(root, triangle)
        roots[b] = roots[c] = a

    groups = defaultdict(list)
    for triangle in triangles:
        groups[root(triangle[0])].extend(triangle)
    return groups.values()


def add_indices(gltf, binary, indices):
    binary.extend(b"\0" * (-len(binary) % 4))
    start = len(binary)
    wide = max(indices) > 65535
    binary.extend(struct.pack("<" + ("I" if wide else "H") * len(indices), *indices))
    buffer_views = gltf["bufferViews"]
    accessors = gltf["accessors"]
    buffer_views.append({"buffer": 0, "byteOffset": start, "byteLength": len(binary) - start, "target": 34963})
    accessors.append({"bufferView": len(buffer_views) - 1, "componentType": 5125 if wide else 5123,
                      "type": "SCALAR", "count": len(indices)})
    return len(accessors) - 1


def add_surface(materials, name, rgb, roughness, metallic):
    materials.append({"name": name, "pbrMetallicRoughness": {
        "baseColorFactor": [*rgb, 1], "roughnessFactor": roughness, "metallicFactor": metallic,
    }})
    return len(materials) - 1


def finish(path):
    source = path.read_bytes()
    magic, version, _, json_size, json_type = struct.unpack_from("<4sIIII", source)
    if magic != b"glTF" or version != 2 or json_type != 0x4E4F534A:
        raise ValueError(f"{path} doit être un GLB 2.0.")
    gltf = json.loads(source[20:20 + json_size])
    binary = bytearray(source[28 + json_size:])
    materials = gltf["materials"]
    by_name = {m["name"]: i for i, m in enumerate(materials)}
    if "tige|chrono" in by_name:
        return
    carbon = by_name["carbone|cockpit"]
    materials[carbon]["pbrMetallicRoughness"].update(
        baseColorFactor=[0.026, 0.027, 0.032, 1], roughnessFactor=0.46, metallicFactor=0.18,
    )
    post = add_surface(materials, "tige|chrono", (0.023, 0.024, 0.028), 0.49, 0.15)
    saddle = add_surface(materials, "selle|noir_mat", (0.024, 0.023, 0.025), 0.73, 0)
    paint, original_saddle = by_name["PAINT"], by_name["selle|origine"]
    changed = defaultdict(int)

    for node in gltf["nodes"]:
        part = node.get("name", "").split(".")[0]
        if part not in ("Fork", "Frame"):
            continue
        mesh = gltf["meshes"][node["mesh"]]
        for primitive in mesh["primitives"][:]:
            original = primitive["material"]
            if original not in (paint, original_saddle):
                continue
            points = read_accessor(gltf, binary, primitive["attributes"]["POSITION"])
            indices = [value for value, in read_accessor(gltf, binary, primitive["indices"])]
            partitions = defaultdict(list)
            triangles = list(zip(indices[::3], indices[1::3], indices[2::3]))
            for island in islands(points, triangles):
                x, y, _ = zip(*(points[i] for i in set(island)))
                material = original
                if part == "Fork" and min(y) > -0.025 and max(y) > 0.04:
                    material = carbon  # Cintre bas, potence et leviers, au-dessus des fourreaux.
                elif part == "Frame" and original == paint and min(y) > 0.74 and max(y) > 0.90:
                    material = post  # Mât de selle aéro et pièces de fixation.
                elif part == "Frame" and original == original_saddle and min(x) > -0.32:
                    material = saddle  # Le bidon et son porte-bidon se tiennent derrière cette zone.
                partitions[material].extend(island)
            if original not in partitions or len(partitions) < 2:
                raise ValueError(f"Finition introuvable sur {node['name']}, matière {original}.")
            for material, faces in partitions.items():
                accessor = add_indices(gltf, binary, faces)
                if material == original:
                    primitive["indices"] = accessor
                else:
                    mesh["primitives"].append({**primitive, "indices": accessor, "material": material})
                    changed[material] += 1

    if any(changed[material] != 3 for material in (carbon, post, saddle)):
        raise ValueError("Chacune des trois finitions doit être appliquée aux trois LOD.")
    gltf["buffers"][0]["byteLength"] = len(binary)
    binary.extend(b"\0" * (-len(binary) % 4))
    encoded = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    encoded += b" " * (-len(encoded) % 4)
    header = struct.pack("<4sIIII", b"glTF", 2, 28 + len(encoded) + len(binary), len(encoded), 0x4E4F534A)
    output = path.with_suffix(".tmp")
    output.write_bytes(header + encoded + struct.pack("<II", len(binary), 0x004E4942) + binary)
    output.replace(path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("glb", type=Path)
    finish(parser.parse_args().glb)
