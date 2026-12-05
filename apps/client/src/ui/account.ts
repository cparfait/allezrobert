import { STRAVA_BUTTON } from './stravaLink.ts';
import type { AvatarLook } from '@allezrobert/shared';
import { serverEndpoint } from '../game/multiplayer.ts';
import './blocks.css';
import './account.css';
import { getLang, strings } from '../i18n/index.ts';
import { saveSettings, type Settings } from './settings.ts';
import { inDesktopApp, setDesktopSession, startDesktopLogin } from '../net/desktopAuth.ts';
import { applyServerAtelier, equippedForServer } from './garage.ts';
import { bootDone } from './splash.ts';

/** Base de l'API du serveur (même hôte que les salles Colyseus). */
export function apiBase(): string {
  return `${serverEndpoint().replace(/\/colyseus$/, '')}/api`;
}

export interface Me {
  id: string;
  profile: { displayName: string; weightKg?: number; heightCm?: number; ftpWatts?: number; consentHr?: boolean; skipStrava?: boolean };
  progression: { level: number; xp: number };
  /** Atelier du compte : solde, pièces possédées, événements, série, ensembles complets. */
  atelier?: { credits: number; owned: string[]; events: string[]; streak: { last: string; days: number }; kits: string[] };
}

interface Providers {
  google: boolean;
  discord: boolean;
  /** Absent sur un serveur plus ancien que la connexion avec Strava. */
  strava?: boolean;
  email: boolean;
  dev: boolean;
}

const api = (path: string, init?: RequestInit) => fetch(`${apiBase()}${path}`, { credentials: 'include', ...init });

/** Compte connecté (cookie de session), ou null : hors ligne ou non connecté. */
export async function fetchMe(): Promise<Me | null> {
  try {
    const r = await api('/me');
    return r.ok ? ((await r.json()) as Me) : null;
  } catch {
    return null;
  }
}

async function fetchProviders(): Promise<Providers | null> {
  try {
    const r = await api('/auth/providers');
    return r.ok ? ((await r.json()) as Providers) : null;
  } catch {
    return null;
  }
}

export async function logout(): Promise<void> {
  await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
  setDesktopSession(null);
}

/** Recopie le profil du compte dans les réglages locaux (poids, taille, FTP, nom). */
export function applyProfile(me: Me, s: Settings): void {
  const p = me.profile;
  s.name = p.displayName || s.name;
  if (p.weightKg) s.massKg = p.weightKg;
  if (p.heightCm) s.heightCm = p.heightCm;
  if (p.ftpWatts) s.ftpWatts = p.ftpWatts;
  if (p.skipStrava !== undefined) s.skipStrava = p.skipStrava;
  saveSettings(s);
  // Atelier : le compte fait foi (crédits et pièces validés par le serveur).
  if (me.atelier) applyServerAtelier(me.atelier, s);
}

/** Achat sur le compte (prix, niveau et solde vérifiés par le serveur). */
export async function buyOnServer(id: string): Promise<{ ok: boolean; credits?: number; owned?: string[]; error?: string; missing?: number }> {
  try {
    const r = await api('/shop/buy', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) });
    const body = (await r.json()) as { ok?: boolean; credits?: number; owned?: string[]; error?: string; missing?: number };
    return { ...body, ok: r.ok && !!body.ok };
  } catch {
    return { ok: false, error: 'network' };
  }
}

/**
 * Envoie le profil local vers le compte (après modification dans le menu, et avant d'entrer dans une
 * salle) ; renvoie true si le compte l'a enregistré.
 */
export async function pushProfile(s: Settings, level?: number): Promise<boolean> {
  // Équipement (pièces de l'atelier possédées, cosmétiques débloqués au niveau du compte) : le serveur
  // s'en sert pour le vélo roulé en salle.
  const equipped = level !== undefined ? { equipped: equippedForServer(level) } : {};
  const put = (avatar: AvatarLook, extra: object) =>
    api('/me/profile', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: s.name, weightKg: s.massKg, heightCm: s.heightCm, ftpWatts: Math.round(s.ftpWatts), avatar, skipStrava: s.skipStrava, locale: s.lang, ...extra }),
    }).catch(() => null);
  let r = await put(s.look, equipped);
  // Pièce ou modèle de vélo refusé par le compte : le reste de l'apparence (couleurs, tenue) est
  // enregistré quand même, sinon les autres coureurs verraient l'ancien avatar.
  if (r?.status === 400) {
    const { bikeModel: _model, tune: _tune, ...look } = s.look;
    r = await put(look, {});
  }
  return !!r?.ok;
}

