import { describe, expect, it } from 'vitest';
import {
  BKOOL,
  CHAR,
  FTMS_OPCODE,
  FTMS_RESULT,
  SERVICE,
  TARGET_SETTING_FEATURES,
  WAHOO_OPCODE,
  WAHOO_TRAINER,
  ZWIFT_CONTROLLER,
  decodeWahooGrade,
  encodeControlPointResponse,
  encodeCyclingPowerMeasurement,
  encodeFitnessMachineFeature,
  encodeIndoorBikeData,
  encodeZwiftHubRidingData,
  encodeZwiftHubSettingsNotification,
  normalizeUuid,
  parseProtobuf,
} from '@allezrobert/protocols';
import type { TrainerCommand, TrainerSample } from '@allezrobert/shared';
import {
  BkoolTrainer,
  FtmsTrainer,
  PowerMeter,
  SimulatedErg,
  WahooTrainer,
  ZwiftControllerShifter,
  createProfiles,
  kindsFromServices,
  roadPowerW,
  type GattConnection,
  type GattServiceInfo,
  type NotificationHandler,
  type ProfileContext,
} from '../src/index.ts';
import { newClock, settle } from './helpers.ts';

// --- Fausse liaison GATT et faux contexte ---------------------------------------------------

const svc = (uuid: string, ...chars: string[]): GattServiceInfo => ({
  uuid: normalizeUuid(uuid),
  characteristics: chars.map((c) => ({ uuid: normalizeUuid(c), properties: ['write', 'notify'] })),
});

class FakeGatt implements GattConnection {
  readonly type = 'gatt' as const;
  readonly deviceId = 'fake';
  readonly writes: Array<{ char: string; data: number[] }> = [];
  readonly reads = new Map<string, Uint8Array>();
  private subs = new Map<string, NotificationHandler>();
  /** Réaction du faux trainer à une écriture. */
  onWrite: ((char: string, data: Uint8Array) => void) | undefined;

  constructor(readonly services: GattServiceInfo[]) {}

  async read(_s: string, c: string): Promise<Uint8Array> {
    const v = this.reads.get(normalizeUuid(c));
    if (!v) throw new Error('illisible');
    return v;
  }

  async write(_s: string, c: string, data: Uint8Array): Promise<void> {
    const char = normalizeUuid(c);
    this.writes.push({ char, data: [...data] });
    queueMicrotask(() => this.onWrite?.(char, data));
  }

  async subscribe(_s: string, c: string, h: NotificationHandler): Promise<() => Promise<void>> {
    const char = normalizeUuid(c);
    this.subs.set(char, h);
    return async () => {
      this.subs.delete(char);
    };
  }

  notify(c: string, data: ArrayLike<number>): void {
    this.subs.get(normalizeUuid(c))?.(Uint8Array.from(data));
  }

  writesTo(c: string): number[][] {
    const char = normalizeUuid(c);
    return this.writes.filter((w) => w.char === char).map((w) => w.data);
  }

  async disconnect(): Promise<void> {}
  onDisconnect(): () => void {
    return () => undefined;
  }
}

function context(clock = newClock(), name = 'Trainer') {
  const samples: TrainerSample[] = [];
  const logs: string[] = [];
  const ctx: ProfileContext = {
    deviceId: 'fake',
    deviceName: name,
    clock,
    now: () => clock.now(),
    emit: (event, payload) => {
      if (event === 'trainer') samples.push(payload as TrainerSample);
    },
    log: (m) => logs.push(m),
    warn: (_c, m) => logs.push(m),
  };
  return { clock, ctx, samples, logs };
}

const sim = (grade: number, gearRatio?: number): TrainerCommand => ({
  kind: 'simulation',
  gradePercent: grade,
  crr: 0.004,
  cw: 0.3,
  virtualGear: { roadGradePercent: grade, totalMassKg: 80, ...(gearRatio !== undefined ? { gearRatio } : {}) },
});

// --- Reconnaissance -----------------------------------------------------------------------------

