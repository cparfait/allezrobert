/**
 * Salle Colyseus « ride » : sortie privée sur invitation, boucle autoritaire à 10 Hz.
 *
 * Rôles : `rider` (avec matériel), `guest` (invité sans matériel), `companion` (appli
 * compagnon du même compte : ne roule pas, relaie ses commandes vers le jeu).
 * Diffusion : messages simples msgpack (voir `NET_MSG` dans packages/shared/src/net.ts) —
 * liste des coureurs à chaque changement, instantané compact à chaque tick.
 * Reconnexion : `allowReconnection` pendant RECONNECT_GRACE_S (le coureur reste sur la
 * route, en roue libre) ; un nouvel onglet du même compte reprend le même coureur.
 * Hôte : le créateur ; s'il part, le rôle passe au plus ancien humain connecté.
 * Salle publique (`PublicRideRoom`, monde ouvert) : mêmes mécanismes, mais entrée libre pour
 * les comptes, aucun hôte ni départ, IA d'ambiance cédant la place aux humains, demi-tours.
 */
import { randomInt } from 'node:crypto';
import { CloseCode, Room, ServerError, type AuthContext, type Client, type RoomException, type RoomMethodName } from '@colyseus/core';
import { z } from 'zod';
import {
  COLLISION_VERSION_CLOSE,
  COLLISION_VERSION_ERROR,
  COLLISION_PILOT_ERROR,
  COLLISION_PILOT_DISABLED,
  COSMETICS,
  MAX_RIDERS_PER_ROOM,
  NET_MSG,
  NET_TICK_HZ,
  PUBLIC_AMBIENT_AI,
  PUBLIC_CHAT_RADIUS_M,
  PUBLIC_VOICE_FAR_M,
  PUBLIC_VOICE_NEAR_M,
  encodeSnapshot,
  lookWithItem,
  type CompanionCommand,
  type RideEventMsg,
  type RideResult,
  type RideRole,
  type RideWeather,
  type TuneEvent,
  type RosterMsg,
  type FriendsHereMsg,
  type WelcomeMsg,
  type V3RideEquipment,
} from '@allezrobert/shared';
import { COLLISION_PILOT_ROUTE, createPilotBuildingCollision, tunedBikeSetup, type RouteBuildingCollision } from '@allezrobert/physics';
import { pilotCollisionAuthority } from './collision-authority.ts';
import { reconnectionCollisionProof } from './ride-transport.ts';
import { RideSimulation, resolveRideOptions, type SimRider } from './simulation.ts';
import { normalizeCode } from './registry.ts';
import { rideServices, type RideServices } from './services.ts';
import type { RouteEntry } from './routes.ts';
import { TickStats } from './tick-stats.ts';
import { sanitizeName } from '../db/repos.ts';
import { serverBike } from '../progression/atelier.ts';
import { validateEquipped } from '../progression/xp.ts';
import { resolveV3RideEquipment } from '../progression/v3Equipment.ts';

const finite = z.number().refine(Number.isFinite, 'nombre fini attendu');

const CreateOptionsSchema = z
  .object({
    routeId: z.string().max(80).optional(),
    /** Zone de l'itinéraire : plusieurs zones portent le même identifiant (« boucle-20-km »). */
    worldId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/).optional(),
    mode: z.enum(['free', 'group', 'race', 'workout', 'ftpTest', 'open', 'challenge']).optional(),
    stickyGroup: z.boolean().optional(),
    allowGuests: z.boolean().optional(),
    draftingStrength: finite.optional(),
    trainerDifficulty: finite.optional(),
    aiRiders: finite.optional(),
    startAt: finite.optional(),
    name: z.string().max(60).optional(),
    laps: finite.optional(),
    aiPaceWkg: finite.optional(),
    weather: z
      .object({
        hour: finite.transform((v) => Math.min(Math.max(v, 0), 24)),
        clouds: finite.transform((v) => Math.min(Math.max(v, 0), 1)),
        rain: finite.transform((v) => Math.min(Math.max(v, 0), 1)),
        fog: finite.transform((v) => Math.min(Math.max(v, 0), 1)),
        windMs: finite.transform((v) => Math.min(Math.max(v, 0), 25)),
        evolving: z.boolean(),
        seed: finite.transform((v) => Math.round(Math.abs(v)) % 100000),
        windFromDeg: finite.transform((v) => ((v % 360) + 360) % 360).optional(),
      })
      .optional(),
    aiLevel: finite.optional(),
    paceWkg: finite.optional(),
    targetKmh: finite.optional(),
    equalEquipment: z.boolean().optional(),
  })
  .passthrough();

const JoinOptionsSchema = z
  .object({
    inviteCode: z.string().max(16).optional(),
    token: z.string().max(4096).optional(),
    role: z.enum(['rider', 'guest', 'companion']).optional(),
    displayName: z.string().max(60).optional(),
    equipped: z.record(z.string().max(40), z.string().max(100)).refine(value => Object.keys(value).length <= 30).optional(),
    v3Equipment: z.object({
      style: z.enum(['real', 'beta']),
      bike: z.string().min(1).max(100),
      wheels: z.string().max(100).optional(),
      color: z.number().int().min(0).max(500),
      livery: z.string().regex(/^(?:stock|[a-f0-9]{16}\.webp)$/).optional(),
      hue: finite.optional(),
      sex: z.enum(['male', 'female']).optional(),
      kit: z.record(z.string().max(40), z.object({ id: z.number().int(), color: z.number().int().min(0).max(500), hue: finite.optional() }))
        .refine(value => Object.keys(value).length <= 30).optional(),
    }).optional(),
    near: z.string().max(40).optional(),
  })
  .passthrough();

