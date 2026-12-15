/**
 * Télécommande des menus : téléphone (appli compagnon), manette de jeu, commandes Zwift.
 *
 * - Un halo (cadre blanc à lueur jaune) suit l'élément qui a le focus dès qu'on navigue sans souris ; il glisse d'un élément
 *   à l'autre et disparaît quand la souris reprend la main. Il ne se confond pas avec la sélection (bordures jaunes).
 * - `menuNav(action)` : un geste de la télécommande (déplacer, valider, retour, onglet voisin, + / −).
 *   + / − règlent ce qui se règle (curseur, liste, champ numérique, paire de boutons − / + de l'écran, comme l'intensité
 *   d'une séance) ; sinon ils font défiler la partie de l'écran qui défile.
 * - `menuNavState()` : ce que le téléphone affiche (écran, élément encadré, rôle de + / −, onglets voisins).
 * - `MenuGamepad` : manette dans les menus (croix et stick gauche avec répétition, A, B, LB/RB, LT/RT).
 *
 * Rien n'est propre à un écran : tout passe par le DOM (focusables, `nav.mm-tabs`, fenêtres `aria-modal`).
 */
import type { PairMenuNav, PairNavAction, ShiftAction } from '@allezrobert/shared';
import { focusables, initialFocus, moveFocus, navRoot, SELECTED, type NavDir } from './focusNav.ts';
import './remoteFocus.css';

/* ───────── Halo ───────── */

let halo: HTMLDivElement | null = null;
let haloOn = false;
let raf = 0;

function ensureHalo(): HTMLDivElement {
  if (halo) return halo;
  halo = document.createElement('div');
  halo.className = 'rf-halo';
  halo.setAttribute('aria-hidden', 'true');
  document.body.appendChild(halo);
  // La souris (ou le doigt sur l'écran du PC) reprend la main : le halo s'efface.
  window.addEventListener('pointerdown', hideHalo, true);
  window.addEventListener('pointermove', (e) => {
    if (e.isTrusted && (e.movementX || e.movementY)) hideHalo();
  }, true);
  document.addEventListener('focusin', () => haloOn && placeHalo());
  // Flèches du clavier : même halo que la télécommande.
  window.addEventListener('keydown', (e) => {
    if (e.key.startsWith('Arrow') || e.key === 'Tab') requestAnimationFrame(showHalo);
  }, true);
  return halo;
}

/** Montre le halo sur l'élément qui a le focus et le fait suivre (défilement, animation d'ouverture). */
export function showHalo(): void {
  ensureHalo();
  haloOn = true;
  placeHalo();
  if (!raf) {
    const loop = () => {
      if (!haloOn) return void (raf = 0);
      placeHalo();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }
}

export function hideHalo(): void {
  haloOn = false;
  halo?.classList.remove('on');
}

function placeHalo(): void {
  const h = ensureHalo();
  const el = currentFocus();
  if (!el) return void h.classList.remove('on');
  const r = el.getBoundingClientRect();
  const st = getComputedStyle(el);
  const pad = 4;
  h.style.transform = `translate(${Math.round(r.left - pad)}px, ${Math.round(r.top - pad)}px)`;
  h.style.width = `${Math.round(r.width + 2 * pad)}px`;
  h.style.height = `${Math.round(r.height + 2 * pad)}px`;
  const radius = parseFloat(st.borderTopLeftRadius) || 0;
  h.style.borderRadius = `${radius ? radius + pad : 10}px`;
  h.classList.add('on');
}

/** Élément encadré : celui qui a le focus, s'il fait partie de l'écran ouvert. */
function currentFocus(): HTMLElement | null {
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || cur === document.body) return null;
  return focusables().includes(cur) ? cur : null;
}

/* ───────── Gestes ───────── */

export interface MenuNavHost {
  /** Retour : ferme la fenêtre ouverte, sinon revient en arrière (Échap). Vrai si le menu a réagi. */
  back(): boolean;
  /** Faux dès que l'écran piloté s'est refermé (sortie reprise depuis la pause) : le cadre ne va pas sur le jeu. */
  active?(): boolean;
}