describe('reconnaissance des trainers à protocole propriétaire', () => {
  it('range KICKR et Bkool Smart Pro parmi les trainers, pas les capteurs de puissance', () => {
    const cps = [SERVICE.cyclingPower];
    expect(kindsFromServices(cps, 'KICKR SNAP 1A2B')).toEqual(['trainer']);
    expect(kindsFromServices(cps, 'BkoolSmartPro2')).toEqual(['trainer']);
    expect(kindsFromServices(cps, 'ASSIOMA12345')).toEqual(['power', 'cadence']);
  });

  it('branche le bon profil après connexion', () => {
    const wahoo = new FakeGatt([svc(SERVICE.cyclingPower, CHAR.cyclingPowerMeasurement, WAHOO_TRAINER.controlPoint)]);
    const w = createProfiles(wahoo);
    expect(w.some((p) => p instanceof WahooTrainer)).toBe(true);
    expect(w.some((p) => p instanceof PowerMeter)).toBe(false);

    const bkool = new FakeGatt([svc(SERVICE.cyclingPower, CHAR.cyclingPowerMeasurement), svc(BKOOL.service, BKOOL.control)]);
    expect(createProfiles(bkool).map((p) => p.name)).toEqual(['bkool-trainer']);

    // KICKR sans la commande Wahoo : simple capteur de puissance.
    const plain = new FakeGatt([svc(SERVICE.cyclingPower, CHAR.cyclingPowerMeasurement)]);
    expect(createProfiles(plain).map((p) => p.name)).toEqual(['cycling-power']);
  });

  it("ne prend pas le service Zwift d'un trainer FTMS pour une manette", () => {
    const hub = new FakeGatt([
      svc(SERVICE.fitnessMachine, CHAR.indoorBikeData, CHAR.fitnessMachineControlPoint),
      svc(ZWIFT_CONTROLLER.service, ZWIFT_CONTROLLER.async, ZWIFT_CONTROLLER.syncRx, ZWIFT_CONTROLLER.syncTx),
    ]);
    const on = createProfiles(hub, { experimental: { zwiftControllers: true } });
    expect(on.some((p) => p instanceof FtmsTrainer)).toBe(true);
    expect(on.some((p) => p instanceof ZwiftControllerShifter)).toBe(false);
    // Vitesses du Hub coupées : comportement d'avant.
    const off = createProfiles(hub, { experimental: { zwiftControllers: true }, ftms: { zwiftHub: false } });
    expect(off.some((p) => p instanceof ZwiftControllerShifter)).toBe(true);
  });
});

// --- Wahoo ------------------------------------------------------------------------------------

function wahooRig(opts: { silentOps?: number[] } = {}) {
  const conn = new FakeGatt([svc(SERVICE.cyclingPower, CHAR.cyclingPowerMeasurement, WAHOO_TRAINER.controlPoint)]);
  conn.onWrite = (char, data) => {
    if (char !== normalizeUuid(WAHOO_TRAINER.controlPoint)) return;
    const op = data[0] ?? 0;
    if (!opts.silentOps?.includes(op)) conn.notify(WAHOO_TRAINER.controlPoint, [0x01, op]);
  };
  const rig = context(newClock(), 'KICKR SNAP');
  return { conn, ...rig, trainer: new WahooTrainer() };
}

