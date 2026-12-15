/**
 * Page de la fenêtre overlay de l'app de bureau (overlay.html, fenêtre « overlay » ouverte par overlay.rs) :
 * transparente, sans bordure, toujours au premier plan. Reçoit l'état de la sortie (`overlay:state`) de la
 * fenêtre du jeu, se déplace en la tirant, se redimensionne par le coin ou les bords.
 */
import '../hud/hud.css';
import './overlay.css';
import { getLang, langReady, reloadLang } from '../i18n/index.ts';
import { inDesktop, invoke, listen } from '../platform/desktop.ts';
import type { OverlayState } from './overlayModel.ts';
import { OVERLAY_SIZE, OverlayView, type OverlayAction } from './overlayView.ts';

const COMPACT_KEY = 'ar.overlay.compact';
/** Sans nouvelles du jeu depuis ce délai (ms), l'overlay le dit. */
const STALE_MS = 3000;

await langReady;
// Langue changée dans la fenêtre du jeu : même stockage.
window.addEventListener('storage', (e) => e.key === 'ar.lang' && void reloadLang().then(() => view.relabel()));

const view = new OverlayView(document.body, {
  pip: false,
  lang: getLang(),
  compact: localStorage.getItem(COMPACT_KEY) === '1',
  onAction,
  onNeedHud,
});

/** Image du HUD reçue sans son parcours : le jeu le renvoie (au plus toutes les 2 s). */
let askedHud = 0;
function onNeedHud(): void {
  if (performance.now() - askedHud < 2000) return;
  askedHud = performance.now();
  void invoke('overlay_need_hud').catch(() => undefined);
}
const fit = () => view.resize(window.innerWidth, window.innerHeight);
fit();
// Version étendue (le HUD du jeu) dans une fenêtre restée petite (taille d'avant) : agrandie une fois.
if (inDesktop && !view.compact && (window.innerWidth < 700 || window.innerHeight < 400))
  void invoke('overlay_resize', { width: OVERLAY_SIZE.extended.w, height: OVERLAY_SIZE.extended.h }).then(fit, () => undefined);
window.addEventListener('resize', fit);

function onAction(a: OverlayAction): void {
  switch (a) {
    case 'mode': {
      const on = !view.compact;
      localStorage.setItem(COMPACT_KEY, on ? '1' : '0');
      view.setCompact(on);
      const size = on ? OVERLAY_SIZE.compact : OVERLAY_SIZE.extended;
      void invoke('overlay_resize', { width: size.w, height: size.h }).then(fit, () => undefined);
      return;
    }
    case 'lock':
      void invoke('overlay_lock', { on: true }).catch(() => undefined);
      return;
    case 'unlock':
      void invoke('overlay_lock', { on: false }).catch(() => undefined);
      return;
    case 'game':
      void invoke('overlay_focus_game').catch(() => undefined);
      return;
    case 'close':
      void invoke('overlay_close').catch(() => undefined);
      return;
  }
}

// Déplacement : on tire la fenêtre n'importe où sauf sur un bouton ; redimensionnement par le coin bas droit.
view.el.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || view.el.classList.contains('locked')) return;
  const t = e.target as Element;
  if (t.closest('[data-grip]')) {
    e.preventDefault();
    void invoke('plugin:window|start_resize_dragging', { label: 'overlay', value: 'SouthEast' }).catch(() => undefined);
    return;
  }
  if (t.closest('button')) return;
  void invoke('plugin:window|start_dragging', { label: 'overlay' }).catch(() => undefined);
});
// Pas de menu contextuel du navigateur ni de sélection.
window.addEventListener('contextmenu', (e) => e.preventDefault());

let lastState = 0;
// Ouverte dans un simple navigateur (développement) : la vue est exposée pour l'essayer à la main.
if (!inDesktop && import.meta.env.DEV) (window as unknown as { arOverlay: OverlayView }).arOverlay = view;
if (inDesktop) void listen<OverlayState>('overlay:state', (s) => {
  lastState = performance.now();
  view.setStale(false);
  view.update(s);
});
if (inDesktop) void listen<{ locked: boolean; hot: boolean }>('overlay:lock', (l) => view.setLocked(l.locked, l.hot));
// Pilotage depuis l'appli compagnon (overlay_command) : taille et transparence ; le verrou est géré côté Rust.
if (inDesktop) void listen<string>('overlay:cmd', (act) => {
  if (act === 'mode') onAction('mode');
  else if (act === 'alpha') view.nextAlpha();
});
setInterval(() => {
  if (lastState && performance.now() - lastState > STALE_MS) view.setStale(true);
}, 1000);
