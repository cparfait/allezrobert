/**
 * Miroir du HUD de la sortie pour l'overlay étendu : le HUD du jeu est enveloppé (Proxy) et chaque appel utile est
 * noté, puis rejoué sur un second HUD dans la fenêtre overlay (hudReplica.ts). Le HUD n'a ainsi rien à savoir de
 * l'overlay, et tout ce qu'il montre en jeu (compteurs, carte, profil, coureurs, séance…) se retrouve par-dessus la
 * vidéo.
 * - Appels « lourds » (carte, graphe, lieux) : envoyés une fois avec le parcours (`HudInit`), renvoyés seulement
 *   quand ils changent (`seq`).
 * - Appels « légers » (séance, montée, masquage, alertes, destination) et dernier `update` : avec chaque image
 *   (`HudFrame`, ~8 fois par seconde).
 */
import type { RouteData } from '@allezrobert/shared';
import type { Hud, HudState } from '../hud/hud.ts';

type Call = [string, unknown[]];

export interface HudInit {
  seq: number;
  route: RouteData;
  attribution: string[];
  calls: Call[];
}

export interface HudFrame {
  seq: number;
  state: HudState;
  mass: number;
  calls: Call[];
  alerts: Array<[string, string | null]>;
  destination: { x: number; z: number } | null;
  ftp: number;
  toasts: Array<[string, boolean]>;
}

/** Une fois pour toutes (ou quand ils changent) : fond de carte, lieux, graphe du monde ouvert. */
const HEAVY = new Set(['setBasemap', 'setPlaces', 'setOpen', 'setLocalMap', 'setMapImage']);
/** À chaque image : dernier appel de chacun. */
const LIGHT = new Set(['setHidden', 'setVisible', 'setStarting', 'setChallenge', 'setWorkout']);

export class HudMirror {
  private seq = 0;
  private route: RouteData | null = null;
  private attribution: string[] = [];
  private heavy = new Map<string, unknown[]>();
  private light = new Map<string, unknown[]>();
  private alerts = new Map<string, string | null>();
  private toasts: Array<[string, boolean]> = [];
  private last: { state: HudState; mass: number } | null = null;
  private target: Hud | null = null;

  /** HUD de la sortie en cours, recopié pour l'overlay. */
  wrap(hud: Hud, route: RouteData, attribution: string[]): Hud {
    this.seq++;
    this.route = route;
    this.attribution = [...attribution];
    this.heavy.clear();
    this.light.clear();
    this.alerts.clear();
    this.toasts = [];
    this.last = null;
    this.target = hud;
    return new Proxy(hud, {
      get: (t, prop, recv) => {
        const v = Reflect.get(t, prop, recv);
        if (typeof v !== 'function' || typeof prop !== 'string') return v;
        // Méthodes appelées sur le vrai HUD (ses appels internes ne repassent pas par ici), puis notées.
        return (...args: unknown[]) => {
          const out = (v as (...a: unknown[]) => unknown).apply(t, args);
          if (this.target === t) this.note(prop, args);
          return out;
        };
      },
      // Écritures (destination, ftp, rappels) : sur le vrai HUD ; destination et FTP sont relues à chaque image.
      set: (t, prop, value) => Reflect.set(t, prop, value),
    });
  }

  /** Fin de la sortie : plus rien à recopier. */
  clear(): void {
    this.target = null;
    this.route = null;
    this.last = null;
  }

  get active(): boolean {
    return !!this.target && !!this.route;
  }

  private note(name: string, args: unknown[]): void {
    if (name === 'update') this.last = { state: args[0] as HudState, mass: args[1] as number };
    else if (HEAVY.has(name)) {
      this.heavy.set(name, args);
      this.seq++;
    } else if (LIGHT.has(name)) this.light.set(name, args);
    else if (name === 'setAlert') this.alerts.set(args[0] as string, (args[1] as string | null) ?? null);
    else if (name === 'toast' && this.toasts.length < 6) this.toasts.push([args[0] as string, !!args[1]]);
  }

  /** Parcours, attributions et appels lourds (null hors sortie). */
  initPacket(): HudInit | null {
    if (!this.route || !this.target) return null;
    return { seq: this.seq, route: this.route, attribution: this.attribution, calls: [...this.heavy] };
  }

  /** Dernière image du HUD (null tant que le HUD n'a rien affiché) ; les messages en attente partent avec elle. */
  framePacket(): HudFrame | null {
    if (!this.target || !this.last) return null;
    const toasts = this.toasts;
    this.toasts = [];
    return {
      seq: this.seq,
      state: this.last.state,
      mass: this.last.mass,
      calls: [...this.light],
      alerts: [...this.alerts],
      destination: this.target.destination,
      ftp: this.target.ftp,
      toasts,
    };
  }
}

/** Miroir unique (une seule sortie à la fois). */
export const hudMirror = new HudMirror();
