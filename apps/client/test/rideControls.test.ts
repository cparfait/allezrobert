import { describe, expect, it } from 'vitest';
import { GroupTalk, SensorLossWatch, catchUpSteps, hardwareCommand, rideKeyAction } from '../src/game/rideControls.ts';

describe('touches de la sortie', () => {
  it('caméras 1 à 8, pause, allure et lettres', () => {
    expect(rideKeyAction({ key: '3', code: 'Digit3' })).toEqual({ kind: 'camera', mode: 'action' });
    expect(rideKeyAction({ key: '&', code: 'Digit1' })).toEqual({ kind: 'camera', mode: 'chase' }); // AZERTY sans Maj
    expect(rideKeyAction({ key: '1', code: 'Digit1', altKey: true })).toBeNull(); // Alt+1 : panneau F3
    expect(rideKeyAction({ key: ' ', code: 'Space' })).toEqual({ kind: 'pause' });
    expect(rideKeyAction({ key: 'Escape', code: 'Escape' })).toEqual({ kind: 'pause' });
    expect(rideKeyAction({ key: ']', code: 'BracketRight' })).toEqual({ kind: 'pace', delta: 1 });
    expect(rideKeyAction({ key: '-', code: 'NumpadSubtract' })).toEqual({ kind: 'pace', delta: -1 });
    expect(rideKeyAction({ key: 'U', code: 'KeyU' })).toEqual({ kind: 'uturn' });
    expect(rideKeyAction({ key: 'g', code: 'KeyG' })).toEqual({ kind: 'ghost' });
    expect(rideKeyAction({ key: 'z', code: 'KeyW' })).toBeNull();
  });
});

describe('boutons du cintre', () => {
  const riding = { paused: false, pauseOpen: false };
  const pause = { paused: true, pauseOpen: true };
  const summary = { paused: true, pauseOpen: false };
  it('en roulant : vitesses, et « menu » met en pause', () => {
    expect(hardwareCommand('up', riding)).toEqual({ kind: 'shift', action: 'up' });
    expect(hardwareCommand('menu', riding)).toEqual({ kind: 'togglePause' });
  });
  it('en pause : navigation, valider, retour reprend', () => {
    expect(hardwareCommand('down', pause)).toEqual({ kind: 'focus', dir: 'down' });
    expect(hardwareCommand('steerLeft', pause)).toEqual({ kind: 'focus', dir: 'left' });
    expect(hardwareCommand('confirm', pause)).toEqual({ kind: 'activate' });
    expect(hardwareCommand('back', pause)).toEqual({ kind: 'togglePause' });
    expect(hardwareCommand('menu', pause)).toEqual({ kind: 'togglePause' });
  });
  it('pause et reprise séparées (OpenBikeControl) : chacune dans son sens, jamais sur le bilan', () => {
    expect(hardwareCommand('pause', riding)).toEqual({ kind: 'togglePause' });
    expect(hardwareCommand('pause', pause)).toBeNull();
    expect(hardwareCommand('resume', riding)).toBeNull();
    expect(hardwareCommand('resume', pause)).toEqual({ kind: 'togglePause' });
    expect(hardwareCommand('resume', summary)).toBeNull();
    expect(hardwareCommand('skipBlock', riding)).toEqual({ kind: 'shift', action: 'skipBlock' });
  });
  it('direction et frein tenus (OpenBikeControl) : transmis même en pause, pour ne jamais rester enfoncés', () => {
    for (const st of [riding, pause, summary]) {
      expect(hardwareCommand('steer:0', st)).toEqual({ kind: 'shift', action: 'steer:0' });
      expect(hardwareCommand('brake:0.5', st)).toEqual({ kind: 'shift', action: 'brake:0.5' });
    }
    expect(hardwareCommand('difficultyUp', riding)).toEqual({ kind: 'shift', action: 'difficultyUp' });
    expect(hardwareCommand('emote', pause)).toBeNull();
  });
  it('haut / bas et onglet précédent du Zwift Play : navigation en pause, rien en roulant', () => {
    expect(hardwareCommand('navUp', pause)).toEqual({ kind: 'focus', dir: 'up' });
    expect(hardwareCommand('navDown', pause)).toEqual({ kind: 'focus', dir: 'down' });
    expect(hardwareCommand('navUp', riding)).toBeNull();
    expect(hardwareCommand('tabPrev', riding)).toBeNull();
  });
  it('sur le bilan : ni « menu » ni « retour » ne relancent la sortie', () => {
    expect(hardwareCommand('menu', summary)).toBeNull();
    expect(hardwareCommand('back', summary)).toBeNull();
    expect(hardwareCommand('confirm', summary)).toEqual({ kind: 'activate' });
  });
});

