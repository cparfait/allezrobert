# Sessions Codex

## Paris low-poly

- Chantier : reprise de la Tour Eiffel et intégration dans le Paris low-poly.
- Fichiers modifiés : `apps/client/src/world/buildings.ts`, `apps/client/src/world/parisEiffel.ts`, `apps/client/test/parisEiffel.test.ts`, une entrée dans `ASSETS_LICENSES.md`.
- État : tour et plateforme ouverte intégrées localement. Jardins et vues d’inspection vérifiés dans le prototype hors jeu. Aucun fichier réservé.

## Refonte des coureurs et vélos du mode réel

- Chantier : variantes aéro, chrono et gravel du mode Réel, casque route et taille du maillot féminin des avatars MPFB.
- État : intégré localement. Modèles exportés et vérifiés dans Blender. Fichiers libérés.

## Fenêtres et éclairage nocturne low-poly

- Chantier : adoucir les fenêtres et la lumière nocturne du jeu, avec teintes chaudes et froides.
- Fichiers réservés : apps/client/src/world/buildingsLowPoly.ts, apps/client/src/world/environment.ts, apps/client/src/world/world.ts.
- État : en cours.
- Extension aux deux modes : apps/client/src/world/buildings.ts et apps/client/src/world/windowLighting.ts, réservés pour la correction nocturne.
- Corrections appliquées dans les deux styles, typecheck et 7 tests ciblés OK. Aucune réservation restante. Essai sur les Champs-Élysées via un client local, sans modifier les données de zone.

## Style V3 local

- Chantier : troisième style du jeu, moteur de pose et ressources Zwift locales à la demande.
- Fichiers réservés : apps/client/src/v3/, apps/client/src/ui/atelier.ts (vélos exposés), apps/client/scripts/v3Assets.ts, tools/v3_assets.py et out/v3/.
- État : repris par la session Claude « Garage V3 » le 16/11 (voir .claude/SESSIONS.md).

## Essai local des modèles Zwift

- Chantier : comparaison en sortie de quatre vélos et quatre avatars du cache local.
- État : 19 postures dans le garage autonome après retrait des variantes BW. Fichiers libérés.

## Nom de la commune dans le HUD à Paris

- Chantier : détection de la commune de Paris par son contour officiel.
- Fichiers réservés : apps/client/src/game/place.ts, apps/client/src/world/parisBoundary.ts, apps/client/test/place.test.ts, appel de PlaceFinder dans apps/client/src/main.ts et une nouvelle ligne dans le tableau géographique d’ASSETS_LICENSES.md.
- État : en cours.
- Correctif intégré localement et vérifié par 19 tests. Fichiers libérés.

## Toits parisiens dans le jeu

- Chantier : pans et terrassons des toits de zinc ou d’ardoise de Paris à partir des empreintes du jeu.
- Fichiers réservés : apps/client/src/world/parisRoof.ts, apps/client/src/world/buildings.ts (choix et géométrie des toits dans addTile, état du monde), apps/client/test/parisRoof.test.ts.
- État : en cours.
- Correctif intégré localement. 31 tests ciblés, typecheck et contrôle des maillages sur neuf tuiles réussis. Fichiers libérés.

## Couverture de Paris et des villes

- Chantier : accès à Paris entier, extension des toits et verdures aux zones compatibles.
- Fichiers réservés : apps/client/src/world/composite.ts, buildings.ts (profil de toiture), parisRoof.ts, grassPlacement.ts, apps/client/src/ui/menu.ts (choix des zones), apps/client/test/composite.test.ts, parisRoof.test.ts et grassPlacement.test.ts.
- État : en cours.
- Extension : urbanRoof.ts (renommage de parisRoof.ts), apurVegetation.ts, fileWorld.ts, types.ts, splat.ts, tools/terrain/scripts/build-apur-cover.py, apps/client/public/geo/grand-paris-vegetation.bin.gz et une ligne dédiée dans ASSETS_LICENSES.md.
- Générateur livré dans tools/terrain/build-apur-cover.py. Paris entier, masque APUR et règles nationales vérifiés par 42 tests et une sortie au bois de Vincennes. Fichiers libérés.

## Modèles Tacx et Wahoo du garage

- Chantier : Tacx NEO 2T Smart et NEO 3M (99ac9204), Wahoo KICKR et KICKR CORE 2 (10abbee6).
- État : modèles et provenance commités, rendus vérifiés en réel et low poly. Fichiers libérés.

## Logos officiels de la tenue UAE V3

- Chantier : installer la texture UAE 2026 corrigée, après libération confirmée par l’utilisateur.
- État : article 9001 corrigé, texture servie et vérifiée sur le garage V3 (5233). Fichiers libérés.

## Épaisseur des carters Tacx du garage

- Chantier : affiner le carter des NEO 2T et NEO 3M à proximité de l’axe arrière, d’après la capture de l’utilisateur.
- État : carters affinés, seconde retouche du NEO 3M validée en réel et low poly. Modification locale. Fichier libéré.

## Publication V3

- Chantier : retirer les anciennes restrictions de la documentation sur la diffusion du style V3.
- Fichiers réservés : README.md, docs/ART_DIRECTION.md, ASSETS_LICENSES.md (introduction et paragraphe V3), .agents/skills/asset-provenance/SKILL.md, .claude/skills/asset-provenance/SKILL.md, tools/menu-loop/README.md, tools/v3_kits/uae2026/README.md.
- État : en cours.
- Documentation commitée dans 71c2cc8e. Fichiers libérés.

## Accès V3 par code

- Chantier : contrôler la saisie du code V3 et protéger le service de ressources.
- Fichiers réservés : apps/client/src/engine/style.ts, apps/client/src/engine/v3Access.ts, apps/client/scripts/v3Access.ts, apps/client/vite.config.ts.
- État : en cours. Aucun fichier modifié dans le dossier du garage V3.
- Protection du serveur local et du dialogue vérifiée en HTTP et dans Chromium, commit 773adc8d. Fichiers libérés. Service de ressources de production et installateurs à faire.

## V3 en production et installateurs

- Chantier : service de ressources V3 protégé, intégration web et Tauri, publication Windows et macOS.
- Fichiers réservés : sources V3 et appels V3 de main.ts (reprise autorisée par l’utilisateur), apps/client/scripts/v3Assets.ts, apps/client/src/engine/style.ts et v3Access.ts, apps/client/vite.config.ts, apps/desktop (pont V3 et versions), deploy (service, proxy et build web), .github/workflows/macos.yml.
- État : en cours. Builds applicatifs prévus dans un checkout isolé et sur le VPS. Aucune génération de données dans apps/client/public/worlds.
- Intégration commitée et poussée (95c6f333). Images web et service prêtes sur le VPS. EXE avec sa signature de mise à jour et DMG universel 0.1.28 construits et vérifiés, déposés dans le dossier privé de préparation. Archive V3 filtrée prête localement. Transfert en attente de confirmation après le refus automatique du transfert intégral. Aucun basculement du site effectué.
- Déployé sur le VPS. Archive filtrée transférée après autorisation explicite et vérifiée par SHA-256. Service V3 testé sur Linux et en HTTPS, avec et sans code. Installateurs Windows et macOS 0.1.28 publiés. Empreintes des téléchargements et mise à jour Windows vérifiées. Fichiers libérés.

## Catalogue V3 commun

- Chantier : pilotage administrateur des articles proposés sur le web et les applications.
- Fichiers réservés : apps/client/src/v3/catalogAdmin.ts, apps/client/scripts/v3Assets.ts, apps/server/src/http/admin-routes.ts et v3-catalogue.ts, apps/server/src/config.ts, apps/server/test/admin.test.ts, deploy/v3-server.mts et deploy/docker-compose.yml.
- État : en cours. Builds isolés, aucune génération dans les données de zones.
- Catalogue commun déployé dans 7fa5cb7a, accès et masquage vérifiés. Fichiers libérés.

## Démarrage 0.1.29 et accès V3

- Chantier : sessions V3 conservées entre redémarrages du service, reprise après expiration, lancement en plein écran et zone d’interface en pleine largeur.
- Fichiers réservés : deploy/v3-server.mts, apps/client/src/engine/display.ts et v3Access.ts, apps/client/src/platform/desktop.ts, apps/client/src/v3/visuals.ts (chargement), versions et configuration Tauri dans apps/desktop.
- État : en cours. Aucun build de zones.

## Sorties V3 hors ligne

