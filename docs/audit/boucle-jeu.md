# Audit performance — boucle de jeu, logique, HUD

**Périmètre** : `apps/client/src/main.ts`, `apps/client/src/game/*`, `apps/client/src/hud/hud.ts`, `apps/client/src/ui/*`, `packages/physics/src/*` (appelés à 60 Hz).
**Méthode** : lecture statique uniquement (glob/grep/read), aucun build/test exécuté. Chaque constat porte `fichier:ligne` + extrait, l'impact attendu, le correctif et le risque/effort. Les « certitudes » sont lues dans le code ; les « hypothèses » sont à confirmer au profileur (F3 / onglet Performance).

**Rappel du budget** (skill `perf-budget`) : 16,7 ms/image à 60 fps ; regarder le p95 et le pire, pas la moyenne. Ici on ne mesure pas : on signale le *travail et les allocations par image* qui sont les causes usuelles de saccades GC.

---

## Constats classés par gravité

### Gravité ÉLEVÉE — allocations par image (GC, saccades)

#### 1. `Peloton.update` alloue massivement à 60 Hz (chemin solo, N coureurs IA)
`apps/client/src/game/peloton.ts` — appelé chaque image par `main.ts:3306`.

Extraits fautifs (tous dans `update`, lignes 657–845) :

```ts
// peloton.ts:684 — filter + sort à chaque image
const dropped = this.riders.filter((r) => !r.uturn.active && player.distM - r.state.distM > 60).sort((a, b) => a.state.distM - b.state.distM)[0];
// peloton.ts:706-709 — tableau de N+1 objets + map
const all = [
  { distM: player.distM, lateralM: player.lateral, speedMs: player.speedMs },
  ...this.riders.map((r) => ({ distM: r.state.distM, lateralM: r.uturn.active ? 100 : r.lateral, speedMs: r.uturn.active ? 0 : r.state.speedMs })),
];
const factors = this.draft.compute(all);
// peloton.ts:713 — copie + tri
const order = [...this.riders].sort((a, b) => b.state.distM - a.state.distM);
// peloton.ts:722 — indexOf O(n) par coureur (O(n²) par image)
r.draft = r.uturn.active ? 0 : (factors[this.riders.indexOf(r) + 1] ?? 0);
// peloton.ts:758-759 — filter + spread par coureur
const peers = this.riders.filter((x) => x !== r && !x.uturn.active && (!double || this.lanes.laneOf(x.id) === myLane));
for (const o of [...peers.map((x) => ({ distM: x.state.distM, ... })), { distM: player.distM, ... }]) { ... }
// peloton.ts:769-773 — tableau reconstruit par coureur
const sameWay: LaneBody[] = [
  { id: 'player', ... },
  ...peers.map((x) => ({ id: x.id, ... })),
  ...ambient,
];
// peloton.ts:724 / 907 — objet env alloué par coureur par image
const env = { airDensity: airDensity(s.y, 14), windSpeedMs: this.headWindMs };
```

- **Impact** : pour ~20 équipiers, des dizaines d'allocations d'objets/tableaux par image à 60 Hz, en plus du coût CPU `indexOf`/`filter`/`sort` en O(n²) par coureur. C'est le goulot CPU « logique » le plus probable en sortie solo avec peloton (à mesurer au profileur).
- **Correctif** : réutiliser des tableaux de travail au niveau de l'instance (`all`, `peers`, `sameWay`, `order`), remplacer `indexOf` par un index stocké (ou l'index du `forEach`), sortir `order`/`dropped` du corps de `update` (recalcul seulement quand l'ordre change), et réutiliser un `env` pré-alloué (l'altitude et le vent changent lentement — `airDensity` peut être recalculé à basse fréquence).
- **Risque/effort** : effort moyen (toucher la boucle cœur du peloton) ; risque de régression logique modéré → à faire avec les tests IA/aspiration et re-mesure.