describe('Wahoo KICKR sans FTMS', () => {
  it('déverrouille, passe en simulation puis envoie la pente', async () => {
    const { conn, ctx, clock, trainer } = wahooRig();
    await settle(clock, trainer.attach(conn, ctx));
    expect(trainer.hasControl).toBe(true);
    await settle(clock, trainer.send(sim(4)));
    const ops = conn.writesTo(WAHOO_TRAINER.controlPoint).map((w) => w[0]);
    expect(ops).toEqual([WAHOO_OPCODE.unlock, WAHOO_OPCODE.setSimMode, WAHOO_OPCODE.setSimWindSpeed, WAHOO_OPCODE.setSimGrade]);
    expect(decodeWahooGrade(conn.writesTo(WAHOO_TRAINER.controlPoint).at(-1)!)).toBeCloseTo(4, 2);
    // Même masse, même vent : seule la pente repart.
    await settle(clock, trainer.send(sim(2)));
    expect(conn.writesTo(WAHOO_TRAINER.controlPoint).at(-1)![0]).toBe(WAHOO_OPCODE.setSimGrade);
    expect(conn.writes).toHaveLength(5);
  });

  it("n'est pas bloqué par un SNAP qui ne répond pas au mode simulation", async () => {
    const { conn, ctx, clock, trainer } = wahooRig({ silentOps: [WAHOO_OPCODE.setSimMode] });
    await settle(clock, trainer.attach(conn, ctx));
    await settle(clock, trainer.send(sim(6)));
    expect(conn.writesTo(WAHOO_TRAINER.controlPoint).at(-1)![0]).toBe(WAHOO_OPCODE.setSimGrade);
  });

  it('espace les consignes ERG de 2 s et garde la dernière', async () => {
    const { conn, ctx, clock, trainer } = wahooRig();
    await settle(clock, trainer.attach(conn, ctx));
    await settle(clock, trainer.send({ kind: 'erg', watts: 200 }));
    await settle(clock, trainer.send({ kind: 'erg', watts: 210 }));
    await settle(clock, trainer.send({ kind: 'erg', watts: 220 }));
    const erg = () => conn.writesTo(WAHOO_TRAINER.controlPoint).filter((w) => w[0] === WAHOO_OPCODE.setErgMode);
    expect(erg()).toHaveLength(1);
    await clock.advance(2100);
    await settle(clock, Promise.resolve());
    expect(erg()).toHaveLength(2);
    expect(erg().at(-1)).toEqual([0x42, 220, 0]);
  });

  it('publie la mesure CPS comme données de trainer', async () => {
    const { conn, ctx, clock, trainer, samples } = wahooRig();
    await settle(clock, trainer.attach(conn, ctx));
    conn.notify(CHAR.cyclingPowerMeasurement, encodeCyclingPowerMeasurement({ instantaneousPowerW: 245 }));
    expect(samples.at(-1)?.watts).toBe(245);
  });
});

// --- Bkool --------------------------------------------------------------------------------------

describe('Bkool Smart Pro', () => {
  it('écrit les pages de commande sans attendre de réponse', async () => {
    const conn = new FakeGatt([svc(SERVICE.cyclingPower, CHAR.cyclingPowerMeasurement), svc(BKOOL.service, BKOOL.control)]);
    const { ctx, clock } = context(newClock(), 'BkoolSmartPro2');
    const t = new BkoolTrainer();
    await settle(clock, t.attach(conn, ctx));
    await settle(clock, t.send({ kind: 'erg', watts: 200 }));
    expect(conn.writesTo(BKOOL.control).at(-1)).toEqual([0x31, 0x25, 0xff, 0xff, 0xff, 0xff, 0x20, 0x03]);
    await settle(clock, t.send(sim(5)));
    const pages = conn.writesTo(BKOOL.control).slice(-2);
    expect(pages.map((p) => p[0])).toEqual([0x32, 0x33]);
    // Niveau 50 % → pente 5 %.
    await settle(clock, t.send({ kind: 'resistance', level: 50 }));
    const last = conn.writesTo(BKOOL.control).at(-1)!;
    expect(last[0]).toBe(0x33);
    expect((last[5]! | (last[6]! << 8)) / 100 - 200).toBeCloseTo(5, 5);
  });
});

// --- ERG simulé ---------------------------------------------------------------------------------

