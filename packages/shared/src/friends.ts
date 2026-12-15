/**
 * Amis : contrat de l'API /api/friends partagé client / serveur, et code ami.
 *
 * Code ami : 8 caractères tirés d'un alphabet sans caractères ambigus (0/O, 1/I/L), affiché
 * en deux groupes (« K7QM-2XRA »). Saisie tolérante : minuscules, espaces et tirets ignorés.
 * Aucun identifiant interne de compte n'est exposé : les actions passent par l'identifiant
 * de la relation (demande ou amitié) ou de l'invitation.
 */
import type { RideMode } from './net.ts';

export const FRIEND_CODE_LENGTH = 8;
/** Même alphabet que les codes d'invitation des sorties. */
export const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Paramètre d'URL du lien d'ajout (`/?ami=K7QM2XRA`). */
export const FRIEND_LINK_PARAM = 'ami';
/** Intervalle d'interrogation conseillé de GET /api/friends pendant que le menu est ouvert. */
export const FRIENDS_POLL_S = 25;
/** Un ami est « en ligne » s'il a interrogé la liste depuis moins de ce délai. */
export const FRIEND_ONLINE_WINDOW_S = 70;
/** Durée de vie d'une invitation à rouler (elle tombe aussi à la fin de la sortie). */
export const FRIEND_INVITE_TTL_S = 30 * 60;
/** Nombre maximal d'amis invités en une fois. */
export const FRIEND_INVITE_MAX = 10;

/** « k7qm-2xra » → « K7QM2XRA » (rien n'est validé ici, voir isFriendCode). */
export function normalizeFriendCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isFriendCode(code: string): boolean {
  return code.length === FRIEND_CODE_LENGTH && [...code].every((c) => FRIEND_CODE_ALPHABET.includes(c));
}

