import { TRACK_LANES } from './trackLanes.ts';
import { isTrackRoute } from '../world/lands/velodromes.ts';
import { withHeadgear, type GearKind } from './headgear.ts';
import * as THREE from 'three/webgpu';
import type { CompanionCommand, PublicPick, RideJoinOptions, RideMode, RideWeather, RouteTrack, WelcomeMsg } from '@allezrobert/shared';
import { REAL_V3 } from '../engine/style.ts';
import type { RiderState, RouteBuildingCollision, RouteObstaclePose } from '@allezrobert/physics';
import { RideNetClient, type InterpolatedRider } from '../net/index.ts';
import { CollisionPoseFollower, CollisionPrediction } from '../net/collision-follow.ts';
import { frameAfterTurn, gapAlongRoute, toRouteFrame } from '../net/frame.ts';
import { createAvatar, type RiderAvatarLike } from '../rider/gltfAvatar.ts';
import type { V3Visual } from '../v3/visuals.ts';
import { crowdV3 } from './v3Crowd.ts';
import { applyRiderShadows } from './riderShadows.ts';
import { BIKE_FRONT_M, BIKE_REAR_M, roadPose, type RoadPose } from '../world/roadHeight.ts';

const _pose: RoadPose = { y: 0, pitch: 0 };

/** Adresse du serveur : VITE_SERVER_URL (prod : https://allezrobert.cparfait.ovh/colyseus), sinon local. */
export function serverEndpoint(): string {
  const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
  // En local (localhost ou 127.0.0.1, adresse exigée par Spotify) : même nom d'hôte que la page, pour les cookies.
  const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  return env.VITE_SERVER_URL ?? (local ? `http://${location.hostname}:2567` : `${location.origin}/colyseus`);
}

/**
 * Jeton de jeu : session existante (cookie), sinon connexion de développement (refusée en production).
 * `onSession` : appelé une fois la session établie, juste avant d'entrer dans la salle.
 */
function tokenProvider(apiBase: string, name: string, onSession?: () => Promise<unknown>): () => Promise<string | undefined> {
  return async () => {
    const get = () => fetch(`${apiBase}/auth/game-token`, { credentials: 'include' });
    let r = await get();
    if (r.status === 401) {
      await fetch(`${apiBase}/auth/dev`, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }).catch(() => undefined);
      r = await get();
    }
    if (!r.ok) return undefined;
    const token = ((await r.json()) as { token?: string }).token;
    await onSession?.().catch(() => undefined);
    return token;
  };
}

/** Maillages à squelette toujours dessinés (voir `render`). */
function keepSkinsDrawn(group: THREE.Object3D): void {
  group.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false;
  });
}

/** Nombre stable tiré de l'identifiant d'un coureur (choix de son profil V3). */
function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

interface Remote {
  avatar: RiderAvatarLike;
  /** Style Bêta : coureur et vélo V3 montés sur l'avatar, comme les IA en solo (v3Crowd.ts). */
  v3?: V3Visual;
  collisionPose?: { follower: CollisionPoseFollower; pose: RouteObstaclePose };
  /** Repère d'ami (nom doré et flèche au-dessus de la tête), visible de loin et à travers le décor. */
  label: THREE.Sprite | null;
}

/** Au-delà, le repère d'un ami n'est plus montré (m) ; en deçà de `FRIEND_MARKER_NEAR_M`, il gênerait la vue. */
const FRIEND_MARKER_FAR_M = 5000;
const FRIEND_MARKER_NEAR_M = 6;

