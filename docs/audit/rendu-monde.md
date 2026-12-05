# Audit performance — Rendu & monde 3D (« Allez Robert ! »)

Périmètre : `apps/client/src/engine/` (perf, quality, renderer, frameStats, pipelineStats, style), `apps/client/src/world/`, `apps/client/src/rider/`, `apps/client/src/v3/`.
Méthode : lecture seule (read/glob/grep), **aucun build/serveur/test exécuté**. Les extraits citent `fichier:ligne` vérifiés.
Légende de certitude : **(a)** certitude issue du code, **(b)** hypothèse à mesurer (F3 / `?perf=1`).

## Synthèse

Le moteur de rendu et le streaming de tuiles sont **déjà très travaillés** : précompilation des pipelines (`renderer.ts` : `compilePass`, `watchNewObjects`, `compileDetached`, `keepPipelines`, `sharedSceneContext`), décodage des tuiles en Web Workers (`tileDecoder.ts`), budget de construction par image (`workQueue.ts`, `WORK_BUDGET_MS = 4 ms`), InstancedMesh généralisé (foule, arbres, herbe, pluie/neige/feuilles, lampadaires, wagons, poussière), matrices figées pour le décor statique (`freezeStatic`, `scene.matrixAutoUpdate=false`), cache de tuiles borné avec dispose propre (`terrain.ts`). Il **n'y a pas de constat bloquant** : aucun point ne fait chuter le jeu à lui seul en régime. Les gisements restants sont des pics ponctuels (fusion/compilation de shader), des allocations par image et quelques caches/fuites bornés.

---

## IMPORTANT

### 1. Matériaux créés par instance de coureur IA → compilation de shader à l'apparition du peloton
- `apps/client/src/rider/gltfAvatar.ts:1303`
```ts
private readonly materials = new Map<string, THREE.MeshStandardNodeMaterial>();
```
- `apps/client/src/rider/gltfAvatar.ts:1553-1570` (par coureur : `makeClothMaterial`/`makeMaterial`/`SkinMaterial` recréés, `applyLookColor` appliqué) :
```ts
let mat = this.materials.get(key);
if (!mat) {
  const tex = key === 'skin' && mpfb ? skinTextures() : null;
  ...
  } else mat = makeMaterial(key, look);
  this.materials.set(key, mat);
}
```
- **Certitude** : (a) pour « un matériau par coureur IA, rien de partagé » ; (b) pour le coût exact. ~15 matériaux × 40 IA ≈ 600 pipelines compilés au premier rendu du peloton → pic « COMPIL. SHADER ×N » (F3).
- **Correctif** : partager les matériaux par « look » (maillot/peau) entre coureurs, ou passer par `riderMid` (couleurs de sommets). **Effort moyen, risque moyen.**

### 2. `LowPolyRider.update()` alloue des dizaines de `Vector3`/`clone()` par image (style low poly)
- `apps/client/src/rider/lowPolyRider.ts:292`
```ts
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
```
- `apps/client/src/rider/lowPolyRider.ts:212-220` (`solveTwoBone` : 3 `new THREE.Vector3` par appel) et `1453-1550` (`hip.clone()`, `this.ground.clone()`, `new THREE.Vector3()`, `v3(...)` appelés des dizaines de fois par membre, par image).
```ts
const dir = new THREE.Vector3().subVectors(target, root);
...
const bend = new THREE.Vector3().copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
```
- **Certitude** : (a) ; contraste avec `gltfAvatar.ts:446-461` qui poolise déjà.
- **Impact** : dizaines d'allocations/frame/coureur → pression GC récurrente (style low poly uniquement). (b) à quantifier au profileur Chrome.
- **Correctif** : vecteurs de travail au niveau module (comme `_handY`/`_handZ` déjà présents `lowPolyRider.ts:223-224`). **Effort faible, risque faible.**

