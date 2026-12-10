/**
 * Numéro de version dans un coin des menus, et avis discret quand une version plus récente est en ligne (idée Tour du
 * Pain) : « Nouvelle version · Recharger ». Jamais pendant une sortie : une sortie en cours n'est jamais interrompue.
 * La version vient de `version.json`, écrit à la construction (vite.config.ts) ; en développement il n'existe pas et
 * rien n'est vérifié.
 */
import { getLang } from '../i18n/index.ts';
import { inDesktop } from '../platform/desktop.ts';

declare const __AR_VERSION__: string;
declare const __AR_BUILD__: string;

/** Version de ce jeu (« 0.1.64 ») et identifiant de construction (heure de construction). */
export const APP_VERSION: string = typeof __AR_VERSION__ === 'string' ? __AR_VERSION__ : 'dev';
export const APP_BUILD: string = typeof __AR_BUILD__ === 'string' ? __AR_BUILD__ : 'dev';

/** Une version publiée diffère-t-elle de celle qui tourne ? (même numéro mais autre construction : oui aussi.) */
export function isNewerBuild(remote: { version?: unknown; build?: unknown } | null, local = { version: APP_VERSION, build: APP_BUILD }): boolean {
  if (!remote || local.build === 'dev') return false;
  if (typeof remote.build === 'string' && remote.build && remote.build !== local.build) return true;
  return typeof remote.version === 'string' && !!remote.version && remote.version !== local.version;
}

const CHECK_EVERY_MS = 10 * 60 * 1000;

/** Pose le badge ; `riding()` dit si une sortie est en cours (le badge est alors caché). */
export function initVersionBadge(riding: () => boolean): void {
  if (typeof document === 'undefined' || document.getElementById('ar-version')) return;
  const el = document.createElement('div');
  el.id = 'ar-version';
  el.style.cssText =
    'position:fixed;right:10px;bottom:8px;z-index:40;font:12px/1.3 system-ui,sans-serif;color:rgba(255,255,255,.55);pointer-events:none;display:flex;gap:8px;align-items:center;text-shadow:0 1px 2px rgba(0,0,0,.6)';
  const label = document.createElement('span');
  label.textContent = APP_VERSION === 'dev' ? 'dev' : `v${APP_VERSION}`;
  el.append(label);
  document.body.append(el);
  let newer: string | null = null;
  const render = () => {
    el.style.display = riding() ? 'none' : 'flex';
    if (!newer || el.querySelector('button')) return;
    const fr = getLang() === 'fr';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = fr ? `Nouvelle version ${newer} · Recharger` : `New version ${newer} · Reload`;
    btn.style.cssText = 'pointer-events:auto;cursor:pointer;border:0;border-radius:999px;padding:6px 12px;font:600 12px system-ui,sans-serif;background:#ffd23f;color:#1d1f22';
    btn.onclick = () => location.reload();
    el.append(btn);
  };
  const check = async () => {
    // L'application de bureau a son propre avis de mise à jour (ui/desktopUi.ts).
    if (inDesktop || APP_BUILD === 'dev' || newer) return;
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) return;
      const remote = (await r.json()) as { version?: string; build?: string };
      if (isNewerBuild(remote)) newer = remote.version ?? '';
    } catch {
      // Hors ligne : on réessaiera.
    }
    render();
  };
  render();
  setInterval(render, 2000);
  setTimeout(() => void check(), 30000);
  setInterval(() => void check(), CHECK_EVERY_MS);
}