const S = strings(
  {
    tagline: 'Roule avec tes amis et retrouve tes sorties sur tes appareils.',
    solo: 'Rouler en solo',
    localProgress: 'Tes sorties et ta progression restent sur cet appareil.',
    signIn: 'Se connecter',
    google: 'Continuer avec Google',
    discord: 'Continuer avec Discord',
    strava: 'Se connecter avec Strava',
    emailPlaceholder: 'adresse e-mail',
    emailLabel: 'Adresse e-mail pour recevoir un lien de connexion',
    getLink: 'Recevoir un lien',
    devSignIn: 'Connexion locale (dev)',
    devName: 'Nom du coureur (connexion locale)',
    unreachable: 'La connexion est momentanément indisponible.',
    skip: 'Continuer sans compte',
    finishInBrowser: 'Termine la connexion dans ton navigateur, puis reviens ici…',
    invalidEmail: 'Adresse e-mail invalide : vérifie-la avant de recevoir le lien.',
    linkSent: 'Lien envoyé : ouvre ton e-mail sur cet ordinateur.',
    linkFailed: 'Envoi impossible pour le moment.',
    ready: 'Le jeu est prêt.',
  },
  {
    tagline: 'Ride with friends and find your rides across devices.',
    solo: 'Ride solo',
    localProgress: 'Your rides and progress stay on this device.',
    signIn: 'Sign in',
    google: 'Continue with Google',
    discord: 'Continue with Discord',
    strava: 'Sign in with Strava',
    emailPlaceholder: 'email address',
    emailLabel: 'Email address to receive a sign-in link',
    getLink: 'Get a link',
    devSignIn: 'Local sign-in (dev)',
    devName: 'Rider name (local sign-in)',
    unreachable: 'Sign-in is temporarily unavailable.',
    skip: 'Continue without account',
    finishInBrowser: 'Finish signing in in your browser, then come back here…',
    invalidEmail: 'Invalid email address: check it before getting the link.',
    linkSent: 'Link sent: open your email on this computer.',
    linkFailed: 'Could not send the link right now.',
    ready: 'The game is ready.',
  },
);

