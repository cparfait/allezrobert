# Audit complet — Allez Robert !

> Audit demandé le 2026-12-02 : « étudier tout pour rendre l'application plus fonctionnelle, rapide et performante ».
> Périmètre couvert : client (`apps/client`, 443 fichiers TS, 118 407 lignes), serveur (`apps/server`, 8 845 lignes),
> compagnon (`apps/companion`, 3 638 lignes), paquets partagés (`packages`, 44 937 lignes), outils (`tools/terrain`, 16 980 lignes),
> build (Vite, Tauri), déploiement (Caddy, Docker), CI, données et dépôt.
>
> **Comment ce rapport est fait** : mesures réelles quand c'était possible (typecheck, suite de tests, tailles, composition
> des bundles via les sourcemaps, lecture du code) ; le reste vient de quatre audits détaillés, annexés. Chaque constat
> porte sa preuve. Les constats marqués **(vérifié)** ont été relus ligne à ligne ; les autres viennent des annexes et
> n'ont pas été rejoués.
>
> **Ce qui n'est pas couvert** : aucune mesure GPU (F3 / `?perf=1`) n'a été faite — d'autres sessions travaillent en
> parallèle et une mesure lancée ici aurait faussé les leurs (règle 6 de `CLAUDE.md`). Les chiffres d'image des annexes
> sont donc des **hypothèses à mesurer**, pas des résultats.
>
> Annexes détaillées, versionnées avec ce rapport :
> [`docs/audit/rendu-monde.md`](audit/rendu-monde.md) (52 constats) ·
> [`docs/audit/boucle-jeu.md`](audit/boucle-jeu.md) (14) ·
> [`docs/audit/reseau-serveur.md`](audit/reseau-serveur.md) (20) ·
> [`docs/audit/demarrage-ui.md`](audit/demarrage-ui.md) (10).

---

## 0. Résumé exécutif

L'application est **en meilleur état que ce que laisse craindre sa taille** : la vérification des types passe sans une
seule erreur, 2 335 tests sur 2 344 passent, le code de production n'a **aucun** `console.log`, aucun `@ts-ignore`, aucun
`catch {}` vide et aucun `TODO` réel, la gestion d'erreur WebGPU → WebGL2 est faite, la physique et les caméras
n'allouent rien par image, l'instanciation et le décodage des tuiles en worker sont en place, et le serveur est propre
côté sécurité (aucune injection SQL, aucun IDOR constaté). Le travail de performance a déjà été fait là où il compte :
il ne reste **aucun constat bloquant** côté rendu ni côté serveur.

Quatre gisements restent, par ordre de rentabilité :

1. **Deux anomalies prouvées, à corriger tout de suite** (P0) : le catalogue des montées livré avec le jeu n'a pas été
   régénéré depuis l'ajout du Val des Lanternes (test rouge, et le « Défi KOM » ignore ce monde) ; et le test de charge
   du serveur échoue sur un seuil de latence calé trop court (p99 51,96 ms contre 20 ms exigés), ce qui rend la CI rouge
   au hasard.
2. **Le démarrage télécharge ≈ 3,9 Mo de JavaScript avant d'afficher quoi que ce soit** (P1) : `main` 1 559 Ko +
   `account` 1 514 Ko + `runtime-inline` 543 Ko + `style` 287 Ko, tous préchargés par `index.html`, plus 221 Ko de CSS.
   Le SDK Colyseus (et `msgpackr`, et `ws`) est dans ce lot alors qu'il ne sert qu'à rejoindre une salle ou à appairer un
   téléphone ; `public/piper/` (153 Mo) est un vestige d'une voix Piper supprimée et reste dans `public/`.
3. **Chaque `pnpm build` copie 22,6 Go de tuiles dans `dist/` pour les supprimer ensuite** (P1) : Vite copie tout
   `public/` puis `excludeWorldTiles` retire les tuiles à la fin. Ajouté à `sourcemap: true` en production, c'est du temps
   machine et du disque pour rien à chaque build et à chaque publication.
