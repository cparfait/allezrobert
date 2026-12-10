/**
 * Dépôts SQL (pg) : comptes, sessions, profils, sorties, segments, progression,
 * intégrations, file de rendu (amis : voir friends.ts). Les champs sensibles sont chiffrés par `DataCipher`.
 */
import { randomUUID } from 'node:crypto';
import { DEFAULT_LOOK, type AvatarLook } from '@allezrobert/shared';
import type { Db, Queryable } from './db.ts';
import type { DataCipher } from '../crypto.ts';

export interface User {
  id: string;
  displayName: string;
  createdAt: Date;
}

export interface Profile {
  displayName: string;
  weightKg: number;
  heightCm: number;
  ftpWatts: number;
  /** FC max / repos : présentes seulement si consentHr. */
  maxHr?: number;
  restHr?: number;
  avatar: AvatarLook;
  equipped: Record<string, string>;
  consentHr: boolean;
  consentFace: boolean;
  skipStrava: boolean;
  locale: 'fr' | 'en';
}

export interface ActivitySummaryRow {
  id: string;
  name: string;
  startedAt: Date;
  durationS: number;
  movingS: number;
  distanceM: number;
  elevationM: number;
  avgWatts: number | null;
  maxWatts: number | null;
  avgHr?: number;
  maxHr?: number;
  xp: number;
  routeId: string | null;
  rideId: string | null;
  skipStrava: boolean;
  stravaStatus: string | null;
  /** Activité Strava connue (envoi abouti ou sortie déjà présente) ; null sinon. */
  stravaUrl: string | null;
  intervalsStatus: string | null;
  createdAt: Date;
  /** Fichier FIT présent (absent pour une sortie synchronisée depuis le jeu). */
  hasFit: boolean;
  kind: string;
  workoutName: string | null;
  np: number | null;
  tss: number | null;
  intensity: number | null;
}

/** Atelier d'un compte : crédits, pièces possédées, événements débloqués, série, cumuls. */
export interface AtelierState {
  credits: number;
  owned: string[];
  events: string[];
  streak: { last: string; days: number };
  routesDone: string[];
  koms: number;
}

export interface RenderJob {
  id: string;
  userId: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  composition: string;
  payload: Record<string, unknown>;
  outputFile: string | null;
  error: string | null;
  attempts: number;
  createdAt: Date;
  finishedAt: Date | null;
}

const toDate = (v: unknown): Date => (v instanceof Date ? v : new Date(v as string));
const toNum = (v: unknown): number => (typeof v === 'number' ? v : Number(v));
const toJson = <T>(v: unknown, fallback: T): T => {
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'string') {
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  }
  return v as T;
};

export class Repos {
  constructor(
    readonly db: Db,
    private readonly cipher: DataCipher,
  ) {}

  /**
   * Colonnes bytea : Buffer tel quel pour PostgreSQL. pg-mem (tests, dev) corrompt les octets
   * > 0x7F : on y stocke alors du base64 (même schéma, codec transparent).
   */
  private bin(b: Buffer | null): Buffer | string | null {
    if (b === null) return null;
    return this.db.kind === 'memory' ? b.toString('base64') : b;
  }

  private unbin(v: unknown): Buffer {
    const b = Buffer.isBuffer(v) ? v : Buffer.from(String(v));
    return this.db.kind === 'memory' ? Buffer.from(b.toString('utf8'), 'base64') : b;
  }

  /* ───────────── Comptes ───────────── */

  async findUserByIdentity(provider: string, subject: string): Promise<User | null> {
    const r = await this.db.query(
      'SELECT u.id, u.display_name, u.created_at FROM auth_identities i JOIN users u ON u.id = i.user_id WHERE i.provider = $1 AND i.subject = $2',
      [provider, subject],
    );
    return r.rows[0] ? this.mapUser(r.rows[0]) : null;
  }

  async findUserByEmailHash(hash: string): Promise<User | null> {
    const r = await this.db.query('SELECT id, display_name, created_at FROM users WHERE email_hash = $1', [hash]);
    return r.rows[0] ? this.mapUser(r.rows[0]) : null;
  }

  async getUser(id: string): Promise<User | null> {
    const r = await this.db.query('SELECT id, display_name, created_at FROM users WHERE id = $1', [id]);
    return r.rows[0] ? this.mapUser(r.rows[0]) : null;
  }

  private mapUser(row: any): User {
    return { id: row.id, displayName: row.display_name, createdAt: toDate(row.created_at) };
  }

