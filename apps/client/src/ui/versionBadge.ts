/**
 * Numéro de version (dans les Réglages), et message en grand (ui/updateDialog.ts) quand une version plus récente est
 * en ligne (idée Tour du Pain) ; après « Plus tard », « Mettre à jour » reste dans les Réglages. Jamais pendant une sortie : une sortie en cours n'est jamais interrompue.
 * La version vient de `version.json`, écrit à la construction (vite.config.ts) ; en développement il n'existe pas et
 * rien n'est vérifié.
 */
import { getLang, tx } from '../i18n/index.ts';
import { inDesktop } from '../platform/desktop.ts';
import { showUpdateDialog, updateDialogOpen, type UpdateDialog } from './updateDialog.ts';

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

/** Version publiée plus récente que celle qui tourne, ou null. */
let newer: string | null = null;

/** Ligne « Version 0.1.66 » des Réglages, avec « Mettre à jour » si une version plus récente est en ligne. */
export function versionLineHtml(): string {
  const fr = getLang() === 'fr';
  const now = `Version ${APP_VERSION}`;
  return newer === null ? now : `${now} <button type="button" class="ab-btn ab-chip" onclick="location.reload()">${fr ? 'Mettre à jour' : tx('Update')}</button>`;
}

/** Cherche les nouvelles versions du site ; `riding()` dit si une sortie est en cours (aucun message alors). */
export function initVersionBadge(riding: () => boolean): void {
  if (typeof document === 'undefined') return;
  let asked = false;
  let dialog: UpdateDialog | null = null;
  const render = () => {
    if (newer === null) return;
    if (riding()) {
      // Sortie lancée entre-temps (compagnon) : le message s'efface, il reviendra au menu.
      if (dialog) {
        dialog.close();
        dialog = null;
        asked = false;
      }
      return;
    }
    if (asked || updateDialogOpen()) return;
    asked = true;
    const fr = getLang() === 'fr';
    dialog = showUpdateDialog(
      {
        title: fr ? 'Nouvelle version disponible' : tx('New version available'),
        version: newer === APP_VERSION ? newer : `${APP_VERSION} → ${newer}`,
        sub: fr ? 'La page se recharge, rien à installer.' : tx('The page reloads, nothing to install.'),
        go: fr ? 'Mettre à jour' : tx('Update'),
        later: fr ? 'Plus tard' : tx('Later'),
      },
      {
        go: () => location.reload(),
        later: () => {
          dialog = null;
        },
      },
    );
  };
  const check = async () => {
    // L'application de bureau a son propre avis de mise à jour (ui/desktopUi.ts).
    if (inDesktop || APP_BUILD === 'dev' || newer !== null) return;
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
  setInterval(render, 2000);
  setTimeout(() => void check(), 30000);
  setInterval(() => void check(), CHECK_EVERY_MS);
}