4. **Quelques défauts serveur réels mais peu graves** (P1/P2) : requêtes SQL lancées depuis le tick 10 Hz de la salle,
   `POST /efforts` en N inserts, `facing`/`separation` en O(n²) par tick, limiteur de débit qui se vide entièrement
   au-delà de 10 000 clés, upload de `.fit` sans quota par compte.

Côté image et boucle de jeu, les gains restants sont **réels mais modestes** : le coût par image vient des appelants
(peloton, multi, HUD) à petit `n` (6 à 20 coureurs), pas d'un goulot unique. À traiter après les quatre points ci-dessus,
et seulement avec une mesure F3 avant/après.

---

## 1. Mesures de départ (état réel, pas une estimation)

| Mesure | Valeur | Comment |
| --- | --- | --- |
| Vérification des types (client) | **0 erreur** (`tsc -p apps/client/tsconfig.json` → exit 0) | exécuté |
| Suite de tests | 264 fichiers, **2 335 OK**, **2 KO**, 3 ignorés, 4 todo, 33 s | `pnpm test` |
| Banc simulation serveur | **0,46 ms/tick** pour 20 coureurs (10 humains + 10 IA) ≈ 217 sorties de 20 coureurs par cœur à 10 Hz | test `load.test.ts` |
| Instantané réseau | **366 o** en msgpack contre 6 219 o en objets complets (×17), 3,6 Ko/s par coureur | test `load.test.ts` |
| JS impatient (build existant) | `main` 1 559 Ko + `account` 1 514 Ko + `runtime-inline` 543 Ko + `style` 287 Ko ≈ **3,9 Mo** ; CSS 221 Ko | `apps/client/dist` + `index.html` |
| Chargé à la demande (bien) | `vision_wasm_internal` 13,2 Mo, `livekit-client` 520 Ko, `komIndex.json` 126 Ko | `dist/assets` |
| `apps/client/public/` | `worlds` **22,6 Go** (97 112 fichiers, tuiles non versionnées), `menu` 536 Mo, `models` 157 Mo, `piper` **153 Mo**, `__pose` 30 Mo | mesure disque |
| `dist/` après build | 1 538 Mo (les tuiles ont été copiées puis supprimées) | mesure disque |
| Dépôt `.git` | **2 401 Mo** | mesure disque |
| Hygiène du code | 0 `@ts-ignore`, 0 `catch {}` vide, 0 `console.log` en code de prod, 18 `as any`, 43 `TODO/FIXME`, **124 `.catch(() => undefined)`** | `grep` |

---

## 2. Ce qui va bien — à ne pas « corriger »

Le risque d'un audit est de casser ce qui marche. Ces points sont bons et vérifiés :

- **Écran de démarrage réel** : HTML inline + `ui/splash.ts` avec progression tuiles → compilation des shaders → finitions,
  et Robert qui pédale en `transform` (hors fil principal pendant la compilation des shaders). Beau travail.
- **Repli et perte de GPU** : `engine/renderer.ts` gère WebGPU → WebGL2 et `onGpuLost`.
- **Zéro allocation par image** dans `packages/physics` (`stepRider`, `AiRider.update`, `DraftCalculator.compute`) et dans
  `game/cameras.ts`. Le coût éventuel vient des appelants.
- **Tuiles décodées en worker** (`tileDecoder`, `tileWorker`), budget de temps par image (`workQueue.ts`), `freezeStatic`,
  caches bornés avec `dispose` propre dans `terrain.ts`, `WeakMap` dans `lowPolyKit.ts`, `weather.ts` 100 % GPU.
- **Le HUD est déjà bridé à 10 Hz** et utilise `setHtml`/`cached()` (mini-carte, profil) au lieu de réécrire le DOM.
- **Le serveur est propre** : format d'instantané compact (~25 o/coureur), Colyseus utilisé correctement (pas d'état
  réécrit, `onMessage` enregistrés une fois, `maxMessagesPerSecond`), aucune injection SQL, aucun IDOR, aucun secret loggé.
- **La physique est documentée et testée** (Martin et al. 1998, 14 paramètres, valeurs de référence dans les tests).
- **Caddy est déjà réglé finement** : zstd + gzip ciblés (dont `application/wasm` et `model/gltf-binary`), `immutable` sur
  `/assets/*`, cache court sur les modèles, `no-store` sur les 404 de tuiles, en-têtes de sécurité posés.
