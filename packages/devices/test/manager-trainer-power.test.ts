import { describe, expect, it } from 'vitest';
import { DeviceManager, MemoryPairingStorage, SimulatorTransport, type ManagedPowerSample } from '../src/index.ts';
import { newClock, settle } from './helpers.ts';

/**
 * Home trainer aussi rangé en « capteur de puissance » (Tacx Neo 2, signalé le 29/11/2026) :
 * la source passait en « pedals », que le trainer FTMS n'alimente jamais → 0 W, le coureur n'avançait pas.
 */
describe('home trainer rangé aussi en capteur de puissance', () => {
  async function ride(manager: DeviceManager, clock: ReturnType<typeof newClock>) {
    const power: ManagedPowerSample[] = [];
    manager.on('power', (p) => power.push(p));
    await clock.advance(5000);
    return power;
  }

  it('le même appareil choisi pour les deux rôles reste la source « trainer »', async () => {
    const clock = newClock();
    const sim = new SimulatorTransport({ clock, seed: 7, devices: ['trainer'], rider: { powerW: 200, cadenceRpm: 90 } });
    const manager = new DeviceManager({ transports: [sim], clock, storage: new MemoryPairingStorage() });
    await manager.scan();
    await settle(clock, manager.connect('simulator:trainer', { roles: ['trainer'] }));
    manager.assignRole('power', 'simulator:trainer');
    expect(manager.roles.trainer).toBe('simulator:trainer');
    expect(manager.roles.power).toBeUndefined();
    expect(manager.powerSource).toBe('trainer');
    const power = await ride(manager, clock);
    expect(power.length).toBeGreaterThan(0);
    expect(power.at(-1)!.watts).toBeGreaterThan(100);
  });

  it('un ancien appairage power = trainer est réparé au démarrage', async () => {
    const clock = newClock();
    const sim = new SimulatorTransport({ clock, seed: 7, devices: ['trainer'], rider: { powerW: 200, cadenceRpm: 90 } });
    const storage = new MemoryPairingStorage();
    const first = new DeviceManager({ transports: [sim], clock, storage });
    await first.scan();
    await settle(clock, first.connect('simulator:trainer', { roles: ['trainer'] }));
    const saved = JSON.parse(storage.data!) as { roles: Record<string, unknown> };
    saved.roles['power'] = 'simulator:trainer';
    storage.data = JSON.stringify(saved);
    await first.dispose();

    const manager = new DeviceManager({ transports: [sim], clock, storage });
    await settle(clock, manager.restore());
    expect(manager.roles.power).toBeUndefined();
    await manager.scan();
    await settle(clock, manager.connect('simulator:trainer', { roles: ['trainer'] }));
    expect(manager.powerSource).toBe('trainer');
    const power = await ride(manager, clock);
    expect(power.at(-1)!.watts).toBeGreaterThan(100);
  });
});