const TelemetrySchema = z.object({
  seq: z.number().int().min(0),
  t: finite,
  watts: finite.transform((v) => Math.min(Math.max(v, 0), 2500)),
  cadence: finite.transform((v) => Math.min(Math.max(v, 0), 250)),
  hr: finite.transform((v) => Math.min(Math.max(v, 0), 250)).optional(),
  gear: finite.transform((v) => Math.min(Math.max(Math.round(v), 0), 47)),
  steer: finite.transform((v) => Math.min(Math.max(v, -10), 10)),
  guestThrottle: finite.optional(),
});

const ChatSchema = z.object({ text: z.string().min(1).max(500) });
const RideOnSchema = z.object({ to: z.string().min(1).max(40) });
const StartSchema = z.object({ countdownS: finite.optional() }).optional();
const HostOptionsSchema = z.object({
  allowGuests: z.boolean().optional(),
  stickyGroup: z.boolean().optional(),
  draftingStrength: finite.optional(),
  paceWkg: finite.nullable().optional(),
  targetKmh: finite.nullable().optional(),
  leaderId: z.string().max(40).optional(),
});
const RegroupSchema = z.object({ active: z.boolean().optional() }).optional();
const TargetSchema = z.object({ riderId: z.string().min(1).max(40) });
const PingSchema = z.object({ t: finite });
const CompanionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('shift'), action: z.enum(['up', 'down']) }),
  z.object({ kind: z.literal('pause') }),
  z.object({ kind: z.literal('resume') }),
  z.object({ kind: z.literal('camera'), camera: z.enum(['chase', 'cockpit', 'action', 'gopro', 'drone', 'tv', 'photo']) }),
  z.object({ kind: z.literal('fan'), percent: finite.transform((v) => Math.min(Math.max(Math.round(v), 0), 100)) }),
  z.object({ kind: z.literal('rideOn'), to: z.string().min(1).max(40) }),
  z.object({ kind: z.literal('chat'), text: z.string().min(1).max(500) }),
]);
const CompanionStateSchema = z
  .object({
    gear: finite.optional(),
    gearLabel: z.string().max(16).optional(),
    paused: z.boolean().optional(),
    camera: z.enum(['chase', 'cockpit', 'action', 'gopro', 'drone', 'tv', 'photo']).optional(),
    fanPercent: finite.optional(),
  })
  .strip();

interface AuthData {
  role: RideRole;
  userId?: string;
  name: string;
  /** Salle publique : coureur près de qui apparaître. */
  near?: string;
  equipped?: Record<string, string>;
  v3Equipment?: V3RideEquipment;
}

interface ClientData {
  role: RideRole;
  userId?: string;
  riderId?: string;
  /** Connexion remplacée par une autre du même compte : son départ n'affecte pas le coureur. */
  replaced?: boolean;
}

/** Heure légale de Paris (0–24, fraction = minutes). */
function parisHour(at = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(at);
  const get = (t: string): number => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get('hour') + get('minute') / 60;
}

/** Météo d'une salle publique : même ciel pour tous, choisi à la création par le serveur. */
function publicWeather(): RideWeather {
  return { hour: parisHour(), clouds: 0.25, rain: 0, fog: 0, windMs: 2, evolving: true, seed: randomInt(100_000) };
}

/** Salles actives (statistiques de tick pour /api/health). */
export const activeRooms = new Set<RideRoom>();

export class RideRoom extends Room {
  override maxClients = 2 * MAX_RIDERS_PER_ROOM;
  /** Salle publique du monde ouvert (redéfini par `PublicRideRoom`). */
  protected get isPublic(): boolean {
    return false;
  }
  sim!: RideSimulation;
  inviteCode = '';
  hostId = '';
  readonly tickStats = new TickStats(600);
  private svc!: RideServices;
  private routeId = '';
  /** Itinéraire de la salle, gardé par référence : il reste valable même sorti du cache des itinéraires à la demande. */
  private route!: RouteEntry;
  private collisionFingerprint?: string;
  private collisionPilot = false;
  private creatorAuthorized = false;
  private aiAdded = false;
  private riderSeq = 0;
  private readonly clientByRider = new Map<string, Client>();
  private readonly riderByUser = new Map<string, string>();
  private readonly kickedUsers = new Set<string>();
  private readonly chatTimes = new Map<string, number[]>();
  private readonly rideOnTimes = new Map<string, number>();
  /** Comptes amis de chaque compte présent (chargés à l'entrée) : jamais envoyés, seulement les coureurs qui en découlent. */
  private readonly friendsByUser = new Map<string, Set<string>>();
  /** Dernière liste d'amis présents envoyée à chaque client (envoi seulement si elle change). */
  private readonly sentFriends = new WeakMap<Client, string>();
  private readonly snapBuf: number[] = [];