- **`livekit-client` et `@mediapipe/tasks-vision` sont déjà en `import()` dynamique** ; `komIndex.json` aussi.

---

## 3. À corriger

### 3.1 Prouvé cassé (P0, à faire aujourd'hui)

**A1 · Le catalogue des montées ignore le Val des Lanternes** *(vérifié)*
`apps/client/src/data/komIndex.json` contient **90 zones**, les itinéraires publiés en produisent **91** : `val-des-lanternes`
manque (`npx tsx apps/client/scripts/kom-index.ts` n'a pas été relancé depuis le commit `6f16a668` qui ajoutait ce monde).
Conséquences mesurées : le test `apps/client/test/komCatalog.test.ts:43` échoue ; et dans le jeu, la fenêtre **Défi KOM**
(`ui/menu.ts:3086`) ne liste aucune montée de ce monde tant que le joueur ne l'a pas chargé une fois (c'est alors
`localStorage['ar.komIndex']` qui comble le trou, `ui/menu.ts:1823`). Aucune autre divergence : les 90 autres zones sont
identiques au calcul.
*Correctif* : relancer le générateur et committer le seul `komIndex.json`. Effort : 1 min. Risque : nul — mais à faire
quand aucune autre session ne modifie `public/worlds/*/routes/`, sinon le fichier fige leur travail en cours.

**A2 · Le test de charge du serveur échoue au hasard** *(vérifié)*
`apps/server/test/load.test.ts:93` exige `stats.p99Ms < 20`. Mesure de cette session : p50 **2,38 ms**, moyenne **4,58 ms**,
p99 **51,96 ms** — un unique tick lent sur ~85 suffit à faire échouer l'assertion, parce que sur 8 s à 10 Hz il n'y a que
80 échantillons : le p99 *est* le maximum. Machine chargée (quatre audits en parallèle) ou simple pause de ramasse-miettes,
et la CI devient rouge sans qu'il y ait de régression.
*Correctif* : mesurer sur ≥ 500 ticks (50 s) et après 1 s d'échauffement, ou remplacer le p99 par un quantile calculé sur
une fenêtre glissante, et garder `p50 < 10 ms` comme vraie garde. Effort : 20 min. Risque : faible — attention à ne pas
affaiblir le test au point qu'il ne détecte plus une régression (garder aussi le débit `minRate > 8 Hz`, qui est le bon
indicateur).

### 3.2 Démarrage et poids téléchargé (P1)