  /**
   * Trouve ou crée le compte lié à une identité (OAuth ou e-mail). Si l'empreinte d'e-mail
   * correspond à un compte existant, l'identité y est rattachée (même personne, autre fournisseur).
   */
  async upsertIdentity(provider: string, subject: string, displayName: string, emailHash?: string, email?: string): Promise<User> {
    const existing = await this.findUserByIdentity(provider, subject);
    if (existing) {
      await this.db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [existing.id]);
      await this.rememberEmail(existing.id, email);
      return existing;
    }
    return this.db.tx(async (q) => {
      let user: User | null = null;
      if (emailHash) {
        const r = await q.query('SELECT id, display_name, created_at FROM users WHERE email_hash = $1', [emailHash]);
        if (r.rows[0]) user = this.mapUser(r.rows[0]);
      }
      if (!user) {
        const id = randomUUID();
        const name = sanitizeName(displayName) || 'Coureur';
        await q.query('INSERT INTO users (id, display_name, email_hash, last_login_at) VALUES ($1, $2, $3, now())', [id, name, emailHash ?? null]);
        await q.query('INSERT INTO profiles (user_id, avatar, equipped) VALUES ($1, $2, $3)', [id, JSON.stringify(DEFAULT_LOOK), '{}']);
        await q.query('INSERT INTO progression (user_id) VALUES ($1)', [id]);
        user = { id, displayName: name, createdAt: new Date() };
      }
      await q.query('INSERT INTO auth_identities (provider, subject, user_id) VALUES ($1, $2, $3)', [provider, subject, user.id]);
      return user;
    }).then(async (u) => {
      await this.rememberEmail(u.id, email);
      return u;
    });
  }

  /** Garde l'adresse e-mail (chiffrée) du compte : elle n'est lisible que par l'administration. */
  private async rememberEmail(userId: string, email?: string): Promise<void> {
    if (!email) return;
    await this.db.query('UPDATE users SET email_enc = $1 WHERE id = $2', [this.bin(this.cipher.encrypt(email.trim().toLowerCase(), 'user-email')), userId]);
  }

  /** Adresse e-mail du compte (administration), ou null si elle n'a pas encore été enregistrée. */
  readEmail(blob: Uint8Array | null | undefined): string | null {
    if (!blob) return null;
    try {
      return this.cipher.decrypt(this.unbin(blob), 'user-email').toString('utf8');
    } catch {
      return null;
    }
  }

  private readonly platformSeen = new Map<string, number>();

  /** Note la plateforme utilisée par un compte (web, windows, mac) ; une écriture par 10 minutes au plus. */
  async touchPlatform(userId: string, platform: string): Promise<void> {
    const key = `${userId}|${platform}`;
    const now = Date.now();
    if ((this.platformSeen.get(key) ?? 0) > now - 600_000) return;
    if (this.platformSeen.size > 5000) this.platformSeen.clear();
    this.platformSeen.set(key, now);
    const known = (await this.db.query('SELECT 1 AS x FROM user_platforms WHERE user_id = $1 AND platform = $2', [userId, platform])).rows[0];
    if (known) await this.db.query('UPDATE user_platforms SET last_seen_at = now() WHERE user_id = $1 AND platform = $2', [userId, platform]);
    else await this.db.query('INSERT INTO user_platforms (user_id, platform) VALUES ($1, $2)', [userId, platform]);
  }

  /** Droit à l'effacement : supprime le compte et toutes les données liées. */
  async deleteUser(userId: string): Promise<void> {
    await this.db.tx(async (q) => {
      // Suppressions explicites (en plus des ON DELETE CASCADE) pour ne dépendre d'aucun moteur.
      for (const table of ['activity_power_curve', 'activity_zone_time']) {
        await q.query(`DELETE FROM ${table} WHERE activity_id IN (SELECT id FROM activities WHERE user_id = $1)`, [userId]);
      }
      for (const table of ['render_jobs', 'integrations', 'segment_efforts', 'segment_splits', 'route_times', 'ghost_laps', 'ftp_history', 'power_records', 'workouts', 'deleted_rides', 'activities', 'progression', 'profiles', 'sessions', 'auth_identities', 'friend_codes', 'user_platforms']) {
        await q.query(`DELETE FROM ${table} WHERE user_id = $1`, [userId]);
      }
      // Amitiés et demandes, dans les deux sens.
      await q.query('DELETE FROM friendships WHERE user_a = $1 OR user_b = $1 OR requested_by = $1', [userId]);
      await q.query('DELETE FROM users WHERE id = $1', [userId]);
    });
  }

  /* ───────────── Sessions ───────────── */

  /** Le compte existe-t-il et n'est-il pas suspendu ? (contrôle à l'entrée en salle : le jeton de jeu de 4 h n'est pas lié à une session) */
  async userActive(userId: string): Promise<boolean> {
    const r = await this.db.query('SELECT 1 FROM users WHERE id = $1 AND disabled_at IS NULL', [userId]);
    return r.rows.length > 0;
  }

  async createSession(userId: string, ttlDays: number): Promise<{ id: string; expiresAt: Date }> {
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + ttlDays * 86400_000);
    await this.db.query('INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)', [id, userId, expiresAt]);
    return { id, expiresAt };
  }

  async sessionValid(id: string, userId: string): Promise<boolean> {
    // Compte suspendu (administration) : aucune session valide.
    const r = await this.db.query('SELECT s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = $1 AND s.user_id = $2 AND u.disabled_at IS NULL', [id, userId]);
    const row = r.rows[0];
    return !!row && toDate(row.expires_at).getTime() > Date.now();
  }

  async deleteSession(id: string): Promise<void> {
    await this.db.query('DELETE FROM sessions WHERE id = $1', [id]);
  }

  async purgeExpired(): Promise<void> {
    await this.db.query('DELETE FROM sessions WHERE expires_at < now()');
    await this.db.query('DELETE FROM magic_links WHERE expires_at < now()');
  }

  /** Marque un jeton de lien magique comme consommé ; faux s'il l'était déjà. */
  async consumeMagicLink(jti: string, expiresAt: Date): Promise<boolean> {
    return this.db.tx(async (q) => {
      const r = await q.query('SELECT consumed_at FROM magic_links WHERE jti = $1', [jti]);
      if (r.rows[0]) return false;
      await q.query('INSERT INTO magic_links (jti, expires_at, consumed_at) VALUES ($1, $2, now())', [jti, expiresAt]);
      return true;
    });
  }

  /* ───────────── Profils ───────────── */

  async getProfile(userId: string): Promise<Profile | null> {
    const r = await this.db.query(
      `SELECT u.display_name, p.weight_kg, p.height_cm, p.ftp_watts, p.hr_settings_enc, p.avatar, p.equipped,
              p.consent_hr, p.consent_face, p.skip_strava, p.locale
         FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.id = $1`,
      [userId],
    );
    const row = r.rows[0];
    if (!row) return null;
    const p: Profile = {
      displayName: row.display_name,
      weightKg: toNum(row.weight_kg),
      heightCm: toNum(row.height_cm),
      ftpWatts: toNum(row.ftp_watts),
      avatar: { ...DEFAULT_LOOK, ...toJson<Partial<AvatarLook>>(row.avatar, {}) },
      equipped: toJson<Record<string, string>>(row.equipped, {}),
      consentHr: !!row.consent_hr,
      consentFace: !!row.consent_face,
      skipStrava: !!row.skip_strava,
      locale: row.locale === 'en' ? 'en' : 'fr',
    };
    if (p.consentHr && row.hr_settings_enc) {
      const hr = this.cipher.decryptJson<{ maxHr?: number; restHr?: number }>(this.unbin(row.hr_settings_enc), `hr:${userId}`);
      if (hr.maxHr !== undefined) p.maxHr = hr.maxHr;
      if (hr.restHr !== undefined) p.restHr = hr.restHr;
    }
    return p;
  }

  async updateProfile(userId: string, patch: Partial<Profile>): Promise<Profile> {
    const current = await this.getProfile(userId);
    if (!current) throw new Error('Profil introuvable');
    const next: Profile = { ...current, ...patch };
    const consentHrChanged = next.consentHr !== current.consentHr;
    const consentFaceChanged = next.consentFace !== current.consentFace;
    const hrSettings =
      next.consentHr && (next.maxHr !== undefined || next.restHr !== undefined)
        ? this.bin(this.cipher.encryptJson({ maxHr: next.maxHr, restHr: next.restHr }, `hr:${userId}`))
        : null;
    await this.db.tx(async (q) => {
      await q.query('UPDATE users SET display_name = $2 WHERE id = $1', [userId, sanitizeName(next.displayName) || current.displayName]);
      await q.query(
        `UPDATE profiles SET weight_kg = $2, height_cm = $3, ftp_watts = $4, hr_settings_enc = $5, avatar = $6, equipped = $7,
                consent_hr = $8, consent_face = $9, skip_strava = $10, locale = $11, updated_at = now()
          WHERE user_id = $1`,
        [userId, next.weightKg, next.heightCm, next.ftpWatts, hrSettings, JSON.stringify(next.avatar), JSON.stringify(next.equipped),
          next.consentHr, next.consentFace, next.skipStrava, next.locale],
      );
      if (consentHrChanged) await q.query('UPDATE profiles SET consent_hr_at = now() WHERE user_id = $1', [userId]);
      if (consentFaceChanged) await q.query('UPDATE profiles SET consent_face_at = now() WHERE user_id = $1', [userId]);
      // Retrait du consentement FC : effacement des résumés FC stockés.
      if (consentHrChanged && !next.consentHr) await q.query('UPDATE activities SET hr_summary_enc = NULL WHERE user_id = $1', [userId]);
    });
    return (await this.getProfile(userId))!;
  }

  /* ───────────── Sorties ───────────── */

  async insertActivity(a: {
    userId: string;
    name: string;
    startedAt: Date;
    durationS: number;
    movingS: number;
    distanceM: number;
    elevationM: number;
    avgWatts?: number;
    maxWatts?: number;
    hr?: { avg?: number; max?: number };
    fit: Uint8Array;
    xp: number;
    routeId?: string;
    rideId?: string;
    skipStrava: boolean;
    /** Sortie de la base locale du jeu (envoi idempotent). */
    clientRideId?: string;
    /** Empreinte SHA-256 (hexadécimal) du FIT tel que reçu : un même fichier renvoyé est reconnu. */
    fitSha256?: string;
  }, q: Queryable = this.db): Promise<string> {
    const id = randomUUID();
    const hrEnc = a.hr && (a.hr.avg !== undefined || a.hr.max !== undefined) ? this.bin(this.cipher.encryptJson(a.hr, `act-hr:${id}`)) : null;
    const fitEnc = this.bin(this.cipher.encrypt(a.fit, `fit:${id}`));
    await q.query(
      `INSERT INTO activities (id, user_id, name, started_at, duration_s, moving_s, distance_m, elevation_m, avg_watts, max_watts,
                               hr_summary_enc, fit_enc, fit_size, xp, route_id, ride_id, skip_strava, client_ride_id, fit_sha256)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [id, a.userId, a.name, a.startedAt, a.durationS, a.movingS, a.distanceM, a.elevationM, a.avgWatts ?? null, a.maxWatts ?? null,
        hrEnc, fitEnc, a.fit.length, a.xp, a.routeId ?? null, a.rideId ?? null, a.skipStrava, a.clientRideId ?? null, a.fitSha256 ?? null],
    );
    return id;
  }

  /** Sortie du compte déjà enregistrée avec ce même fichier FIT (empreinte), ou null. */
  async activityByFitSha(userId: string, sha256: string): Promise<string | null> {
    const r = await this.db.query('SELECT id FROM activities WHERE user_id = $1 AND fit_sha256 = $2', [userId, sha256]);
    return (r.rows[0] as { id: string } | undefined)?.id ?? null;
  }

  async listActivities(userId: string, limit = 50, offset = 0): Promise<ActivitySummaryRow[]> {
    const r = await this.db.query(
      `SELECT id, name, started_at, duration_s, moving_s, distance_m, elevation_m, avg_watts, max_watts, hr_summary_enc, xp,
              route_id, ride_id, skip_strava, strava_status, strava_ref, intervals_status, created_at, fit_size, kind, workout_name, np, tss, intensity
         FROM activities WHERE user_id = $1 ORDER BY started_at DESC LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );
    return r.rows.map((row) => this.mapActivity(row));
  }

  async getActivity(userId: string, id: string): Promise<ActivitySummaryRow | null> {
    const r = await this.db.query(
      `SELECT id, name, started_at, duration_s, moving_s, distance_m, elevation_m, avg_watts, max_watts, hr_summary_enc, xp,
              route_id, ride_id, skip_strava, strava_status, strava_ref, intervals_status, created_at, fit_size, kind, workout_name, np, tss, intensity
         FROM activities WHERE user_id = $1 AND id = $2`,
      [userId, id],
    );
    return r.rows[0] ? this.mapActivity(r.rows[0]) : null;
  }

  private mapActivity(row: any): ActivitySummaryRow {
    const a: ActivitySummaryRow = {
      id: row.id,
      name: row.name,
      startedAt: toDate(row.started_at),
      durationS: toNum(row.duration_s),
      movingS: toNum(row.moving_s),
      distanceM: toNum(row.distance_m),
      elevationM: toNum(row.elevation_m),
      avgWatts: row.avg_watts === null ? null : toNum(row.avg_watts),
      maxWatts: row.max_watts === null ? null : toNum(row.max_watts),
      xp: toNum(row.xp),
      routeId: row.route_id,
      rideId: row.ride_id,
      skipStrava: !!row.skip_strava,
      stravaStatus: row.strava_status,
      stravaUrl: typeof row.strava_ref === 'string' && row.strava_ref.startsWith('activity:') ? `https://www.strava.com/activities/${row.strava_ref.slice(9)}` : null,
      intervalsStatus: row.intervals_status,
      createdAt: toDate(row.created_at),
      hasFit: row.fit_size !== null && row.fit_size !== undefined,
      kind: row.kind ?? 'free',
      workoutName: row.workout_name ?? null,
      np: row.np === null || row.np === undefined ? null : toNum(row.np),
      tss: row.tss === null || row.tss === undefined ? null : toNum(row.tss),
      intensity: row.intensity === null || row.intensity === undefined ? null : toNum(row.intensity),
    };
    if (row.hr_summary_enc) {
      const hr = this.cipher.decryptJson<{ avg?: number; max?: number }>(this.unbin(row.hr_summary_enc), `act-hr:${row.id}`);
      if (hr.avg !== undefined) a.avgHr = hr.avg;
      if (hr.max !== undefined) a.maxHr = hr.max;
    }
    return a;
  }

  async getActivityFit(userId: string, id: string): Promise<Buffer | null> {
    const r = await this.db.query('SELECT fit_enc FROM activities WHERE user_id = $1 AND id = $2', [userId, id]);
    const row = r.rows[0];
    // Sortie synchronisée depuis le jeu sans fichier FIT : rien à renvoyer.
    return row?.fit_enc ? this.cipher.decrypt(this.unbin(row.fit_enc), `fit:${id}`) : null;
  }

  async replaceActivityFit(id: string, fit: Uint8Array): Promise<void> {
    await this.db.query('UPDATE activities SET fit_enc = $2, fit_size = $3 WHERE id = $1', [id, this.bin(this.cipher.encrypt(fit, `fit:${id}`)), fit.length]);
  }

  async listActivityIds(userId: string): Promise<string[]> {
    const r = await this.db.query('SELECT id FROM activities WHERE user_id = $1', [userId]);
    return r.rows.map((x) => x.id as string);
  }

  /** Référence notée au dernier envoi vers un service (identifiant d'envoi Strava ou `activity:<id>`). */
  async getUploadRef(userId: string, id: string, target: 'strava' | 'intervals'): Promise<string | null> {
    const col = target === 'strava' ? 'strava_ref' : 'intervals_ref';
    const r = await this.db.query(`SELECT ${col} AS ref FROM activities WHERE user_id = $1 AND id = $2`, [userId, id]);
    return r.rows[0]?.ref ?? null;
  }

  async setUploadStatus(id: string, target: 'strava' | 'intervals', status: string, ref?: string): Promise<void> {
    const col = target === 'strava' ? 'strava' : 'intervals';
    await this.db.query(`UPDATE activities SET ${col}_status = $2, ${col}_ref = $3 WHERE id = $1`, [id, status, ref ?? null]);
  }

  async deleteActivity(userId: string, id: string): Promise<boolean> {
    const r = await this.db.query('DELETE FROM activities WHERE user_id = $1 AND id = $2', [userId, id]);
    return (r.rowCount ?? 0) > 0;
  }

  /* ───────────── Segments ───────────── */

  async recordSegmentEffort(e: { userId: string; routeId: string; segmentId: string; elapsedMs: number; rideId?: string }): Promise<void> {
    await this.db.query(
      'INSERT INTO segment_efforts (id, user_id, route_id, segment_id, elapsed_ms, ride_id) VALUES ($1,$2,$3,$4,$5,$6)',
      [randomUUID(), e.userId, e.routeId, e.segmentId, Math.round(e.elapsedMs), e.rideId ?? null],
    );
  }

  /**
   * Meilleur temps de chaque coureur sur un segment ; avec `friendsOf`, seulement ce compte et
   * ses amis (demandes acceptées) ; avec `since`, seulement les efforts roulés depuis (classement
   * de la semaine, voir {@link parisWeekStart}). À temps égal, le premier à l'avoir réalisé passe devant.
   */
  async segmentLeaderboard(routeId: string, segmentId: string, limit = 20, friendsOf?: string, since?: Date): Promise<Array<{ userId: string; name: string; bestMs: number; efforts: number }>> {
    const params: unknown[] = [routeId, segmentId, limit];
    const friends = friendsOf
      ? `AND (e.user_id = $${params.push(friendsOf)}
              OR e.user_id IN (SELECT user_b FROM friendships WHERE user_a = $${params.length} AND status = 'accepted')
              OR e.user_id IN (SELECT user_a FROM friendships WHERE user_b = $${params.length} AND status = 'accepted'))`
      : '';
    const sinceP = since ? `$${params.push(since)}` : '';
    // Meilleur temps par coureur, puis date de ce meilleur effort (départage des égalités).
    const r = await this.db.query(
      `SELECT b.user_id, b.display_name, b.best_ms, b.efforts, MIN(x.ridden_at) AS best_at
         FROM (SELECT e.user_id, u.display_name, MIN(e.elapsed_ms) AS best_ms, COUNT(*) AS efforts
                 FROM segment_efforts e JOIN users u ON u.id = e.user_id
                WHERE e.route_id = $1 AND e.segment_id = $2 ${since ? `AND e.ridden_at >= ${sinceP}` : ''} ${friends}
                GROUP BY e.user_id, u.display_name) b
         JOIN segment_efforts x ON x.user_id = b.user_id AND x.route_id = $1 AND x.segment_id = $2 AND x.elapsed_ms = b.best_ms ${since ? `AND x.ridden_at >= ${sinceP}` : ''}
        GROUP BY b.user_id, b.display_name, b.best_ms, b.efforts
        ORDER BY b.best_ms ASC, best_at ASC
        LIMIT $3`,
      params,
    );
    return r.rows.map((row) => ({ userId: row.user_id, name: row.display_name, bestMs: toNum(row.best_ms), efforts: toNum(row.efforts) }));
  }

  /** Effort déjà enregistré pour cette sortie (envoi répété après une reprise) ? */
  async hasSegmentEffort(userId: string, rideId: string, segmentId: string, elapsedMs: number): Promise<boolean> {
    const r = await this.db.query('SELECT 1 FROM segment_efforts WHERE user_id = $1 AND ride_id = $2 AND segment_id = $3 AND elapsed_ms = $4 LIMIT 1', [userId, rideId, segmentId, Math.round(elapsedMs)]);
    return r.rows.length > 0;
  }

  /** Efforts déjà enregistrés pour cette sortie, en une requête : clés `segment|temps en ms` (voir `effortKey`). */
  async segmentEffortKeys(userId: string, rideId: string): Promise<Set<string>> {
    const r = await this.db.query('SELECT segment_id, elapsed_ms FROM segment_efforts WHERE user_id = $1 AND ride_id = $2', [userId, rideId]);
    return new Set(r.rows.map((row) => effortKey(String(row.segment_id), Number(row.elapsed_ms))));
  }

  /** Temps sur un parcours entier (une ligne par passage). */
  async recordRouteTime(e: { userId: string; routeId: string; elapsedMs: number; rideId?: string }): Promise<boolean> {
    if (e.rideId) {
      const dup = await this.db.query('SELECT 1 FROM route_times WHERE user_id = $1 AND ride_id = $2 AND elapsed_ms = $3 LIMIT 1', [e.userId, e.rideId, Math.round(e.elapsedMs)]);
      if (dup.rows.length) return false;
    }
    await this.db.query('INSERT INTO route_times (id, user_id, route_id, elapsed_ms, ride_id) VALUES ($1,$2,$3,$4,$5)', [randomUUID(), e.userId, e.routeId, Math.round(e.elapsedMs), e.rideId ?? null]);
    return true;
  }

  /** Meilleur temps de chaque coureur sur un parcours entier ; avec `friendsOf`, ce compte et ses amis. */
  async routeLeaderboard(routeId: string, limit = 20, friendsOf?: string): Promise<Array<{ userId: string; name: string; bestMs: number; efforts: number }>> {
    const friends = friendsOf
      ? `AND (t.user_id = $3
              OR t.user_id IN (SELECT user_b FROM friendships WHERE user_a = $3 AND status = 'accepted')
              OR t.user_id IN (SELECT user_a FROM friendships WHERE user_b = $3 AND status = 'accepted'))`
      : '';
    const r = await this.db.query(
      `SELECT t.user_id, u.display_name, MIN(t.elapsed_ms) AS best_ms, COUNT(*) AS efforts
         FROM route_times t JOIN users u ON u.id = t.user_id
        WHERE t.route_id = $1 ${friends}
        GROUP BY t.user_id, u.display_name
        ORDER BY best_ms ASC
        LIMIT $2`,
      friendsOf ? [routeId, limit, friendsOf] : [routeId, limit],
    );
    return r.rows.map((row) => ({ userId: row.user_id, name: row.display_name, bestMs: toNum(row.best_ms), efforts: toNum(row.efforts) }));
  }

  /* ───────────── Fantômes (meilleur tour) ───────────── */

  /** Enregistre le meilleur tour d'un coureur sur un itinéraire ; renvoie faux s'il n'est pas meilleur que l'actuel. */
  async putGhostLap(userId: string, routeId: string, lapTimeMs: number, dist: number[]): Promise<boolean> {
    const cur = (await this.db.query('SELECT lap_time_ms FROM ghost_laps WHERE user_id = $1 AND route_id = $2', [userId, routeId])).rows[0];
    if (cur && toNum(cur.lap_time_ms) <= lapTimeMs) return false;
    if (cur) await this.db.query('UPDATE ghost_laps SET lap_time_ms = $3, dist = $4, recorded_at = now() WHERE user_id = $1 AND route_id = $2', [userId, routeId, lapTimeMs, JSON.stringify(dist)]);
    else await this.db.query('INSERT INTO ghost_laps (user_id, route_id, lap_time_ms, dist) VALUES ($1,$2,$3,$4)', [userId, routeId, lapTimeMs, JSON.stringify(dist)]);
    return true;
  }

  /** Meilleur tour parmi une liste de coureurs (les amis) sur un itinéraire, avec son nom et son avatar. */
  async bestGhostLap(userIds: readonly string[], routeId: string): Promise<{ userId: string; name: string; avatar: AvatarLook; lapTimeMs: number; dist: number[]; recordedAt: Date } | null> {
    let best: { userId: string; name: string; avatar: AvatarLook; lapTimeMs: number; dist: number[]; recordedAt: Date } | null = null;
    if (!userIds.length) return null;
    // Une seule lecture pour tous les amis (au lieu d'une par ami) ; le choix reste fait dans l'ordre de la liste.
    const rows = (
      await this.db.query(
        `SELECT g.user_id, g.lap_time_ms, g.dist, g.recorded_at, u.display_name, p.avatar
           FROM ghost_laps g JOIN users u ON u.id = g.user_id LEFT JOIN profiles p ON p.user_id = g.user_id
          WHERE g.route_id = $1 AND g.user_id IN (${userIds.map((_, i) => `$${i + 2}`).join(',')})`,
        [routeId, ...userIds],
      )
    ).rows;
    const byUser = new Map(rows.map((row) => [String(row.user_id), row]));
    for (const id of userIds) {
      const r = byUser.get(id);
      if (!r) continue;
      const lapTimeMs = toNum(r.lap_time_ms);
      if (best && best.lapTimeMs <= lapTimeMs) continue;
      const dist = (typeof r.dist === 'string' ? JSON.parse(r.dist) : r.dist) as number[];
      best = { userId: id, name: r.display_name as string, avatar: (typeof r.avatar === 'string' ? JSON.parse(r.avatar) : r.avatar) as AvatarLook, lapTimeMs, dist, recordedAt: new Date(r.recorded_at) };
    }
    return best;
  }

  /** Records personnels d'un coureur (par itinéraire si précisé). */
  async personalBests(userId: string, routeId?: string): Promise<Array<{ routeId: string; segmentId: string; bestMs: number }>> {
    const r = await this.db.query(
      `SELECT route_id, segment_id, MIN(elapsed_ms) AS best_ms FROM segment_efforts
        WHERE user_id = $1 ${routeId ? 'AND route_id = $2' : ''} GROUP BY route_id, segment_id`,
      routeId ? [userId, routeId] : [userId],
    );
    return r.rows.map((row) => ({ routeId: row.route_id, segmentId: row.segment_id, bestMs: toNum(row.best_ms) }));
  }

  /* ───────────── Progression ───────────── */

  async getProgression(userId: string): Promise<{ xp: number; rides: number; distanceM: number; elevationM: number }> {
    const r = await this.db.query('SELECT xp, rides, distance_m, elevation_m FROM progression WHERE user_id = $1', [userId]);
    const row = r.rows[0];
    if (!row) return { xp: 0, rides: 0, distanceM: 0, elevationM: 0 };
    return { xp: toNum(row.xp), rides: toNum(row.rides), distanceM: toNum(row.distance_m), elevationM: toNum(row.elevation_m) };
  }

  async addProgression(q: Queryable, userId: string, xp: number, distanceM: number, elevationM: number): Promise<void> {
    const r = await q.query(
      'UPDATE progression SET xp = xp + $2, rides = rides + 1, distance_m = distance_m + $3, elevation_m = elevation_m + $4, updated_at = now() WHERE user_id = $1',
      [userId, xp, distanceM, elevationM],
    );
    if ((r.rowCount ?? 0) === 0) {
      await q.query('INSERT INTO progression (user_id, xp, rides, distance_m, elevation_m) VALUES ($1, $2, 1, $3, $4)', [userId, xp, distanceM, elevationM]);
    }
  }

  /* ───────────── Atelier (crédits, pièces, récompenses) ───────────── */

  async getAtelier(userId: string, q: Queryable = this.db): Promise<AtelierState> {
    const r = await q.query('SELECT credits, owned, events, streak_last, streak_days, routes_done, koms FROM progression WHERE user_id = $1', [userId]);
    const row = r.rows[0];
    if (!row) return { credits: 0, owned: [], events: [], streak: { last: '', days: 0 }, routesDone: [], koms: 0 };
    return {
      credits: toNum(row.credits),
      owned: toJson<string[]>(row.owned, []),
      events: toJson<string[]>(row.events, []),
      streak: { last: row.streak_last ?? '', days: toNum(row.streak_days) },
      routesDone: toJson<string[]>(row.routes_done, []),
      koms: toNum(row.koms),
    };
  }

  /**
   * Lecture-modification-écriture de l'atelier sous verrou : la ligne de progression est créée au besoin puis
   * verrouillée (`FOR UPDATE`) le temps de la transaction. Deux récompenses simultanées du même compte (montée
   * bouclée en salle pendant l'envoi d'une sortie, par exemple) passent l'une après l'autre au lieu de s'écraser.
   * `fn` modifie l'état reçu ; il n'est enregistré que si `fn` renvoie `save: true`.
   */
  async updateAtelier<T>(userId: string, fn: (a: AtelierState) => { save: boolean; value: T }): Promise<T> {
    return this.db.tx(async (q) => {
      await q.query('INSERT INTO progression (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [userId]);
      await q.query('SELECT user_id FROM progression WHERE user_id = $1 FOR UPDATE', [userId]);
      const a = await this.getAtelier(userId, q);
      const out = fn(a);
      if (out.save) await this.saveAtelier(q, userId, a);
      return out.value;
    });
  }

  /** Enregistre l'état de l'atelier (ligne de progression créée au besoin). */
  async saveAtelier(q: Queryable, userId: string, a: AtelierState): Promise<void> {
    const params = [userId, Math.max(0, Math.round(a.credits)), JSON.stringify([...new Set(a.owned)]), JSON.stringify([...new Set(a.events)]), a.streak.last || null, a.streak.days, JSON.stringify([...new Set(a.routesDone)]), a.koms];
    const r = await q.query(
      'UPDATE progression SET credits = $2, owned = $3, events = $4, streak_last = $5, streak_days = $6, routes_done = $7, koms = $8, updated_at = now() WHERE user_id = $1',
      params,
    );
    if ((r.rowCount ?? 0) === 0) {
      await q.query('INSERT INTO progression (user_id, credits, owned, events, streak_last, streak_days, routes_done, koms) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', params);
    }
  }

  /**
   * Achat : débite `price` seulement si le solde suffit (mise à jour conditionnelle, sûre même
   * avec deux achats simultanés) et ajoute les pièces. false si le solde ne suffit plus.
   */
  async spendCredits(userId: string, price: number, granted: readonly string[]): Promise<boolean> {
    return this.db.tx(async (q) => {
      // Montant négatif ajouté (pg-mem évalue mal « credits - $2 »).
      const r = await q.query('UPDATE progression SET credits = credits + $3, updated_at = now() WHERE user_id = $1 AND credits >= $2', [userId, Math.round(price), -Math.round(price)]);
      if ((r.rowCount ?? 0) === 0) return false;
      const a = await this.getAtelier(userId, q);
      await q.query('UPDATE progression SET owned = $2 WHERE user_id = $1', [userId, JSON.stringify([...new Set([...a.owned, ...granted])])]);
      return true;
    });
  }

  /** Montées chronométrées bouclées en salle : cumul (récompenses « kom », « kom-5 »). */
  async addKom(userId: string): Promise<number> {
    await this.db.query('UPDATE progression SET koms = koms + 1 WHERE user_id = $1', [userId]);
    return (await this.getAtelier(userId)).koms;
  }

  /** Nombre de segments bouclés pendant une sortie en salle (crédits de la sortie). */
  async countRideEfforts(userId: string, rideId: string): Promise<number> {
    const r = await this.db.query('SELECT COUNT(*) AS n FROM segment_efforts WHERE user_id = $1 AND ride_id = $2', [userId, rideId]);
    return toNum(r.rows[0]?.n ?? 0);
  }

  /* ───────────── Intégrations ───────────── */

  async setIntegration(userId: string, provider: 'strava' | 'intervals', secret: unknown, meta: Record<string, unknown>): Promise<void> {
    const enc = this.bin(this.cipher.encryptJson(secret, `int:${provider}:${userId}`));
    await this.db.tx(async (q) => {
      await q.query('DELETE FROM integrations WHERE user_id = $1 AND provider = $2', [userId, provider]);
      await q.query('INSERT INTO integrations (user_id, provider, secret_enc, meta) VALUES ($1, $2, $3, $4)', [userId, provider, enc, JSON.stringify(meta)]);
    });
  }

  async getIntegration<T>(userId: string, provider: 'strava' | 'intervals'): Promise<{ secret: T; meta: Record<string, unknown> } | null> {
    const r = await this.db.query('SELECT secret_enc, meta FROM integrations WHERE user_id = $1 AND provider = $2', [userId, provider]);
    const row = r.rows[0];
    if (!row) return null;
    return { secret: this.cipher.decryptJson<T>(this.unbin(row.secret_enc), `int:${provider}:${userId}`), meta: toJson(row.meta, {}) };
  }

  async listIntegrations(userId: string): Promise<Array<{ provider: string; meta: Record<string, unknown>; updatedAt: Date }>> {
    const r = await this.db.query('SELECT provider, meta, updated_at FROM integrations WHERE user_id = $1', [userId]);
    return r.rows.map((row) => ({ provider: row.provider, meta: toJson(row.meta, {}), updatedAt: toDate(row.updated_at) }));
  }

  async deleteIntegration(userId: string, provider: string): Promise<void> {
    await this.db.query('DELETE FROM integrations WHERE user_id = $1 AND provider = $2', [userId, provider]);
  }

  /* ───────────── File de rendu ───────────── */

  async enqueueRender(userId: string, composition: string, payload: Record<string, unknown>): Promise<string> {
    const id = randomUUID();
    await this.db.query('INSERT INTO render_jobs (id, user_id, composition, payload) VALUES ($1, $2, $3, $4)', [id, userId, composition, JSON.stringify(payload)]);
    return id;
  }

  async countPendingRenders(userId: string): Promise<number> {
    const r = await this.db.query("SELECT COUNT(*) AS n FROM render_jobs WHERE user_id = $1 AND status IN ('queued', 'running')", [userId]);
    return toNum(r.rows[0]?.n ?? 0);
  }

  async getRender(userId: string, id: string): Promise<RenderJob | null> {
    const r = await this.db.query('SELECT * FROM render_jobs WHERE user_id = $1 AND id = $2', [userId, id]);
    return r.rows[0] ? this.mapJob(r.rows[0]) : null;
  }

  async listRenders(userId: string): Promise<RenderJob[]> {
    const r = await this.db.query('SELECT * FROM render_jobs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [userId]);
    return r.rows.map((row) => this.mapJob(row));
  }

  /**
   * Réserve la prochaine tâche (conteneur renderer). `FOR UPDATE SKIP LOCKED` : plusieurs
   * workers peuvent tourner sans se marcher dessus (PostgreSQL uniquement).
   */
  async claimRender(): Promise<RenderJob | null> {
    return this.db.tx(async (q) => {
      const r = await q.query(
        // pg-mem (développement, worker intégré au serveur) ne connaît pas SKIP LOCKED : un seul worker.
        `SELECT * FROM render_jobs WHERE status = 'queued' ORDER BY created_at LIMIT 1${this.db.kind === 'memory' ? '' : ' FOR UPDATE SKIP LOCKED'}`,
      );
      const row = r.rows[0];
      if (!row) return null;
      await q.query("UPDATE render_jobs SET status = 'running', started_at = now(), attempts = attempts + 1 WHERE id = $1", [row.id]);
      return this.mapJob({ ...row, status: 'running' });
    });
  }

  async finishRender(id: string, ok: boolean, outputFile: string | null, error: string | null): Promise<void> {
    await this.db.query('UPDATE render_jobs SET status = $2, output_file = $3, error = $4, finished_at = now() WHERE id = $1', [
      id,
      ok ? 'done' : 'failed',
      outputFile,
      error,
    ]);
  }

  /** Remet en file les tâches « running » abandonnées (worker redémarré). */
  async requeueStaleRenders(olderThanMin = 30): Promise<void> {
    if (this.db.kind === 'memory') return; // un seul worker, dans le même processus
    await this.db.query(
      `UPDATE render_jobs SET status = 'queued' WHERE status = 'running' AND started_at < now() - ($1 || ' minutes')::interval AND attempts < 3`,
      [String(olderThanMin)],
    );
  }

  private mapJob(row: any): RenderJob {
    return {
      id: row.id,
      userId: row.user_id,
      status: row.status,
      composition: row.composition,
      payload: toJson(row.payload, {}),
      outputFile: row.output_file,
      error: row.error,
      attempts: toNum(row.attempts),
      createdAt: toDate(row.created_at),
      finishedAt: row.finished_at ? toDate(row.finished_at) : null,
    };
  }

  /* ───────────── Export RGPD ───────────── */

  async exportUser(userId: string): Promise<Record<string, unknown>> {
    const user = await this.getUser(userId);
    const profile = await this.getProfile(userId);
    const identities = (await this.db.query('SELECT provider, created_at FROM auth_identities WHERE user_id = $1', [userId])).rows;
    const activities = await this.listActivities(userId, 10_000);
    const fits: Record<string, string> = {};
    for (const a of activities) {
      const fit = await this.getActivityFit(userId, a.id);
      if (fit) fits[a.id] = fit.toString('base64');
    }
    const efforts = (await this.db.query('SELECT route_id, segment_id, elapsed_ms, ride_id, ridden_at FROM segment_efforts WHERE user_id = $1', [userId])).rows;
    const routeTimes = (await this.db.query('SELECT route_id, elapsed_ms, ride_id, ridden_at FROM route_times WHERE user_id = $1', [userId])).rows;
    const ghostLaps = (await this.db.query('SELECT route_id, lap_time_ms, dist, recorded_at FROM ghost_laps WHERE user_id = $1', [userId])).rows;
    const segmentSplits = (await this.db.query('SELECT route_id, segment_id, elapsed_ms, splits_ms, recorded_at FROM segment_splits WHERE user_id = $1', [userId])).rows;
    const integrations = await this.listIntegrations(userId);
    const renders = await this.listRenders(userId);
    const code = (await this.db.query('SELECT code FROM friend_codes WHERE user_id = $1', [userId])).rows[0]?.code ?? null;
    const emailRow = (await this.db.query('SELECT email_enc FROM users WHERE id = $1', [userId])).rows[0];
    const email = this.readEmail(emailRow?.email_enc as Uint8Array | null | undefined);
    const friendships = (
      await this.db.query(
        `SELECT f.status, f.requested_by, f.created_at, f.accepted_at, u.display_name
           FROM friendships f JOIN users u ON u.id = (CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END)
          WHERE f.user_a = $1 OR f.user_b = $1`,
        [userId],
      )
    ).rows.map((f: any) => ({ name: f.display_name, status: f.status, direction: f.requested_by === userId ? 'sent' : 'received', createdAt: f.created_at, acceptedAt: f.accepted_at }));
    return {
      exportedAt: new Date().toISOString(),
      user,
      email,
      identities: identities.map((i: any) => ({ provider: i.provider, linkedAt: i.created_at })),
      profile,
      progression: await this.getProgression(userId),
      atelier: await this.getAtelier(userId),
      activities,
      activityFitBase64: fits,
      segmentEfforts: efforts,
      routeTimes,
      ghostLaps,
      segmentSplits,
      integrations: integrations.map((i) => ({ provider: i.provider, meta: i.meta, updatedAt: i.updatedAt })),
      renders,
      friends: { code, relations: friendships },
      note: "L'adresse e-mail (champ « email ») est stockée chiffrée, avec une empreinte HMAC pour la connexion ; elle vaut null si le compte n'en a pas enregistré. Les jetons des services tiers ne sont pas exportés.",
    };
  }

  /* ───────────── Temps de passage d'un segment (défi contre un ami) ───────────── */

  /**
   * Garde le meilleur effort d'un coureur sur un segment avec ses temps de passage (tous les 200 m) ;
   * renvoie faux s'il n'est pas meilleur que celui déjà gardé.
   */
  async putSegmentSplits(userId: string, routeId: string, segmentId: string, elapsedMs: number, splitsMs: number[]): Promise<boolean> {
    const cur = (await this.db.query('SELECT elapsed_ms FROM segment_splits WHERE user_id = $1 AND route_id = $2 AND segment_id = $3', [userId, routeId, segmentId])).rows[0];
    if (cur && toNum(cur.elapsed_ms) <= elapsedMs) return false;
    const splits = JSON.stringify(splitsMs.map((v) => Math.round(v)));
    if (cur) await this.db.query('UPDATE segment_splits SET elapsed_ms = $4, splits_ms = $5, recorded_at = now() WHERE user_id = $1 AND route_id = $2 AND segment_id = $3', [userId, routeId, segmentId, Math.round(elapsedMs), splits]);
    else await this.db.query('INSERT INTO segment_splits (user_id, route_id, segment_id, elapsed_ms, splits_ms) VALUES ($1,$2,$3,$4,$5)', [userId, routeId, segmentId, Math.round(elapsedMs), splits]);
    return true;
  }

  /**
   * Meilleur effort avec temps de passage, segment par segment, parmi une liste de coureurs (les amis) sur
   * un itinéraire : nom et apparence compris. Une seule lecture ; égalité : le premier de la liste.
   */
  async bestSegmentSplits(
    userIds: readonly string[],
    routeId: string,
  ): Promise<Array<{ userId: string; segmentId: string; name: string; avatar: AvatarLook; elapsedMs: number; splitsMs: number[]; recordedAt: Date }>> {
    if (!userIds.length) return [];
    const rows = (
      await this.db.query(
        `SELECT s.user_id, s.segment_id, s.elapsed_ms, s.splits_ms, s.recorded_at, u.display_name, p.avatar
           FROM segment_splits s JOIN users u ON u.id = s.user_id LEFT JOIN profiles p ON p.user_id = s.user_id
          WHERE s.route_id = $1 AND s.user_id IN (${userIds.map((_, i) => `$${i + 2}`).join(',')})`,
        [routeId, ...userIds],
      )
    ).rows;
    const order = new Map(userIds.map((id, i) => [id, i]));
    const best = new Map<string, { userId: string; segmentId: string; name: string; avatar: AvatarLook; elapsedMs: number; splitsMs: number[]; recordedAt: Date; rank: number }>();
    for (const r of rows) {
      const userId = String(r.user_id);
      const segmentId = String(r.segment_id);
      const elapsedMs = toNum(r.elapsed_ms);
      const rank = order.get(userId) ?? Infinity;
      const cur = best.get(segmentId);
      if (cur && (cur.elapsedMs < elapsedMs || (cur.elapsedMs === elapsedMs && cur.rank <= rank))) continue;
      const avatar = (typeof r.avatar === 'string' ? JSON.parse(r.avatar) : r.avatar) as AvatarLook | null;
      best.set(segmentId, {
        userId,
        segmentId,
        name: r.display_name as string,
        avatar: avatar ?? DEFAULT_LOOK,
        elapsedMs,
        splitsMs: (typeof r.splits_ms === 'string' ? JSON.parse(r.splits_ms) : r.splits_ms) as number[],
        recordedAt: new Date(r.recorded_at),
        rank,
      });
    }
    return [...best.values()].map(({ rank: _rank, ...b }) => b);
  }
}

/** Nom affiché : 1–40 caractères imprimables, espaces normalisés. */
export function sanitizeName(name: string): string {
  return name
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

/**
 * Début de la semaine en cours pour les classements hebdomadaires : lundi 00:00, heure de Paris
 * (heure d'été comprise). Les changements d'heure tombant un dimanche à 2 ou 3 h, minuit le lundi
 * a toujours un seul décalage.
 */
export function parisWeekStart(now: Date = new Date()): Date {
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
  /** Date et heure murales de Paris à l'instant `t`, lues comme si c'était de l'UTC. */
  const wall = (t: number): number => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
  };
  const local = new Date(wall(now.getTime()));
  const back = (local.getUTCDay() + 6) % 7; // lundi = 0
  const monday = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - back);
  // Minuit lundi (heure de Paris) en UTC : décalage de Paris lu vers cet instant.
  const guess = monday - (wall(monday) - monday);
  return new Date(monday - (wall(guess) - guess));
}

/** Clé d'un effort au sein d'une sortie (même arrondi que l'enregistrement). */
export function effortKey(segmentId: string, elapsedMs: number): string {
  return `${segmentId}|${Math.round(elapsedMs)}`;
}