  override async onCreate(options: unknown): Promise<void> {
    this.svc = rideServices();
    const parsed = CreateOptionsSchema.safeParse(options ?? {});
    const o = parsed.success ? parsed.data : {};
    const pub = this.isPublic;
    // Compte exigé AVANT de bâtir la simulation : `onAuth` ne passe qu'à la connexion WebSocket, après
    // `onCreate`. Sans ce contrôle, un appel anonyme au matchmaking créait une salle (tracé, boucle à 10 Hz)
    // gardée le temps de la réservation. Le client joint toujours son jeton de jeu aux options de création.
    const rawToken = (options as { token?: unknown } | null | undefined)?.token;
    const creator = typeof rawToken === 'string' && rawToken.length <= 4096 ? await this.svc.authenticate(rawToken, undefined) : null;
    if (!creator) throw new ServerError(401, pub ? 'Connexion requise pour rouler en monde ouvert' : 'Connexion requise pour créer une sortie');
    if (o.routeId === COLLISION_PILOT_ROUTE && !this.svc.routes.has(o.routeId)) throw new ServerError(503, COLLISION_VERSION_ERROR);
    // L'itinéraire doit exister : chargé au démarrage, ou lu à la demande dans la zone indiquée.
    const routes = this.svc.routes;
    let route = o.routeId ? await routes.ensure(o.routeId, o.worldId) : undefined;
    if (!route && !pub) {
      if (!o.routeId) route = routes.resolve(undefined);
      else if (!routes.strict) {
        // Sans index des zones (développement, tests) : repli historique sur le premier itinéraire.
        route = routes.resolve(o.routeId);
      } else if (routes.isAmbiguous(o.routeId, o.worldId)) {
        // Ancien client, qui ne dit pas sa zone : même repli qu'avant plutôt qu'un refus, mais signalé.
        this.svc.log('warn', `itinéraire ${o.routeId} présent dans plusieurs zones et zone non précisée : repli sur le premier itinéraire`);
        route = routes.resolve(o.routeId);
      } else {
        // Plus de repli silencieux sur un autre tracé (pentes fausses pour tout le groupe).
        throw new ServerError(404, `Itinéraire inconnu : ${o.routeId}`);
      }
    }
    if (!route || (pub && !this.svc.publicRoutes.includes(route.data.id))) throw new ServerError(404, 'Zone inconnue');
    this.route = route;
    this.routeId = route.data.id;
    let collision: RouteBuildingCollision | undefined;
    if (this.routeId === COLLISION_PILOT_ROUTE) {
      if (!pub && o.collisionPilot === true && !this.svc.collisionPilot) throw new ServerError(409, COLLISION_PILOT_DISABLED);
      try {
        const authority = await pilotCollisionAuthority(route.data);
        this.collisionFingerprint = authority.fingerprint;
        if (!pub && this.svc.collisionPilot && o.collisionPilot === true) {
          collision = createPilotBuildingCollision(authority.data.obstacles);
        }
      } catch (error) {
        this.svc.log('warn', `Manifeste de collision indisponible (${this.routeId}) : ${String(error)}`);
        throw new ServerError(503, COLLISION_VERSION_ERROR);
      }
      if (o.collisionFingerprint !== this.collisionFingerprint) throw new ServerError(409, COLLISION_VERSION_ERROR);
    }
    this.collisionPilot = !!collision;
    // Monde ouvert : heure et météo du premier joueur (il a ouvert la salle en cliquant sur « Rejoindre »), figées pour
    // tous ceux qui arrivent ensuite ; à défaut, l'heure de Paris et un ciel clair.
    const opts = resolveRideOptions(
      (pub
        ? { routeId: route.data.id, mode: 'free', allowGuests: false, stickyGroup: false, draftingStrength: 1, aiRiders: PUBLIC_AMBIENT_AI, weather: o.weather ?? publicWeather() }
        : o) as Parameters<typeof resolveRideOptions>[0],
      route.data.id,
    );
    // Heure et météo comptées depuis la création de la salle, sur l'horloge du serveur : le même ciel
    // pour tous, même pour qui arrive plus tard ou fait une pause.
    if (opts.weather) opts.weather.at = Date.now();
    this.inviteCode = this.svc.registry.newInviteCode();
    opts.inviteCode = this.inviteCode;
    this.sim = new RideSimulation(route.data, opts, Date.now(), { guestMaxWkg: this.svc.guestMaxWkg, seed: this.roomId, collision });
    if (pub) {
      this.sim.segmentsEnabled = false;
      this.sim.hideLoading = true;
    }
    const entry = this.svc.registry.register({
      roomId: this.roomId,
      inviteCode: this.inviteCode,
      routeId: this.routeId,
      mode: opts.mode,
      name: opts.name ?? route.data.name,
      allowGuests: opts.allowGuests,
      hostUserId: undefined,
      public: pub,
    });
    if (pub)
      entry.positions = () =>
        this.sim.riders.filter((r) => r.kind !== 'ai').map((r) => ({ riderId: r.id, userId: r.userId, d: this.sim.forwardPositionOf(r.id) ?? 0, dir: r.dir, ...(r.loading ? { loading: true } : {}) }));
    if (!pub) void this.setPrivate(true).catch((err) => this.svc.log('warn', `salle ${this.roomId} non masquée : ${(err as Error).message}`));
    this.maxMessagesPerSecond = 60;
    this.registerHandlers();
    this.setSimulationInterval((deltaMs) => this.update(deltaMs), 1000 / NET_TICK_HZ);
    activeRooms.add(this);
    this.svc.log('info', `${pub ? 'salle publique' : 'sortie'} créée ${this.roomId} (${this.routeId}, ${opts.mode})`);
  }