/** Exécute un geste de la télécommande ; vrai s'il a eu un effet. */
export function menuNav(action: PairNavAction, host: MenuNavHost): boolean {
  const before = currentFocus();
  const had = !!before;
  const was = before ? { key: twinKey(before), inNav: !!before.closest('nav') } : null;
  let done = false;
  switch (action) {
    case 'up':
    case 'down':
    case 'left':
    case 'right':
      done = moveFocus(action as NavDir);
      break;
    case 'ok': {
      // Premier appui sans rien d'encadré : on montre le cadre, on ne clique pas (pas de départ par erreur).
      const cur = currentFocus();
      if (cur) {
        // Valider ce qui est déjà choisi = double-clic, comme à la souris (carte de séance : « Choisir cette séance »).
        const again = cur.matches(SELECTED);
        // Les repères de la carte de France sont du SVG, sans méthode click() : vrai événement de clic.
        if (typeof cur.click === 'function') cur.click();
        else cur.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        if (again) cur.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        done = true;
      } else done = focusInitial();
      break;
    }
    case 'back':
      done = host.back();
      break;
    case 'tabPrev':
    case 'tabNext':
      done = switchTab(action === 'tabNext' ? 1 : -1, host);
      break;
    case 'plus':
    case 'minus':
      done = adjust(action === 'plus' ? 1 : -1);
      break;
  }
  const gone = (): boolean => host.active?.() === false;
  if (gone()) {
    hideHalo();
    return done;
  }
  if (!had && !currentFocus() && action !== 'back') focusInitial();
  // Après un clic, l'écran se reconstruit souvent (parfois un peu plus tard) : le focus est reposé sur l'élément choisi
  // du nouvel écran. Minuteries plutôt que requestAnimationFrame, arrêté quand la fenêtre du jeu est en arrière-plan.
  const settle = () => {
    if (gone()) return hideHalo();
    if (!currentFocus() && !(was && refocusTwin(was))) focusInitial();
    showHalo();
  };
  setTimeout(settle, 30);
  setTimeout(settle, 200);
  showHalo();
  return done;
}

/** Signature d'un élément qui survit à la reconstruction de l'écran : balise, attributs data-*, nom lisible. */
function twinKey(el: HTMLElement): string {
  const data = Object.entries(el.dataset).map(([k, v]) => `${k}=${v}`).sort().join('&');
  return `${el.tagName}|${data}|${labelOf(el)}`;
}

/**
 * L'élément validé a disparu (liste reconstruite, ex. la carte d'une séance) : le cadre va sur son jumeau du nouvel écran.
 * Pas de saut vers la barre d'onglets si l'on n'en venait pas (le bouton « Rouler » de l'accueil n'est pas l'onglet).
 */
function refocusTwin(was: { key: string; inNav: boolean }): boolean {
  const el = focusables().find((e) => twinKey(e) === was.key && (was.inNav || !e.closest('nav')));
  if (!el) return false;
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  return true;
}

function focusInitial(): boolean {
  const el = initialFocus(focusables());
  if (!el) return false;
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  return true;
}

/* ───────── Onglets ───────── */

function tabButtons(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('nav.mm-tabs .mm-tab')];
}

function tabIndex(tabs: HTMLElement[]): number {
  return tabs.findIndex((b) => b.classList.contains('on'));
}

/** Pages d'un écran qui a les siennes (pause : `nav[data-remote-tabs]`), vide sinon. */
function pageTabs(): HTMLElement[] {
  return [...navRoot().querySelectorAll<HTMLElement>('nav[data-remote-tabs] button')];
}