/** Repère d'un ami : étiquette dorée à son nom, flèche vers le coureur ; taille constante à l'écran. */
function friendMarker(name: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 104;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.font = '700 30px Inter, Segoe UI, sans-serif';
  const label = `★ ${name}`.slice(0, 22);
  const w = Math.min(Math.ceil(ctx.measureText(label).width) + 40, 312);
  const x0 = (320 - w) / 2;
  ctx.fillStyle = '#ffd23f';
  ctx.strokeStyle = 'rgba(10,14,22,0.85)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(x0, 6, w, 56, 26);
  ctx.moveTo(146, 62);
  ctx.lineTo(160, 96);
  ctx.lineTo(174, 62);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  ctx.fillStyle = '#0a0e16';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 160, 35);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // Taille constante à l'écran et dessiné par-dessus le décor : on le repère de loin, même derrière une maison.
  const mat = new THREE.SpriteMaterial({ map: tex, depthWrite: false, depthTest: false, transparent: true, sizeAttenuation: false });
  const s = new THREE.Sprite(mat);
  s.center.set(0.5, 0);
  s.scale.set(0.12, 0.039, 1);
  s.renderOrder = 20;
  return s;
}

/**
 * Sortie de groupe / course : connexion à la salle, télémétrie à 10 Hz, avatars des autres
 * coureurs interpolés (150 ms), réconciliation douce de sa propre position, commandes du compagnon.
 */
export class Multiplayer {
  /** Sortie en cours (casque, course, chrono) : couvre-chef des autres coureurs (game/headgear.ts). */
  gearKind: GearKind = 'ride';
  readonly net: RideNetClient;
  private readonly scene: THREE.Scene;
  private readonly track: RouteTrack;
  private readonly remotes = new Map<string, Remote>();
  private readonly sample = { x: 0, y: 0, z: 0, dirX: 1, dirZ: 0, grade: 0, d: 0 };
  /** Inclinaison affichée de chaque coureur distant en virage (rad, lissée). */
  private readonly banks = new Map<string, number>();
  /** Compteur pour revoir de temps en temps les maillages V3 des coureurs distants (keepSkinsDrawn). */
  private cullFrame = 0;
  private collision?: RouteBuildingCollision;

  /** Racines des autres joueurs affichés (fondu des coureurs proches, nearFade.ts). */
  *roots(): Iterable<THREE.Object3D> {
    for (const rem of this.remotes.values()) yield rem.avatar.root;
  }
  private collisionPrediction?: CollisionPrediction;
  private readonly predictedSelf: RouteObstaclePose = { distM: 0, lateral: 0, speedMs: 0 };

  /**
   * `syncProfile` : envoie le profil local au compte avant l'entrée — le serveur montre aux autres
   * l'avatar du compte, qui doit être celui que le coureur voit chez lui.
   */
  constructor(scene: THREE.Scene, track: RouteTrack, riderName: string, syncProfile?: () => Promise<unknown>, private readonly collisionFingerprint?: string, private readonly wantsCollisionPilot = false) {
    this.scene = scene;
    this.track = track;
    const endpoint = serverEndpoint();
    const apiBase = `${endpoint.replace(/\/colyseus$/, '')}/api`;
    this.net = new RideNetClient({ endpoint, apiBase, token: tokenProvider(apiBase, riderName, syncProfile) });
  }

  enableBuildingCollisions(collision: RouteBuildingCollision): void {
    this.collision = collision;
    this.collisionPrediction = new CollisionPrediction(this.track, collision);
  }

  /** Un placement serveur à l'entrée précède le premier rendu. Les corrections suivantes restent balayées. */
  async initialCollisionPose(): Promise<RouteObstaclePose | undefined> {
    const read = () => {
      const snapshot = this.net.getSelfSnapshot();
      return snapshot ? { distM: snapshot.lap * this.track.length + snapshot.distM, lateral: snapshot.lateralM, speedMs: snapshot.speedMs } : undefined;
    };
    const initial = read();
    if (initial) return initial;
    return new Promise((resolve) => {
      const off = this.net.on('snapshot', () => {
        const pose = read();
        if (pose) finish(pose);
      });
      const timeout = setTimeout(() => finish(), 2500);
      function finish(pose?: RouteObstaclePose) {
        clearTimeout(timeout);
        off();
        resolve(pose);
      }
    });
  }

