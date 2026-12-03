"""Importe les coupes de cheveux du catalogue Zwift (hommes et femmes) et leurs planches de couleur.

    python tools/import_v3_hair.py [--dry-run]

Le style Réel ne livrait aucune coupe : le coureur gardait la tête du modèle, cheveux compris. Une coupe du
catalogue est un **modèle** posé sur l'os HEAD, sans texture — la couleur vient d'une planche commune (2 × 3
cases : châtain, blond, roux, noir, gris, bleu), appliquée par décalage d'UV (voir V3_HAIR_COLORS). Les planches
de l'étude (`perso/corps/textures.json`, section `cheveux`) sont copiées une fois :

    hair/male01/{diffuse,normal}.png   coupes courtes et mi-longues (MaleHair01)
    hair/male02/{diffuse,normal}.png   coupes bouclées (MaleHair02)
    hair/female01/{diffuse,normal}.png coupes de la coureuse (FemaleHair01)

Les modèles viennent du cache de l'étude (`out/v3/gear/<id>-model-*.glb`) : ce sont des coquilles de crâne
converties depuis le jeu. Les libellés du catalogue (« GQ », « CHARTED »…) ne disent rien de la forme ; ils sont
remplacés par une description de la coupe, relevée sur un rendu de chaque modèle (tools/blender/avatar/render_hair.py).
"""
import argparse
import json
import shutil
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
V3 = ROOT / 'apps/client/public/models/avatar/v3'
CACHE = ROOT / 'out/v3'
STUDY = Path('D:/zzCACHE_ALLEZROBERT/zwift-etude')
# Planche de couleur par famille de coupe (nom de la planche livrée dans public/models/avatar/v3/hair/).
ATLAS = {
    'malehair': ('male01', 'MaleHair01.dds', 'MaleHair01Nml.dds'),
    'curlyhair': ('male02', 'MaleHair02D.dds', 'MaleHair02N.dds'),
    'femalehair': ('female01', 'FemaleHair01.dds', 'FemaleHair01Nml.dds'),
}
# Libellé de chaque coupe, relevé sur son rendu (coquille de crâne, cheveux seuls) : le catalogue nomme ces
# coupes comme des coureurs du jeu, ce qui ne dit rien dans un vestiaire.
NAMES = {
    1679: 'Courts, raie sur le côté',
    1680: 'Courts, banane devant',
    1681: 'Rasés à la tondeuse',
    1682: 'Courts, nuque dégradée',
    1683: 'Courts, nuque longue',
    1684: 'Courts, lissés en arrière',
    1685: 'Bouclés courts',
    1686: 'Bouclés avec frange',
    1687: 'Bouclés avec queue',
    1688: 'Bouclés serrés',
    1689: 'Bouclés, twists',
    1690: 'Afro court',
    1691: 'Mi-longs avec frange',
    1692: 'Longs, frange sur le côté',
    1693: 'Longs avec chignon',
    1694: 'Carré court',
    1695: 'Courts avec petit chignon',
    1696: 'Longs libres',
    1697: 'Longs avec natte',
    1698: 'Queue-de-cheval',
    1699: 'Coupe pixie',
}


def family(variant: str) -> str:
    for prefix in ATLAS:
        if variant.lower().startswith(prefix):
            return prefix
    raise KeyError(variant)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--catalogue', default=str(CACHE / 'gear-catalogue.json'))
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()

    catalogue = json.loads(Path(args.catalogue).read_text(encoding='utf-8'))
    shipped = json.loads((V3 / 'base-gear.json').read_text(encoding='utf-8'))
    known = {item['id'] for item in shipped}

    # Planches de couleur : une par famille de coupe, converties en PNG (l'esthétique des mèches vient d'elles).
    atlases, atlas_px = 0, 0
    for _, (name, diffuse, normal) in ATLAS.items():
        folder = V3 / 'hair' / name
        for part, source in (('diffuse', diffuse), ('normal', normal)):
            path = folder / (part + '.png')
            if args.dry_run:
                print(f'  planche {name}/{part}.png <- {source}')
                continue
            folder.mkdir(parents=True, exist_ok=True)
            with Image.open(STUDY / 'perso/tex' / source) as original:
                original.convert('RGBA').save(path, 'PNG', compress_level=9)
            atlas_px += path.stat().st_size
            atlases += 1

    imported, total, missing = [], 0, []
    for item in catalogue:
        if item.get('type') != 'HAIR' or item.get('model') is not True:
            continue
        sources = sorted((CACHE / 'gear').glob(f"{item['id']}-model-*.glb"))
        if not sources:
            missing.append(item['id'])
            continue
        label = NAMES.get(item['id']) or item.get('name') or item.get('variant')
        target = V3 / 'gear' / str(item['id']) / 'model.glb'
        if args.dry_run:
            print(f"  {item['id']} {label:30s} <- {sources[0].name}")
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(sources[0], target)
        size = target.stat().st_size
        total += size
        if item['id'] not in known:
            shipped.append({
                'id': item['id'],
                'type': 'HAIR',
                'category': 'Personnage',
                'name': label,
                'variant': item.get('variant') or '',
                'sex': item.get('sex') or 'tous',
                'model': True,
                'pair': False,
                'bone': 'HEAD',
                'offset': item.get('offset') or [0, 0, 0],
                'rotation': item.get('rotation') or [0, 0, 0],
                # Ni diffuse ni relief : la couleur est prise dans la planche de la famille, par décalage d'UV.
                'colors': [{'name': 'D’origine', 'diffuse': False, 'normal': False, 'femaleNormal': False}],
            })
            known.add(item['id'])
        imported.append((item['id'], label, size))
        print(f"  HAIR      {item['id']:5d} {label:30s} {size / 1e3:6.0f} Ko")

    # « Sans cheveux » : article vide du catalogue (aucun modèle), il retire la coupe portée.
    if 1678 not in known and not args.dry_run:
        shipped.append({
            'id': 1678, 'type': 'HAIR', 'category': 'Personnage', 'name': 'Sans cheveux', 'variant': 'None',
            'sex': 'tous', 'model': False, 'pair': False, 'offset': [0, 0, 0], 'rotation': [0, 0, 0], 'colors': [],
        })

    if not args.dry_run and imported:
        (V3 / 'base-gear.json').write_text(json.dumps(shipped, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')

    print(f'--- {len(imported)} coupe(s) | {total / 1e6:.1f} Mo | {atlases} planche(s) | {atlas_px / 1e6:.1f} Mo')


if __name__ == '__main__':
    main()
