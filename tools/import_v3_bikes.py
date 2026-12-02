"""Importe dans le style Réel les vélos du catalogue V3 Zwift, hors vélos de la marque Zwift.

    python tools/import_v3_bikes.py [--study <dossier d'étude>] [--out <dossier livré>] [--max-px 512]
                                    [--quality 82] [--only <famille>] [--dry-run]

Le dossier d'étude (`out/v3/bike`, alimenté par `tools/v3_assets.py`) contient 491 fichiers GLB pour
175 familles de vélos : chaque famille existe en plusieurs variantes (livrées d'équipe), et certaines
variantes sont incomplètes — le Colnago V3RS existe en huit fichiers dont trois « cadre seul », sans cintre
ni pédalier. Pour chaque famille on garde donc **une seule variante complète** (cintre large à hauteur de
guidon, pédalier, cadre, fourche, roues aux trois niveaux de détail), et on laisse de côté les vélos de la
marque Zwift (`zwift*`, modèles fictifs du jeu d'origine).

Les textures sont réduites (512 px par défaut, JPEG sans perte visible) : sans ça, 157 vélos pèseraient
plus de 700 Mo. Sortie : un GLB par famille dans `apps/client/public/models/avatar/v3/bike/`, prêt pour
`catalogue.json`.
"""
import argparse
import io
import json
import re
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
STUDY = ROOT / 'out/v3/bike'
SHIPPED = ROOT / 'apps/client/public/models/avatar/v3/bike'
# Familles déjà livrées et construites à la main (bike_team.py) : on ne les écrase pas.
KEEP = {'base', 'base-tt', 'base-gravel', 'base-mtb',
        'pinarellodogmaf122020', 'colnagov3rs2020', 'specializedtarmacpro',
        'ridleyhelium', 'cervelor5', 'gianttcradvancedsl2021'}
# Un cintre fait au moins 30 cm de large (|y| à hauteur de guidon) ; le cadre, lui, en fait 20.
WIDE = 0.15
HIGH = 0.85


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


def widest_mesh(model):
    """Largeur du maillage le plus large, lue dans les bornes min/max des accesseurs POSITION.

    Les maillages des vélos Zwift sont à l'échelle 1 m et alignés sur les axes dans leur repère local : la
    largeur locale est la largeur réelle. Un cintre fait 40 cm et plus, le cadre 20 cm ; c'est ce qui distingue
    une variante complète d'une variante « cadre seul » (Colnago V3RS : 0,206 m contre 0,433 m).
    """
    widest = 0.0
    for mesh in model.get('meshes', []):
        for primitive in mesh.get('primitives', []):
            index = primitive.get('attributes', {}).get('POSITION')
            if index is None:
                continue
            accessor = model['accessors'][index]
            low, high = accessor.get('min'), accessor.get('max')
            if not low or not high:
                continue
            widest = max(widest, high[2] - low[2])
    return widest


def has_objects(model):
    names = {node.get('name', '') for node in model.get('nodes', [])}
    wanted = ('Frame', 'Fork', 'FrontWheel', 'RearWheel', 'Crank')
    return all(any(name.startswith(w) for name in names) for w in wanted), names


def is_complete(model, binary=None):
    ok, names = has_objects(model)
    if not ok:
        return False, 'pièce manquante'
    levels = [name for name in names if re.fullmatch(r'LOD[0-2]', name or '')]
    if len(levels) < 3:
        return False, 'niveaux de détail incomplets'
    if widest_mesh(model) < 0.30:
        return False, 'pas de cintre'
    return True, 'ok'


