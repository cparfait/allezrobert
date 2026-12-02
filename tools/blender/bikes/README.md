# Peinture des vélos (bike_paint.py)

Outil Blender pour **changer la peinture du cadre** d'un vélo GLB : teinte unie (couleur) ou texture
(livery dessinée sur les UV du cadre). Utilisable sur les vélos du style Réel (modèles V3 livrés) ou
n'importe quel vélo du dépôt.

## Prérequis

Blender (4.2 ou plus récent), lancé en ligne de commande :

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup `
    --python tools\blender\bikes\bike_paint.py -- <args>
```

## Voir les matériaux et textures d'un vélo

```powershell
# Liste les matériaux (le cadre s'appelle « PAINT » sur les vélos V3)
blender -b --factory-startup --python tools/blender/bikes/bike_paint.py -- `
    --bike apps/client/public/models/avatar/v3/bike/canyonaeroad2024.glb --inspect

# Liste les images (textures) intégrées
blender -b --factory-startup --python tools/blender/bikes/bike_paint.py -- `
    --bike apps/client/public/models/avatar/v3/bike/canyonaeroad2024.glb --list-textures
```

## Appliquer une teinte unie (recoloration du cadre)

```powershell
# Cadre en gris clair, sans logos (comme le vélo de base « Limoges By Robert »)
blender -b --factory-startup --python tools/blender/bikes/bike_paint.py -- `
    --bike apps/client/public/models/avatar/v3/bike/canyonaeroad2024.glb `
    --out apps/client/public/models/avatar/v3/bike/mon-velo.glb --color "#c8ccd2"
```

Options utiles :

- `--material <nom>` : matériau du cadre à repeindre (défaut `PAINT`).
- `--keep-normal` : garder la texture de normales (détail du relief) en gardant la teinte unie.

## Appliquer une texture (livery / skin)

```powershell
blender -b --factory-startup --python tools/blender/bikes/bike_paint.py -- `
    --bike apps/client/public/models/avatar/v3/bike/base.glb `
    --out apps/client/public/models/avatar/v3/bike/base-livery.glb `
    --texture "D:\zzCACHE_ALLEZROBERT\zones-travail\moa-livery.png"
```

La texture est appliquée sur les **UV du cadre** : pour un rendu propre, l'image doit être dessinée
pour ce cadre (dépliage UV). Une image quelconque (photo de vélo) se répartira mal sur le cadre.

## Livrer le vélo dans le jeu

1. Copier le GLB produit dans `apps/client/public/models/avatar/v3/bike/<id>.glb`.
2. Dans `apps/client/src/v3/visuals.ts`, `REAL_V3_BIKES` associe un type de vélo (`road`, `tt`, `gravel`,
   `mtb`) à l'`<id>` du vélo (par défaut `road` = vélo de base).

## Faire un vélo d'équipe complet (bike_team.py)

`bike_team.py` fait en une passe ce que `bike_paint.py` fait à la main : débadger le cadre, les jantes et
les pneus, puis poser l'inscription d'équipe sur le tube oblique. C'est le script qui produit les quatre
vélos du style Réel.

```powershell
blender -b --factory-startup --python tools/blender/bikes/bike_team.py -- `
    --bike apps/client/public/models/avatar/v3/bike/base.glb `
    --out out/bikes/base-livery.glb --render out/bikes/apercu.png
