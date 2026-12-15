/**
 * Onglet « Historique » du menu : totaux, forme / fatigue / fraîcheur, temps par zone semaine par
 * semaine, records de puissance, historique des FTP, liste des sorties (filtres, ressenti,
 * suppression, export .fit, envoi sur Strava sans doublon) et sorties des amis. Données : historique local (rideHistory), synchronisé avec le
 * compte quand on est connecté.
 */
import { WORKOUT_LIBRARY, WORKOUT_TYPES, WORKOUT_TYPE_LABELS, type WorkoutType } from '@allezrobert/physics';
import type { RideKind, RideFeedback } from '@allezrobert/shared';
import { rideHistory } from '../data/history/instance.ts';
import { loadSeries, totals, weeklyZones, type LocalRide } from '../data/history/index.ts';
import { getLang, strings, tx } from '../i18n/index.ts';
import { apiBase } from './account.ts';
import { showPastRide } from './summary.ts';
import { accountRides, fetchAccountFit, sendToStravaIfAbsent, stravaLinkState, stravaPresence, type AccountRide } from './rideExports.ts';
import { renderStravaLink } from './stravaLink.ts';
import { inDesktop, saveExport } from '../platform/desktop.ts';
import { exportSaved } from './desktopUi.ts';
import { openExternal } from '../net/desktopAuth.ts';
import './blocks.css';
import { importRideFit } from './fitImport.ts';
import './historyPanel.css';

/** Textes du module (français, anglais). */
const S = strings(
  {
    dec: ',',
    locale: 'fr-FR',
    keptOnThisDevice: 'Gardé sur cet appareil. Connecte-toi pour le retrouver partout.',
    syncing: 'Synchronisation…',
    offlineWillSyncWhen: 'Hors ligne : envoi au retour du réseau.',
    syncFailed: 'Synchronisation impossible',
    synced: 'Synchronisé',
    syncedWithYourAccount: 'Synchronisé avec ton compte.',
    fitness: 'Forme',
    t42DayLoad: 'Charge sur 42 jours',
    fatigue: 'Fatigue',
    t7DayLoad: 'Charge sur 7 jours',
    form: 'Fraîcheur',
    fresh: 'Reposé',
    neutral: 'Normal',
    tired: 'Fatigué',
    veryTired: 'Très fatigué',
    select: 'Sélectionner',
    workoutType: 'Type de la séance',
    estimatedFromTimeIn: 'Estimé d’après le temps passé dans chaque zone',
    deleteThisRide: 'Supprimer cette sortie',
    delete: 'Supprimer',
    rides: 'Sorties',
    recordsAndFtp: 'Records et FTP',
    friends: 'Amis',
    rideKind: 'Nature de la sortie',
    all: 'Toutes',
    trainingType: 'Type d’entraînement',
    allTypes: 'Tous les types',
    deleteSelected: 'Supprimer la sélection ({n})',
    importFit: 'Importer un .fit',
    importing: 'Import…',
    importedRide: 'Sortie importée',
    importDone: 'Sortie remise dans l’historique',
    importLocal: 'Sortie remise sur cet appareil (compte injoignable)',
    importFailed: 'Fichier .fit illisible',
    selectAll: 'Tout sélectionner',
    distanceTimeAveragePower: 'Distance, durée, puissance moyenne',
    noRideForThese: 'Aucune sortie pour ces filtres.',
    fitnessAndFatigueOver: 'Forme et fatigue sur 90 jours',
    fitness42D: 'Forme (42 j)',
    fatigue7D: 'Fatigue (7 j)',
    timeInZoneOver: 'Temps par zone sur 12 semaines',
    powerRecords: 'Records de puissance',
    ftpHistory: 'Historique des FTP',
    friendsLatestRides: 'Dernières sorties des amis',
    syncNow: 'Synchroniser',
    noRidesYet: 'Aucune sortie pour l’instant',
    everyFinishedRideIs: 'Chaque sortie terminée s’ajoute ici.',
    odometer: 'Compteur',
    last7Days: '7 derniers jours',
    last28Days: '28 derniers jours',
    deleteTheseRidesFrom: 'Supprimer ces {n} sorties de l’historique (et du compte) ?',
    deleteThisRideFrom: 'Supprimer cette sortie de l’historique (et du compte) ?',
    timeInPowerZone: 'Temps par zone de puissance, par semaine',
    weekOf: 'Semaine du',
    rides1: '{n} sortie',
    ridesN: '{n} sorties',
    exportFit: 'Exporter .fit',
    exporting: 'Export…',
    exported: 'Fichier enregistré',
    downloaded: 'Fichier téléchargé',
    fitNotFound: 'Fichier introuvable',
    saveFailed: 'Enregistrement impossible',
    fitSignIn: 'Connecte-toi : le fichier .fit et l’envoi sur Strava viennent de ton compte.',
    fitNotSynced: 'Pas encore sur ton compte : le fichier .fit arrive à la prochaine synchronisation.',
    fitMissing: 'Sortie enregistrée sans son fichier .fit : rien à exporter.',
    sendStrava: 'Envoyer sur Strava',
    checkingStrava: 'Vérification sur Strava…',
    onStrava: 'Déjà sur Strava',
    sentStrava: 'Envoyée sur Strava',
    processingStrava: 'Strava la traite…',
    viewOnStrava: 'Voir sur Strava',
    stravaFailed: 'Envoi impossible',
    stravaUnreachable: 'Strava ne répond pas',
    tryAgain: 'Réessayer',
    linkStrava: 'Relier Strava',
    linkStravaTitle: 'Relier ton compte Strava',
    linkStravaWhy: 'Pour envoyer tes sorties sur Strava, relie d’abord ton compte. Ensuite, reviens ici et appuie sur « Envoyer sur Strava ».',
    close: 'Fermer',
  },
  {
    dec: '.',
    locale: 'en-GB',
    keptOnThisDevice: 'Kept on this device. Sign in to find it everywhere.',
    syncing: 'Syncing…',
    offlineWillSyncWhen: 'Offline: will sync when back online.',
    syncFailed: 'Sync failed',
    synced: 'Synced',
    syncedWithYourAccount: 'Synced with your account.',
    fitness: 'Fitness',
    t42DayLoad: '42-day load',
    fatigue: 'Fatigue',
    t7DayLoad: '7-day load',
    form: 'Form',
    fresh: 'Fresh',
    neutral: 'Neutral',
    tired: 'Tired',
    veryTired: 'Very tired',
    select: 'Select',
    workoutType: 'Workout type',
    estimatedFromTimeIn: 'Estimated from time in each zone',
    deleteThisRide: 'Delete this ride',
    delete: 'Delete',
    rides: 'Rides',
    recordsAndFtp: 'Records and FTP',
    friends: 'Friends',
    rideKind: 'Ride kind',
    all: 'All',
    trainingType: 'Training type',
    allTypes: 'All types',
    deleteSelected: 'Delete selected ({n})',
    importFit: 'Import a .fit',
    importing: 'Importing…',
    importedRide: 'Imported ride',
    importDone: 'Ride added back to your history',
    importLocal: 'Ride added back on this device (account unreachable)',
    importFailed: 'Unreadable .fit file',
    selectAll: 'Select all',
    distanceTimeAveragePower: 'Distance, time, average power',
    noRideForThese: 'No ride for these filters.',
    fitnessAndFatigueOver: 'Fitness and fatigue over 90 days',
    fitness42D: 'Fitness (42 d)',
    fatigue7D: 'Fatigue (7 d)',
    timeInZoneOver: 'Time in zone over 12 weeks',
    powerRecords: 'Power records',
    ftpHistory: 'FTP history',
    friendsLatestRides: 'Friends’ latest rides',
    syncNow: 'Sync now',
    noRidesYet: 'No rides yet',
    everyFinishedRideIs: 'Every finished ride is added here.',
    odometer: 'Odometer',
    last7Days: 'Last 7 days',
    last28Days: 'Last 28 days',
    deleteTheseRidesFrom: 'Delete these {n} rides from your history (and account)?',
    deleteThisRideFrom: 'Delete this ride from your history (and account)?',
    timeInPowerZone: 'Time in power zone per week',
    weekOf: 'Week of',
    rides1: '{n} ride',
    ridesN: '{n} rides',
    exportFit: 'Export .fit',
    exporting: 'Exporting…',
    exported: 'File saved',
    downloaded: 'File downloaded',
    fitNotFound: 'File not found',
    saveFailed: 'Could not save',
    fitSignIn: 'Sign in: the .fit file and Strava uploads come from your account.',
    fitNotSynced: 'Not on your account yet: the .fit file arrives with the next sync.',
    fitMissing: 'Ride saved without its .fit file: nothing to export.',
    sendStrava: 'Send to Strava',
    checkingStrava: 'Checking Strava…',
    onStrava: 'Already on Strava',
    sentStrava: 'Sent to Strava',
    processingStrava: 'Strava is processing it…',
    viewOnStrava: 'View on Strava',
    stravaFailed: 'Upload failed',
    stravaUnreachable: 'Strava is not answering',
    tryAgain: 'Try again',
    linkStrava: 'Link Strava',
    linkStravaTitle: 'Link your Strava account',
    linkStravaWhy: 'To send your rides to Strava, link your account first. Then come back here and press “Send to Strava”.',
    close: 'Close',
  },
);

