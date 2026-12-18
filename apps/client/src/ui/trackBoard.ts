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
  /** Réserve d'énergie de l'adversaire (0 à 1) : petite jauge sous son nom. */
  energy?: number;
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
  /** Bilan en bandeau : le tableau de gauche s'efface. */
  private banded = false;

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
          `<li class="tb-row${r.me ? ' is-me' : ''}${r.out ? ' is-out' : ''}"><span class="tb-rank">${r.rank}</span><span class="tb-flag">${r.nationality ? flagSvg(r.nationality, 12) : ''}</span><span class="tb-name">${esc(r.name)}${r.energy === undefined ? '' : `<i class="tb-nrj${r.energy < 0.3 ? ' is-low' : ''}" style="--e:${Math.round(Math.max(0, Math.min(1, r.energy)) * 20) * 5}%"></i>`}</span><span class="tb-val">${esc(r.value)}</span></li>`,
      )
      .join('');
    const html =
      `<div class="tb-head"><b class="tb-title">${esc(v.title)}</b><span class="tb-lap">${esc(v.lap)}</span></div>` +
      `<div class="tb-big${v.bell ? ' is-bell' : ''}"><span class="tb-num">${esc(v.big)}</span><span class="tb-unit">${esc(v.bigUnit)}</span>${v.bell ? '<span class="tb-bell" aria-hidden="true">🔔</span>' : ''}</div>` +
      `<div class="tb-info">${esc(v.info)}</div>` +
      (v.danger !== 'none' ? `<div class="tb-danger is-${v.danger}">${esc(v.dangerText)}</div>` : '') +
      `<ol class="tb-rows">${rows}</ol>`;
    if (html !== this.last) this.el.innerHTML = this.last = html;
    this.el.style.display = this.hidden || this.banded ? 'none' : '';
  }

  /** Grande annonce au centre, quelques secondes. `tone` : jaune (info), rouge (élimination), vert (points). */
  announce(text: string, tone: 'info' | 'bad' | 'good' = 'info', ms = 2600): void {
    this.shout.textContent = text;
    this.shout.className = `tb-shout is-on is-${tone}`;
    if (this.shoutTimer) clearTimeout(this.shoutTimer);
    this.shoutTimer = setTimeout(() => (this.shout.className = 'tb-shout'), ms);
  }

  /** Bilan à l'arrivée : podium et ma place, jusqu'à `hideFinal`. `band` : bandeau bas, sous le podium filmé (world/trackStage.ts). */
  showFinal(title: string, podium: TrackBoardRow[], mine: string, band = false): void {
    this.final.classList.toggle('is-band', band);
    this.banded = band;
    if (band) this.el.style.display = 'none';
    const steps = podium
      .slice(0, 3)
      .map((r) => `<div class="tb-step is-p${r.rank}${r.me ? ' is-me' : ''}"><span class="tb-pname">${r.nationality ? flagSvg(r.nationality, 14) : ''} ${esc(r.name)}</span><span class="tb-pval">${esc(r.value)}</span><span class="tb-pblock">${r.rank}</span></div>`);
    // Podium dans l'ordre 2 – 1 – 3.
    const order = steps.length < 3 ? steps.join('') : [steps[1], steps[0], steps[2]].join('');
    this.final.innerHTML = `<h2 class="ab-title">${esc(title)}</h2><p class="ab-sub">${esc(mine)}</p><div class="tb-podium" style="--n:${Math.max(1, steps.length)}">${order}</div>`;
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

/**
 * Cloche du dernier tour, secouée à la main : coups rapprochés, un peu irréguliers, synthétisés (partiels
 * inharmoniques), sur la sortie voix. Assez forte pour passer au-dessus des gradins.
 */
export function ringBell(out: { ctx: BaseAudioContext; dest: AudioNode } | null, strikes = 9): void {
  if (!out) return;
  const { ctx, dest } = out;
  let at = ctx.currentTime + 0.02;
  for (let s = 0; s < strikes; s++) {
    const force = (s % 2 ? 0.75 : 1) * (0.9 + Math.random() * 0.1);
    for (const [ratio, gain, dur] of [[0.5, 0.1, 1.6], [1, 0.34, 1.3], [1.19, 0.14, 1], [2.02, 0.2, 0.8], [2.76, 0.16, 0.6], [5.4, 0.1, 0.3]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = 1040 * ratio;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(gain * force, at + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
      o.connect(g).connect(dest);
      o.start(at);
      o.stop(at + dur + 0.05);
    }
    at += 0.24 + Math.random() * 0.05;
  }
}