def shrink_images(model, binary, max_px, quality, webp=True):
    """Réduit et ré-encode les textures dans le bloc binaire, puis recale les bufferViews.

    WebP par défaut : à qualité visuelle égale, une texture de vélo passe de ~400 Ko en PNG à ~40 Ko, ce qui
    compte quand on livre 150 vélos. glTF le porte par l'extension EXT_texture_webp, que three.js décode.

    **Refuse un fichier déjà compressé en meshopt** : ses bufferViews sont des replis dont les octets vivent
    dans les bufferViews du bloc EXT_meshopt_compression, et les recaler décalait la géométrie (fichier
    illisible). L'ordre est : textures d'abord, compression meshopt ensuite.
    """
    if 'EXT_meshopt_compression' in model.get('extensionsUsed', []):
        raise ValueError('fichier déjà compressé en meshopt : réduire les textures avant la compression')
    images = model.get('images', [])
    originals = {}
    converted = set()
    extensions = model.setdefault('extensionsUsed', [])
    for position, image in enumerate(images):
        view_index = image.get('bufferView')
        if view_index is None:
            continue
        view = model['bufferViews'][view_index]
        start = view.get('byteOffset', 0)
        data = bytes(binary[start:start + view['byteLength']])
        try:
            with Image.open(io.BytesIO(data)) as source:
                source.thumbnail((max_px, max_px), Image.Resampling.LANCZOS)
                buffer = io.BytesIO()
                if webp:
                    source.save(buffer, format='WEBP', quality=quality, method=4)
                    image['mimeType'] = 'image/webp'
                    converted.add(position)
                    if 'EXT_texture_webp' not in extensions:
                        extensions.append('EXT_texture_webp')
                elif source.mode in ('RGBA', 'LA') or (source.mode == 'P' and 'transparency' in source.info):
                    source.save(buffer, format='PNG', optimize=True)
                    image['mimeType'] = 'image/png'
                else:
                    source.convert('RGB').save(buffer, format='JPEG', quality=quality, optimize=True)
                    image['mimeType'] = 'image/jpeg'
                originals[view_index] = buffer.getvalue()
        except Exception as error:  # texture illisible : on la garde telle quelle
            print(f'    texture {position} conservée ({error})')
    if not originals:
        return {'avant': 0, 'après': 0}
    # three.js lit le WebP via EXT_texture_webp posé sur la TEXTURE (GLTFLoader, GLTFTextureWebPExtension) :
    # sans cette déclaration, la texture resterait introuvable même si l'image est bien un WebP.
    for texture in model.get('textures', []):
        source = texture.get('source')
        if source in converted:
            texture.setdefault('extensions', {})['EXT_texture_webp'] = {'source': source}
    before = sum(model['bufferViews'][index]['byteLength'] for index in originals)
    # Reconstruction du bloc binaire : les bufferViews sont recopiés dans l'ordre, les textures remplacées.
    rebuilt = bytearray()
    order = sorted(range(len(model['bufferViews'])), key=lambda i: model['bufferViews'][i].get('byteOffset', 0))
    for index in order:
        view = model['bufferViews'][index]
        start = view.get('byteOffset', 0)
        data = originals.get(index, bytes(binary[start:start + view['byteLength']]))
        # Alignement AVANT les données, et offset relevé avant l'ajout : calculé après, il décalait chaque
        # bufferView du remplissage et le bloc binaire devenait illisible (textures « format inconnu »,
        # géométrie lue à côté).
        rebuilt.extend(bytes(-len(rebuilt) % 4))
        view['byteOffset'] = len(rebuilt)
        view['byteLength'] = len(data)
        rebuilt.extend(data)
    binary[:] = rebuilt
    after = sum(model['bufferViews'][index]['byteLength'] for index in originals)
    return {'avant': before, 'après': after}


def humanise(nom, marque, annee):
    """Nom lisible d'un vélo : « BMCRoadMachine2021 » + BMC + 2021 -> « Road Machine 2021 ».

    Les fiches d'étude donnent un nom en CamelCase qui commence presque toujours par la marque et finit par
    l'année : on retire les deux, on sépare les mots, puis on remet l'année. Un nom déjà lisible (« SLR01 »,
    « R5 ») traverse la fonction sans dommage.
    """
    text = nom.strip()
    if marque and text.lower().startswith(marque.lower()):
        text = text[len(marque):]
    if annee and text.endswith(str(annee)):
        text = text[: -len(str(annee))]
    text = re.sub(r'(?<=[a-z])(?=[A-Z])', ' ', text)
    text = re.sub(r'(?<=[A-Za-z])(?=[0-9]{2,})', ' ', text) if not re.fullmatch(r'[A-Z]+[0-9]+', text) else text
    text = re.sub(r'\s+', ' ', text).strip()
    if not text:
        text = nom
    return f'{text} {annee}'.strip()