const fr = () => getLang() === 'fr';
const nf = (v: number, d = 0) => v.toFixed(d).replace('.', S('dec'));
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Couleurs : forme et fatigue (validées sur fond sombre), zones Z1–Z7 comme le HUD. */
const C_CTL = '#3987e5';
const C_ATL = '#e66767';
const ZONE_HEX = ['#9aa5b1', '#3b82f6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7'];
const PAGE = 20;
/** Pastille du type d'entraînement : couleur de la zone qu'il travaille (comme le HUD). */
const TYPE_DOT: Record<WorkoutType, string> = { recovery: ZONE_HEX[0]!, endurance: ZONE_HEX[1]!, tempo: ZONE_HEX[2]!, sweetspot: ZONE_HEX[3]!, threshold: ZONE_HEX[3]!, vo2max: ZONE_HEX[4]!, anaerobic: ZONE_HEX[5]! };
const isType = (t: string | null | undefined): t is WorkoutType => !!t && (WORKOUT_TYPES as readonly string[]).includes(t);

const KIND_LABEL: Record<RideKind, [string, string]> = {
  free: ['Libre', 'Free ride'],
  workout: ['Séance', 'Workout'],
  race: ['Course', 'Race'],
  group: ['Groupe', 'Group'],
  ftp_test: ['Test FTP', 'FTP test'],
};
const FEEL: Record<RideFeedback, [string, string]> = { easy: ['facile', 'easy'], right: ['juste bien', 'just right'], hard: ['dur', 'hard'], failed: ['pas tenu', 'not finished'] };
const FTP_SOURCE: Record<string, [string, string]> = { manual: ['saisie', 'entered'], ramp: ['test rampe', 'ramp test'], '20min': ['test 20 min', '20 min test'], estimate: ['estimation', 'estimate'], import: ['reprise', 'imported'] };

function hm(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}

function durLabel(d: number): string {
  return d < 60 ? `${d} s` : d < 3600 ? `${d / 60} min` : `${d / 3600} h`;
}

const dateFmt = () => new Intl.DateTimeFormat(S('locale'), { day: 'numeric', month: 'short', year: 'numeric' });

/** Nom d'une séance de la bibliothèque, dans la langue du jeu. */
function workoutLabel(r: LocalRide): string | null {
  const lib = r.workoutId ? WORKOUT_LIBRARY.find((w) => w.id === r.workoutId) : undefined;
  return lib ? tx(lib.name[getLang()]) : (r.workoutName ?? null);
}

type HistoryView = 'rides' | 'form' | 'records' | 'friends';

/** État du bouton Strava d'une sortie, le temps d'une action (sinon : ce que dit le compte). */
type StravaUi = { k: 'busy' } | { k: 'on'; url?: string | undefined } | { k: 'sent'; url?: string | undefined } | { k: 'processing' } | { k: 'failed'; text: string };

/** Nom du fichier exporté, comme à la fin d'une sortie. */
const fitName = (r: LocalRide) => `allez-robert-${new Date(r.startedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.fit`;
const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