function esc(t: string): string {
  return t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/**
 * Écran de connexion : Google, Discord, lien magique par e-mail, connexion de développement
 * (serveur local uniquement), ou « sans compte » pour rouler seul.
 */
export async function showLogin(root: HTMLElement, s: Settings, done: (me: Me | null) => void): Promise<void> {
  const prov = await fetchProviders();
  // Retour sur la page du jeu (/jouer en production : la racine est le site de présentation).
  const back = encodeURIComponent(location.pathname);
  const GOOGLE_G = '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  const DISCORD_LOGO = '<svg viewBox="0 0 127.14 96.36" width="22" height="17" fill="#fff" aria-hidden="true"><path d="M107.7 8.07A105.15 105.15 0 0 0 81.47 0a72.06 72.06 0 0 0-3.36 6.83 97.68 97.68 0 0 0-29.11 0A72.37 72.37 0 0 0 45.64 0 105.89 105.89 0 0 0 19.39 8.09C2.79 32.65-1.71 56.6.54 80.21a105.73 105.73 0 0 0 32.17 16.15 77.7 77.7 0 0 0 6.89-11.11 68.42 68.42 0 0 1-10.85-5.18c.91-.66 1.8-1.34 2.66-2a75.57 75.57 0 0 0 64.32 0c.87.71 1.76 1.39 2.66 2a68.68 68.68 0 0 1-10.87 5.19 77 77 0 0 0 6.89 11.1 105.25 105.25 0 0 0 32.19-16.14c2.64-27.38-4.51-51.11-18.9-72.15zM42.45 65.69C36.18 65.69 31 60 31 53s5-12.74 11.43-12.74S54 46 53.89 53s-5.05 12.69-11.44 12.69zm42.24 0C78.41 65.69 73.25 60 73.25 53s5-12.74 11.44-12.74S96.23 46 96.12 53s-5.04 12.69-11.43 12.69z"/></svg>';
  // Strava : bouton officiel « Connect with Strava » (image de Strava, non modifiée), comme pour la liaison du compte.
  const stravaBtn = prov?.strava ? `<button type="button" class="strava-connect lg-strava" id="l-strava" aria-label="${S('strava')}"><img src="${STRAVA_BUTTON}" alt="Connect with Strava" width="237" height="48" /></button>` : '';
  // Boutons des fournisseurs : aux couleurs de Google et de Discord (chartes des marques), forme des blocs.
  const btn = (id: string, label: string, cls: string, icon: string, on: boolean) => (on ? `<button type="button" class="ab-btn lg-prov ${cls}" id="${id}">${icon}${label}</button>` : '');
  const providers = btn('l-google', S('google'), 'lg-google', GOOGLE_G, !!prov?.google)
    + btn('l-discord', S('discord'), 'lg-discord', DISCORD_LOGO, !!prov?.discord) + stravaBtn;
  const canSignIn = prov && (providers || prov.email || prov.dev);
  root.innerHTML = `<div class="menu lg-page"><main class="card lg-card">
    <header class="lg-head"><span class="lg-robert" aria-hidden="true"></span>
    <div><h1 class="lg-title">Allez <em>Robert</em> !</h1>${canSignIn ? `<p>${S('tagline')}</p>` : ''}</div></header>
    ${
      canSignIn && prov
        ? `<section class="lg-signin" aria-label="${S('signIn')}">
      ${providers ? `<div class="lg-provs">${providers}</div>` : ''}
      ${
        prov.email
          ? `<form id="l-magic" class="lg-form"><input id="l-email" type="email" required placeholder="${S('emailPlaceholder')}" aria-label="${S('emailLabel')}" class="lg-input"/><button class="ab-btn" type="submit">${S('getLink')}</button></form><div id="l-msg" class="lg-msg" role="status"></div>`
          : ''
      }
      ${prov.dev ? `<form id="l-dev" class="lg-form"><input id="l-devname" value="${esc(s.name)}" aria-label="${S('devName')}" class="lg-input"/><button class="ab-btn" type="submit">${S('devSignIn')}</button></form>` : ''}
      </section>`
        : `<p class="lg-offline" role="status">${S('unreachable')}</p>`
    }
    <section class="lg-solo"><div><h2>${S('solo')}</h2><p>${S('localProgress')}</p></div>
    <button type="button" class="ab-btn${canSignIn ? ' lg-secondary' : ' ab-go'}" id="l-skip">${S('skip')}</button></section>
    <p id="l-wait" class="lg-msg" role="status"></p>
  </main></div>`;
  const $ = (id: string) => root.querySelector(`#${id}`) as HTMLElement | null;
  // Application Windows : la connexion se fait dans le navigateur du PC, puis on récupère la session.
  const desktop = inDesktopApp ? startDesktopLogin(apiBase()) : null;
  let waiting: AbortController | undefined;
  const waitDesktop = async (): Promise<void> => {
    if (!desktop) return;
    waiting?.abort();
    waiting = new AbortController();
    const wait = $('l-wait');
    if (wait) wait.textContent = S('finishInBrowser');
    if (!(await desktop.wait(waiting.signal))) return;
    const me = await fetchMe();
    if (me) applyProfile(me, s);
    done(me);
  };
  const oauth = (provider: 'google' | 'discord' | 'strava') => {
    if (!desktop) return void (location.href = `${apiBase()}/auth/${provider}/start?redirect=${back}`);
    void desktop.open(`${apiBase()}/auth/${provider}/start?redirect=${encodeURIComponent(desktop.redirect)}`).then(waitDesktop);
  };
  $('l-google')?.addEventListener('click', () => oauth('google'));
  $('l-discord')?.addEventListener('click', () => oauth('discord'));
  $('l-strava')?.addEventListener('click', () => oauth('strava'));
  $('l-magic')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = ($('l-email') as HTMLInputElement).value.trim();
    // Adresse vérifiée avant l'envoi : une seule arobase, un domaine avec un point, sans espace.
    const msg0 = $('l-msg');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      if (msg0) msg0.textContent = S('invalidEmail');
      return;
    }
    const r = await api('/auth/magic', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, redirect: desktop ? desktop.redirect : location.pathname, locale: getLang() }) }).catch(() => null);
    const msg = $('l-msg');
    if (msg) msg.textContent = r && r.ok ? S('linkSent') : S('linkFailed');
    if (r && r.ok) void waitDesktop();
  });
  $('l-dev')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = ($('l-devname') as HTMLInputElement).value.trim() || 'Robert';
    await api('/auth/dev', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }).catch(() => null);
    const me = await fetchMe();
    if (me) applyProfile(me, s);
    done(me);
  });
  $('l-skip')?.addEventListener('click', () => {
    waiting?.abort();
    // Plus de mémorisation : la page revient à chaque lancement tant qu'aucune session n'est ouverte.
    done(null);
  });
}

/**
 * Choix « connexion ou sans compte » une fois l'accueil prêt. La vérification de session a lieu pendant le chargement.
 */
export async function startupLogin(s: Settings, session: Promise<Me | null>): Promise<Me | null> {
  const me = await session;
  // Session déjà ouverte : on laisse l'application continuer (écran de démarrage puis accueil).
  if (me) return me;
  // Le choix « Continuer sans compte » n'est pas mémorisé.
  try {
    localStorage.removeItem('ar.skipLogin');
  } catch { /* stockage indisponible */ }
  const host = document.createElement('div');
  host.id = 'early-login';
  document.body.appendChild(host);
  return new Promise<Me | null>((resolve, reject) => {
    void showLogin(host, s, (m) => {
      host.remove();
      resolve(m);
    }).then(() => {
      const line = document.createElement('p');
      line.className = 'lg-load meta';
      line.textContent = S('ready');
      host.querySelector('.card')?.append(line);
      bootDone(false);
    }).catch(error => {
      host.remove();
      reject(error);
    });
  });
}