# Vélos du catalogue Zwift **sans poste de pilotage** : leur zone de cintre ne contient que deux fils de
# 23 cm de demi-largeur (Canyon Lux, Scott Spark 2019, Specialized Epic), donc le coureur roule les mains dans
# le vide et le guidon n'existe pas. Non livrés (le test « livre un cintre sur chaque vélo » les refuserait).
NO_COCKPIT = {'canyonluxmountainbike2019', 'scottsparkmountainbike2019', 'specializedepic2020'}
TYPE_MAP = {'route': 'route', 'chrono': 'chrono', 'gravel': 'gravel', 'vtt': 'vtt', 'cruiser': 'cruiser'}
TYPE_ORDER = ['route', 'chrono', 'gravel', 'vtt', 'cruiser']
# Les quatre vélos d'équipe « Limoges By Robert » : bâtis par bike_team.py, ils ne viennent pas du dossier
# d'étude et gardent leur fiche écrite ici, en tête du catalogue.
TEAM_BIKES = [
    {'id': 'base', 'name': 'Route', 'brand': 'Limoges By Robert', 'type': 'route', 'weightG': 7500, 'cdaBias': 0},
    {'id': 'base-tt', 'name': 'Chrono', 'brand': 'Limoges By Robert', 'type': 'chrono', 'weightG': 8200, 'cdaBias': 0},
    {'id': 'base-gravel', 'name': 'Gravel', 'brand': 'Limoges By Robert', 'type': 'gravel', 'weightG': 8300, 'cdaBias': 0},
    {'id': 'base-mtb', 'name': 'VTT', 'brand': 'Limoges By Robert', 'type': 'vtt', 'weightG': 10300, 'cdaBias': 0},
]
# Les six vélos pros écrits à la main dans le catalogue d'origine : même fiche, au lieu du nom de l'étude.
CURATED_BIKES = [
    {'id': 'pinarellodogmaf122020', 'name': 'Dogma F12', 'brand': 'Pinarello', 'type': 'route', 'weightG': 7500, 'cdaBias': 0},
    {'id': 'colnagov3rs2020', 'name': 'V3RS', 'brand': 'Colnago', 'type': 'route', 'weightG': 7500, 'cdaBias': 0},
    {'id': 'specializedtarmacpro', 'name': 'Tarmac Pro', 'brand': 'Specialized', 'type': 'route', 'weightG': 7500, 'cdaBias': 0},
    {'id': 'ridleyhelium', 'name': 'Helium', 'brand': 'Ridley', 'type': 'route', 'weightG': 7500, 'cdaBias': 0},
    {'id': 'cervelor5', 'name': 'R5', 'brand': 'Cervélo', 'type': 'route', 'weightG': 7500, 'cdaBias': 0},
    {'id': 'gianttcradvancedsl2021', 'name': 'TCR Advanced SL', 'brand': 'Giant', 'type': 'route', 'weightG': 7500, 'cdaBias': 0},
]


