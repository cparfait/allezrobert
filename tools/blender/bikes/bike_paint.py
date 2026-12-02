"""Peinture des vélos Allez Robert : applique une teinte unie ou une texture au cadre d'un vélo GLB.

Créé pour les vélos du style Réel (modèles V3 livrés dans apps/client/public/models/avatar/v3/bike/),
utilisable sur n'importe quel GLB de vélo du dépôt.

Usage :
  blender -b --factory-startup --python bike_paint.py -- \
      --bike <source.glb> --out <sortie.glb> [options]

Options :
  --bike <glb>        modèle de vélo source (OBLIGATOIRE)
  --out <glb>         fichier de sortie (OBLIGATOIRE ; par défaut <bike>-peint.glb)
  --material <nom>    matériau du cadre à repeindre (défaut : PAINT)
  --color <#RRGGBB>   teinte unie (ex. #c8ccd2)
  --texture <image>   image de texture appliquée en couleur de base (mappée sur les UV du cadre)
  --keep-normal       garder la texture de normales d'origine
  --inspect           liste les matériaux du vélo, puis quitte (rien n'est écrit)
  --list-textures     liste les images (textures) du vélo, puis quitte

Notes :
  - `--color` retire les textures de couleur du matériau ciblé (logos et motifs compris) et pose une
    teinte unie. C'est ainsi qu'est fait le vélo de base « Limoges By Robert ».
  - `--texture` applique une image sur les UV du cadre : l'image doit idéalement avoir été dessinée
    pour ce cadre (skin / livery). Une photo quelconque se répartira mal.
  - Les autres matériaux (carbone, métal, roues) ne sont pas touchés : on ne repeint que le cadre.
"""
import argparse
import sys
import bpy


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument('--bike', required=True)
    ap.add_argument('--out', default=None)
    ap.add_argument('--material', default='PAINT')
    ap.add_argument('--color', default=None)
    ap.add_argument('--texture', default=None)
    ap.add_argument('--keep-normal', action='store_true')
    ap.add_argument('--inspect', action='store_true')
    ap.add_argument('--list-textures', action='store_true')
    return ap.parse_args(argv)


def target_material(name):
    """Matériau par nom exact, sinon par préfixe (ex. « carbone » trouve « carbone|Adidas… »)."""
    base = name.split('.')[0]
    exact = next((m for m in bpy.data.materials if m.name.split('.')[0] == base), None)
    if exact:
        return exact
    return next((m for m in bpy.data.materials if m.name.split('.')[0].startswith(base)), None)


def bsdf_of(mat):
    return next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)


def color_from_hex(value):
    h = value.lstrip('#')
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    # conversion sRGB -> linéaire (Blender attend du linéaire)
    def lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), 1.0)


def main():
    args = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args.bike)

    if args.inspect or args.list_textures:
        if args.list_textures:
            for img in bpy.data.images:
                print(f'image  {img.name}  {img.size[0]}x{img.size[1]}')
        else:
            for m in bpy.data.materials:
                has_tex = False
                if m.use_nodes:
                    has_tex = any(n.type == 'TEX_IMAGE' for n in m.node_tree.nodes)
                print(f'materiau  {m.name}  texture={has_tex}')
        return

    out = args.out or (args.bike.rsplit('.', 1)[0] + '-peint.glb')
    if not args.color and not args.texture:
        print('ERREUR : indique --color et/ou --texture (ou --inspect).')
        return

    mat = target_material(args.material)
    if not mat:
        print(f'ERREUR : matériau « {args.material} » introuvable.')
        for m in bpy.data.materials:
            print('  -', m.name)
        return
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = bsdf_of(mat)

    if args.color:
        # Retirer les textures de couleur du cadre (logos, motifs)
        for n in list(nt.nodes):
            if n.type == 'TEX_IMAGE':
                # garder la normale si demandé
                linked_to_normal = any(l.to_socket.name in ('Normal',) for l in n.outputs[0].links)
                if args.keep_normal and linked_to_normal:
                    continue
                nt.nodes.remove(n)
        if bsdf:
            bsdf.inputs['Base Color'].default_value = color_from_hex(args.color)
        print(f'teinte {args.color} appliquée à {mat.name}')

    if args.texture:
        img = bpy.data.images.load(args.texture)
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = img
        tex.location = (-600, 0)
        if bsdf:
            nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        print(f'texture {args.texture} appliquée à {mat.name}')

    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=False, export_yup=True)
    print('exporté :', out)


main()