- Chantier : télécharger et préparer le vélo, l’avatar et la tenue du joueur pour les zones installées.
- Fichiers réservés : apps/desktop/src-tauri/src/v3.rs et lib.rs, config et version desktop, apps/client/src/engine/style.ts et v3Access.ts, apps/client/src/v3/visuals.ts, apps/client/src/platform/desktopBoot.ts, apps/client/src/world/packs.ts et boot de main.ts.
- État : en cours. La version 0.1.29 n’est pas activée sur le site. Aucune génération de données de zones.
- Repris par Claude le 16/11 dans le worktree v3-release (non commité) : liste des fichiers d’une sortie (v3/offline.ts, v3RidePaths), copie disque tolérant les fichiers absents, démarrage en Réel sans réseau ni copie. Typecheck, cargo check et tests V3 OK. Publié dans la 0.1.30 (18270766) le 16/11 ; essai réel sans connexion encore à faire. Fichiers libérés.

## Accès au catalogue avec le compte administrateur

- Chantier : ouvrir les seules routes du catalogue V3 avec le compte administrateur connecté sur le web, conformément au choix de l’utilisateur.
- Fichiers réservés : apps/server/src/http/admin-routes.ts et apps/server/test/admin.test.ts.
- État : en cours. Redéploiement de l’API uniquement.

## Essai du bâti précalculé à Boulogne

- Chantier : comparaison CPU du maillage des bâtiments Bêta et de leur chargement depuis une archive locale.
- Fichiers produits : out/bench-bati-boulogne/ uniquement. Lecture des sources et tuiles actuelles. Aucun build de zones ni mesure GPU.
- État : terminé, quatre tuiles testées, résultats dans results.json. Fichiers libérés.
- Rectificatif utilisateur : style Bêta (V3) uniquement, y compris les questions précédentes.

## Branchement expérimental du bâti Bêta à Boulogne

- Chantier : serveur local d’essai Bêta exclusivement, boucle de 20 km, activation A/B. Les sources partagées sont lues et transformées uniquement par ce serveur d’essai.
- Fichiers réservés : out/bench-bati-boulogne/ uniquement. Port local 5268. Aucun build de zones.
- État : en cours. Un essai court du client peut occuper le GPU pendant la validation. Ne pas utiliser cette fenêtre pour des mesures de performance concurrentes.
- Validation terminée : six archives exportées puis rechargées dans Chromium Bêta. Mesure CPU de montage seulement. Serveur local conservé sur le port 5268. Fichiers libérés.

## Diagnostic du départ Bêta à Boulogne

- Chantier : mesure et comparaison du démarrage Bêta avec le serveur local 5268, essais Chromium susceptibles d’occuper le GPU. Fenêtre de mesure à éviter en parallèle.
- Fichiers réservés : out/bench-bati-boulogne/ uniquement. Aucun build de zones.
- État : en cours.
- Validation terminée : comparatifs Chromium WebGPU dans startup-0-0.json, startup-1-0.json et startup-1-1.json. Blocage maximal de construction passé de 22,7 s à 0,99 s avec batistart=1. Serveur local 5268 disponible. Mesures terminées, fichiers libérés.

## Publication du démarrage fractionné Bêta

- Chantier : versionner le démarrage fractionné de la boucle de 20 km à Boulogne depuis un worktree basé sur origin/main, puis pousser ce seul commit.
- Fichiers réservés dans le worktree uniquement : apps/client/src/world/world.ts et workQueue.ts. Aucun build de zones ni opération sur le main local partagé.
- État : en cours.

## Moto chrono autonome

- Chantier : deux modèles 3D de moto chrono, rendu comparatif et aperçu autonome.
- Fichiers réservés : out/moto-chrono/ uniquement. Aucun build du jeu ni mesure GPU.
- État : en cours.
- État final : deux GLB et deux Blender livrés, rendus vérifiés et aperçu hors ligne testé dans Chromium. Fichiers libérés.

## Roulage de la moto chrono autonome

- Chantier : aperçu en mouvement et retrait de la plaque latérale sur les deux modèles.
- Fichiers réservés : out/moto-chrono/ uniquement. Aucun build du jeu ni mesure GPU.
- État : en cours.
- État final : plaque retirée des deux GLB et Blender, quatre vues recalculées, les deux variantes testées en roulage dans Chromium. Aperçu local ouvert. Fichiers libérés.

## Essai des motos chrono dans Allez Robert

- Chantier : vérifier le rendu des deux motos sur le Tourmalet avec un client local isolé, en Poly, Réel et Bêta.
- Fichiers réservés : out/moto-chrono/ uniquement. Les points de branchement du jeu sont lus et transformés en mémoire. Aucun build de zones ni mesure GPU.
- État : en cours.
- État final : captures WebGPU Poly, Réel et Bêta sur le Tourmalet à 6 et 16 m. Chrono négatif contrôlé. Serveur local 5376 laissé ouvert. Fichiers libérés.

## Île de Robert réservée au mode Poly

- Chantier : carte de France seule en Réel et Bêta, île en Poly et premier décor des Planches de Robertville.
- Fichiers réservés : apps/client/src/world/worlds.ts, zoneMap.ts, loader.ts, packs.ts, roadsideLife.ts et robertville.ts, apps/client/src/ui/openWorld.ts, apps/client/src/platform/offlineZones.ts et tests ciblés.
- État : en cours. Aucun build ni modification de données de zones.
- Extension : une ligne dans ASSETS_LICENSES.md consacrée au décor procédural original de Robertville. La ligne des motos chrono reste réservée à son chantier.
- Extension saisons et public Poly : apps/client/src/world/crowd.ts, crowdLowPoly.ts et, dans world.ts, uniquement le branchement RoadsideLife et la méthode setSeason. Étapes de montage des tuiles, fonctions de densité et autres sections partagées laissées à leurs chantiers.
- Banc de vérification : apps/client/src/crowd-test.ts, ajout de la largeur au faux itinéraire, et fichiers temporaires out/poly-*. Aucun relevé GPU.
Extension publicites Poly : apps/client/src/world/polySponsors.ts, raccords dans crowd.ts et robertville.ts.
- Suivi demandé : nouveau fichier docs/SUIVI_MONDE_POLY.md.
- État final : lot intégré localement. Sélecteur vérifié en Réel, Bêta et Poly, TypeScript et trois tests ciblés réussis, neuf décors et panneaux vérifiés sur les tuiles existantes. Public et nouvelles publicités affichés en été et hiver dans un aperçu WebGL isolé. Suivi et contrôles de roulage restants dans docs/SUIVI_MONDE_POLY.md. Aucun build de zones. Fichiers libérés.
- Retouche utilisateur en cours : palettes de vêtements dans crowdLowPoly.ts et bilan dans docs/SUIVI_MONDE_POLY.md.
- Retouche terminée : vêtements et bonnets Poly plus vifs, suivi Markdown actualisé. TypeScript et aperçus WebGL été et hiver vérifiés. Fichiers libérés.

## Présentation du monde Poly et bâti de Robertville

- Chantier : carte de l’île, écran de sélection Poly et diversité des maisons de Robertville.
- Réservations : tools/island/src/map.ts et ses sorties carte.png et vignette.png ; menu.ts uniquement imports et sections du sélecteur de zone, nouveau ui/islandAtlas.ts et .css ; world/worlds.ts, platform/offlineZones.ts, test/worldStyle.test.ts ; world/buildings.ts uniquement l’adaptation de l’enregistrement de la maison avant son maillage, nouveau world/robertvilleBuildings.ts et son test ; docs/SUIVI_MONDE_POLY.md et la ligne procédurale Robertville de ASSETS_LICENSES.md. Essais dans out/robertville-atlas/.
- État : en cours. Lecture des tuiles existantes, seules les deux cartes sont régénérées. Aucun relevé GPU.
- État final : atlas Poly, fond topographique et sept familles de maisons intégrés localement. Carte vérifiée en Chromium sur ordinateur et mobile, bâti vérifié sur deux tuiles dans un aperçu WebGL isolé, TypeScript et cinq tests ciblés réussis. Captures dans out/robertville-atlas/. Fichiers libérés.


## Reformulation de la provenance V3

- Chantier : corriger et commiter la phrase sur les exports d’étude.
- Fichier réservé : ASSETS_LICENSES.md (première phrase du paragraphe V3 uniquement).
- État : en cours.
- Correction commitée dans 7792255e. Fichier libéré.


## Choix du matériel Bêta et ancienne moto

- Chantier : appliquer le choix du joueur au départ du chrono en Bêta et supprimer l’ancien modèle de moto à la demande de l’utilisateur.
- Fichiers réservés : apps/client/src/main.ts (appel de v3WithHeadgear pour le joueur uniquement), apps/client/public/models/vehicles/race-moto.glb (hors Git).
- État : en cours.
- Correctif appliqué localement, 25 tests ciblés réussis. Ancien modèle hors Git supprimé et deux modèles actifs vérifiés. Fichiers libérés.
- Lot Bêta commité dans 65b3a76d. Vérification TypeScript réussie.


## Mentions des ressources Bêta dans le code

