import { describe, expect, it } from 'vitest';
import {
  BKOOL,
  ZWIFT_HUB_SETTINGS_DATA_ID,
  decodeWahooGrade,
  decodeZwiftHubNotification,
  encodeBkoolTargetPower,
  encodeBkoolTrackResistance,
  encodeBkoolUserConfiguration,
  encodeFecUserConfiguration,
  encodeWahooErg,
  encodeWahooGrade,
  encodeWahooResistance,
  encodeWahooSimMode,
  encodeWahooUnlock,
  encodeWahooWindSpeed,
  encodeZwiftHubCommand,
  encodeZwiftHubPair,
  encodeZwiftHubRequest,
  encodeZwiftHubRidingData,
  encodeZwiftHubSettingsNotification,
  encodeZwiftHubStart,
  isBkoolSmartProName,
  isWahooKickrName,
  isZwiftHubPairConfirmation,
  parseWahooResponse,
  zwiftHubInclineX100,
} from '../src/index.ts';

const bytes = (a: Uint8Array) => [...a];

describe('Wahoo, ancien protocole de commande', () => {
  it('encode les commandes comme Incyclist', () => {
    expect(bytes(encodeWahooUnlock())).toEqual([0x20, 0xee, 0xfc]);
    expect(bytes(encodeWahooErg(250))).toEqual([0x42, 0xfa, 0x00]);
    // 85 kg, Crr 0,004, cw 0,51 → 8500, 40, 510 en int16 petit-boutiste.
    expect(bytes(encodeWahooSimMode({ massKg: 85, crr: 0.004, cw: 0.51 }))).toEqual([0x43, 0x34, 0x21, 0x28, 0x00, 0xfe, 0x01]);
    // Pente nulle au milieu de l'échelle 0–65535.
    expect(bytes(encodeWahooGrade(0))).toEqual([0x46, 0x00, 0x80]);
    expect(decodeWahooGrade(encodeWahooGrade(5))).toBeCloseTo(5, 2);
    expect(decodeWahooGrade(encodeWahooGrade(-8.5))).toBeCloseTo(-8.5, 2);
    expect(decodeWahooGrade(encodeWahooGrade(150))).toBeCloseTo(100, 2);
    // Vent nul : 32767 ; niveau 0 % = 16383, 100 % = 0.
    expect(bytes(encodeWahooWindSpeed(0))).toEqual([0x47, 0xff, 0x7f]);
    expect(bytes(encodeWahooResistance(0))).toEqual([0x40, 0xff, 0x3f]);
    expect(bytes(encodeWahooResistance(100))).toEqual([0x40, 0x00, 0x00]);
  });

  it('lit les réponses et reconnaît les KICKR', () => {
    expect(parseWahooResponse([0x01, 0x42])).toEqual({ ok: true, opCode: 0x42 });
    expect(parseWahooResponse([0x02, 0x46])).toEqual({ ok: false, opCode: 0x46 });
    expect(isWahooKickrName('KICKR SNAP 1A2B')).toBe(true);
    expect(isWahooKickrName('Wahoo KICKR 1234')).toBe(true);
    expect(isWahooKickrName('HEADWIND 1234')).toBe(false);
    expect(isWahooKickrName(undefined)).toBe(false);
  });
});

describe('Bkool Smart Pro', () => {
  it('écrit des pages FE-C nues avec le marqueur 0x25', () => {
    expect(bytes(encodeBkoolTargetPower(200))).toEqual([0x31, BKOOL.frameMarker, 0xff, 0xff, 0xff, 0xff, 0x20, 0x03]);
    const track = encodeBkoolTrackResistance({ gradePercent: 5, crr: 0.004 });
    expect(track[0]).toBe(0x33);
    expect(track[1]).toBe(0x25);
    // (5 + 200) / 0,01 = 20500 = 0x5014 ; Crr 0,004 / 5e-5 = 80.
    expect(bytes(track.subarray(5))).toEqual([0x14, 0x50, 80]);
  });

  it('garde la charge utile de la page 0x37', () => {
    const c = { userWeightKg: 75, bikeWeightKg: 10 };
    expect(bytes(encodeBkoolUserConfiguration(c))).toEqual(bytes(encodeFecUserConfiguration(c)));
  });

  it('reconnaît les Smart Pro à leur nom', () => {
    expect(isBkoolSmartProName('BkoolSmartPro2')).toBe(true);
    expect(isBkoolSmartProName('BKOOLSMARTPRO')).toBe(true);
    expect(isBkoolSmartProName('BkoolSmartGo')).toBe(false);
  });
});

describe('Zwift Hub', () => {
  it('poignée de main, démarrage et demande de réglages', () => {
    expect(bytes(encodeZwiftHubPair())).toEqual([...'RideOn'].map((c) => c.charCodeAt(0)).concat([0x02, 0x01]));
    expect(bytes(encodeZwiftHubStart())).toEqual([0x41, 0x08, 0x05]);
    expect(bytes(encodeZwiftHubRequest(ZWIFT_HUB_SETTINGS_DATA_ID))).toEqual([0x00, 0x08, 0x80, 0x04]);
    expect(isZwiftHubPairConfirmation(new TextEncoder().encode('RideOn'))).toBe(true);
    expect(isZwiftHubPairConfirmation(new TextEncoder().encode('RideOn\u0002\u0001'))).toBe(false);
  });

  it('encode le braquet et la pente en protobuf', () => {
    // physical { gearRatioX10000: 24286 } : 2A 04 | 10 DE BD 01.
    expect(bytes(encodeZwiftHubCommand({ physical: { gearRatioX10000: 24286 } }))).toEqual([0x04, 0x2a, 0x04, 0x10, 0xde, 0xbd, 0x01]);
    // simulation { inclineX100: -500 } : sint32 → zigzag 999 = E7 07.
    expect(bytes(encodeZwiftHubCommand({ simulation: { inclineX100: -500 } }))).toEqual([0x04, 0x22, 0x03, 0x10, 0xe7, 0x07]);
    expect(zwiftHubInclineX100(0)).toBe(1);
    expect(zwiftHubInclineX100(3.456)).toBe(346);
  });

  it('décode les réglages relus et les données de pédalage', () => {
    const s = decodeZwiftHubNotification(encodeZwiftHubSettingsNotification({ inclineX100: -250, gearRatioX10000: 30000, crrX100000: 400 }));
    expect(s).toEqual({ kind: 'settings', settings: { inclineX100: -250, gearRatioX10000: 30000, crrX100000: 400 } });
    const r = decodeZwiftHubNotification(encodeZwiftHubRidingData({ powerW: 230, cadenceRpm: 88, speedKmh: 32.5 }));
    expect(r).toEqual({ kind: 'ridingData', data: { powerW: 230, cadenceRpm: 88, speedKmh: 32.5 } });
    expect(decodeZwiftHubNotification(new TextEncoder().encode('RideOn'))).toEqual({ kind: 'pairConfirmed' });
    expect(decodeZwiftHubNotification([0x19, 0x08, 0x01])).toEqual({ kind: 'other', type: 0x19 });
  });
});