export class HistoryPanel {
  private kind: RideKind | '' = '';
  /** Filtre du type d'entraînement. */
  private ttype: WorkoutType | '' = '';
  private page = 0;
  private box: HTMLElement | null = null;
  private massKg = 75;
  /** Fil des amis déjà chargé (gardé entre deux rendus). */
  private feedHtml = '';
  private unsubscribe: (() => void) | null = null;
  /** Sorties cochées pour une suppression groupée. */
  private readonly selected = new Set<string>();
  /** Sous-onglet affiché (tout tient dans la fenêtre, sans faire défiler la page). */
  private view: HistoryView = 'rides';
  /** Sorties du compte (fichier FIT, état Strava), par identifiant serveur ; null : pas encore lues ou hors ligne. */
  private acct: Map<string, AccountRide> | null = null;
  private acctAt = 0;
  private acctLoading = false;
  /** Strava proposé et relié ; null : pas encore lu. */
  private link: { available: boolean; connected: boolean } | null = null;
  /** Actions en cours ou terminées, par sortie (clientId). */
  private readonly sx = new Map<string, StravaUi>();
  private readonly fitMsg = new Map<string, string>();
  /** Sorties de la page affichée et compte du rendu (pour redessiner une seule ligne). */
  private pageRides: LocalRide[] = [];
  private accountId: string | null = null;
  /** Import d'un .fit (sortie effacée) : connecté au compte, message du dernier import. */
  private loggedIn = false;
  private importMsg = '';

  /** Remplit `box` (rappelé à chaque rendu du menu). */
  mount(box: HTMLElement | null, opts: { massKg: number; loggedIn: boolean }): void {
    this.box = box;
    this.massKg = opts.massKg;
    this.loggedIn = opts.loggedIn;
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (!box) return;
    this.unsubscribe = rideHistory.subscribe(() => void this.render());
    if (!opts.loggedIn) {
      this.acct = null;
      this.link = null;
    }
    this.acctAt = 0;
    void this.render();
    if (opts.loggedIn) {
      void this.friends();
      void this.loadAccount();
    }
  }

  /** Lit les sorties du compte (FIT présent, état Strava) et la liaison Strava, puis redessine. */
  private async loadAccount(): Promise<void> {
    if (this.acctLoading) return;
    this.acctLoading = true;
    const [acct, link] = await Promise.all([accountRides(), stravaLinkState()]);
    this.acctLoading = false;
    this.acctAt = Date.now();
    if (acct) this.acct = acct;
    if (link) this.link = link;
    if (this.box) void this.render();
  }

  /** Bouton « Importer un .fit » (sortie effacée, fichier exporté plus tôt) ; message du dernier import à sa place. */
  private importHtml(): string {
    return `<label class="btn small hp-import" title="${S('importFit')}">${esc(this.importMsg || S('importFit'))}<input type="file" id="hp-import" accept=".fit" hidden /></label>`;
  }

  /** Boutons d'une sortie : export .fit et Strava (ou pourquoi ils ne sont pas proposés). */
  private actsHtml(r: LocalRide): string {
    const id = esc(r.clientId);
    const a = r.serverId ? this.acct?.get(r.serverId) : undefined;
    const hasFit = !!this.accountId && !!r.serverId && (a ? a.hasFit : !!r.hasFit);
    const fit = `<button type="button" class="ab-btn ab-chip hp-act" data-fit="${id}" ${hasFit && !this.fitMsg.has(r.clientId) ? '' : 'disabled'}>${esc(this.fitMsg.get(r.clientId) ?? S('exportFit'))}</button>`;
    if (!hasFit) {
      const why = !this.accountId ? S('fitSignIn') : !r.serverId ? S('fitNotSynced') : S('fitMissing');
      return `<div class="hp-acts" data-acts="${id}">${fit}<span class="hp-acts-note">${why}</span></div>`;
    }
    return `<div class="hp-acts" data-acts="${id}">${fit}${this.stravaHtml(r, a)}</div>`;
  }

