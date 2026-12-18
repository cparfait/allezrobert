/**
 * Wahoo KICKR / SNAP / CORE sans FTMS : données par la mesure Cycling Power, commandes par le Trainer Control Point
 * propriétaire (a026e005-…, dans le service 0x1818). Voir protocols/src/ble/wahoo-trainer.ts.
 *
 * Comportement repris d'Incyclist (src/ble/wahoo/sensor.ts, licence MIT, © 2021 Incyclist ;
 * voir packages/devices/THIRD_PARTY_NOTICES.md) : déverrouillage avant toute commande, mode simulation envoyé
 * avant la première pente, au moins 2 s entre deux consignes ERG, et un délai court sur chaque réponse attendue
 * car le KICKR SNAP ne répond pas toujours (une réponse manquante ne bloque que cette commande).
 */
import type { TrainerCommand } from '@allezrobert/shared';
import {
  CHAR,
  CrankCadenceCalculator,
  SERVICE,
  WAHOO_ERG_MIN_INTERVAL_MS,
  WAHOO_OPCODE,
  WAHOO_TRAINER,
  WheelSpeedCalculator,
  encodeWahooErg,
  encodeWahooGrade,
  encodeWahooResistance,
  encodeWahooSimMode,
  encodeWahooUnlock,
  encodeWahooWindSpeed,
  parseCyclingPowerMeasurement,
  parseWahooResponse,
} from '@allezrobert/protocols';
import { hasCharacteristic } from '../gatt-util.ts';
import type { DeviceLink, GattConnection, Profile, ProfileContext, TrainerControl } from '../types.ts';

/**
 * Mesure CPS d'un home trainer sans FTMS (Wahoo, Bkool) : publiée comme données « trainer » (puissance, cadence,
 * vitesse de roue), pour que le jeu la traite comme celle d'un trainer et non d'un capteur de puissance.
 */
export class CpsTrainerStream {
  private readonly cadence = new CrankCadenceCalculator();
  private readonly wheel: WheelSpeedCalculator;
  private ctx: ProfileContext | undefined;

  constructor(wheelCircumferenceM = 2.105) {
    this.wheel = new WheelSpeedCalculator(2048, wheelCircumferenceM);
  }

  async attach(link: GattConnection, ctx: ProfileContext): Promise<void> {
    this.ctx = ctx;
    this.cadence.reset();
    this.wheel.reset();
    await link.subscribe(SERVICE.cyclingPower, CHAR.cyclingPowerMeasurement, (d) => this.onMeasurement(d));
  }

  detach(): void {
    this.ctx = undefined;
  }

  private onMeasurement(data: Uint8Array): void {
    const ctx = this.ctx;
    if (!ctx) return;
    let m;
    try {
      m = parseCyclingPowerMeasurement(data);
    } catch {
      return;
    }
    const t = ctx.now();
    const cadence = m.cumulativeCrankRevolutions !== undefined && m.lastCrankEventTime !== undefined
      ? this.cadence.update(m.cumulativeCrankRevolutions, m.lastCrankEventTime, t)
      : undefined;
    const speedKmh = m.cumulativeWheelRevolutions !== undefined && m.lastWheelEventTime !== undefined
      ? this.wheel.update(m.cumulativeWheelRevolutions, m.lastWheelEventTime, t)
      : undefined;
    ctx.emit('trainer', {
      t,
      watts: m.instantaneousPowerW,
      ...(cadence !== undefined ? { cadence } : {}),
      ...(speedKmh !== undefined ? { speedKmh } : {}),
    });
  }
}

/** Le Cycling Power Service porte-t-il la commande Wahoo ? */
export function hasWahooControlPoint(link: GattConnection): boolean {
  return hasCharacteristic(link, SERVICE.cyclingPower, WAHOO_TRAINER.controlPoint);
}

export interface WahooTrainerOptions {
  /** Attente d'une réponse (ms). Défaut 800 ; 10 000 pour le déverrouillage. */
  responseTimeoutMs?: number;
  wheelCircumferenceM?: number;
}

