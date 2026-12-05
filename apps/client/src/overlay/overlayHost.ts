/**
 * Côté jeu : ouvre l'overlay par-dessus une vidéo et le nourrit ~4 fois par seconde.
 * - App de bureau : fenêtre native transparente et toujours au premier plan (overlay.rs, overlay.html).
 * - Navigateur (Chrome, Edge) : fenêtre Document Picture-in-Picture, toujours au premier plan mais opaque, sans
 *   verrou ; elle s'ouvre seulement sur un geste (touche, clic). Sans ces deux moyens, l'overlay n'est pas proposé.
 * La sortie continue de tourner fenêtre du jeu cachée ou réduite (BackgroundClock), donc la séance ERG aussi.
 */
import hudCss from '../hud/hud.css?inline';
import overlayCss from './overlay.css?inline';
import { inDesktop, invoke, listen } from '../platform/desktop.ts';
import { hudMirror } from './hudMirror.ts';
import type { OverlayAct } from '@allezrobert/shared';
import { overlayDemo, type OverlayDemo } from './overlayDemo.ts';
import type { OverlayLang, OverlayProfile, OverlayState } from './overlayModel.ts';
import { OVERLAY_SIZE, OverlayView } from './overlayView.ts';

/** ~8 mises à jour par seconde : le HUD de la version étendue reste fluide. */
const PUSH_MS = 125;
/** Profils (graphique de séance, trajet, puissance réelle) renvoyés toutes les PROFILE_EVERY mises à jour (~5 s). */
const PROFILE_EVERY = 40;
const COMPACT_KEY = 'ar.overlay.compact';
/** Durée de l'essai sans sortie (bouton « Tester »). */
const DEMO_MS = 90_000;

interface PipWindow extends Window {
  close(): void;
}
interface DocumentPip {
  requestWindow(opts: { width: number; height: number }): Promise<PipWindow>;
  window: PipWindow | null;
}

const docPip = (): DocumentPip | undefined => (window as unknown as { documentPictureInPicture?: DocumentPip }).documentPictureInPicture;

/** Overlay possible ici (app de bureau, ou navigateur avec Document Picture-in-Picture). */
export function overlayAvailable(): boolean {
  return inDesktop || !!docPip();
}

export class OverlayHost {
  /** État de la sortie en cours ; null hors sortie (l'overlay attend). */
  provider: (() => OverlayState) | null = null;
  /** Profils lourds de la sortie en cours. */
  profileProvider: (() => OverlayProfile | null) | null = null;
  /** Ouvert ou fermé (pour l'appli compagnon et le menu pause). */
  onChange?: (open: boolean) => void;
  lang: OverlayLang = 'fr';
  private opened = false;
  private pip: PipWindow | null = null;
  private view: OverlayView | null = null;
  private n = 0;
  private lastKey = '';
  /** Verrou de la fenêtre de bureau (su par overlay_status toutes les ~2 s, et tout de suite après une commande). */
  private locked = false;
  /** Essai en cours (séance simulée), tant qu'aucune sortie ne nourrit l'overlay. */
  private demo: { sim: OverlayDemo; until: number } | null = null;
  /** Parcours du HUD déjà envoyé (-1 : à renvoyer avec la prochaine image). */
  private hudSeq = -1;

  constructor() {
    setInterval(() => this.push(), PUSH_MS);
    // La fenêtre overlay (re)chargée redemande le parcours du HUD.
    if (inDesktop) void listen('overlay:need-hud', () => (this.hudSeq = -1)).catch(() => undefined);
  }

  get isOpen(): boolean {
    return this.opened;
  }

  /** Essai en cours ? */
  get testing(): boolean {
    return !!this.demo && performance.now() < this.demo.until;
  }

  /**
   * Bouton « Tester » : ouvre l'overlay et y joue une séance simulée en accéléré (~1 min 30), pour voir l'affichage
   * sans rouler. Une sortie qui démarre reprend la main.
   */
  async test(ftp?: number, hidden: string[] = []): Promise<void> {
    this.demo = { sim: overlayDemo(this.lang, ftp, hidden), until: performance.now() + DEMO_MS };
    this.n = 0;
    if (!this.opened) await this.open();
    else this.push();
  }

  /** Arrête l'essai (l'overlay revient à « Aucune sortie en cours »). */
  stopTest(): void {
    this.demo = null;
  }

  /** Ce que voit l'appli compagnon : ouvert, et s'il l'est, compacte et verrouillé. */
  pairState(): { overlay: boolean; overlayCompact?: boolean; overlayLocked?: boolean } {
    if (!this.opened) return { overlay: false };
    return { overlay: true, overlayCompact: localStorage.getItem(COMPACT_KEY) === '1', overlayLocked: this.locked };
  }

  /** Pilotage de l'overlay ouvert depuis l'appli compagnon (ouvert d'abord s'il ne l'est pas). */
  async command(act: OverlayAct): Promise<void> {
    if (!this.opened) await this.open().catch(() => undefined);
    if (!this.opened) return;
    if (inDesktop) {
      await invoke('overlay_command', { act }).catch(() => undefined);
      if (act === 'lock') this.locked = !this.locked;
      if (act === 'mode') localStorage.setItem(COMPACT_KEY, localStorage.getItem(COMPACT_KEY) === '1' ? '0' : '1');
      this.onChange?.(true);
      return;
    }
    const view = this.view;
    const w = this.pip;
    if (!view || !w) return;
    if (act === 'alpha') view.nextAlpha();
    else if (act === 'mode') {
      const on = !view.compact;
      localStorage.setItem(COMPACT_KEY, on ? '1' : '0');
      view.setCompact(on);
      view.resize(w.innerWidth, w.innerHeight);
    }
    // Pas de verrou dans la fenêtre du navigateur.
  }