def build_catalogue(shipped_path, index_path, report, current_path):
    """Écrit catalogue.json : les vélos d'équipe et pros ont leur fiche écrite ici, les autres viennent de l'étude."""
    current = json.loads(current_path.read_text(encoding='utf-8')) if current_path.exists() else {}
    override = {entry['id']: entry for entry in TEAM_BIKES + CURATED_BIKES}
    index = {}
    if index_path.exists():
        for row in json.loads(index_path.read_text(encoding='utf-8')):
            index[row['id']] = row
    entries = []
    for entry in report:
        family = entry['family']
        if entry['state'] not in ('imported', 'kept'):
            continue
        if not (shipped_path / (family + '.glb')).exists():
            continue
        # Marque Zwift : les familles « zwift* » sont écartées à l'import, mais trois autres portent la marque
        # Zwift dans la fiche d'étude (buffalofahrrad, buffaloqhubeka, defaultorange).
        if index.get(family, {}).get('marque') == 'Zwift':
            continue
        if family in NO_COCKPIT:
            continue
        if family in override:
            continue  # fiche écrite à la main, ajoutée en tête juste après
        row = index.get(family, {})
        kind = TYPE_MAP.get(row.get('type'), 'route')
        weight = row.get('poids_total_g') or (8200 if kind == 'chrono' else 8300 if kind == 'gravel' else 10300 if kind == 'vtt' else 7500)
        entries.append({
            'id': family,
            'name': humanise(row.get('nom', family), row.get('marque', ''), row.get('annee', '')),
            'brand': row.get('marque') or family,
            'type': kind,
            'weightG': int(round(weight / 10) * 10),
            'cdaBias': round(row.get('cda_bias_total') or 0, 4),
        })
    entries.sort(key=lambda row: (TYPE_ORDER.index(row['type']) if row['type'] in TYPE_ORDER else 9,
                                  row['brand'], row['name']))
    # En tête : les quatre vélos d'équipe (bâtis par bike_team.py) puis les six vélos pros, avec leur fiche
    # écrite ici — l'étude les nomme « DogmaF122020 » ou « Cervelo », le garage affiche « Dogma F12 » et
    # « Cervélo ». Le garage ouvre donc sur les vélos du joueur.
    head = [dict(entry) for entry in TEAM_BIKES + CURATED_BIKES if (shipped_path / (entry['id'] + '.glb')).exists()]
    entries = head + entries
    catalogue = {'bikes': entries, 'objects': current.get('objects', []), 'wheels': current.get('wheels', [])}
    current_path.write_text(json.dumps(catalogue, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'catalogue : {len(entries)} vélo(s) écrits dans {current_path} ({len(head)} fiches écrites à la main en tête)')
    return entries


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--study', default=str(STUDY))
    parser.add_argument('--out', default=str(SHIPPED))
    parser.add_argument('--index', default='D:/zzCACHE_ALLEZROBERT/zwift-etude/v3/velos/index.json')
    parser.add_argument('--catalogue', default=str(SHIPPED.parent / 'catalogue.json'))
    parser.add_argument('--no-catalogue', action='store_true')
    parser.add_argument('--max-px', type=int, default=512)
    parser.add_argument('--quality', type=int, default=82)
    parser.add_argument('--only', default=None)
    parser.add_argument('--dry-run', action='store_true')
    # Recrée catalogue.json depuis le rapport du dernier import, sans réimporter les vélos.
    parser.add_argument('--catalogue-only', action='store_true')
    args = parser.parse_args()

    if args.catalogue_only:
        report = json.loads((ROOT / 'out/v3/bikes-import.json').read_text(encoding='utf-8'))
        build_catalogue(Path(args.out), Path(args.index), report, Path(args.catalogue))
        return 0

    study, out = Path(args.study), Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    families = {}
    for path in sorted(study.glob('*.glb')):
        match = re.match(r'(.+)-\d+-[0-9a-f]+\.glb$', path.name)
        if not match:
            continue
        family = match.group(1)
        if family.startswith('zwift'):
            continue
        families.setdefault(family, []).append(path)
    if args.only:
        families = {name: paths for name, paths in families.items() if name == args.only}

    print(f'{len(families)} famille(s) hors marque Zwift')
    report = []
    for family, paths in sorted(families.items()):
        if family in KEEP:
            report.append({'family': family, 'state': 'kept', 'source': None, 'bytes': None})
            continue
        chosen = None
        for path in paths:
            model, binary = read_glb(path)
            ok, reason = is_complete(model, binary)
            if ok:
                chosen = (path, model, binary)
                break
        if chosen is None:
            print(f'  {family:40s} IGNORÉ (aucune variante complète)')
            report.append({'family': family, 'state': 'incomplete', 'source': None, 'bytes': None})
            continue
        path, model, binary = chosen
        saved = shrink_images(model, binary, args.max_px, args.quality)
        target = out / (family + '.glb')
        payload = 0
        if not args.dry_run:
            write_glb(target, model, binary)
            payload = target.stat().st_size
            # Contrôle : chaque texture du fichier écrit doit encore se décoder (un bloc binaire mal recalculé
            # passait inaperçu et livrait des vélos sans textures, « format inconnu » à la lecture).
            check, check_bin = read_glb(target)
            broken = 0
            for image in check.get('images', []):
                view = check['bufferViews'][image['bufferView']]
                start = view.get('byteOffset', 0)
                try:
                    with Image.open(io.BytesIO(bytes(check_bin[start:start + view['byteLength']]))) as probe:
                        probe.size
                except Exception:
                    broken += 1
            if broken:
                print(f'  {family:40s} ÉCHEC : {broken} texture(s) illisible(s) dans le fichier écrit')
                report.append({'family': family, 'state': 'corrupt', 'source': path.name, 'bytes': payload})
                continue
        print(f'  {family:40s} {path.name:44s} {path.stat().st_size / 1e6:5.2f} -> {payload / 1e6:5.2f} Mo'
              f' (textures {saved["avant"] / 1e6:4.2f} -> {saved["après"] / 1e6:4.2f})')
        report.append({'family': family, 'state': 'imported', 'source': path.name, 'bytes': payload})

    (ROOT / 'out/v3/bikes-import.json').write_text(json.dumps(report, indent=1), encoding='utf-8')
    total = sum(entry['bytes'] or 0 for entry in report)
    imported = sum(1 for entry in report if entry['state'] == 'imported')
    print(f'--- {imported} vélo(s) importé(s) | {total / 1e6:.1f} Mo | rapport out/v3/bikes-import.json')
    missing = [entry['family'] for entry in report if entry['state'] == 'incomplete']
    if missing:
        print('sans variante complète :', ', '.join(missing))
    if not args.no_catalogue and not args.only and not args.dry_run:
        build_catalogue(out, Path(args.index), report, Path(args.catalogue))


if __name__ == '__main__':
    sys.exit(main())