  reconcileCollisionPose(state: RiderState, lateral: number, dt: number): number {
    const snapshot = this.net.getSelfSnapshot();
    if (!this.collisionPrediction || !snapshot || !this.net.latest || this.net.state !== 'connected') return lateral;
    const rtt = Number.isFinite(this.net.rtt) ? this.net.rtt : 0;
    // Une compilation de shaders peut gonfler le ping. Elle ne rend pas un paquet récent périmé.
    const sinceSnapshot = Math.max(0, (this.net.serverNow() - this.net.latest.t) / 1000);
    if (sinceSnapshot > 0.5) return lateral;
    const age = sinceSnapshot + Math.min(rtt / 2000, 0.15);
    this.collisionPrediction.reconcile(
      { distM: state.distM, lateral, speedMs: state.speedMs },
      { distM: snapshot.lap * this.track.length + snapshot.distM, lateral: snapshot.lateralM, speedMs: snapshot.speedMs },
      age, dt, this.predictedSelf,
    );
    state.distM = this.predictedSelf.distM;
    if (dt > 0) state.accelMs2 += (this.predictedSelf.speedMs - state.speedMs) / dt;
    state.speedMs = this.predictedSelf.speedMs;
    return this.predictedSelf.lateral;
  }

  /** Rejoint par code d'invitation, ou crée une sortie privée sur l'itinéraire courant. */
  /** Heure et météo de la sortie (choix de l'hôte), connues après l'entrée dans la salle. */
  weather: RideWeather | null = null;

  /** Équipement égalisé dans cette salle (même vélo pour tous), connu après l'entrée. */
  equalized = false;

  /** Salle du monde ouvert (sans hôte) et portées du chat / de la voix, connues après l'entrée. */
  isPublic = false;
  proximity: WelcomeMsg['proximity'] | undefined;
  /** Amis déjà présents dans la salle rejointe (monde ouvert). */
  friendsHere: string[] = [];

  /** Repère de la prédiction locale par rapport à celui du serveur : serveur = sens × distance locale + décalage. */
  private frameSign: 1 | -1 = 1;
  private frameOffset = 0;
  /** Distance (m, le long de la route) à chaque coureur distant, mise à jour à chaque image. */
  private readonly gaps = new Map<string, number>();

  /**
   * Monde ouvert : rejoint la salle conseillée par le serveur (celle des amis d'abord), sinon la première
   * salle non pleine de la zone, sinon en ouvre une. Compte requis.
   */
  async connectPublic(routeId: string, name: string, friendId?: string, weather?: RideWeather, gear?: Pick<RideJoinOptions, 'equipped' | 'v3Equipment'>): Promise<void> {
    // Rejoindre un ami : si le serveur refuse (il est parti, salle pleine), on le dit au lieu de rouler ailleurs.
    const pick: PublicPick = await this.net.pickPublicRoom(routeId, friendId).catch((e: Error) => {
      if (friendId || /Connexion requise/.test(e.message)) throw e;
      return { friends: [] };
    });
    const welcome = await this.net.joinPublic(routeId, { displayName: name, ...gear, ...(pick.near ? { near: pick.near } : {}), collisionFingerprint: this.collisionFingerprint }, pick.roomId, weather);
    this.isPublic = true;
    this.friendsHere = pick.roomId && pick.roomId === welcome.roomId ? pick.friends : [];
    this.proximity = welcome.proximity;
    this.weather = welcome.options.weather ?? null;
  }

  /**
   * Jeu chargé : à envoyer une fois (monde ouvert : à la première image où le coureur roule vraiment). Le serveur annonce
   * alors l'arrivée aux autres ; avant, le coureur n'apparaît ni dans « À proximité » ni (monde ouvert) sur la route.
   */
  private readySent = false;
  notifyReady(): void {
    if (this.readySent) return;
    this.readySent = true;
    this.net.ready();
  }

