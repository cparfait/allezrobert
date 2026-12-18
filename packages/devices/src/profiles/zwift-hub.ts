/**
 * Vitesses virtuelles natives des trainers « Zwift Hub » : à côté du FTMS, le trainer expose le service Zwift
 * (00000001-19ca-… ou 0xFC82). On lui envoie le braquet virtuel et la pente de la route ; c'est lui qui calcule
 * la résistance du rapport. Utilisé par FtmsTrainer ; repli sur le FTMS dès que quelque chose ne va pas.
 *
 * Séquence, garde-fous (poids envoyés une fois et à part, pente jamais nulle, trainer qui accepte sans appliquer)
 * repris d'Incyclist (src/ble/zwift/play/sensor.ts, licence MIT, © 2021 Incyclist ;
 * voir packages/devices/THIRD_PARTY_NOTICES.md). Non essayé sur du vrai matériel.
 */
import {
  ZWIFT_CONTROLLER,
  ZWIFT_HUB_SETTINGS_DATA_ID,
  decodeZwiftHubNotification,
  encodeZwiftHubCommand,
  encodeZwiftHubPair,
  encodeZwiftHubRequest,
  encodeZwiftHubStart,
  zwiftHubInclineX100,
  type ZwiftHubSettings,
} from '@allezrobert/protocols';
import { hasCharacteristic, serviceOf } from '../gatt-util.ts';
import type { GattConnection, ProfileContext } from '../types.ts';

export type ZwiftHubState = 'idle' | 'starting' | 'active' | 'failed' | 'notApplied';

/** Après autant de valeurs différentes envoyées et autant de relevés tous à 0, le trainer est réputé ne rien appliquer. */
const FROZEN_MIN_VALUES = 3;
const FROZEN_MIN_REPORTS = 3;
/** Attente de la réponse « RideOn » puis des premières données (ms). */
const STEP_TIMEOUT_MS = 2000;
/** Relecture des réglages au plus une fois par seconde. */
const SETTINGS_REQUEST_INTERVAL_MS = 1000;

type CheckedField = 'inclineX100' | 'gearRatioX10000';

/** Service Zwift d'une liaison qui porte les trois caractéristiques nécessaires, s'il y en a un. */
export function zwiftHubService(conn: GattConnection): string | undefined {
  const service = serviceOf(conn, ZWIFT_CONTROLLER.syncRx);
  if (!service) return undefined;
  return hasCharacteristic(conn, service, ZWIFT_CONTROLLER.async) && hasCharacteristic(conn, service, ZWIFT_CONTROLLER.syncTx) ? service : undefined;
}

export class ZwiftHub {
  state: ZwiftHubState = 'idle';
  private readonly conn: GattConnection;
  private readonly ctx: ProfileContext;
  private readonly service: string;
  private unsubs: Array<() => Promise<void>> = [];
  private chain: Promise<unknown> = Promise.resolve();
  private waiters: { paired?: () => void; riding?: () => void } = {};
  private weightsSent = false;
  private sentGear: number | undefined;
  private sentIncline: number | undefined;
  private lastRequestAt = -Infinity;
  private checks: Record<CheckedField, { sent: Set<number>; reports: number; nonZero: boolean }> = {
    inclineX100: { sent: new Set(), reports: 0, nonZero: false },
    gearRatioX10000: { sent: new Set(), reports: 0, nonZero: false },
  };
  /** Derniers réglages relus sur le trainer (diagnostic, tests). */
  settings: ZwiftHubSettings | undefined;

  constructor(conn: GattConnection, ctx: ProfileContext, service: string) {
    this.conn = conn;
    this.ctx = ctx;
    this.service = service;
  }

  get active(): boolean {
    return this.state === 'active';
  }

  /** Abonnements, poignée de main, démarrage. Renvoie vrai si le trainer a répondu à chaque étape. */
  async start(): Promise<boolean> {
    if (this.state !== 'idle') return this.state === 'active';
    this.state = 'starting';
    try {
      this.unsubs.push(await this.conn.subscribe(this.service, ZWIFT_CONTROLLER.syncTx, (d) => this.onNotification(d)));
      this.unsubs.push(await this.conn.subscribe(this.service, ZWIFT_CONTROLLER.async, (d) => this.onNotification(d)));
      if (!(await this.step('paired', () => this.write(encodeZwiftHubPair())))) return this.fail('pas de réponse « RideOn »');
      if (!(await this.step('riding', () => this.write(encodeZwiftHubStart())))) return this.fail('pas de données après le démarrage');
      this.state = 'active';
      this.ctx.log('Zwift Hub : vitesses virtuelles du trainer actives');
      return true;
    } catch (e) {
      return this.fail((e as Error).message);
    }
  }

