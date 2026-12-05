"""Importe les livrées V3 compatibles sous forme de textures seules.

Les coordonnées UV et les indices du cadre doivent être identiques à la variante qui a servi à produire le vélo livré.
Les fichiers GLB d'étude et le rapport de l'import initial restent dans out/v3.
"""
import hashlib
import io
import json
import re

from PIL import Image

from import_v3_bikes import ROOT, SHIPPED, STUDY, read_glb


def buffer(model, binary, index):
    view = model['bufferViews'][index]
    start = view.get('byteOffset', 0)
    return binary[start:start + view['byteLength']]


def frame_texture(model, binary):
    frame = next((mesh for mesh in model['meshes'] if mesh['name'].lower().startswith('frame_lod0')), None)
    if not frame:
        return None
    primitives = sorted(frame['primitives'], key=lambda p: model['accessors'][p['indices']]['count'], reverse=True)
    for primitive in primitives:
        material = model['materials'][primitive['material']]
        texture = material.get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if not texture or 'TEXCOORD_0' not in primitive['attributes']:
            continue
        image = model['images'][model['textures'][texture['index']]['source']]
        if 'bufferView' not in image:
            continue
        identity = hashlib.sha256()
        for index in (primitive['indices'], primitive['attributes']['TEXCOORD_0']):
            identity.update(buffer(model, binary, model['accessors'][index]['bufferView']))
        return material['name'], identity.digest(), buffer(model, binary, image['bufferView'])
    return None


def encode(image):
    with Image.open(io.BytesIO(image)) as source:
        tex = source.convert('RGBA')
        tex.thumbnail((512, 512), Image.Resampling.LANCZOS)
        # Ignore les quantifications imperceptibles et les doublons en sortie du convertisseur.
        signature = hashlib.sha256(tex.resize((64, 64)).point(lambda p: p // 8).tobytes()).hexdigest()
        out = io.BytesIO()
        tex.save(out, format='WEBP', quality=82, method=4)
    return signature, out.getvalue()


def main():
    report = json.loads((ROOT / 'out/v3/bikes-import.json').read_text(encoding='utf-8-sig'))
    destination = SHIPPED.parent / 'liveries'
    destination.mkdir(exist_ok=True)
    index = {}
    for row in report:
        bike = row['family']
        if row['state'] != 'imported' or bike in {'bromptonpline2025', 'cannondalepong'} or not (SHIPPED / f'{bike}.glb').exists():
            continue
        reference = frame_texture(*read_glb(STUDY / row['source']))
        if not reference:
            continue
        material, layout, original = reference
        seen = {encode(original)[0]}
        variants = []
        for candidate in sorted(STUDY.glob(f'{bike}-*.glb')):
            if not re.fullmatch(rf'{re.escape(bike)}-\d+-[a-f0-9]+\.glb', candidate.name) or candidate.name == row['source']:
                continue
            sample = frame_texture(*read_glb(candidate))
            if not sample or sample[:2] != (material, layout):
                continue
            signature, data = encode(sample[2])
            if signature in seen:
                continue
            seen.add(signature)
            name = signature[:16] + '.webp'
            (destination / name).write_bytes(data)
            variants.append(name)
        if variants:
            index[bike] = {'material': material, 'colors': variants}
    (destination / 'index.json').write_text(json.dumps(index, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'{sum(len(bike["colors"]) for bike in index.values())} livrées compatibles sur {len(index)} vélos')


if __name__ == '__main__':
    main()
