# Coureurs et vélos du style Réel (système V3)

Le style **Réel** (`?style=real`, style par défaut) n'utilise plus les coureurs MPFB : il fait tourner le
système **V3** (corps et animations Zwift, même code que le style Bêta) avec ses propres assets, livrés en
public. Ce document décrit l'état réel, pas le plan initial.

## Décisions

- **Coureurs** : corps Zwift d'origine, homme et femme, sans refonte — les proportions et le visage sont
  ceux du modèle, pour que la tenue et le casque tombent juste. Les **trois corpulences** que Zwift propose
  sont livrées (`standard`, `mince`, `fort`) : le corps suit l'IMC du joueur, comme en Bêta. La coureuse
  n'a pas de variante « fort », `resolvedBody` la ramène au standard.
- **Vélos** : modèles V3 de vraies marques (Canyon Aeroad, Speedmax CFR, Inflite, Lux), mais **débrandés**
  et marqués `LIMOGES By Robert` : une seule identité d'équipe sur les quatre familles.
- **Distribution** : les assets du style Réel sont publics, dans `apps/client/public/models/avatar/v3/`.
  Le vestiaire complet et le catalogue V3 restent verrouillés au style Bêta (`/__v3/` + code d'accès).
- **Licence** : exports d'étude des assets Zwift (propriétaires), voir `ASSETS_LICENSES.md`. La marque
  « Limoges By Robert » est une création du jeu.

## Comment c'est branché

- `engine/style.ts` : `REAL_V3` (`GRAPHIC_STYLE === 'real'` et `?reelv3` ≠ `0`) et `V3_RIDERS`
  (`V3_STYLE || REAL_V3`). `?reelv3=0` revient aux coureurs MPFB d'avant.
- `v3/visuals.ts` : en Réel, `base` pointe sur `/models/avatar/v3/`, le catalogue V3 est vide, et
  `readV3Equipment` renvoie la tenue de base fixe (`withRealBaseKit`) au lieu du vestiaire.
- `V3Visual` enveloppe le `GltfRiderAvatar` : le corps et le vélo MPFB sont masqués, le corps Zwift et le
  vélo V3 sont affichés. L'animation vient des clips (`animation.ts`), plus d'IK.
- Tous les porteurs de coureur passent par le même chemin (peloton, fantômes, meneurs, cyclistes
  d'ambiance, autres joueurs) : `V3_RIDERS` remplace `V3_STYLE` partout.

## Tenue de base

Une seule texture porte le maillot **et** le cuissard (matériau `CyclistKIT`, groupe `g03`) : les couleurs
se séparent donc par luminance dans la texture, pas par pièce.

**Col fermé.** Le modèle V3 n'a pas de maillot fermé : le maillot court (groupe `3`) a un col en V, et l'on
voit dessous la pièce de gorge (groupe `31`, matériaux `FLESH`). Le col fermé est donc dessiné : la peau de
la gorge prend la couleur dominante du devant du maillot, et la bordure du V peinte dans la texture est
reprise à cette même couleur. La zone comblée est **mesurée** et non devinée —
`tools/blender/bikes/inspect_jersey.py` donne la gorge à 1,425 → 1,571 m de haut, **5,9 cm de demi-largeur
dès 1,46 m**, et le haut du maillot à 1,533 m (homme) / 1,527 m (femme). L'ancien V s'élargissait de 0 à
7 cm seulement entre 1,43 et 1,50 m : deux bandes de peau restaient visibles de chaque côté du col, et le
maillot paraissait ouvert même fermé. La zone (`COLLAR_V`) est maintenant un rectangle de 7,5 cm de
demi-largeur dès 1,40 m, arrêté au dernier rang du maillot mesuré — au-dessus, c'est le cou, qui doit
rester nu. Repli si la couleur du maillot n'est pas encore lisible : teinte du matériau, puis nouvelle
tentative après décodage de la texture.

| pièce | référence | état |
|---|---|---|
| maillot + cuissard | `9001` | texture du maillot jaune du Tour, recolorée : clair → jaune `#FDD800`, sombre → noir `#101014` |
| chaussettes | `9002` | blanches, semi-montantes (`sockHeight: 'mid'`, groupe 6) |
| chaussures | `1987` / `1965` | blanches, sans marque (textures retirées) |
| lunettes | `1937` | Poc Clarity Aspire |
| gants | `9000` | aucun, mains nues |
| casque | `helmet/<sexe>.glb` | coque blanche, berceau et sangles sombres |

**Coloris génériques.** Les pièces ne sont pas figées sur une couleur de Zwift : chaque accessoire
propose une palette unie, choisie au garage. Le mécanisme tient en une texture neutre par pièce —
blanc là où le maillot est clair, noir pour le cuissard et les logos — et une teinte appliquée par le
moteur sur `material.color` ; pour les pièces à modèle (chaussures), la teinte va sur le matériau du
modèle, copié pour le coureur puisque le modèle vient d'un cache partagé.

**Teinte réglable des vélos.** Les huit coloris de cadre (`V3_BIKE_COLORS`) portent `hue: 0`, ce qui
affiche le curseur « couleur principale » du garage : la peinture (matériau `PAINT`) est décalée d'une
fraction de tour de teinte par `paintColor` (`visuals.ts`), sur une copie du matériau. Faire glisser le
curseur **re-teinte le vélo en place** (`V3Visual.repaint`) au lieu de le recharger. Le gris, le blanc et
le noir sont presque neutres : le décalage ne les change qu'à la marge, comme en Bêta. En Bêta ce décalage
est fait par le plugin sur la texture (`?color=&hue=`) ; en Réel il n'y a plus de fichier par couleur.

| pièce | coloris |
|---|---|
| maillot `9001` | 11 : jaune (défaut), blanc, noir, rouge, bleu, vert, orange, rose, violet, gris, cyan |
| chaussettes `9002` | 8 : blanc (défaut), noir, jaune, rouge, bleu, vert, orange, rose |
| chaussures `1987` / `1965` | 9 : blanc (défaut), noir, rouge, bleu, jaune, vert, orange, rose, gris |
| lunettes `1937` | 1 : d'origine (les verres et la monture sont ceux du modèle) |

Le coloris suit aussi le col fermé : `collarColor` mesure la teinte dominante de la texture puis la
multiplie par la couleur du matériau, donc le col comblé prend le coloris choisi. C'est pour ça que la
texture du maillot peut rester neutre.

Le casque n'a **qu'un seul matériau** pour la coque et le berceau de maintien : la couleur est donc choisie
par la hauteur locale du sommet (`HELMET_SHELL_Y`), sinon le berceau, qui descend au niveau du cou, devient
une collerette blanche.

Le modèle a **deux maillots** : manches courtes et col en V (groupe 3), ou manches longues et col rond
(groupe 40). Le style Réel garde **les manches courtes**, et ce n'est pas un choix esthétique : les deux
pièces n'ont pas la même cartographie. Sur la pièce manches courtes, la région du bassin tombe sur la
zone sombre de la texture (le cuissard) ; sur la pièce manches longues, elle tombe sur la **zone claire**
du maillot — le cuissard devient donc jaune. Mesuré sur les sommets du bassin : 34 % de clair pour
l'une, 100 % pour l'autre. Le choix des manches n'est donc pas proposé en Réel.

Pour le col en V, l'ouverture est **dessinée** (`openableJersey` / `closableSkin`) : le modèle n'en a pas
de maillage. La fermeture monte jusqu'à la hauteur réelle du col, mesurée sur le maillot porté
(`jerseyCollarTop`, 1,533 m chez l'homme, 1,527 m chez la femme). Le corps « fort » n'a pas de groupe 40
du tout, et la coureuse non plus — son groupe 40 est le costume de dinosaure.

Le comblage prend « la couleur du maillot », c'est-à-dire la teinte dominante de la texture **multipliée
par la couleur du matériau** (`collarColor`). Ce test portait sur `instanceof MeshStandardMaterial`, or le
maillot porte un `MeshStandardNodeMaterial` : la multiplication était sautée. Invisible tant que la
texture du maillot était jaune, mais depuis qu'elle est neutre pour les coloris génériques, le col sortait
**blanc**. Le test porte maintenant sur la propriété `color`, pas sur la classe.

## Vélos

Quatre vélos d'équipe, un par famille, construits par `tools/blender/bikes/bike_team.py` depuis les modèles
V3 de la réserve Zwift : cadre repeint en gris uni, jantes et pneus débadgés. L'inscription `LIMOGES By
Robert` n'est posée que sur le **vélo de route de base**, seul cadre dont le tube oblique suive la corde
pédalier → couronne de fourche (68 cm de cadre relevés). Sur le CLM (26 cm), le gravel (rien) et le VTT
(14 cm), le tube s'en écarte et le texte pendait dans le vide : ces trois cadres restent débrandés, sans
inscription (`--no-mark`), plutôt que de porter un marquage flottant.

Les deux faces du tube portent la même inscription, couchée le long du tube et lisible dans le même sens de
chaque côté (repère de plaque construit colonne par colonne, demi-tour autour de la hauteur pour la face
opposée) : 0,3775 × 0,0414 m sur chaque face, mesuré par `tools/blender/bikes/inspect_marks.py`.

**Centrage.** L'inscription était centrée sur la corde pédalier → couronne de fourche : le milieu de cette
corde tombe 8 cm trop haut sur le tube, qui s'arrête au **bas du tube de direction** et non à la couronne
(mesure sur le vélo de base : corde jusqu'à z 0,782 à x 0,383 ; tube réel de (0 ; 0,268) à (0,262 ; 0,620),
milieu 0,131 / 0,444, inclinaison 53,3° conservée). L'inscription est donc centrée sur le milieu du tube
mesuré, et son dégagement se juge sur la médiane des points (un bossage isolé près du tube de direction
écartait sinon toute la plaque d'un centimètre : elle flottait d'un côté et pas de l'autre). Résultat
mesuré : 0 et 1 points de contrôle sur 27 hors du cadre, 2,8 mm de dégagement médian sur les deux faces.

| famille | fichier | modèle d'origine |
|---|---|---|
| route | `bike/base.glb` | Canyon Aeroad 2024 |
| CLM | `bike/base-tt.glb` | Canyon Speedmax CFR 2026 |
| gravel | `bike/base-gravel.glb` | Canyon Inflite 2019 |
| VTT | `bike/base-mtb.glb` | Scott Spark MTB 2022 |

**Le reste du catalogue Zwift est livré aussi.** Cent cinquante-quatre modèles supplémentaires (tout le
catalogue Zwift sauf les vélos de la marque Zwift — `zwiftcarbon`, `zwiftaero`… modèles fictifs du jeu
d'origine) sont importés par `tools/import_v3_bikes.ps1` : **158 vélos** au total dans `catalogue.json`, avec
les noms, marques, types, poids et traînée de l'étude Zwift (`<étude>/v3/velos/index.json`). Pour
chaque famille, une seule variante **complète** est retenue (certaines variantes sont des cadres seuls, sans
cintre ni pédalier). Les textures sont réduites à 512 px et passées en WebP, la géométrie quantifiée et
compressée en meshopt : 6,2 Mo par vélo deviennent 1,2 Mo, et les 148 vélos importés pèsent 174 Mo au lieu de
700 Mo. Comme `SHIPPED_V3_BIKES` ne peut plus être une liste écrite à la main, le garde-fou de
`withRealBaseKit` s'appuie sur le catalogue chargé.

**Couleur des éléments du vélo.** Le jeu teinte le matériau nommé exactement `PAINT` : sur le gravel et le
VTT ce matériau s'appelait `carbone|Canyon…` et `carbone|ScottSparkMTB2022_D`, donc ces deux familles ne
changeaient jamais de coloris. `bike_team.py` le renomme `PAINT` (les décalques texturés du gravel deviennent
`PAINT_decal`, peints comme le cadre) et, **avant** d'aplatir la peinture, il copie la matière d'origine de
tout ce qui ne doit pas suivre le coloris : `selle|origine` pour la selle et la tige de selle, `pieces|origine`
pour la fourche, la couronne, le pivot, la potence et le cintre — sur le VTT, Zwift donne un seul matériau à
tout le vélo : sans cette copie, la fourche et le cintre sortaient blancs, de la couleur du cadre — et
`pieces|origine` aussi pour l'amortisseur et les biellettes, seuls îlots compacts de l'intérieur du triangle.
Seuls les tubes du cadre restent peints ; les jantes, pneus (noirs unis), pédalier et transmission gardent
leur texture, marques comprises.

**Cintre du VTT.** Le Canyon Lux du catalogue Zwift n'a pas de cintre : sa zone de cintre ne contient que
deux fils de 45 cm (108 faces, 34,8 cm², contre 662 cm² sur la route), d'où un VTT sans guidon et un compteur
posé sur le vide. Le VTT de base est donc bâti sur le **Scott Spark MTB 2022**, un autre modèle du même
catalogue Zwift : cintre plat de 84 cm avec poignées, leviers de frein et gaines, fourche suspendue à plongeurs
dorés, tige de selle télescopique et dérailleur arrière — toutes ces pièces gardant leur matière d'origine.

**Poste de pilotage du chrono.** Sur le Canyon Speedmax CFR, la base bar, les prolongateurs, les repose-bras et
la potence sont dans le **même matériau que le cadre** (`PAINT`) : repeints avec lui, ils sortaient blancs, et
le vélo de chrono livré n'avait aucun carbone — un vélo de chrono tout blanc. `--cockpit-carbon 0,79` met en
carbone noir uni tout ce qui est au-dessus du pivot (12 315 faces) et laisse la fourche peinte avec le cadre.
Les vélos de route et de gravel, eux, sont reconstruits avec `--no-pieces` : leur fourche reste de la couleur
du cadre, comme sur un vélo d'équipe.

`REAL_V3_BIKES` associe chaque type de vélo du jeu à son fichier, et `defaultBike` vaut le vélo de base en
Réel — sans quoi les coureurs IA et les fantômes demandaient encore `canyonaeroad2024`, le Canyon marqué.

Le casque, lui, ne change pas avec la corpulence : `helmet/<id>.glb` existe pour chaque corps livré, ce
sont les mêmes fichiers (le casque s'adapte à la tête du modèle, pas à la silhouette).

Les quatre portent le **compteur du vélo réel** (`computer` + `computer_screen`, extraits du maillage
`cockpit` par `tools/blender/bikes/add_computer.py`) posé sur le plat du cintre, sans support. Son écran est
alimenté par `V3Visual.setComputer`, appelé depuis `main.ts` : canevas `ComputerScreen`, UV projetés à plat,
matériau copié par vélo pour que le compteur du joueur ne s'affiche pas sur celui des autres coureurs.

## Garage du style Réel

Le garage V3 s'ouvre aussi en Réel (`v3Picker: V3_RIDERS` dans `main.ts`, panneau de `v3/garage.ts`
créé par `ui/atelier.ts`) et ne propose **que nos objets** : le catalogue livré en public
(`catalogue.json`) contient les quatre vélos d'équipe et rien d'autre, et la tenue
(`base-gear.json`) est réduite aux six pièces réellement portées ou choisissables — maillot `9001`,
chaussettes `9002`, chaussures `1987` et `1965`, lunettes `1937`, gants `9000`.

Le **personnage** est branché sur ce que le corps contient déjà, sans livrer un seul fichier :

| emplacement | ce que le garage propose |
|---|---|
| silhouette | homme / femme |
| corps | standard / mince / fort, ou « revenir à l'IMC » des Mensurations |
| tête | trois teints de peau (`HEAD_TYPE`, groupes 1, 32, 36) — ce sont les trois jeux de matériaux du corps |
| barbe | huit choix : sans barbe, puis les sept barbes intégrées au visage (groupes 24 à 30) |
| casque | le casque du modèle par défaut, retiré par la pièce « sans casque » |

Les cheveux resteraient à part : ce sont des modèles séparés (planche de textures comprise), non livrés
— le casque les masque de toute façon.

Ont été retirées du garage les pièces d'origine Zwift qu'il affichait sans qu'on les porte : le maillot
du Tour `452`, les chaussettes noires `2037`, les têtes et cheveux `1700`/`1712`/`1679`/`1693` et la barbe
`1670`. Leurs fichiers sont supprimés aussi (6,3 Mo de tenue, 3,3 Mo de planches de cheveux), ce qui laisse
112 Mo d'assets. Le catalogue Zwift complet reste celui du style Bêta.

La tenue enregistrée est relue en Réel : les choix faits au garage sont conservés d'une session à l'autre,
et tout ce qui n'est pas livré en public est écarté (`withRealBaseKit`, `wornItems`).

## Équipes pro

Six équipes pro sont livrées avec **leur maillot et le vélo de leur marque**, choisis sur deux critères
vérifiés et non supposés : le maillot doit avoir une zone de cuissard sombre sur sa texture (sinon les
cuisses prennent la couleur du maillot — 218 des 300 maillots d'équipes du catalogue passent ce test), et
l'appariement équipe/vélo suit le sponsor réel de l'équipe.

| équipe | maillot | vélo |
|---|---|---|
| Sky | `gear/17` | Pinarello Dogma F12 |
| UAE Team Emirates | `gear/171` | Colnago V3RS |
| Bora-Hansgrohe | `gear/245` | Specialized Tarmac Pro |
| Lotto-Soudal | `gear/175` | Ridley Helium |
| Dimension Data | `gear/89` | Cervélo R5 |
| Team Sunweb | `gear/100` | Giant TCR Advanced SL |

**Attention aux variantes « cadre seul ».** Le catalogue Zwift contient, pour un même vélo, des variantes
incomplètes : le Colnago V3RS existe en huit fichiers dont trois n'ont **ni cintre, ni potence, ni haut de
tube de direction, ni pédalier** (largeur maximale du maillage 0,206 m contre 0,433 m pour une variante
complète) — c'est celle-là qui avait été livrée, et le vélo du mur n'avait pas de guidon. Les dix vélos
livrés sont désormais contrôlés par `tools/blender/bikes/check_cockpits.py` (largeur à hauteur de guidon) et
par le test `reelAssets.test.ts` « livre un cintre sur chaque vélo », qui lit la largeur des maillages dans
les bornes des accesseurs POSITION du GLB.

Cinq **maillots distinctifs** sont livrés de la même façon : jaune (général), vert (points), à pois
(montagne), blanc (meilleur jeune) et champion du monde (arc-en-ciel). Comme les maillots d'équipes, ils
gardent leurs couleurs d'origine et ont tous une zone de cuissard sombre (73 à 100 %). Effet de bord utile :
`LEADER_V3_JERSEY` (`v3Crowd.ts`) désigne 453 (jaune), 450 (vert) et 451 (pois) pour les leaders du Tour —
ces maillots étaient silencieusement ignorés faute d'être livrés, ils s'affichent maintenant en course.

Un maillot d'équipe garde ses propres couleurs : il n'a **qu'une finition**, sans coloris génériques —
contrairement au maillot uni `9001` dont la texture est neutre et la teinte appliquée par le matériau.
Les vélos sont les modèles d'origine, marque comprise, sans débadgeage : ils sont déclarés dans
`TEAM_V3_BIKES` pour que le style Réel ne les ramène pas au vélo de base.

Coût : 40 Mo pour les équipes (16 Mo de textures, 24 Mo de vélos) et 13 Mo pour les cinq maillots
distinctifs, soit 165,5 Mo d'assets V3 au total.

## Vérification

- `pnpm typecheck`, et `vitest run apps/client/test` (145 fichiers, 1 165 tests).
- `out/check_mark2.cjs` et `out/check_computer.cjs` contrôlent les vélos exportés (marquage sur le tube,
  dimensions et position du compteur).
- En dev : `?reelv3=0` pour comparer avec l'ancien système MPFB, `?objectif=0` pour couper le halo de
  soleil, `?perf=1` pour les mesures GPU.

## Encore ouvert

- **La couleur du cou.** Mesures : la texture du maillot au col est du jaune pur (253,216,0, aucun pixel
  clair) ; la gorge (`g31`) est une peau claire (215,147,120) ; le cou (`g18`) est sombre (60,34,31). Les
  deux se chevauchent entre 1,527 et 1,55 m, donc au-dessus du col on voit un îlot de peau claire cerné de
  cou sombre. Fermer le col jusqu'au haut de la gorge a été essayé puis écarté : 58 sommets du visage
  tombent dans la zone, le dessous du menton deviendrait jaune. Reste à trancher entre laisser ces deux
  teintes (un cou à l'ombre sous la mâchoire est normal) ou repeindre la bande apparente avec la teinte du
  cou pour n'en faire qu'une.
- Le commit : les assets du style Réel représentent **121 Mo** non suivis (dont 88 Mo de corps : cinq
  fichiers, un par corpulence et par sexe), à décider entre Git, LFS et artefact de release.
