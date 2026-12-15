import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../../..');
let child: ChildProcess | undefined;

async function start(port: number, allowed: string): Promise<(ip: string, init?: RequestInit, path?: string) => Promise<Response>> {
  child = spawn(process.execPath, ['--experimental-strip-types', 'deploy/v3-server.mts'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', AR_V3_ACCESS_CODE: 'essai', AR_V3_ALLOWED_IPS: allowed, AR_V3_CACHE: '', AR_V3_PUBLIC_ORIGIN: 'https://exemple.test' },
    stdio: 'ignore',
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (await fetch(base + '/health').then((r) => r.status === 204, () => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return (ip, init = {}, path = '/__v3/access') => fetch(base + path, { ...init, headers: { ...init.headers, 'X-Real-IP': ip } });
}

afterEach(() => child?.kill());

describe('Beta réservée aux adresses autorisées', () => {
  it('refuse les autres adresses, même avec le bon code ou une session valable', async () => {
    const ask = await start(25701, '203.0.113.7, 2001:db8:1::/64');
    const login = { method: 'POST', headers: { 'X-AR-V3-Code': 'essai' } };
    expect((await ask('203.0.113.7')).status).toBe(403);
    expect((await ask('2001:db8:1::42')).status).toBe(403);
    const opened = await ask('203.0.113.7', login);
    expect(opened.status).toBe(204);
    const Cookie = opened.headers.get('set-cookie')!.split(';')[0]!;
    expect((await ask('203.0.113.7', { headers: { Cookie } })).status).toBe(204);
    expect((await ask('198.51.100.9', { headers: { Cookie } })).status).toBe(404);
    expect((await ask('198.51.100.9', { headers: { Cookie } }, '/__v3/catalogue')).status).toBe(404);
    expect((await ask('198.51.100.9', login)).status).toBe(404);
    expect((await ask('2001:db8:2::42', login)).status).toBe(404);
  }, 20_000);

  it('reste fermée à tous sans liste', async () => {
    const ask = await start(25702, '');
    expect((await ask('203.0.113.7')).status).toBe(404);
  }, 20_000);
});