  override async onAuth(_client: Client, options: unknown, context: AuthContext): Promise<AuthData> {
    const parsed = JoinOptionsSchema.safeParse(options ?? {});
    if (!parsed.success) throw new ServerError(400, 'Options de connexion invalides');
    const o = parsed.data;
    const role: RideRole = o.role ?? 'rider';
    const pub = this.isPublic;
    // Salle publique : pas de créateur ni de code, mais un compte obligatoire.
    const isCreator = !pub && !this.creatorAuthorized;
    if (!pub && !isCreator && normalizeCode(o.inviteCode ?? '') !== this.inviteCode) throw new ServerError(403, "Code d'invitation invalide");
    // Le compagnon ne simule rien : pas de preuve d'obstacles à fournir.
    if (role !== 'companion' && this.collisionFingerprint && o.collisionFingerprint !== this.collisionFingerprint) throw new ServerError(409, COLLISION_VERSION_ERROR);
    if (role !== 'companion' && this.collisionPilot && o.collisionPilot !== true) throw new ServerError(409, COLLISION_PILOT_ERROR);
    if (pub && role === 'guest') throw new ServerError(403, 'Connexion requise pour rouler en monde ouvert');
    const cookie = context.headers?.get?.('cookie') ?? undefined;
    const user = await this.svc.authenticate(o.token ?? context.token, cookie);
    if (isCreator) {
      if (!user || role === 'companion') throw new ServerError(401, 'Connexion requise pour créer une sortie');
      this.creatorAuthorized = true;
    }
    if (user && this.kickedUsers.has(user.userId)) throw new ServerError(403, "Tu as été retiré de cette sortie par l'organisateur");
    if (role === 'guest' && !this.sim.options.allowGuests && !isCreator) throw new ServerError(403, "L'organisateur n'accepte pas d'invités");
    if (role !== 'companion' && this.sim.isFull && !(user && this.riderByUser.has(user.userId))) throw new ServerError(409, 'Sortie complète');
    if (pub && role === 'companion' && !(user && this.riderByUser.has(user.userId))) throw new ServerError(403, 'Aucun coureur de ce compte dans la salle');
    if (!user) {
      if (role === 'guest' && this.svc.allowAnonymousGuests) return { role, name: sanitizeName(o.displayName ?? '') || 'Invité' };
      throw new ServerError(401, 'Connexion requise');
    }
    return { role, userId: user.userId, name: user.name, equipped: o.equipped, v3Equipment: o.v3Equipment, ...(pub && o.near ? { near: o.near } : {}) };
  }

  override async onJoin(client: Client, _options?: unknown): Promise<void> {
    const auth = client.auth as AuthData;
    const now = Date.now();
    if (auth.role === 'companion') {
      client.userData = { role: 'companion', userId: auth.userId } satisfies ClientData;
      this.svc.registry.join(this.roomId, auth.userId!, 'companion');
      client.send(NET_MSG.welcome, this.welcome('companion', this.riderByUser.get(auth.userId!) ?? ''));
      return;
    }

    let rider: SimRider | undefined;
    let created = false;
    const existingId = auth.userId ? this.riderByUser.get(auth.userId) : undefined;
    if (existingId) {
      // Même compte depuis un autre onglet / appareil : reprise du coureur existant.
      rider = this.sim.get(existingId);
      const old = this.clientByRider.get(existingId);
      if (old && old !== client) {
        (old.userData as ClientData).replaced = true;
        old.leave(CloseCode.CONSENTED, 'replaced');
      }
    }
    if (!rider) {
      const profile = auth.userId ? await this.svc.loadProfile(auth.userId).catch(() => null) : null;
      const kind = auth.role === 'guest' ? 'guest' : 'human';
      // Vélo recalculé par le serveur à partir des pièces possédées (jamais des valeurs du client) ;
      // pièces affichées = pièces équipées. Invité : vélo par défaut.
      const rankedEquipment = this.sim.options.mode === 'race';
      const level = profile?.level ?? 1, owned = profile?.owned ?? [];
      const equalized = this.sim.options.equalEquipment;
      if (rankedEquipment && kind === 'human' && auth.equipped) {
        const locked = validateEquipped(auth.equipped, level, owned);
        if (locked) throw new ServerError(403, locked);
      }
      const setup = profile && kind === 'human' ? serverBike(auth.equipped ?? profile.equipped ?? {}, level, owned, equalized, rankedEquipment) : null;
      let v3: ReturnType<typeof resolveV3RideEquipment>;
      if (auth.v3Equipment && kind === 'human' && this.svc.v3Catalog) {
        const catalog = await this.svc.v3Catalog(auth.v3Equipment.style).catch(() => undefined);
        if (catalog) v3 = resolveV3RideEquipment(auth.v3Equipment, catalog, level, owned, rankedEquipment);
        if (rankedEquipment && !v3) throw new ServerError(403, 'Équipement non autorisé dans cette course. Vérifie les pièces et le niveau du compte.');
      }
      const bike = v3 && !equalized ? tunedBikeSetup(v3.setup, (setup?.tune ?? []).filter(id => id !== auth.equipped?.wheelset)).bike : setup?.bike;
      let avatar = profile?.avatar;
      if (avatar && auth.equipped && !v3) {
        for (const item of COSMETICS) {
          if (item.id === auth.equipped[item.slot] && item.id !== profile?.equipped?.[item.slot]) avatar = lookWithItem(avatar, item);
        }
      }
      const added = this.sim.addRider(
        {
          id: `r${++this.riderSeq}`,
          name: profile?.displayName ?? auth.name,
          kind,
          ...(auth.userId ? { userId: auth.userId } : {}),
          ...(profile ? { avatar: { ...avatar!, tune: setup?.tune ?? [], ...(profile.heightCm ? { heightCm: profile.heightCm } : {}) }, riderMassKg: profile.weightKg, ftpWatts: profile.ftpWatts } : {}),
          ...(bike ? { bike } : {}),
          ...(v3 ? { v3Equipment: v3.equipment } : {}),
          shareHr: kind === 'human' && !!profile?.consentHr,
        },
        now,
      );
      if (!added) throw new ServerError(409, 'Sortie complète');
      rider = added;
      created = true;
      // Rejoindre un ami : apparition dans sa roue.
      if (this.isPublic) {
        if (auth.near) this.sim.placeNear(rider.id, auth.near);
        // Le jeu met du temps à démarrer : placement refait quand il envoie `ready`.
        this.sim.deferPlacement(rider.id, auth.near);
      }
      if (auth.userId) {
        this.riderByUser.set(auth.userId, rider.id);
        if (this.svc.friendsOf) {
          const ids = await this.svc.friendsOf(auth.userId).catch(() => []);
          this.friendsByUser.set(auth.userId, new Set(ids));
        }
        if (kind === 'human') {
          const pbs = await this.svc.personalBests(auth.userId, this.routeId).catch(() => []);
          this.sim.setPersonalBests(auth.userId, pbs);
        }
      }
    }
    this.sim.setConnected(rider.id, true);
    client.userData = { role: auth.role, riderId: rider.id, ...(auth.userId ? { userId: auth.userId } : {}) } satisfies ClientData;
    this.clientByRider.set(rider.id, client);
    if (auth.userId) this.svc.registry.join(this.roomId, auth.userId, auth.role, rider.id);

    if (!this.isPublic && !this.hostId && auth.userId) this.setHost(rider.id, false);
    if (!this.aiAdded) {
      this.aiAdded = true;
      // IA au niveau du créateur (× aiLevel) : elles complètent le peloton quand on est peu nombreux.
      if (this.sim.options.aiRiders > 0) this.sim.addAiRiders(this.sim.options.aiRiders, now, rider.ftpWatts * this.sim.options.aiLevel);
    } else if (rider.kind !== 'ai' && (created || !this.isPublic)) {
      // Course au salon, monde ouvert : une IA cède sa place à chaque humain qui arrive (taille du peloton constante).
      const gone = this.sim.yieldAiSlot(this.isPublic);
      if (gone) this.broadcastEvent({ kind: 'leave', riderId: gone.id });
    }
    client.send(NET_MSG.welcome, this.welcome(auth.role, rider.id));
    this.broadcastRoster();
    // L'arrivée n'est annoncée qu'une fois son jeu chargé (`ready`), pas pendant le chargement.
    this.notifyCompanions(auth.userId);
    this.updateLock();
  }

