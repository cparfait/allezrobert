# Audit réseau & serveur — « Allez Robert ! »

Périmètre audité : `apps/server/src` (rooms Colyseus, simulation, API HTTP, DB, auth, friends, intégrations, uploads), `apps/companion/src` (PWA), `apps/client/src/net` + `game/multiplayer.ts`, `game/companionLink.ts`, `game/riderMerge.ts`, `packages/shared/src` (net, companion, friends).
Méthode : lecture seule du code, aucune exécution. Constats = certitudes lues dans le code ; les points marqués *(hypothèse)* n'ont pas été vérifiés à l'exécution.

## Vue d'ensemble

Le code est globalement de bonne tenue : entrées validées par zod partout, identifiants d'objets systématiquement scopés par `user_id` (aucun IDOR trouvé), requêtes SQL 100 % paramétrées (aucune injection SQL trouvée), secrets chiffrés au repos (AES-256-GCM) et jamais loggés, CORS + contrôle d'origine anti-CSRF + cookies `SameSite=Lax; HttpOnly`, limites de débit présentes sur les routes sensibles (magic link, amis, admin, TTS, sync, rendu). L'instantané réseau utilise déjà un format compact (~25 o/rider, `encodeSnapshot`) au lieu d'objets complets. Les points ci-dessous sont donc surtout des optimisations, des durcissements et quelques fragilités de concurrence.

---

# 1. SÉCURITÉ

## S1 — Limiteur de débit : vidage global à 10 000 clés (contournement possible + perte d'état)
`apps/server/src/http/middleware.ts:105-115`
```ts
allow(key: string, now = Date.now()): boolean {
  const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
  if (list.length >= this.max) { this.hits.set(key, list); return false; }
  list.push(now);
  this.hits.set(key, list);
  if (this.hits.size > 10_000) this.hits.clear();   // ← vidage brutal
  return true;
}
```
- **Problème** : la table ne purge jamais les clés expirées ; elle grossit jusqu'à 10 000 puis **réinitialise toutes les limites d'un coup**. Sous une rafale distribuée (10 k IP/emails distincts), un attaquant peut vider le limiter et repartir de zéro (contournement), et les usagers légitimes perdent leur compteur.
- **Correctif** : supprimer uniquement les clés périmées (balayage périodique ou `for (const [k] of this.hits) if (…old) delete`), pas `clear()`.
- **Impact** : sécurité (anti-flood) ; **effort** faible / **risque** faible.

## S2 — `POST /api/activities` (upload FIT 8 Mo) sans limite de débit par compte
`apps/server/src/http/api.ts:243-344`
```ts
api.post('/activities', signedIn, express.raw({ …, limit: '8mb' }), async (req, res) => { … })
```
- **Problème** : un compte authentifié peut envoyer un nombre illimité de FIT (chacun chiffré puis stocké en base, décodage hors fil). Aucun `RateLimiter` sur cette route (contrairement à `/history/sync`, TTS, rendu…). Vecteur de déni de service par remplissage disque/BDD.
- **Correctif** : ajouter un limiteur par `userId` (ex. 10/heure) + quota de stockage FIT par compte.
- **Impact** : sécurité (DoS stockage) ; **effort** faible / **risque** faible.

