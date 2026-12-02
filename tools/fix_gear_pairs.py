"""Complète les paires manquantes (chaussures, gants) des pièces déjà importées dans le style Réel.

    python tools/fix_gear_pairs.py

`import_v3_gear.py` écrivait `model.glb` mais pas `pair.glb` : le jeu charge l'un pour une chaussure et l'autre
pour la seconde. Le script reprend les pièces du catalogue marquées `pair: true` et copie la paire depuis le
cache (`out/v3/gear/<id>-pair-*.glb`), textures réduites comme le reste.
"""
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from import_v3_bikes import read_glb, shrink_images, write_glb  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
V3 = ROOT / 'apps/client/public/models/avatar/v3'
CACHE = ROOT / 'out/v3/gear'


def main():
    items = json.loads((V3 / 'base-gear.json').read_text(encoding='utf-8'))
    done, skipped = 0, []
    for item in items:
        if not item.get('pair') or not item.get('model'):
            continue
        target = V3 / 'gear' / str(item['id']) / 'pair.glb'
        if target.exists():
            continue
        sources = sorted(CACHE.glob(f"{item['id']}-pair-*.glb"))
        if not sources:
            skipped.append(item['id'])
            continue
        model, binary = read_glb(sources[0])
        try:
            shrink_images(model, binary, 512, 82, True)
        except ValueError:
            shutil.copyfile(sources[0], target)
        else:
            write_glb(target, model, binary)
        done += 1
    print(f'{done} paire(s) ajoutée(s)' + (f' | sans source : {skipped}' if skipped else ''))


if __name__ == '__main__':
    main()