/** « K7QM2XRA » → « K7QM-2XRA » (lecture et dictée plus faciles). */
export function formatFriendCode(code: string): string {
  const c = normalizeFriendCode(code);
  return c.length === FRIEND_CODE_LENGTH ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

/** Recherche d'un coureur par nom : longueur minimale (sans les blancs) et nombre de réponses au plus. */
export const FRIEND_SEARCH_MIN = 2;
export const FRIEND_SEARCH_MAX = 10;

const ACCENTS = 'àáâãäåçèéêëìíîïñòóôõöùúûüýÿ';
const PLAIN = 'aaaaaaceeeeiiiinooooouuuuyy';
/** Lettres accentuées (deux casses) et leur équivalent sans accent : la base replie les noms avec les mêmes. */
export const FOLD_FROM = ACCENTS + ACCENTS.slice(0, -1).toUpperCase();
export const FOLD_TO = PLAIN + PLAIN.slice(0, -1);

/** « Chéïck  B. » → « cheick b. » : recherche sans tenir compte des accents ni des majuscules. */
export function foldName(name: string): string {
  return [...name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()]
    .map((c) => {
      const i = FOLD_FROM.indexOf(c);
      return i < 0 ? c : (FOLD_TO[i] as string);
    })
    .join('');
}

/** Coureur trouvé par son nom (POST /api/friends/search). */
export interface FriendSearchEntry {
  /** Poignée valable quelques minutes pour ce compte seulement (pas l'identifiant du coureur). */
  result: string;
  name: string;
  color: string;
  level: number;
  /** Lien actuel avec soi. */
  relation: 'none' | 'friend' | 'sent' | 'received';
}

/** Sortie en cours d'un ami (seulement visible de ses amis). */
export interface FriendRideInfo {
  routeId: string;
  /** Nom de la sortie (par défaut le nom de l'itinéraire). */
  name: string;
  mode: RideMode;
  /** Coureurs humains connectés (les compagnons ne comptent pas). */
  riders: number;
}

/** `withYou` : l'ami roule dans la même sortie que soi (rien à rejoindre ni à inviter). */
export type FriendPresence = { state: 'offline' } | { state: 'online' } | { state: 'riding'; ride: FriendRideInfo; withYou?: boolean };

export interface FriendEntry {
  /** Identifiant de la relation d'amitié (pas celui du compte). */
  id: string;
  name: string;
  /** Couleur du maillot (pastille). */
  color: string;
  level: number;
  /** Amis depuis (ISO 8601). */
  since: string;
  presence: FriendPresence;
}

export interface FriendRequestEntry {
  /** Identifiant de la demande. */
  id: string;
  name: string;
  color: string;
  createdAt: string;
}

export interface FriendInviteEntry {
  id: string;
  /** Nom de l'ami qui invite. */
  from: string;
  fromColor: string;
  ride: FriendRideInfo;
  /** Fin de validité (ISO 8601). */
  expiresAt: string;
}

/** Réponse de GET /api/friends : tout ce qu'affiche l'onglet Amis, en une requête. */
export interface FriendsOverview {
  code: string;
  friends: FriendEntry[];
  incoming: FriendRequestEntry[];
  outgoing: FriendRequestEntry[];
  invites: FriendInviteEntry[];
  /** Intervalle d'interrogation conseillé (s). */
  pollS: number;
}

/** Meilleur tour d'un ami sur un itinéraire (GET /api/friends/ghost) : le fantôme à rattraper. */
export interface FriendGhostLap {
  name: string;
  lapTimeS: number;
  /** Distance parcourue (m) depuis le début du tour, une valeur par seconde. */
  dist: number[];
  /** Date du tour (ISO 8601). */
  date: string;
  /** Apparence de l'ami (celle qu'il montre dans les sorties de groupe). */
  look: import('./net.ts').AvatarLook;
}

/** Longueur maximale d'un tour de fantôme (s) : 4 h. */
export const GHOST_MAX_S = 14_400;

/** Pas des temps intermédiaires d'une montée (m) : un temps tous les 200 m depuis le pied. */
export const SEGMENT_SPLIT_STEP_M = 200;

/** Nombre de temps de passage d'un segment de `lenM` m : un par multiple de 200 m strictement avant le bout. */
export function segmentSplitCount(lenM: number): number {
  return lenM > 0 ? Math.max(0, Math.ceil(lenM / SEGMENT_SPLIT_STEP_M) - 1) : 0;
}

/**
 * Temps de passage vraisemblables : croissants, avant le temps final, et pas plus vite que 90 km/h
 * entre deux passages (200 m en 8 s au moins). `lenM` connu : le nombre de passages doit être le bon.
 */
export function plausibleSplits(splitsMs: readonly number[], elapsedMs: number, lenM?: number): boolean {
  if (lenM !== undefined && splitsMs.length !== segmentSplitCount(lenM)) return false;
  const minStepMs = (SEGMENT_SPLIT_STEP_M / 25) * 1000;
  let prev = 0;
  for (const v of splitsMs) {
    if (!Number.isFinite(v) || v - prev < minStepMs) return false;
    prev = v;
  }
  return prev < elapsedMs;
}

/**
 * Meilleur temps d'un ami sur une montée, avec ses temps de passage (GET /api/friends/climbs) : de quoi
 * rejouer son allure (fantôme) et calculer l'écart en direct. Ni GPS, ni puissance, ni FC.
 */
export interface FriendClimbEffort {
  segmentId: string;
  name: string;
  elapsedMs: number;
  /** Temps (ms depuis le pied) au passage de chaque multiple de SEGMENT_SPLIT_STEP_M strictement avant le sommet. */
  splitsMs: number[];
  /** Date de l'effort (ISO 8601). */
  date: string;
  look: import('./net.ts').AvatarLook;
}

/** Réponse des routes « rejoindre » : de quoi se connecter à la salle. */
export interface FriendJoinInfo {
  roomId: string;
  inviteCode: string;
  routeId: string;
  mode: RideMode;
}

/** Réponse de POST /api/friends/requests. */
export interface FriendRequestResult {
  /** `accepted` : l'autre avait déjà demandé, l'amitié est faite. */
  status: 'pending' | 'accepted';
  id: string;
  name: string;
}