describe('vitesses simulées en ERG', () => {
  it('calcule la puissance de la route', () => {
    // Plat, 10 m/s, 80 kg, Crr 0,004, cw 0,3 : F = 3,14 + 30 N → ≈ 331 W.
    expect(roadPowerW({ speedMs: 10, gradePercent: 0, massKg: 80, crr: 0.004, cw: 0.3 })).toBeCloseTo(331.4, 0);
    expect(roadPowerW({ speedMs: 10, gradePercent: -10, massKg: 80, crr: 0.004, cw: 0.3 })).toBe(0);
  });

  it('un rapport plus dur ou plus de cadence demande plus de puissance, au plus une fois par seconde', () => {
    const erg = new SimulatedErg();
    erg.setSimulation(sim(3, 50 / 17) as Extract<TrainerCommand, { kind: 'simulation' }>);
    const w1 = erg.update(90, undefined, 0)!;
    expect(w1).toBeGreaterThan(200);
    expect(erg.update(95, undefined, 500)).toBeUndefined();
    erg.setSimulation(sim(3, 50 / 13) as Extract<TrainerCommand, { kind: 'simulation' }>);
    const w2 = erg.update(90, undefined, 1500)!;
    expect(w2).toBeGreaterThan(w1);
    // Sans braquet : vitesse du trainer.
    const flat = new SimulatedErg();
    flat.setSimulation(sim(0) as Extract<TrainerCommand, { kind: 'simulation' }>);
    expect(flat.update(undefined, 36, 0)).toBeGreaterThan(100);
  });
});

// --- FTMS : pente refusée, Zwift Hub ----------------------------------------------------------------

const FTMS_SERVICES = svc(SERVICE.fitnessMachine, CHAR.fitnessMachineFeature, CHAR.indoorBikeData, CHAR.fitnessMachineControlPoint);
const HUB_SERVICE = svc(ZWIFT_CONTROLLER.service, ZWIFT_CONTROLLER.async, ZWIFT_CONTROLLER.syncRx, ZWIFT_CONTROLLER.syncTx);

function ftmsRig(opts: { simSupported: boolean; hub?: { answers: boolean } }) {
  const conn = new FakeGatt(opts.hub ? [FTMS_SERVICES, HUB_SERVICE] : [FTMS_SERVICES]);
  const ts = TARGET_SETTING_FEATURES.powerTarget | (opts.simSupported ? TARGET_SETTING_FEATURES.indoorBikeSimulation : 0);
  conn.reads.set(normalizeUuid(CHAR.fitnessMachineFeature), encodeFitnessMachineFeature(0, ts));
  const cp = normalizeUuid(CHAR.fitnessMachineControlPoint);
  const rx = normalizeUuid(ZWIFT_CONTROLLER.syncRx);
  conn.onWrite = (char, data) => {
    if (char === cp) {
      const op = data[0] ?? 0;
      const refused = op === FTMS_OPCODE.setIndoorBikeSimulation && !opts.simSupported;
      conn.notify(CHAR.fitnessMachineControlPoint, encodeControlPointResponse(op, refused ? FTMS_RESULT.opCodeNotSupported : FTMS_RESULT.success));
    } else if (char === rx && opts.hub?.answers) {
      if (data[0] === 0x52) conn.notify(ZWIFT_CONTROLLER.syncTx, new TextEncoder().encode('RideOn'));
      if (data[0] === 0x41) conn.notify(ZWIFT_CONTROLLER.async, encodeZwiftHubRidingData({ powerW: 150, cadenceRpm: 85 }));
    }
  };
  return { conn, ...context(newClock()) };
}

const ergWrites = (conn: FakeGatt) => conn.writesTo(CHAR.fitnessMachineControlPoint).filter((w) => w[0] === FTMS_OPCODE.setTargetPower);
const simWrites = (conn: FakeGatt) => conn.writesTo(CHAR.fitnessMachineControlPoint).filter((w) => w[0] === FTMS_OPCODE.setIndoorBikeSimulation);