- Chantier : reformuler les textes affichés et commentaires qui citent l’origine des modèles Bêta.
- Fichiers réservés : apps/client/src/v3/ (textes et commentaires), apps/client/scripts/v3Assets.ts, commentaires ciblés de apps/client/src/main.ts, game/cameras.ts, game/headgear.ts, game/peloton.ts, game/riderMerge.ts, game/v3Crowd.ts, ui/startRider.ts et ui/atelier.ts, commentaires de tools/v3_loc.py, tools/v3_smooth_glb.py, tools/menu-loop/src/capture.ts et tools/v3_kits/uae2026/ (scripts Python).
- État : en cours. Aucun build de zones.
- État final : libellés et commentaires reformulés. Comparaison du code confirmant que les données et la logique du catalogue sont identiques. TypeScript et 15 tests ciblés réussis. Fichiers libérés.


## Essai de morphologie des coureurs Réel

- Chantier : comparer les silhouettes Réel actuelles et une variante MPFB inspirée des proportions Bêta, en banc local.
- Fichiers réservés : apps/client/src/avatar-test.ts (entrée du banc), apps/client/src/dev/morphologyTrial.ts et out/morphologie-reel/.
- État : en cours. Aucun build de zones ni mesure de performance GPU.
- État final : essai opt-in dans avatar-test.html sur le port 5384. Captures WebGPU du coureur et de la coureuse, assis et en danseuse, dans out/morphologie-reel/. Les quatre points de contact du Réel coïncident avant et après. TypeScript validé. Banc local laissé ouvert, fichiers libérés.


## Plaquette des positions Bêta

- Chantier : rendre les positions Bêta homme et femme sur les neuf familles de vélos et réunir les images dans une plaquette PDF.
- Fichiers réservés : out/plaquette-positions-beta/ et output/pdf/plaquette-positions-beta.pdf uniquement.
- État : en cours. Serveur de capture local sur 5385. Aucun build de zones ni mesure de performance GPU.

## Essai local du public animé

- Chantier : variante opt-in du public Poly et passage animé dans le banc de test.
- Fichiers réservés : apps/client/src/world/crowdLowPoly.ts et apps/client/src/crowd-test.ts uniquement.
- État : en cours. Aucun build de zones, aucune mesure GPU comparative.
- Extension : captures de comparaison dans out/essai-public-gestes/ uniquement.

## Essai local du public animé — résultat

- État final : TypeScript et diff vérifiés. Deux versions du public Poly affichées dans Chromium, passage animé vérifié, captures de l’arrivée dans out/essai-public-gestes/. Aperçu isolé disponible sur 5397. Fichiers libérés. Aucun build de zones ou relevé de performance GPU.

## Essai public Poly — silhouettes et premier rang

- Réservations : apps/client/src/world/crowdLowPoly.ts, apps/client/src/crowd-test.ts et out/essai-public-premier-rang/.
- État : en cours. Aucun build de zones ou relevé GPU.
- Extension intégration demandée : réservation de apps/client/src/world/crowd.ts pour le placement des spectateurs Poly.

## Essai public Poly — intégration et vérification

- État final : nouveau public activé par défaut en Poly, ancien rendu par public=classique. Drapeaux, fanions au-dessus de la route et supporters coureurs sur l’accotement en haut des montées. TypeScript et diff vérifiés. Banc Chromium et passage sur le critérium de Saint-Robert rendus en local sur 5401. Captures dans out/essai-public-premier-rang/. Aucun build de zones ou relevé GPU. Fichiers libérés.

## Comparatif local de morphologie du public Poly

- Réservations : apps/client/src/world/crowdLowPoly.ts, apps/client/src/crowd-test.ts et out/essai-public-volumes/.
- État : en cours. Aucun build de zones ou relevé GPU.

## Comparatif local de morphologie du public Poly — résultat

- État final : nouvelles silhouettes accessibles avec public=volumes. Ancien et nouveau rendus vérifiés sur le même cadrage et en passage animé sous Chromium. TypeScript et diff OK. Comparatif sous out/essai-public-volumes/ et aperçu local sur 5402. Fichiers libérés. Aucun build de zones ou relevé GPU.

## Essai local du public original de Tour du Pain

- Chantier : isoler le générateur et les dépendances d’origine, puis relever le rendu et les mouvements dans un banc WebGL local.
- Réservation : out/tour-du-pain-public-original/ uniquement. Aucun fichier du client, d’assets distribués ou de zones modifié.
- Provenance : Tour du Pain, réutilisation déclarée autorisée par le demandeur le 1 décembre 2026.
- État : en cours.

## Essai local du public original de Tour du Pain — résultat

- État final : trois blocs du générateur d’origine et onze modules vérifiés par empreinte. Banc WebGL local sur 5403, 311 spectateurs et deux supporters coureurs affichés dans Chromium, jour, nuit et mouvement vérifiés. Captures et provenance dans out/tour-du-pain-public-original/. Portage vers le matériau WebGPU du jeu hors de cet essai. Fichiers libérés.

## Essai public dense dans la rue Lepic

- Réservation : out/tour-du-pain-public-original/ (aperçu local) uniquement. Lecture du parcours Montmartre existant.
- État : en cours. Aucun build de zones ou relevé de performance GPU.

## Essai public dense dans la rue Lepic — résultat

- État final : derniers 180 m du tracé Montmartre existant dans le banc WebGL local sur 5404, largeur de chaussée de 4 m. 753 spectateurs et deux supporters coureurs contrôlés dans Chromium, de jour et de nuit. Aucune erreur de rendu. Captures dans out/tour-du-pain-public-original/. Aucun relevé GPU. Fichiers libérés.

## Essai jour et nuit rue Lepic

- Réservation : out/tour-du-pain-public-original/ uniquement.
- Chantier : barrières de sommet et lumière des torches du banc local. Aucun build de zones ou relevé GPU.
- État : en cours.

## Le Val des Lanternes — nouveau monde Poly

- Réservations : tools/val-des-lanternes/, apps/client/public/worlds/val-des-lanternes/, entrée de ce monde dans worlds/index.json, apps/client/src/world/worlds.ts et lands/index.ts, nouveau lands/val-des-lanternes.ts, une ligne dans ASSETS_LICENSES.md, out/val-des-lanternes/.
- Chantier : vallée française fictive, village, col, vélodrome, atlas et roulage. Génération limitée à cette zone. Aucun relevé GPU.
- État : en cours.

## Essai jour et nuit rue Lepic — résultat

- 778 spectateurs et deux supporters coureurs. Barrières et gestes en journée, lumière des torches au sol et sur le public de nuit. Variantes et mouvement vérifiés sous Chromium, captures dans out/tour-du-pain-public-original/. Fichiers libérés.
- Extension réservée au Val : champ facultatif `fictional` dans packages/shared/src/route.ts et branchement dans apps/client/src/world/fileWorld.ts pour ne pas afficher le fond IGN ni rechercher des compléments de bâtiments géographiques sur cette carte inventée. Aucun autre monde ne renseigne ce champ.
- Extension atlas réservée : apps/client/src/ui/islandAtlas.ts et apps/client/src/world/polyWorlds.ts. L’atlas accepte l’emprise réelle du nouveau monde pour placer les tracés, les repères et l’échelle. Le format historique reste celui des mondes existants.
- Extension atlas : réservation de apps/client/src/ui/islandAtlas.css pour garder le fond de carte et les actions visibles avec sept mondes dans le sélecteur.

## Le Val des Lanternes — résultat

- Monde intégré au sélecteur Poly local. Critérium de Saint-Avel (2,754 km), col des Lanternes (5,225 km, +369 m), vélodrome de la Verrière (250 m). Atlas avec repères, échelle et zoom vérifié sous Chromium. Graphe et tracé Saint-Avel → Verrière → col vérifiés. Les trois parcours ont démarré avec le simulateur, et le col a été testé aussi de nuit.
- Captures dans out/val-des-lanternes/, aperçu local 5410. TypeScript et cinq tests de choix de monde réussis. Motif régulier de chaussée identifié dans le changement concurrent du matériau Poly partagé ; fichiers de matériau laissés au chantier qui les modifie. Aucun relevé GPU, aucun déploiement. Fichiers libérés.

## Caméra à la souris en roulage

- Réservés : apps/client/src/game/cameras.ts (commandes souris, placement de poursuite et nettoyage des écouteurs), apps/client/src/main.ts (une ligne au démontage de la sortie), out/camera-souris/. Les changements déjà présents sur le champ de vision et le tutoriel sont préservés.
- Chantier : glisser pour tourner autour du cycliste, molette pour le recul et passage à la vue subjective, double-clic pour recentrer. Aucun build de zones ou relevé GPU.
- État : en cours.
- État final : glisser, zoom et passage poursuite ↔ cockpit, recentrage et libération du pointeur en bord d’écran vérifiés en roulage sous Chromium. TypeScript et dix tests de cadrage réussis. Aucun build de zones ou relevé GPU. Captures dans out/camera-souris/ et aperçu local 5412. Fichiers libérés.