describe('messages du groupe', () => {
  it('relais quand on passe en tête, puis le groupe reprend la tête, un message toutes les 6 s au plus', () => {
    const g = new GroupTalk();
    expect(g.update(9, 0)).toBeNull();
    expect(g.update(0.1, 2)?.fr).toMatch(/relais/);
    expect(g.update(1, -3)).toBeNull(); // trop tôt après le premier message
    const g2 = new GroupTalk();
    g2.update(9, 0);
    g2.update(0.1, 2);
    expect(g2.update(7, -3)?.fr).toMatch(/reprend la tête/);
  });
  it('échappée : le groupe revient quand l’écart fond de 8 m', () => {
    const g = new GroupTalk();
    g.update(9, 0);
    g.update(0.1, 30); // relais
    g.update(7, 40);
    expect(g.update(1, 31)?.fr).toMatch(/reviennent/);
  });
});

describe('capteurs perdus', () => {
  it('bandeau tout de suite, pause une seule fois au bout de 5 s, remise à zéro au retour du signal', () => {
    const w = new SensorLossWatch(5);
    const lost = ['NEO 2T'];
    const r = [1, 2, 3, 4, 5, 6].map(() => w.tick(lost, true));
    expect(r[0]!.alert?.fr).toContain('NEO 2T');
    expect(r.map((x) => x.pause)).toEqual([false, false, false, false, true, false]);
    expect(w.tick([], true)).toEqual({ alert: null, pause: false });
    expect([1, 2, 3, 4, 5].map(() => w.tick(lost, true).pause).at(-1)).toBe(true);
  });
  it('jamais de pause automatique en groupe', () => {
    const w = new SensorLossWatch(1);
    expect(w.tick(['NEO'], false).pause).toBe(false);
  });
});

describe('horloge d’arrière-plan', () => {
  it('rattrape le temps par pas de 0,1 s, borné à 120 s', () => {
    const s = catchUpSteps(0.35);
    expect(s.length).toBe(4);
    expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(0.35);
    expect(catchUpSteps(1000).length).toBe(1200);
    expect(catchUpSteps(-1)).toEqual([]);
  });
});

describe('idées Tour du Pain : 0 W et retour de veille', () => {
  it('0 W avec les jambes qui tournent : bandeau après 15 s', async () => {
    const { ZeroPowerWatch } = await import('../src/game/rideControls.ts');
    const z = new ZeroPowerWatch(15);
    for (let i = 0; i < 14; i++) expect(z.tick({ watts: 0, cadence: 85 })).toBeNull();
    expect(z.tick({ watts: 0, cadence: 85 })?.fr).toContain('0 W');
    expect(z.tick({ watts: 180, cadence: 85 })).toBeNull();
    for (let i = 0; i < 30; i++) expect(z.tick({ watts: 0, cadence: 0 })).toBeNull();
    for (let i = 0; i < 30; i++) expect(z.tick({ watts: 0, cadence: 90, cadenceSimulated: true })).toBeNull();
  });

  it('saut de l’horloge murale = retour de veille', async () => {
    const { SleepDetector } = await import('../src/game/rideControls.ts');
    const d = new SleepDetector(15000);
    expect(d.tick(0)).toBe(false);
    expect(d.tick(1000)).toBe(false);
    expect(d.tick(60000)).toBe(true);
    expect(d.tick(61000)).toBe(false);
  });
});
