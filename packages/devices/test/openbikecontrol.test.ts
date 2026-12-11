/** Manette OpenBikeControl branchée sur une fausse liaison GATT : détection, actions, informations envoyées. */
import { describe, expect, it } from 'vitest';
import { OPENBIKECONTROL, normalizeUuid, toHex } from '@allezrobert/protocols';
import { DirconTransport, ManualClock, OBC_TCP_PROTOCOL, OpenBikeControlShifter, createProfiles, kindsFromServices, servicesForKinds, type DeviceEventMap, type DiscoveredDevice, type GattConnection } from '../src/index.ts';
import { FakeBridge } from './helpers.ts';

function fakeLink(chars: string[]) {
  const handlers = new Map<string, (d: Uint8Array) => void>();
  const writes: Array<{ characteristic: string; hex: string }> = [];
  const link: GattConnection = {
    type: 'gatt',
    deviceId: 'obc',
    services: [{ uuid: OPENBIKECONTROL.service, characteristics: chars.map((c) => ({ uuid: c, properties: ['read', 'write', 'notify'] })) }],
    read: async () => new Uint8Array(),
    write: async (_s, c, d) => void writes.push({ characteristic: normalizeUuid(c), hex: toHex(d).replace(/ /g, '') }),
    subscribe: async (_s, c, fn) => {
      handlers.set(normalizeUuid(c), fn);
      return async () => void handlers.delete(normalizeUuid(c));
    },
    disconnect: async () => undefined,
    onDisconnect: () => () => undefined,
  };
  return { link, writes, notify: (d: number[]) => handlers.get(normalizeUuid(OPENBIKECONTROL.buttonState))?.(Uint8Array.from(d)) };
}

