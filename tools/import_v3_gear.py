"""Importe dans le style Réel le matériel de marque du catalogue Zwift (casques, lunettes, gants…).

    python tools/import_v3_gear.py [--catalogue out/v3/gear-catalogue.json] [--types HEAD_GEAR,GLASSES] [--dry-run]

Le style Réel ne livrait que la tenue de base et quelques maillots d'équipe. Le catalogue Zwift contient
2 172 articles, dont 170 casques et 37 lunettes de marque. Le script reprend ceux qui ont un **modèle 3D déjà
généré** dans le cache (`out/v3/<id>-model-*.glb`), réduit leurs textures (512 px, WebP) et les écrit dans
`public/models/avatar/v3/gear/<id>/model.glb`, puis ajoute leur fiche à `base-gear.json` (type, nom, variante,
os d'accroche, décalage et rotation d'origine).

Les variantes de la marque Zwift sont écartées, comme pour les vélos.
"""
import argparse
import json
import shutil
from pathlib import Path

from import_v3_bikes import read_glb, shrink_images, write_glb

ROOT = Path(__file__).resolve().parent.parent
V3 = ROOT / 'apps/client/public/models/avatar/v3'
CACHE = ROOT / 'out/v3'
DEFAULT_TYPES = ('HEAD_GEAR', 'GLASSES', 'GLOVES', 'SOCKS')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--catalogue', default=str(CACHE / 'gear-catalogue.json'))
    parser.add_argument('--types', default=','.join(DEFAULT_TYPES))
    parser.add_argument('--max-px', type=int, default=512)
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()

    types = {value.strip() for value in args.types.split(',') if value.strip()}
    catalogue = json.loads(Path(args.catalogue).read_text(encoding='utf-8'))
    shipped = json.loads((V3 / 'base-gear.json').read_text(encoding='utf-8'))
    known = {item['id'] for item in shipped}

    selected, missing, imported = [], [], []
    for item in catalogue:
        if item.get('type') not in types or item.get('model') is not True:
            continue
        # Variantes de la marque Zwift (casques, beanies et lunettes du jeu d'origine) : écartées, comme pour
        # les vélos.
        if (item.get('variant') or '').startswith('Zwift'):
            continue
        if 'zwift' in (item.get('name') or '').lower():
            continue
        selected.append(item)

    total = 0
    for item in selected:
        if item['id'] in known:
            continue
        sources = sorted((CACHE / 'gear').glob(f"{item['id']}-model-*.glb"))
        if not sources:
            missing.append(item['id'])
            continue
        source = sources[0]
        target = V3 / 'gear' / str(item['id']) / 'model.glb'
        size = 0
        if not args.dry_run:
            target.parent.mkdir(parents=True, exist_ok=True)
            model, binary = read_glb(source)
            try:
                saved = shrink_images(model, binary, args.max_px, 82, True)
            except ValueError:
                shutil.copyfile(source, target)
                saved = {'avant': 0, 'après': 0}
            else:
                write_glb(target, model, binary)
            size = target.stat().st_size
            total += size
            # Pièce par paire (chaussures, gants) : le jeu charge model.glb pour un côté et pair.glb pour l'autre.
            if item.get('pair'):
                pair_sources = sorted((CACHE / 'gear').glob(f"{item['id']}-pair-*.glb"))
                if pair_sources:
                    pair_model, pair_binary = read_glb(pair_sources[0])
                    try:
                        shrink_images(pair_model, pair_binary, args.max_px, 82, True)
                    except ValueError:
                        shutil.copyfile(pair_sources[0], target.parent / 'pair.glb')
                    else:
                        write_glb(target.parent / 'pair.glb', pair_model, pair_binary)
                    size += (target.parent / 'pair.glb').stat().st_size
                    total += (target.parent / 'pair.glb').stat().st_size
        shipped.append({
            'id': item['id'],
            'type': item['type'],
            'category': 'KIT',
            'name': item.get('name') or item.get('variant') or str(item['id']),
            'variant': item.get('variant') or '',
            'sex': item.get('sex') or 'tous',
            'model': True,
            'pair': bool(item.get('pair')),
            'bone': item.get('bone') or 'HEAD',
            'offset': item.get('offset') or [0, 0, 0],
            'rotation': item.get('rotation') or [0, 0, 0],
            'colors': [{'name': 'D’origine'}],
        })
        imported.append((item['id'], item['type'], size))
        print(f"  {item['type']:11s} {item['id']:5d} {(item.get('name') or '')[:34]:34s} {size / 1e3:6.0f} Ko")

    if not args.dry_run and imported:
        (V3 / 'base-gear.json').write_text(json.dumps(shipped, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')

    print(f'--- {len(imported)} article(s) importé(s) | {total / 1e6:.1f} Mo | {len(missing)} sans modèle en cache')
    if missing:
        print('sans modèle :', ', '.join(str(value) for value in missing[:20]), '…' if len(missing) > 20 else '')


if __name__ == '__main__':
    main()