describe('FTMS sans mode simulation', () => {
  it('convertit la pente en ERG et suit la cadence', async () => {
    const { conn, ctx, clock } = ftmsRig({ simSupported: false });
    const t = new FtmsTrainer();
    await settle(clock, t.attach(conn, ctx));
    conn.notify(CHAR.indoorBikeData, encodeIndoorBikeData({ instantaneousSpeedKmh: 30, instantaneousCadenceRpm: 80 }));
    await settle(clock, t.send(sim(4, 2.5)));
    expect(t.simulatedErgActive).toBe(true);
    // Une seule pente essayée (refusée), puis plus que de l'ERG.
    await settle(clock, t.send(sim(5, 2.5)));
    expect(simWrites(conn)).toHaveLength(1);
    const before = ergWrites(conn).length;
    expect(before).toBeGreaterThan(0);
    await clock.advance(1200);
    conn.notify(CHAR.indoorBikeData, encodeIndoorBikeData({ instantaneousSpeedKmh: 30, instantaneousCadenceRpm: 100 }));
    await settle(clock, Promise.resolve());
    expect(ergWrites(conn).length).toBeGreaterThan(before);
    // Une séance (ERG) reprend la main.
    await settle(clock, t.send({ kind: 'erg', watts: 180 }));
    expect(t.simulatedErgActive).toBe(false);
  });

  it('bascule quand le trainer refuse la pente sans l’avoir annoncé', async () => {
    const { conn, ctx, clock } = ftmsRig({ simSupported: false });
    conn.reads.delete(normalizeUuid(CHAR.fitnessMachineFeature));
    const t = new FtmsTrainer();
    await settle(clock, t.attach(conn, ctx));
    await settle(clock, t.send(sim(2, 2.5)));
    expect(simWrites(conn)).toHaveLength(1);
    expect(t.simulatedErgActive).toBe(true);
  });
});

describe('Zwift Hub', () => {
  it('envoie braquet et pente au trainer une fois le service démarré', async () => {
    const { conn, ctx, clock } = ftmsRig({ simSupported: true, hub: { answers: true } });
    const t = new FtmsTrainer();
    await settle(clock, t.attach(conn, ctx));
    // Première consigne : démarrage du service en fond, pente FTMS en attendant.
    await settle(clock, t.send(sim(3, 34 / 14)));
    expect(simWrites(conn)).toHaveLength(1);
    await clock.advance(100);
    expect(t.zwiftHubState).toBe('active');
    await settle(clock, t.send(sim(3, 50 / 14)));
    expect(simWrites(conn)).toHaveLength(1);
    const cmds = conn.writesTo(ZWIFT_CONTROLLER.syncRx).filter((w) => w[0] === 0x04);
    // Poids, braquet, pente.
    expect(cmds).toHaveLength(3);
    const gear = parseProtobuf(Uint8Array.from(cmds[1]!.slice(1)));
    const physical = parseProtobuf(gear[0]!.bytes!);
    expect(physical[0]).toMatchObject({ field: 2, value: Math.round((50 / 14) * 10000) });
  });

  it('revient à la pente FTMS quand le trainer ne répond pas', async () => {
    const { conn, ctx, clock } = ftmsRig({ simSupported: true, hub: { answers: false } });
    const t = new FtmsTrainer();
    await settle(clock, t.attach(conn, ctx));
    await settle(clock, t.send(sim(3, 2.4)));
    await clock.advance(2500);
    expect(t.zwiftHubState).toBe('failed');
    await settle(clock, t.send(sim(4, 2.4)));
    expect(simWrites(conn)).toHaveLength(2);
  });

  it('abandonne un trainer qui accepte sans appliquer (relevés figés à 0)', async () => {
    const { conn, ctx, clock } = ftmsRig({ simSupported: true, hub: { answers: true } });
    const t = new FtmsTrainer();
    await settle(clock, t.attach(conn, ctx));
    await settle(clock, t.send(sim(1, 2)));
    await clock.advance(100);
    for (const r of [2.2, 2.5, 2.8]) {
      await settle(clock, t.send(sim(1, r)));
      conn.notify(ZWIFT_CONTROLLER.syncTx, encodeZwiftHubSettingsNotification({ gearRatioX10000: 0, inclineX100: 0 }));
    }
    expect(t.zwiftHubState).toBe('notApplied');
    const before = simWrites(conn).length;
    await settle(clock, t.send(sim(2, 3)));
    expect(simWrites(conn).length).toBe(before + 1);
  });
});
