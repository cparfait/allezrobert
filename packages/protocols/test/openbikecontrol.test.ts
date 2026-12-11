/** OpenBikeControl : exemples tirés de la spécification (PROTOCOL.md et BLE.md, version 1). */
import { describe, expect, it } from 'vitest';
import { OBC_BUTTON, OBC_HAPTIC, OBC_SUPPORTED_BUTTONS, ObcButtonTracker, decodeObcButtonState, encodeObcAppInfo, encodeObcHaptic, obcBrakeStrength, obcSteerFromAngle, obcSteeringAngleDeg, splitObcTcpMessages, toHex } from '../src/index.ts';

describe('OpenBikeControl', () => {
  it('décode les paires [bouton, état] et refuse un autre type de message', () => {
    expect(decodeObcButtonState(Uint8Array.of(0x01, 0x01, 0x01, 0x02, 0x00))).toEqual([
      { id: 0x01, value: 1 },
      { id: 0x02, value: 0 },
    ]);
    expect(() => decodeObcButtonState(Uint8Array.of(0x03, 0x01, 0x00, 0x00))).toThrow();
  });

  it("agit à l'appui seulement, pas au relâché ni tant que le bouton reste appuyé", () => {
    const t = new ObcButtonTracker();
    expect(t.update([{ id: OBC_BUTTON.shiftUp, value: 1 }])).toEqual([{ kind: 'shift', dir: 'up' }]);
    expect(t.update([{ id: OBC_BUTTON.shiftUp, value: 1 }])).toEqual([]);
    expect(t.update([{ id: OBC_BUTTON.shiftUp, value: 0 }])).toEqual([]);
    expect(t.update([{ id: OBC_BUTTON.shiftUp, value: 1 }])).toEqual([{ kind: 'shift', dir: 'up' }]);
  });

  it('braquet direct : 0x02 = premier braquet, 0x00 et 0x01 sans effet, une fois par nouvelle valeur', () => {
    const t = new ObcButtonTracker();
    expect(t.update([{ id: OBC_BUTTON.gearSet, value: 0x02 }])).toEqual([{ kind: 'gear', index: 0 }]);
    expect(t.update([{ id: OBC_BUTTON.gearSet, value: 0x02 }])).toEqual([]);
    expect(t.update([{ id: OBC_BUTTON.gearSet, value: 0x0d }])).toEqual([{ kind: 'gear', index: 11 }]);
    expect(t.update([{ id: OBC_BUTTON.gearSet, value: 0x01 }])).toEqual([]);
    expect(t.update([{ id: OBC_BUTTON.gearSet, value: 0x00 }])).toEqual([]);
  });

  it('touche à plusieurs actions (vitesse + difficulté + valider) : seule la vitesse compte', () => {
    const t = new ObcButtonTracker();
    expect(t.update(decodeObcButtonState(Uint8Array.of(0x01, 0x01, 0x01, 0x30, 0x01, 0x14, 0x01)))).toEqual([{ kind: 'shift', dir: 'up' }]);
    // Sans vitesse dans le message, « valider » agit.
    expect(t.update([{ id: OBC_BUTTON.select, value: 0 }])).toEqual([]);
    expect(t.update([{ id: OBC_BUTTON.select, value: 1 }])).toEqual([{ kind: 'select' }]);
  });

  it('commandes de la sortie : passer le bloc, pause, demi-tour, caméra, HUD, photo', () => {
    const t = new ObcButtonTracker();
    const ids = [OBC_BUTTON.skipInterval, OBC_BUTTON.pause, OBC_BUTTON.uTurn, OBC_BUTTON.cameraView, OBC_BUTTON.hudToggle, OBC_BUTTON.screenshot];
    expect(t.update(ids.map((id) => ({ id, value: 1 }))).map((c) => c.kind)).toEqual(['skipInterval', 'pause', 'uTurn', 'camera', 'hud', 'screenshot']);
    // Boutons inconnus du jeu (tour, coup de boost, carte) : ignorés.
    expect(t.update([{ id: 0x35, value: 1 }, { id: 0x50, value: 1 }, { id: 0x45, value: 1 }])).toEqual([]);
  });

  it("encode les informations sur l'appli comme l'exemple de BLE.md", () => {
    expect(toHex(encodeObcAppInfo('zwift', '1.52.0', [0x01, 0x02, 0x10, 0x14])).replace(/ /g, '')).toBe('0401057a7769667406312e35322e300401021014');
    expect(OBC_SUPPORTED_BUTTONS).toContain(OBC_BUTTON.gearSet);
    expect([...OBC_SUPPORTED_BUTTONS]).toEqual([...OBC_SUPPORTED_BUTTONS].sort((a, b) => a - b));
  });

  it('encode le retour haptique (durée en unités de 10 ms)', () => {
    expect([...encodeObcHaptic(OBC_HAPTIC.double, 200, 0x80)]).toEqual([0x03, 0x02, 0x14, 0x80]);
    expect([...encodeObcHaptic(OBC_HAPTIC.short)]).toEqual([0x03, 0x01, 0x00, 0x00]);
  });

  it('direction tenue : boutons gauche / droite, puis angle du cintre qui prend le pas tant qu’il est connu', () => {
    const t = new ObcButtonTracker();
    expect(t.update([{ id: OBC_BUTTON.steerLeft, value: 1 }])).toEqual([{ kind: 'steerLeft' }, { kind: 'steer', value: -1 }]);
    expect(t.update([{ id: OBC_BUTTON.steerLeft, value: 1 }])).toEqual([]);
    expect(t.update([{ id: OBC_BUTTON.steerLeft, value: 0 }])).toEqual([{ kind: 'steer', value: 0 }]);
    // 10° à droite (0x94) : hors de la zone morte de 3°, 7/22 du braquage.
    expect(t.update([{ id: OBC_BUTTON.steeringAngle, value: 0x94 }])).toEqual([{ kind: 'steer', value: 7 / 22 }]);
    // L'angle connu l'emporte sur un bouton tenu (la manette envoie souvent les deux).
    expect(t.update([{ id: OBC_BUTTON.steeringAngle, value: 0x94 }, { id: OBC_BUTTON.steerRight, value: 1 }])).toEqual([{ kind: 'steerRight' }]);
    // 0x01 : sans effet ; 0x00 : angle perdu, le bouton tenu reprend la main.
    expect(t.update([{ id: OBC_BUTTON.steeringAngle, value: 0x01 }])).toEqual([]);
    expect(t.update([{ id: OBC_BUTTON.steeringAngle, value: 0x00 }])).toEqual([{ kind: 'steer', value: 1 }]);
    expect(t.release()).toEqual([{ kind: 'steer', value: 0 }]);
  });

  it('angle du cintre : 0,5° par pas autour de 0x80, zone morte et plein braquage', () => {
    expect(obcSteeringAngleDeg(0x80)).toBe(0);
    expect(obcSteeringAngleDeg(0x77)).toBe(-4.5);
    expect(obcSteeringAngleDeg(0xfe)).toBe(63);
    expect(obcSteeringAngleDeg(0x02)).toBe(-63);
    expect(obcSteeringAngleDeg(0x00)).toBeNull();
    expect(obcSteeringAngleDeg(0xff)).toBeNull();
    expect(obcSteerFromAngle(2.5)).toBe(0);
    expect(obcSteerFromAngle(-63)).toBe(-1);
  });

  it('frein : 0x01 à fond, 0x02… en pourcentage + 1, au-delà de 100 % ramené à 1, envoyé à chaque changement', () => {
    expect(obcBrakeStrength(0x00)).toBe(0);
    expect(obcBrakeStrength(0x01)).toBe(1);
    expect(obcBrakeStrength(0x33)).toBe(0.5);
    expect(obcBrakeStrength(0xc9)).toBe(1);
    expect(obcBrakeStrength(0xff)).toBe(1);
    const t = new ObcButtonTracker();
    expect(t.update([{ id: OBC_BUTTON.brake, value: 0x33 }])).toEqual([{ kind: 'brake', value: 0.5 }]);
    expect(t.update([{ id: OBC_BUTTON.brake, value: 0x33 }])).toEqual([]);
    expect(t.release()).toEqual([{ kind: 'brake', value: 0 }]);
    expect(t.release()).toEqual([]);
  });

  it('émote et difficulté à l’appui ; la difficulté doublant une vitesse est ignorée', () => {
    const t = new ObcButtonTracker();
    expect(t.update([{ id: OBC_BUTTON.emote, value: 1 }])).toEqual([{ kind: 'emote' }]);
    expect(t.update([{ id: OBC_BUTTON.increaseDifficulty, value: 1 }])).toEqual([{ kind: 'difficulty', dir: 'up' }]);
    expect(t.update([{ id: OBC_BUTTON.increaseDifficulty, value: 0 }])).toEqual([]);
    expect(t.update([{ id: OBC_BUTTON.shiftUp, value: 1 }, { id: OBC_BUTTON.increaseDifficulty, value: 1 }])).toEqual([{ kind: 'shift', dir: 'up' }]);
    expect(OBC_SUPPORTED_BUTTONS).toEqual(expect.arrayContaining([OBC_BUTTON.brake, OBC_BUTTON.steeringAngle, OBC_BUTTON.emote, OBC_BUTTON.decreaseDifficulty]));
  });

  it('TCP : un état des boutons court jusqu’au bout du paquet, un état de la manette fait 3 octets', () => {
    const hex = (l: Uint8Array[]) => l.map((m) => toHex(m));
    expect(hex(splitObcTcpMessages(Uint8Array.of(0x01, 0x01, 0x01, 0x30, 0x01)))).toEqual(['01 01 01 30 01']);
    expect(hex(splitObcTcpMessages(Uint8Array.of(0x02, 0x55, 0x01, 0x01, 0x02, 0x00)))).toEqual(['02 55 01', '01 02 00']);
    expect(hex(splitObcTcpMessages(Uint8Array.of(0x01, 0x02, 0x00, 0x05)))).toEqual(['01 02 00']);
    expect(splitObcTcpMessages(Uint8Array.of(0x09, 0x01, 0x01))).toEqual([]);
  });
});