  override onDrop(client: Client): void {
    const ud = client.userData as ClientData | undefined;
    if (!ud || ud.replaced) return;
    if (ud.riderId) {
      this.sim.setConnected(ud.riderId, false);
      this.broadcastRoster();
    }
    try {
      // Salle en cours de fermeture (arrêt du serveur) : la promesse est rejetée, pas d'exception synchrone.
      // Sans ce `catch`, le rejet non rattrapé arrêtait le processus.
      void Promise.resolve(this.allowReconnection(client, this.svc.reconnectGraceS)).catch(() => undefined);
    } catch {
      // Pas de reconnexion possible.
    }
  }

  override onReconnect(client: Client): void {
    const ud = client.userData as ClientData | undefined;
    const proof = this.collisionFingerprint ? reconnectionCollisionProof(client) : undefined;
    const mismatch = this.collisionFingerprint && proof?.fingerprint !== this.collisionFingerprint;
    if (ud?.role !== 'companion' && (mismatch || (this.collisionPilot && !proof?.pilot))) {
      // Colyseus a déjà transféré le socket de la place réservée. onLeave doit libérer ce coureur.
      if (ud?.riderId && this.clientByRider.get(ud.riderId)?.userData === ud) this.clientByRider.set(ud.riderId, client);
      client.leave(COLLISION_VERSION_CLOSE, mismatch ? COLLISION_VERSION_ERROR : COLLISION_PILOT_ERROR);
      return;
    }
    if (!ud) return;
    if (ud.riderId) {
      this.sim.setConnected(ud.riderId, true);
      this.clientByRider.set(ud.riderId, client);
      this.broadcastRoster();
    }
    // Resynchronisation complète (phase, hôte, liste) après la coupure.
    client.send(NET_MSG.welcome, this.welcome(ud.role, ud.riderId ?? (ud.userId ? this.riderByUser.get(ud.userId) ?? '' : '')));
  }

  override onLeave(client: Client): void {
    const ud = client.userData as ClientData | undefined;
    if (!ud || ud.replaced) return;
    if (ud.role === 'companion') {
      if (ud.userId) this.svc.registry.leave(this.roomId, ud.userId, 'companion');
      return;
    }
    const riderId = ud.riderId;
    if (!riderId || this.clientByRider.get(riderId) !== client) return;
    this.clientByRider.delete(riderId);
    this.sim.removeRider(riderId);
    if (ud.userId) {
      this.riderByUser.delete(ud.userId);
      this.friendsByUser.delete(ud.userId);
      this.svc.registry.leave(this.roomId, ud.userId, ud.role);
    }
    this.broadcastEvent({ kind: 'leave', riderId });
    if (this.sim.leaderId === riderId) this.broadcastEvent({ kind: 'options', options: this.sim.updateHostOptions({ leaderId: '' }) });
    if (this.hostId === riderId) this.migrateHost();
    this.broadcastRoster();
    this.notifyCompanions(ud.userId);
    this.updateLock();
  }

  /** Ticks en échec d'affilée (remis à zéro par un tick réussi). */
  private tickFailures = 0;
  private lastExceptionLogAt = 0;

  /**
   * Erreur imprévue dans la salle : journalisée, jamais propagée au processus (les autres sorties
   * continuent). Colyseus n'entoure la boucle, les messages et les minuteurs d'un try/catch que si
   * cette méthode existe. Les refus normaux (`ServerError` de `onCreate`, `onAuth`…) passent aussi
   * par ici avant d'être renvoyés au client : ils ne sont pas des pannes.
   * Une boucle qui échoue 20 fois d'affilée (2 s) est tenue pour cassée : la salle est fermée.
   */
  override onUncaughtException(error: RoomException, methodName: RoomMethodName): void {
    const cause = (error as { cause?: unknown }).cause;
    if (cause instanceof ServerError) return;
    const tick = methodName === 'setTimestep' || methodName === 'setFixedTimestep';
    if (tick) this.tickFailures++;
    const now = Date.now();
    if (!tick || this.tickFailures === 1 || now - this.lastExceptionLogAt > 5000) {
      this.lastExceptionLogAt = now;
      const detail = cause instanceof Error ? (cause.stack ?? cause.message) : error.message;
      this.svc?.log('error', `salle ${this.roomId} (${this.routeId}), ${methodName} : ${detail}`);
    }
    if (tick && this.tickFailures >= 20) {
      this.tickFailures = 0;
      this.svc?.log('error', `salle ${this.roomId} fermée : boucle de simulation en échec répété`);
      void this.disconnect(CloseCode.WITH_ERROR).catch(() => undefined);
    }
  }