  /** Braquet virtuel (plateau / pignon). Les poids partent une seule fois, dans une commande à part. */
  async setGear(gearRatio: number, totalMassKg: number): Promise<void> {
    if (!this.active) return;
    if (!this.weightsSent) {
      this.weightsSent = true;
      const bike = 10;
      const rider = Math.max(30, totalMassKg - bike);
      await this.write(encodeZwiftHubCommand({ physical: { bikeWeightX100: bike * 100, riderWeightX100: Math.round(rider * 100) } }));
    }
    const x = Math.round(gearRatio * 10000);
    if (x === this.sentGear) return;
    this.sentGear = x;
    this.checks.gearRatioX10000.sent.add(x);
    await this.write(encodeZwiftHubCommand({ physical: { gearRatioX10000: x } }));
    await this.requestSettings();
  }

  /** Pente de la route (%), avec la résistance au roulement et à l'air du vélo virtuel. */
  async setIncline(gradePercent: number, p: { crr?: number; cw?: number; windSpeedMs?: number } = {}): Promise<void> {
    if (!this.active) return;
    const incline = zwiftHubInclineX100(gradePercent);
    if (incline === this.sentIncline) return;
    this.sentIncline = incline;
    this.checks.inclineX100.sent.add(incline);
    await this.write(
      encodeZwiftHubCommand({
        simulation: {
          inclineX100: incline,
          crrX100000: Math.round((p.crr ?? 0.004) * 100000),
          cwaX10000: Math.round((p.cw ?? 0.51) * 10000),
          windX100: Math.round((p.windSpeedMs ?? 0) * 100),
        },
      }),
    );
    await this.requestSettings();
  }

  dispose(): void {
    for (const u of this.unsubs.splice(0)) void u().catch(() => undefined);
    this.waiters = {};
    if (this.state === 'starting' || this.state === 'active') this.state = 'idle';
  }

  private async requestSettings(): Promise<void> {
    const now = this.ctx.now();
    if (now - this.lastRequestAt < SETTINGS_REQUEST_INTERVAL_MS) return;
    this.lastRequestAt = now;
    await this.write(encodeZwiftHubRequest(ZWIFT_HUB_SETTINGS_DATA_ID));
  }

  private fail(reason: string): false {
    this.state = 'failed';
    this.ctx.log(`Zwift Hub : vitesses virtuelles du trainer indisponibles (${reason}), pente FTMS à la place`);
    this.dispose();
    this.state = 'failed';
    return false;
  }

  /** Écrit, puis attend l'événement attendu (au plus STEP_TIMEOUT_MS). */
  private step(event: 'paired' | 'riding', write: () => Promise<void>): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const timer = this.ctx.clock.setTimeout(() => {
        delete this.waiters[event];
        resolve(false);
      }, STEP_TIMEOUT_MS);
      this.waiters[event] = () => {
        this.ctx.clock.clearTimeout(timer);
        delete this.waiters[event];
        resolve(true);
      };
      write().catch(() => {
        this.ctx.clock.clearTimeout(timer);
        delete this.waiters[event];
        resolve(false);
      });
    });
  }

  /** Une écriture à la fois (Web Bluetooth refuse deux écritures simultanées). */
  private write(data: Uint8Array): Promise<void> {
    const p = this.chain.then(() => this.conn.write(this.service, ZWIFT_CONTROLLER.syncRx, data, false));
    this.chain = p.catch(() => undefined);
    return p;
  }

  private onNotification(data: Uint8Array): void {
    let n;
    try {
      n = decodeZwiftHubNotification(data);
    } catch {
      return;
    }
    if (n.kind === 'pairConfirmed') this.waiters.paired?.();
    else if (n.kind === 'ridingData') this.waiters.riding?.();
    else if (n.kind === 'settings') this.onSettings(n.settings);
  }

  /**
   * Certains trainers (Justo 2 après une mise à jour) acceptent les commandes sans les appliquer : leurs réglages
   * restent à 0. On ne conclut qu'après plusieurs valeurs différentes envoyées et plusieurs relevés, tous à 0.
   */
  private onSettings(s: ZwiftHubSettings): void {
    this.settings = s;
    if (this.state !== 'active') return;
    for (const field of ['inclineX100', 'gearRatioX10000'] as const) {
      const c = this.checks[field];
      const reported = s[field];
      if (c.sent.size === 0 || reported === undefined) continue;
      c.reports++;
      if (reported !== 0) c.nonZero = true;
      if (c.sent.size >= FROZEN_MIN_VALUES && c.reports >= FROZEN_MIN_REPORTS && !c.nonZero) {
        this.state = 'notApplied';
        this.ctx.log(`Zwift Hub : le trainer n'applique pas ${field} (relevés à 0), pente FTMS à la place`);
        this.dispose();
        this.state = 'notApplied';
        return;
      }
    }
  }
}