#### 2. `Multiplayer.render` : nouveau tableau + objet par coureur distant à chaque image
`apps/client/src/game/multiplayer.ts:311-316`, `apps/client/src/net/RideNetClient.ts:466-476`, `apps/client/src/net/frame.ts:10-15`.

```ts
// RideNetClient.ts:467-475
const out: InterpolatedRider[] = [];
...
for (const id of latest.byId.keys()) { const r = this.buffer.sample(id, serverNow); if (r) out.push(r); }
return out;
// multiplayer.ts:313-316
const riders = this.net.getAllInterpolated()
  .filter((r) => r.id !== this.net.selfId && !this.net.roster.get(r.id)?.loading)
  .map((r) => toRouteFrame(r, this.track.length, !!this.track.route.loop, refM));
// frame.ts:15
return { ...r, unwrappedM: u, lap, distM: loop ? u - lap * lengthM : u, lateralM: -r.lateralM };
```

- **Impact** : `mp.render` est appelé chaque image (`main.ts:3361`, `remoteRiders = mp ? mp.render(...) : []`) et renvoie un tableau frais + un objet par coureur distant (spread dans `toRouteFrame`). En groupe/course avec beaucoup de coureurs, c'est une source d'allocations constante à 60 Hz.
- **Correctif** : réutiliser un tableau de sortie mutable (les `InterpolatedRider` sont ensuite consommés par `traffic.update`/`hud.update`/séparation), et écrire les champs transformés dans l'objet au lieu du spread (ou retourner un objet pré-alloué par coureur).
- **Risque/effort** : effort moyen ; attention aux consommateurs qui gardent des références (ils n'en gardent pas : consommation synchrone dans l'image). Re-mesurer en salle multi.

#### 3. Allocations par image dans `frame` (main.ts), hors HUD
`apps/client/src/main.ts` — boucle `frame` (3156–3767).

```ts
// main.ts:3321-3333 — séparation des coureurs : filter/map/tableaux chaque image
const mobile = peloton.riders.filter((r) => !r.uturn.active && !peloton.isParked(r));
const ais: Body[] = mobile.map((r) => { ... return { distM: ..., lateral: ..., ... }; });
const far: Body[] = remoteRiders.filter((r) => r.dir === ride.dir).map((r) => ({ ... }));
separateRiders([me, ...ais, ...far], roadHalfM(track.route.roadWidthM), dt);
// main.ts:3351 — cyclistes d'ambiance
cyclists.update(dt, { ... }, engine.camera, peloton.riders.filter((r) => !r.uturn.active).map((r) => ({ distM: ..., ... })), ride.dir);
// main.ts:3375-3379 — trafic
traffic?.update(dt, ride.state, [
  { distM: ride.state.distM, ... },
  ...peloton.riders.map((r) => ({ distM: ..., ... })),
  ...remoteRiders.map((r) => ({ distM: ..., ... })),
], ride.dir);
// main.ts:3552 — moto/écarts (seulement si raceMoto/raceGaps)
const groups = ... raceGroups([{ distM: ride.state.distM, me: true }, ...peloton.riders.filter((r) => !r.uturn.active).map((r) => ({ distM: r.state.distM }))]) : null;
// main.ts:3574-3578 — générateur recréé à chaque image
updateNearFade(dt, engine.camera, rig.mode === 'free' ? null : shownPos, (function* () {
  for (const r of peloton.riders) yield r.avatar.root;
  if (mp) yield* mp.roots();
  if (cyclists) yield* cyclists.roots();
})());
```

- **Impact** : plusieurs allocations d'objets/tableaux par image même en solo (séparation, trafic, cyclistes). Le générateur `updateNearFade` est recréé chaque image alors qu'un itérateur stable suffirait.
- **Correctif** : tableaux de travail réutilisables au niveau de `frame` (bornés par le nombre max de coureurs), et un itérateur pré-créé (ou une simple boucle sur les racines) pour `updateNearFade`.
- **Risque/effort** : effort moyen ; le générateur est trivial à supprimer. Mesurer l'écart GC.