```

Options : `--color "#d1d4d9"` (peinture du cadre), `--mark "LIMOGES By Robert"`, `--text-size 0.045`,
`--no-mark`, `--render <png>`.

Rien n'est écrit en dur, ce qui permet de passer n'importe quelle famille :

- le **cadre** est le matériau qui couvre le plus de faces du maillage `Frame_LOD0` — il ne s'appelle
  `PAINT` que sur certains vélos (le VTT porte `carbone|ScottSparkMTB2022_D`), et les emplacements du
  cadre contiennent aussi la chaîne et le pédalier, qu'il ne faut pas repeindre en gris ;
- le **tube oblique** est pris entre le pédalier (nœud `Crank`) et la couronne de fourche (nœud `Fork`),
  l'inclinaison du texte suit l'axe obtenu (53° sur l'Aeroad, 41° sur le Speedmax, 44° sur l'Inflite,
  46° sur le Lux) ;
- le **placement latéral** est mesuré au lancer de rayon puis **vérifié point par point** : le script
  relance un rayon depuis l'extérieur vers chaque point du texte et s'écarte jusqu'à ce qu'aucun point ne
  soit enterré (dégagement minimal 2,8 mm). Sans cette boucle, un rayon unique sur l'axe laissait les
  extrémités du texte s'enfoncer dans un tube plus large que l'axe (vu sur le VTT).

Après export, `out/check_mark2.cjs <fichier.glb>` refait le contrôle depuis le GLB : orientation de la
plaque, emprise, et comparaison bande par bande avec la surface du cadre.

Deux défauts trouvés sur les vélos livrés, corrigés puis vérifiés avec
`tools/blender/bikes/inspect_marks.py` (qui mesure, pour chaque face, l'orientation de la plaque et la
part réellement posée sur le cadre) :

- **la face +Y était couchée en travers du tube** : le demi-tour était fait autour de l'axe vertical
  (`spin` sur l'euler Z) au lieu de la hauteur du texte. La plaque mesurait 0,370 m en travers pour
  0,129 m le long du tube, et **27 points sur 27 n'avaient aucun cadre derrière** — le texte flottait à
  côté du cadre. Le repère de la plaque est maintenant construit colonne par colonne (longueur du texte,
  hauteur, normale) et la face +Y reprend le même repère tourné d'un demi-tour **autour de la hauteur** :
  les deux faces mesurent 0,3775 × 0,0414 m, couchées le long du tube, et se lisent dans le même sens ;
- **l'inscription dépassait du cadre** : elle était posée sur la corde pédalier (`Crank`) → couronne de
  fourche (`Fork`), qui ne suit le tube oblique que sur un cadre de route. Le script relève maintenant,
  à trois hauteurs de texte, les abscisses de cette corde qui portent vraiment du cadre et garde la plus
  longue plage continue : le texte s'y centre et s'y ajuste.

Le marquage n'est posé que sur le **vélo de route de base** (`bike/base.glb`). Sur les trois autres
familles, la corde pédalier-couronne s'écarte trop du tube pour que l'inscription tienne dessus (26 cm de
cadre sur le CLM, 14 cm sur le VTT, rien sur le gravel) : elles restent débrandées, sans inscription,
plutôt que de porter un texte dans le vide (`--no-mark`).

## Couleur des éléments du vélo (bike_team.py)

Le jeu teinte le matériau **exactement nommé `PAINT`** (`apps/client/src/v3/visuals.ts`, `loadBike`). Sur
certaines familles, Zwift donne **un seul matériau à tout le vélo** : le VTT s'appelle
`carbone|ScottSparkMTB2022_D` et couvre le cadre **et** une partie de la fourche. Renommer ce matériau en
`PAINT` repeignait donc tout ce qu'il touche : le VTT livré sortait avec une fourche et un cintre de la
couleur du cadre (mesuré : `tools/blender/bikes/inspect_zone_color.py` donnait 0,82 de couleur unie sur le
cintre et la fourche).

`bike_team.py` fait trois copies du matériau d'origine **avant** d'aplatir la peinture :

- `selle|origine` pour la **selle et la tige de selle** (textures gardées, zone haute et arrière du cadre) ;
- `pieces|origine` pour les **autres objets** qui partagent le matériau du cadre — fourche, couronne,
  pivot, potence, cintre (le VTT garde ainsi sa fourche et son cintre noirs, texture d'origine comprise) ;
- `pieces|origine` aussi pour les **pièces compactes à l'intérieur du triangle avant** : amortisseur,
  biellettes, pivots. Ce sont les seuls îlots de géométrie dont toutes les dimensions font moins de 16 cm
  et dont le centre tombe dans `x 0,05 → 0,38` / `z 0,60 → 0,92` ; les tubes mesurent au moins 30 cm et le
  tube de direction, compact lui aussi, est en avant (x > 0,38), donc il reste peint.

Seul le cadre reste donc teintable, et les pièces qui ne doivent pas suivre le coloris gardent leur matière
(et leurs marques — c'est voulu : « c'est mieux, plus réaliste »).

### Les deux options qui règlent les cas particuliers

- **`--no-pieces`** : pas de copie du matériau du cadre pour les autres objets. La fourche et le cintre
  suivent alors le coloris du cadre — c'est ce qu'on veut sur un vélo d'équipe de route ou de gravel, où la
  fourche est peinte à la couleur du cadre. C'est l'option des vélos `base` et `base-gravel`.
- **`--cockpit-carbon <z>`** : au-dessus de cette hauteur, les faces de la fourche passent en carbone noir uni
  (`carbone|cockpit`, 0,09), et en dessous la fourche est peinte avec le cadre. Sur le **chrono**, la base
  bar, les prolongateurs, les repose-bras et la potence sont dans le même matériau que le cadre : sans cette
  option ils sortaient **blancs** avec lui, et le vélo de chrono livré n'avait aucun carbone. Sur le Speedmax
  CFR la limite est à **0,79 m** (le haut du pivot et de la couronne est plus bas) : 12 315 faces passent en
  carbone.
- **`--inner-parts`** : la règle de l'amortisseur (îlots compacts du triangle avant, voir plus haut) n'est
  activée que pour le VTT. Sur un route ou un chrono, ces pièces sont des boîtes de rangement ou des
  supports : leur livrée d'origine restait blanche au milieu d'un cadre colorié.

Les matières `carbone|…` encore texturées (pédalier : Sram XX1, Shimano/Dura-Ace) et les jantes gardent
leur texture ; seuls les **pneus** passent en noir uni sans marque. Les quatre vélos de base perdent ainsi
0,7 à 2 Mo de textures sur le cadre.

## Contrôler un vélo livré sans le regarder

Cinq scripts mesurent ce qu'une capture d'écran ne dit pas. Tous prennent `--bike <fichier.glb>` :

| script | ce qu'il donne |
| --- | --- |
| `inspect_mats.py` | boîte englobante **par matériau**, et par zone (selle, cintre, potence, cadre) |
| `inspect_zone_color.py` | couleur **réellement rendue** par zone, échantillonnée dans la texture à l'UV de chaque face (0,05 = noir, 0,82 = blanc) |
| `inspect_islands.py` | les **îlots** soudés d'un objet (cadre, fourche) : emprise, taille, matériau — c'est ainsi qu'on retrouve l'amortisseur et les biellettes rangés dans le maillage du cadre |
| `inspect_silhouette.py` | emprise par tranche de 5 cm de haut : un cintre se voit comme une tranche large et haute |
| `inspect_textures.py` | couleur moyenne de chaque texture du modèle (dit si une livrée d'origine est sombre ou claire) |

```powershell
blender -b --factory-startup --python tools/blender/bikes/inspect_zone_color.py -- `
    --bike apps/client/public/models/avatar/v3/bike/base-mtb.glb
```