/** Onglet voisin : la fenêtre ouverte se referme d'abord ; depuis l'accueil, « suivant » ouvre Rouler. */
function switchTab(d: 1 | -1, host: MenuNavHost): boolean {
  const pages = pageTabs();
  if (pages.length) {
    const page = pages[tabIndex(pages) + d];
    if (!page) return false;
    page.click();
    page.focus({ preventScroll: true });
    return true;
  }
  for (let i = 0; i < 4 && navRoot() !== document; i++) if (!host.back()) break;
  const tabs = tabButtons();
  if (!tabs.length) {
    const ride = document.querySelector<HTMLElement>('.mm-home-go');
    if (d > 0 && ride) {
      ride.click();
      return true;
    }
    return false;
  }
  const i = tabIndex(tabs);
  const next = tabs[i + d];
  if (!next) return false;
  const id = next.dataset.tab;
  next.click();
  // L'onglet est reconstruit : le cadre se pose sur lui, comme si on venait de le choisir.
  setTimeout(() => {
    const again = id ? document.querySelector<HTMLElement>(`nav.mm-tabs .mm-tab[data-tab="${id}"]`) : null;
    again?.focus({ preventScroll: true });
    showHalo();
  }, 20);
  return true;
}

/* ───────── + / − ───────── */

const PLUS = /^\+$/;
const MINUS = /^[−-]$/;

function visible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && !el.closest('[hidden], [inert]');
}

/** Paire de boutons − / + de l'écran ouvert (dans le bloc de l'élément encadré si possible). */
export function findStepper(root: ParentNode, focus: HTMLElement | null): { minus: HTMLButtonElement; plus: HTMLButtonElement; box: HTMLElement } | null {
  const all = [...root.querySelectorAll<HTMLButtonElement>('button')].filter(visible);
  const label = (b: HTMLButtonElement) => (b.textContent ?? '').trim();
  const pairs: Array<{ minus: HTMLButtonElement; plus: HTMLButtonElement; box: HTMLElement }> = [];
  for (const p of all.filter((b) => PLUS.test(label(b)))) {
    const box = p.parentElement;
    const m = box && all.find((b) => b.parentElement === box && MINUS.test(label(b)));
    if (box && m) pairs.push({ minus: m, plus: p, box });
  }
  if (!pairs.length) return null;
  return (focus && pairs.find((x) => x.box.contains(focus))) ?? (pairs.length === 1 ? pairs[0]! : null);
}

/** Texte d'un bloc − valeur +, sans les signes : « Intensité des cibles 100 % ». */
function stepperLabel(box: HTMLElement): string {
  return squash((box.textContent ?? '').replace(/(^|\s)[+−-](?=\s|$)/g, ' '));
}