  /**
   * Compte suspendu ou supprimé par l'administration : ses connexions à cette salle (coureur, compagnon) sont
   * fermées tout de suite et il ne peut plus y revenir. Renvoie le nombre de connexions fermées.
   */
  ejectUser(userId: string): number {
    this.kickedUsers.add(userId);
    let closed = 0;
    for (const c of [...this.clients]) {
      if ((c.userData as ClientData | undefined)?.userId !== userId) continue;
      c.leave(CloseCode.CONSENTED, 'suspended');
      closed++;
    }
    // Coureur en attente de reconnexion (plus de connexion à fermer) : retiré de la simulation.
    const riderId = this.riderByUser.get(userId);
    if (riderId && !this.clientByRider.has(riderId)) {
      this.sim.removeRider(riderId);
      this.riderByUser.delete(userId);
      this.broadcastEvent({ kind: 'leave', riderId });
      this.broadcastRoster();
    }
    return closed;
  }

  override onDispose(): void {
    activeRooms.delete(this);
    this.svc.registry.unregister(this.roomId);
    this.svc.log('info', `sortie fermée ${this.roomId}`);
  }

  /* ───────────── Boucle ───────────── */

  private update(deltaMs: number): void {
    const t0 = performance.now();
    const now = Date.now();
    const dt = Math.min(Math.max(deltaMs / 1000, 0.02), 0.25);
    const res = this.sim.step(now, dt);
    for (const ev of res.events) {
      this.broadcastEvent(ev);
      if (ev.kind === 'results') this.rewardRace(ev.results);
    }
    for (const e of res.efforts) {
      this.svc
        .recordEffort({ userId: e.userId, routeId: this.routeId, segmentId: e.segmentId, elapsedMs: e.elapsedMs, rideId: this.roomId })
        .catch((err) => this.svc.log('warn', `effort non enregistré : ${(err as Error).message}`));
      // Montée chronométrée bouclée en salle : récompenses « kom » (1) et « kom-5 » (5).
      if (this.sim.route.segments.find((s) => s.id === e.segmentId)?.kind === 'kom' && this.svc.rewardKom)
        this.svc.rewardKom(e.userId).catch((err) => this.svc.log('warn', `récompense KOM : ${(err as Error).message}`));
    }
    const snap = encodeSnapshot(this.sim.tick, now, this.sim.rows(), this.snapBuf);
    this.broadcast(NET_MSG.snapshot, snap);
    this.tickStats.add(performance.now() - t0);
    this.tickFailures = 0;
  }

  /** Comptes déjà récompensés pour le classement de cette course. */
  private readonly raceRewarded = new Set<string>();

  /** Podium et victoire (classement autoritaire de la course) : récompenses de l'atelier. */
  private rewardRace(results: readonly RideResult[]): void {
    if (this.sim.options.mode !== 'race' || !this.svc.rewardEvents) return;
    for (const r of results) {
      if (r.isAI || r.isGuest || r.status !== 'finished' || r.rank < 1 || r.rank > 3) continue;
      const userId = this.sim.get(r.riderId)?.userId;
      if (!userId || this.raceRewarded.has(userId)) continue;
      this.raceRewarded.add(userId);
      const events: TuneEvent[] = r.rank === 1 ? ['podium', 'win'] : ['podium'];
      this.svc.rewardEvents(userId, events).catch((err) => this.svc.log('warn', `récompense de course : ${(err as Error).message}`));
    }
  }

  /** Un tick manuel (tests) sans attendre l'horloge. */
  stepForTest(deltaMs = 100): void {
    this.update(deltaMs);
  }

  /* ───────────── Messages ───────────── */

