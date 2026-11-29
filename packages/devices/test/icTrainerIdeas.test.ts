import { describe, expect, it } from 'vitest';
import {
  BATTERY_LOW_PERCENT,
  DeviceManager,
  FTMS_KEEPALIVE_DEFAULT_MS,
  FTMS_KEEPALIVE_SHORT_MS,
  FtmsTrainer,
  MemoryPairingStorage,
  SimulatorTransport,
  ftmsKeepAliveFor,
  type DeviceWarning,
} from '../src/index.ts';
import { newClock, settle } from './helpers.ts';

async function setup() {
  const clock = newClock();
  const sim = new SimulatorTransport({ clock, seed: 7 });
  const manager = new DeviceManager({ transports: [sim], clock, storage: new MemoryPairingStorage() });
  await manager.scan();
  return { clock, sim, manager };
}

/** Relaie un niveau de batterie comme le ferait le profil Battery Service (émission interne de l'appareil). */
function emitBattery(dev: unknown, percent: number): void {
  (dev as { emit(e: 'battery', p: number): void }).emit('battery', percent);
}

describe('alerte de batterie faible', () => {
  it('prévient une seule fois sous le seuil, puis se réarme quand le niveau remonte', async () => {
    const { clock, manager } = await setup();
    const hr = await settle(clock, manager.connect('simulator:heartRate'));
    const warnings: DeviceWarning[] = [];
    manager.on('warning', (w) => warnings.push(w));

    emitBattery(hr, 40);
    expect(warnings).toHaveLength(0);
    emitBattery(hr, BATTERY_LOW_PERCENT);
    emitBattery(hr, 12);
    emitBattery(hr, 9);
    const low = warnings.filter((w) => w.code === 'battery-low');
    expect(low).toHaveLength(1);
    expect(low[0]?.deviceId).toBe(hr.id);
    expect(low[0]?.message).toContain('15 %');
    expect(low[0]?.details).toMatchObject({ percent: 15 });

    // Entre le seuil et le réarmement : pas de nouvelle alerte.
    emitBattery(hr, 20);
    emitBattery(hr, 10);
    expect(warnings.filter((w) => w.code === 'battery-low')).toHaveLength(1);

    // Pile changée : réarmée, une nouvelle chute prévient de nouveau.
    emitBattery(hr, 100);
    emitBattery(hr, 8);
    expect(warnings.filter((w) => w.code === 'battery-low')).toHaveLength(2);
  });
});

describe('message de maintien du home trainer (FTMS)', () => {
  it('délai court pour les trainers qui lâchent vite le contrôle', () => {
    expect(ftmsKeepAliveFor('KICKR CORE 1234')).toBe(FTMS_KEEPALIVE_DEFAULT_MS);
    expect(ftmsKeepAliveFor('Tacx Neo 2T')).toBe(FTMS_KEEPALIVE_DEFAULT_MS);
    expect(ftmsKeepAliveFor('VAN RYSEL D100')).toBe(FTMS_KEEPALIVE_SHORT_MS);
    expect(ftmsKeepAliveFor('Van Rysel RCR')).toBe(FTMS_KEEPALIVE_SHORT_MS);
    expect(ftmsKeepAliveFor('CYCPLUS T2')).toBe(FTMS_KEEPALIVE_SHORT_MS);
  });

  it('renvoie la dernière consigne après un long silence, jamais pendant une boucle active', async () => {
    const { clock, sim, manager } = await setup();
    const trainer = await settle(clock, manager.connect('simulator:trainer'));
    const ftms = trainer.trainer as FtmsTrainer;
    expect(ftms.keepAliveMs).toBe(FTMS_KEEPALIVE_DEFAULT_MS);
    await settle(clock, manager.sendTrainer({ kind: 'erg', watts: 200 }));
    expect(sim.state.ergTargetW).toBe(200);

    const logs: string[] = [];
    manager.on('log', (m) => logs.push(m));
    const keepAlives = () => logs.filter((m) => m.includes('message de maintien')).length;

    // Consignes envoyées toutes les 10 s pendant 2 min : aucun message de maintien.
    for (let i = 0; i < 12; i++) {
      void manager.sendTrainer({ kind: 'erg', watts: 200 + i });
      await clock.advance(10000);
    }
    expect(keepAlives()).toBe(0);

    // Silence de l'appli : la dernière consigne repart environ toutes les 60 s.
    await clock.advance(FTMS_KEEPALIVE_DEFAULT_MS + FTMS_KEEPALIVE_DEFAULT_MS / 4 + 1000);
    expect(keepAlives()).toBe(1);
    expect(sim.state.ergTargetW).toBe(211);
    await clock.advance(FTMS_KEEPALIVE_DEFAULT_MS);
    expect(keepAlives()).toBe(2);
  });

  it('se coupe avec keepAliveMs: false', () => {
    expect(new FtmsTrainer({ keepAliveMs: false }).keepAliveMs).toBe(0);
    expect(new FtmsTrainer({ keepAliveMs: 0 }).keepAliveMs).toBe(0);
  });
});
