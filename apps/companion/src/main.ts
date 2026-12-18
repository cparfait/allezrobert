/**
 * Appli compagnon d'Allez Robert ! (PWA, sans framework), appairée au jeu par QR code : pas de compte, marche en solo comme
 * en groupe (salle « pair », voir packages/shared/src/companion.ts).
 *
 * Pensée pour servir en pédalant : le téléphone est sur le cintre ou sur un pied, on le touche d'un doigt humide sans s'arrêter
 * de pousser. Règles de tous les écrans de sortie : rien à faire défiler, pas de curseur, pas de clavier, de grosses touches
 * toujours à la même place, un appui = un effet visible, et les chiffres essentiels jamais cachés. Ce qui demande de lire ou
 * d'écrire (réglages, chat, recherche) est dans des panneaux à part.
 *
 * Pages (barre du bas ou balayage) : Compteur, Carte, Actions, Groupe (s'il y a quelqu'un), Musique. Ce qui presse vient tout
 * seul : carrefour, montée façon ClimbPro, séance, départ, pause.
 */
import './style.css';
import { isUiLang } from '@allezrobert/shared';
import { rideOnMessage, type PairEvent, type PairRoute, type PairState } from '@allezrobert/shared';
import { trackClimb } from './climb.ts';
import { climbsOf } from './climbs.ts';
import { goTab, held, press, TOUCHABLE } from './commands.ts';
import { showToast } from './dom.ts';
import { watchGestures } from './gestures.ts';
import { connect, pairWith, type LinkHandlers } from './link.ts';
import { neighbour, tabsFor } from './logic.ts';
import { RouteGeo } from './map.ts';
import { musicSearch, openPanel, placeSearch, renderPanel, touchPanel, updatePanel } from './panels.ts';
import { PhoneMic, type PhoneMicError } from './phoneMic.ts';
import { refresh, render, updateMic, useMic } from './shell.ts';
import { rememberState, watchRemote } from './pages/remote.ts';
import { curTab, haptic, isStale, lang, link, openTrackTab, S, send, setLang, t, uiLang } from './state.ts';
import { keepAwake, syncInstall, syncWake, watchInstall } from './wake.ts';

const app = document.getElementById('app')!;

/* ───────────── Micro du téléphone ───────────── */

const mic = new PhoneMic(send);
let micWelcomed = false;
mic.onChange = (error?: PhoneMicError, detail?: string) => {
  updateMic();
  if (error) {
    const msg = { insecure: t.micInsecure, denied: t.micDenied, none: t.micNone, failed: `${t.micFailed}${detail ? ` (${detail})` : ''}` }[error];
    showToast(msg);
    haptic([40, 60, 40]);
  } else if (mic.state === 'on' && !micWelcomed) {
    micWelcomed = true;
    showToast(t.micLinked);
  }
};
useMic(mic);

/* ───────────── Messages du jeu ───────────── */

function onState(st: PairState): void {
  const before = S.st?.phase;
  const startBefore = S.st?.awaitingStart;
  S.st = st;
  S.stAt = Date.now();
  rememberState(st);
  mic.sync(st.phase === 'menu' ? undefined : st.voice);
  trackClimb();
  if ((before === 'menu') !== (st.phase === 'menu')) {
    // Début ou fin de sortie : les panneaux se referment, la proposition d'installation s'efface ou revient.
    if (S.panel && S.panel !== 'settings') {
      S.panel = null;
      renderPanel();
    }
    syncInstall();
  }
  // Départ à donner (« Prêt à rouler ? », course, chrono) : le téléphone revient de lui-même sur l'accueil, où est le
  // bouton, panneaux refermés et petite vibration ; pas besoin de descendre du vélo pour chercher le bon écran.
  if (st.awaitingStart && st.awaitingStart !== startBefore) {
    S.tab = 'dash';
    if (S.panel) {
      S.panel = null;
      renderPanel();
    }
    haptic([30, 40, 30]);
  }
  openTrackTab(st);
  refresh();
}

function onRoute(route: PairRoute): void {
  S.geo = new RouteGeo(route);
  S.climbs = climbsOf(S.geo);
  refresh();
}

