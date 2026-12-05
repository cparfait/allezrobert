/**
 * Overlay étendu : le vrai HUD du jeu, rejoué dans la fenêtre overlay (bureau) ou Picture-in-Picture (navigateur)
 * d'après les paquets du miroir (hudMirror.ts). Le HUD est dessiné pour un écran entier : dans une fenêtre plus
 * petite, il est réduit d'un bloc (zoom) pour garder sa disposition.
 */
import { RouteTrack } from '@allezrobert/shared';
import { Hud } from '../hud/hud.ts';
import type { HudFrame, HudInit } from './hudMirror.ts';

/** Taille de référence du HUD : en dessous, tout est réduit d'autant. */
const REF_W = 1500;
const REF_H = 860;

type AnyHud = Record<string, (...a: unknown[]) => unknown> & { destination: unknown; ftp: number };

export class HudReplica {
  readonly root: HTMLElement;
  private hud: Hud | null = null;
  private seq = -1;
  /** Dernier argument rejoué par méthode légère (évite de redessiner la séance ou la montée à chaque image). */
  private keys = new Map<string, string>();

  constructor(
    host: HTMLElement,
    private readonly win: Window = window,
  ) {
    this.root = host.ownerDocument.createElement('div');
    this.root.className = 'hud ovl-hud';
    host.appendChild(this.root);
    this.fit();
    win.addEventListener('resize', () => this.fit());
  }

  /** Réduction d'ensemble quand la fenêtre est plus petite que l'écran de référence. */
  fit(): void {
    const w = this.win.innerWidth;
    const h = this.win.innerHeight;
    const z = Math.min(1, w / REF_W, h / REF_H);
    Object.assign(this.root.style, { zoom: String(z), width: `${w / z}px`, height: `${h / z}px`, inset: 'auto', left: '0', top: '0' });
  }

  /** Parcours reçu : HUD (re)construit si c'est une nouvelle sortie ou si la carte a changé. */
  init(p: HudInit): void {
    if (p.seq === this.seq && this.hud) return;
    this.seq = p.seq;
    this.keys.clear();
    this.root.innerHTML = '';
    this.hud = new Hud(this.root, new RouteTrack(p.route), p.attribution);
    const h = this.hud as unknown as AnyHud;
    for (const [m, args] of p.calls) {
      try {
        h[m]?.(...args);
      } catch {
        /* une carte qui ne se charge pas ne doit pas empêcher le reste */
      }
    }
  }

  /** Une image : appels légers changés, alertes, messages, puis l'état du HUD. Faux si le parcours manque. */
  frame(f: HudFrame): boolean {
    if (!this.hud || f.seq !== this.seq) return false;
    const h = this.hud as unknown as AnyHud;
    for (const [m, args] of [...f.calls, ...f.alerts.map(([k, v]) => [`setAlert:${k}`, [k, v]] as [string, unknown[]])]) {
      const key = JSON.stringify(args);
      if (this.keys.get(m) === key && m !== 'setWorkout') continue;
      this.keys.set(m, key);
      try {
        h[m.split(':')[0] as string]?.(...args);
      } catch {
        /* ignoré : l'image suivante réessaie */
      }
    }
    h.destination = f.destination;
    h.ftp = f.ftp;
    for (const [text, small] of f.toasts) h.toast?.(text, small, false);
    this.hud.update(f.state, f.mass);
    return true;
  }

  /** Plus de sortie : HUD retiré. */
  clear(): void {
    this.hud = null;
    this.seq = -1;
    this.root.innerHTML = '';
  }

  get ready(): boolean {
    return !!this.hud;
  }
}
