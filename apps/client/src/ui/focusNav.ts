/**
 * Navigation spatiale du focus, commune à tous les écrans : flèches du clavier, croix de la manette et
 * boutons du cintre (Zwift Click/Play, télécommande) déplacent le focus d'après les blocs visibles à l'écran
 * (règles dans spatialNav.ts) ; « valider » clique l'élément qui a le focus.
 *
 * Une fenêtre modale ouverte (`[aria-modal="true"]`) limite la recherche à son contenu.
 */

import { spatialNext, type Box, type NavDir, type NavLevel, type NavNode } from './spatialNav.ts';

export type { NavDir };

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function shown(el: HTMLElement): boolean {
  if (el.closest('[hidden], [inert]')) return false;
  // Contenu d'une rubrique repliée (<details>) : il garde une taille, mais ne se voit pas.
  if (el.checkVisibility?.() === false) return false;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none';
}

/** Racine de la recherche : la dernière fenêtre modale ouverte, sinon le document. */
export function navRoot(): ParentNode {
  const modals = [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]')].filter(shown);
  return modals.at(-1) ?? document;
}

/** Éléments focusables visibles. */
export function focusables(root: ParentNode = navRoot()): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(shown);
}

/** Le focus est-il dans un champ où les flèches servent déjà (saisie, liste, curseur) ? */
export function inEditable(el: Element | null = document.activeElement): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) return !['button', 'submit', 'checkbox', 'radio', 'reset'].includes(el.type);
  return (el as HTMLElement).isContentEditable === true;
}

/** Marques d'un élément déjà choisi (mode, séance, onglet de fenêtre…). */
export const SELECTED = '.on, .is-on, .is-cur, .is-selected, [aria-pressed="true"], [aria-selected="true"], [aria-current]:not([aria-current="false"])';

/**
 * Premier élément encadré d'un écran : celui qui est déjà choisi (hors barre d'onglets), sinon le premier élément qui n'est
 * pas l'action principale jaune : un premier appui ne doit jamais lancer la sortie par erreur. `data-focus-first` passe
 * avant tout (pause : « Reprendre »).
 */
export function initialFocus(list: readonly HTMLElement[]): HTMLElement | undefined {
  return list.find((el) => el.matches('[data-focus-first]')) ?? list.find((el) => el.matches(SELECTED) && !el.closest('nav')) ?? list.find((el) => !el.classList.contains('ab-go') && !el.closest('nav')) ?? list[0];
}

/** Blocs où le cadre se pose sur l'élément ouvert quand il y entre. */
const TAB_BAR = 'nav, [role="tablist"]';
/** Bouton jaune de départ (pas « ← ROULER », qui quitte la page). */
const MAIN = '.mm-go:not(.ghost), .ab-go';

function clips(el: Element): boolean {
  const st = getComputedStyle(el);
  return st.overflowY !== 'visible' || st.overflowX !== 'visible';
}

