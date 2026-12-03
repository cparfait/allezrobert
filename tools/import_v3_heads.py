"""Importe les 9 origines du coureur (3 origines × 3 teints), pour les hommes et pour les femmes.

    python tools/import_v3_heads.py [--max-px 1024] [--dry-run]

Le style Réel ne livrait que trois têtes (blanche, asiatique, africaine), dans un seul teint : les teints clair,
bronzé et sombre du catalogue Zwift n'étaient pas livrés. Une tête du catalogue n'est pas un modèle — c'est une
**texture de peau** appliquée au corps entier (visage, cou, bras, jambes) et une **géométrie** de tête (groupe 1,
32 ou 36 du modèle). Le script reprend les planches de l'étude (`perso/corps/textures.json`, section `peaux`) :

    homme : SkinDM01-03, MaleAsianSkinDM01-03, MaleAfricanSkinDM01-03
    femme : FemaleSkinNewDM01-03, FemaleSkinAsianDM01-03, FemaleSkinAfricanDM01-03

Il les convertit en PNG (`gear/<id>/diffuse.png`), puis ajoute la fiche de chaque tête à `base-gear.json`
(type HEAD_TYPE, groupe de géométrie, sexe). Le relief n'est pas repris : chaque géométrie de tête garde son
propre relief d'origine, seule la carnation change.
"""
import argparse
import json
import re
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
V3 = ROOT / 'apps/client/public/models/avatar/v3'
CACHE = ROOT / 'out/v3'
STUDY = Path('D:/zzCACHE_ALLEZROBERT/zwift-etude')
ORIGIN = {'caucasian': 'caucasien', 'asian': 'asiatique', 'african': 'africain'}
TONE = {'fair': 0, 'tan': 1, 'dark': 2}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--catalogue', default=str(CACHE / 'gear-catalogue.json'))
    parser.add_argument('--max-px', type=int, default=1024)
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()

    catalogue = json.loads(Path(args.catalogue).read_text(encoding='utf-8'))
    shipped = json.loads((V3 / 'base-gear.json').read_text(encoding='utf-8'))
    known = {item['id'] for item in shipped}
    skins = json.loads((STUDY / 'perso/corps/textures.json').read_text(encoding='utf-8-sig'))['peaux']
    textures = STUDY / 'perso/tex'

    imported, total, missing = [], 0, []
    for item in catalogue:
        if item.get('type') != 'HEAD_TYPE':
            continue
        match = re.fullmatch(r'(Male|Female)(Caucasian|Asian|African)(Fair|Tan|Dark)', item.get('variant') or '')
        if not match:
            missing.append(item['id'])
            continue
        sex = 'homme' if match[1] == 'Male' else 'femme'
        skin = skins[sex][ORIGIN[match[2].lower()]]
        source = textures / skin['teintes'][TONE[match[3].lower()]]
        if not source.is_file():
            missing.append(item['id'])
            continue
        target = V3 / 'gear' / str(item['id']) / 'diffuse.png'
        if args.dry_run:
            print(f"  {item['id']} {item['variant']:22s} <- {source.name}")
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        with Image.open(source) as original:
            image = original.convert('RGBA')
        image.thumbnail((args.max_px, args.max_px), Image.Resampling.LANCZOS)
        image.save(target, 'PNG', compress_level=9)
        size = target.stat().st_size
        total += size
        if item['id'] not in known:
            shipped.append({
                'id': item['id'],
                'type': 'HEAD_TYPE',
                'category': 'Personnage',
                'name': item.get('name') or item.get('variant') or str(item['id']),
                'variant': item.get('variant') or '',
                'sex': item.get('sex') or 'tous',
                'model': False,
                'pair': False,
                'offset': [0, 0, 0],
                'rotation': [0, 0, 0],
                'group': item.get('group'),
                # Planche de carnation seulement : la géométrie de la tête et son relief sont dans le corps.
                'colors': [{'name': 'D’origine', 'diffuse': True, 'normal': False, 'femaleNormal': False}],
            })
            known.add(item['id'])
        imported.append((item['id'], item['variant'], size))
        print(f"  {item['type']:9s} {item['id']:5d} {item['variant']:22s} {size / 1e3:6.0f} Ko")

    if not args.dry_run and imported:
        (V3 / 'base-gear.json').write_text(json.dumps(shipped, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')

    print(f'--- {len(imported)} tête(s) | {total / 1e6:.1f} Mo')
    if missing:
        print('sans texture :', ', '.join(str(value) for value in missing[:20]))


if __name__ == '__main__':
    main()