  /** Ouvre (`true`), ferme (`false`) ou bascule (sans valeur) — commande de l'appli compagnon. */
  async request(open?: boolean): Promise<void> {
    const want = open ?? !this.opened;
    if (want === this.opened) return;
    await this.toggle().catch(() => undefined);
  }

  /** Ouvre ou ferme ; renvoie l'état obtenu. */
  async toggle(): Promise<boolean> {
    if (this.opened) await this.close();
    else await this.open();
    return this.opened;
  }

  async open(): Promise<void> {
    if (this.opened) return;
    const compact = localStorage.getItem(COMPACT_KEY) === '1';
    const size = compact ? OVERLAY_SIZE.compact : OVERLAY_SIZE.extended;
    if (inDesktop) {
      await invoke('overlay_open', { width: size.w, height: size.h });
    } else {
      const dp = docPip();
      if (!dp) return;
      const w = await dp.requestWindow({ width: size.w, height: size.h });
      const style = w.document.createElement('style');
      style.textContent = `${hudCss}\n${overlayCss}\nhtml, body { margin: 0; height: 100%; overflow: hidden; background: #0a0e16; }`;
      w.document.head.appendChild(style);
      w.document.title = 'Allez Robert !';
      const view = new OverlayView(w.document.body, {
        pip: true,
        lang: this.lang,
        compact,
        onNeedHud: () => (this.hudSeq = -1),
        onAction: (a) => {
          if (a === 'close') w.close();
          else if (a === 'game') window.focus();
          else if (a === 'mode') {
            const on = !view.compact;
            localStorage.setItem(COMPACT_KEY, on ? '1' : '0');
            view.setCompact(on);
            const s = on ? OVERLAY_SIZE.compact : OVERLAY_SIZE.extended;
            try {
              w.resizeTo(s.w, s.h);
            } catch {
              /* le navigateur peut refuser hors geste : la taille reste, l'affichage s'adapte. */
            }
            view.resize(w.innerWidth, w.innerHeight);
          }
        },
      });
      const fit = () => view.resize(w.innerWidth, w.innerHeight);
      fit();
      w.addEventListener('resize', fit);
      w.addEventListener('pagehide', () => {
        if (this.pip !== w) return;
        this.pip = null;
        this.view = null;
        this.setOpen(false);
      });
      this.pip = w;
      this.view = view;
    }
    this.n = 0;
    this.hudSeq = -1;
    this.setOpen(true);
    this.push();
  }

  async close(): Promise<void> {
    this.demo = null;
    if (inDesktop) await invoke('overlay_close').catch(() => undefined);
    else this.pip?.close();
    this.pip = null;
    this.view = null;
    this.setOpen(false);
  }

  private setOpen(on: boolean): void {
    if (on === this.opened) return;
    this.opened = on;
    this.onChange?.(on);
  }

  /** État envoyé quand aucune sortie n'est en cours. */
  private idle(): OverlayState {
    return { phase: 'idle', lang: this.lang, title: '', watts: 0, cadence: 0, speedKmh: 0, elapsedS: 0, distM: 0, ftp: 1, workout: null, route: null };
  }

  private push(): void {
    if (!this.opened) return;
    let s: OverlayState;
    try {
      if (this.demo && (this.provider || performance.now() > this.demo.until)) this.demo = null;
      s = this.provider?.() ?? this.demo?.sim.state() ?? this.idle();
    } catch {
      s = this.idle();
    }
    // Profils seulement toutes les ~5 s, ou dès qu'une sortie commence (titre changé).
    if (s.phase !== 'idle' && (this.n % PROFILE_EVERY === 0 || s.title !== this.lastKey)) {
      const profile = (this.provider ? this.profileProvider?.() : this.demo?.sim.profile()) ?? null;
      if (profile) s = { ...s, profile };
      this.lastKey = s.title;
    }
    // Version étendue : le vrai HUD de la sortie (parcours d'abord, puis une image à chaque fois).
    if (s.phase !== 'idle' && !this.demo && hudMirror.active && localStorage.getItem(COMPACT_KEY) !== '1') {
      const frame = hudMirror.framePacket();
      if (frame) {
        s = { ...s, hud: frame };
        if (frame.seq !== this.hudSeq) {
          const init = hudMirror.initPacket();
          if (init) s.hudInit = init;
          this.hudSeq = frame.seq;
        }
      }
    }
    this.n++;
    if (inDesktop) {
      void invoke('overlay_push', { state: s }).catch(() => undefined);
      // Fermé, verrouillé ou agrandi depuis ses propres boutons : on le sait toutes les ~2 s.
      if (this.n % 8 === 0)
        void invoke<{ open: boolean; locked: boolean }>('overlay_status').then((st) => {
          if (!st.open) return this.setOpen(false);
          if (st.locked !== this.locked) {
            this.locked = st.locked;
            this.onChange?.(true);
          }
        }, () => undefined);
    } else this.view?.update(s);
  }
}

/** Overlay unique du jeu. */
export const overlay = new OverlayHost();