## Importer tout le catalogue Zwift (tools/import_v3_bikes.ps1)

Le style Réel livre **tout le catalogue de vélos Zwift sauf les vélos de la marque Zwift** (`zwiftcarbon`,
`zwiftaero`… modèles fictifs du jeu d'origine) : 154 modèles, plus les quatre vélos d'équipe bâtis plus haut,
soit 158 entrées dans `catalogue.json`.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/import_v3_bikes.ps1
# une seule famille, pour essayer :
powershell -NoProfile -ExecutionPolicy Bypass -File tools/import_v3_bikes.ps1 -Only alliedable2022
```

Le dossier d'étude contient 491 fichiers GLB pour 175 familles : chaque vélo existe en plusieurs variantes
(livrées d'équipe), et certaines sont incomplètes (le Colnago V3RS existe en huit fichiers dont trois « cadre
seul »). Le script choisit **une variante complète par famille** — cintre large, pédalier, cadre, fourche,
roues, trois niveaux de détail — puis :

1. `tools/import_v3_bikes.py` réduit les textures à 512 px et les ré-encode en **WebP** (`EXT_texture_webp`,
   déclaré sur chaque texture comme le lit three.js), et écrit `catalogue.json` à partir des fiches d'étude
   (`<étude>/v3/velos/index.json` : nom, marque, type, année, poids total, traînée) ;
2. `tools/blender/avatars/compress.mjs` quantifie la géométrie et la compresse (**meshopt**, `EXT_meshopt_
   compression`) : le chargeur V3 enregistre `MeshoptDecoder` pour cela.

Un vélo passe ainsi de 6,2 Mo à **1,2 Mo** (2,7 Mo sans la compression meshopt), et les 148 vélos importés
pèsent 174 Mo au total. Sans ces deux étapes, le même import pèserait plus de 700 Mo.

Contrôle après import, sur tout le dossier ou sur quelques fichiers :

```powershell
node tools/blender/check_bike_glb.mjs (Get-ChildItem apps/client/public/models/avatar/v3/bike -Filter *.glb).FullName
```

Il relit chaque GLB avec glTF-Transform (donc en décodant meshopt), vérifie que les textures se décodent
(WebP), que les niveaux de détail et les matériaux sont là et que la géométrie existe. **Un bloc binaire mal
recalculé ne se voit pas autrement** : la première version de `shrink_images` recalculait chaque `byteOffset`
après le remplissage d'alignement au lieu d'avant, et les 148 vélos livrés avaient des textures illisibles et
une géométrie lue à côté. Les tests du client ne lisent que le bloc JSON, ils ne pouvaient pas l'attraper.

## Le piège des variantes « cadre seul »

Le dossier des modèles Zwift contient, pour un même vélo, **plusieurs variantes** dont certaines sont
incomplètes. Le Colnago V3RS en a huit : trois n'ont ni cintre, ni potence, ni haut de tube de direction, ni
pédalier — la largeur maximale de leur maillage est de 0,206 m, contre 0,433 m pour une variante complète. La
variante incomplète avait été livrée : le vélo du mur apparaissait sans guidon (et le coureur, les mains dans
le vide).

`check_cockpits.py` tranche en une passe sur un dossier entier : pour chaque GLB il mesure le `|y|` maximal
au-dessus de `--min-z` (0,85 m par défaut) et signale les vélos qui n'ont pas de cintre.

```powershell
blender -b --factory-startup --python tools/blender/bikes/check_cockpits.py -- `
    --dir apps/client/public/models/avatar/v3/bike
blender -b --factory-startup --python tools/blender/bikes/check_cockpits.py -- `
    --dir out/v3/bike --pattern 'colnagov3rs2020-*.glb'
```

Le test `apps/client/test/reelAssets.test.ts` (« livre un cintre sur chaque vélo ») fait le même contrôle
sans Blender, à partir des bornes `min`/`max` des accesseurs POSITION : un vélo dont aucun maillage ne
dépasse 30 cm de large est un vélo sans poste de pilotage.

`inspect_objects.py` liste, une ligne par objet, le nom du maillage, les faces et l'emprise — c'est ce qui
montre d'un coup d'œil qu'un fichier n'a pas de `Crank` ni de `Handlebars`.

## Le coureur doit attraper le guidon (fit_cockpit.py)

Les mains du coureur V3 sont posées par les clips du garage, pas par le vélo : leur largeur est donc fixe —
**±0,20 m** sur la posture route (`cyclistSeatedHoods`) et **±0,35 m** sur la posture VTT
(`CyclistSeatedHoodsMountain`). Un cintre plat de 84 cm laissait donc les mains 8 cm à l'intérieur des
poignées, avec la barre et les leviers qui dépassaient de chaque côté : « le perso n'attrape pas le guidon ».

`fit_cockpit.py` comprime latéralement la partie « cintre » de la fourche (au-dessus de z 0,86 m et au-delà
de |y| 0,06 m : barre, poignées, leviers, gaines) pour que son extrémité tombe à la largeur des mains. Rien
d'autre ne bouge.

```powershell
blender -b --factory-startup --python tools/blender/bikes/fit_cockpit.py -- `
    --bike apps/client/public/models/avatar/v3/bike/base-mtb.glb `
    --out out/bikes/fit/base-mtb.glb --half-width 0.35
```

Appliqué aux cinq VTT livrés (base-mtb, scottsparkmtb2022, treksupercaliber2020, bromptonpline2025) : 84 cm
→ 70 cm, une largeur de VTT réaliste, poignées sous les mains. Pour un vélo importé, l'ordre est important :
**fit Blender → textures (import_v3_bikes.py) → compression meshopt**, sinon la compression refuse le fichier.

Trois vélos du catalogue Zwift sont **écartés** du catalogue pour cette raison : le Canyon Lux, le Scott Spark
2019 et le Specialized Epic n'ont pas de cintre du tout (deux fils de 23 cm de demi-largeur), le coureur y
roule les mains dans le vide.

Pour mesurer où tombent les mains d'une posture, sans Blender :

```powershell
node tools/blender/measure_hands.mjs CyclistSeatedHoodsMountain Male
# os_50   avant 0.509 | latéral -0.331 | haut 0.972   (repère du vélo : x avant, y latéral, z haut)
```


## Le VTT : un modèle qui a un cintre

Le VTT de base était bâti sur le **Canyon Lux Mountain Bike 2019** du catalogue Zwift, qui **n'a pas de
cintre** : sa zone de cintre ne contient que deux fils de 45 cm (`x 0,374 → 0,588`, `y ±0,225`,
`z 0,842 → 0,910`, 108 faces, 34,8 cm² contre 662 cm² sur un vélo de route). Le rendu montrait donc un VTT
sans guidon, avec le compteur posé sur le vide au-dessus du pivot. Une barre de route ajoutée par un script
(`add_bar.py`, supprimé depuis) ne faisait pas un VTT non plus.

Le VTT est désormais bâti sur le **Scott Spark MTB 2022** (`out/v3/bike/scottsparkmtb2022-0-*.glb`), du même
catalogue Zwift : cintre plat de 84 cm ramené à **70 cm** par `fit_cockpit.py` pour que les mains l'attrapent,
avec poignées, leviers de frein et gaines, fourche suspendue à plongeurs dorés, amortisseur intégré, tige de
selle télescopique, dérailleur arrière. Ces pièces gardent leur matière d'origine (donc noires), seul le cadre
prend le coloris.

Repère du compteur : le jeu repère l'écran du compteur par le nom de matière **exact** `computer_screen` ;
`add_computer.py` ramène désormais `computer` et `computer_screen` à ces noms après un second passage (il
produisait `computer.001`, et l'écran restait éteint). Sur le VTT, le compteur se pose sur le plat du cintre,
devant la potence (`z 0,954 → 0,99`).

## Poser le compteur du vélo réel sur un vélo V3 (add_computer.py)

Le compteur du cintre existe déjà dans les modèles du style Réel (`computer` + `computer_screen`,
dans le maillage `cockpit`). `add_computer.py` l'extrait et le pose sur le dessus du cintre d'un vélo
V3, écran vers le haut. C'est ce qui équipe `bike/base.glb`.

```powershell
blender -b --factory-startup --python tools/blender/bikes/add_computer.py -- `
    --bike apps/client/public/models/avatar/v3/bike/base.glb `
    --source apps/client/public/models/bikes/aero.glb `
    --out out/bikes/base-computer.glb
```

Le repère ne se devine pas : les deux vélos sont en mètres et en Y vers le haut, mais **l'avant du vélo
réel est +Z** (`axle_front` à z +0,59) et **celui du V3 est +X** (`FrontWheel` à x +0,577). Le passage de
l'un à l'autre est un quart de tour de **+90° autour de Z**.

Le **sens** se vérifie, il ne se devine pas non plus : à -90° le boîtier garde bien ses 10,7 cm dans l'axe
du vélo, donc les dimensions ne signalent rien, mais l'avant du compteur part vers la selle et l'écran se
lit la tête en bas. Le script suit un témoin — le sommet le plus en avant du modèle d'origine — et vérifie
qu'il finit sur le bord avant du boîtier ; il affiche `sens CORRECT` ou `sens INVERSÉ`.

Deux pièges rencontrés, notés ici pour la prochaine fois : l'importateur glTF met les objets en rotation
**quaternion**, donc `rotation_euler` est ignoré tant qu'on n'a pas remis `rotation_mode = 'XYZ'` ; et le
cintre du vélo V3 n'est pas dans le maillage `Frame` mais dans le noeud **`Fork`** (le cadre ne contient
que le tube de direction, large de 4,8 cm).