## Portiques de course en treillis

- Réservés : apps/client/src/world/finishBanners.ts, nouveau apps/client/src/world/raceTruss.ts, apps/client/src/world/polyOutdoor.ts (uniquement le portique de Bois-Joli), une nouvelle ligne dans ASSETS_LICENSES.md, out/portiques-course/.
- Chantier : remplacer les arches gonflables par un portique métallique original, avec vérification en roulage. Aucun build de zones ou relevé GPU.
- État : en cours.
- Extension : apps/client/src/world/lands/val-des-lanternes.ts, uniquement les deux anciens portiques décoratifs superposés aux lignes, pour que le nouveau modèle partagé soit seul à ces emplacements.
- État final : portiques originaux intégrés aux départs, arrivées, repères chronométrés et Bois-Joli. Vérifiés en roulage au départ du Val, à l’arrivée du critérium et au sommet de nuit. TypeScript et cinq tests existants réussis, captures dans out/portiques-course/. Aperçu local 5413. Aucun relevé GPU ou déploiement. Fichiers libérés.
- Retouche demandée par le joueur : réservation de apps/client/src/world/finishBanners.ts (hauteur) et out/portiques-course/ pour la comparaison au sommet.
- Retouche validée : portiques principaux abaissés de 80 cm (environ 5,2 m), repères 1/10 km abaissés de 35 cm. TypeScript et roulage de jour/nuit réussis. Comparaison avant/après dans out/portiques-course/. Fichiers libérés.

## Molette sur toutes les vues

- Réservés : apps/client/src/game/cameras.ts et game/freecam.ts (molette et aide en caméra libre), out/camera-souris/toutes-les-vues/. Aucun build de zones ou relevé GPU.
- Chantier : accès aux huit vues dans les deux sens, zoom continu en poursuite et commandes de photo et de vol sur Maj + molette.
- État : en cours.

## Estompage de l’herbe à distance

- Réservés : apps/client/src/world/grass.ts et out/herbe-progressive/. Le rayon de chargement, le budget de touffes et les fichiers de placement restent identiques. Aucun relevé GPU.
- Chantier : supprimer la lisière franche visible lors du renouvellement du disque de touffes. Roulage de comparaison au Val des Lanternes.
- État : en cours.

## Molette et herbe progressive — résultat

- Molette : huit vues parcourues dans les deux sens dans Chromium, en conservant le zoom de poursuite. Maj + molette vérifié en photo et caméra libre. Fichiers caméra libérés.
- Herbe : avant/après au même endroit et au même budget (15 343 touffes dans les deux scènes). Deux renouvellements du disque lors d’un roulage simulé vérifiés sous Chromium. TypeScript et 29 tests existants réussis. Captures dans out/herbe-progressive/, aperçu local 5415. Aucun relevé GPU. Fichiers herbe libérés.
## Grain de chaussée Poly et retour de l’herbe

- Réservés : apps/client/src/world/asphalt.ts (grain Poly uniquement), apps/client/src/world/grass.ts (annulation de l’estompage de notre chantier), out/chaussee-poly/. Aucun build de zones ou relevé GPU.
- Chantier : remplacer les pois réguliers de la chaussée et rétablir l’herbe précédente à la demande du joueur.
- État : en cours.
- État final : herbe identique à sa version Git d’avant l’estompage. Motif régulier remplacé par trois échelles de grain continu sur les routes Poly. Avant/après dans le moteur le long du lac du Val, aucune erreur de shader. TypeScript et 19 tests de placement d’herbe réussis. Capture dans out/chaussee-poly/, aperçu local 5416. Fichiers libérés.

## Prairies du Val inspirées de Gruvetto

- Réservés : apps/client/src/world/grass.ts, apps/client/src/world/terrain.ts (matériau Poly uniquement), apps/client/src/world/lands/types.ts et lands/val-des-lanternes.ts (option de prairie), une ligne dans ASSETS_LICENSES.md et out/prairies-du-val/. Aucun relevé GPU.
- Chantier : prairie nuancée jusque dans le lointain, brins 3D fins et espacés dans le Val. Vérification au bord du lac et dans le village.
- État : en cours.
- Extension réservée : apps/client/src/world/grassPlacement.ts pour le rayon de préparation du Val, avec les anciens paramètres par défaut. Aucun relevé GPU.

- Extension réservée : apps/client/src/world/asphalt.ts (matériau Poly partagé) et out/prairies-du-val/ pour le comparatif du bitume. Aucun relevé GPU ou build de zones.

- État final : matériau de prairie continu pour le Val, brins fins préparés à 104 m et raréfiés entre 60 et 84 m. Roulage Chromium de 24 m avec 806 touffes proches conservées et vérification des shaders au lac et en prairie. Bitume Poly composé d’un grain photographique Poly Haven filtré et de nuances irrégulières à deux échelles. TypeScript, 19 tests et diff --check réussis. Aperçu 5417 et captures dans out/prairies-du-val/. Aucun relevé GPU. Fichiers libérés.

## Ombres Poly, prairies et caravanes

- Réservés : apps/client/src/world/environment.ts (éclairage et ombres Poly), grass.ts, terrain.ts, lands/types.ts, lands/val-des-lanternes.ts, une ligne et la note prairie de ASSETS_LICENSES.md, et out/ombres-poly/.
- Chantier : adaptation des ombres du Tour du Pain, sol et herbe partagés par les mondes Poly avec leurs palettes, caravanes originales dans le Val. Vérification visuelle Chromium sans relevé de temps GPU ni build de zones.
- État : en cours.