function adjust(d: 1 | -1): boolean {
  const el = currentFocus();
  if (el instanceof HTMLInputElement && (el.type === 'range' || el.type === 'number')) {
    const box = el.closest('[data-stepper]');
    const btn = box?.querySelector<HTMLElement>(`[data-step="${d}"]`);
    if (btn) btn.click();
    else {
      // Curseur très fin à la souris (heure, à la minute) : `data-remote-step` crans par appui.
      const n = Number(el.dataset.remoteStep) || 1;
      if (d > 0) el.stepUp(n);
      else el.stepDown(n);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  }
  if (el instanceof HTMLSelectElement) {
    const i = Math.min(el.options.length - 1, Math.max(0, el.selectedIndex + d));
    if (i === el.selectedIndex) return false;
    el.selectedIndex = i;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  const st = findStepper(navRoot(), el);
  if (st) {
    const b = d > 0 ? st.plus : st.minus;
    if (b.disabled) return false;
    b.click();
    return true;
  }
  return scrollBy(d);
}

/** Partie de l'écran qui défile : autour de l'élément encadré, sinon la plus grande zone qui défile. */
function scroller(): HTMLElement | null {
  const can = (n: HTMLElement) => {
    const oy = getComputedStyle(n).overflowY;
    return (oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 4;
  };
  for (let n = currentFocus()?.parentElement ?? null; n && n !== document.body; n = n.parentElement) if (can(n)) return n;
  const root = navRoot();
  const list = [...(root === document ? document.body : (root as HTMLElement)).querySelectorAll<HTMLElement>('*')].filter((n) => visible(n) && can(n));
  return list.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0] ?? null;
}

/** + fait remonter, − fait descendre ; le cadre passe sur un élément resté visible. */
function scrollBy(d: 1 | -1): boolean {
  const sc = scroller();
  if (!sc) return false;
  const before = sc.scrollTop;
  sc.scrollTop -= d * Math.round(sc.clientHeight * 0.7);
  if (sc.scrollTop === before) return false;
  const box = sc.getBoundingClientRect();
  const inView = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
  };
  const cur = currentFocus();
  if (!cur || !sc.contains(cur) || !inView(cur)) {
    const inside = focusables().filter((el) => sc.contains(el) && inView(el));
    const target = d > 0 ? inside[0] : inside.at(-1);
    target?.focus({ preventScroll: true });
  }
  return true;
}

/* ───────── État vu par le téléphone ───────── */

function squash(s: string, max = 60): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Nom lisible d'un élément : étiquette accessible, sinon ses deux premières lignes de texte. */
export function labelOf(el: HTMLElement): string {
  const aria = el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.getAttribute('placeholder');
  if (aria) return squash(aria);
  if (el.matches('nav.mm-tabs .mm-tab')) return squash(tabText(el));
  // Case à cocher : son étiquette et son état.
  if (el instanceof HTMLInputElement && el.type === 'checkbox') {
    const name = el.labels?.[0]?.querySelector('b')?.textContent ?? el.labels?.[0]?.textContent ?? '';
    return squash(`${el.checked ? '☑' : '☐'} ${name}`);
  }
  const lines = (el.innerText || el.textContent || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return squash(lines.slice(0, 2).join(' · '));
}

/** Nom d'un onglet sans ses pastilles (« Amis » et non « Amis00 » : compteurs d'amis dans le bouton). */
export function tabText(b: Element): string {
  const own = [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join(' ').trim();
  return own || (b.textContent ?? '');
}

function screenName(): string {
  const root = navRoot();
  if (root !== document) {
    const pages = pageTabs();
    if (pages.length) return squash(tabText(pages[tabIndex(pages)] ?? pages[0]!), 40);
    const h = (root as HTMLElement).querySelector<HTMLElement>('h1, h2, h3, [id$="-title"]');
    if (h) return squash(h.innerText || h.textContent || '', 40);
  }
  const tab = document.querySelector<HTMLElement>('nav.mm-tabs .mm-tab.on');
  if (tab) return squash(tabText(tab), 40);
  if (document.querySelector('.mm-tab-home')) return 'Accueil';
  const h = document.querySelector<HTMLElement>('h1');
  return h ? squash(h.innerText || h.textContent || '', 40) : '';
}

/** Ce que règlent + / − en ce moment (null : ils font défiler). */
function adjustLabel(): string | null {
  const el = currentFocus();
  if (el instanceof HTMLInputElement && (el.type === 'range' || el.type === 'number')) {
    const lbl = el.getAttribute('aria-label') ?? el.labels?.[0]?.textContent ?? '';
    return squash(`${lbl} ${el.getAttribute('aria-valuetext') ?? el.value}`, 40);
  }
  if (el instanceof HTMLSelectElement) return squash(el.selectedOptions[0]?.textContent ?? '', 40);
  const st = findStepper(navRoot(), el);
  return st ? squash(stepperLabel(st.box), 40) : null;
}

export function menuNavState(): PairMenuNav {
  const el = currentFocus();
  const pages = pageTabs();
  const tabs = pages.length ? pages : tabButtons();
  const i = tabIndex(tabs);
  const home = !tabs.length && !!document.querySelector('.mm-home-go');
  const name = (b: HTMLElement | undefined) => (b ? squash(tabText(b), 20) : null);
  return {
    screen: screenName(),
    focus: el ? labelOf(el) : '',
    adjust: adjustLabel(),
    tabPrev: i > 0 ? name(tabs[i - 1]) : null,
    tabNext: home ? squash(document.querySelector<HTMLElement>('.mm-home-go')?.textContent ?? '', 20) : i >= 0 ? name(tabs[i + 1]) : null,
  };
}

/* ───────── Boutons du cintre, commandes Zwift ───────── */

/**
 * Actions des boutons (voir ShiftAction) → gestes dans les menus. Haut / bas (Click, palettes) déplacent le cadre ; les
 * boutons de plateau (palettes gauches du Zwift Play) font − / + ; Y (« menu ») et Z changent d'onglet.
 */
export const HARDWARE_MENU_NAV: Readonly<Partial<Record<ShiftAction, PairNavAction>>> = {
  up: 'up',
  down: 'down',
  navUp: 'up',
  navDown: 'down',
  steerLeft: 'left',
  steerRight: 'right',
  confirm: 'ok',
  back: 'back',
  frontUp: 'plus',
  frontDown: 'minus',
  menu: 'tabNext',
  tabPrev: 'tabPrev',
};

/* ───────── Manette dans les menus ───────── */

/** Boutons (« standard mapping » W3C) → gestes de la télécommande. */
export const MENU_PAD_BUTTONS: Readonly<Record<number, PairNavAction>> = {
  12: 'up',
  13: 'down',
  14: 'left',
  15: 'right',
  0: 'ok', // A
  1: 'back', // B
  4: 'tabPrev', // LB
  5: 'tabNext', // RB
  6: 'minus', // LT
  7: 'plus', // RT
};
const DIRS = new Set<PairNavAction>(['up', 'down', 'left', 'right']);
/** Répétition d'une direction maintenue : premier pas, puis cadence. */
export const PAD_REPEAT = { delayMs: 400, everyMs: 125 } as const;
/** Stick : seuil d'entrée, seuil de sortie (hystérésis). */
export const STICK = { on: 0.6, off: 0.4 } as const;

/** Direction du stick (avec hystérésis) ; null au repos. */
export function stickDir(x: number, y: number, prev: PairNavAction | null): PairNavAction | null {
  const m = Math.hypot(x, y);
  if (m < (prev ? STICK.off : STICK.on)) return null;
  return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up';
}

interface PadLike {
  buttons: ReadonlyArray<{ pressed: boolean; value?: number }>;
  axes: ReadonlyArray<number>;
}

/**
 * Lit la manette tant que `enabled()` est vrai (menus) et envoie les gestes à `onAction`. Fronts montants pour les boutons,
 * répétition pour la croix et le stick maintenus.
 */
export class MenuGamepad {
  private prev: boolean[] = [];
  private next = new Map<string, number>();
  private stick: PairNavAction | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly enabled: () => boolean,
    private readonly onAction: (a: PairNavAction) => void,
    private readonly pads: () => ReadonlyArray<PadLike | null> = () => (navigator.getGamepads?.() ?? []) as ReadonlyArray<PadLike | null>,
  ) {}

  start(): void {
    this.timer ??= setInterval(() => this.poll(performance.now()), 30);
  }

  stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Un relevé (exposé pour les tests). */
  poll(t: number): void {
    const pad = this.pads().find(Boolean) ?? null;
    if (!pad || !this.enabled()) {
      this.prev = pad ? pad.buttons.map((b) => b.pressed) : [];
      this.stick = null;
      return;
    }
    const now = pad.buttons.map((b) => b.pressed || (b.value ?? 0) > 0.5);
    now.forEach((p, i) => {
      const a = MENU_PAD_BUTTONS[i];
      if (!a) return;
      const key = `b${i}`;
      if (p && !this.prev[i]) {
        this.onAction(a);
        this.next.set(key, t + PAD_REPEAT.delayMs);
      } else if (p && DIRS.has(a) && t >= (this.next.get(key) ?? Infinity)) {
        this.onAction(a);
        this.next.set(key, t + PAD_REPEAT.everyMs);
      }
    });
    this.prev = now;
    const d = stickDir(pad.axes[0] ?? 0, pad.axes[1] ?? 0, this.stick);
    if (d && d !== this.stick) {
      this.onAction(d);
      this.next.set('stick', t + PAD_REPEAT.delayMs);
    } else if (d && t >= (this.next.get('stick') ?? Infinity)) {
      this.onAction(d);
      this.next.set('stick', t + PAD_REPEAT.everyMs);
    }
    this.stick = d;
  }
}
