# Audit démarrage / UI / performance — « Allez Robert ! »

Périmètre : `apps/client` (index.html, vite.config.ts, src/main.ts, src/ui/, src/hud/, src/i18n/, src/onboarding/, src/audio/, src/game/open.ts, src/world/world.ts, public/).
Méthode : lecture seule du code (glob/grep/read) + mesure des tailles de `public/` (Get-ChildItem). Aucun build ni test exécuté.
Distinction : **[C]** = certitude lue dans le code, **[H]** = hypothèse à mesurer (bundle produit non présent : `apps/client/dist/manifest.json` n'existe pas).

---

## 0. Chiffres clés

| Dossier public/ | Taille | Fichiers |
|---|---|---|
| `worlds/` | **23 119,54 Mo** (22,6 Go) | 97 112 |
| `menu/` | **536,49 Mo** | 32 |
| `models/` | 157,37 Mo | 220 |
| `piper/` | **152,86 Mo** | 7 |
| `__pose/` | 29,56 Mo | 9 |
| `music/` | 28,79 Mo | 10 |
| `voice/` | 27,42 Mo | 1 263 |
| `assets/` | 20,00 Mo | 62 |
| reste (geo, basemap, audio, …) | ~13 Mo | — |
| **TOTAL** | **24 085,48 Mo** | 98 874 |

- **0** TODO/FIXME/HACK/XXX réels dans `apps/client/src` (17 faux positifs : variable `todo`, `C.xxx` d'un shader GLSL, valeur `komDone: 'todo'`).
- **~150** imports statiques en tête de `main.ts` ; **1** seul `import()` dynamique réellement utile (`sharecard`, `cinematic` étant dev-only).
- **~189** occurrences de ternaires i18n inline `getLang() === 'fr' ? … : …`.
- **~30** occurrences de `Intl` / `toLocaleString`.
- **22** occurrences de `alert()` / `confirm()` / `prompt()` natifs.

---

## 1. BLOQUANT

### 1.1 Bundle monolithique : ~150 imports statiques, aucun code splitting
`apps/client/src/main.ts:1-154` — 150+ lignes d'imports statiques qui tirent l'intégralité du moteur et des systèmes :
```ts
import * as THREE from 'three/webgpu';                       // main.ts:4
import { ... } from '@allezrobert/shared';                   // main.ts:5
import { createEngine, onGpuLost, ... } from './engine/renderer.ts'; // main.ts:6
import { GltfRiderAvatar, createAvatar } from './rider/gltfAvatar.ts'; // main.ts:12
import { V3Visual, readV3Equipment } from './v3/visuals.ts'; // main.ts:15-16
import { Peloton, ... } from './game/peloton.ts';            // main.ts:28
import { Multiplayer } from './game/multiplayer.ts';         // main.ts:137
import { VoiceChat, ... } from './game/voice.ts';            // main.ts:138
import { Traffic, loadVehicleModels } from './world/traffic.ts'; // main.ts:135
...
```
Seuls deux `import()` dynamiques existent, l'un dev-only (`./ui/cinematic.ts`, `main.ts:629`), l'autre la carte de partage (`./ui/sharecard.ts`, `main.ts:2610/2614`). Vite n'a aucun `manualChunks` (`apps/client/vite.config.ts:140-150`), et `chunkSizeWarningLimit: 2500` (`vite.config.ts:148`) confirme un budget de chunk assumé à 2,5 Mo.
**Correctif** : basculer en `import()` dynamique les fonctions rarement utilisées (voix LiveKit, reconnaissance MediaPipe, onboarding/tutoriel, partage, admin, cinématiques, V3) et déclarer des chunks (`rollupOptions.output.manualChunks`) pour `three`, `@allezrobert/*`, `@colyseus/sdk`.
**Risque** : premier chargement = tout le JS (three + jeu + SDK réseau) téléchargé et parsé avant le moindre rendu ; pénalise les connexions lentes et les appareils modestes. **[C]**

### 1.2 `@colyseus/sdk` chargé statiquement dans le chunk initial
`apps/client/src/game/companionLink.ts:13` → `import { Client, type Room } from '@colyseus/sdk';`, et `main.ts:62` importe `companion` (donc `companionLink`) statiquement. Le SDK Colyseus (matchmaking/WebSocket) est ainsi embarqué dès le démarrage alors qu'il ne sert qu'à la connexion multijoueur / compagnon.
**Correctif** : `import()` dynamique de `@colyseus/sdk` au moment de `connect()`.
**Risque** : poids JS initial inutilement gonflé par un SDK réseau. **[C]**

### 1.3 Dépendance et assets Piper morts (≈ 150 Mo + 152 Mo de modèles)
`apps/client/package.json:22` → `"@mintplex-labs/piper-tts-web": "1.0.5"` n'est importé **nulle part** dans `src/` (grep `piper|mintplex` → uniquement des commentaires). Les commentaires le confirment :
`apps/client/src/audio/directorVoice.ts:11` — « ni voix Piper locale (ONNX en WebAssembly…) », `apps/client/src/audio/dsLines.ts:6` — « la voix Piper de secours coûtait ≈ 8 % du processeur… ».
Parallèlement, `public/piper/` = **152,86 Mo / 7 fichiers** (2 modèles `en_GB-northern_english_male-medium.onnx` 60,27 Mo et `fr_FR-tom-medium.onnx` 60,57 Mo, `ort-wasm-simd-threaded.wasm` 14,16 Mo, `piper_phonemize.data` 17,24 Mo) n'est référencé par aucun `fetch('/piper/…')` ni import `.onnx`.
**Correctif** : retirer la dépendance du `package.json` et le dossier `public/piper/`.
**Risque** : ~305 Mo (node_modules + public) morts, servis et téléchargés pour rien. **[C]**

---

## 2. IMPORTANT

### 2.1 `public/menu/` : 536 Mo de boucles vidéo en triple format
`apps/client/public/menu/` = 32 fichiers, dont 24 vidéos en 3 codecs (`.mp4` H.264 ~27 Mo, `.webm` VP9 ~29 Mo, `.av1.mp4` ~11 Mo) × 2 styles (réaliste + lowpoly) × 4 saisons. C'est la stratégie de fallback codec de `createMenuVideo` (`main.ts:419-439`).
**Correctif** : servir un seul format dominant (AV1, repli H.264) et générer le VP9/AV1 à la demande, ou héberger les variantes hors du bundle web (comme déjà fait pour les tuiles).
**Risque** : 536 Mo de vidéos dupliquées (même contenu en plusieurs formats). **[C]**

### 2.2 Chaîne d'`await` séquentiels au démarrage
`apps/client/src/main.ts:583-619` enchaîne :
```ts
await spotify.handleRedirect();      // :585
await offerDesktopUpdate();          // :590
await prepareDesktop();              // :592
await installBootZones();            // :594
...
settings.quality = await detectHardwareQuality(); // :605
...
await videoReady;                    // :619  ← preload vidéo, jusqu'à 15 s
const scene = await loadScene(settings); // :625
```
Le préchargement de la boucle vidéo du menu (`menuVideo.preload(settings.season)` avec `maxMs = 15_000`, `main.ts:500/617`) est attendu **avant** `loadScene` : le moteur 3D et le monde n'avancent pas tant que la vidéo n'est pas jouable (ou 15 s écoulées). `loadScene` (`main.ts:190-213`) est lui-même séquentiel (`createEngine` → `loadWorldSource` → `routeForKey`/`firstRoute` → `new World`).
**Correctif** : paralléliser les étapes indépendantes (`Promise.all` : `detectHardwareQuality`, `prepareDesktop`, `installBootZones`, `earlyLogin`, `loadWorldSource` pendant `renderer.init()`), et ne pas bloquer la 3D sur la vidéo (laisser `videoReady` en tâche de fond).
**Risque** : temps jusqu'au menu = somme des latences (réseau + GPU + disque), au lieu du max. **[C]**

### 2.3 `public/worlds/` : 22,6 Go / 97 112 fichiers dans le dépôt
`apps/client/public/worlds/` = 23 119 Mo. Ce n'est **pas** chargé au boot (préchargement par rayon `START_TILE_RADIUS = 1`, `apps/client/src/world/world.ts:45`), et c'est exclu du bundle web par `apps/client/vite.config.ts:80-92` (`excludeWorldTiles`), servi par Caddy depuis un volume (`deploy/Caddyfile:74-81`). Mais le volume dans le dépôt ralentit tout (clone, CI, `Get-ChildItem`).
**Correctif** : sortir les tuiles du dépôt (git-lfs ou volume externe), déjà amorcé via `dist-media/`.
**Risque** : coût de manipulation du dépôt, pas de la startup utilisateur. **[C]**

### 2.4 Erreur de démarrage non localisée
`apps/client/src/main.ts:4164-4168` gère bien l'échec de `boot()` (pas d'écran blanc) :
```ts
boot().catch((err) => { console.error(err); bootError(String(...)); ui.innerHTML = `<div class="loading">Erreur : …</div>`; });
```
mais le texte est **en français uniquement** (`splash.ts:49-55` `bootError` écrit `Erreur : ${message}` en dur). Le WebGPU a par ailleurs un repli WebGL2 automatique (`apps/client/src/engine/renderer.ts:277-288`, `forceWebGL` + `onDeviceLost` → rechargement).
**Correctif** : passer le message d'erreur de boot par i18n.
**Risque** : message d'erreur incohérent avec la langue choisie (mineur, mais c'est la toute première impression en cas d'échec). **[C]**

---

## 3. MOYEN

### 3.1 i18n : 189 ternaires inline, catalogue central minuscule
Le catalogue central `apps/client/src/i18n/index.ts:4-92` ne contient que **90 clés**. Tout le reste est en ternaires dispersés (`getLang() === 'fr' ? … : …`), **~189 occurrences** dans `main.ts` et ~40 autres fichiers (`hud.ts`, `ridepanels.ts`, `tourMenu.ts`, `friendsLogic.ts`, etc.). Les modules utilisent aussi leurs propres dictionnaires `strings({fr},{en})` (typage qui garantit FR=EN, `i18n/index.ts:227`).
**Correctif** : centraliser les chaînes restantes dans le catalogue (ou les dictionnaires de module), supprimer les ternaires dupliqués.
**Risque** : oubli de traduction, doublons, maintenance difficile. **[C]**

### 3.2 Formatage Intl répété, locales incohérentes
~30 occurrences de `Intl` / `toLocaleString`, chacune recréant ses formateurs et alternant locales `'fr-FR'`/`'en-GB'` (ex. `ui/rideRecovery.ts:70-71`, `ui/atelierPanel.ts:208`) et `'fr'`/`'en'` (ex. `hud/climbPanel.ts:96`). `ui/historyPanel.ts:224` reconstruit un `Intl.DateTimeFormat` à chaque appel. Aucun helper central.
**Correctif** : un module de formatage unique (nombres, durées, dates, km) mémorisant les `Intl.*Format`.
**Risque** : incohérences de formatage entre écrans, allocations répétées. **[C]**

### 3.3 Dialogs natifs `alert()` / `confirm()` / `prompt()`
22 occurrences : erreurs et confirmations affichées en boîtes natives (`ui/ridepanels.ts:58` `alert("Enregistrement impossible …")`, `ui/friends.ts:704/726`, `ui/menu.ts:3469/3480/4412`, `ui/hardware-panel.ts` ×5). `prompt()` sert à copier un log (`hardware-panel.ts:586-587`), ce qui casse sur mobile.
**Correctif** : remplacer par les modales stylées déjà présentes (`aria-modal="true"`).
**Risque** : rupture d'expérience visuelle, inutilisable sur tactile. **[C]**

### 3.4 `sourcemap: true` en build de production
`apps/client/vite.config.ts:148` → `build: { target: 'es2022', sourcemap: true, … }`.
**Correctif** : `sourcemap: 'hidden'` ou désactiver en prod.
**Risque** : poids du dist augmenté ; les sources ne sont téléchargées qu'avec DevTools, donc impact limité mais réel sur le disque/l'image. **[C]**

### 3.5 Valeurs par défaut imposées par migration
`apps/client/src/ui/settings.ts:179-189` force `realTime = true` puis `realWeather = true` **une fois** pour tous les profils existants (migration silencieuse) ; `quality: 'high'` (`settings.ts:112`) est heureusement écrasé par `detectHardwareQuality()` au premier lancement (`main.ts:605`). `aiRiders: 4` (`settings.ts:131`) démarre les courses avec 4 IA (coût fps, cf. commentaire `main.ts:1550`).
**Correctif** : ne pas surcharger le choix de l'utilisateur ; vérifier la pertinence de `aiRiders` par défaut.
**Risque** : comportement changé sans consentement explicite, coût graphique initial. **[C]**

---

## 4. MINEUR

### 4.1 Photos de pose de dev dans `public/`
`public/__pose/` = 29,56 Mo / 9 fichiers. Retirées du dist par `installerDiet`/`pruneDist` (`vite.config.ts:95-113`), mais présentes dans le dépôt.
**Correctif** : déplacer hors de `public/` (dossier d'outillage). **[C]**

### 4.2 Deux gestionnaires de menu médias différents
`MENU_BASE` bascule sur `v3Resource('menu')` en style V3 (`main.ts:408-409`) ; les boucles V3 ne sont pas dans `public/menu/` mais servies par `__v3/*` (`deploy/Caddyfile:60-65`). Pas un bug, mais deux chemins de médias à maintenir.
**Correctif** : unifier l'origine des boucles vidéo. **[C]**

### 4.3 Compression / cache : déjà couverts (nuance)
Contrairement à l'hypothèse de départ, compression et en-têtes de cache **sont** configurés côté serveur : `deploy/Caddyfile:22-38` (`encode zstd + gzip 6` sur JSON/JS/wasm/gltf-binary) et `Caddyfile:184-198` (`Cache-Control: immutable` sur `/assets`, `max-age=604800` sur tuiles/menu, `max-age=86400` sur voix/musique/polices). Seul manque : `precompressed gzip` n'est prévu que pour `graph.json` (`Caddyfile:99-101`). **[C]**
**Correctif** : étendre `precompressed` aux autres JSON lourds si besoin.

### 4.4 `world.json` / `graph.json` de zones volumineux
`apps/client/dist/worlds/*/graph.json` existent (grep a montré des `graph.json` mono-ligne très longs, ex. `idf-montereau-fault-yonne`). Servis avec `Cache-Control: max-age=3600` (`Caddyfile:92`). **[H]** à mesurer : tailles réelles des `graph.json`/`world.json`.

---

## 5. Points positifs (à ne pas « corriger »)

1. **Écran de chargement complet** : `index.html:91-100` (`#splash`) + `ui/splash.ts` (`bootStep`/`bootProgress`/`bootDone`/`bootError`) + overlay de sortie avec vraie progression tuiles→shaders→finitions (`main.ts:244-334`, `rideOverlay`). L'« absence d'écran de chargement » n'existe pas.
2. **Gestion d'erreur de démarrage solide** : `boot().catch()` (`main.ts:4164`), repli WebGL2 (`renderer.ts:277-288`), `onDeviceLost` → sauvegarde + reload, garde-fou de compilation à 45 s (`renderer.ts:20-21`, `COMPILE_TIMEOUT_MS`).
3. **Accessibilité clavier/manette réelle** : `ui/focusNav.ts` (navigation spatiale du focus), ~80 attributs `aria-*` / `role` / `aria-modal` / `aria-pressed` dans `ui/menu.ts`, gestion `Escape`/`Enter`/` ` sur les contrôles custom.
4. **États d'attente bien gérés** : boutons `disabled` pendant les requêtes (`rideExports.ts:84-90`, `friends.ts:738`, `menu.ts:4408`, `startCheck.ts:448`), `role="status"` sur l'attente du garage (`menu.ts:2524`), `aria-live` sur les zones annoncées (`menu.ts:3838/4160`).
5. **Chargements lourds déjà différés** : `livekit-client` (`voice.ts:83`), `@mediapipe/tasks-vision` (`likeness.ts:57-59`, `poseCheck.ts:32-34`), `sharecard`, `landmarkEditor`, `komIndex.json` (`menu.ts:3076`) sont en `import()` dynamique. Bon réflexe déjà en place — il ne reste qu'à l'étendre à Colyseus et au gros du jeu.

---

## 6. Hypothèses à mesurer (pas mesurables ici : pas de build autorisé, pas de `dist/manifest.json`)

1. **[H]** Taille réelle du chunk JS initial (three + jeu + Colyseus) — attendu très supérieur à 2,5 Mo vu `chunkSizeWarningLimit: 2500`.
2. **[H]** Temps de `renderer.init()` / `compileScene` sur matériel cible (le commentaire `renderer.ts:265` documente déjà 24–57 s de compilation selon la concurrence).
3. **[H]** Volume réel transféré au premier chargement (menu vidéo 27–31 Mo + modèles + `world.json` de la zone + JS).
4. **[H]** Orphelins dans `public/models/` (220 fichiers) et `public/voice/` (1 263 fichiers) — non vérifiés par référencement.
5. **[H]** Efficacité du gzip sur `.onnx`/`.wasm` (inutile si Piper est retiré, cf. 1.3).
