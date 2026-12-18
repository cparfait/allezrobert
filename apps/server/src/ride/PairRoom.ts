/**
 * Salle Colyseus « pair » : relie le jeu et l'appli compagnon appairée par QR code, en solo
 * comme en groupe, sans compte (voir packages/shared/src/companion.ts).
 *
 * Une salle par jeton d'appairage (`filterBy(['pair'])`) : le jeton n'est connu que du jeu et
 * des téléphones qui ont lu le QR. Un seul jeu à la fois (une nouvelle connexion du jeu, après
 * le rechargement de la page entre deux sorties, remplace l'ancienne), au plus
 * PAIR_MAX_PHONES téléphones. La salle vit tant qu'un des deux côtés est là : le téléphone
 * attend le jeu pendant le rechargement, et inversement.
 */
import { CloseCode, Room, ServerError, type Client, type RoomException, type RoomMethodName } from '@colyseus/core';
import { z } from 'zod';
import { PAIR_COORD_MAX_M, PAIR_FAN_MODES, PAIR_MAX_PHONES, PAIR_NAV_ACTIONS, PAIR_SOUND_BUSES, PAIR_MSG, PAIR_TRACK_LANES, PAIR_PLACE_NAME_MAX, PAIR_TOKEN_RE, PAIR_VOICE_REQ_RE, PAIR_WEATHERS, SPOTIFY_URI_RE, clampRoadFeel, type PairPresence, type PairRole, type PhoneCommand } from '@allezrobert/shared';

const finite = z.number().refine(Number.isFinite, 'nombre fini attendu');

const JoinSchema = z.object({
  pair: z.string().regex(PAIR_TOKEN_RE),
  role: z.enum(['game', 'phone']),
  /** Identifiant stable du téléphone (stocké sur l'appareil) : une reconnexion du même téléphone ne compte pas deux fois. */
  device: z.string().min(8).max(64).optional(),
});

const PhoneCommandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('shift'), action: z.enum(['up', 'down']) }),
  z.object({ kind: z.literal('pause') }),
  z.object({ kind: z.literal('resume') }),
  z.object({ kind: z.literal('finishRide') }),
  z.object({ kind: z.literal('camera'), camera: z.enum(['chase', 'cockpit', 'action', 'gopro', 'drone', 'tv', 'photo']) }),
  z.object({ kind: z.literal('cameraTune'), height: z.union([z.literal(-1), z.literal(1)]).optional(), tilt: z.union([z.literal(-1), z.literal(1)]).optional(), reset: z.boolean().optional() }),
  z.object({ kind: z.literal('fan'), percent: finite.transform((v) => Math.min(Math.max(Math.round(v), 0), 100)) }),
  z.object({ kind: z.literal('fanMode'), mode: z.enum(PAIR_FAN_MODES) }),
  z.object({ kind: z.literal('roadFeel'), percent: finite.transform(clampRoadFeel) }),
  z.object({ kind: z.literal('rideOn'), to: z.string().min(1).max(40) }),
  z.object({ kind: z.literal('chat'), text: z.string().trim().min(1).max(280) }),
  z.object({ kind: z.literal('turn'), delta: z.union([z.literal(-1), z.literal(1)]).optional(), index: z.number().int().min(0).max(16).optional() }),
  z.object({ kind: z.literal('uturn') }),
  z.object({ kind: z.literal('placeSearch'), query: z.string().trim().max(100) }),
  z.object({ kind: z.literal('goTo'), x: finite.min(-PAIR_COORD_MAX_M).max(PAIR_COORD_MAX_M), z: finite.min(-PAIR_COORD_MAX_M).max(PAIR_COORD_MAX_M), name: z.string().trim().min(1).max(PAIR_PLACE_NAME_MAX) }),
  z.object({ kind: z.literal('clearDestination') }),
  z.object({ kind: z.literal('map'), open: z.boolean().optional() }),
  z.object({ kind: z.literal('music'), action: z.enum(['toggle', 'next', 'previous', 'volume']), volume: finite.transform((v) => Math.min(Math.max(v, 0), 1)).optional() }),
  z.object({ kind: z.literal('musicSearch'), query: z.string().trim().max(100) }),
  z.object({ kind: z.literal('musicPlay'), uri: z.string().regex(SPOTIFY_URI_RE) }),
  z.object({ kind: z.literal('hud') }),
  z.object({ kind: z.literal('overlay'), open: z.boolean().optional(), act: z.enum(['mode', 'alpha', 'lock']).optional() }),
  z.object({ kind: z.literal('ghost'), on: z.boolean().optional() }),
  z.object({ kind: z.literal('lookBack'), on: z.boolean() }),
  z.object({ kind: z.literal('mute') }),
  z.object({ kind: z.literal('sound'), bus: z.enum(PAIR_SOUND_BUSES), on: z.boolean() }),
  z.object({ kind: z.literal('photo') }),
  z.object({ kind: z.literal('slowDown') }),
  z.object({ kind: z.literal('pace'), delta: z.union([z.literal(-1), z.literal(1)]) }),
  z.object({ kind: z.literal('waitMe') }),
  z.object({ kind: z.literal('teamAttack') }),
  z.object({ kind: z.literal('startRace') }),
  z.object({ kind: z.literal('teamPull') }),
  z.object({ kind: z.literal('formation') }),
  z.object({ kind: z.literal('trackLane'), lane: z.enum(PAIR_TRACK_LANES) }),
  z.object({ kind: z.literal('phoneMic'), on: z.boolean(), req: z.string().regex(PAIR_VOICE_REQ_RE).optional(), linked: z.boolean().optional() }),
  z.object({ kind: z.literal('weather'), preset: z.enum(PAIR_WEATHERS) }),
  z.object({ kind: z.literal('rideFile') }),
  z.object({ kind: z.literal('sync') }),
  z.object({ kind: z.literal('nav'), action: z.enum(PAIR_NAV_ACTIONS) }),
]);