Deux poses, au choix :

- **par défaut, en porte-à-faux** comme le vélo réel, dont le compteur va de z 0,534 à 0,64 pour un cintre
  jusqu'à 0,67, soit 3 cm du bout. Le bord avant se place alors à `--inset` (3 cm) du point le plus avancé
  du cintre, et un bras de support (`ComputerMount`) relie le cintre au boîtier ;
- **`--no-mount`, posé sur le cintre** : rien n'est ajouté, et le **bord avant** du compteur vient au bout
  du plat central (`flat_front`). Centré sur le plat il paraît trop en arrière ; au-delà du plat le cintre
  du V3 n'existe plus. C'est la pose des quatre vélos livrés.

Le dessus du cintre **n'est pas plat**, et c'est ce qui rend la pose délicate : sur l'Aeroad le centre des
tubes monte à 0,881 sur la plage **x 0,44 → 0,52** seulement, avec un creux de 9 cm juste devant la
potence (x 0,40 → 0,44) et plus rien au centre au-delà de 0,52 (les tubes plongent vers les cocottes).

Conséquence : en porte-à-faux le compteur n'a **rien sous lui** (0 sommet du cintre dans son emprise), d'où
le bras ; posé sans support il doit tenir dans ces 8 cm, et il déborde donc de 1,3 cm de chaque côté, ce qui
est l'allure normale d'un compteur sur un cintre. Le script retient la plus longue plage **contiguë** au
niveau du dessus — une version précédente prenait la moyenne des tranches hautes, ce qui déclarait « plat »
le creux devant la potence et posait le compteur 3,3 cm au-dessus du vide.