  private stravaHtml(r: LocalRide, a: AccountRide | undefined): string {
    if (this.link && !this.link.available) return '';
    const id = esc(r.clientId);
    const st = this.sx.get(r.clientId);
    const state = (tone: string, text: string) => `<span class="ab-state is-${tone} hp-sxstate"><i></i>${text}</span>`;
    const view = (url: string | null | undefined) => (url && /^https:\/\/www\.strava\.com\//.test(url) ? `<a class="hp-sxview" href="${esc(url)}" target="_blank" rel="noopener" data-ext>${S('viewOnStrava')}</a>` : '');
    const btn = (attr: string, text: string, disabled = false) => `<button type="button" class="ab-btn ab-chip hp-act hp-sx" ${attr}="${id}" ${disabled ? 'disabled' : ''}>${text}</button>`;
    if (st?.k === 'busy') return btn('data-sxbusy', S('checkingStrava'), true);
    if (st?.k === 'on') return state('ok', S('onStrava')) + view(st.url);
    if (st?.k === 'sent') return state('ok', S('sentStrava')) + view(st.url);
    if (st?.k === 'processing') return state('info', S('processingStrava'));
    if (st?.k === 'failed') return state('bad', st.text) + btn('data-sx', S('tryAgain'));
    if (a?.stravaUrl) return state('ok', S('onStrava')) + view(a.stravaUrl);
    if (this.link && !this.link.connected) return btn('data-sxlink', S('linkStrava'));
    if (a?.stravaStatus === 'uploaded') return state('ok', S('onStrava')) + `<button type="button" class="hp-sxview" data-sxfind="${id}">${S('viewOnStrava')}</button>`;
    return btn('data-sx', S('sendStrava'));
  }

  /** Redessine les boutons d'une seule sortie (sans perdre la position de la liste). */
  private refreshActs(clientId: string): void {
    const r = this.pageRides.find((x) => x.clientId === clientId);
    const el = this.box?.querySelector<HTMLElement>(`[data-acts="${CSS.escape(clientId)}"]`);
    if (!r || !el) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = this.actsHtml(r);
    const next = tmp.firstElementChild as HTMLElement;
    el.replaceWith(next);
    this.bindActs(next);
  }

  private setSx(clientId: string, st: StravaUi | null): void {
    if (st) this.sx.set(clientId, st);
    else this.sx.delete(clientId);
    this.refreshActs(clientId);
  }

  private bindActs(root: ParentNode): void {
    const ride = (id: string | undefined) => this.pageRides.find((x) => x.clientId === id);
    root.querySelectorAll<HTMLElement>('[data-fit]').forEach((b) => b.addEventListener('click', () => void this.exportFit(ride(b.dataset.fit))));
    root.querySelectorAll<HTMLElement>('[data-sx]').forEach((b) => b.addEventListener('click', () => void this.sendStrava(ride(b.dataset.sx))));
    root.querySelectorAll<HTMLElement>('[data-sxfind]').forEach((b) => b.addEventListener('click', () => void this.findStrava(ride(b.dataset.sxfind))));
    root.querySelectorAll<HTMLElement>('[data-sxlink]').forEach((b) => b.addEventListener('click', () => this.openStravaLink()));
    // Application de bureau : le lien s'ouvre dans le navigateur du PC.
    root.querySelectorAll<HTMLAnchorElement>('a[data-ext]').forEach((a) =>
      a.addEventListener('click', (e) => {
        if (!inDesktop) return;
        e.preventDefault();
        void openExternal(a.href).catch(() => undefined);
      }),
    );
  }

  /** Fichier FIT gardé sur le compte : enregistré (appli PC : Documents\Allez Robert\Sorties) ou téléchargé. */
  private async exportFit(r: LocalRide | undefined): Promise<void> {
    if (!r?.serverId) return;
    const id = r.clientId;
    const flash = (msg: string) => {
      this.fitMsg.set(id, msg);
      this.refreshActs(id);
      setTimeout(() => {
        this.fitMsg.delete(id);
        this.refreshActs(id);
      }, 3500);
    };
    this.fitMsg.set(id, S('exporting'));
    this.refreshActs(id);
    const bytes = await fetchAccountFit(r.serverId);
    if (!bytes) return flash(S('fitNotFound'));
    try {
      const path = await saveExport('ride', fitName(r), bytes, 'application/vnd.ant.fit');
      if (path) exportSaved(path);
      flash(S(path || inDesktop ? 'exported' : 'downloaded'));
    } catch {
      flash(S('saveFailed'));
    }
  }

  /** Envoi sur Strava, sauf si la sortie y est déjà (le serveur vérifie avant d'envoyer). */
  private async sendStrava(r: LocalRide | undefined): Promise<void> {
    if (!r?.serverId) return;
    const id = r.clientId;
    const sid = r.serverId;
    this.setSx(id, { k: 'busy' });
    const res = await sendToStravaIfAbsent(sid);
    const a = this.acct?.get(sid);
    if (res.kind === 'not_linked') {
      this.link = { available: true, connected: false };
      this.setSx(id, null);
      this.openStravaLink();
      return;
    }
    if (res.kind === 'failed') return this.setSx(id, { k: 'failed', text: S('stravaFailed') });
    if (res.kind === 'duplicate') {
      if (res.presence.state === 'processing') return this.setSx(id, { k: 'processing' });
      if (a) Object.assign(a, { stravaStatus: 'uploaded', stravaUrl: res.presence.url ?? null });
      return this.setSx(id, { k: 'on', url: res.presence.url });
    }
    if (a) a.stravaStatus = 'uploaded';
    this.setSx(id, { k: 'sent' });
    // Strava traite le fichier en quelques secondes : on relit pour le lien (ou un doublon refusé après coup).
    for (let i = 0; i < 4; i++) {
      await sleep(5000);
      if (!this.box?.isConnected) return;
      const p = await stravaPresence(sid);
      if (p?.state === 'on_strava') {
        if (a) a.stravaUrl = p.url ?? null;
        return this.setSx(id, p.reason === 'same_time' ? { k: 'on', url: p.url } : { k: 'sent', url: p.url });
      }
      if (p?.state === 'absent') {
        if (a) a.stravaStatus = 'failed';
        return this.setSx(id, { k: 'failed', text: S('stravaFailed') });
      }
    }
  }

  /** Sortie notée « envoyée » sans lien connu : demande l'activité à Strava, puis l'ouvre. */
  private async findStrava(r: LocalRide | undefined): Promise<void> {
    if (!r?.serverId) return;
    const id = r.clientId;
    const a = this.acct?.get(r.serverId);
    this.setSx(id, { k: 'busy' });
    const p = await stravaPresence(r.serverId);
    if (p?.state === 'on_strava') {
      if (a) a.stravaUrl = p.url ?? null;
      this.setSx(id, { k: 'on', url: p.url });
      if (inDesktop && p.url) void openExternal(p.url).catch(() => undefined);
      return;
    }
    if (p?.state === 'processing') return this.setSx(id, { k: 'processing' });
    if (p?.state === 'absent') {
      // Strava a refusé l'envoi après coup : on propose de renvoyer.
      if (a) a.stravaStatus = 'failed';
      return this.setSx(id, null);
    }
    if (p?.state === 'not_linked') {
      this.link = { available: true, connected: false };
      return this.setSx(id, null);
    }
    this.setSx(id, { k: 'failed', text: S('stravaUnreachable') });
  }

  /** Compte Strava non relié : fenêtre avec la liaison des Réglages ; à la fermeture, l'état est relu. */
  private openStravaLink(): void {
    const layer = document.createElement('div');
    layer.className = 'hp-sxlayer';
    layer.innerHTML = `<div class="hp-sxdlg" role="dialog" aria-modal="true" aria-labelledby="hp-sxdlg-t"><h3 id="hp-sxdlg-t">${S('linkStravaTitle')}</h3><p>${S('linkStravaWhy')}</p><div class="ab-grid hp-sxdlg-link"></div><div class="hp-sxdlg-foot"><button type="button" class="ab-btn" data-close>${S('close')}</button></div></div>`;
    document.body.appendChild(layer);
    renderStravaLink(layer.querySelector('.hp-sxdlg-link'), true, 'tile');
    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      layer.remove();
      this.acctAt = 0;
      void this.loadAccount();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    document.addEventListener('keydown', onKey, true);
    layer.addEventListener('click', (e) => {
      if (e.target === layer || (e.target as HTMLElement).closest('[data-close]')) close();
    });
    layer.querySelector<HTMLElement>('[data-close]')?.focus();
  }

  private filter(): { kind?: RideKind; trainingType?: string } {
    return { ...(this.kind ? { kind: this.kind } : {}), ...(this.ttype ? { trainingType: this.ttype } : {}) };
  }

  private async render(): Promise<void> {
    const box = this.box;
    if (!box) return;
    const L = fr();
    const now = Date.now();
    const DAY = 86_400_000;
    const [all, page, count, ftp, records] = await Promise.all([
      rideHistory.rides({ from: now - 400 * DAY }),
      rideHistory.rides({ limit: PAGE, offset: this.page * PAGE, ...this.filter() }),
      rideHistory.countRides(this.filter()),
      rideHistory.ftpHistory(),
      rideHistory.powerRecords(),
    ]);
    if (this.box !== box) return;
    const allTime = await rideHistory.countRides();
    const lifetime = rideHistory.summary?.totals ?? totals(all);
    const week = totals(all.filter((r) => r.startedAt >= now - 7 * DAY));
    const month = totals(all.filter((r) => r.startedAt >= now - 28 * DAY));
    const load = loadSeries(all, 90, now);
    const today = load.at(-1);
    const st = rideHistory.status;
    const account = rideHistory.currentAccount;
    this.pageRides = page;
    this.accountId = account;
    // Sortie du compte encore inconnue (synchronisée depuis) : on relit la liste, au plus toutes les 20 s.
    if (account && Date.now() - this.acctAt > 20_000 && (!this.acct || page.some((r) => r.serverId && !this.acct!.has(r.serverId)))) void this.loadAccount();
    const syncLine = !account
      ? S('keptOnThisDevice')
      : st.state === 'syncing'
        ? S('syncing')
        : st.state === 'offline'
          ? S('offlineWillSyncWhen')
          : st.state === 'error'
            ? `${S('syncFailed')} (${esc(st.error ?? '')})`
            : st.at
              ? `${S('synced')} ${new Date(st.at).toLocaleTimeString(S('locale'), { hour: '2-digit', minute: '2-digit' })}`
              : S('syncedWithYourAccount');

    const tile = (label: string, t: ReturnType<typeof totals>) =>
      `<div class="ab-tile ab-plain hp-big"><span class="hp-big-l">${label}</span><div class="ab-val"><b>${nf(t.distanceM / 1000)}</b><small>km</small></div><span class="ab-detail">${S(t.rides > 1 ? 'ridesN' : 'rides1').replace('{n}', String(t.rides))} · ${hm(t.movingS)} · TSS ${Math.round(t.tss)}</span></div>`;
    const form = today
      ? `<div class="ab-tile ab-plain hp-big"><span class="hp-big-l">${S('fitness')} <i class="hp-dot" style="background:${C_CTL}"></i></span><div class="ab-val"><b>${Math.round(today.ctl)}</b></div><span class="ab-detail">${S('t42DayLoad')}</span></div>
         <div class="ab-tile ab-plain hp-big"><span class="hp-big-l">${S('fatigue')} <i class="hp-dot" style="background:${C_ATL}"></i></span><div class="ab-val"><b>${Math.round(today.atl)}</b></div><span class="ab-detail">${S('t7DayLoad')}</span></div>
         <div class="ab-tile ab-plain hp-big"><span class="hp-big-l">${S('form')}</span><div class="ab-val"><b>${today.tsb > 0 ? '+' : ''}${Math.round(today.tsb)}</b></div><span class="ab-detail">${today.tsb > 5 ? (S('fresh')) : today.tsb >= -10 ? (S('neutral')) : today.tsb >= -25 ? (S('tired')) : S('veryTired')}</span></div>`
      : '';

    const recMap = new Map(records.map(([d, w]) => [d, w]));
    const recRows = [5, 15, 60, 300, 1200, 3600]
      .filter((d) => recMap.has(d))
      .map((d) => `<tr><td>${durLabel(d)}</td><td class="num">${Math.round(recMap.get(d)!)} W</td><td class="num">${nf(recMap.get(d)! / this.massKg, 1)} W/kg</td></tr>`)
      .join('');
    const ftpRows = [...ftp]
      .reverse()
      .slice(0, 8)
      .map((f) => `<tr><td>${new Date(f.recordedAt).toLocaleDateString(S('locale'))}</td><td class="num">${f.ftpWatts} W</td><td class="muted">${tx(FTP_SOURCE[f.source]?.[L ? 0 : 1]) ?? f.source}</td></tr>`)
      .join('');

    const df = dateFmt();
    const rows = page
      .map((r) => {
        const wk = workoutLabel(r);
        const power = r.avgWatts ?? r.np;
        const extra = [`${Math.round(r.elevationM)} m D+`, r.tss !== null ? `TSS ${Math.round(r.tss)}` : '', r.intensity !== null ? `IF ${nf(r.intensity, 2)}` : '', r.feedback ? tx(FEEL[r.feedback][L ? 0 : 1]) : ''].filter(Boolean).join(' · ');
        return `<div data-ride="${esc(r.clientId)}" class="hp-ride${this.selected.has(r.clientId) ? ' sel' : ''}" role="button" tabindex="0">
          <input type="checkbox" class="hp-check" data-sel="${esc(r.clientId)}" ${this.selected.has(r.clientId) ? 'checked' : ''} aria-label="${S('select')}"/>
          <div class="hp-ride-main"><b>${esc(r.name)}</b>
            <span>${esc(df.format(r.startedAt))} · <span class="hp-kind hp-kind-${r.kind}">${tx(KIND_LABEL[r.kind]?.[L ? 0 : 1]) ?? r.kind}</span>${isType(r.trainingType) ? `<span class="hp-tt" title="${r.workoutId ? (S('workoutType')) : S('estimatedFromTimeIn')}"><i style="background:${TYPE_DOT[r.trainingType]}"></i>${tx(WORKOUT_TYPE_LABELS[r.trainingType][getLang()])}</span>` : ''}${wk ? ` · ${esc(wk)}` : ''}</span>
            <small>${esc(extra)}</small></div>
          <div class="hp-ride-vals"><span><b>${nf(r.distanceM / 1000, 1)}</b> km</span><span><b>${hm(r.movingS)}</b></span><span><b>${power ? Math.round(power) : '—'}</b> W</span></div>
          <button class="hp-del" data-del="${esc(r.clientId)}" title="${S('deleteThisRide')}">${S('delete')}</button>
          ${this.actsHtml(r)}
        </div>`;
      })
      .join('');
    const pages = Math.max(1, Math.ceil(count / PAGE));
    const kinds: Array<RideKind | ''> = ['', 'free', 'workout', 'group', 'race', 'ftp_test'];

    const views: Array<[HistoryView, string]> = [
      ['rides', `${S('rides')} <small>${allTime}</small>`],
      ['form', S('fitness')],
      ['records', S('recordsAndFtp')],
      ...(this.feedHtml ? ([['friends', S('friends')]] as Array<[HistoryView, string]>) : []),
    ];
    if (!views.some(([v]) => v === this.view)) this.view = 'rides';
    const body: Record<HistoryView, () => string> = {
      rides: () => `<section class="hp-card hp-rides"><header class="hp-rides-head">
        <div class="hp-filters"><div class="hp-chips" role="group" aria-label="${S('rideKind')}">${kinds.map((k) => `<button class="hp-chip${k === this.kind ? ' on' : ''}" data-kind="${k}">${k ? tx(KIND_LABEL[k][L ? 0 : 1]) : S('all')}</button>`).join('')}</div>
        <div class="hp-chips" role="group" aria-label="${S('trainingType')}">${(['', ...WORKOUT_TYPES] as Array<WorkoutType | ''>).map((t) => `<button class="hp-chip${t === this.ttype ? ' on' : ''}" data-ttype="${t}">${t ? `<i class="hp-chip-dot" style="background:${TYPE_DOT[t]}"></i>${tx(WORKOUT_TYPE_LABELS[t][getLang()])}` : S('allTypes')}</button>`).join('')}</div></div>
        <div class="hp-rides-side">${this.importHtml()}<span class="hp-count">${S(count > 1 ? 'ridesN' : 'rides1').replace('{n}', String(count))}</span>${this.selected.size ? `<button class="btn small hp-delsel" id="hp-delsel">${S('deleteSelected').replace('{n}', String(this.selected.size))}</button>` : ''}</div></header>
        <div class="hp-listhead"><label><input type="checkbox" class="hp-check" data-selall ${page.length && page.every((r) => this.selected.has(r.clientId)) ? 'checked' : ''}/> ${S('selectAll')}</label><span>${S('distanceTimeAveragePower')}</span></div>
        <div class="hp-scroll"><div class="hp-list">${rows || `<p class="hp-muted">${S('noRideForThese')}</p>`}</div></div>
        ${pages > 1 ? `<div class="hp-pager"><button class="btn small" data-page="-1" ${this.page === 0 ? 'disabled' : ''}>‹</button><span>${this.page + 1} / ${pages}</span><button class="btn small" data-page="1" ${this.page + 1 >= pages ? 'disabled' : ''}>›</button></div>` : ''}
      </section>`,
      form: () => `<div class="ab-grid hp-bigs">${form}</div>
      <div class="hp-grid hp-grid-2">
        <section class="hp-card"><h3>${S('fitnessAndFatigueOver')}</h3>
          <div class="hp-legend"><span><i style="background:${C_CTL}"></i>${S('fitness42D')}</span><span><i style="background:${C_ATL}"></i>${S('fatigue7D')}</span></div>
          <div class="hp-chart" id="hp-load"></div></section>
        <section class="hp-card"><h3>${S('timeInZoneOver')}</h3>
          <div class="hp-legend">${ZONE_HEX.map((c, i) => `<span><i style="background:${c}"></i>Z${i + 1}</span>`).join('')}</div>
          <div class="hp-chart" id="hp-zones"></div></section>
      </div>`,
      records: () => `<div class="hp-grid hp-grid-2">
        <section class="hp-card"><h3>${S('powerRecords')}</h3>${recRows ? `<table class="hp-table">${recRows}</table>` : `<p class="hp-muted">—</p>`}</section>
        <section class="hp-card"><h3>${S('ftpHistory')}</h3>${ftpRows ? `<table class="hp-table">${ftpRows}</table>` : `<p class="hp-muted">—</p>`}</section>
      </div>`,
      friends: () => `<section class="hp-card"><h3>${S('friendsLatestRides')}</h3><div class="hp-feed">${this.feedHtml}</div></section>`,
    };

    box.innerHTML =
      allTime === 0
        ? `<div class="hp-bar"><p class="hp-sync">${syncLine}</p>${account ? `<button class="btn small" id="hp-sync">${S('syncNow')}</button>` : ''}</div>
      <div class="ab-tile ab-plain hp-empty"><b>${S('noRidesYet')}</b><p>${S('everyFinishedRideIs')}</p><p>${this.importHtml()}</p></div>`
        : `<div class="ab-grid hp-bigs">
        <div class="ab-tile ab-plain hp-big is-on"><span class="hp-big-l">${S('odometer')}</span><div class="ab-val"><b>${Math.round(lifetime.distanceM / 1000).toLocaleString(S('locale'))}</b><small>km</small></div><span class="ab-detail">${S(lifetime.rides > 1 ? 'ridesN' : 'rides1').replace('{n}', String(lifetime.rides))} · ${hm(lifetime.movingS)} · ${nf(lifetime.elevationM)} m D+</span></div>
        ${tile(S('last7Days'), week)}${tile(S('last28Days'), month)}
      </div>
      <div class="hp-bar"><p class="hp-sync">${syncLine}</p>${account ? `<button class="ab-btn ab-chip" id="hp-sync">${S('syncNow')}</button>` : ''}</div>
      <nav class="hp-tabs" role="tablist">${views.map(([v, label]) => `<button role="tab" class="hp-tab${v === this.view ? ' on' : ''}" aria-selected="${v === this.view}" data-view="${v}">${label}</button>`).join('')}</nav>
      <div class="hp-view hp-view-${this.view}" role="tabpanel">${body[this.view]()}</div>`;

    box.querySelectorAll<HTMLElement>('[data-view]').forEach((b) =>
      b.addEventListener('click', () => {
        this.view = b.dataset.view as HistoryView;
        void this.render();
      }),
    );
    this.loadChart(box.querySelector('#hp-load'), load);
    this.zonesChart(box.querySelector('#hp-zones'), weeklyZones(all, 12, now));
    box.querySelector('#hp-sync')?.addEventListener('click', () => void rideHistory.sync());
    box.querySelectorAll<HTMLElement>('[data-kind]').forEach((b) =>
      b.addEventListener('click', () => {
        this.kind = (b.dataset.kind ?? '') as RideKind | '';
        this.page = 0;
        void this.render();
      }),
    );
    box.querySelectorAll<HTMLElement>('[data-ttype]').forEach((b) =>
      b.addEventListener('click', () => {
        this.ttype = (b.dataset.ttype ?? '') as WorkoutType | '';
        this.page = 0;
        void this.render();
      }),
    );
    box.querySelectorAll<HTMLElement>('[data-page]').forEach((b) =>
      b.addEventListener('click', () => {
        this.page = Math.max(0, this.page + Number(b.dataset.page));
        void this.render();
      }),
    );
    // Clic sur une sortie : sa page de stats (pas sur la case à cocher ni sur « Supprimer »).
    box.querySelectorAll<HTMLElement>('.hp-ride[data-ride]').forEach((tr) => {
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target === tr) tr.click();
      });
      tr.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('input, button, a, .hp-acts')) return;
        const ride = page.find((x) => x.clientId === tr.dataset.ride);
        if (!ride) return;
        const layer = document.createElement('div');
        document.body.appendChild(layer);
        const close = () => {
          document.removeEventListener('keydown', onKey, true);
          layer.remove();
        };
        const onKey = (ev: KeyboardEvent) => {
          if (ev.key !== 'Escape') return;
          ev.stopPropagation();
          close();
        };
        document.addEventListener('keydown', onKey, true);
        showPastRide(layer, ride, { massKg: this.massKg, ftp: ftp.at(-1)?.ftpWatts ?? 200, onClose: close });
      });
    });
    const remove = async (ids: string[]) => {
      const msg = ids.length > 1 ? (S('deleteTheseRidesFrom').replace('{n}', String(ids.length))) : S('deleteThisRideFrom');
      if (!confirm(msg)) return;
      for (const id of ids) {
        this.selected.delete(id);
        await rideHistory.deleteRide(id);
      }
    };
    this.bindActs(box);
    // Sortie effacée : remise dans l'historique depuis son .fit (et sur le compte, sans Strava).
    box.querySelector<HTMLInputElement>('#hp-import')?.addEventListener('change', async (e) => {
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      this.importMsg = S('importing');
      void this.render();
      try {
        const r = await importRideFit(file, { name: S('importedRide'), ftpWatts: ftp.at(-1)?.ftpWatts ?? 200, loggedIn: this.loggedIn });
        this.importMsg = S(r.onAccount || !this.loggedIn ? 'importDone' : 'importLocal');
      } catch {
        this.importMsg = S('importFailed');
      }
      void this.render();
      setTimeout(() => {
        this.importMsg = '';
        void this.render();
      }, 6000);
    });
    box.querySelectorAll<HTMLElement>('[data-del]').forEach((b) => b.addEventListener('click', () => void remove([b.dataset.del as string])));
    box.querySelector('#hp-delsel')?.addEventListener('click', () => void remove([...this.selected]));
    box.querySelectorAll<HTMLInputElement>('[data-sel]').forEach((c) =>
      c.addEventListener('change', () => {
        if (c.checked) this.selected.add(c.dataset.sel as string);
        else this.selected.delete(c.dataset.sel as string);
        void this.render();
      }),
    );
    box.querySelector<HTMLInputElement>('[data-selall]')?.addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      for (const r of page) {
        if (on) this.selected.add(r.clientId);
        else this.selected.delete(r.clientId);
      }
      void this.render();
    });
  }

  /** Forme et fatigue : deux courbes sur le même axe (TSS par jour), réticule et info-bulle. */
  private loadChart(el: HTMLElement | null, load: ReturnType<typeof loadSeries>): void {
    if (!el || load.length < 2) return;
    const W = 640;
    const H = 170;
    const P = { l: 34, r: 10, t: 8, b: 20 };
    const max = Math.max(10, ...load.map((d) => Math.max(d.ctl, d.atl))) * 1.1;
    const x = (i: number) => P.l + (i / (load.length - 1)) * (W - P.l - P.r);
    const y = (v: number) => P.t + (1 - v / max) * (H - P.t - P.b);
    const line = (k: 'ctl' | 'atl') => load.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`).join('');
    const ticks = [0, Math.round(max / 2), Math.round(max * 0.95)];
    const months = load.map((d, i) => [d, i] as const).filter(([d]) => d.date.endsWith('-01'));
    const df = new Intl.DateTimeFormat(S('locale'), { month: 'short' });
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${S('fitnessAndFatigueOver')}">
      ${ticks.map((t) => `<line class="hp-grid-l" x1="${P.l}" x2="${W - P.r}" y1="${y(t)}" y2="${y(t)}"/><text class="hp-axis" x="${P.l - 6}" y="${y(t) + 3}" text-anchor="end">${t}</text>`).join('')}
      ${months.map(([d, i]) => `<text class="hp-axis" x="${x(i)}" y="${H - 5}" text-anchor="middle">${df.format(new Date(`${d.date}T12:00:00Z`))}</text>`).join('')}
      <path d="${line('atl')}" fill="none" stroke="${C_ATL}" stroke-width="2" stroke-linejoin="round"/>
      <path d="${line('ctl')}" fill="none" stroke="${C_CTL}" stroke-width="2" stroke-linejoin="round"/>
      <line class="hp-cross" x1="0" x2="0" y1="${P.t}" y2="${H - P.b}" visibility="hidden"/>
      <rect x="${P.l}" y="${P.t}" width="${W - P.l - P.r}" height="${H - P.t - P.b}" fill="transparent"/>
    </svg><div class="hp-tip" hidden></div>`;
    const svg = el.querySelector('svg') as SVGSVGElement;
    const tip = el.querySelector('.hp-tip') as HTMLElement;
    const cross = el.querySelector('.hp-cross') as SVGLineElement;
    const dfl = new Intl.DateTimeFormat(S('locale'), { day: 'numeric', month: 'short' });
    svg.addEventListener('pointermove', (e) => {
      const rect = svg.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * W;
      const i = Math.round(((px - P.l) / (W - P.l - P.r)) * (load.length - 1));
      const d = load[Math.min(load.length - 1, Math.max(0, i))];
      if (!d) return;
      cross.setAttribute('x1', String(x(load.indexOf(d))));
      cross.setAttribute('x2', String(x(load.indexOf(d))));
      cross.setAttribute('visibility', 'visible');
      tip.hidden = false;
      tip.innerHTML = `<b>${dfl.format(new Date(`${d.date}T12:00:00Z`))}</b><span><i style="background:${C_CTL}"></i>${S('fitness')} ${Math.round(d.ctl)}</span><span><i style="background:${C_ATL}"></i>${S('fatigue')} ${Math.round(d.atl)}</span><span>${S('form')} ${d.tsb > 0 ? '+' : ''}${Math.round(d.tsb)}</span><span>TSS ${Math.round(d.tss)}</span>`;
      const left = ((x(load.indexOf(d)) / W) * rect.width);
      tip.style.left = `${Math.min(rect.width - 150, Math.max(0, left + 10))}px`;
    });
    svg.addEventListener('pointerleave', () => {
      tip.hidden = true;
      cross.setAttribute('visibility', 'hidden');
    });
  }

  /** Temps par zone : barres empilées par semaine (heures), info-bulle par barre. */
  private zonesChart(el: HTMLElement | null, weeks: ReturnType<typeof weeklyZones>): void {
    if (!el) return;
    const W = 640;
    const H = 170;
    const P = { l: 34, r: 10, t: 8, b: 20 };
    const hours = weeks.map((w) => w.zonesS.reduce((a, b) => a + b, 0) / 3600);
    const max = Math.max(1, ...hours) * 1.1;
    const slot = (W - P.l - P.r) / weeks.length;
    const bw = Math.min(34, slot - 6);
    const y = (h: number) => P.t + (1 - h / max) * (H - P.t - P.b);
    const df = new Intl.DateTimeFormat(S('locale'), { day: 'numeric', month: 'short' });
    const bars = weeks
      .map((w, i) => {
        let acc = 0;
        const x0 = P.l + i * slot + (slot - bw) / 2;
        const segs = w.zonesS
          .map((s, z) => {
            if (s <= 0) return '';
            const h0 = acc / 3600;
            acc += s;
            const h1 = acc / 3600;
            // 2 px d'espace entre segments (couleur du fond).
            return `<rect x="${x0.toFixed(1)}" y="${y(h1).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, y(h0) - y(h1) - 2).toFixed(1)}" fill="${ZONE_HEX[z]}" rx="${z === w.zonesS.findLastIndex((v) => v > 0) ? 3 : 0}"/>`;
          })
          .join('');
        return `<g data-week="${i}">${segs}<rect x="${P.l + i * slot}" y="${P.t}" width="${slot}" height="${H - P.t - P.b}" fill="transparent"/></g>
          ${i % 2 === 0 ? `<text class="hp-axis" x="${x0 + bw / 2}" y="${H - 5}" text-anchor="middle">${df.format(new Date(`${w.week}T12:00:00Z`))}</text>` : ''}`;
      })
      .join('');
    const ticks = [0, max / 2, max * 0.95];
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${S('timeInPowerZone')}">
      ${ticks.map((t) => `<line class="hp-grid-l" x1="${P.l}" x2="${W - P.r}" y1="${y(t)}" y2="${y(t)}"/><text class="hp-axis" x="${P.l - 6}" y="${y(t) + 3}" text-anchor="end">${nf(t, t < 3 ? 1 : 0)} h</text>`).join('')}
      ${bars}</svg><div class="hp-tip" hidden></div>`;
    const tip = el.querySelector('.hp-tip') as HTMLElement;
    const svg = el.querySelector('svg') as SVGSVGElement;
    el.querySelectorAll<SVGGElement>('[data-week]').forEach((g) => {
      g.addEventListener('pointerenter', () => {
        const w = weeks[Number(g.dataset.week)]!;
        const total = w.zonesS.reduce((a, b) => a + b, 0);
        tip.hidden = false;
        tip.innerHTML = `<b>${S('weekOf')} ${df.format(new Date(`${w.week}T12:00:00Z`))} · ${hm(total)}</b>${w.zonesS
          .map((s, z) => (s > 0 ? `<span><i style="background:${ZONE_HEX[z]}"></i>Z${z + 1} ${hm(s)}</span>` : ''))
          .join('')}`;
        const rect = svg.getBoundingClientRect();
        const left = ((P.l + (Number(g.dataset.week) + 1) * slot) / W) * rect.width;
        tip.style.left = `${Math.min(rect.width - 160, left + 6)}px`;
      });
      g.addEventListener('pointerleave', () => (tip.hidden = true));
    });
  }

  /** Dernières sorties des amis (compte requis). */
  private async friends(): Promise<void> {
    try {
      const r = await fetch(`${apiBase()}/history/friends`, { credentials: 'include' });
      if (!r.ok) return;
      const feed = (await r.json()) as Array<{ name: string; startedAt: number; distanceM: number; movingS: number; elevationM: number; kind: RideKind; workoutName: string | null }>;
      if (feed.length === 0) return;
      const df = new Intl.DateTimeFormat(S('locale'), { day: 'numeric', month: 'short' });
      this.feedHtml = feed
        .slice(0, 10)
        .map((f) => `<div class="hp-feed-row"><b>${esc(f.name)}</b><span>${df.format(f.startedAt)} · ${nf(f.distanceM / 1000, 1)} km · ${hm(f.movingS)}${f.workoutName ? ` · ${esc(f.workoutName)}` : ''}</span></div>`)
        .join('');
      void this.render();
    } catch {
      // Hors ligne : pas de fil des amis.
    }
  }
}