  /** Sens de marche de son coureur selon le serveur (null : pas encore d'instantané). */
  selfDir(): 1 | -1 | null {
    const s = this.net.getSelfSnapshot();
    return s ? (s.dir ?? 1) : null;
  }

  /** Distance (m) le long de la route à un coureur distant, quel que soit son sens ; null s'il n'est pas affiché. */
  distanceTo(riderId: string): number | null {
    return this.gaps.get(riderId) ?? null;
  }

  /** Poursuite en direct : tours de l'épreuve (0 sinon), et décalage des autres coureurs d'un demi-tour (m). */
  pursuitLaps = 0;
  oppositeM = 0;

  async connect(opts: { worldId?: string; inviteCode?: string; mode: RideMode; guest: boolean; aiRiders: number; aiLevel?: number; targetKmh?: number; laps?: number; draftingStrength?: number; trainerDifficulty: number; name: string; weather: RideWeather; equalEquipment?: boolean } & Pick<RideJoinOptions, 'equipped' | 'v3Equipment'>): Promise<string> {
    const role = opts.guest ? 'guest' : 'rider';
    const join = { role, displayName: opts.name, equipped: opts.equipped, v3Equipment: opts.v3Equipment, collisionFingerprint: this.collisionFingerprint, ...(this.wantsCollisionPilot ? { collisionPilot: true } as const : {}) } as const;
    const welcome = opts.inviteCode
      ? await this.net.joinByCode(opts.inviteCode, join)
      : await this.net.create(
          {
            routeId: this.track.route.id,
            // Les identifiants d'itinéraire se répètent d'une zone à l'autre (boucle-20-km…) : la zone les départage.
            ...(opts.worldId ? { worldId: opts.worldId } : {}),
            mode: opts.mode,
            stickyGroup: opts.mode === 'group',
            allowGuests: true,
            draftingStrength: opts.draftingStrength ?? 1,
            trainerDifficulty: opts.trainerDifficulty,
            aiRiders: opts.aiRiders,
            weather: opts.weather,
            ...(opts.aiLevel ? { aiLevel: opts.aiLevel } : {}),
            ...(opts.mode === 'group' && opts.targetKmh ? { targetKmh: opts.targetKmh } : {}),
            ...(opts.mode === 'race' && opts.laps ? { laps: opts.laps } : {}),
            equalEquipment: opts.equalEquipment ?? opts.mode === 'race',
          },
          join,
        );
    this.weather = welcome.options.weather ?? null;
    this.equalized = welcome.options.equalEquipment ?? welcome.options.mode === 'race';
    // Poursuite en direct sur un vélodrome : salle de course sans aspiration. Chacun voit l'autre de l'autre côté.
    if (welcome.options.mode === 'race' && welcome.options.draftingStrength === 0 && isTrackRoute(this.track.route.id)) {
      this.pursuitLaps = welcome.options.laps ?? 0;
      this.oppositeM = this.track.length / 2;
    }
    return welcome.inviteCode;
  }

  /** Position autoritaire de soi : aspiration fournie par le serveur et correction de distance. */
  selfDraft(): number {
    const s = this.net.getSelfSnapshot();
    return s ? s.draftPct / 100 : 0;
  }

  reconcile(localUnwrappedM: number, dt: number): number {
    return this.net.reconcileSelf(localUnwrappedM, dt);
  }