interface Pending {
  bytes: Uint8Array;
  opCode: number;
  key: string | undefined;
  timeoutMs: number;
  resolve: (ok: boolean) => void;
}

export class WahooTrainer implements Profile, TrainerControl {
  readonly name = 'wahoo-trainer';
  readonly streaming = true;
  private conn: GattConnection | undefined;
  private ctx: ProfileContext | undefined;
  private readonly stream: CpsTrainerStream;
  private readonly responseTimeoutMs: number;
  private queue: Pending[] = [];
  private inflight: (Pending & { timer: unknown }) | undefined;
  private unlocked = false;
  private lastCmd: TrainerCommand | undefined;
  /** Réglages du mode simulation envoyés (clé), undefined hors mode simulation. */
  private simKey: string | undefined;
  private windKey: number | undefined;
  private lastErgAt = -Infinity;
  private ergTimer: unknown;
  private generation = 0;

  constructor(options: WahooTrainerOptions = {}) {
    this.responseTimeoutMs = options.responseTimeoutMs ?? 800;
    this.stream = new CpsTrainerStream(options.wheelCircumferenceM);
  }

  get hasControl(): boolean {
    return this.unlocked;
  }

  get lastCommand(): TrainerCommand | undefined {
    return this.lastCmd;
  }

  async attach(link: DeviceLink, ctx: ProfileContext): Promise<void> {
    if (link.type !== 'gatt') throw new Error('Wahoo : liaison GATT attendue');
    this.conn = link;
    this.ctx = ctx;
    this.unlocked = false;
    this.simKey = undefined;
    this.windKey = undefined;
    const gen = ++this.generation;
    await this.stream.attach(link, ctx);
    await link.subscribe(SERVICE.cyclingPower, WAHOO_TRAINER.controlPoint, (d) => this.onResponse(d));
    await this.unlock();
    if (gen === this.generation && this.lastCmd && this.lastCmd.kind !== 'spindown' && this.lastCmd.kind !== 'reset') {
      ctx.log('Wahoo : renvoi de la dernière consigne après (re)connexion');
      await this.send(this.lastCmd).catch(() => undefined);
    }
  }

  detach(): void {
    this.generation++;
    this.stream.detach();
    if (this.ergTimer !== undefined) this.ctx?.clock.clearTimeout(this.ergTimer);
    this.ergTimer = undefined;
    if (this.inflight) {
      this.ctx?.clock.clearTimeout(this.inflight.timer);
      this.inflight.resolve(false);
      this.inflight = undefined;
    }
    for (const q of this.queue.splice(0)) q.resolve(false);
    this.unlocked = false;
    this.conn = undefined;
  }

  private async unlock(): Promise<boolean> {
    if (this.unlocked) return true;
    this.unlocked = await this.enqueue(encodeWahooUnlock(), WAHOO_OPCODE.unlock, undefined, 10000);
    if (!this.unlocked) this.ctx?.log('Wahoo : déverrouillage sans réponse, nouvelle tentative à la prochaine consigne');
    return this.unlocked;
  }