#### 4. `RideSession.update` : spreads et ring-buffer `power3s`
`apps/client/src/game/ride.ts`.

```ts
// ride.ts:372 — spread à chaque image si cadence simulée (simulateur/invité)
this.inputs = { ...this.inputs, cadence: target > 0 ? this.simCadence + Math.sin(this.simBeat * 0.7) * 1.5 : 0 };
// ride.ts:496 — spread quand le Crr change (revêtement/pluie)
params: this.crr === this.params.crr ? this.params : { ...this.params, crr: this.crr },
// ride.ts:482-483 — push + shift O(n) à 60 Hz (~180 entrées)
this.power3s.push({ t: clock, w: this.inputs.watts });
while (this.power3s.length && (this.power3s[0] as { t: number }).t < clock - 3000) this.power3s.shift();
```

- **Impact** : allocations ponctuelles (cadence simulée, changement de revêtement) + `shift()` O(n) sur `power3s` chaque image, et `watts3s()` (l.309-312) qui `reduce` sur ~180 entrées. Faible isolément, mais cumulé.
- **Correctif** : muter `this.inputs.cadence` directement (pas de spread), pré-allouer le `params` alternatif, et remplacer `power3s` par un buffer circulaire (index tête) pour éviter le `shift`. Cacher `watts3s()` (voir constat 9 : il est appelé ~7× par tick HUD).
- **Risque/effort** : faible ; simple et sans régression fonctionnelle.

### Gravité MOYENNE — travail redondant / HUD à 10 Hz

> Le HUD est déjà throttlé à 10 Hz (`main.ts:3603` `hudAcc > 0.1`) : c'est bien. Mais son contenu reconstruit beaucoup à chaque tick.

#### 5. `Hud.update` : écritures DOM et chaînes HTML reconstruites à chaque tick
`apps/client/src/hud/hud.ts:1167-1373`.

```ts
// écritures non gardées (mutation DOM à chaque tick même si identique) :
(e.watts as HTMLElement).textContent = String(Math.round(s.watts3s));            // 1171
(e.hr as HTMLElement).textContent = s.hr ? String(Math.round(s.hr)) : ...;        // 1187
(e.speed as HTMLElement).textContent = nf1(s.speedKmh);                           // 1189
(e.grade as HTMLElement).style.color = g > 6 ? '#ef4444' : ...;                   // 1192
(e.draftBar as HTMLElement).style.width = `${...toFixed(0)}%`;                    // 1215
// chaînes HTML reconstruites à chaque tick, puis setHtml (caché par WeakMap) :
setHtml(e.riders as HTMLElement, cx ? this.nearbyCompactHtml(s) : this.nearbyHtml(s)); // 1353
this.updateGroup(s);  // 1321 → updateGroup reconstruit dots/liste + sort
```

