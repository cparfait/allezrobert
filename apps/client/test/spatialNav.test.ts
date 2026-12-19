import { describe, expect, it } from 'vitest';
import { spatialNext, type Box, type NavNode } from '../src/ui/spatialNav.ts';

const box = (left: number, top: number, w: number, h: number): Box => ({ left, top, right: left + w, bottom: top + h });
const item = (name: string, b: Box, more: Partial<NavNode<string>> = {}): NavNode<string> => ({ box: b, kids: [], item: name, ...more });
const group = (kids: NavNode<string>[], more: Partial<NavNode<string>> = {}): NavNode<string> => ({
  box: {
    left: Math.min(...kids.map((k) => k.box.left)),
    top: Math.min(...kids.map((k) => k.box.top)),
    right: Math.max(...kids.map((k) => k.box.right)),
    bottom: Math.max(...kids.map((k) => k.box.bottom)),
  },
  kids,
  ...more,
});

// Positions relevées à l'écran (1600 × 900).
const tabs = group([item('Rouler', box(22, 0, 94, 63)), item('Progression', box(214, 0, 144, 63)), item('Réglages', box(641, 0, 114, 63))], { current: 'Réglages', bar: true });
const start = item('ROULER', box(1411, 827, 167, 57), { main: true });
const footer = group([item('Capteurs', box(22, 840, 216, 31)), start], { bar: true });

describe('gauche / droite : la ligne affichée', () => {
  const chevron = box(580, 358, 34, 34);
  const real = item('Réelles', box(385, 357, 61, 35));
  const custom = item('Personnalisées', box(450, 357, 117, 35));
  const slider = item('Heure', box(60, 543, 554, 6));
  const levels = [
    { me: chevron, others: [group([real, custom])] },
    { me: group([real, custom, item('', chevron)]).box, others: [slider] },
    { me: box(56, 174, 562, 600), others: [tabs, footer], screen: true },
  ];
  it('prend le bouton d’à côté', () => expect(spatialNext(chevron, levels, 'left')).toBe('Personnalisées'));
  it('au bord du panneau : le bouton jaune de départ, jamais un onglet en biais', () => expect(spatialNext(chevron, levels, 'right')).toBe('ROULER'));
  it('rien de ce côté : le cadre ne bouge pas', () => expect(spatialNext(slider.box, [{ me: slider.box, others: [group([real, custom])] }, levels[2]!], 'left')).toBeUndefined());
  it('« ← ROULER », qui quitte la page, n’est pas atteint en biais', () => {
    const ghost = group([item('← ROULER', box(1453, 832, 125, 46))], { bar: true });
    expect(spatialNext(chevron, [{ me: chevron, others: [tabs, ghost], screen: true }], 'right')).toBeUndefined();
  });
});

describe('haut / bas : la ligne voisine', () => {
  it('ne saute pas une ligne décalée sur le côté', () => {
    const solo = box(56, 174, 89, 94);
    const chips = group([item('Réelles', box(385, 357, 61, 35)), item('Personnalisées', box(450, 357, 117, 35))]);
    const below = item('Heure actuelle', box(65, 445, 326, 33));
    expect(spatialNext(solo, [{ me: solo, others: [group([chips, below])] }], 'down')).toBe('Réelles');
  });
  it('suit la colonne quand deux colonnes sont côte à côte', () => {
    const from = box(900, 100, 100, 30);
    const left = group([item('g1', box(200, 160, 300, 40))]);
    const right = group([item('d1', box(800, 180, 300, 40)), item('d2', box(800, 240, 300, 40))]);
    expect(spatialNext(from, [{ me: from, others: [left, right] }], 'down')).toBe('d1');
  });
  it('en bas d’une colonne, ne part pas dans la colonne voisine', () => {
    const last = box(202, 520, 220, 46);
    const content = group([item('a', box(480, 240, 24, 24)), item('b', box(480, 657, 202, 50))]);
    expect(spatialNext(last, [{ me: box(202, 164, 220, 402), others: [content] }, { me: box(202, 104, 1188, 620), others: [footer] }], 'down')).toBe('Capteurs');
  });
});

describe('barres d’onglets et de catégories', () => {
  const cats = group([item('Image', box(202, 164, 220, 46)), item('Interface', box(202, 212, 220, 46)), item('Général', box(202, 520, 220, 46))], { current: 'Interface', bar: true });
  it('du contenu vers les catégories : celle qui est ouverte', () => {
    const opt = box(480, 657, 202, 50);
    expect(spatialNext(opt, [{ me: box(480, 240, 874, 467), others: [cats] }], 'left')).toBe('Interface');
  });
  it('du contenu vers le haut : l’onglet ouvert ; le long de la barre : l’onglet d’à côté', () => {
    const card = box(56, 174, 89, 94);
    expect(spatialNext(card, [{ me: card, others: [tabs] }], 'up')).toBe('Réglages');
    const music = box(797, 16, 32, 32);
    const bar = group([...tabs.kids], { current: 'Rouler', bar: true });
    expect(spatialNext(music, [{ me: music, others: [bar] }], 'left')).toBe('Réglages');
  });
});

describe('repères d’une carte', () => {
  it('la ville la plus proche de ce côté, même un peu plus bas', () => {
    const here = box(584, 600, 95, 27);
    const pins = [item('L’Anneau', box(485, 622, 74, 27)), item('Saint-Pierre', box(266, 649, 90, 27)), item('Les Vignes', box(533, 681, 85, 27))];
    expect(spatialNext(here, [{ me: here, others: pins, free: true }], 'left')).toBe('L’Anneau');
    expect(spatialNext(here, [{ me: here, others: pins, free: true }], 'down')).toBe('Les Vignes');
  });
});
