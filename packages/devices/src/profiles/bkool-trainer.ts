/**
 * Bkool Smart Pro / Pro 2 / Pro 3 en Bluetooth : données par le Cycling Power Service, commandes par pages FE-C nues
 * (octet 1 = 0x25) sur f03ee002-…. Pas de prise de contrôle ni de réponse à attendre. Voir protocols/src/ble/bkool.ts.
 *
 * Comportement repris d'Incyclist (src/ble/bkool/sensor.ts, licence MIT, © 2021 Incyclist ;
 * voir packages/devices/THIRD_PARTY_NOTICES.md) : le « niveau de résistance » est envoyé comme une pente (niveau / 10).
 */
import type { TrainerCommand } from '@allezrobert/shared';
import {
  BKOOL,
  encodeBkoolTargetPower,
  encodeBkoolTrackResistance,
  encodeBkoolUserConfiguration,
  encodeBkoolWindResistance,
  type FecUserConfiguration,
} from '@allezrobert/protocols';
import { hasCharacteristic } from '../gatt-util.ts';
import type { DeviceLink, GattConnection, Profile, ProfileContext, TrainerControl } from '../types.ts';
import { CpsTrainerStream } from './wahoo-trainer.ts';

/** La liaison porte-t-elle la commande Bkool ? */
export function hasBkoolControl(link: GattConnection): boolean {
  return hasCharacteristic(link, BKOOL.service, BKOOL.control);
}

export interface BkoolTrainerOptions {
  /** Poids envoyés à la connexion (page 0x37). */
  userConfiguration?: FecUserConfiguration;
  wheelCircumferenceM?: number;
}

export class BkoolTrainer implements Profile, TrainerControl {
  readonly name = 'bkool-trainer';
  readonly streaming = true;
  private conn: GattConnection | undefined;
  private ctx: ProfileContext | undefined;
  private readonly stream: CpsTrainerStream;
  private readonly options: BkoolTrainerOptions;
  private lastCmd: TrainerCommand | undefined;
  private windKey: string | undefined;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(options: BkoolTrainerOptions = {}) {
    this.options = options;
    this.stream = new CpsTrainerStream(options.wheelCircumferenceM);
  }

  /** Pas de prise de contrôle : le dernier qui parle gagne (comme en FE-C). */
  get hasControl(): boolean {
    return this.conn !== undefined;
  }

  get lastCommand(): TrainerCommand | undefined {
    return this.lastCmd;
  }

  async attach(link: DeviceLink, ctx: ProfileContext): Promise<void> {
    if (link.type !== 'gatt') throw new Error('Bkool : liaison GATT attendue');
    this.conn = link;
    this.ctx = ctx;
    this.windKey = undefined;
    await this.stream.attach(link, ctx);
    if (this.options.userConfiguration) await this.write(encodeBkoolUserConfiguration(this.options.userConfiguration)).catch(() => undefined);
    if (this.lastCmd) await this.send(this.lastCmd).catch(() => undefined);
  }

  detach(): void {
    this.stream.detach();
    this.conn = undefined;
  }

  async send(command: TrainerCommand): Promise<void> {
    if (command.kind !== 'spindown') this.lastCmd = command;
    const ctx = this.ctx;
    if (!this.conn || !ctx) return;
    switch (command.kind) {
      case 'simulation': {
        const cw = command.cw ?? 0.51;
        const windKmh = (command.windSpeedMs ?? 0) * 3.6;
        const key = `${Math.round(cw * 100)}|${Math.round(windKmh)}`;
        if (key !== this.windKey) {
          this.windKey = key;
          await this.write(encodeBkoolWindResistance({ windResistanceCoefficient: cw, windSpeedKmh: windKmh, draftingFactor: 1 }));
        }
        await this.write(encodeBkoolTrackResistance({ gradePercent: command.gradePercent, crr: command.crr ?? 0.004 }));
        return;
      }
      case 'erg':
        await this.write(encodeBkoolTargetPower(command.watts));
        return;
      case 'resistance':
        await this.write(encodeBkoolTrackResistance({ gradePercent: command.level / 10 }));
        return;
      case 'spindown':
        ctx.emit('calibration', { t: ctx.now(), status: 'unsupported', reason: 'Calibration à faire dans l’appli Bkool' });
        return;
      case 'reset':
        ctx.log('Bkool : pas de commande de remise à zéro, ignorée');
        return;
    }
  }

  /** Une écriture à la fois (Web Bluetooth refuse deux écritures simultanées sur la même caractéristique). */
  private write(page: Uint8Array): Promise<void> {
    const conn = this.conn;
    if (!conn) return Promise.resolve();
    const p = this.chain.then(() => conn.write(BKOOL.service, BKOOL.control, page, false));
    this.chain = p.catch(() => undefined);
    return p;
  }
}