- **Impact** : à 10 Hz, de nombreuses mutations `textContent`/`style` (même quand la valeur n'a pas changé) et la construction de grosses chaînes HTML (liste « À proximité », radar de groupe) avec `.sort/.map/.filter`. `setHtml` évite le `innerHTML` si identique, mais la *chaîne* est quand même construite. `updateZones` est déjà bien throttlé à 1 Hz (l.1427-1429), contrairement au reste.
- **Correctif** : généraliser `setText` (déjà présent l.540) et une écriture de style conditionnelle à toutes les valeurs ; ne reconstruire les listes (`nearbyHtml`, `updateGroup`) que sur changement de contenu (key comparable), pas à chaque tick.
- **Risque/effort** : faible à moyen ; purement HUD, facile à vérifier visuellement.

#### 6. `Hud.setWorkout` redessine entièrement le graphe de séance à chaque tick
`apps/client/src/hud/hud.ts:963-982` (appelé depuis `main.ts:3735` à 10 Hz quand une séance est active).

```ts
const c = this.el.wChart as HTMLCanvasElement;
const ctx = c.getContext('2d') as CanvasRenderingContext2D;
ctx.clearRect(0, 0, c.width, c.height);
const maxW = Math.max(...w.profile.map((p) => Math.max(p[2], p[3]))) * 1.1;
...
for (const [t0, d, a, b] of w.profile) { ... ctx.fill(); }
```

- **Impact** : `clearRect` + boucle de `fill` sur tout le profil + `profile.map` + `Math.max(...)` à 10 Hz pendant toute une séance, alors que le profil est statique (seul le curseur `elapsedS` bouge).
- **Correctif** : dessiner le profil une fois dans un calque (comme `cached()` l.1453) et ne redessiner que le curseur chaque tick.
- **Risque/effort** : faible ; gain net en séance longue.

#### 7. `Hud.drawOpenProfile` : profil glissant redessiné + tableau alloué à chaque tick
`apps/client/src/hud/hud.ts:1838-1890` (monde ouvert, appelé à 10 Hz depuis `update`).

```ts
ctx.clearRect(0, 0, w, h);
const pts: Array<{ d: number; y: number }> = [];
for (let x = d0; x <= d1; x += 10) pts.push({ d: x, y: this.track.sample(x).y });
const ys = pts.map((p) => p.y);
const minY = Math.min(...ys) - 5; ...
for (let i = 1; i < pts.length; i++) { ... ctx.fill(); }
```

- **Impact** : ~200 objets `{d,y}` alloués + `clearRect` + ~200 `fill` à 10 Hz, alors que le calque fixe est déjà bien géré ailleurs via `cached()` (mini-carte l.1696, profil l.1484). Le profil glissant n'utilise pas cette technique.
- **Correctif** : même pattern `cached()`/calque fixe par fenêtre de 2 km (invalidation sur `d` franchissant un seuil), et ne redessiner que le point du coureur.
- **Risque/effort** : moyen (géométrie à décaler) ; hypothèse de coût à confirmer en mode monde ouvert.

#### 8. `companion.provider` : objet d'état géant reconstruit (map/sort) à 4 Hz
`apps/client/src/main.ts:3908-3986`, piloté par `companionLink.ts:43` (`setInterval(... 1000/4)`).

```ts
const others = [
  ...remoteRiders.map((r) => ({ ... })),
  ...peloton.riders.map((r) => { ... }),
];
const riders = [me, ...others.sort((a, b) => Math.abs(a.gapM) - Math.abs(b.gapM)).slice(0, 11)].sort((a, b) => b.gapM - a.gapM);
// ... objet PairState complet (metrics, riders, junction, workout, ...)
```

- **Impact** : le fournisseur n'est appelé que si un téléphone écoute (`companionLink.ts:124` : `(!force && !this.presence.phones)`), donc **4 Hz seulement quand l'appli compagnon est connectée**. À ce moment-là il reconstruit un objet volumineux avec `map`/`sort`/spreads. Coût acceptable mais évitable.
- **Correctif** : memoïser/cacher les parties statiques et réutiliser des tableaux ; recalculer `riders` seulement quand la composition change.
- **Risque/effort** : faible ; hypothèse (coût réel à mesurer téléphone connecté).

#### 9. `ride.watts3s()` recalculé ~7× par tick HUD + `directeur.update` qui alloue chaque image
`apps/client/src/main.ts:3631,3632,3637,3666,3738` ; `apps/client/src/game/ride.ts:309-312` ; `apps/client/src/game/directeur.ts:80` ; `main.ts:2845-2862`.

```ts
// watts3s (reduce sur ~180 entrées) appelé plusieurs fois par tick :
room?.update({ ..., wkg: ride.watts3s() / s.massKg });
sequences.tv(rig.mode === 'tv', { ..., wkg: ride.watts3s() / s.massKg, watts: ride.watts3s() });
hud.update({ watts3s: ride.watts3s(), ... });
// directeur.update : const out: DsLine[] = [] recréé à 60 Hz (via directeurTalk)
const out: DsLine[] = [];
```

- **Impact** : `watts3s()` (reduce) est appelé ~7 fois par tick HUD (10 Hz) et ~3 fois par push compagnon ; `directeurTalk` boucle sur les coureurs et `directeur.update` alloue un tableau chaque image même sans phrase à dire.
- **Correctif** : calculer `watts3s` une fois par tick et le réutiliser ; faire `directeur.update` renvoyer une valeur sentinelle/tableau partagé vide, et ne boucler sur les coureurs que toutes les ~250 ms (l'état du directeur ne change pas à 60 Hz).
- **Risque/effort** : faible ; facile.

#### 10. `airDensity` recalculé par coureur IA à chaque image
`apps/client/src/game/peloton.ts:724` et `:907` (`airDensity(s.y, 14)`), voir aussi `packages/physics/src/model.ts:61-70` (`Math.pow` etc.).

- **Impact** : `airDensity` (logarithme/puissance) appelé N fois par image à 60 Hz alors que l'altitude `s.y` évolue lentement. Coût CPU récurrent dans la boucle peloton.
- **Correctif** : mettre en cache par tranche d'altitude (ou recalculer à 1–4 Hz) et réutiliser un `env` partagé.
- **Risque/effort** : faible ; hypothèse (à confirmer au profileur).

#### 11. `Peloton.render` : microtâche + `.map` chaque image
`apps/client/src/game/peloton.ts:1001`.

```ts
queueMicrotask(() => placeNameTags(this.riders.map((x) => x.tag), camera));
```

- **Impact** : une microtâche programmée + un tableau `.map` à chaque image (60 Hz) pour placer les étiquettes de noms, alors qu'elles ne bougent pas à 60 Hz (visibles seulement < 12 m, l.990).
- **Correctif** : replacer les étiquettes à 10–20 Hz (ou seulement quand la caméra/coureurs ont bougé), hors microtâche si possible.
- **Risque/effort** : faible.

### Gravité FAIBLE — timers, découpage, risques de bug

#### 12. Timers et boucles secondaires (vérifiés, la plupart sains)
- `main.ts:2787` `sensorTimer` à 1 s — correct (perte capteur).
- `main.ts:774` `setInterval(..., 8000)` Spotify — correct (8 s, `document.hidden` gardé).
- `main.ts:3895` `setInterval(sendPairRoute, 5000)` — correct, monde ouvert seulement.
- `companionLink.ts:43` `setInterval(pushState, 250)` — tourne en permanence (singleton au chargement du module) mais `pushState` sort tôt si pas de téléphone (`:124`). Coût négligeable, mais un `setInterval` permanent à vie du singleton mérite un arrêt sur `dispose()`.
- `main.ts:1790` / `:1831` `setInterval(..., 1000)` carte complète — correct (1 s, tant que la carte est ouverte), mais `mapState()` re-échantillonne le tracé (boucle `x += 20`/`25`, tableau `ahead`) à chaque tick d'ouverture.
- `main.ts:2166-2189` `ttCountdown` : **deuxième** `requestAnimationFrame(tick)` récursif pendant le compte à rebours — s'arrête à la fin (acceptable), mais à noter comme double boucle rAF ponctuelle.

#### 13. Découpage : blocs cohérents à extraire (sans réécriture massive)
- `apps/client/src/main.ts` : **4168 lignes / 232 Ko**. La fonction `frame` (3156–3767, ~600 lignes) mélange physique, collisions, trafic, caméra, audio, HUD. Blocs extractibles : la préparation du HUD (3631–3724 → un `buildHudState(ride, peloton, ...)`), la séparation/collisions (3319–3347 → un module `collisionStep`), et le câblage compagnon (3862–4129 → `game/companionBridge.ts`).
- `apps/client/src/ui/menu.ts` : **5628 lignes / 309 Ko** — responsabilité unique mélangée (menu + garage + atelier + monde). À découper par onglet ; coût en maintenance et temps de parse au démarrage.
- `apps/client/src/hud/hud.ts` : **2056 lignes / 103 Ko** — le layout (chaînes HTML de construction, 582–652, 768–848) pourrait aller dans un `hudLayout.ts` ; le rendu des canevas (1468–2055) dans un `hudCanvas.ts`.
- **Impact** : temps de démarrage (parse de 300 Ko), maintenabilité, et risque d'effets de bord croisés entre modes.
- **Correctif** : extractions incrémentales, sans changer la logique ; risque faible à condition de le faire morceau par morceau.

#### 14. Risques de bug fonctionnel visibles dans le code chaud
- `apps/client/src/hud/hud.ts:762` : `window.addEventListener('resize', scale)` posé dans le constructeur `Hud` **sans `removeEventListener`** — le HUD est recréé à chaque sortie ; si la page ne recharge pas entre deux sorties, écouteurs dupliqués (hypothèse, dépend du cycle de vie de la page — à vérifier).
- `apps/client/src/main.ts:471-474` : écouteurs `window` (`pointerdown`/`keydown` → `resume`) et `document.visibilitychange` posés pour la vidéo du menu ; pas de `AbortController`/retrait visible → persistance possible en sortie de menu (hypothèse).
- `apps/client/src/game/multiplayer.ts:38,426` et `main.ts` (multiples) : `.catch(() => undefined)` / `.catch(() => null)` — erreurs avalées (reconnexion, envoi). Volontaire pour la robustesse réseau, mais à documenter : une erreur de réconciliation masquée ne remonte nulle part.
- `apps/client/src/game/cameras.ts` : **sain** — vecteurs de travail au niveau module (`_desired`, `_look`, `_tmp`, `_up`, `_center`), aucun `new Vector3` dans `update` (sauf choix de spot TV, rare, l.467/469), lissage indépendant de la cadence (`1 - Math.exp(-dt*k)`), `updateProjectionMatrix` seulement si le FOV change (l.304). Respecte les règles de `camera-feel`.
- `packages/physics/src/model.ts` (`stepRider`), `ai.ts` (`AiRider.update`), `drafting.ts` (`DraftCalculator.compute` → `Float64Array` pré-alloué) : **sains**, fonctions pures sans allocation. Le coût peloton vient des appelants (constat 1), pas de la physique elle-même.

---

## Résumé des correctifs les plus rentables

1. **peloton.ts:706-773** — réutiliser tableaux `all/peers/sameWay/order`, supprimer `indexOf` (O(n²)) — le plus gros gain solo.
2. **multiplayer.ts:313-316 + RideNetClient.ts:466** — ne plus réallouer le tableau des coureurs distants à 60 Hz.
3. **main.ts:3321-3351** — tableaux de travail pour séparation/trafic/cyclistes au lieu de `filter/map` par image.
4. **hud.ts:1171-1215** — généraliser `setText` (garder `textContent`/`style` inchangés).
5. **hud.ts:963-982** — graphe de séance en calque fixe, curseur seul redessiné.
6. **hud.ts:1846-1867** — profil monde ouvert via `cached()`, pas de `pts` alloué à 10 Hz.
7. **ride.ts:482-483** — buffer circulaire `power3s` (plus de `shift`) + cacher `watts3s()`.
8. **main.ts:3631-3738** — calculer `watts3s` une fois par tick HUD.
9. **peloton.ts:724/907** — cacher `airDensity` par tranche d'altitude.
10. **main.ts:3908** — mémoïser `companion.provider` (4 Hz téléphone connecté).

---

*Livrable : `out/audit/boucle-jeu.md` (ce fichier). Aucun fichier du dépôt n'a été modifié.*