/** Les blocs autour de `cur`, du plus petit à l'écran entier (voir spatialNav.ts). */
function levelsAround(cur: HTMLElement, list: readonly HTMLElement[]): NavLevel<HTMLElement>[] {
  const root = navRoot();
  const top = root === document ? document.body : (root as HTMLElement);
  const items = new Set<Element>(list);
  // Enfants de chaque bloc qui contiennent au moins un élément focusable.
  const kids = new Map<Element, Set<Element>>();
  for (const el of list) {
    for (let n: Element = el; n !== top && n.parentElement; n = n.parentElement) {
      const set = kids.get(n.parentElement);
      if (set?.has(n)) break;
      if (set) set.add(n);
      else kids.set(n.parentElement, new Set([n]));
    }
  }
  const clipping = new Map<Element, boolean>();
  const isClip = (el: Element) => {
    if (!clipping.has(el)) clipping.set(el, clips(el));
    return clipping.get(el)!;
  };
  const boxOf = (el: Element): Box => {
    const { left, top: t, right, bottom } = el.getBoundingClientRect();
    return { left, top: t, right, bottom };
  };
  const cut = (b: Box, view: Box | null): Box =>
    view ? { left: Math.max(b.left, view.left), top: Math.max(b.top, view.top), right: Math.min(b.right, view.right), bottom: Math.min(b.bottom, view.bottom) } : b;

  /** Bloc vu depuis l'extérieur : ce qui a défilé hors de vue n'en fait pas partie. */
  const build = (el: Element, view: Box | null): NavNode<HTMLElement> | null => {
    if (items.has(el)) {
      const full = boxOf(el);
      const box = cut(full, view);
      const seen = (a: number, whole: number) => a >= Math.min(24, whole * 0.5);
      return seen(box.right - box.left, full.right - full.left) && seen(box.bottom - box.top, full.bottom - full.top) ? { box, kids: [], item: el as HTMLElement, main: el.matches(MAIN) } : null;
    }
    const inner = isClip(el) ? cut(boxOf(el), view) : view;
    const nodes = [...(kids.get(el) ?? [])].map((k) => build(k, inner)).filter((n) => n !== null);
    if (!nodes.length) return null;
    const box = {
      left: Math.min(...nodes.map((n) => n.box.left)),
      top: Math.min(...nodes.map((n) => n.box.top)),
      right: Math.max(...nodes.map((n) => n.box.right)),
      bottom: Math.max(...nodes.map((n) => n.box.bottom)),
    };
    const current = el.matches(TAB_BAR) ? list.find((e) => el.contains(e) && e.matches(SELECTED)) : undefined;
    return { box, kids: nodes, ...(current ? { current } : {}), ...(el.matches('header, nav, footer') ? { bar: true } : {}) };
  };

  const out: NavLevel<HTMLElement>[] = [];
  const pinned = getComputedStyle(cur).position === 'absolute';
  for (let n: Element = cur; n !== top && n.parentElement; n = n.parentElement) {
    const parent = n.parentElement;
    const others = [...(kids.get(parent) ?? [])].filter((k) => k !== n).map((k) => build(k, null)).filter((k) => k !== null);
    if (!others.length) continue;
    out.push({ me: build(n, null)?.box ?? boxOf(cur), others, screen: parent.getBoundingClientRect().width >= innerWidth * 0.95, free: pinned && n === cur });
  }
  return out;
}

/** Chemin parcouru : revenir sur ses pas ramène exactement d'où l'on vient (droite puis gauche, bas puis haut). */
let trail: Array<{ from: HTMLElement; to: HTMLElement; dir: NavDir }> = [];
const BACK: Readonly<Record<NavDir, NavDir>> = { up: 'down', down: 'up', left: 'right', right: 'left' };

/** Colonne suivie par une suite de « bas » (ou de « haut ») : celle du départ, tant que les éléments traversés la recouvrent. */
function laneOf(cur: HTMLElement, dir: NavDir): DOMRect {
  const here = cur.getBoundingClientRect();
  let lane = here;
  for (let i = trail.length - 1; i >= 0 && trail[i]!.dir === dir && trail[i]!.from.isConnected; i--) {
    const r = trail[i]!.from.getBoundingClientRect();
    if (Math.min(r.right, here.right) <= Math.max(r.left, here.left)) break;
    if (r.width < lane.width) lane = r;
  }
  return lane;
}

/** Déplace le focus ; sans focus dans l'écran, le pose sur l'élément déjà choisi (voir `initialFocus`). */
export function moveFocus(dir: NavDir): boolean {
  const list = focusables();
  if (!list.length) return false;
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || cur === document.body || !list.includes(cur)) {
    trail = [];
    const first = initialFocus(list)!;
    first.focus({ preventScroll: true });
    first.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    return true;
  }
  const last = trail.at(-1);
  if (last && last.to !== cur) trail = [];
  let next: HTMLElement | undefined;
  if (last && last.to === cur && last.dir === BACK[dir] && list.includes(last.from)) {
    next = last.from;
    trail.pop();
  } else {
    next = spatialNext(cur.getBoundingClientRect(), levelsAround(cur, list), dir, laneOf(cur, dir));
    if (!next) return false;
    trail.push({ from: cur, to: next, dir });
    if (trail.length > 40) trail.shift();
  }
  next.focus();
  next.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  return true;
}

/** Clique l'élément qui a le focus (ou l'action principale de l'écran). */
export function activateFocus(): boolean {
  const cur = document.activeElement as HTMLElement | null;
  const list = focusables();
  const target = cur && cur !== document.body && list.includes(cur) ? cur : list.find((el) => el.classList.contains('ab-go'));
  if (!target) return false;
  target.click();
  return true;
}