| # | Constat | Preuve | Correctif | Effort |
| --- | --- | --- | --- | --- |
| B1 | **≈ 3,9 Mo de JS avant le premier rendu utile.** Le chunk `account` (1 514 Ko, 100 modules dont `msgpackr`, `ws`, `three`) est préchargé par `index.html` parce que `ui/account.ts` est importé à la fois statiquement (`main.ts:118`) et dynamiquement (`game/ghost.ts:188,204`, `game/efforts.ts:69`) : Rollup en fait un chunk à part, chargé tout de suite. | `index.html` de `dist` + sourcemaps | Regrouper : importer `ui/account.ts` une seule fois (statique) et supprimer les `await import('../ui/account.ts')`, puis découper par gros domaine (`manualChunks` : `three`, `monde`, `menu`) plutôt que par accident d'import. | 0,5 j |
| B2 | **Le SDK Colyseus est dans le chargement initial** : `@colyseus/sdk` importé statiquement dans `net/RideNetClient.ts:16` et `game/companionLink.ts:13`. Or il ne sert qu'à rejoindre une salle ou à appairer un téléphone — jamais en solo. | import statique | `const { Client } = await import('@colyseus/sdk')` dans `connect()` / `join()`. | 2 h |
| B3 | **153 Mo de Piper mort dans `public/`** : la voix Piper a été retirée du jeu (« ni voix Piper locale », `audio/directorVoice.ts:8-13`, `audio/dsLines.ts:6`) ; plus aucun code ne lit `/piper/*`. Le dossier est gitignoré mais **rien dans `pruneDist` (`scripts/installerDiet.ts:14`) ne le retire de `dist/`** : un build frais le copie. Et `@mintplex-labs/piper-tts-web` est en `dependencies` alors que seul `tools/piper/fetch-piper.mjs` l'utilise. | `grep` + `installerDiet.ts` | Supprimer `public/piper/`, passer la dépendance en `devDependencies` (ou la retirer avec le script), ajouter `piper/` à `pruneDist` comme filet. | 30 min |
| B4 | **Le build copie 22,6 Go pour rien** : Vite copie tout `public/` dans `dist/`, puis `excludeWorldTiles` supprime `dist/worlds/*/tiles` à la fin (`vite.config.ts:80-92`). | mesure disque | `build.copyPublicDir: false` + un plugin qui copie `public/` en excluant `worlds/*/tiles` (et `piper/`), en gardant le cas `AR_BUNDLE_TILES=1`. | 2-3 h |
| B5 | `sourcemap: true` en production web (`vite.config.ts:148`) : 7,9 Mo de `.map` pour `account`, 5,8 Mo pour `main`, servis publiquement. `chunkSizeWarningLimit: 2500` masque l'avertissement qui aurait signalé B1. | `vite.config.ts:148` | `sourcemap: mode === 'development' \|\| AR_DESKTOP === '1'`, et redescendre `chunkSizeWarningLimit` vers 800 pour que l'outil serve à nouveau de garde-fou. | 15 min |
| B6 | **Attentes séquentielles au démarrage** : `await spotify.handleRedirect()` → `await offerDesktopUpdate()` (jusqu'à 6 s hors ligne) → `await prepareDesktop()` → `await installBootZones()` → `await videoReady` (boucle du menu, jusqu'à 15 s) avant `loadScene`. | `main.ts:583-625` | `Promise.all` sur les trois premières (aucune ne dépend d'une autre), et lancer `loadScene` (moteur + catalogue) **pendant** le téléchargement de la vidéo, qui n'a pas besoin de la 3D. | 0,5 j |
| B7 | `loadScene` enchaîne `loadWorldSource` puis l'init du moteur (`main.ts:190-213`) alors qu'ils sont indépendants. | annexe | `const [src, engine] = await Promise.all([...])`. | 1 h |
| B8 | `public/menu/` = 536 Mo, chaque boucle existant en 3 codecs (mp4 / av1 / webm). | mesure disque | Garder H.264 + AV1 (le repli Windows « N » existe déjà) et ne plus générer le VP9, ou servir le codec négocié. | 2 h |

### 3.3 Rendu et image (P1/P2 — **à mesurer avant de toucher**)

Aucun constat bloquant : les mécanismes coûteux (workers, instanciation, budget par image, compilations préchauffées)
sont déjà là. Les 10 constats les plus rentables de l'annexe [`rendu-monde.md`](audit/rendu-monde.md) :

| # | Constat | Fichier:ligne | Correctif |
| --- | --- | --- | --- |
| C1 | Un jeu de matériaux par coureur → variantes de shader compilées à chaud | `rider/gltfAvatar.ts:1553` | Partager les matériaux par « look » entre coureurs (≈600 pipelines évités) |
| C2 | Recherche linéaire d'entité sur toutes les tuiles pour `heightAt` | `world/roadHeight.ts:67` | Un index global unique au lieu d'un balayage O(tuiles) |
| C3 | `Vector3`/`clone()` alloués par image par coureur low-poly | `rider/lowPolyRider.ts:292` | Pooler les vecteurs de travail au niveau module |
| C4 | Fusion finale de tuile en une seule passe | `world/buildings.ts:1395` | Découper en lots budgétés sur plusieurs images |
| C5 | Variantes de matériau de terrain compilées à l'arrivée | `world/terrain.ts:708` | Préchauffer/figer les variantes hors écran |
| C6 | `add()` de tuile fait raster + textures + accotements d'un coup | `world/terrain.ts:682` | Étapes budgétées (budget par image déjà présent ailleurs) |
| C7 | `variants` et `Map` nom→clip reconstruits à chaque frame | `v3/visuals.ts:1749` | Hoister hors de la frame |
| C8 | `findIndex` linéaire par clip | `v3/animation.ts:105` | Index incrémental |
| C9 | `DoubleSide` global sur les bâtiments | `world/buildings.ts:1043` | Faces orientées |
| C10 | Sphère de LOD recalculée | `world/vegetation.ts:739` | Cache par chunk |

**Ordre conseillé** : mesurer d'abord (F3 + `?perf=1`, en pré-réglage `high`, même endroit, même fenêtre), puis C1
(compilations = saccades de 100 ms, les pires), puis C2/C3, et laisser C4-C10 pour un second passage.

### 3.4 Boucle de jeu et HUD (P2 — petit `n`, gain réel mais modeste)

Détail : [`boucle-jeu.md`](audit/boucle-jeu.md). L'honnêteté impose de dire que ces allocations portent sur 6 à 20 objets
par image : c'est de la pression sur le ramasse-miettes, pas un goulot. À faire après 3.2/3.3.

| # | Constat | Fichier:ligne | Correctif |
| --- | --- | --- | --- |
| D1 | `filter`/`map`/`sort` + `indexOf` O(n²) par coureur et par image **(vérifié)** | `game/peloton.ts:684,706-713,722,758-772` | Tableaux de travail réutilisés, `indexOf` supprimé, tri hors boucle |
| D2 | Tableau des coureurs distants réalloué par image | `game/multiplayer.ts:313` | Réutiliser le tableau |
| D3 | `{...r}` par coureur distant par image | `net/frame.ts:15` | Muter l'objet existant |
| D4 | Tableaux de travail alloués dans la frame | `main.ts:3321-3379` | Tableaux au niveau module |
| D5 | Écritures DOM non gardées malgré le bridage à 10 Hz | `hud/hud.ts:1171-1215` | Généraliser `setText` (ne toucher que si la valeur change) |
| D6 | Graphe de séance redessiné à chaque tick | `hud/hud.ts:963-982` | Calque fixe |
| D7 | Profil du monde ouvert réalloué | `hud/hud.ts:1846-1867` | `cached()`, sans tableau `pts` |
| D8 | Buffer `power3s` recalculé | `game/ride.ts:482-483` | Buffer circulaire + valeur mémorisée |
| D9 | `airDensity` recalculée par coureur | `game/peloton.ts:724,907` | Cache par tranche d'altitude |
| D10 | Écouteurs jamais retirés au démontage | `hud/hud.ts:762`, `main.ts:471-474` | Retirer dans `teardown` |

### 3.5 Serveur, réseau et sécurité applicative (P1/P2)

Détail : [`reseau-serveur.md`](audit/reseau-serveur.md). Aucun constat bloquant ; rien d'exploitable trouvé.

| # | Constat | Fichier:ligne | Correctif | Gravité |
| --- | --- | --- | --- | --- |
| E1 | **Le limiteur de débit se vide entièrement** au-delà de 10 000 clés : un attaquant qui fait varier la clé efface l'état de tout le monde (vérifié) | `http/middleware.ts:113` | Purger les clés expirées au lieu de `clear()` | sécurité, faible |
| E2 | Upload de `.fit` (8 Mo) sans quota par compte | `http/api.ts:243` | `RateLimiter` + quota de stockage | abus, faible |
| E3 | `GET /rides/code/:code` public sans limite de débit | `http/api.ts:594` | Limite par IP | énumération, faible |
| E4 | Requêtes SQL (efforts, KOM) lancées depuis le tick 10 Hz | `ride/RideRoom.ts:531-537` | File d'attente + `INSERT` groupé | important |
| E5 | `POST /efforts` : un `INSERT` séquentiel par segment | `http/api.ts:464-476` | Un `INSERT` multi-lignes | important |
| E6 | `facing`/`aiLateral`/`separation` en O(n²) par tick | `ride/simulation.ts:1197-1202` | Index spatial, un balayage | important |
| E7 | `present` refiltre un tableau 3-4× par tick | `ride/simulation.ts:389-391` | Calculer une fois par `step()` | moyen |
| E8 | `snapBuf` réutilisé entre ticks | `ride/RideRoom.ts:200`, `packages/shared/src/net.ts:580` | Double tampon | moyen |
| E9 | `/admin/users` charge toute la table puis `slice(0,500)` | `http/admin-routes.ts:197-240` | `LIMIT`/`OFFSET` en SQL | moyen |
| E10 | `pendingAggregates` sans index sur `aggregates_at` | `db/training.ts:358-365` | Index partiel | moyen |

### 3.6 Qualité, outillage, dépôt

- **`pnpm lint` ne vérifie rien** (aucun paquet n'a de script `lint`) — déjà noté dans `docs/A_FAIRE.md:70`. C'est la
  cause racine de plusieurs constats ci-dessus (imports dynamiques oubliés, tailles de chunk non surveillées).
  *Correctif* : ESLint plat + `typescript-eslint` sur `apps/*/src` et `packages/*/src`, avec deux règles maison :
  `no-restricted-syntax` sur `catch` silencieux et une règle « import statique d'un paquet lourd interdit hors `main.ts` ».
- **124 `.catch(() => undefined)`** : la panne silencieuse est le mode d'échec par défaut du client. Les plus gênants
  sont dans le réseau, l'audio et le compagnon (`companionLink`, `multiplayer`, `spotify`, `voice`) où l'utilisateur voit
  « rien ne se passe ». *Correctif* : journal de diagnostic déjà existant (`ar.diag` ?) ou au minimum `console.warn`
  préfixé, plutôt qu'un `undefined` muet.
- **`.git` = 2,4 Go** : clone lent pour un dépôt public, dû à l'historique des gros binaires (assets, modèles). Pas à
  corriger maintenant, mais à trancher avant l'ouverture du code (licence open source prévue) : `git filter-repo` sur
  les `public/models`, `public/menu`, `public/music` — décision à prendre avec l'utilisateur.
- **CI (`.github/workflows/ci.yml`)** : types + tests + builds + images Docker, c'est solide. Manquent : le `typecheck`
  de `apps/desktop`, un budget de taille de bundle qui échoue au-delà d'un seuil, et la publication des résultats de test.
- **Configuration de production « non testée »** : `deploy/Caddyfile` contient quatre réglages marqués « étude du 21/11 —
  non testé, à valider au prochain déploiement » (compression `model/gltf-binary`, `Content-Security-Policy`, en-têtes de
  cache des fichiers non hachés, `precompressed gzip` des `graph.json`). Je n'ai pas pu les vérifier d'ici (pas de TLS
  sortant dans cet environnement) : **à contrôler une fois à la main** avec `curl -sI | grep -E 'content-encoding|cache-control'`.
- **Fichiers énormes** : `ui/menu.ts` 5 821 lignes (301 Ko), `main.ts` 4 168 lignes, `hud/hud.ts` 2 056 lignes. Ce n'est
  pas un problème de performance (ils sont compilés), c'est un problème de revue et de risque de régression : c'est là
  que les autres sessions se marchent dessus. Extraction progressive en modules (`menu.koms.ts`, `menu.worlds.ts`,
  `hud.ride.ts`…) à faire au fil de l'eau, pas en un chantier dédié.
- **i18n** : 90 clés centralisées dans `i18n/index.ts` contre ≈189 ternaires `getLang() === 'fr' ? … : …` en ligne.
  Fonctionnellement ça marche, mais l'anglais est partiel par construction et invisible pour un traducteur.

---

## 4. Plan proposé (lots livrables)

**Lot 1 — remettre la CI au vert (≈ 1 h)**
A1 (régénérer `komIndex.json`), A2 (fiabiliser le test de charge), B5 (`sourcemap` en dev seulement, seuil de chunk
redescendu). Vérification : `pnpm test` 100 % vert, build affiche à nouveau l'avertissement de taille.

**Lot 2 — alléger et accélérer le démarrage (≈ 1,5 j)**
B1, B2, B3, B6, B7. Vérification : `index.html` de `dist` ne précharge plus `account` ; poids impatient mesuré avant/après ;
`performance.mark` du démarrage (`ar:modèles prêts`, `ar:paysage compilé`) comparés sur trois lancements à froid.

**Lot 3 — build et dépôt (≈ 0,5 j)**
B4, B8, plus `piper/` dans `pruneDist`. Vérification : temps de `pnpm build` et taille de `dist/` avant/après.

**Lot 4 — image (≈ 2 j, mesure obligatoire)**
C1 puis C2, C3. Un endroit de référence (village dense + forêt + montée), `?perf=1`, F3, p95 et pire image notés dans le
message de commit. Une optimisation qui ne bouge pas la mesure est retirée.

**Lot 5 — serveur (≈ 1 j)**
E1, E4, E5, E6, E10. Vérification : le test de charge (fiabilisé au lot 1) et un `EXPLAIN ANALYZE` sur les requêtes touchées.

**Lot 6 — boucle de jeu et HUD (≈ 1 j)**
D1 à D9, mesurés au profileur Chrome (onglet Performance) sur une sortie chargée en IA.

---

## 5. Protocole de mesure (à respecter, sinon les chiffres ne veulent rien dire)

1. Mesurer sur **build de production** ou application de bureau, pas en `pnpm dev`.
2. Fenêtre et préréglage fixes (`high`), onglet au premier plan, même endroit et même heure dans le monde.
3. Lire le **95e centile et le pire**, pas la moyenne (`engine/perf.ts`), et la cause des saccades notée par F3
   (`COMPIL. SHADER`, chargement de tuile, ramasse-miettes).
4. Une seule correction par mesure, note de l'écart dans le message de commit.
5. **Prévenir les autres sessions** avant toute mesure GPU (`CLAUDE.md`, règle 6).

---

## 6. Ce que je n'ai pas pu vérifier ici

- **Les en-têtes de production** (compression, cache, CSP) : l'accès HTTPS sortant échoue dans cet environnement
  (`schannel: SEC_E_NO_CREDENTIALS`). À valider à la main.
- **Les mesures GPU** : refusées volontairement pour ne pas fausser celles des autres sessions.
- **Le comportement en navigateur** (temps de démarrage réel, premières images) : pas de navigateur pilotable ici ; les
  chiffres de démarrage de ce rapport sont des **poids de fichiers**, pas des durées.
- **Le matériel réel** (KICKR, Assioma, TICKR, ANT+, Direct Connect) : hors de portée, voir `docs/HARDWARE_TEST.md`.

---

## 7. Fichiers réservés par d'autres sessions (non modifiés par cet audit)

Relevé dans `.claude/SESSIONS.md` au moment de l'audit — **aucun fichier de code n'a été modifié**, seuls ce rapport et
ses annexes ont été ajoutés. Les lots ci-dessus devront éviter ou négocier ces fichiers :

- Session « Coureurs Réel refaits depuis les modèles Zwift (V3→Réel) », **en cours** : `engine/style.ts`, `v3/visuals.ts`,
  `game/v3Crowd.ts`, **`game/peloton.ts`**, **`game/ghost.ts`**, **`game/multiplayer.ts`**, `game/pacer.ts`,
  `world/cyclists.ts`, `ui/atelier.ts`, `ui/startRider.ts`, lignes rider/V3 de **`main.ts`**.
- Session « Corrections Poly » (non commitée) : `game/cameras.ts`, `apps/companion/src/map.ts`, `world/asphalt.ts`,
  `world/network.ts`, `world/road.ts`, `ui/historyPanel.*`, `packages/fit/src/*`.
- Fichiers déjà modifiés et non commités par d'autres : `avatar-test.ts`, `direction.ts`, `onboarding.ts`,
  `lowPolyRider.ts`, `world/*` (crowd, cyclists, finishBanners, polySites, road, roadHeight, roadsideLife, traffic, world),
  `scripts/installerDiet.ts`, `packages/shared/src/track.ts`.

**Conséquence pratique** : D1 (peloton), D2 (multiplayer) et une partie de D4 (main.ts) sont dans des fichiers réservés —
à traiter avec la session V3, ou après son commit. Les lots 1, 3 et 5 ne touchent aucun fichier réservé.
