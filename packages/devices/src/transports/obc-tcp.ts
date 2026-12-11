/**
 * Manette OpenBikeControl sur le réseau local (« Direct Connect » des boutons, mDNS `_openbikecontrol._tcp`).
 * Le TCP passe par les mêmes commandes natives que le Direct Connect des home trainers (dircon_connect, dircon_send) ;
 * ici on présente la connexion comme une liaison GATT à trois caractéristiques, pour que le profil Bluetooth
 * (profiles/openbikecontrol.ts) serve tel quel : mêmes octets dans les deux cas.
 */
import { OBC_MESSAGE, OPENBIKECONTROL, splitObcTcpMessages } from '@allezrobert/protocols';
import { toNumberArray, type TauriBridge } from '../tauri.ts';
import type { GattConnection, GattServiceInfo, NotificationHandler } from '../types.ts';

/** Valeur de `address.protocol` des manettes trouvées sur le réseau. */
export const OBC_TCP_PROTOCOL = 'openbikecontrol';

const OBC_SERVICES: readonly GattServiceInfo[] = [
  {
    uuid: OPENBIKECONTROL.service,
    characteristics: [
      { uuid: OPENBIKECONTROL.buttonState, properties: ['notify'] },
      { uuid: OPENBIKECONTROL.haptic, properties: ['write'] },
      { uuid: OPENBIKECONTROL.appInfo, properties: ['write'] },
    ],
  },
];

export class ObcTcpConnection implements GattConnection {
  readonly type = 'gatt' as const;
  readonly deviceId: string;
  readonly services = OBC_SERVICES;
  private readonly bridge: TauriBridge;
  private connectionId: string | undefined;
  private readonly handlers = new Set<NotificationHandler>();
  private readonly disconnectHandlers = new Set<() => void>();
  private unlisteners: Array<() => void> = [];
  private closed = false;

  constructor(bridge: TauriBridge, deviceId: string) {
    this.bridge = bridge;
    this.deviceId = deviceId;
  }

  async open(host: string, port: number): Promise<void> {
    this.unlisteners.push(
      await this.bridge.listen<{ connectionId: string; data: number[] }>('dircon://data', (e) => {
        if (e.payload.connectionId === this.connectionId) this.onData(Uint8Array.from(e.payload.data));
      }),
      await this.bridge.listen<{ connectionId: string }>('dircon://closed', (e) => {
        if (e.payload.connectionId === this.connectionId) this.lost();
      }),
    );
    try {
      this.connectionId = await this.bridge.invoke<string>('dircon_connect', { host, port });
    } catch (e) {
      await this.disconnect();
      throw e;
    }
  }

  /** Paquet reçu : les messages « état des boutons » vont au profil comme une notification Bluetooth. */
  onData(chunk: Uint8Array): void {
    for (const msg of splitObcTcpMessages(chunk)) {
      if (msg[0] !== OBC_MESSAGE.buttonState) continue;
      for (const h of this.handlers) h(msg);
    }
  }

  async read(): Promise<Uint8Array> {
    throw new Error('OpenBikeControl réseau : aucune caractéristique lisible');
  }

  async write(_service: string, _characteristic: string, data: Uint8Array): Promise<void> {
    if (this.closed || !this.connectionId) throw new Error('OpenBikeControl réseau : connexion fermée');
    await this.bridge.invoke<void>('dircon_send', { connectionId: this.connectionId, data: toNumberArray(data) });
  }

  async subscribe(_service: string, characteristic: string, handler: NotificationHandler): Promise<() => Promise<void>> {
    if (characteristic.toLowerCase() !== OPENBIKECONTROL.buttonState) throw new Error('OpenBikeControl réseau : seule l’état des boutons se suit');
    this.handlers.add(handler);
    return async () => {
      this.handlers.delete(handler);
    };
  }

  private lost(): void {
    if (this.closed) return;
    this.closed = true;
    for (const u of this.unlisteners) u();
    this.unlisteners = [];
    for (const h of this.disconnectHandlers) h();
    this.disconnectHandlers.clear();
  }

  async disconnect(): Promise<void> {
    if (this.connectionId && !this.closed) await this.bridge.invoke<void>('dircon_close', { connectionId: this.connectionId }).catch(() => undefined);
    this.lost();
  }

  onDisconnect(handler: () => void): () => void {
    this.disconnectHandlers.add(handler);
    return () => this.disconnectHandlers.delete(handler);
  }
}