  private registerHandlers(): void {
    this.onMessage(NET_MSG.telemetry, (client: Client, raw: unknown) => {
      const ud = client.userData as ClientData | undefined;
      if (!ud?.riderId) return;
      const p = TelemetrySchema.safeParse(raw);
      if (p.success) this.sim.setTelemetry(ud.riderId, p.data as never, Date.now());
    });

    this.onMessage(NET_MSG.chat, (client: Client, raw: unknown) => {
      const p = ChatSchema.safeParse(raw);
      if (p.success) this.doChat(client, p.data.text);
    });

    this.onMessage(NET_MSG.rideOn, (client: Client, raw: unknown) => {
      const p = RideOnSchema.safeParse(raw);
      if (p.success) this.doRideOn(client, p.data.to);
    });

    this.onMessage(NET_MSG.companion, (client: Client, raw: unknown) => {
      const ud = client.userData as ClientData | undefined;
      if (!ud?.userId || ud.role !== 'companion') return;
      const p = CompanionSchema.safeParse(raw);
      if (!p.success) return;
      const cmd = p.data as CompanionCommand;
      if (cmd.kind === 'chat') return this.doChat(client, cmd.text);
      if (cmd.kind === 'rideOn') return this.doRideOn(client, cmd.to);
      const riderId = this.riderByUser.get(ud.userId);
      const game = riderId ? this.clientByRider.get(riderId) : undefined;
      if (!game) {
        client.send(NET_MSG.event, { kind: 'error', code: 'no_game', message: "Le jeu n'est pas connecté à cette sortie" } satisfies RideEventMsg);
        return;
      }
      game.send(NET_MSG.companion, cmd);
    });

    this.onMessage(NET_MSG.companionState, (client: Client, raw: unknown) => {
      const ud = client.userData as ClientData | undefined;
      if (!ud?.userId || ud.role === 'companion') return;
      const p = CompanionStateSchema.safeParse(raw);
      if (!p.success) return;
      for (const c of this.clients) {
        const cd = c.userData as ClientData | undefined;
        if (cd?.role === 'companion' && cd.userId === ud.userId) c.send(NET_MSG.companionState, p.data);
      }
    });

    this.onMessage(NET_MSG.start, (client: Client, raw: unknown) => {
      if (!this.isHost(client)) return;
      const p = StartSchema.safeParse(raw);
      const ev = this.sim.startCountdown(Date.now(), (p.success ? p.data?.countdownS : undefined) ?? 10);
      if (ev) {
        this.broadcastEvent(ev);
        this.broadcastEvent({ kind: 'phase', phase: 'countdown', ...(this.sim.startsAt !== undefined ? { startsAt: this.sim.startsAt } : {}) });
      }
    });

    this.onMessage(NET_MSG.options, (client: Client, raw: unknown) => {
      if (!this.isHost(client)) return;
      const p = HostOptionsSchema.safeParse(raw);
      if (!p.success) return;
      const options = this.sim.updateHostOptions(p.data as never);
      const entry = this.svc.registry.byRoomId(this.roomId);
      if (entry) entry.allowGuests = options.allowGuests;
      this.broadcastEvent({ kind: 'options', options });
    });

    this.onMessage(NET_MSG.kick, (client: Client, raw: unknown) => {
      if (!this.isHost(client)) return;
      const p = TargetSchema.safeParse(raw);
      if (!p.success || p.data.riderId === this.hostId) return;
      const target = this.sim.get(p.data.riderId);
      if (!target) return;
      if (target.kind === 'ai') {
        this.sim.removeRider(target.id);
        this.broadcastEvent({ kind: 'leave', riderId: target.id });
        this.broadcastRoster();
        return;
      }
      if (target.userId) this.kickedUsers.add(target.userId);
      const c = this.clientByRider.get(target.id);
      if (c) c.leave(CloseCode.CONSENTED, 'kicked');
      else {
        // Coureur en attente de reconnexion : retiré tout de suite.
        this.sim.removeRider(target.id);
        if (target.userId) this.riderByUser.delete(target.userId);
        this.broadcastEvent({ kind: 'leave', riderId: target.id });
        this.broadcastRoster();
      }
    });

    this.onMessage(NET_MSG.host, (client: Client, raw: unknown) => {
      if (!this.isHost(client)) return;
      const p = TargetSchema.safeParse(raw);
      if (!p.success) return;
      const target = this.sim.get(p.data.riderId);
      if (!target || target.kind === 'ai' || !target.userId) return;
      this.setHost(target.id, true);
    });

    // Regroupement (sortie de groupe) : l'hôte ou le meneur le demande.
    this.onMessage(NET_MSG.regroup, (client: Client, raw: unknown) => {
      const ud = client.userData as ClientData | undefined;
      const leader = this.sim.leaderId || this.hostId;
      if (!ud?.riderId || (ud.riderId !== this.hostId && ud.riderId !== leader)) return;
      const p = RegroupSchema.safeParse(raw);
      const ev = this.sim.setRegroup((p.success ? p.data?.active : undefined) ?? !this.sim.regrouping, Date.now());
      if (ev) this.broadcastEvent(ev);
    });

    // Jeu chargé : l'arrivée est annoncée aux autres ; monde ouvert : le coureur apparaît alors sur la route, dans la
    // roue de son ami (ou à l'arrière du groupe).
    this.onMessage(NET_MSG.ready, (client: Client) => {
      const ud = client.userData as ClientData | undefined;
      if (!ud?.riderId || ud.role === 'companion') return;
      if (this.isPublic) this.sim.placeNow(ud.riderId);
      if (!this.sim.markReady(ud.riderId)) return;
      const rider = this.sim.get(ud.riderId);
      if (rider) this.broadcastEvent({ kind: 'join', riderId: rider.id, name: rider.name }, client);
      this.broadcastRoster();
    });

    // Demi-tour (monde ouvert) : le coureur repart en sens inverse depuis le même endroit.
    this.onMessage(NET_MSG.uturn, (client: Client) => {
      const ud = client.userData as ClientData | undefined;
      if (this.isPublic && ud?.riderId) this.sim.turnAround(ud.riderId, Date.now());
    });

    this.onMessage(NET_MSG.ping, (client: Client, raw: unknown) => {
      const p = PingSchema.safeParse(raw);
      if (p.success) client.send(NET_MSG.ping, { t: p.data.t, serverT: Date.now() });
    });
  }

  /** Salle publique pleine : fermée aux nouveaux arrivants, rouverte dès qu'une place se libère. */
  private updateLock(): void {
    if (!this.isPublic) return;
    void (this.sim.isFull ? this.lock() : this.unlock()).catch(() => undefined);
  }

  private isHost(client: Client): boolean {
    const ud = client.userData as ClientData | undefined;
    return !!ud?.riderId && ud.riderId === this.hostId;
  }

  /** Coureur au nom duquel parle ce client (le compagnon parle au nom du jeu du compte). */
  private speakerOf(client: Client): string | undefined {
    const ud = client.userData as ClientData | undefined;
    if (!ud) return undefined;
    if (ud.riderId) return ud.riderId;
    return ud.userId ? this.riderByUser.get(ud.userId) : undefined;
  }

