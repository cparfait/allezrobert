/**
 * Séances planifiées intervals.icu : liste du jour + 6 jours avec le .zwo de chaque séance (faux intervals.icu).
 * Sans clé reliée : 404 `not_linked` ; intervals.icu en erreur : 502.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { parseWorkoutFile } from '@allezrobert/physics';
import { testConfig } from '../src/config.ts';
import { createDb, migrate, type Db } from '../src/db/db.ts';
import { createContext } from '../src/context.ts';
import { RouteStore } from '../src/ride/routes.ts';
import { mountApi } from '../src/http/api.ts';
import { addDays } from '../src/integrations/intervalsPlanned.ts';

/** .zwo tel qu'intervals.icu l'exporte (auteur, sportType, attribut pace, plages de puissance). */
const ZWO = `<?xml version="1.0" encoding="UTF-8"?>
<workout_file>
    <author>intervals.icu</author>
    <name>Sweet Spot 3x12</name>
    <description>3x12m 88-92%</description>
    <sportType>bike</sportType>
    <tags/>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75" pace="0"/>
        <IntervalsT Repeat="3" OnDuration="720" OffDuration="240" OnPower="0.9" OffPower="0.55" pace="0"/>
        <Cooldown Duration="600" PowerLow="0.65" PowerHigh="0.4" pace="0"/>
    </workout>
</workout_file>`;

const fetchLog: Array<{ url: string; auth: string | null }> = [];
let intervalsDown = false;

const fakeFetch: typeof fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  const h = new Headers(init?.headers);
  fetchLog.push({ url, auth: h.get('authorization') });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (url.startsWith('https://intervals.icu/api/v1/athlete/0/events/')) {
    // Repli : téléchargement d'une seule séance.
    if (url.endsWith('/events/102/download.zwo')) return new Response(ZWO.replace('Sweet Spot 3x12', 'Endurance'), { status: 200 });
    return new Response('not found', { status: 404 });
  }
  if (url.startsWith('https://intervals.icu/api/v1/athlete/0/events')) {
    if (intervalsDown) return json({ error: 'boom' }, 500);
    return json([
      { id: 103, start_date_local: '2026-12-12T00:00:00', category: 'WORKOUT', type: 'Ride', name: 'VO2 5x4', moving_time: 3600, workout_filename: 'VO2_5x4.zwo', workout_file_base64: Buffer.from(ZWO.replace('Sweet Spot 3x12', 'VO2 5x4')).toString('base64') },
      { id: 101, start_date_local: '2026-12-10T00:00:00', category: 'WORKOUT', type: 'VirtualRide', name: 'Sweet Spot 3x12', moving_time: 4080, workout_filename: 'Sweet_Spot_3x12.zwo', workout_file_base64: Buffer.from(ZWO).toString('base64') },
      // Sans fichier joint : téléchargé à part.
      { id: 102, start_date_local: '2026-12-11T00:00:00', category: 'WORKOUT', type: 'Ride', name: 'Endurance', moving_time: 5400 },
      // Course à pied : ignorée.
      { id: 104, start_date_local: '2026-12-11T00:00:00', category: 'WORKOUT', type: 'Run', name: 'Footing', workout_file_base64: Buffer.from(ZWO).toString('base64') },
      // Séance sans étapes (aucun fichier possible) : ignorée.
      { id: 105, start_date_local: '2026-12-13T00:00:00', category: 'WORKOUT', type: 'Ride', name: 'Libre' },
    ]);
  }
  if (url.startsWith('https://intervals.icu/api/v1/athlete/0')) return json({ id: 'i1' });
  return json({ error: 'inconnu' }, 404);
};

let db: Db;
let server: Server;
let base: string;

class Session {
  cookie = '';
  async json<T = any>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
    const h: Record<string, string> = {};
    if (this.cookie) h.cookie = this.cookie;
    if (body !== undefined) h['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(';');
      const [k, v] = kv!.split('=');
      if (k === 'ar_session') this.cookie = v ? `ar_session=${v}` : '';
    }
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
  }
}

