/**
 * Message de mise à jour, le même partout (application de bureau, site, zones) : un gros bloc au centre, le reste de
 * l'écran flouté et inactif, une seule action jaune et « Plus tard ». Un seul à la fois.
 */
import './blocks.css';
import './updateDialog.css';

export interface UpdateDialogText {
  title: string;
  /** Ligne en jaune : numéro de version ou noms des zones. */
  version?: string;
  sub?: string;
  go: string;
  later: string;
}

export interface UpdateDialog {
  /** Téléchargement en cours : texte, et pourcentage s'il est connu ; les boutons sont retirés. */
  busy(text: string, percent?: number): void;
  /** Échec : le message, et les boutons de nouveau là. */
  failed(text: string): void;
  close(): void;
}

let open: HTMLElement | null = null;

/** Un message de mise à jour est-il affiché ? */
export function updateDialogOpen(): boolean {
  return !!open;
}

export function showUpdateDialog(text: UpdateDialogText, on: { go(d: UpdateDialog): void; later(): void }): UpdateDialog {
  open?.remove();
  const before = document.activeElement as HTMLElement | null;
  const el = document.createElement('div');
  el.className = 'ud';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'ud-title');
  el.innerHTML = `<div class="ud-box"><h2 class="ab-title" id="ud-title"></h2><p class="ud-ver"></p><p class="ab-sub" role="status"></p><div class="ud-bar" hidden><i></i></div><div class="ud-act"><button type="button" class="ab-btn" data-ud="later"></button><button type="button" class="ab-btn ab-go" data-ud="go"></button></div></div>`;
  const q = <T extends HTMLElement>(s: string) => el.querySelector(s) as T;
  q('.ab-title').textContent = text.title;
  q('.ud-ver').textContent = text.version ?? '';
  q('.ab-sub').textContent = text.sub ?? '';
  const go = q<HTMLButtonElement>('[data-ud="go"]');
  const later = q<HTMLButtonElement>('[data-ud="later"]');
  go.textContent = text.go;
  later.textContent = text.later;
  const bar = q('.ud-bar');
  const act = q('.ud-act');
  const dialog: UpdateDialog = {
    busy(t, percent) {
      q('.ab-sub').textContent = t;
      act.hidden = true;
      bar.hidden = percent === undefined;
      (bar.firstElementChild as HTMLElement).style.width = `${percent ?? 0}%`;
    },
    failed(t) {
      q('.ab-sub').textContent = t;
      act.hidden = false;
      bar.hidden = true;
      go.focus();
    },
    close() {
      window.removeEventListener('keydown', onKey, true);
      el.remove();
      if (open === el) open = null;
      if (before?.isConnected) before.focus();
    },
  };
  const dismiss = () => {
    dialog.close();
    on.later();
  };
  // Le menu derrière ne reçoit plus le clavier : Tab passe d'un bouton à l'autre, Échap = « Plus tard ».
  const onKey = (e: KeyboardEvent) => {
    if (!el.isConnected) return void window.removeEventListener('keydown', onKey, true);
    e.stopImmediatePropagation();
    if (e.key === 'Escape' && !act.hidden) dismiss();
    else if (e.key === 'Tab' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      (document.activeElement === go ? later : go).focus();
    }
  };
  window.addEventListener('keydown', onKey, true);
  later.addEventListener('click', dismiss);
  go.addEventListener('click', () => on.go(dialog));
  document.body.append(el);
  open = el;
  go.focus();
  return dialog;
}