describe('OpenBikeControl (profil)', () => {
  it('reconnue comme commande de vitesses sans adaptateur expérimental, et cherchée au scan', () => {
    expect(kindsFromServices([OPENBIKECONTROL.service])).toEqual(['shifter']);
    expect(servicesForKinds(['shifter']).map(normalizeUuid)).toContain(normalizeUuid(OPENBIKECONTROL.service));
    const { link } = fakeLink([OPENBIKECONTROL.buttonState]);
    expect(createProfiles(link).map((p) => p.name)).toEqual(['openbikecontrol']);
  });

  it("transforme les boutons en actions du jeu et annonce l'appli", async () => {
    const clock = new ManualClock();
    const events: Array<[keyof DeviceEventMap, unknown]> = [];
    const { link, writes, notify } = fakeLink([OPENBIKECONTROL.buttonState, OPENBIKECONTROL.haptic, OPENBIKECONTROL.appInfo]);
    const p = new OpenBikeControlShifter({ appVersion: '0.1.64' });
    await p.attach(link, { deviceId: 'obc', deviceName: 'BikeControl', clock, now: () => clock.now(), emit: (e, d) => events.push([e, d]), log: () => undefined, warn: () => undefined });
    expect(writes).toHaveLength(1);
    expect(writes[0]!.characteristic).toBe(normalizeUuid(OPENBIKECONTROL.appInfo));
    expect(writes[0]!.hex.startsWith('04010b')).toBe(true); // type, version, longueur de « allezrobert »
    notify([0x01, 0x02, 0x01]); // vitesse −
    notify([0x01, 0x02, 0x00]);
    notify([0x01, 0x03, 0x08]); // 7e braquet (compté depuis 0 : 6)
    notify([0x01, 0x32, 0x01]); // passer le bloc
    notify([0x01, 0x33, 0x01, 0x40, 0x01]); // pause + caméra
    notify([0x09, 0x01]); // message d'un autre type : ignoré
    const actions = events.filter(([e]) => e === 'shift').map(([, d]) => (d as { action: string }).action);
    expect(actions).toEqual(['down', 'gear:6', 'skipBlock', 'pause', 'cycleCamera']);
  });

  it("sans caractéristique « informations », rien n'est écrit", async () => {
    const clock = new ManualClock();
    const { link, writes } = fakeLink([OPENBIKECONTROL.buttonState]);
    await new OpenBikeControlShifter().attach(link, { deviceId: 'obc', deviceName: 'x', clock, now: () => 0, emit: () => undefined, log: () => undefined, warn: () => undefined });
    expect(writes).toEqual([]);
  });

  it('vibre sur demande (au plus toutes les 80 ms) et relâche direction et frein quand la manette est perdue', async () => {
    const clock = new ManualClock();
    const events: Array<[keyof DeviceEventMap, unknown]> = [];
    const { link, writes, notify } = fakeLink([OPENBIKECONTROL.buttonState, OPENBIKECONTROL.haptic]);
    const p = new OpenBikeControlShifter();
    await p.attach(link, { deviceId: 'obc', deviceName: 'x', clock, now: () => clock.now(), emit: (e, d) => events.push([e, d]), log: () => undefined, warn: () => undefined });
    await p.haptic('shift');
    await p.haptic('shift');
    await clock.advance(100);
    await p.haptic('limit');
    expect(writes.map((w) => w.hex)).toEqual(['03010000', '03060000']);
    notify([0x01, 0x18, 0x01, 0x1a, 0x01]); // gauche tenu + frein à fond
    p.detach();
    const actions = events.filter(([e]) => e === 'shift').map(([, d]) => (d as { action: string }).action);
    expect(actions).toEqual(['steerLeft', 'brake:1', 'steer:-1', 'steer:0', 'brake:0']);
  });

  it('réseau local : trouvée par mDNS dans l’appli de bureau, boutons et vibrations sur la connexion TCP', async () => {
    const bridge = new FakeBridge();
    bridge.commands.set('dircon_discover', (a) =>
      a['serviceType'] === OPENBIKECONTROL.mdnsType ? [{ name: 'BikeControl', host: '192.168.1.30', port: 8080, serialNumber: 'aabbcc', services: [OPENBIKECONTROL.service] }] : [],
    );
    bridge.commands.set('dircon_connect', () => 'dircon-1');
    bridge.commands.set('dircon_send', () => undefined);
    bridge.commands.set('dircon_close', () => undefined);
    const t = new DirconTransport({ bridge });
    const found: DiscoveredDevice[] = [];
    await t.scan({}, (d) => found.push(d));
    await new Promise((r) => setTimeout(r, 0));
    expect(found).toEqual([{ id: 'dircon:obc-aabbcc', name: 'BikeControl', transport: 'dircon', kinds: ['shifter'], services: [OPENBIKECONTROL.service], address: { host: '192.168.1.30', port: 8080, protocol: OBC_TCP_PROTOCOL } }]);

    const link = await t.connect(found[0]!);
    expect(bridge.callsOf('dircon_connect')).toEqual([{ host: '192.168.1.30', port: 8080 }]);
    const profiles = createProfiles(link);
    expect(profiles.map((p) => p.name)).toEqual(['openbikecontrol']);
    const clock = new ManualClock();
    const events: Array<[keyof DeviceEventMap, unknown]> = [];
    await profiles[0]!.attach(link, { deviceId: 'obc', deviceName: 'BikeControl', clock, now: () => clock.now(), emit: (e, d) => events.push([e, d]), log: () => undefined, warn: () => undefined });
    // Informations sur l'appli envoyées dès la connexion, puis un paquet avec un état de la manette et un bouton.
    expect((bridge.callsOf('dircon_send')[0]!['data'] as number[])[0]).toBe(0x04);
    bridge.emit('dircon://data', { connectionId: 'dircon-1', data: [0x02, 0x55, 0x01, 0x01, 0x01, 0x01] });
    bridge.emit('dircon://data', { connectionId: 'autre', data: [0x01, 0x02, 0x01] });
    expect(events.filter(([e]) => e === 'shift').map(([, d]) => (d as { action: string }).action)).toEqual(['up']);
    await (profiles[0] as OpenBikeControlShifter).haptic('confirm');
    expect(bridge.callsOf('dircon_send').at(-1)).toEqual({ connectionId: 'dircon-1', data: [0x03, 0x02, 0x00, 0x00] });
    await link.disconnect();
    expect(bridge.callsOf('dircon_close')).toEqual([{ connectionId: 'dircon-1' }]);
  });
});