  /**
   * Réconciliation qui tient compte du demi-tour : `dir` et `distM` sont ceux du jeu (repère de l'itinéraire).
   * Après un demi-tour le serveur mesure la distance sur l'itinéraire inversé ; le décalage entre les deux
   * repères (tours compris) est recalculé sur le premier instantané du nouveau sens. Renvoie la correction à
   * ajouter à `distM`.
   */
  reconcileLocal(dir: 1 | -1, distM: number, dt: number): number {
    if (dir !== this.frameSign) {
      const self = this.net.getSelfSnapshot();
      if (!self) return 0;
      const L = this.track.length;
      const snapU = this.track.route.loop ? self.lap * L + self.distM : self.distM;
      const f = frameAfterTurn(dir, snapU, distM);
      this.frameSign = f.sign;
      this.frameOffset = f.offset;
      this.net.resetReconciliation();
    }
    return this.frameSign * this.net.reconcileSelf(this.frameSign * distM + this.frameOffset, dt);
  }

  onCompanion(cb: (c: CompanionCommand) => void): void {
    this.net.on('companion', cb);
  }

  /** Avatars des autres coureurs, à leur position interpolée. */
  render(dt: number, camera: THREE.Camera, refM = 0): InterpolatedRider[] {
    // Coureurs dont le jeu charge encore : ni montrés, ni comptés à proximité.
    const riders = this.net
      .getAllInterpolated()
      .filter((r) => r.id !== this.net.selfId && !this.net.roster.get(r.id)?.loading)
      .map((r) => toRouteFrame(r, this.track.length, !!this.track.route.loop, refM))
      .map((r) => (this.oppositeM ? { ...r, lateralM: TRACK_LANES.black, unwrappedM: r.unwrappedM + this.oppositeM, distM: (r.distM + this.oppositeM) % this.track.length } : r));
    const seen = new Set<string>();
    const L = this.track.length;
    for (const r of riders) {
      seen.add(r.id);
      this.gaps.set(r.id, gapAlongRoute(r.unwrappedM, refM, L, !!this.track.route.loop));
      let rem = this.remotes.get(r.id);
      if (!rem) {
        // Casque toujours, obligatoire en course, chrono en contre-la-montre (game/headgear.ts).
        const look = withHeadgear(r.avatar, this.gearKind, 1, { keepCap: true, bikeIndex: hashId(r.id) });
        const avatar = createAvatar(look);
        avatar.setFootDown?.(true);
        const seed = hashId(r.id);
        const selected = this.net.roster.get(r.id)?.v3Equipment;
        const equipment = selected?.style === (REAL_V3 ? 'real' : 'beta') ? selected : undefined;
        const v3 = crowdV3(avatar, look, seed >> 1, (seed & 1) === 1, undefined, { kind: this.gearKind, roll: 1 }, equipment);
        rem = { avatar, label: null, ...(v3 ? { v3 } : {}) };
        this.scene.add(rem.avatar.root);
        this.remotes.set(r.id, rem);
      }
      const root = rem.avatar.root;
      if (this.collision) {
        const goal = { distM: r.unwrappedM, lateral: r.lateralM, speedMs: r.speedMs };
        if (!rem.collisionPose) {
          if (!this.collision.isClear(this.track, goal.distM, goal.lateral)) {
            goal.lateral = 0;
            if (!this.collision.isClear(this.track, goal.distM, 0)) {
              root.visible = false;
              continue;
            }
          }
          rem.collisionPose = { follower: new CollisionPoseFollower(this.track, this.collision), pose: goal };
        } else {
          const { follower, pose } = rem.collisionPose;
          follower.follow(pose, goal, dt, false, pose);
        }
        const pose = rem.collisionPose.pose;
        r.unwrappedM = pose.distM;
        r.lateralM = pose.lateral;
        r.speedMs = pose.speedMs;
      }
      const p = this.collision ? this.track.positionAt(r.unwrappedM, r.lateralM, this.sample) : this.track.linePositionAt(r.unwrappedM, r.lateralM, r.speedMs, this.sample);
      // À contresens (demi-tour) : cap retourné, pente inversée. Monde ouvert : roues sur la chaussée dessinée.
      const yaw = Math.atan2(p.dirX, p.dirZ) + (r.dir === -1 ? Math.PI : 0);
      roadPose(p.x, p.z, Math.sin(yaw), Math.cos(yaw), p.y + 0.06, Math.atan(p.grade / 100) * r.dir, BIKE_FRONT_M, BIKE_REAR_M, _pose);
      root.position.set(p.x, _pose.y, p.z);
      root.rotation.set(0, 0, 0);
      root.rotateY(yaw);
      root.rotateX(-_pose.pitch);
      const dist = camera.position.distanceTo(root.position);
      root.visible = dist < 600;
      if (dist < 250) {
        // FTP des autres coureurs inconnue ici : 250 W de référence.
        rem.avatar.setEffort?.(r.watts / 250, r.hr !== undefined ? r.hr / 190 : undefined);
        const lean = this.track.leanAt(r.unwrappedM, r.speedMs, r.dir === -1 ? -1 : 1);
        const bank = (this.banks.get(r.id) ?? 0) + (lean - (this.banks.get(r.id) ?? 0)) * Math.min(1, dt * 3);
        this.banks.set(r.id, bank);
        // À l'arrêt (salon, grille), la cadence envoyée ne fait pas pédaler : pied à terre.
        rem.avatar.update(dt, r.speedMs < 0.3 ? 0 : r.cadence, r.speedMs, r.pose, bank);
        rem.v3?.update(dt, r.cadence, r.speedMs, r.pose, { effort: r.watts / 250, transitions: true });
        // Corps et tenue V3 (maillages à squelette) : jamais masqués « hors champ ». Leur sphère englobante, calculée
        // une fois, pouvait être fausse : tout près de la caméra, seuls la tête et le vélo restaient (22/11/2026).
        // Revu de temps en temps, les articles de la tenue arrivant après le corps.
        if (rem.v3 && ++this.cullFrame % 90 === 0) keepSkinsDrawn((rem.v3 as unknown as { group: THREE.Object3D }).group);
      } else if (rem.v3 && root.visible && Math.random() < 1 / 30) {
        // Trop loin pour être animé : mise à jour de temps en temps pour que le coureur V3 se charge.
        rem.v3.update(1 / 60, r.cadence, r.speedMs, r.pose, { effort: r.watts / 250 });
      }
      rem.avatar.setShadows(dist < 40);
      if (rem.v3) applyRiderShadows(root, dist < 40, (rem.v3 as unknown as { group: THREE.Object3D }).group);
      this.updateMarker(rem, r.id, r.name, root.position, dist);
    }
    for (const [id, rem] of this.remotes) {
      if (seen.has(id)) continue;
      this.dropMarker(rem);
      rem.v3?.dispose();
      this.scene.remove(rem.avatar.root);
      this.remotes.delete(id);
      this.banks.delete(id);
      this.gaps.delete(id);
    }
    return riders;
  }

  /** Ami de la salle : repère au-dessus de sa tête (créé ou retiré si l'amitié change en cours de route). */
  private updateMarker(rem: Remote, id: string, name: string, at: THREE.Vector3, dist: number): void {
    const friend = this.net.friendIds.has(id);
    if (!friend) return this.dropMarker(rem);
    if (!rem.label) {
      rem.label = friendMarker(name);
      this.scene.add(rem.label);
    }
    rem.label.position.set(at.x, at.y + 2.1, at.z);
    rem.label.visible = dist > FRIEND_MARKER_NEAR_M && dist < FRIEND_MARKER_FAR_M;
  }

  private dropMarker(rem: Remote): void {
    if (!rem.label) return;
    this.scene.remove(rem.label);
    rem.label.material.map?.dispose();
    rem.label.material.dispose();
    rem.label = null;
  }

  async dispose(): Promise<void> {
    for (const rem of this.remotes.values()) {
      this.dropMarker(rem);
      rem.v3?.dispose();
      this.scene.remove(rem.avatar.root);
    }
    this.remotes.clear();
    await this.net.leave().catch(() => undefined);
  }
}