- Extension réservée : apps/client/src/world/polySites.ts et roadsideLife.ts (filtre des lieux selon les spectateurs), crowd.ts (proximité d'un spectateur), apps/client/src/main.ts (branchement et nettoyage du filtre de sortie). Les caravanes restent dans les zones où le public est effectivement placé.

- État final : soleil chaud et ombres Poly réglés à partir du bundle public du Tour du Pain, avec comparaison avant/après à Saint-Avel. Sol et brins Poly partagés, couleurs saisonnières et densités propres à chaque monde, essais au Val, au désert, dans les rizières et au Grand Nord. Six véhicules originaux dans deux zones du col, affichés selon la présence effective des spectateurs. Cas avec et sans public et les deux groupes vérifiés sous Chromium. TypeScript et 32 tests réussis, diff --check propre sur les sections touchées. Aperçu 5419, captures out/ombres-poly/. Fichiers libérés.

## Course du soleil et ombres Poly

- Réservés : apps/client/src/world/environment.ts (course et teinte du soleil Poly), apps/client/src/main.ts (saison URL et application au départ), out/soleil-poly/. Aucun relevé GPU ni build de zones.
- Chantier : soleil bas distinct du midi selon la saison, ombres animées sur l’heure de la sortie et vérification au même endroit.
- État : en cours.

- État final : saison de l’aperçu conservée en sortie, teinte dorée modulée par la saison et l’élévation solaire, ombres Poly réorientées par pas plus fins et plus longues au soleil rasant. Vérifié sous Chromium sur une même sortie avec horloge de test à 8 h, 13 h 54 et 20 h 06 en été, puis à 13 h 54 en hiver. TypeScript et 23 tests existants réussis, aucune erreur de shader. Aperçu 5422, captures dans out/soleil-poly/. Fichiers libérés.

## Scintillement des ombres du cycliste et des clôtures

- Réservés : apps/client/src/world/environment.ts (carte et filtrage des ombres Poly), apps/client/src/world/roadsideLife.ts (clôtures uniquement), out/scintillement-poly/. Comparaison visuelle en roulage, sans mesure GPU ni build de zones.
- État : en cours.

- État final : carte d’ombre Poly plus resserrée avec une cascade, filtrage en tente des détails fins, clôtures estompées de 55 à 140 m. Quatre captures comparatives au même point et roulage simulé sur 50 m en qualité Moyenne sous Chromium. TypeScript, 18 tests et diff --check réussis. Aperçu 5424, captures dans out/scintillement-poly/. Fichiers libérés.

## Heure et météo dans la pause

- Réservés : apps/client/src/main.ts (pause et météo de la sortie), apps/client/src/ui/ridepanels.ts (bloc Heure et météo) et apps/client/src/hud/hud.css (style du sélecteur d’heure), out/meteo-en-course/.
- Chantier : changement d’heure et de ciel pendant une sortie locale, lecture seule en salle, vérification via la vraie pause.
- État : en cours.

- État final : bloc Heure et météo dans la pause, heure à la minute et quatre préréglages de ciel pour la sortie locale. La salle conserve ses conditions partagées en lecture seule. Vérifié dans Chromium : pause via Échap, passage à 00:05 après dix minutes roulées, bascule pluie/soleil, reprise de l’horloge et rendu du bloc en lecture seule. TypeScript, 23 tests et diff --check réussis. Aperçu 5425. Fichiers libérés.

## Essai d’arrivée à Saint-Avel

- Réservé : out/test-arrivee-course/ pour les captures du franchissement et du classement. Aucun changement de code ni relevé GPU.
- État : en cours.

- État final : une étape locale d’un tour à Saint-Avel avec cinq IA, avancée de la simulation intégrale avec le crochet de test puis arrivée jouée en direct. Portique, public, franchissement et classement final à six coureurs vérifiés. Robert 2e en 5 min 09,56 s. Captures dans out/test-arrivee-course/. Fichiers libérés.

## Caravanes avec le public dans tous les mondes Poly

- Réservés : nouveau apps/client/src/world/spectatorCampers.ts, crowd.ts (repères du public), apps/client/src/main.ts (montage du décor de spectateurs), lands/val-des-lanternes.ts (déplacement du modèle), polySites.ts et roadsideLife.ts (ancien raccord propre au Val), une entrée dans ASSETS_LICENSES.md, out/caravanes-poly/.
- État : en cours. Commit et push demandés, uniquement pour les caravanes. Aucun build de zones ou relevé GPU.

- Extension : apps/client/src/world/world.ts, uniquement l’ouverture de la méthode treesIn pour éviter les arbres réellement affichés lors du placement.

- État final : placement partagé des caravanes et camping-cars près des spectateurs en Poly, avec contrôle du terrain et des obstacles. Vérifié au Val des Lanternes, dans le Grand Nord et au Pays de Robert, ainsi qu’au Val sans public. TypeScript et 12 tests ciblés réussis. Commit 17d895f7 poussé sur origin/main, modifications des autres chantiers non indexées. Fichiers libérés.

## Commit des modifications de cette session

- Réservation de l’index pour le Val des Lanternes, le public Poly, les portiques, la caméra souris, le grain de chaussée, les prairies, les ombres, les clôtures et l’heure/météo. Sélection par fichier ou par bloc dans les fichiers partagés. Fichiers temporaires dans out/commit-session/. Aucun changement prévu aux blocs des autres sessions.
- État : en cours.

- État final : cinq commits locaux e57a47d2, b6266220, 20a2d9be, 3dee054f et 6f16a668. Les 140 chemins correspondent au manifeste du chantier, les 111 données du Val font l’objet d’un commit distinct. TypeScript et 73 tests ciblés réussis. Index vide. Les branchements du grain d’enrobé dans road.ts et network.ts appartiennent à un autre chantier et restent sur disque. Le lot des caravanes était déjà poussé en 17d895f7. Réservation libérée.

### Codex — installateur Windows 0.1.59
Publication en cours depuis les commits validés. Périmètre : version de apps/desktop, build isolé sous out/windows-0.1.59, téléchargement Windows et tuiles val-des-lanternes sur le VPS. Aucun build dans le checkout partagé.

- Terminé. Windows 0.1.59 publié et vérifié par téléchargement HTTPS. Sources des cinq commits jusqu’à 6f16a668 et version 88622a15 poussées sur main. Tuiles et graphe du Val des Lanternes vérifiés. Périmètre libéré.

## Vélodrome de la Verrière et atlas du Val (01/12)
- Réservés : apps/client/src/world/lands/val-des-lanternes.ts, nouveau module verriere, world/roadHeight.ts, world/world.ts (construction et limites du vélodrome), world/roadsideLife.ts (filtre local), world/cyclists.ts, world/crowd.ts, world/finishBanners.ts, game/direction.ts (sens du vélodrome), tools/val-des-lanternes/, tools/archipel-des-volcans/src/map.ts (lecture générique), section Val de ASSETS_LICENSES.md, données et images du Val, index des mondes si nécessaire, et out/verriere/. Génération isolée des fichiers du Val, aucun build des autres mondes ni mesure GPU.
- État : en cours.

- Extension réservée : apps/client/src/world/traffic.ts, apps/client/src/world/polySites.ts (nettoyage des objets animés) et tests ciblés de la Verrière.

- Extension réservée : packages/shared/src/track.ts (hauteur d’affichage de la surface au vélodrome, branchée par world.ts).

- Verrière : CAO procédurale, piste de 250 m et dévers de 12° à 42°, surface commune au contact des roues et à la caméra. Vérifiée sous Chromium en sortie libre, six postes d’échauffement, public en tribune, deux groupes dans le même sens, aucun trafic routier ni décor animal. Carte et vignette générées avec le moteur d’atlas Poly. TypeScript et tests ciblés réussis. Fichiers libérés.

## Refonte des avatars du mode Réel — 01/12
- Réservés : tools/blender/avatars/build_avatar.py (réglages des corps), six fichiers rider*.glb à la racine de apps/client/public/models/avatar/, section MPFB de ASSETS_LICENSES.md, et out/avatars-reel-refonte/. Comparatif homme/femme, assis/danseuse sur la base MPFB d’Allez Robert.
- État : essais en cours.

- Arrêt de l’essai sur demande d’utiliser directement les GLB du dossier d’étude. Aucun remplacement livré dans public/models/avatar et aucun changement de code d’avatar. Les deux exports d’essai MakeHuman sont conservés dans out/avatars-reel-refonte/. Fichiers libérés.

## Comparatif local des avatars — 01/12
- Réservé : out/comparatif-corps-reel/. Consultation des GLB sources hors dépôt, en lecture seule. Aucune modification du client ou de ses assets.

- Chantier réorienté avant la création du visualiseur. Le comparatif déjà disponible dans out/avatars-reel-refonte/ reste accessible. Aucun asset source modifié, aucun fichier réservé.

## Avatars Réel originaux — reprise du 01/12
- Réservés : tools/blender/avatars/build_avatar.py, les six GLB MPFB à la racine de apps/client/public/models/avatar/, section MPFB de ASSETS_LICENSES.md, et out/avatars-reel-refonte/. Essais isolés avant tout remplacement.

- Terminé. Les deux avatars MPFB et leurs variantes LOD1/LOD2 sont intégrés dans le checkout local. Appuis mesurés en selle et en danseuse à quatre phases du pédalage, écart maximal 0,36 mm, résultat confirmé via les chemins de chargement du jeu. Recette Blender et provenance mises à jour. Planche dans out/avatars-reel-refonte/comparatif-avant-apres.png. Fichiers libérés.

## Avatars Réel dans l’EXE — 01/12
- Réservés : apps/client/scripts/installerDiet.ts (exclusion obsolète du modèle féminin), apps/client/test/installerDiet.test.ts et out/avatars-exe-check/. Aucun remplacement du téléchargement public dans cette intervention.

## Coloris de la tenue V3 en Réel — 03/12
- Réservé : out/tenue-reel/ (reproduction et correctif isolé). Le fichier source reste réservé au chantier Coureurs Réel tant que sa reprise n’est pas confirmée.
- État : diagnostic en cours.
- Diagnostic confirmé. Correctif isolé dans out/tenue-reel/maillot.patch, vérifié avec cinq essais de teinte et onze maillots à motifs. Reprise du fichier source en attente. Dossier d’essai libéré.
- Reprise autorisée par l’utilisateur. Réservation de apps/client/src/v3/visuals.ts limitée au cache de coloris et à la coupe des maillots à motifs du style Réel.
- Correctif intégré localement et vérifié par TypeScript, 29 tests ciblés et git diff --check. Vérification du profil utilisateur en jeu non effectuée. Réservation libérée.
- Retour demandé par l’utilisateur. Réservation temporaire des seules modifications de cette session dans apps/client/src/v3/visuals.ts pour leur annulation.
- Modifications de cette session annulées à la demande de l’utilisateur. Le fichier correspond à son état avant intervention. Réservation libérée.

## Marquage Limoges, cuissard et manches V3 Réel — 03/12
- Réservés : apps/client/src/v3/visuals.ts (placement et contraste du marquage, cuissard et choix de coupe), apps/client/src/v3/wardrobe.ts (réglages du maillot Réel), tools/blender/bikes/bike_team.py (placement du marquage), apps/client/public/models/avatar/v3/bike/base.glb (deux inscriptions), out/tenue-reel/ (validation). Suite du périmètre Réel autorisé par l’utilisateur. Aucun build de zones ni relevé GPU.
- État : en cours.
- Terminé en dev : inscriptions du vélo Route remontées de 60 mm sur les deux faces, dégagement vérifié sur tous leurs sommets dans Blender, contraste recalculé avec la peinture. Choix de la coupe et de la couleur du cuissard dans Tenue / Maillot. Vérifié dans Chrome sur les cinq silhouettes, TypeScript, 29 tests et git diff --check. Captures dans out/tenue-reel/. Fichiers libérés.

## Col fermé du maillot Réel à manches courtes — 03/12
- Réservés : partie col du maillot dans apps/client/src/v3/visuals.ts et essais dans out/tenue-reel/. Suite du chantier des coupes demandé par l’utilisateur.
- État : en cours.
- Extension demandée : compteur déporté sur le vélo de route Réel. Réservés : tools/blender/bikes/add_computer.py, apps/client/public/models/avatar/v3/bike/base.glb (compteur et support uniquement).
- Documentation du montage : tools/blender/bikes/README.md (section du compteur) et une note de provenance V3 de ASSETS_LICENSES.md.
- Terminé en dev. Le maillot Uni court reprend le col rond du maillot long sur les deux silhouettes compatibles, avec col fermé par remplissage sur les autres. Compteur Route avancé de 119 mm sur un bras déporté. Rendu face et trois quarts vérifié, écran unique et masquage du support vérifiés dans Chrome. Recette Blender rejouée, TypeScript, 29 tests et diff --check réussis. Fichiers libérés.

## Tenue longue et fixation du compteur Réel — 03/12
- Réservés : apps/client/src/v3/visuals.ts (tissu et réglages de coupe Réel), apps/client/src/v3/wardrobe.ts (choix de longueur), tools/blender/bikes/add_computer.py et apps/client/public/models/avatar/v3/bike/base.glb (contact du support), out/tenue-reel/ (validation). Suite du chantier Réel demandé par l’utilisateur.
- État : en cours.
- Terminé en dev : manches aux poignets et cuissard aux chevilles choisis séparément et enregistrés dans le vestiaire Réel. Tissu ajusté avec ourlets et normales raccordées. Vérifié sur les cinq silhouettes et en danseuse. Compteur Route au même emplacement, ancrage et disque recalés sur les surfaces du cintre et du boîtier par lancer de rayon. Chrome, TypeScript, 29 tests et diff --check vérifiés. Captures dans out/tenue-reel/. Fichiers libérés.

## Remontée supplémentaire du marquage Limoges — 03/12
- Réservés : apps/client/public/models/avatar/v3/bike/base.glb (translations des deux inscriptions), tools/blender/bikes/bike_team.py (placement du lettrage), out/tenue-reel/ (validation). Suite du chantier Vélo Réel.
- État : en cours.
- Remonté de 70 mm supplémentaires vers la direction sur les deux faces. Modèle vérifié sur tous les sommets du lettrage dans Blender, rendu de profil Chrome et 16 tests du catalogue réussis. Capture out/tenue-reel/lettrage-remonte.png. Fichiers libérés.

## Raccord du cuissard long au genou — 03/12
- Réservés : apps/client/src/v3/visuals.ts (jonction des deux surfaces du cuissard long), out/tenue-reel/ (validation). Suite du chantier de la tenue Réel. Aucun changement de modèle livré ni relevé GPU.
- État : en cours.
- Extension demandée : apps/client/src/v3/garage.ts et garage.css, sélecteur de peinture du mode Réel d’après le garage Bêta.
- Extension demandée : centrage transversal des inscriptions dans apps/client/public/models/avatar/v3/bike/base.glb et réglage de placement dans tools/blender/bikes/bike_team.py.
- Extension demandée : gravure du lettrage dans le matériau du cadre. Réservés : apps/client/src/v3/frameEngraving.ts (nouveau) et chargement de la peinture dans apps/client/src/v3/visuals.ts.
- Extensions demandées : choix des roues compatibles et masquage de la peinture sur les cadres non recolorables. Périmètre apps/client/src/v3/garage.ts et visuals.ts, en réutilisant la bibliothèque de roues Réel.
- Réservés également : apps/client/src/main.ts (vélo et roues du joueur au départ seulement) et apps/client/src/v3/physics.ts (effet de la paire choisie) pour prolonger le choix des roues en sortie.
- Terminé en dev : ancien ourlet lissé et raccord des sommets et normales vérifié à zéro écart sur le coureur animé. Palette Réel en pastilles, masquée si le cadre ne porte pas de matériau recolorable (contrôlé sur Cervélo R5). Bibliothèque de roues Réel dans le garage Route et Chrono, sélection DT Swiss montée et enregistrée, reprise branchée au départ. Lettrage centré sur les deux faces du tube et projeté dans le matériau avec relief en creux. Chrome, TypeScript, 34 tests et diff --check vérifiés. Captures dans out/tenue-reel/. Fichiers libérés.

## Surface continue du cuissard et compteurs Réel — 03/12
- Réservés : apps/client/src/v3/visuals.ts (profil de la jambe et montage compteur), nouveaux modules de géométrie du raccord et du compteur si nécessaires, out/tenue-reel/ (validation). Suite du chantier Réel.
- État : en cours.
- Terminé en dev : profil continu entre les deux surfaces du cuissard, contrôlé en selle et en danseuse. Compteur avec support adapté au cockpit sur les vélos sans compteur intégré. Un écran vérifié sur chacun des 152 modèles, bouton et rendu WebGPU vérifiés sur neuf modèles. TypeScript et 34 tests ciblés réussis. Fichiers libérés.

## Compteur allumé, casques et cols fermés Réel — 03/12
- Réservés : apps/client/src/ui/atelier.ts (rendu du compteur), apps/client/src/v3/wardrobe.ts (familles des casques), apps/client/src/v3/visuals.ts et thumbnails.ts (col du maillot Réel et vignettes), out/tenue-reel/ (validation).
- État : en cours.
- Extension demandée : vignettes des vélos Réel. Réservés également : apps/client/src/v3/garage.ts (source des vignettes), garage.css (fond de vignette si nécessaire), et cadrage des vélos dans thumbnails.ts.
- Terminé en dev : compteur allumé, Autres accessoires retirés des casques Réel, col court fermé, 152 vignettes de vélos de 512 × 320 dans out/tenue-reel/vignettes-velos. Tests Chrome, TypeScript et 34 tests ciblés réussis. Fichiers libérés.

## Carnation du cou et chaussure droite Réel — 03/12
- Réservés : apps/client/src/v3/visuals.ts (jonction du col court, montage des chaussures), thumbnails.ts (vignettes du col si nécessaire), out/tenue-reel/ (validation). Suite du chantier Réel.
- État : en cours.
- Terminé en dev : peau du cou indépendante du tissu du col court, rendu vérifié sur cinq silhouettes et vignettes refaites. Ancrage vérifié aux deux chevilles pour les 22 paires, y compris au remontage. Chrome, TypeScript et 34 tests ciblés réussis. Fichiers libérés.

## Choix des lunettes du garage Réel — 03/12
- Réservés : apps/client/src/v3/wardrobe.ts (liste des lunettes), garage.ts (tirage et aperçu des lunettes), visuals.ts (identifiant des lunettes de base) et out/tenue-reel/ (validation).
- État : en cours.
- Terminé en dev : lunettes de base affichées en premier, marques uniquement ensuite, filtre commun à la liste, à la recherche, aux aperçus et au dé. Chrome, TypeScript et 34 tests ciblés réussis. Fichiers libérés.

## Visage des vignettes de casques et lunettes Réel — 03/12
- Réservés : apps/client/src/v3/thumbnails.ts (studio des accessoires du visage) et out/tenue-reel/ (validation).
- État : en cours.
- Terminé en dev : vignettes des casques et lunettes Réel photographiées avec le visage rasé, anciennes vignettes renouvelées. Aperçu de moustache et coureur contrôlés dans Chrome. TypeScript et 34 tests ciblés réussis. Fichiers libérés.

## Vélos classiques du garage Réel — 03/12
- Réservés : apps/client/src/v3/visuals.ts (filtre du catalogue Réel et repli pour une sélection devenue indisponible), apps/client/src/v3/garage.ts (chargement des profils) et out/tenue-reel/ (validation).
- État : en cours.
- Terminé en dev : Brompton P Line et Cannondale R 4000 à roulettes exclus du catalogue Réel et du dé. Repli des anciens profils sur le Limoges Route. 150 vélos classiques conservés, Chrome, TypeScript et 34 tests ciblés réussis. Fichiers libérés.

## Forme du col fermé de tous les maillots Réel — 03/12
- Réservés : apps/client/src/v3/visuals.ts (géométrie du col), module de géométrie dédié si nécessaire, apps/client/src/v3/thumbnails.ts (vignettes), out/tenue-reel/ (validation).
- État : en cours.
- Terminé en dev : vrai maillage du col rond ajusté aux cinq silhouettes et présent sur les trois niveaux de détail. Vérifié sur Sky, Lotto-Soudal et Uni, dans les trois longueurs de manches, en selle et en danseuse. Vignettes actualisées, TypeScript et 34 tests ciblés réussis. Fichiers libérés.

## Fourche unie du Limoges By Robert Route — 03/12
- Réservés : apps/client/public/models/avatar/v3/bike/base.glb (matière des fourreaux), tools/blender/bikes/bike_team.py (recette de finition), ASSETS_LICENSES.md (note sur la finition), apps/client/src/v3/thumbnails.ts (cache de sa vignette) et out/tenue-reel/ (validation).
- État : en cours.
- Terminé en dev : Limoges Route à fourreaux anthracite unis sur les trois niveaux, vignette renouvelée. Chrome vérifié avec cadres gris et bleu, recette Blender vérifiée au même nombre de faces, TypeScript et 34 tests ciblés réussis. Fichiers libérés. Diagnostic séparé du profil Standard confirmé : normales de peau facettées dans le modèle masculin, même résolution de texture que les autres silhouettes.

## Lissage du coureur Standard en Réel — 03/12
- Réservés : apps/client/public/models/avatar/v3/rider/homme.glb (normales de peau), tools/v3_smooth_glb.py (lissage ciblé), ASSETS_LICENSES.md (note de provenance), out/tenue-reel/ (validation).
- État : en cours.
- Extension : visage Standard et renouvellement des vignettes masculines concernées. Réservé également : apps/client/src/v3/thumbnails.ts (clé de cache des portraits Réel).
- Terminé en dev : peau, tenue et visage du Standard lissés sur LOD0, LOD2 et LOD5. Normales de référence du visage Fort transférées aux sommets correspondants, vérification binaire des autres données et renouvellement des portraits. Chrome contrôlé en selle, en danseuse et en gros plan, TypeScript et 34 tests ciblés réussis. Fichiers libérés.

## Suppression des autres accessoires dans Chaussures Réel — 03/12
- Réservés : apps/client/src/v3/wardrobe.ts (filtre des chaussures), garage.ts (dé et aperçu), out/tenue-reel/ (validation).
- État : en cours.
- Terminé en dev : « Autres accessoires » retiré des chaussures Réel, 11 modèles dans 9 marques. Filtre vérifié dans la liste, la recherche, les aperçus et le dé. Chrome, TypeScript et 34 tests ciblés réussis. Fichiers libérés.

## Roues de route classiques du Limoges — 03/12
- Réservés : apps/client/src/v3/visuals.ts (montage des roues du Limoges Route), apps/client/src/rider/bikes.ts (roue de bibliothèque sans marquage), apps/client/src/v3/thumbnails.ts (cache de sa vignette), out/tenue-reel/ (validation).
- État : en cours.
- Terminé en dev : Limoges Route à jantes basses anthracite unies sous D’origine. Six roues vérifiées aux trois niveaux, axes et diamètres conservés, choix DT Swiss puis retour D’origine contrôlés dans Chrome. Vignette renouvelée, TypeScript et 34 tests ciblés réussis. Fichiers libérés.

## Pédales des vélos Réel, tige Limoges et libellé Atelier — 03/12
- Réservés : apps/client/src/v3/visuals.ts (montage et animation des pédales), nouveau apps/client/src/v3/bikePedals.ts, thumbnails.ts (vignettes), apps/client/public/models/avatar/v3/bike/base.glb (tige de selle), tools/blender/bikes/bike_team.py et ASSETS_LICENSES.md (finition), apps/client/src/ui/menu.ts (libellé Atelier uniquement) et out/tenue-reel/ (validation).
- État : en cours.
- Extension en cours : appui chaussures/pédales (visuals.ts et bikePedals.ts), commandes de caméra de l’Atelier (ui/menu.ts, ui/atelier.ts, ui/atelierPanel.ts, liaison Atelier de main.ts).

## Équipement libre hors course entre joueurs — 03/12
- Réservés : sections de sélection dans ui/menu.ts, ui/atelierPanel.ts, ui/garage.ts, v3/garage.ts et v3/wardrobe.ts, v3/levels.ts, nouveaux modules de résolution de l’équipement si nécessaires, départ de sortie dans main.ts, sections de contrôle du matériel dans apps/server/src/ride/RideRoom.ts et progression/atelier.ts. Aucun déploiement.
- État : en cours. L’utilisateur confirme que seuls les départs de courses entre joueurs réels exigent le déblocage.
- Extension : nouveau ui/raceEquipment.ts, paramètres de course dans ui/settings.ts, liaison du matériel sélectionné pour la sortie dans game/multiplayer.ts, net/RideNetClient.ts et packages/shared/src/net.ts. Le joueur choisit avant le départ, les niveaux et achats actuels restent en place, XP dans tous les modes.
- Calcul commun des règles V3 et de leur physique : nouveau packages/shared/src/v3Equipment.ts, export dans shared/src/index.ts, v3/physics.ts, vérification serveur dans progression/v3Equipment.ts (nouveau), context.ts, ride/services.ts et ride/simulation.ts (équipement de la salle uniquement).
- Apparence du matériel choisi en salle : fonction partagée dans packages/shared/src/progression.ts et équipement visible des autres joueurs dans game/v3Crowd.ts.

## Plafond blanc de l’Atelier — 03/12
- Réservés : apps/client/src/ui/atelierRoom.ts (matière du plafond uniquement) et out/tenue-reel/ (validation). En cours.

## Postures et pédalage à l’ouverture de l’Atelier — 03/12
- Réservés : sélecteur dans apps/client/src/v3/garage.ts, libellés de postures dans v3/visuals.ts et ouverture de la scène dans ui/atelier.ts. En cours.

## Liste des déblocages pour la course en ligne — 03/12
- Réservés : ui/progressPage.ts, v3/progression.ts et onglet Pièces dans ui/menu.ts. Cas de non-régression dans apps/server/test/room.test.ts. En cours.

## Angle d’arrivée de l’Atelier Réel — 03/12
- Réservés : cadrage de base dans ui/atelier.ts, liaison dans main.ts, remise au cadrage d’arrivée dans ui/menu.ts et validation dans out/tenue-reel/. En cours.

## Établi et pneus de rechange de l’Atelier — 03/12
- Réservés : sections établi et pneus de apps/client/src/ui/atelierRoom.ts et out/tenue-reel/ (validation). En cours.
- Tige Limoges, suite du chantier pédales : recoloration des triangles à la jonction et renouvellement de sa vignette dans v3/thumbnails.ts.

## Marquage Limoges Aéro, VTT et Gravel — 03/12
- Réservés : apps/client/public/models/avatar/v3/bike/base-tt.glb, base-mtb.glb, base-gravel.glb (pochoirs uniquement), v3/visuals.ts (montage), v3/thumbnails.ts (cache), tools/blender/bikes/bike_team.py (placement), ASSETS_LICENSES.md (finition), out/tenue-reel/ (validation). En cours.

## Supports de compteurs et lisibilité de l’Atelier — 03/12
- Réservés : v3/bikeComputer.ts (supports intégrés et montages), v3/visuals.ts (livrées et validation), v3/garage.ts et garage.css, ui/menu.ts (panneau), ui/account.ts et account.css (connexion), catalogue des livrées et textures associées dans public/models/avatar/v3/, out/tenue-reel/ (validation). En cours.
- Livrées d’origine disponibles : nouveau tools/import_v3_liveries.py, textures de cadre seules et manifeste dans public/models/avatar/v3/liveries, identifiant optionnel dans packages/shared/src/v3Equipment.ts et ride/RideRoom.ts. Génération limitée aux textures compatibles avec les cadres déjà livrés.

### Clôture des chantiers Atelier, connexion et progression — 03/12
- Pédales et compteurs : les 150 vélos du catalogue Réel ont chacun deux pédales et un compteur sur support. Appui des deux chaussures mesuré en selle et en danseuse sur six vélos et les cinq silhouettes, écart maximal de 6 mm sur le Shiv dans l’échantillon. Compteur chrono abaissé de 24 mm. Tige du Limoges Route anthracite jusqu’à l’insertion. Vignettes renouvelées.
- Atelier : ouverture au cadrage demandé, pédalage automatique, sélection de postures selon le vélo, orbite, déplacement et zoom à la souris. Plafond blanc, établi et pneus de rechange refaits. Panneau allégé et entrée « Atelier de pièces » retirée du panneau principal. 46 coloris supplémentaires sur 10 vélos et inscription projetée dans la peinture des trois Limoges Aéro, VTT et Gravel.
- Connexion : marque Allez Robert et personnage entier, dégradé d’origine de la page et fond bleu nuit du jeu pour la fenêtre. Bureau et mobile vérifiés dans Chrome.
- Progression : équipement libre hors courses entre joueurs réels. Choix explicite d’une pièce autorisée avant le départ si nécessaire, vérification en salle par le serveur, déblocages existants et XP sur les sorties de chaque mode. Tests client, serveur et salle réelle locale réussis.
- Captures de contrôle dans out/tenue-reel/. Vérifications TypeScript et diff ciblé réussies. Fichiers libérés. Aucun déploiement.

## Gravure raccourcie du Limoges Aéro — 03/12
- Réservés : apps/client/public/models/avatar/v3/bike/base-tt.glb (transformations des deux pochoirs), v3/visuals.ts et v3/thumbnails.ts (cache Aéro), ASSETS_LICENSES.md (retouche), out/tenue-reel/ (validation). En cours.

## Chargement des vignettes dans l’Atelier Réel — 03/12
- Réservés : v3/thumbnails.ts (cache et catalogue statique), v3/wardrobe.ts et v3/garage.ts si branchement requis, nouveau apps/client/public/models/avatar/v3/previews/ (vignettes), ASSETS_LICENSES.md et out/tenue-reel/ (validation). En cours. Mesure du délai d’affichage des images, sans relevé de temps GPU.

## Titre et aperçu de la fenêtre de connexion — 03/12
- Réservés : apps/client/src/ui/account.css (titre), out/tenue-reel/ (aperçu avec fournisseurs simulés). En cours.

## Réglages distincts Maillot et Cuissard — 03/12
- Réservés : v3/wardrobe.ts (rubriques de la tenue), v3/icons.ts (pictogramme du cuissard), v3/garage.css si nécessaire et out/tenue-reel/ (validation). En cours.

## Profils en haut de l’Atelier — 03/12
- Réservés : apps/client/src/v3/profiles.ts, v3/garage.ts et v3/garage.css (placement et ouverture des profils) et out/tenue-reel/ (validation). En cours.

### Clôture de la gravure Aéro, des vignettes, de la connexion et de la tenue — 03/12
- Aéro : lettrage des deux côtés réduit de 25 % et déplacé de 25 mm vers le pédalier. Capture de contrôle du placement sur le tube avant l’angle.
- Vignettes : 495 WebP produits par le studio du jeu et livrés avec le catalogue Réel, dont les 150 vélos. Casque Giant affiché en moins de 40 ms dans Chrome en développement après ajout des WebP, contre environ 770 ms de prise de vue à froid.
- Connexion : titre 56 px sur bureau, taille adaptée sur mobile. Captures bureau et mobile avec les fournisseurs simulés, sans requête de connexion auprès des fournisseurs.
- Tenue : manches et poches dans Maillot, longueur et couleur dans Cuissard. Profils avec disquette dans l’en-tête fixe, repliés à l’arrivée. Sauvegarde, ouverture et fermeture vérifiées dans Chrome. TypeScript, contrôle du diff ciblé et 37 tests réussis. Fichiers libérés. Aucun déploiement.

## Roues d’origine unies des Limoges — 03/12
- Réservés : apps/client/src/v3/visuals.ts (montage d’origine), v3/thumbnails.ts (cache) et public/models/avatar/v3/previews/ (uniquement les quatre Limoges et index.json), ASSETS_LICENSES.md, out/tenue-reel/ (validation). En cours.
- Terminé en dev : jantes basses anthracite sur Route et Chrono, roues d’origine unies sur Gravel et VTT. Les deux roues aux trois niveaux et le montage manuel Campagnolo ont été vérifiés dans Chrome. Quatre vignettes rafraîchies, TypeScript et 18 tests ciblés réussis. Fichiers libérés.

## Roues aéro du Limoges Chrono — 03/12
- Réservés : apps/client/src/rider/bikes.ts (profil de jante unie dans la bibliothèque), apps/client/src/v3/visuals.ts et thumbnails.ts (montage Chrono et cache), apps/client/public/models/avatar/v3/previews/ (vignette Chrono et index), ASSETS_LICENSES.md, out/tenue-reel/ (validation). En cours.

## Matières du poste de pilotage et de la selle du Limoges Chrono — 03/12
- Réservés : apps/client/public/models/avatar/v3/bike/base-tt.glb (attribution des matières), tools/blender/bikes/finish_limoges_tt.py (nouveau script de finition), cache et vignette déjà réservés au chantier des roues aéro, ASSETS_LICENSES.md, out/tenue-reel/ (validation). En cours.

### Clôture des roues et des finitions du Limoges Chrono — 03/12
- Deux roues aéro noires à jantes de 65 mm par défaut. Choix manuel DT Swiss 50 mm vérifié dans Chrome. Guidon et leviers en carbone satiné, tige et support anthracite, selle noir mat aux trois niveaux. Triangles, sommets, textures du bidon et transformations du GLB vérifiés. Vignette Chrono refaite. TypeScript et 18 tests ciblés réussis. Fichiers libérés.

## Roue lenticulaire arrière du Limoges Aéro — 03/12
- Réservés : apps/client/src/v3/visuals.ts (montage Chrono), v3/thumbnails.ts et public/models/avatar/v3/previews/ (vignette Chrono et index), ASSETS_LICENSES.md, out/tenue-reel/ (validation). En cours.
- Extension demandée : marquages Zipp de la paire chrono du catalogue. Réservé également apps/client/src/rider/bikes.ts pour retirer le réglage de profil devenu redondant.
- Terminé en dev : Zipp 858 à jante haute à l’avant et Zipp Super-9 lenticulaire à l’arrière, avec les marquages du catalogue. Montage d’origine, choix manuel DT Swiss et jantes du Limoges Route vérifiés aux trois niveaux. Vignette et capture refaites. TypeScript et 18 tests ciblés réussis. Fichiers libérés.

## Postures compatibles et retrait des accessoires Réel — 03/12
- Réservés : apps/client/src/v3/garage.ts (postures), v3/visuals.ts (libellés et gants), v3/wardrobe.ts et garage.css (action Retirer), catalogue public base-gear.json, v3/thumbnails.ts et previews/ pour les gants uniquement, ASSETS_LICENSES.md, test/v3poses.test.ts et out/tenue-reel/ (validation). En cours.

## Déplacement de l’établi et des vélos exposés — 03/12
- Réservés : apps/client/src/ui/atelierRoom.ts (mobilier et support), ui/atelier.ts (positions des vélos exposés et lampe de l’établi), out/tenue-reel/ (validation). En cours.
- Suite de la pièce : les outils 3D rejoignent l’établi, les pneus de rechange sont retirés de la scène Réel.

## Écrans d’entrée du jeu cohérents — 03/12
- Réservés : apps/client/index.html (chargement et style partagé), apps/client/src/ui/account.ts, account.css et waitBike.ts (connexion et personnage partagé), out/tenue-reel/ (validation). En cours.
- Suite demandée : conserver la page de connexion et harmoniser uniquement le chargement. Réservés également main.ts (enchaînement au démarrage) et ui/splash.ts (fin du chargement), sans toucher aux autres chantiers de main.ts.

## Correctifs locaux de l’audit — 06/12
- Chantier : ressources du catalogue Réel de l’image serveur, caches du compagnon, échec de sauvegarde Web, bascule des packs et nouvel essai du graphe, retrait des anciens modules sans appel.
- Fichiers réservés : deploy/docker/server.Dockerfile.dockerignore, apps/companion/public/sw.js, apps/client/src/data/history/browserStore.ts, apps/client/src/world/packs.ts, apps/client/test/history.test.ts, graphFetch.test.ts et nouveau packs.test.ts, apps/client/src/game/startGate.ts, gearList.ts et devsim.ts, apps/client/src/world/lands/defaults.ts.
- État : correctifs locaux terminés. TypeScript, 2 181 tests unitaires, suite ciblée de salle, simulation du cache compagnon et contrôle du contexte Docker par BuildKit réussis. Fichiers libérés. Aucun déploiement ni génération de zones.
- Extension : apps/client/src/data/history/index.ts (initialisation uniquement), pour préserver la lecture des anciennes sorties si une migration Web rencontre un quota plein.

## Départ sur itinéraire fixe et code orphelin — 06/12
- Chantier : lancer les itinéraires fixes pendant le chargement du graphe, brancher les cartes dès qu’il arrive, retirer hudPicker, newWorldCard et cockpitFit et leurs fichiers dédiés.
- Fichiers réservés : apps/client/src/main.ts (attente du graphe et carte dans startRide seulement), apps/client/src/hud/hud.ts (exports utilisés uniquement par le sélecteur), apps/client/src/ui/hudPicker.ts et .css, newWorldCard.ts, apps/client/src/rider/cockpitFit.ts, apps/client/test/newWorldCard.test.ts et cockpitFit.test.ts.
- État : terminé localement. TypeScript et 2 175 tests unitaires réussis. Chrome (ports de test attribués, préparation du terrain et des shaders isolée) : itinéraire fixe parti avant la réponse du graphe, carte ouverte après réception ; monde ouvert lancé après réception. Le départ complet en rendu logiciel a dépassé le délai du banc. Fichiers libérés. Aucun déploiement, relevé GPU ni génération de zones.