interface PairClientData {
  role: PairRole;
  /** Identifiant du téléphone (voir JoinSchema). */
  device?: string;
  /** Jeu remplacé par une connexion plus récente. */
  replaced?: boolean;
}

export class PairRoom extends Room {
  override maxClients = PAIR_MAX_PHONES + 2;
  private game: Client | null = null;
  /** Dernier état et dernière route du jeu, pour un téléphone qui arrive. */
  private lastState: unknown = null;
  private lastRoute: unknown = null;

  override onCreate(): void {
    this.maxMessagesPerSecond = 40;
    this.onMessage(PAIR_MSG.cmd, (client: Client, raw: unknown) => {
      if ((client.userData as PairClientData | undefined)?.role !== 'phone') return;
      const p = PhoneCommandSchema.safeParse(raw);
      if (!p.success) return;
      const cmd = p.data as PhoneCommand;
      // Le téléphone redemande tout : réponse immédiate depuis le cache, et relais au jeu.
      if (cmd.kind === 'sync') this.sendCache(client);
      this.game?.send(PAIR_MSG.cmd, cmd);
    });
    // Jeu → téléphones : relais tel quel (le jeu est la seule source de vérité).
    for (const type of [PAIR_MSG.state, PAIR_MSG.event, PAIR_MSG.route] as const) {
      this.onMessage(type, (client: Client, data: unknown) => {
        if (client !== this.game || data === null || typeof data !== 'object') return;
        if (type === PAIR_MSG.state) this.lastState = data;
        else if (type === PAIR_MSG.route) this.lastRoute = data;
        for (const c of this.clients) if ((c.userData as PairClientData | undefined)?.role === 'phone') c.send(type, data);
      });
    }
  }

  /** Erreur imprévue : journalisée, jamais propagée au processus (les refus `ServerError` ne sont pas des pannes). */
  override onUncaughtException(error: RoomException, methodName: RoomMethodName): void {
    const cause = (error as { cause?: unknown }).cause;
    if (cause instanceof ServerError) return;
    console.error(`[pair] salle ${this.roomId}, ${methodName} : ${cause instanceof Error ? (cause.stack ?? cause.message) : error.message}`);
  }

  override onAuth(_client: Client, options: unknown): { role: PairRole; device?: string } {
    const p = JoinSchema.safeParse(options ?? {});
    if (!p.success) throw new ServerError(400, "Jeton d'appairage invalide");
    // Le même téléphone qui se reconnecte remplace son ancienne connexion : il ne compte pas dans la limite.
    if (p.data.role === 'phone' && this.phones(p.data.device) >= PAIR_MAX_PHONES) throw new ServerError(409, 'Trop de téléphones appairés');
    return { role: p.data.role, ...(p.data.device ? { device: p.data.device } : {}) };
  }

  override onJoin(client: Client): void {
    const { role, device } = client.auth as { role: PairRole; device?: string };
    client.userData = { role, ...(device ? { device } : {}) } satisfies PairClientData;
    if (role === 'phone' && device) {
      // Même téléphone (page rechargée, réseau changé) : l'ancienne connexion est fermée.
      for (const c of this.clients) {
        const d = c.userData as PairClientData | undefined;
        if (c !== client && d?.role === 'phone' && d.device === device) {
          d.replaced = true;
          c.leave(CloseCode.CONSENTED, 'replaced');
        }
      }
    }
    if (role === 'game') {
      const old = this.game;
      this.game = client;
      if (old) {
        (old.userData as PairClientData).replaced = true;
        old.leave(CloseCode.CONSENTED, 'replaced');
      }
      // Nouvelle page du jeu : l'ancien état ne vaut plus.
      this.lastState = null;
      this.lastRoute = null;
    } else this.sendCache(client);
    this.broadcastPresence();
  }

  override onLeave(client: Client): void {
    if (client === this.game) {
      this.game = null;
      this.lastState = null;
    }
    this.broadcastPresence();
  }

  /** Téléphones connectés, sauf ceux de l'appareil `except` (sa reconnexion les remplace). */
  private phones(except?: string): number {
    let n = 0;
    for (const c of this.clients) {
      const d = c.userData as PairClientData | undefined;
      if (d?.role === 'phone' && !d.replaced && !(except && d.device === except)) n++;
    }
    return n;
  }

  private sendCache(client: Client): void {
    if (this.lastRoute) client.send(PAIR_MSG.route, this.lastRoute);
    if (this.lastState) client.send(PAIR_MSG.state, this.lastState);
  }

  private broadcastPresence(): void {
    const p: PairPresence = { game: !!this.game, phones: this.phones() };
    this.broadcast(PAIR_MSG.presence, p);
  }
}
