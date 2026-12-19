/**
 * Choix de l'élément voisin dans une direction, d'après les blocs visibles à l'écran (sans DOM, testé à part).
 *
 * L'écran est vu comme des blocs emboîtés (ligne de boutons, carte, panneau, écran). On cherche d'abord dans le plus petit
 * bloc autour de l'élément encadré, puis dans un bloc de plus en plus grand :
 * - gauche / droite restent sur la ligne ; au bord d'un panneau, le cadre passe au panneau d'à côté ;
 * - haut / bas vont à la ligne voisine sans en sauter, dans la même colonne si possible.
 * Jamais de saut en biais vers un élément qui est seulement « proche ».
 */

export type NavDir = 'up' | 'down' | 'left' | 'right';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Bloc de l'écran : un élément focusable (`kids` vide) ou un groupe. */
export interface NavNode<T> {
  box: Box;
  kids: ReadonlyArray<NavNode<T>>;
  /** Élément focusable (feuille). */
  item?: T;
  /**
   * Barre d'onglets ou de catégories : en y entrant par le côté (colonne) ou par le haut / bas (ligne), le cadre se pose
   * sur l'onglet ouvert. En suivant la ligne d'une barre, il va à l'onglet d'à côté.
   */
  current?: T;
  /** En-tête ou pied de l'écran : atteint par gauche / droite depuis un autre panneau seulement pour `main`. */
  bar?: boolean;
  /** Action principale de l'écran (bouton jaune ROULER). */
  main?: boolean;
}

/** Un bloc autour de l'élément encadré : la partie qui le contient, et les autres. */
export interface NavLevel<T> {
  me: Box;
  others: ReadonlyArray<NavNode<T>>;
  /** Bloc aussi large que l'écran : gauche / droite peuvent y rejoindre un élément d'une autre hauteur (bouton ROULER). */
  screen?: boolean;
  /** Repères posés librement (villes d'une carte) : pas de lignes, on prend le plus proche dans le quart d'écran visé. */
  free?: boolean;
}

const TOL = 6;
const isLateral = (d: NavDir) => d === 'left' || d === 'right';

/** Écart dans la direction (négatif : recouvrement ou mauvais côté). */
function gap(me: Box, b: Box, dir: NavDir): number {
  return dir === 'right' ? b.left - me.right : dir === 'left' ? me.left - b.right : dir === 'down' ? b.top - me.bottom : me.top - b.bottom;
}

type Span = readonly [number, number];
const xs = (b: Box): Span => [b.left, b.right];
const ys = (b: Box): Span => [b.top, b.bottom];
const common = (a: Span, b: Span) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]);
const apart = (a: Span, b: Span) => Math.max(0, -common(a, b));
const middle = (a: Span, b: Span) => Math.abs(a[0] + a[1] - b[0] - b[1]) / 2;
/** Les deux étendues se recouvrent assez pour être « en face » (part de la plus petite). */
const faces = (a: Span, b: Span, part = 0.25) => common(a, b) > 0 && common(a, b) >= part * Math.min(a[1] - a[0], b[1] - b[0]);

/** Meilleur élément selon plusieurs critères, du plus important au moins important (à 2 px près). */
function best<N>(list: readonly N[], ...crit: Array<(n: N) => number>): N | undefined {
  let pool = list;
  for (const c of crit) {
    const min = Math.min(...pool.map(c));
    pool = pool.filter((n) => c(n) <= min + 2);
  }
  return pool[0];
}

/** Descend de bloc en bloc jusqu'à un élément. `lane` : colonne suivie par haut / bas. */
function enter<T>(nodes: ReadonlyArray<NavNode<T>>, dir: NavDir, me: Box, lane: Box): T | undefined {
  let list = nodes;
  for (;;) {
    let n: NavNode<T> | undefined;
    if (isLateral(dir)) {
      const row = list.filter((k) => faces(ys(me), ys(k.box)));
      n = row.length
        ? best(row, (k) => gap(me, k.box, dir), (k) => middle(ys(me), ys(k.box)))
        : best(list, (k) => apart(ys(me), ys(k.box)), (k) => gap(me, k.box, dir));
    } else {
      const first = best(list, (k) => gap(me, k.box, dir));
      // Toute la ligne (ou les colonnes côte à côte) du premier bloc rencontré, puis le plus en face.
      const row = first ? list.filter((k) => k === first || faces(ys(first.box), ys(k.box), 0.5)) : [];
      n = best(row, (k) => apart(xs(lane), xs(k.box)), (k) => middle(xs(lane), xs(k.box)));
    }
    if (!n) return undefined;
    if (n.current !== undefined && isLateral(dir) === n.box.bottom - n.box.top > n.box.right - n.box.left) return n.current;
    if (n.item !== undefined) return n.item;
    list = n.kids;
  }
}

function leaves<T>(nodes: ReadonlyArray<NavNode<T>>, inBar = false): NavNode<T>[] {
  return nodes.flatMap((n) => (n.item !== undefined ? (inBar && !n.main ? [] : [n]) : leaves(n.kids, inBar || n.bar)));
}

/** Repère le plus proche dans le quart d'écran visé (plus loin dans la direction que de côté). */
function nearestPin<T>(cur: Box, pins: ReadonlyArray<NavNode<T>>, dir: NavDir): T | undefined {
  const sign = dir === 'right' || dir === 'down' ? 1 : -1;
  const delta = (b: Box) => {
    const dx = (b.left + b.right - cur.left - cur.right) / 2;
    const dy = (b.top + b.bottom - cur.top - cur.bottom) / 2;
    return isLateral(dir) ? { main: sign * dx, side: Math.abs(dy) } : { main: sign * dy, side: Math.abs(dx) };
  };
  const ahead = pins.filter((p) => {
    const d = delta(p.box);
    return d.main > 1 && d.side <= d.main;
  });
  return best(ahead, (p) => delta(p.box).main + delta(p.box).side)?.item;
}

/** Élément voisin dans la direction ; `levels` va du plus petit bloc à l'écran entier. */
export function spatialNext<T>(cur: Box, levels: ReadonlyArray<NavLevel<T>>, dir: NavDir, lane: Box = cur): T | undefined {
  const lateral = isLateral(dir);
  for (const l of levels) {
    if (l.free) {
      const pin = nearestPin(cur, leaves(l.others), dir);
      if (pin !== undefined) return pin;
    }
    const ok = l.others.filter((n) => gap(l.me, n.box, dir) >= -TOL && (!lateral || faces(ys(l.me), ys(n.box))));
    const hit = ok.length ? enter(ok, dir, cur, lane) : undefined;
    if (hit !== undefined) return hit;
  }
  if (!lateral) return undefined;
  // Rien en face : un élément d'un autre panneau, entièrement de ce côté (le bouton ROULER en bas à droite).
  for (const l of levels) {
    if (!l.screen) continue;
    const side = leaves(l.others).filter((n) => gap(l.me, n.box, dir) >= -TOL);
    const hit = best(side, (n) => apart(ys(cur), ys(n.box)), (n) => gap(cur, n.box, dir));
    if (hit) return hit.item;
  }
  return undefined;
}
