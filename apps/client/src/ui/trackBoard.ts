import './trackBoard.css';
import { flagSvg } from '@allezrobert/shared';

/**
 * Tableau des épreuves de piste (game/trackEvent.ts) : nom de l'épreuve, tours, cloche du dernier tour, prochaine
 * ligne qui compte, zone de danger de l'élimination, classement en direct (points ou places) ; grandes annonces au
 * centre (dernier tour, éliminé, sprint) et bilan final avec le podium. Style des gros blocs (ui/blocks.css).
 */

export interface TrackBoardRow {
  rank: number;
  name: string;
  nationality?: string;
  /** Valeur à droite (points, « +1 tour », « éliminé »). */
  value: string;
  me: boolean;
  out: boolean;
}

export interface TrackBoardView {
  title: string;
  /** « Tour 7 / 14 » ou « 3 en course ». */
  lap: string;
  /** Tours restants en gros (ou nombre de coureurs restants). */
  big: string;
  bigUnit: string;
  bell: boolean;
  /** Prochaine ligne qui compte. */
  info: string;
  /** Élimination : rien, menace (avant-derniers), dernier. */
  danger: 'none' | 'warn' | 'last';
  dangerText: string;
  rows: TrackBoardRow[];
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class TrackBoard {
  private readonly el = document.createElement('div');
  private readonly shout = document.createElement('div');
  private readonly final = document.createElement('div');
  private last = '';
  private shoutTimer: ReturnType<typeof setTimeout> | null = null;
  /** Masqué (bilan ouvert) : les mises à jour ne le réaffichent pas. */
  private hidden = false;

  constructor(parent: HTMLElement = document.body) {
    this.el.className = 'tb-board';
    // Caché jusqu'au premier état (départ donné).
    this.el.style.display = 'none';
    this.el.setAttribute('aria-live', 'off');
    this.shout.className = 'tb-shout';
    this.final.className = 'tb-final';
    parent.append(this.el, this.shout, this.final);
  }

  set(v: TrackBoardView): void {
    const rows = v.rows
      .map(
        (r) =>
          `<li class="tb-row${r.me ? ' is-me' : ''}${r.out ? ' is-out' : ''}"><span class="tb-rank">${r.rank}</span><span class="tb-flag">${r.nationality ? flagSvg(r.nationality, 12) : ''}</span><span class="tb-name">${esc(r.name)}</span><span class="tb-val">${esc(r.value)}</span></li>`,
      )
      .join('');
    const html =
      `<div class="tb-head"><b class="tb-title">${esc(v.title)}</b><span class="tb-lap">${esc(v.lap)}</span></div>` +
      `<div class="tb-big${v.bell ? ' is-bell' : ''}"><span class="tb-num">${esc(v.big)}</span><span class="tb-unit">${esc(v.bigUnit)}</span>${v.bell ? '<span class="tb-bell" aria-hidden="true">🔔</span>' : ''}</div>` +
      `<div class="tb-info">${esc(v.info)}</div>` +
      (v.danger !== 'none' ? `<div class="tb-danger is-${v.danger}">${esc(v.dangerText)}</div>` : '') +
      `<ol class="tb-rows">${rows}</ol>`;
    if (html !== this.last) this.el.innerHTML = this.last = html;
    this.el.style.display = this.hidden ? 'none' : '';
  }

  /** Grande annonce au centre, quelques secondes. `tone` : jaune (info), rouge (élimination), vert (points). */
  announce(text: string, tone: 'info' | 'bad' | 'good' = 'info', ms = 2600): void {
    this.shout.textContent = text;
    this.shout.className = `tb-shout is-on is-${tone}`;
    if (this.shoutTimer) clearTimeout(this.shoutTimer);
    this.shoutTimer = setTimeout(() => (this.shout.className = 'tb-shout'), ms);
  }

  /** Bilan à l'arrivée : podium et ma place ; reste affiché jusqu'à `hideFinal`. */
  showFinal(title: string, podium: TrackBoardRow[], mine: string): void {
    const steps = podium
      .slice(0, 3)
      .map((r) => `<div class="tb-step is-p${r.rank}${r.me ? ' is-me' : ''}"><span class="tb-pname">${r.nationality ? flagSvg(r.nationality, 14) : ''} ${esc(r.name)}</span><span class="tb-pval">${esc(r.value)}</span><span class="tb-pblock">${r.rank}</span></div>`);
    // Podium dans l'ordre 2 – 1 – 3.
    const order = [steps[1] ?? '', steps[0] ?? '', steps[2] ?? ''].join('');
    this.final.innerHTML = `<h2 class="ab-title">${esc(title)}</h2><p class="ab-sub">${esc(mine)}</p><div class="tb-podium">${order}</div>`;
    this.final.classList.add('is-on');
  }

  hideFinal(): void {
    this.final.classList.remove('is-on');
  }

  setVisible(on: boolean): void {
    this.hidden = !on;
    for (const e of [this.el, this.shout, this.final]) e.style.display = on ? '' : 'none';
  }

  dispose(): void {
    if (this.shoutTimer) clearTimeout(this.shoutTimer);
    this.el.remove();
    this.shout.remove();
    this.final.remove();
  }
}

/** Cloche du dernier tour : trois coups de cloche synthétisés (partiels inharmoniques), sur la sortie voix. */
export function ringBell(out: { ctx: BaseAudioContext; dest: AudioNode } | null, strikes = 3): void {
  if (!out) return;
  const { ctx, dest } = out;
  const t0 = ctx.currentTime + 0.02;
  for (let s = 0; s < strikes; s++) {
    const at = t0 + s * 0.42;
    for (const [ratio, gain] of [[1, 0.32], [2.76, 0.16], [5.4, 0.08], [8.93, 0.04]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = 880 * ratio;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(gain, at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0008, at + 1.4 / Math.sqrt(ratio));
      o.connect(g).connect(dest);
      o.start(at);
      o.stop(at + 1.5);
    }
  }
}
