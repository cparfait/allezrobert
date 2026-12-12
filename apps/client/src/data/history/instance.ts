/**
 * Historique du jeu : SQLite dans l'appli de bureau, stockage du navigateur ailleurs ; API du
 * serveur pour la synchronisation (cookie de session, ou jeton dans l'appli de bureau).
 */
import { inDesktop, invoke } from '../../platform/desktop.ts';
import { apiBase } from '../../ui/account.ts';
import { BrowserHistoryStore, HistoryService, SqliteHistoryStore, tauriSqlDriver } from './index.ts';
import type { KeyValue } from './browserStore.ts';

/** localStorage, ou une mémoire vide là où il n'existe pas (Node 22 de la CI, qui importe ce module via les tests). */
function browserKv(): KeyValue {
  if (typeof localStorage !== 'undefined') return localStorage;
  const mem = new Map<string, string>();
  return { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) };
}

export const rideHistory = new HistoryService(inDesktop ? new SqliteHistoryStore(tauriSqlDriver(invoke)) : new BrowserHistoryStore(browserKv()), (path, init) =>
  fetch(`${apiBase()}${path}`, { credentials: 'include', ...init }),
);