Contrôle après export : `out/check_computer.cjs <fichier.glb>` donne les dimensions et la position du
compteur dans le repère du vélo (≈ 10,7 cm de long, 6 cm de large, 3,4 cm d'épaisseur, 3 mm au-dessus du
cintre, de x 0,409 à 0,515).

Le script est idempotent : relancé sur un vélo qui porte déjà un compteur, il le retire d'abord (sinon
Blender renomme les matériaux de la source en `.001` et la détection échoue). Le modèle du vélo réel de gravel n'a pas de compteur : `--source` doit alors pointer un autre
modèle (`aero.glb`, `madone.glb`, `tt.glb`).

Le marquage est posé sur les **deux côtés** du tube : la face +Y reçoit un demi-tour de plus autour de sa
normale (`spin`), sans quoi le texte se lirait à l'envers depuis l'autre côté. Chaque face est vérifiée
séparément au lancer de rayon.
## Notes

- Les autres matériaux du vélo (carbone, chaîne, cassette, roues) ne sont pas touchés : on ne repeint
  que le cadre.
- Pour remplacer **tout** le vélo par un modèle récupéré sur internet : vérifier l'échelle (mètres),
  l'axe Y vers le haut, l'avant vers +Z, et les ancres (`hand_L`, `hand_R`, `axle_front`, `axle_rear`)
  comme les vélos du jeu, puis l'utiliser directement comme `--bike`.