  private doChat(client: Client, text: string): void {
    const riderId = this.speakerOf(client);
    if (!riderId) return;
    const clean = text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 280);
    if (!clean) return;
    // Anti-flood : 5 messages par tranche de 10 s et par coureur.
    const now = Date.now();
    const times = (this.chatTimes.get(riderId) ?? []).filter((t) => now - t < 10_000);
    if (times.length >= 5) {
      client.send(NET_MSG.event, { kind: 'error', code: 'chat_rate', message: 'Doucement sur le chat !' } satisfies RideEventMsg);
      return;
    }
    times.push(now);
    this.chatTimes.set(riderId, times);
    if (!this.isPublic) return this.broadcastEvent({ kind: 'chat', riderId, text: clean });
    // Monde ouvert : seuls les coureurs proches (et leurs compagnons) lisent le message.
    const ev = { kind: 'chat', riderId, text: clean } satisfies RideEventMsg;
    for (const c of this.clients) {
      const ud = c.userData as ClientData | undefined;
      const to = ud?.riderId ?? (ud?.userId ? this.riderByUser.get(ud.userId) : undefined);
      if (to && this.sim.separationM(riderId, to) <= PUBLIC_CHAT_RADIUS_M) c.send(NET_MSG.event, ev);
    }
  }

  private doRideOn(client: Client, to: string): void {
    const from = this.speakerOf(client);
    if (!from || from === to || !this.sim.get(to)) return;
    const key = `${from}>${to}`;
    const now = Date.now();
    if (now - (this.rideOnTimes.get(key) ?? 0) < 3000) return;
    this.rideOnTimes.set(key, now);
    this.broadcastEvent({ kind: 'rideOn', from, to });
  }

  private setHost(riderId: string, announce: boolean): void {
    this.hostId = riderId;
    const entry = this.svc.registry.byRoomId(this.roomId);
    if (entry) entry.hostUserId = this.sim.get(riderId)?.userId;
    if (announce) {
      this.broadcastEvent({ kind: 'host', riderId });
      this.broadcastRoster();
    }
  }

  /** Migration d'hôte : plus ancien humain connecté avec compte, sinon invité avec compte. */
  private migrateHost(): void {
    const candidates = this.sim.riders
      .filter((r) => r.kind !== 'ai' && r.userId && r.id !== this.hostId)
      .sort((a, b) => Number(b.connected) - Number(a.connected) || Number(a.kind === 'guest') - Number(b.kind === 'guest') || a.joinedAt - b.joinedAt);
    const next = candidates[0];
    this.hostId = '';
    if (next) this.setHost(next.id, true);
    else {
      const entry = this.svc.registry.byRoomId(this.roomId);
      if (entry) entry.hostUserId = undefined;
    }
  }

  private notifyCompanions(userId: string | undefined): void {
    if (!userId) return;
    for (const c of this.clients) {
      const cd = c.userData as ClientData | undefined;
      if (cd?.role === 'companion' && cd.userId === userId) c.send(NET_MSG.welcome, this.welcome('companion', this.riderByUser.get(userId) ?? ''));
    }
  }

  private broadcastEvent(ev: RideEventMsg, except?: Client): void {
    if (except) this.broadcast(NET_MSG.event, ev, { except });
    else this.broadcast(NET_MSG.event, ev);
  }

  rosterMsg(): RosterMsg {
    return { hostId: this.hostId, riders: this.sim.roster(this.hostId) };
  }

  private broadcastRoster(): void {
    this.broadcast(NET_MSG.roster, this.rosterMsg());
    this.syncFriends();
  }

  /** Envoie à chaque client les coureurs de la salle qui sont ses amis (s'ils ont changé). */
  private syncFriends(): void {
    for (const c of this.clients) {
      const ud = c.userData as ClientData | undefined;
      const mine = ud?.userId ? this.friendsByUser.get(ud.userId) : undefined;
      if (!mine) continue;
      const riderIds = this.sim.riders.filter((r) => r.userId && mine.has(r.userId)).map((r) => r.id);
      const key = riderIds.join(',');
      if (this.sentFriends.get(c) === key) continue;
      this.sentFriends.set(c, key);
      c.send(NET_MSG.friends, { riderIds } satisfies FriendsHereMsg);
    }
  }

  private welcome(role: RideRole, selfId: string): WelcomeMsg {
    const route = this.route;
    const w: WelcomeMsg = {
      roomId: this.roomId,
      inviteCode: this.inviteCode,
      role,
      selfId,
      hostId: this.hostId,
      options: { ...this.sim.options },
      phase: this.sim.phase,
      serverTime: Date.now(),
      tickHz: NET_TICK_HZ,
      route: route.summary,
      roster: this.rosterMsg(),
      bike: this.sim.get(selfId)?.bike,
      ...(this.collisionFingerprint ? { collisionFingerprint: this.collisionFingerprint } : {}),
      ...(this.collisionPilot ? { collisionPilot: true } : {}),
    };
    if (this.sim.startsAt !== undefined) w.startsAt = this.sim.startsAt;
    const results = this.sim.liveResults();
    if (results) w.results = results;
    if (this.sim.deadline !== undefined) w.deadline = this.sim.deadline;
    w.hostOptions = this.sim.hostOptions();
    if (this.sim.regrouping) w.regrouping = true;
    if (this.isPublic) {
      w.public = true;
      w.proximity = { chatM: PUBLIC_CHAT_RADIUS_M, voiceNearM: PUBLIC_VOICE_NEAR_M, voiceFarM: PUBLIC_VOICE_FAR_M };
    }
    return w;
  }
}

/**
 * Salle du monde ouvert : une par zone et par tranche de 20 coureurs, créée à la demande
 * (`joinOrCreate('public', { routeId })`, voir `filterBy` dans server.ts) et fermée quand elle se vide.
 */
export class PublicRideRoom extends RideRoom {
  protected override get isPublic(): boolean {
    return true;
  }
}