### 3. Fusion de toute une tuile de bâtiments en un seul appel insécable (pic de chargement)
- `apps/client/src/world/buildings.ts:1392-1405`
```ts
if (!parts.length || this.tiles.has(tile.id)) return;
if (chimneyTops.length) this.chimneys.set(tile.id, new Float32Array(chimneyTops));
yield;
const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false);
```
- **Certitude** : (a) pour la structure (le `yield` découpe la boucle de construction, mais la fusion finale est un seul appel JS atomique) ; (b) pour l'ampleur.
- **Impact** : une saccade par tuile dense (village ≈ 200 bâtiments → 600-2000 géométries × 8 attributs concaténées d'un coup) : 5-40 ms. Contredit l'intention du commentaire `buildings.ts:1052-1054`.
- **Correctif** : fusionner par tranches de N géométries avec un `yield` entre chaque, ou garder les sous-maillages non fusionnés pour la passe d'ombre. **Effort faible, risque faible.**

### 4. Shader de bâtiment lourd + `DoubleSide` partout → coût GPU des villages
- `apps/client/src/world/buildings.ts:1043` (et `buildingsLowPoly.ts:227`)
```ts
m.side = THREE.DoubleSide;
```
- `apps/client/src/world/buildings.ts:755-764, 841-850` (interior mapping embarqué) et `620, 901, 921, 928-957` (multiples `mx_noise_float`/`hash` par pixel).
- **Certitude** : (a) pour le code ; (b) pour le coût réel.
- **Impact** : pas de coût CPU JS, mais poste « GPU » dominant en ville. `DoubleSide` désactive le back-face culling sur tout le maillage fusionné (murs pleins) → ~doublement du coût fragment sur les murs ; interior mapping + bruits évalués par pixel.
- **Correctif** : faces orientées (murs = solides fermés) au lieu de `DoubleSide`, et LOD/`nearDetail` plus agressif sur `facadeDepth`. **Effort moyen, risque moyen.**

### 5. Matériau de terrain recréé par tuile → variantes de shader compilées à chaud
- `apps/client/src/world/terrain.ts:708`
```ts
const material = this.createMaterial(textures, ortho, edge);
```
- `apps/client/src/world/terrain.ts:926-928` : `createMaterial` fait `new THREE.MeshStandardNodeMaterial()` par tuile, et le graphe TSL diffère selon `ortho` (`977-999`), `edge` (`947-948`) et `groundDetail` (`1035-1037`).
- **Certitude** : (a) pour « matériau/graphe recréé par tuile » ; (b) pour le coût de compilation.
- **Impact** : 2 à 4 variantes de WGSL générées à la première apparition de chaque variante → saccade de quelques dizaines de ms (mesurable : cause « COMPIL. SHADER »). Le code documente déjà le décodage ortho (5-13 ms, `terrain.ts:689-691`) mais pas la compilation.
- **Correctif** : préchauffer chaque variante hors écran au chargement, ou figer un graphe unique avec un nœud de texture « ortho/edge » nul partagé (les textures splat restent par tuile via `userData` comme `orthoNode` `terrain.ts:982`). **Effort moyen, risque faible.**

### 6. `terrain.add()` : raster splat + textures + matériau exécutés d'un bloc, hors budget d'image
- `apps/client/src/world/terrain.ts:682-708`
```ts
private add(tile: LoadedTile, lod: number, geometry?: THREE.BufferGeometry): void {
  if (this.disposed) return;
  if (!tile.splat) tile.splat = rasterizeSplat(tile, this.activeRoute);
  const textures = this.splatTextures(tile);
  ...
  const edge = this.roadEdge ? this.roadEdgeTexture(tile) : null;
  if (edge) textures.push(edge);
  const material = this.createMaterial(textures, ortho, edge);
```
- `apps/client/src/world/splat.ts:166-173` : 10 × `getImageData` 256² (262 Ko lus par canal), plus `fieldParcelRaster` (`terrain.ts:182`) et `roadEdgeTexture` 512² (`terrain.ts:908-916`, déjà chronométré).
- **Certitude** : (a) — `add()` est appelé depuis un générateur différé (`terrain.ts:511-523`), mais ces appels synchrones ne sont pas découpés : un seul pas de `work.pump(WORK_BUDGET_MS)` (`world.ts:422`) peut dépasser largement le budget.
- **Impact** : plusieurs dizaines de ms en une image par tuile construite (saccade « chargement de tuile »).
- **Correctif** : découper `add()` en étapes de générateur (raster, textures, accotements, matériau), ou déplacer raster splat + champ de distance dans un worker. **Effort moyen, risque moyen.**

### 7. `RoadHeightField.surfaceAt` : double balayage de toutes les tuiles, par entité, par image
- `apps/client/src/world/roadHeight.ts:67-74`
```ts
surfaceAt(x: number, z: number, nearY: number): number {
  const custom = this.customSurface?.(x, z);
  if (custom !== undefined && Number.isFinite(custom)) return custom;
  const minD = this.scan(x, z, nearY, Infinity);
  return Number.isFinite(minD) ? this.scan(x, z, nearY, minD + TIE) : Number.NaN;
}
```
- `apps/client/src/world/roadHeight.ts:103-110` : `scan` itère `this.tiles.values()` en entier (une grille spatiale par tuile, `grid.get(k)`), donc O(tuiles chargées) par requête.
- **Certitude** : (a) — appelé 2×/image pour le coureur (`main.ts:3482-3483`) et via `roadPose` par véhicule/fantôme/coureur (`peloton.ts:956`, `cyclists.ts:438`, `traffic.ts:754`, `ghost.ts`, `multiplayer.ts`, `pacer.ts`, `raceMoto.ts`).
- **Impact** : chemin CPU logique le plus chaud de la boucle : 10⁴-10⁵ accès `Map`/image avec ~25-50 tuiles chargées et 100+ entités (sans allocation, mais CPU pur).
- **Correctif** : index global unique (`Map<cellule, Seg[]>` partagé) au lieu d'une grille par tuile → O(1) par requête. **Effort faible, risque faible.**

### 8. Coureurs V3 : recherche linéaire de clip + allocations par frame
- `apps/client/src/v3/animation.ts:105`
```ts
const found = keys.findIndex(key => key.frame >= frame);
```
- `apps/client/src/v3/visuals.ts:1749/1771/1782` : `exists`/`clipForBike`/`this.clips.find` balayent tout le tableau de clips (4-8 scans) par coureur par frame, et `clipForBike` reconstruit l'objet `variants` (`visuals.ts:244-255`, ~20 littéraux de tableaux) à chaque appel.
- **Certitude** : (a) — `sampleFrame` est appelé par `sampleV3` depuis `update`, par os et par frame.
- **Impact** : CPU + GC récurrents avec 40 coureurs V3 ; (b) à mesurer.
- **Correctif** : hoister `variants` + une `Map` nom→clip ; index incrémental ou dichotomie pour `findIndex`. **Effort faible, risque faible.**

### 9. `castShadow=true` sur toutes les pièces des modèles V3 (vélo + coureur + équipement)
- `apps/client/src/v3/visuals.ts:698-699`
```ts
mesh.castShadow = true;
```
- **Certitude** : (a) — appliqué à toutes les pièces, sans tri par taille.
- **Impact** : passe d'ombre gonflée à 40 coureurs (chaque pièce redessinée dans chaque cascade). (b) à mesurer via Alt+1 et le compteur d'appels de dessin.
- **Correctif** : ne caster que les grandes pièces, ou piloter par `quality.shadowRiders`/taille. **Effort moyen, risque faible.**

### 10. `riderLight` : cache de géométries jamais libéré (fuite sur la session)
- `apps/client/src/rider/riderLight.ts:31` : `geometryCache` sans `dispose` ni compteur de références (contrairement à `riderMerge`/`riderMid`).
- **Certitude** : (a) — ~1,5-2 Mo GPU par tenue/échelle distincte, jamais rendu.
- **Correctif** : ajouter un `dispose`/refcount au cache. **Effort faible, risque faible.**

### 11. `applyLod` : changement de `geometry` + `computeBoundingSphere()` à chaque bascule de LOD
- `apps/client/src/world/vegetation.ts:739-743`
```ts
if (geo) mesh.geometry = geo;
mesh.material = this.materialFor(kind, mesh);
mesh.castShadow = lod === 0;
mesh.receiveShadow = lod === 0;
mesh.computeBoundingSphere();
```
- **Certitude** : (a) — coût documenté dans le fichier (`vegetation.ts:647-651` : « ≈ 10 ms » par bloc, « plus d'une demi-seconde figée » si une centaine bascule d'un coup ; déjà amorti par `LOD_PER_FRAME = 2`).
- **Précision** : `applyLod` ne touche pas `instanceMatrix` (pas de recréation de matrices). Le coût est (1) `mesh.geometry = geo` → reconstruction du render object WebGPU à l'image suivante, et (2) `computeBoundingSphere()` qui boucle sur **toutes** les instances (O(count) `getMatrixAt` + `applyMatrix4`).
- **Impact** : la sphère est **recalculée à chaque aller-retour** de LOD alors que les positions d'instances sont fixes — un joueur qui oscille autour du seuil de 40 m (`vegetation.ts:1460`) repaye ce coût en boucle.
- **Correctif** : mettre la sphère en cache par `(chunk.key, lod)`, ou la calculer une fois par chunk pour les 3 LOD. **Effort faible, risque faible.**

### 12. `addSeededTile` synchrone : aucun budget par image (chemin non-LiDAR)
- `apps/client/src/world/vegetation.ts:1316-1319` et `1338`
```ts
*addTileSteps(tile: LoadedTile): Generator<void> {
  if (tile.features.realVegetation) yield* this.addRealTileSteps(tile);
  else this.addSeededTile(tile);
}
```
- **Certitude** : (a) — `addSeededTile` est une méthode **void** (pas un générateur), donc la boucle `for (let i = 0; i < tries; i++)` (`:1338`) s'exécute d'un coup, là où `addRealTileSteps` fait `yield` tous les 256 arbres (`vegetation.ts:1116`).
- **Impact** : `tries ≈ (tile.size²/100) × treeDensity × 0.45` (`:1324`) ≈ 4 500 itérations par tuile de 1 km à densité 1, chacune avec ~9 `splatAt` + `fbm` + `heightAt` + `roadAvoidance`/`buildingAvoidance` → **2-5 ms synchrones** par tuile semée. (b) à mesurer au chargement d'une tuile non-LiDAR.
- **Correctif** : transformer `addSeededTile` en générateur qui `yield` tous les N essais (miroir du chemin réel). **Effort faible, risque faible.**

---

## MOYEN

### 13. `computeVertexNormals` générique sur le maillage de voirie d'une tuile
- `apps/client/src/world/network.ts:950-964`
```ts
g.setIndex(index);
g.computeVertexNormals();
g.computeBoundingSphere();
```
- **Certitude** : (a) — exécuté d'un bloc sur routes/trottoirs/décalques de la tuile ; `terrain.ts:798-799` note que l'équivalent terrain coûtait « ≈ 75 ms par tuile en qualité haute ».
- **Correctif** : normales par bande dans la boucle (comme le terrain, différences centrées). **Effort moyen, risque faible.**

### 14. `castShadow` sur des petits objets (stores, garde-corps de pont)
- `apps/client/src/world/network.ts:574-580` et `587-593` : `mesh.castShadow = true` sur `props` et `railings` (objets fins) → projetés dans toutes les cascades.
- **Correctif** : limiter `castShadow` aux objets volumineux, ou distance au-delà de laquelle ils ne projettent plus. **Effort faible, risque faible.**

### 15. `PolyRoads.update` : allocations + tri + bascule `castShadow` chaque image
- `apps/client/src/world/polyRoads.ts:131-158`
```ts
for (const b of this.built.values()) if (b.posts) b.posts.castShadow = Math.hypot(b.cx - focus.x, b.cz - focus.z) < SHADOW_M + CELL_M / 2;
...
const k = `${gx}_${gz}`;
...
found.sort((a, b) => a.d - b.d);
```
- **Certitude** : (a) — appelé chaque image (`world.ts:483`) : ~49 clés chaîne + tableau + tri par image, recalcul de `castShadow` sur chaque maillage.
- **Correctif** : clé numérique pré-calculée (`gx*65536+gz`), et ne recalculer `castShadow`/tri que sur franchissement de seuil de distance. **Effort faible, risque nul.**

### 16. `PolyRoads` : un maillage (et appel de dessin) par case bâtie
- `apps/client/src/world/polyRoads.ts:215-258` : jusqu'à 3 `Mesh` (paint/posts/faces) par case, matériaux partagés mais pas fusionnés au-delà de la case.
- **Impact** : dizaines d'appels de dessin supplémentaires en zone urbaine (b). **Correctif** : fusionner par matériau au-delà de la case ou instancier poteaux/balises. **Effort moyen, risque faible.**

### 17. `leanSide` parcourt tous les bâtiments par appentis — O(n²)
- `apps/client/src/world/flatRoofs.ts:26-38` : scan linéaire complet de `centres` (appelé `buildings.ts:1213`) sans index spatial.
- **Correctif** : réutiliser une grille spatiale (comme `FootprintIndex`). **Effort faible, risque faible.**

### 18. `roadDistance`/`streetWall` sans index spatial, requêtés mur par mur
- `apps/client/src/world/buildings.ts:335-348` et `355-375` : scan linéaire de tous les segments de voies proches à chaque requête.
- **Correctif** : grille de segments de voies par tuile (comme `routeAxis`). **Effort moyen, risque faible.**

### 19. `paint()` alloue 5 `Float32Array` par partie de bâtiment
- `apps/client/src/world/buildings.ts:168-191` : `col`/`acc`/`info` + tampons par sommet, pour murs/toit/chant/acrotère de chaque bâtiment.
- **Impact** : ~60 Mo de `Float32Array` éphémères par tuile dense → pression GC au chargement. **Correctif** : tampons réutilisés par tuile. **Effort faible, risque faible.**

### 20. `traffic` : `curvatureAt`/`sampleRaw` retourne un nouvel objet par appel
- `apps/client/src/world/traffic.ts:657-658` (et `track.ts:130-136`)
```ts
for (let k = 0; k <= 40; k += 8) kappa = Math.max(kappa, Math.abs(this.track.curvatureAt(((v.d + v.sens * k) % L + L) % L, v.cruise)));
```
- **Certitude** : (a) — `sampleRaw` renvoie un nouvel `{x,y,z}` à chaque appel → ~50-150 allocations/image (6 échantillons × 2-6 véhicules).
- **Correctif** : écrire dans un objet de travail réutilisé. **Effort faible, risque nul.**

### 21. `vehiclePaint`/`traffic.repaint` : un matériau par véhicule → variantes de shader à chaud
- `apps/client/src/world/traffic.ts:390-403` et `vehiclePaint.ts:71/96` : cache local par véhicule → chaque véhicule fabrique son `MeshStandardNodeMaterial` (colorNode custom ou clone).
- **Correctif** : cache global (fichier, couleur)→matériau (comme `lowPolyVehicles.ts:526/567`). **Effort faible, risque faible.**

### 22. `Crowd` sans `dispose()` : textures GPU jamais libérées
- `apps/client/src/world/crowd.ts:93-103, 309-344` (`CanvasTexture`) et `crowdRealistic.ts:110, 121` (`DataTexture` VAT/mask) — pas de `dispose`, `main.ts:1647` fait `new Crowd` par sortie.
- **Certitude** : (a) pour l'absence de dispose ; (b) pour l'impact selon le cycle de vie (plusieurs sorties/session).
- **Correctif** : ajouter `dispose()` (textures + géométries). **Effort faible, risque faible.**

### 23. `farmAnimals` : un clone skinné + `AnimationMixer` + draw call + `castShadow` par animal
- `apps/client/src/world/farmAnimals.ts:148/164/199-249` : pas d'instanciation (skinning GPU requis), chaque animal est un mesh séparé.
- **Correctif** : fusionner les maillages statiques, ou borner le nombre d'animaux animés. **Effort moyen, risque moyen.**

### 24. `fileWorld.loadTile` : horizon et corrections en attente sur le fil principal
- `apps/client/src/world/fileWorld.ts:79-80` (boucle de décodage d'horizon bloquante), `113-116` (`loadBuildingVisual`/`loadApurVegetation` en `await` séquentiel après le décodage, sans budget par image).
- **Certitude** : (a) — les fetchs réseau sont déjà parallélisés, mais le décodage/attente reste sur le fil principal.
- **Correctif** : décoder l'horizon hors fil principal, lancer `loadBuildingVisual` avant le décodage de la tuile. **Effort moyen, risque faible.**

### 25. `visuals.ts` : `updateMatrixWorld(true)` forcé chaque frame sur tout le sous-arbre
- `apps/client/src/v3/visuals.ts:1583` : force le recalcul des matrices du vélo+coureur V3 à chaque frame.
- **Correctif** : ne le forcer qu'après une modification réelle de pose. **Effort faible, risque faible.**

### 26. `thumbnails.ts` : URL objet + render targets + caches jamais purgés
- `apps/client/src/v3/thumbnails.ts:322` (`URL.createObjectURL` jamais révoqué), `63/271` (render targets jamais disposés), `64/65` (`riders`/`done` jamais purgés).
- **Correctif** : `revokeObjectURL` + `dispose` + bornes/LRU. **Effort faible, risque faible.**

### 27. Végétation : `removeTile` dispose incomplètement les tampons d'instances GPU
- `apps/client/src/world/vegetation.ts:1407-1422` : `mesh.dispose()` ne libère pas `instanceMatrix`/`instanceColor` (attributs portés par le mesh, pas par la géométrie ; `InstancedMesh.dispose` ne fait que `Object3D.dispose` + `morphTexture.dispose` dans three.js 0.186.1).
- **Impact** : pour ~178 000 arbres réels, la silhouette lointaine porte ~2 Mo (`farParams`) + ~11 Mo de matrices, plus ~60 blocs — si non libérés au déchargement, fuite GPU au fil des cycles charger/décharger. (b) à mesurer.
- **Correctif** : disposer explicitement `mesh.instanceMatrix`/`instanceColor` dans `removeTile` (sans toucher géométries/matériaux partagés). **Effort faible, risque faible.**

### 28. Imposteurs d'arbres `castShadow = true`
- `apps/client/src/world/ezTreeNear.ts:369-370`
```ts
impostor.castShadow = true;
impostor.receiveShadow = true;
```
- **Certitude** : (a) pour le flag ; (b) pour le coût. L'imposteur est un seul `Mesh` instancié (`CAP_IMPOSTOR = 5000` × 4 essences ≈ 20 000 cartes) → rendu dans chaque cascade d'ombre, surcoût GPU de surdessin des cartes transparentes.
- **Correctif** : `castShadow` seulement dans la bande de distance utile (60-200 m), ou abaisser le cap d'imposteurs projetant. **Effort faible, risque faible.**

### 29. `edgeAt` : ~16 sondes raster par arbre (génération)
- `apps/client/src/world/treeShape.ts:154-164`, appelé `vegetation.ts:1178` : 8 directions × 2 sondes (`forestAt` + `roadAt`) = 16 `splatAt` par arbre.
- **Impact** : ~2,8 M `splatAt` par tuile de 178 000 feuillus — déjà étalé par le `yield` tous les 256 arbres, mais allonge la génération. **Correctif** : mémoriser par cellule raster, ou ne calculer que si le voisinage LiDAR le justifie. **Effort moyen, risque faible.**

---

## MINEUR

### 30. `fetchTile` balaye tout le cache à chaque appel
- `apps/client/src/world/terrain.ts:632-642` : `for (const [k, c] of this.cache) if (now - c.t > CACHE_MS) this.cache.delete(k);` à chaque `fetchTile` (et `prefetch` appelle `fetchTile` pour chaque tuile de l'anneau).
- **Correctif** : n'évincer que quand `size > CACHE_MAX` (déjà fait) ou sur échantillon temporel. **Effort trivial, risque nul.**

### 31. `junctionNear` recrée des `Set` à chaque appel
- `apps/client/src/world/terrain.ts:387-392` : `SKIP` et `mine` alloués à chaque appel. **Correctif** : `SKIP` en constante de module, `mine` recalculé seulement si `routeId` change. **Effort trivial, risque nul.**

### 32. `heightAt` relit `getAttribute('position')` à chaque appel
- `apps/client/src/world/terrain.ts:437` + `1665-1668` : recherche d'attribut par nom sur un chemin « des milliers d'appels d'affilée » (`terrain.ts:408`). **Correctif** : mémoriser le `BufferAttribute` dans `TileEntry`. **Effort trivial, risque nul.**

### 33. Rétention : cache de tuiles décodées (splat + orthoBlob) borné à 48
- `apps/client/src/world/terrain.ts:265-267, 636-643` : `CACHE_MAX=48`, borné + éviction (pas une fuite), mais ~10-30 Mo RAM conservés. **Correctif** : libérer `splat`/`orthoBlob` des tuiles au-delà d'un anneau. **Effort faible, risque faible.**

### 34. Atlas de panneaux jamais disposé
- `apps/client/src/world/polyRoadAtlas.ts:270, 322` : `CanvasTexture` 1024² conservée à vie (`PolyRoads.dispose` ne la libère pas). **Correctif** : disposer + `cache=null` dans `dispose()`. **Effort trivial, risque nul.**

### 35. Bâtiments : double fusion (volumes) et singletons jamais disposés
- `apps/client/src/world/buildings.ts:1300` puis `1395` : les murs de volumes sont fusionnés puis re-concaténés. `buildings.ts:494/1422` : `railMaterial`/`LazyTexture` jamais disposés (borné à la session). **Correctif** : pousser directement dans `parts` ; `dispose` unique au changement de monde. **Effort faible, risque nul.**

### 36. `setupLightingModel = () => new FacadeLightingModel(...)` alloue à chaque appel
- `apps/client/src/world/buildings.ts:1025` : (b) fréquence d'appel dépend de three.js ; si appelé à chaque (re)compilation, micro-allocations. **Correctif** : mémoriser une instance. **Effort nul, risque nul.**

### 37. Panneaux (`signs.ts`) : un matériau + `CanvasTexture` par panneau
- `apps/client/src/world/signs.ts:128, 165` : `new MeshStandardNodeMaterial({ map: signTexture(...) })` par panneau/plaque (une texture 512² par nom). Peu de panneaux (landmarks + lacets), donc mineur. **Correctif** : atlas ou cache par nom. **Effort faible, risque nul.**

### 38. Abords low poly : un Mesh/géométrie par borne km + `Map` sans limite
- `apps/client/src/world/roadsideLife.ts:201, 157` : `kMaterials` sans borne ni dispose. **Correctif** : borner/disposer. **Effort faible, risque nul.**

### 39. Vestiaire/garage : O(n²) + allocations dans `filter()`/`fillBikes()`
- `apps/client/src/v3/wardrobe.ts:627`, `v3/garage.ts:826` : (a) event-driven, pas par frame. **Correctif** : indexer. **Effort faible, risque nul.**

### 40. `farmAnimals` : `Map` `coats` jamais purgée
- `apps/client/src/world/farmAnimals.ts:121`. **Correctif** : purge au changement de monde. **Effort trivial, risque nul.**

### 41. Caches de textures non bornés (casquettes, logos, plaques, marquages)
- `apps/client/src/rider/cap.ts:182` (materialCache + `CanvasTexture` 1024²/512² jamais disposés), `jerseyPattern.ts:34-35`, `bikes.ts:104`, `lowPolyRider.ts:496`. **Correctif** : LRU + dispose. **Effort faible, risque faible.**

### 42. Fuites/recompilations mineures (rider)
- `apps/client/src/rider/jerseyPattern.ts:199-227` (DataTexture pois jamais disposée), `gltfAvatar.ts:1778-1782` (plaque de cadre non libérée), `livery.ts:143` (`needsUpdate=true` à chaque `set`, recompile au garage), `gltfAvatar.ts:1931-1932` (allocation objet/image, coureur proche). **Correctif** : dispose/mémorisation. **Effort faible, risque faible.**

### 43. Allocations par image groupées (foule/trafic/cyclistes)
- `apps/client/src/world/crowd.ts:707` (`positionAt` sans out), `791-792` (spread tableaux), `traffic.ts:723` (`riders.map`+spread), `traffic.ts:782` (`audible flatMap`), `trafficSpacing.ts:64` (`filter`+`sort`), `cyclists.ts:340` (`[player, ...others]`) et `257-265`. **Certitude** : (a) ; coût faible, GC récurrent. **Correctif** : réutiliser des tampons. **Effort faible, risque nul.**

### 44. `traffic.narrowAt` : `Array.find` linéaire
- `apps/client/src/world/traffic.ts:589-590` : préférer `track.widthAt` (dichotomie + cache). **Effort faible, risque nul.**

### 45. Trains : `carGeometry()` même en LOW_POLY + tri/join périodique
- `apps/client/src/world/trains.ts:61, 189` : construction inutile en low poly ; `map/sort/join` toutes les 3 s. `crowd.ts:631` : `base.slice()`/`Float32Array.from`/`clone` au swap des personnages réalistes (pic mid-run). **Correctif** : garde `LOW_POLY`, tampons. **Effort faible, risque nul.**

### 46. Environnement : allocations par image (2 objets + 1 clone + 1 littéral)
- `apps/client/src/world/environment.ts:328` (`rainyWeather` alloue `{...w}` seulement s'il pleut), `434` (`pal.hemiGround.clone().multiplyScalar(lit)` à chaque frame), `435` (`rainyWeather(...)` + littéral d'options `{sky, sunDir, clouds, ground, horizon}` à chaque frame).
```ts
const ground = pal.hemiGround.clone().multiplyScalar(lit);
if (!this.skyLight.update(renderer, { sky: this.sky, sunDir: this.sunDir, clouds: rainyWeather(this.state.weather).clouds, ground, horizon: pal.fog })) return;
```
- **Certitude** : (a) — le clone et le littéral sont construits avant l'early-return de `skyLight.update` (qui ne recapture que quelques fois/heure). **Correctif** : couleur de travail au module + réutiliser l'objet d'options. **Effort trivial, risque nul.**

### 47. `lowPolySky.update` : 3 `new THREE.Color` par frame (style low poly)
- `apps/client/src/world/lowPolySky.ts:99, 100, 105`
```ts
this.zenith.value.copy(sky).lerp(new THREE.Color('#5aa6ea'), 0.35 * daylight);
...
this.cloudTint.value.setRGB(1, 1, 1).lerp(new THREE.Color('#9aa3ad'), Math.max(0, cover - 0.3)).multiplyScalar(0.15 + 0.85 * daylight);
```
- **Correctif** : constantes de module. **Effort trivial, risque nul.**

### 48. `world.update` : chaîne `ft.join('_')` reconstruite chaque frame
- `apps/client/src/world/world.ts:426`
```ts
const ft = this.terrain.tileCoord(focus.x, focus.z);
const key = ft.join('_');
```
- **Correctif** : comparer les deux entiers (`ft[0] !== lastTx || ft[1] !== lastTz`) au lieu de construire une chaîne. **Effort trivial, risque nul.**

### 49. `packs.packFile` : `JSON.parse` de localStorage à chaque lecture de fichier de tuile
- `apps/client/src/world/packs.ts:347` → `packStale` (`276-282`) → `packState` → `installed()` (`94-101`) fait `JSON.parse(localStorage.getItem(KEY))` à chaque `worldFetch` (grille, JSON, ortho, APUR, index visuel) en web.
- **Correctif** : mémoriser `installed()` avec invalidation explicite. **Effort faible, risque nul.**

### 50. `vegetation.drainLod` : un `Set` alloué par frame
- `apps/client/src/world/vegetation.ts:1305`
```ts
const waiting = new Set<string>();
```
- **Certitude** : (a) — `drainLod` est appelé chaque image (`update`) mais sort immédiatement quand `pendingLod` est vide (`:1295`). Allocation + parcours de `realFar` seulement pendant les transitions. **Correctif** : réutiliser un `Set` de travail. **Effort trivial, risque nul.**

### 51. `generateGrassBlock` : `.slice()` par bloc généré
- `apps/client/src/world/grassPlacement.ts:275` : copie `scratchXz.slice(...)` + `scratchMats.slice(...)` par bloc neuf (blocs en cache ensuite, `grass.ts:276`). **Correctif** : stocker offset+longueur dans le scratch partagé. **Effort faible, risque faible.**

### 52. `ezTreeNear` : ~20 matériaux TSL créés à la construction
- `apps/client/src/world/ezTreeNear.ts:289-364` : 5 matériaux TSL × 4 essences ≈ 20 programmes (dont l'imposteur avec `atan`/`screenCoordinate`), compilés au premier rendu. **Impact** : pic « COMPIL. SHADER ×n » une fois par construction. **Correctif** : préchauffer hors écran au chargement. **Effort faible, risque nul.**

---

## Points déjà sains (à ne pas « corriger »)

- **Précompilation des pipelines** : `renderer.ts` (`compilePass`, `watchNewObjects`, `compileDetached`, `keepPipelines`, `sharedSceneContext`) vise `pipelineStats.sync == 0` en sortie.
- **Décodage des tuiles en Web Workers** : `tileDecoder.ts` (2 workers, copie structurée, transfert des altitudes), repli propre sans worker.
- **Budget de construction par image** : `workQueue.ts` (`pump(WORK_BUDGET_MS)`), terrain et bâtiments découpés en générateurs (`buildGeometrySteps`, `addTileSteps`).
- **InstancedMesh généralisé** : foule (`crowd.ts:578/613/653/680`), arbres (`vegetation.ts:1226/1246/1394`), herbe (`grass.ts:205`), pluie/neige/feuilles (`weather.ts`, 100 % GPU, zéro alloc/frame), lampadaires (`streetLamps.ts:111`), wagons (`railways.ts:152`), poussière/fumée (sprites instanciés GPU).
- **Décor statique figé** : `freezeStatic` (`world.ts:610`), `scene.matrixAutoUpdate=false` (`renderer.ts:308`).
- **Déchargement propre des tuiles** : `terrain.ts:532-541` (géométrie + matériau + textures + `ImageBitmap.close()`), `network.removeTile` dispose les géométries, `buildings.removeTile` nettoie tout.
- **Cache de tuiles borné** : `terrain.ts` `CACHE_MS`/`CACHE_MAX` + éviction ; index spatiaux en `WeakMap` (`lowPolyKit.ts:206-207`) libérés avec la tuile.
- **Coureurs réalistes** : géométries partagées entre coureurs, LOD 3 niveaux, `riderMerge`/`riderMid`/`riderLight`, ombres coupées côté réaliste (`RIDER_CAST_SHADOWS=false`, `gltfAvatar.ts:84`), matrices des branches masquées sautées.
- **Végétation** : un seul matériau partagé par espèce (pas de variante par instance), `instanceMatrix.needsUpdate` posé seulement à la construction/rebuild, chemins chauds sans allocation (`Vegetation.update` court-circuité à 40 m, `GrassField.update` = `Math.hypot` + `focus.set`), régénération d'herbe budgétée (`GRASS_TRIES_PER_FRAME=6000`).

---

## Méthode de mesure recommandée (perf-budget)

1. F3 + `?perf=1` : lire la limite (« GPU » / « CPU préparation du rendu » / « CPU logique ») et les 5 dernières saccades avec cause.
2. `COMPIL. SHADER ×N` au départ de sortie → constats 1, 5, 21, 52 ; en ville → 4.
3. Saccade « chargement de tuile » → constats 3, 6, 12, 13, 19.
4. Limite « CPU logique » en peloton → constat 7 (surfaceAt) puis 2, 8, 20, 23.
5. Limite « GPU » en forêt → constats 4, 11, 28.
6. Corriger **une seule chose**, remesurer au même endroit, noter l'écart (ms, appels de dessin, triangles) avant de passer au suivant.