## S3 — `GET /api/rides/code/:code` non authentifié et sans limite de débit
`apps/server/src/http/api.ts:594-598`
```ts
api.get('/rides/code/:code', (req, res) => {
  const e = ctx.registry.byInviteCode(normalizeCode(String(req.params.code)));
  if (!e) throw new HttpError(404, …);
  res.json({ roomId: e.roomId, inviteCode: e.inviteCode, name: …, riders: e.participants.size });
});
```
- **Problème** : endpoint public (le client `joinByCode` l'utilise sans jeton) qui renvoie `roomId` + `inviteCode` d'une sortie privée, sans limite de débit. L'espace de codes est grand (6 caractères, alphabet 32) mais l'absence de limite facilite l'énumération/scan.
- **Correctif** : limiteur par IP (ex. 30/min) et réponse générique ; éventuellement n'exposer que ce qui est strictement nécessaire.
- **Impact** : sécurité (fuite d'info, énumération) ; **effort** faible / **risque** faible.

## S4 — Cache de session 30 s : suspension non répercutée immédiatement
`apps/server/src/context.ts:93-101`
```ts
const cachedUntil = cache.get(claims.sessionId);
if (cachedUntil !== undefined && cachedUntil > Date.now()) return claims;  // ← retour sans re-vérifier disabled_at
```
- **Problème** : après suspension (`disabled_at`), une session déjà en cache reste acceptée jusqu'à 30 s. Les salles actives sont bien expulsées via `ejectUser` (admin-routes.ts:283), mais les appels HTTP (hors salle) restent valides ~30 s.
- **Correctif** : invalider `cache.delete(sessionId)` dans le chemin de suspension, ou accepter la fenêtre (documentée).
- **Impact** : sécurité (révocation différée) ; **effort** faible / **risque** faible.

## S5 — Concurrence `magic_links` : double clic → 500 possible
`apps/server/src/db/repos.ts:254-261`
```ts
async consumeMagicLink(jti, expiresAt) {
  return this.db.tx(async (q) => {
    const r = await q.query('SELECT consumed_at FROM magic_links WHERE jti = $1', [jti]);
    if (r.rows[0]) return false;
    await q.query('INSERT INTO magic_links (jti, expires_at, consumed_at) VALUES ($1, $2, now())', …);
    return true;
  });
}
```
- **Problème** : deux `GET /magic/verify` simultanés (double clic, aperçu mail) peuvent tous deux passer le `SELECT` ; le second `INSERT` viole la clé primaire → exception non rattrapée → 500. *(hypothèse de course)*
- **Correctif** : `INSERT … ON CONFLICT (jti) DO NOTHING` et lire `rowCount`.
- **Impact** : robustesse/sécurité (edge case) ; **effort** faible / **risque** faible.

---

# 2. BLOQUANT

Aucun bloquant (pas de faille d'exécution de code, pas d'injection SQL, pas d'IDOR) n'a été identifié dans le périmètre lu.

---

# 3. IMPORTANT

## I1 — Écritures SQL déclenchées depuis la boucle de jeu (10 Hz)
`apps/server/src/ride/RideRoom.ts:531-537`
```ts
for (const e of res.efforts) {
  this.svc.recordEffort({ userId: e.userId, …, rideId: this.roomId }).catch(…);   // INSERT segment_efforts
  if (this.sim.route.segments.find(…)?.kind === 'kom' && this.svc.rewardKom)
    this.svc.rewardKom(e.userId).catch(…);                                        // addKom (UPDATE) + rewardEvents (FOR UPDATE)
}
```
- **Problème** : chaque franchissement de segment (KOM/sprint) produit 1 à 2 requêtes SQL **lancées depuis le tick** (fire-and-forget, donc non bloquantes, mais émises au rythme de la simulation). Une arrivée groupée (course, prime) peut créer un pic de requêtes concurrentes ; `rewardKom` → `updateAtelier` pose un verrou `FOR UPDATE` par récompense.
- **Correctif** : accumuler les efforts dans une file et les vider par lot (batch INSERT) hors boucle, avec un petit délai/backoff ; regrouper les récompenses KOM.
- **Impact** : CPU/DB serveur (contention) ; **effort** moyen / **risque** moyen.

## I2 — N+1 dans `POST /api/efforts` (jusqu'à 60 INSERT séquentiels)
`apps/server/src/http/api.ts:464-476`
```ts
for (const e of body.segments) {
  …
  await ctx.repos.recordSegmentEffort({ … });   // un aller-retour SQL par segment
  segments++;
}
```
- **Problème** : jusqu'à 60 segments × 1 INSERT séquentiel par requête HTTP (latence cumulée, occupation du pool `max: 10`).
- **Correctif** : un `INSERT … VALUES …` multi-lignes (comme `setTraining` le fait déjà pour `activity_power_curve`).
- **Impact** : latence API + pool PG ; **effort** faible / **risque** faible.

## I3 — Boucles O(n²) par tick entre coureurs
`apps/server/src/ride/simulation.ts:1197-1202` (et 1184, 1125, 1205-1226)
```ts
private facing(r, riders) {
  return riders.some((o) => o.dir !== r.dir && facingWithin(…));   // appelé pour CHAQUE coureur → O(n²)
}
// aiLateral (1184) : for (const o of this.order) if (… < 60) near.push(…)   → O(ai·n)
// aiContext (1125)  : const p = this.order.indexOf(r)                       → O(ai·n)
// separateAi (1205) : separateRiders(bodies, …)                             → séparation spatiale probablement O(n²)
```
- **Problème** : avec 60 coureurs max (20 humains + 40 IA), le surcoût reste modéré (~quelques milliers d'opérations/tick/salle), mais il est **multiplié par le nombre de salles actives** sur un seul processus. La plus gênante est `this.present` recomposé (filtre) à plusieurs reprises par tick (voir M2).
- **Correctif** : index spatial / tri par distance une fois par tick, réutiliser `this.order` plutôt que `indexOf`, précalculer les voisins en un seul balayage.
- **Impact** : CPU serveur ; **effort** moyen / **risque** moyen.

## I4 — `GET /api/admin/users` charge toute la table puis filtre/trie en mémoire
`apps/server/src/http/admin-routes.ts:197-240`
```ts
const rows = (await ctx.db.query('SELECT … FROM users u LEFT JOIN progression p …')).rows;   // TOUS les comptes
const ids = (await ctx.db.query('SELECT user_id, provider FROM auth_identities')).rows;       // TOUTES les identités
const acts = (await ctx.db.query('SELECT user_id, COUNT(*) … GROUP BY user_id')).rows;       // TOUTES les sorties
…
res.json({ total: list.length, users: list.slice(0, 500) });
```
- **Problème** : pagination faite **après** chargement complet (`slice(0,500)`), aucun `LIMIT` SQL, et 3 lectures de tables entières par appel. Croît linéairement avec le nombre d'utilisateurs.
- **Correctif** : `LIMIT/OFFSET` + filtre `WHERE` en SQL (au moins pour la liste paginée), agrégations SQL.
- **Impact** : latence/mémoire admin (réservé à l'admin) ; **effort** moyen / **risque** faible.

---

# 4. MOYEN

## M1 — Instantané envoyé aussi aux clients « companion » de la salle ride
`apps/server/src/ride/RideRoom.ts:539-540`
```ts
const snap = encodeSnapshot(this.sim.tick, now, this.sim.rows(), this.snapBuf);
this.broadcast(NET_MSG.snapshot, snap);   // tous les clients, y compris role === 'companion'
```
- **Problème** : un client `role: 'companion'` (salle ride, `joinCurrent`) reçoit l'instantané 10 Hz + les roster complets, alors qu'il n'affiche pas la route. *(à confirmer : le rôle `companion` de la salle ride semble en retrait au profit de la salle `pair`)*
- **Correctif** : `broadcast(…, { except: companions })` ou ne diffuser l'instantané qu'aux `rider`/`guest`.
- **Impact** : bande passante serveur ; **effort** faible / **risque** faible.

## M2 — Allocations répétées dans la boucle de tick
`apps/server/src/ride/simulation.ts:389-391` et usages
```ts
get present(): SimRider[] { return this.hideLoading ? this.riders.filter((r) => !r.loading) : this.riders; }
```
Appelé plusieurs fois par tick : `step()` (790), `updateGroupPace()` (1079), `spread()` (560), `rows()` (1324) → 3-4 tableaux filtrés neufs par tick, plus `rows()` qui fait `this.present.map((r) => r.row)` (1324-1326) → un 5ᵉ tableau par tick.
- **Problème** : pression GC évitable, multipliée par le nombre de salles (10 Hz).
- **Correctif** : garder `present` calculé une fois en tête de `step()` et le passer en paramètre ; réutiliser un tableau de lignes pré-alloué pour `rows()`.
- **Impact** : GC/CPU serveur ; **effort** moyen / **risque** faible.

## M3 — `snapBuf` réutilisé d'un tick à l'autre (footgun latent)
`apps/server/src/ride/RideRoom.ts:200` + `packages/shared/src/net.ts:580-600`
```ts
private readonly snapBuf: number[] = [];
// update() : encodeSnapshot(…, this.snapBuf)  → out.length = 0 puis push → renvoie { k, t, r: out }
```
- **Problème** : le tableau `r` du message est **muté en place au tick suivant**. Sûr tant que `broadcast()` sérialise de façon synchrone (c'est le cas aujourd'hui), mais tout passage asynchrone (proxy, queue, buffer de sortie) corromprait silencieusement les snapshots déjà référencés. *(hypothèse de robustesse)*
- **Correctif** : alterner deux buffers (`double buffering`) ou encoder dans un nouveau tableau par tick.
- **Impact** : robustesse (risque de corruption) ; **effort** faible / **risque** faible.

## M4 — Payload `welcome` : polyligne complète envoyée à chaque arrivée/reconnexion
`apps/server/src/ride/RideRoom.ts:814-842` + `apps/server/src/ride/routes.ts:322-339`
```ts
// summarize() : stepM = 25 m → n = ceil(longueur/25) ; polyline = (n+1) × 3 nombres
route: route.summary,   // polyline ≈ 9 000 nombres pour ~76 km
```
- **Problème** : la polyligne décimée (~30-40 Ko pour une longue boucle) est renvoyée dans chaque `welcome`, y compris aux compagnons (`notifyCompanions`, RideRoom.ts:778-784) à chaque arrivée de coureur. Une salle publique avec du churn renvoie beaucoup de ces payloads.
- **Correctif** : ne renvoyer la polyligne qu'au coureur qui en a besoin, la réduire davantage côté compagnon, ou la servir via une route HTTP mise en cache (`Cache-Control`).
- **Impact** : bande passante/latence d'entrée ; **effort** moyen / **risque** faible.

## M5 — `recordRouteTime` et `segment_efforts` : check-then-insert sans transaction ni unicité
`apps/server/src/db/repos.ts:494-501` et `:452-457`
```ts
if (e.rideId) { const dup = await this.db.query('SELECT 1 FROM route_times …'); if (dup.rows.length) return false; }
await this.db.query('INSERT INTO route_times …');   // pas de contrainte UNIQUE, pas de tx
```
- **Problème** : deux envois simultanés identiques (reprise + doublon réseau) peuvent passer le contrôle et insérer deux lignes (pas de contrainte d'unicité sur `segment_efforts`/`route_times`). L'idempotence de `POST /efforts` repose uniquement sur le `SELECT` préalable.
- **Correctif** : contrainte `UNIQUE` partielle (ou déduplication avec `ON CONFLICT DO NOTHING`).
- **Impact** : intégrité des classements ; **effort** faible / **risque** faible.

## M6 — Index manquant pour `pendingAggregates` (rattrapage des mesures)
`apps/server/src/db/training.ts:358-365`
```ts
const r = await this.db.query(
  `SELECT … FROM activities a JOIN profiles p … WHERE a.aggregates_at IS NULL AND a.fit_size IS NOT NULL ORDER BY a.started_at LIMIT $1`, [limit]);
```
- **Problème** : pas d'index sur `aggregates_at` → scan séquentiel de `activities` à chaque appel du backfill, tant qu'il reste des lignes à traiter (une fois par paquet de 20). Sur une table fournie, coûteux au démarrage.
- **Correctif** : index partiel `CREATE INDEX … ON activities (started_at) WHERE aggregates_at IS NULL AND fit_size IS NOT NULL`.
- **Impact** : CPU/DB au démarrage ; **effort** faible / **risque** faible.

## M7 — `CompanionLink` (jeu) : intervalle 4 Hz jamais nettoyé
`apps/client/src/game/companionLink.ts:43`
```ts
setInterval(() => this.pushState(), 1000 / STATE_HZ);   // créé dans le constructeur, jamais clearInterval
```
- **Problème** : singleton (`export const companion`) → l'intervalle vit toute la durée de l'application, même après `dispose()` (qui ne fait que `leave`). `pushState` est un no-op sans room/provider, mais c'est un timer résiduel inutile.
- **Correctif** : garder l'identifiant et le nettoyer dans `dispose()`, ou ne démarrer l'envoi que si un téléphone écoute.
- **Impact** : mineur (CPU client) ; **effort** faible / **risque** faible.

---

# 5. MINEUR

## m1 — Champ `t` de la télémétrie envoyé à 10 Hz mais ignoré côté serveur
`packages/shared/src/net.ts:107-119` (`TelemetryMsg.t`) / `apps/server/src/ride/simulation.ts:569`
```ts
setTelemetry(id: string, msg: TelemetryMsg, now: number): void { … r.lastTelemetryMs = now; }   // now = Date.now() côté serveur
```
Le client envoie `t` (`Date.now()` local) dans chaque paquet, mais le serveur utilise sa propre horloge (`RideRoom.ts:573`). Champ inutile dans un message à 10 Hz.
- **Correctif** : retirer `t` du schéma (ou s'en servir pour mesurer la dérive client). **Impact** : bande passante ; **effort** faible.

## m2 — `decodeSnapshot` alloue des objets complets à 10 Hz côté client
`apps/client/src/net/RideNetClient.ts:403-417`
```ts
const snap = decodeSnapshot(s, this.rosterByN);   // WorldSnapshotMsg + RiderSnapshot[] neufs à chaque tick
this.buffer.push(snap);
```
Allocation d'~20 objets par tick côté client, en plus de `getAllInterpolated()` à 60 Hz. Acceptable mais évitable (pool/objets réutilisés). **Impact** : GC client ; **effort** moyen.

## m3 — `chatTimes` / `rideOnTimes` / `raceRewarded` jamais nettoyés en cours de salle
`apps/server/src/ride/RideRoom.ts:194-195,546`
```ts
private readonly chatTimes = new Map<string, number[]>();
private readonly rideOnTimes = new Map<string, number>();
private readonly raceRewarded = new Set<string>();
```
Clés par `riderId`/`userId`, jamais supprimées à `onLeave` (seule la salle entière libère la mémoire). Borné par la durée de vie de la salle (≤ 60 coureurs), donc négligeable. **Impact** : mémoire ; **effort** faible.

## m4 — `/api/health` expose la liste des salles + compteurs sans authentification
`apps/server/src/http/api.ts:123-132`
```ts
const rooms = [...activeRooms].map((r) => ({ riders: r.sim.riders.length, clients: r.clients.length, tick: r.tickStats.summary() }));
```
Aucune donnée sensible (pas d'id de compte), mais l'état interne (nombre de salles, charges) est public. **Correctif** : restreindre ou supprimer le détail hors supervision. **Impact** : info ; **effort** faible.

## m5 — `upsertIdentity` : course sur double inscription du même fournisseur
`apps/server/src/db/repos.ts:147-173`
Deux connexions OAuth simultanées (même `provider`+`subject`) peuvent atteindre `INSERT INTO auth_identities` en parallèle et la seconde échouer sur la clé primaire sans être rattrapée → 500. **Correctif** : `ON CONFLICT DO NOTHING` puis relecture. **Impact** : robustesse ; **effort** faible.

## m6 — `RateLimiter` sans purge périodique (croissance jusqu'au seuil de vidage)
`apps/server/src/http/middleware.ts:97-116` — la classe ne supprime jamais les clés mortes (contrairement à `tts.ts` qui a son propre `sweep`). Conséquence directe du vidage global de S1. **Correctif** : balayage périodique des entrées expirées. **Impact** : mémoire + fiabilité des limites ; **effort** faible.

## m7 — PWA compagnon : réinitialisation `retryFails` uniquement si la liaison a tenu ≥ 5 s
`apps/companion/src/link.ts:92-95`
```ts
const held = Date.now() - joinedAt >= 5000;
if (held) retryFails = 0;
retry = setTimeout(() => connect(), held ? 2000 : retryDelayMs());
```
Comportement correct (backoff 4 s→30 s, reconnexion 2 s si la liaison était stable). Aucune boucle de reconnexion infinie constatée. Point positif, listé pour mémoire.

---

## Points vérifiés et non problématiques (résumé)

- **Pas d'injection SQL** : toutes les requêtes sont paramétrées (`$1…`) ; les seules interpolations (`IN (…)`, nom de colonne) viennent de listes/ternaires figés, jamais d'entrée utilisateur.
- **Pas d'IDOR** : `getActivity/getActivityFit/getRender/listRenders/…` et toutes les routes amis scopent par `user_id` ou par identifiant de relation ; les routes `friends` renvoient 404 identique pour une relation inconnue ou étrangère.
- **Colyseus bien utilisé** : pas d'état `Schema` réécrit (protocole msgpack maison justifié et compact) ; `onMessage` enregistrés une fois dans `onCreate` ; `filterBy(['routeId'])`/`filterBy(['pair'])` corrects ; `maxMessagesPerSecond` posé (60/40) ; `onDrop`+`allowReconnection` avec catch.
- **Secrets** : chiffrés au repos (FIT, FC, tokens Strava/intervals), clé hors base, jamais loggés.
- **Compagnon PWA** : reconnexion avec backoff, gestion hors ligne (`isStale`), `visibilitychange` → `sync`, wake-lock géré proprement.