beforeAll(async () => {
  db = await createDb('memory');
  await migrate(db);
  const routes = await RouteStore.load(undefined);
  const ctx = createContext(testConfig({ DEV_LOGIN: 'true' }), db, routes, { fetchFn: fakeFetch, log: () => undefined });
  const app = express();
  mountApi(app, ctx);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  await db.close();
});

describe('séances planifiées intervals.icu', () => {
  it('addDays : 6 jours plus loin, changement de mois et d’année', () => {
    expect(addDays('2026-12-10', 6)).toBe('2026-12-16');
    expect(addDays('2026-12-28', 6)).toBe('2027-01-03');
  });

  it('sans session : 401 ; sans clé reliée : 404 not_linked', async () => {
    expect((await new Session().json('GET', '/api/integrations/intervals/planned')).status).toBe(401);
    const s = new Session();
    expect((await s.json('POST', '/api/auth/dev', { name: 'Planif' })).status).toBe(200);
    const r = await s.json('GET', '/api/integrations/intervals/planned');
    expect(r.status).toBe(404);
    expect(r.body.code ?? r.body.error).toBeTruthy();
  });

  it('liste du jour + 6 jours, triée, fichiers .zwo lisibles, repli par téléchargement', async () => {
    const s = new Session();
    expect((await s.json('POST', '/api/auth/dev', { name: 'Planif2' })).status).toBe(200);
    expect((await s.json('PUT', '/api/integrations/intervals', { apiKey: 'cle-intervals-456' })).status).toBe(204);
    fetchLog.length = 0;
    const r = await s.json<{ workouts: Array<{ id: string; date: string; name: string; durationS?: number; file: { name: string; content: string } }> }>('GET', '/api/integrations/intervals/planned?from=2026-12-10');
    expect(r.status).toBe(200);
    // Plage demandée : du jour donné au 6e jour suivant, séances seulement, converties en .zwo.
    const list = new URL(fetchLog.find((f) => /\/events\?/.test(f.url))!.url);
    expect(list.searchParams.get('oldest')).toBe('2026-12-10');
    expect(list.searchParams.get('newest')).toBe('2026-12-16');
    expect(list.searchParams.get('category')).toBe('WORKOUT');
    expect(list.searchParams.get('ext')).toBe('zwo');
    expect(fetchLog.every((f) => f.auth === `Basic ${Buffer.from('API_KEY:cle-intervals-456').toString('base64')}`)).toBe(true);
    expect(fetchLog.some((f) => f.url.endsWith('/events/102/download.zwo'))).toBe(true);
    // La clé ne repart jamais vers le client.
    expect(JSON.stringify(r.body)).not.toContain('cle-intervals');

    expect(r.body.workouts.map((w) => [w.id, w.date, w.name])).toEqual([
      ['101', '2026-12-10', 'Sweet Spot 3x12'],
      ['102', '2026-12-11', 'Endurance'],
      ['103', '2026-12-12', 'VO2 5x4'],
    ]);
    expect(r.body.workouts[0]!.durationS).toBe(4080);
    for (const w of r.body.workouts) {
      expect(w.file.name).toMatch(/\.zwo$/);
      const parsed = parseWorkoutFile(w.file.name, w.file.content);
      expect(parsed.name).toBe(w.name);
      expect(parsed.steps.length).toBe(8);
    }
  });

  it('intervals.icu en erreur : 502', async () => {
    const s = new Session();
    expect((await s.json('POST', '/api/auth/dev', { name: 'Planif3' })).status).toBe(200);
    expect((await s.json('PUT', '/api/integrations/intervals', { apiKey: 'cle-intervals-789' })).status).toBe(204);
    intervalsDown = true;
    try {
      expect((await s.json('GET', '/api/integrations/intervals/planned')).status).toBe(502);
    } finally {
      intervalsDown = false;
    }
  });
});