function onEvent(ev: PairEvent): void {
  switch (ev.kind) {
    case 'voiceToken':
      return mic.onToken(ev);
    case 'phoneMic':
      haptic(15);
      return void mic.setOn(ev.on);
    case 'musicResults':
      if (ev.query !== S.music.query) return;
      S.music = { query: ev.query, state: ev.error ? 'error' : 'done', items: ev.items, error: ev.error ?? '' };
      return updatePanel();
    case 'placeResults':
      // Une réponse à une recherche plus ancienne que la dernière demande est ignorée.
      if (ev.query !== S.place.query) return;
      S.place = { query: ev.query, state: ev.error ? 'error' : 'done', items: ev.items, error: ev.error ?? '' };
      return updatePanel();
    case 'chat':
      S.chat.push({ who: ev.who, text: ev.text });
      haptic(20);
      if (S.panel !== 'chat') {
        S.unread++;
        showToast(ev.text, ev.who);
      }
      break;
    case 'rideSummary':
      S.summary = ev.summary;
      S.file = null;
      openPanel('summary');
      return;
    case 'rideFile': {
      if (!S.file || S.file.name !== ev.name || S.file.parts.length !== ev.parts) S.file = { name: ev.name, parts: new Array<string>(ev.parts).fill(''), got: 0, blob: null };
      const f = S.file;
      if (ev.part < 0 || ev.part >= f.parts.length || f.parts[ev.part]) return;
      f.parts[ev.part] = ev.data;
      f.got++;
      if (f.got === f.parts.length) {
        const bin = atob(f.parts.join(''));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        f.blob = new Blob([bytes], { type: 'application/vnd.ant.fit' });
      }
      return updatePanel();
    }
    case 'toast':
    case 'rideOn': {
      const text = ev.kind === 'toast' ? ev.text : rideOnMessage(ev.from, lang);
      S.chat.push({ who: '', text, sys: true });
      showToast(text);
      break;
    }
  }
  if (S.chat.length > 80) S.chat.splice(0, S.chat.length - 80);
  refresh();
}

const handlers: LinkHandlers = {
  onState,
  onRoute,
  onEvent,
  onPresence: (p, before) => {
    if (!p.game && mic.linked) void mic.stop(false);
    if (!p.game && before.game) trackClimb();
    syncWake();
    refresh();
  },
  onConn: refresh,
};

/* ───────────── Doigts et clavier ───────────── */

app.addEventListener('click', (e) => {
  const l = (e.target as HTMLElement).closest<HTMLElement>('[data-lang]')?.dataset.lang;
  if (isUiLang(l)) {
    void setLang(l).then(render);
    return;
  }
  const el = (e.target as HTMLElement).closest<HTMLElement>(TOUCHABLE);
  if (el && !(el as HTMLButtonElement).disabled) press(el, mic);
  touchPanel();
});

watchRemote(app);
watchGestures(app, {
  swipe: (dir) => {
    if (!S.pair || S.panel) return;
    const next = neighbour(tabsFor(S.st), curTab(), dir);
    if (next !== curTab()) goTab(next);
  },
  hold: (name, el) => held(name, el, mic),
  holdShort: () => showToast(t.holdHint),
});

app.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target as HTMLFormElement;
  const data = new FormData(form);
  const blur = () => form.querySelector<HTMLInputElement>('input')?.blur();
  if (form.dataset.form === 'music') {
    musicSearch(String(data.get('q') ?? '').trim());
    blur();
  } else if (form.dataset.form === 'place') {
    placeSearch(String(data.get('q') ?? '').trim());
    blur();
  } else if (form.dataset.form === 'chat') {
    const text = String(data.get('text') ?? '').trim();
    if (text && S.st?.multiplayer) send({ kind: 'chat', text });
    form.reset();
  } else if (form.dataset.form === 'pair' && pairWith(String(data.get('link') ?? '').trim())) {
    render();
    connect();
  }
});

document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) S.orient = 'any';
  if (S.panel === 'settings') renderPanel();
});
// Redimensionnement (rotation) : les canvas se recalent.
window.addEventListener('resize', refresh);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  void keepAwake();
  if (!link.room) connect();
  else send({ kind: 'sync' });
});
// Certains navigateurs n'accordent le verrou d'écran qu'après un geste.
app.addEventListener('pointerdown', () => void keepAwake(), { passive: true });
// Jeu muet : l'avertissement apparaît même si plus rien n'arrive.
let wasStale = false;
setInterval(() => {
  if (isStale() !== wasStale) {
    wasStale = !wasStale;
    refresh();
  }
}, 1000);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js', { scope: './' }));
}

/* ───────────── Démarrage ───────────── */

await setLang(uiLang);
watchInstall();
const demo = import.meta.env.DEV ? new URLSearchParams(location.search).get('demo') : null;
if (demo !== null) {
  // Développement : sortie simulée, sans jeu ni serveur (voir dev/demo.ts).
  void import('./dev/demo.ts').then(({ startDemo }) => {
    startDemo(demo, handlers);
    render();
  });
} else {
  render();
  connect(handlers);
}
