# Le Val des Lanternes — monde du mode Poly

> Monde imaginaire du mode Poly, alpin : une grande vallée glaciaire qui descend d'un glacier, à l'est, jusqu'au Lac de
> Verre, à l'ouest ; deux vallées parallèles de part et d'autre, séparées d'elle par de hautes chaînes ; un col bordé
> de lanternes, une station sur le versant sud, des villages de crépi et de pierre au fond des vallées, des chalets en
> altitude, des vignes sur les coteaux du lac. Inspiré des grandes vallées des Alpes, sans aucun lieu réel reproduit.
> Il est produit par `tools/val-des-lanternes`, copie adaptée du générateur du Grand Nord (`tools/grand-nord`, qui
> n'est pas modifié), au même format que les mondes réels : le moteur l'affiche tel quel.
>
> Refonte du 02/12/2026 : l'ancien Val (3,5 × 3 km, trois parcours, générateur `tools/val-des-lanternes/build.ts`)
> est remplacé par un monde à l'échelle des autres. Ses lieux sont gardés : Saint-Avel, le Col des Lanternes, le Lac de
> Verre, le Vélodrome de la Verrière et les lanternes.

## Repère et taille

- Même emprise que les autres mondes Poly : x de −19 000 à 19 000 m, z de −13 000 à 13 000 m, tuiles de 1 km
  (988 tuiles). Le « niveau de la mer » (0 m) est celui du Lac de Verre.
- Repère Lambert-93 fictif en Méditerranée (`originL93` 1 330 000 / 5 500 000) : ne recouvre ni une zone réelle ni un
  autre monde Poly.
- Le lac occupe l'ouest du pays (secteur de ±0,8 rad autour de l'ouest, rayon ≈ 11,8 km) ; ailleurs la terre déborde
  du cadre (pas de côte au nord, à l'est ni au sud : des chaînes frontières plus hautes vers les bords).

## Géographie

| Lieu | Où | Caractère |
| --- | --- | --- |
| **Lac de Verre** | ouest | grand lac ; Île aux Lanternes au large de Port-Verrier |
| **Port-Verrier** | fond du lac | ville du bord du lac : quai, promenade en bois, débarcadère, grands hôtels, port, plage |
| **Saint-Avel** | vallée principale, près du lac | bourg de départ, place, critérium, guirlandes de lanternes |
| **Vélodrome de la Verrière** | entre Saint-Avel et le lac | piste de bois de 250 m (dévers 12° à 42°), tribune, échauffement |
| **Circuit des Lanternes** | fond de vallée, à l'est de Saint-Avel | boucle plate de 3,6 km, tribunes |
| **Ormeval, Les Lanternes, Valcombe** | vallée principale | villages ; Les Lanternes au pied du col |
| **Pont-du-Glacier** | tête de la vallée | hameau au pied du glacier ; route du refuge en lacets |
| **Glacier des Lanternes** | est | névés (≈ 2 150 m) et langue du glacier jusqu'au front, au-dessus de Pont-du-Glacier |
| **Col des Lanternes** | chaîne du nord (≈ 770 m) | entre le Pic des Lanternes et le Mont Verrier ; lacets des deux versants, vallons réguliers |
| **Val de la Sorne** | nord | Port-Sorne (port), Sorne-Dessus (pied nord du col), Le Haut-Sorne |
| **Val Clair** | sud | Port-Clair (port), Clairval ; col de Clairval (pas bas) vers Ormeval |
| **Pralune** | versant sud (≈ 660 m) | station : route en lacets depuis Clairval, télécabine, bike park, Lac Bleu |
| **Lacs de montagne** | | Lac des Lanternes, Lac Bleu, Lac du Verrier, Lac Noir, Lac de la Dent, Étang du Moulin |

Relief (`design.ts`) : rivage du lac en coordonnées polaires (fond régulier devant Port-Verrier, grèves basses devant
les trois ports, rives rocheuses ailleurs) ; montagnes partout (bruit en crêtes, ≈ 1 000 à 1 500 m, plus hautes vers
les bords du pays) ; vallées dessinées (`VALLEYS`, fond à pente régulière, versants sur 4,2 demi-largeurs) ;
vallons réguliers des deux versants du col ; névés (`CAP`) et langue du glacier (`GLACIER`) ; rivières (La Lanterne,
La Sorne, Le Clairet) qui finissent dans le lac ; plates-formes du Circuit, du vélodrome et des villes.
Occupation du sol (`land.ts`, tirée du Pays de Robert) : feuillus au fond des vallées, épicéas et mélèzes jusqu'à
≈ 1 500 m, alpages au-dessus, roche sur les crêtes et les parois, vignes sur les coteaux du lac exposés au sud,
vergers et prés au fond des vallées.
Bâtiments (`settle.ts`) : crépis clairs et pierre au fond des vallées, chalets de bois sombre en altitude (au-dessus de
≈ 380 m pour une ville, 450 m pour une maison isolée), villas claires au bord du lac, églises de pierre à flèche.

## Réseau et parcours

- Routes : route du Val (du lac au glacier), routes des rives (dessinées à 260 m de l'eau), val de la Sorne, Val Clair,
  col de Clairval ; routes de montagne dessinées en lacets (`climb.ts`) : Col des Lanternes (deux versants), route de
  Pralune, route du Refuge ; voies vertes du Lac et de la Lanterne, piste du Circuit, promenade de Port-Verrier ; anneau
  de bois du vélodrome ; chemins gravel et sentiers VTT des fonds de vallée (les versants sont trop raides).
- Un parcours n'est publié que s'il passe les contrôles (`routeFlaw`, mêmes règles que `verify.ts`).

| Genre | Parcours |
| --- | --- |
| Découverte (en tête) | `decouverte-du-val` |
| Classiques | `classique-des-lanternes` (route : du lac à Port-Sorne par le col), `classique-gravel-du-val` |
| Contre-la-montre | `chrono-de-la-rive`, `chrono-du-val` |
| Nuit (départ à 23 h) | `lanternes-de-nuit` : des Lanternes au col, entre les lanternes |
| Montées | `col-des-lanternes`, `col-des-lanternes-par-la-sorne`, `montee-de-pralune`, `montee-du-glacier`, `grand-tour-du-col` |
| Circuit, piste, critérium | `anneau`, `velodrome-de-la-verriere`, `criterium-de-saint-avel` |
| Vallées et lac | `col-de-clairval`, `haute-vallee`, `route-de-la-sorne`, `val-clair`, `rives-du-lac`, `tour-du-val`, `boucle-des-trois-vallees`, `boucle-de-saint-avel` |
| Pistes et voies vertes | `promenade-de-port-verrier`, `piste-du-circuit`, `voie-verte-du-lac`, `voie-verte-de-la-lanterne` |
| Gravel | `gravel-des-vignes`, `gravel-des-vergers`, `chemin-de-la-sorne`, `chemin-du-val-clair`, `chemin-du-glacier`, `cyclo-cross-des-lanternes` |
| VTT | `vtt-de-la-sorne`, `descente-des-lanternes`, `vtt-des-melezes`, `vtt-des-moraines`, `vtt-de-la-dent`, `bike-park-de-pralune` |

## Générer

```
cd apps/server
ISLAND_OUT='D:/zzCACHE_ALLEZROBERT/zones-travail/val-des-lanternes' ISLAND_THREADS=8 pnpm exec tsx ../../tools/val-des-lanternes/src/build.ts
ISLAND_PLAN=1 …                                    # tracé seul (≈ 1 min)
pnpm exec tsx ../../tools/val-des-lanternes/src/preview.ts --px 60 --out apercu.png   # aperçu du relief seul
pnpm exec tsx ../../tools/val-des-lanternes/src/alt.ts                                # altitudes des villes, du col, des sommets
pnpm exec tsx ../../tools/val-des-lanternes/src/dbgcol.ts col-nord                    # profil d'une route dessinée
pnpm exec tsx ../../tools/val-des-lanternes/src/map.ts --dir <monde> --px 25 --out carte.png
pnpm exec tsx ../../tools/val-des-lanternes/src/map.ts --dir <monde> --px 40 --style flat --out vignette.png
```

`ISLAND_OUT` est obligatoire pour un essai : sans lui, le générateur écrit dans
`apps/client/public/worlds/val-des-lanternes`, met à jour le catalogue partagé et refait la carte et la vignette. Les
tuiles (`tiles/`) ne sont pas versionnées ; `carte.png` et `vignette.png` le sont.

## Dans le jeu (mode Poly)

- Données du monde (titre, lieux de la carte, parcours en tête, lieux à découvrir, thème) :
  `apps/client/src/world/lands/val-des-lanternes.ts`. Vélodrome : `verriere.ts` et `verriereTrack.ts` (position et
  niveau du plancher, `VERRIERE_RING` et `VERRIERE_FLOOR`, relus par le générateur).
- Décor propre : guirlandes de lanternes de la Grand-Rue de Saint-Avel, lanternes le long des lacets du col (allumées
  la nuit), vélodrome de la Verrière.