  async send(command: TrainerCommand): Promise<void> {
    if (command.kind !== 'spindown') this.lastCmd = command;
    const ctx = this.ctx;
    if (!this.conn || !ctx) return;
    if (!(await this.unlock())) return;
    switch (command.kind) {
      case 'simulation': {
        const massKg = command.virtualGear?.totalMassKg ?? 85;
        const crr = command.crr ?? 0.004;
        const cw = command.cw ?? 0.51;
        const key = `${Math.round(massKg * 100)}|${Math.round(crr * 10000)}|${Math.round(cw * 1000)}`;
        if (key !== this.simKey) {
          await this.enqueue(encodeWahooSimMode({ massKg, crr, cw }), WAHOO_OPCODE.setSimMode, 'mode');
          this.simKey = key;
        }
        const wind = Math.round((command.windSpeedMs ?? 0) * 1000);
        if (wind !== this.windKey) {
          await this.enqueue(encodeWahooWindSpeed(command.windSpeedMs ?? 0), WAHOO_OPCODE.setSimWindSpeed, 'wind');
          this.windKey = wind;
        }
        await this.enqueue(encodeWahooGrade(command.gradePercent), WAHOO_OPCODE.setSimGrade, 'target');
        return;
      }
      case 'erg': {
        this.simKey = undefined;
        // Au moins 2 s entre deux consignes ERG : la dernière demandée part à l'échéance.
        const wait = this.lastErgAt + WAHOO_ERG_MIN_INTERVAL_MS - ctx.now();
        if (wait > 0) {
          if (this.ergTimer === undefined) {
            const gen = this.generation;
            this.ergTimer = ctx.clock.setTimeout(() => {
              this.ergTimer = undefined;
              if (gen !== this.generation || this.lastCmd?.kind !== 'erg') return;
              void this.send(this.lastCmd).catch(() => undefined);
            }, wait);
          }
          return;
        }
        this.lastErgAt = ctx.now();
        await this.enqueue(encodeWahooErg(command.watts), WAHOO_OPCODE.setErgMode, 'target');
        return;
      }
      case 'resistance':
        this.simKey = undefined;
        await this.enqueue(encodeWahooResistance(command.level), WAHOO_OPCODE.setResistanceMode, 'target');
        return;
      case 'spindown':
        ctx.emit('calibration', { t: ctx.now(), status: 'unsupported', reason: 'Calibration à faire dans l’appli Wahoo' });
        return;
      case 'reset':
        ctx.log('Wahoo : pas de commande de remise à zéro, ignorée');
        return;
    }
  }

  /** Commandes en attente (diagnostic, tests). */
  get pendingCommands(): number {
    return this.queue.length + (this.inflight ? 1 : 0);
  }

  /** Met la commande en file ; résout vrai si le trainer l'accepte, faux sur refus ou sans réponse. */
  private enqueue(bytes: Uint8Array, opCode: number, key: string | undefined, timeoutMs = this.responseTimeoutMs): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (key !== undefined) {
        const idx = this.queue.findIndex((q) => q.key === key);
        if (idx >= 0) this.queue.splice(idx, 1)[0]!.resolve(false);
      }
      this.queue.push({ bytes, opCode, key, timeoutMs, resolve });
      this.pump();
    });
  }

  private pump(): void {
    const conn = this.conn;
    const ctx = this.ctx;
    if (this.inflight || !conn || !ctx) return;
    const next = this.queue.shift();
    if (!next) return;
    const finish = (ok: boolean) => {
      if (this.inflight?.timer !== timer) return;
      ctx.clock.clearTimeout(timer);
      this.inflight = undefined;
      next.resolve(ok);
      this.pump();
    };
    const timer = ctx.clock.setTimeout(() => {
      ctx.log(`Wahoo : pas de réponse à l'op code 0x${next.opCode.toString(16)}`);
      finish(false);
    }, next.timeoutMs);
    this.inflight = { ...next, timer };
    conn.write(SERVICE.cyclingPower, WAHOO_TRAINER.controlPoint, next.bytes, true).catch((e: unknown) => {
      ctx.log(`Wahoo : écriture refusée (${(e as Error).message})`);
      finish(false);
    });
  }

  private onResponse(data: Uint8Array): void {
    let r;
    try {
      r = parseWahooResponse(data);
    } catch {
      return;
    }
    const cur = this.inflight;
    if (!cur || cur.opCode !== r.opCode) return;
    this.ctx?.clock.clearTimeout(cur.timer);
    this.inflight = undefined;
    if (!r.ok) this.ctx?.warn('command-failed', `Wahoo : commande 0x${r.opCode.toString(16)} refusée`);
    cur.resolve(r.ok);
    this.pump();
  }
}
