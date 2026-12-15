import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { BlockList, isIP } from 'node:net';
import { readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { v3AssetMiddleware } from '../apps/client/scripts/v3Assets.ts';

const COOKIE = 'ar_v3_access';
const PREFIX = '/__v3';
const MINUTE = 60_000;
// Session d'un an, prolongée à chaque ouverture du jeu : le code n'est demandé qu'une fois par appareil.
const SESSION_TTL = 365 * 24 * 60 * MINUTE;
const code = process.env.AR_V3_ACCESS_CODE;
const origin = process.env.AR_V3_PUBLIC_ORIGIN;
const expected = code && digest(code);
// Beta réservée à ces adresses (IP ou réseaux, séparés par des virgules). Liste vide : fermée à tout le monde.
const allowed = allowList(process.env.AR_V3_ALLOWED_IPS ?? '');
const visibilityFile = process.env.AR_V3_VISIBILITY_FILE;
const key = sessionKey();
const limits = new Map<string, number>();
let failures = 0;
let windowEnd = 0;

function allowList(value: string): BlockList {
  const list = new BlockList();
  for (const entry of value.split(',').map(part => part.trim()).filter(Boolean)) {
    const [address, prefix] = entry.split('/') as [string, string?];
    const family = isIP(address);
    if (!family) throw new Error('AR_V3_ALLOWED_IPS : adresse invalide');
    if (prefix === undefined) list.addAddress(address, family === 6 ? 'ipv6' : 'ipv4');
    else list.addSubnet(address, Number(prefix), family === 6 ? 'ipv6' : 'ipv4');
  }
  return list;
}

/** Adresse du joueur : seul Caddy joint ce port et remplace lui-même X-Real-IP. */
function clientAddress(req: import('node:http').IncomingMessage): string {
  return String(req.headers['x-real-ip'] ?? req.socket.remoteAddress ?? '').replace(/^::ffff:/i, '');
}

function isAllowed(address: string): boolean {
  const family = isIP(address);
  return family !== 0 && allowed.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

function sessionKey(): Buffer {
  const cache = process.env.AR_V3_CACHE;
  if (!cache) return randomBytes(32);
  const file = join(cache, '.session-key');
  try {
    writeFileSync(file, randomBytes(32), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  const persisted = readFileSync(file);
  if (persisted.length !== 32) throw new Error('Clé de session V3 invalide');
  return persisted;
}

/** Session neuve (ou prolongée) d'un an. */
function grant(res: import('node:http').ServerResponse, now: number) {
  const claim = `${now + SESSION_TTL}.${randomBytes(16).toString('base64url')}`;
  res.setHeader('Set-Cookie', `${COOKIE}=${claim}.${signature(claim)}; Path=${PREFIX}; Max-Age=${SESSION_TTL / 1000}; Secure; HttpOnly; SameSite=Strict`);
}

function signature(value: string) {
  return createHmac('sha256', key).update(value).digest('base64url');
}

function validSession(token: string | undefined, now: number) {
  const match = /^(\d{13}\.[A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(token ?? '');
  return !!match && Number(match[1]!.split('.')[0]) > now
    && timingSafeEqual(Buffer.from(match[2]!), Buffer.from(signature(match[1]!)));
}

const assets = v3AssetMiddleware(console, true);
createServer(async (req, res) => {
  const reply = (status: number) => res.writeHead(status, { 'Cache-Control': 'no-store' }).end();
  const url = req.url ?? '';
  const path = url.split('?')[0];
  if (path === '/health') return reply(expected ? 204 : 503);
  // Ce chemin reste sur le réseau Docker. Seule l’API d’administration le relaie après authentification.
  if (req.method === 'GET' && (path === '/internal/gear' || path === '/internal/catalogue')) {
    if (!expected) return reply(503);
    req.url = path.slice('/internal'.length);
    return assets(req, res);
  }
  if (!path?.startsWith(PREFIX + '/')) return reply(404);
  // Vérifié à chaque requête : une session déjà ouverte ailleurs ne sert plus. 404 = le jeu ne propose pas la Beta.
  if (!isAllowed(clientAddress(req))) return reply(404);
  if (!expected) return reply(503);

  const now = Date.now();
  const cookie = req.headers.cookie?.split(';').map(part => part.trim())
    .find(part => part.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  if (path !== PREFIX + '/access') {
    if (!validSession(cookie, now)) return reply(403);
    req.url = url.slice(PREFIX.length);
    if (visibilityFile && (path === PREFIX + '/gear' || path === PREFIX + '/catalogue')) {
      try {
        const hidden: unknown = JSON.parse(await readFile(visibilityFile, 'utf8'));
        if (!Array.isArray(hidden) || !hidden.every(item => typeof item === 'string')) throw new Error('Liste V3 invalide');
        return assets(req, res, new Set<string>(hidden));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          console.error('Lecture de la visibilité V3 impossible', error);
          return reply(503);
        }
      }
    }
    return assets(req, res);
  }

  if (req.method === 'GET') {
    if (!validSession(cookie, now)) return reply(403);
    grant(res, now);
    return reply(204);
  }
  if (req.method !== 'POST') return reply(405);
  if (req.headers.origin && req.headers.origin !== origin) return reply(403);
  if (now >= windowEnd) {
    windowEnd = now + MINUTE;
    failures = 0;
    limits.clear();
  }
  const address = clientAddress(req);
  const attempts = limits.get(address) ?? 0;
  if (attempts >= 5 || failures >= 40) {
    res.setHeader('Retry-After', String(Math.ceil((windowEnd - now) / 1000)));
    return reply(429);
  }

  const supplied = req.headers['x-ar-v3-code'];
  if (typeof supplied !== 'string' || !timingSafeEqual(digest(supplied), expected)) {
    limits.set(address, attempts + 1);
    failures++;
    return reply(403);
  }
  grant(res, now);
  reply(204);
}).listen(Number(process.env.PORT ?? 2570), process.env.HOST ?? '127.0.0.1');
