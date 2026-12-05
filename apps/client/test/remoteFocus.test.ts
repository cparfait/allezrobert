import type { PairNavAction } from '@allezrobert/shared';
import { describe, expect, it } from 'vitest';
import { pickNext } from '../src/ui/focusNav.ts';
import { HARDWARE_MENU_NAV, MENU_PAD_BUTTONS, MenuGamepad, PAD_REPEAT, stickDir, tabText } from '../src/ui/remoteFocus.ts';

describe('stick dans les menus', () => {
  it('seuil d’entrée 0,6, de sortie 0,4 (hystérésis), direction dominante', () => {
    expect(stickDir(0.5, 0, null)).toBeNull();
    expect(stickDir(0.7, 0.2, null)).toBe('right');
    expect(stickDir(0.5, 0, 'right')).toBe('right'); // déjà parti : on garde jusqu'à 0,4
    expect(stickDir(0.3, 0, 'right')).toBeNull();
    expect(stickDir(-0.1, -0.9, null)).toBe('up');
    expect(stickDir(0, 0.9, null)).toBe('down');
  });
});

describe('manette dans les menus', () => {
  const pad = (pressed: number[] = [], axes: number[] = [0, 0]) => ({
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i) })),
    axes,
  });
  const make = (enabled = () => true) => {
    let cur: ReturnType<typeof pad> | null = pad();
    const got: PairNavAction[] = [];
    const g = new MenuGamepad(enabled, (a) => got.push(a), () => [null, cur]);
    return { g, got, set: (p: ReturnType<typeof pad> | null) => (cur = p) };
  };

  it('A valide, B revient, LB/RB onglets, LT/RT − / + ; un appui = un geste', () => {
    const { g, got, set } = make();
    for (const [i, a] of [[0, 'ok'], [1, 'back'], [4, 'tabPrev'], [5, 'tabNext'], [6, 'minus'], [7, 'plus']] as const) {
      expect(MENU_PAD_BUTTONS[i]).toBe(a);
      set(pad([i]));
      g.poll(0);
      g.poll(2000); // maintenu : pas de répétition hors directions
      set(pad());
      g.poll(2001);
    }
    expect(got).toEqual(['ok', 'back', 'tabPrev', 'tabNext', 'minus', 'plus']);
  });

  it('croix maintenue : un pas, puis répétition après 400 ms toutes les 125 ms', () => {
    const { g, got, set } = make();
    set(pad([15]));
    g.poll(0);
    g.poll(PAD_REPEAT.delayMs - 1);
    expect(got).toEqual(['right']);
    g.poll(PAD_REPEAT.delayMs);
    g.poll(PAD_REPEAT.delayMs + PAD_REPEAT.everyMs);
    expect(got).toEqual(['right', 'right', 'right']);
  });

  it('stick : un pas, répétition, et rien au repos', () => {
    const { g, got, set } = make();
    set(pad([], [0, -0.9]));
    g.poll(0);
    g.poll(100);
    g.poll(PAD_REPEAT.delayMs);
    set(pad([], [0, 0]));
    g.poll(1000);
    expect(got).toEqual(['up', 'up']);
  });

  it('muette en sortie, sans geste fantôme au retour dans les menus', () => {
    let menus = false;
    const { g, got, set } = make(() => menus);
    set(pad([0]));
    g.poll(0); // A appuyé pendant la sortie
    menus = true;
    g.poll(50); // toujours appuyé : pas un nouvel appui
    expect(got).toEqual([]);
    set(null);
    g.poll(100);
    expect(got).toEqual([]);
  });
});

describe('boutons du cintre dans les menus', () => {
  it('Zwift Play / Ride : croix, valider, retour, Y = onglet suivant, Z = onglet précédent, + / − du côté droit', () => {
    expect(HARDWARE_MENU_NAV.navUp).toBe('up');
    expect(HARDWARE_MENU_NAV.steerLeft).toBe('left');
    expect(HARDWARE_MENU_NAV.confirm).toBe('ok');
    expect(HARDWARE_MENU_NAV.back).toBe('back');
    expect(HARDWARE_MENU_NAV.menu).toBe('tabNext');
    expect(HARDWARE_MENU_NAV.tabPrev).toBe('tabPrev');
    expect(HARDWARE_MENU_NAV.frontUp).toBe('plus');
  });
});

describe('direction du cadre', () => {
  const r = (left: number, top: number, w: number, h: number) => ({ rect: { left, top, width: w, height: h, right: left + w, bottom: top + h } as DOMRect });
  it('« Choisis ta séance » (1024 × 768) : à droite d’une carte, le « − » du panneau, pas le filtre de durée en biais', () => {
    // L'étoile de la carte (à l'intérieur) est écartée par moveFocus avant ce calcul.
    const card = r(49, 438, 549, 188).rect;
    const chip = r(608, 311, 92, 30); // « 45–60 min »
    const minus = r(814, 595, 34, 34);
    expect(pickNext(card, 'right', [chip, minus])).toBe(1);
    // Puis vers le bas : « Choisir cette séance ».
    expect(pickNext(minus.rect, 'down', [r(658, 639, 298, 49), chip])).toBe(0);
  });
  it('rien dans la direction : pas de déplacement', () => {
    expect(pickNext(r(0, 0, 50, 50).rect, 'left', [r(100, 0, 50, 50)])).toBe(-1);
  });
});

describe('nom des onglets', () => {
  it('sans les pastilles du bouton (« Amis », pas « Amis00 »)', () => {
    const text = (data: string) => ({ nodeType: 3, textContent: data });
    const badge = { nodeType: 1, textContent: '00' };
    const btn = { childNodes: [text('Amis'), badge], textContent: 'Amis00' } as unknown as Element;
    expect(tabText(btn)).toBe('Amis');
  });
});
