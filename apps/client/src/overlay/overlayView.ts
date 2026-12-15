/**
 * Affichage de l'overlay : construit une fois dans `root`, puis mis à jour à chaque `OverlayState`.
 * Sert à la fenêtre de l'app de bureau (overlayPage.ts) comme à la fenêtre Picture-in-Picture du web
 * (overlayHost.ts), qui n'a ni transparence ni verrou.
 */
import { tx, txAll } from '../i18n/index.ts';
import { HudReplica } from './hudReplica.ts';
import { OVERLAY_ZONE_COLORS, climbAhead, fmt1, fmtClock, gradeColor, zoneColor, type OverlayLang, type OverlayProfile, type OverlayState, type OverlayWorkoutRow } from './overlayModel.ts';

export type OverlayAction = 'mode' | 'lock' | 'unlock' | 'game' | 'close';

/** Tailles de référence (px logiques) : le texte vaut 16 px à cette taille et grandit avec la fenêtre. */
export const OVERLAY_SIZE = { extended: { w: 1280, h: 720 }, compact: { w: 620, h: 86 } } as const;
/** Taille de référence du texte de la version étendue sans HUD (attente, essai, Picture-in-Picture d'avant). */
const TEXT_REF = { w: 380, h: 330 };

const ALPHAS = [0.35, 0.62, 0.85];
const ALPHA_KEY = 'ar.overlay.alpha';

const T = {
  fr: { target: 'Cible ERG', inTarget: '✓ dans la cible', up: (w: number) => `▲ monte de ${w} W`, down: (w: number) => `▼ baisse de ${w} W`, hr: 'FC', cad: 'Cadence', time: 'Temps', elapsed: 'écoulé', left: 'restant', done: 'parcourus', toGo: 'restants', lap: 'Tour', grade: 'Pente', wait: 'Aucune sortie en cours — lance une sortie dans le jeu', paused: 'Pause', stale: 'Le jeu n’est pas lancé ou ne répond plus', mode: 'Compacte / étendue', bg: 'Fond plus ou moins opaque', lock: 'Verrouiller : les clics passent à la vidéo', unlock: 'Déverrouiller', game: 'Revenir au jeu', close: 'Fermer l’overlay' },
  en: { target: 'ERG target', inTarget: '✓ on target', up: (w: number) => tx`▲ up ${w} W`, down: (w: number) => tx`▼ down ${w} W`, hr: 'HR', cad: 'Cadence', time: 'Time', elapsed: 'elapsed', left: 'left', done: 'done', toGo: 'to go', lap: 'Lap', grade: 'Grade', wait: 'No ride in progress — start a ride in the game', paused: 'Paused', stale: 'The game is not responding', mode: 'Compact / extended', bg: 'Background opacity', lock: 'Lock: clicks go through to the video', unlock: 'Unlock', game: 'Back to the game', close: 'Close the overlay' },
};

const svg = (p: string, extra = ''): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${p}</svg>`;
const LOCK = svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>');

/** Échelle verticale d'une séance (W) : la barre la plus haute touche presque le haut, la ligne FTP toujours visible. */
export function workoutScale(rows: readonly OverlayWorkoutRow[], ftp: number): number {
  const peak = rows.reduce((m, r) => Math.max(m, r[2], r[3]), 0);
  return Math.max(1.12 * ftp, peak * 1.06);
}

/**
 * Graphique de séance : barres arrondies par zone sur la silhouette du profil, ligne FTP, puissance réelle et curseur
 * (comme les cartes de séances, ui/workoutStudio.ts). `nBars` : nombre de barres visé.
 */
export function workoutPlotHtml(rows: readonly OverlayWorkoutRow[], ftp: number, nBars: number): string {
  const total = rows.reduce((s, r) => s + r[1], 0) || 1;
  const pmax = workoutScale(rows, ftp);
  const ch = Math.max(20, total / nBars);
  const bars: string[] = [];
  const sil: string[] = ['0,100'];
  const sy = (p: number) => (100 - Math.min(100, (p / pmax) * 100 + 6)).toFixed(1);
  for (const [t, d, a, b, rest] of rows) {
    const n = Math.max(1, Math.min(40, Math.round(d / ch)));
    for (let i = 0; i < n; i++) {
      const p = a + (b - a) * ((i + 0.5) / n);
      const end = Math.round(t + (d * (i + 1)) / n);
      bars.push(`<i class="bar${rest ? ' rest' : ''}" data-end="${end}" style="flex:${Math.max(1, Math.round(d / n))};height:${((Math.min(p, pmax) / pmax) * 100).toFixed(1)}%;--c:${zoneColor(p, ftp)}"></i>`);
    }
    sil.push(`${((t / total) * 100).toFixed(2)},${sy(a)}`, `${(((t + d) / total) * 100).toFixed(2)},${sy(b)}`);
  }
  sil.push('100,100');
  return `<svg class="sil" viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="${sil.join(' ')}"/></svg><span class="bars">${bars.join('')}</span><i class="ftp" style="bottom:${((ftp / pmax) * 100).toFixed(1)}%"><span>FTP</span></i><svg class="real" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points=""/></svg><i class="cur"></i>`;
}

/** Ligne de la puissance réelle sur le graphique de séance (points d'une polyline en coordonnées 0–100). */
export function tracePoints(trace: readonly number[], stepS: number, totalS: number, pmax: number): string {
  const total = Math.max(totalS, 1);
  return trace.map((w, i) => `${((Math.min(total, i * stepS + stepS / 2) / total) * 100).toFixed(2)},${(100 - Math.min(100, (w / pmax) * 100)).toFixed(1)}`).join(' ');
}

/** Profil du trajet : altitude remplie, colorée par la pente de chaque tronçon. */
export function routePlotHtml(profile: readonly number[]): string {
  if (profile.length < 4) return '';
  const d0 = profile[0]!;
  const d1 = profile[profile.length - 2]!;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 1; i < profile.length; i += 2) {
    lo = Math.min(lo, profile[i]!);
    hi = Math.max(hi, profile[i]!);
  }
  // Une route plate ne doit pas ressembler à une montagne : au moins 40 m d'écart vertical.
  const span = Math.max(40, hi - lo);
  const base = lo - span * 0.15;
  const top = base + span * 1.3;
  const X = (d: number) => (((d - d0) / Math.max(1, d1 - d0)) * 100).toFixed(2);
  const Y = (a: number) => (100 - ((a - base) / (top - base)) * 100).toFixed(1);
  const segs: string[] = [];
  const line: string[] = [];
  for (let i = 0; i + 2 < profile.length; i += 2) {
    const [da, aa, db, ab] = [profile[i]!, profile[i + 1]!, profile[i + 2]!, profile[i + 3]!];
    const g = db > da ? ((ab - aa) / (db - da)) * 100 : 0;
    segs.push(`<polygon data-end="${Math.round(db)}" fill="${gradeColor(g)}" points="${X(da)},100 ${X(da)},${Y(aa)} ${X(db)},${Y(ab)} ${X(db)},100"/>`);
    line.push(`${X(da)},${Y(aa)}`);
  }
  line.push(`${X(d1)},${Y(profile[profile.length - 1]!)}`);
  return `<svg class="route" viewBox="0 0 100 100" preserveAspectRatio="none">${segs.join('')}<polyline points="${line.join(' ')}"/></svg><span class="grade"></span><i class="cur"></i>`;
}

/** Écart à la cible ERG : dans ±5 % = « ok ». */
export function targetDeviation(watts: number, target: number): { tone: 'ok' | 'lo' | 'hi'; deltaW: number; ratio: number } {
  const ratio = watts / Math.max(1, target);
  return { tone: Math.abs(ratio - 1) <= 0.05 ? 'ok' : ratio < 1 ? 'lo' : 'hi', deltaW: Math.round(watts - target), ratio };
}

function shell(lang: OverlayLang, pip: boolean): string {
  const L = txAll(T[lang]);
  const cell = (cls: string, icon: string, k: string) => `<div class="cell ${cls}"><div class="k">${icon}${k}</div><b class="v-${cls}">–</b></div>`;
  return `<div class="glass"></div>
    <div class="head" data-drag>
      <span class="ttl"><i></i><span class="v-title"></span></span>
      <button type="button" data-act="alpha" title="${L.bg}">${svg('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>')}</button>
      <button type="button" data-act="mode" title="${L.mode}">${svg('<path d="M4 9h16M4 15h16"/>')}</button>
      ${pip ? '' : `<button type="button" data-act="lock" title="${L.lock}">${LOCK}</button>`}
      <button type="button" data-act="game" title="${L.game}">${svg('<rect x="3" y="5" width="18" height="13" rx="2"/><path d="M9 21h6"/>')}</button>
      <button type="button" data-act="close" title="${L.close}">${svg('<path d="M6 6l12 12M18 6L6 18"/>', ' stroke-width="2.4"')}</button>
    </div>
    ${pip ? '' : `<button type="button" class="unlock" data-act="unlock" title="${L.unlock}">${LOCK}</button>`}
    <div class="wait">${L.wait}</div>
    <div class="badge"></div>
    <div class="body">
      <div class="pw">
        <div class="big"><b class="v-w">–</b><small>W</small></div>
        <div class="tgt"><div class="lbl">${L.target}</div><b class="v-t">–</b><small> W</small><br /><span class="dev"></span></div>
      </div>
      <div class="gauge"><span class="band"></span><span class="mark"></span></div>
      <div class="stepwrap">
        <div class="step"><b class="rem v-rem">0:00</b><div class="what"><strong class="v-step"></strong><span class="v-next"></span></div></div>
        <div class="sbar"><i></i></div>
      </div>
      <div class="cells">
        ${cell('hr', '<svg viewBox="0 0 24 24" fill="#ef4444"><path d="M12 21s-7.5-4.6-9.3-9.4C1.4 8 3.6 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.7 1.2-1.6 2.8-2.7 4.8-2.7 3.6 0 5.8 3.5 4.5 7.1C19.5 16.4 12 21 12 21z"/></svg>', L.hr)}
        ${cell('cad', '<svg viewBox="0 0 24 24" fill="none" stroke="#93c5fd" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 12l4-3"/></svg>', L.cad)}
        ${cell('kmh', '<svg viewBox="0 0 24 24" fill="none" stroke="#86efac" stroke-width="2.2" stroke-linecap="round"><path d="M4 16a8 8 0 0 1 16 0"/><path d="M12 16l4-5"/></svg>', 'km/h')}
        ${cell('time', '<svg viewBox="0 0 24 24" fill="none" stroke="#c3cddb" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 3h6"/></svg>', L.time)}
      </div>
      <div class="plot"></div>
      <div class="meta"><span class="v-m1"></span><span class="v-m2"></span></div>
    </div>
    <div class="grip" data-grip></div>`;
}

export class OverlayView {
  readonly el: HTMLElement;
  compact = false;
  private lang: OverlayLang;
  private profile: OverlayProfile | null = null;
  private plotKey = '';
  private pmax = 1;
  private last: OverlayState | null = null;
  private alphaIdx: number;
  /** Version étendue : le vrai HUD du jeu (hudReplica.ts), créé au premier parcours reçu. */
  private replica: HudReplica | null = null;
  private readonly host: HTMLElement;

  constructor(
    root: HTMLElement,
    private readonly opts: {
      pip: boolean;
      lang: OverlayLang;
      compact: boolean;
      onAction: (a: OverlayAction) => void;
      /** Image du HUD reçue sans son parcours (overlay ouvert en cours de route) : le redemander au jeu. */
      onNeedHud?: () => void;
    },
  ) {
    this.host = root;
    this.lang = opts.lang;
    this.compact = opts.compact;
    const doc = root.ownerDocument;
    this.el = doc.createElement('div');
    this.el.className = `ovl idle${opts.pip ? ' pip' : ''}${opts.compact ? ' compact' : ''}`;
    this.el.innerHTML = shell(this.lang, opts.pip);
    root.appendChild(this.el);
    const saved = Number(localStorage.getItem(ALPHA_KEY));
    this.alphaIdx = Math.max(0, ALPHAS.indexOf(saved));
    if (ALPHAS.indexOf(saved) < 0) this.alphaIdx = 1;
    this.el.style.setProperty('--a', String(ALPHAS[this.alphaIdx]));
    this.el.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'alpha') this.nextAlpha();
      else if (act) opts.onAction(act as OverlayAction);
    });
    this.q('.v-title').textContent = this.lang === 'fr' ? 'Allez Robert !' : tx('Allez Robert!');
  }

  /** Fond suivant (plus ou moins transparent), gardé pour la prochaine ouverture. */
  nextAlpha(): void {
    this.alphaIdx = (this.alphaIdx + 1) % ALPHAS.length;
    this.el.style.setProperty('--a', String(ALPHAS[this.alphaIdx]));
    localStorage.setItem(ALPHA_KEY, String(ALPHAS[this.alphaIdx]));
    this.hudOpacity();
  }

  /** HUD de la version étendue : le bouton de fond le rend plus ou moins opaque. */
  private hudOpacity(): void {
    if (this.replica) this.replica.root.style.opacity = Math.min(1, 0.45 + (ALPHAS[this.alphaIdx] ?? 0.62) * 0.65).toFixed(2);
  }

  /** Version étendue : HUD du jeu (parcours `hudInit`, puis une image `hud` à chaque mise à jour). */
  private updateHud(s: OverlayState): boolean {
    if (s.phase === 'idle') {
      this.replica?.clear();
      return false;
    }
    if (s.hudInit) {
      if (!this.replica) {
        this.replica = new HudReplica(this.host, this.host.ownerDocument.defaultView ?? window);
        this.host.insertBefore(this.replica.root, this.el);
        this.hudOpacity();
      }
      this.replica.init(s.hudInit);
    }
    if (this.compact || !s.hud) return false;
    if (this.replica?.frame(s.hud)) return true;
    this.opts.onNeedHud?.();
    return false;
  }

  private q<T extends Element = HTMLElement>(sel: string): T {
    return this.el.querySelector(sel) as T;
  }

  /** Taille du texte d'après celle de la fenêtre. */
  resize(width: number, height: number): void {
    const ref = this.compact ? OVERLAY_SIZE.compact : TEXT_REF;
    const s = Math.min(width / ref.w, height / ref.h);
    this.el.style.setProperty('--s', Math.max(0.55, Math.min(2.6, s)).toFixed(3));
  }

  setCompact(on: boolean): void {
    this.compact = on;
    this.el.classList.toggle('compact', on);
    this.plotKey = '';
    if (this.last) this.update(this.last);
  }

  setLocked(locked: boolean, hot: boolean): void {
    this.el.classList.toggle('locked', locked);
    this.el.classList.toggle('hot', locked && hot);
  }

  /** Plus de nouvelles du jeu depuis un moment (jeu fermé, gelé). */
  setStale(on: boolean): void {
    // Rien d'ancien à l'écran : la fenêtre se vide et dit pourquoi.
    this.el.classList.toggle('stale', on);
    if (this.replica) this.replica.root.hidden = on || !this.el.classList.contains('hudmode');
    this.q('.wait').textContent = on ? txAll(T[this.lang]).stale : txAll(T[this.lang]).wait;
  }

  /** Traductions changées : libellés refaits. */
  relabel(): void {
    this.el.innerHTML = shell(this.lang, this.opts.pip);
    this.plotKey = '';
    if (this.last) this.update(this.last);
  }

  update(s: OverlayState): void {
    this.last = s;
    if (s.profile) this.profile = s.profile;
    const L = txAll(T[s.lang]);
    if (s.lang !== this.lang) {
      this.lang = s.lang;
      this.el.innerHTML = shell(s.lang, this.opts.pip);
      this.plotKey = '';
    }
    const el = this.el;
    el.classList.toggle('idle', s.phase === 'idle');
    el.classList.toggle('paused', s.phase === 'paused');
    const hud = this.updateHud(s);
    el.classList.toggle('hudmode', hud);
    if (this.replica) this.replica.root.hidden = !hud || el.classList.contains('stale');
    if (s.phase === 'paused' && !el.classList.contains('stale')) this.q('.badge').textContent = L.paused;
    if (s.phase === 'idle') return;
    const w = s.workout;
    const free = !w;
    el.classList.toggle('free', free);
    this.q('.v-title').textContent = s.title;
    const watts = Math.round(s.watts);
    this.q('.v-w').textContent = String(watts);
    const target = w?.targetWatts ?? null;
    this.q('.pw').style.setProperty('--zc', zoneColor(target ?? watts, s.ftp));
    this.q('.v-hr').textContent = s.hr ? String(Math.round(s.hr)) : '–';
    this.q('.v-cad').textContent = String(Math.round(s.cadence));
    this.q('.v-kmh').textContent = fmt1(s.speedKmh, s.lang);
    this.q('.v-time').textContent = fmtClock(s.elapsedS);
    // Mêmes cases que le HUD (Réglages > Interface) : une valeur décochée disparaît aussi de l'overlay.
    const off = new Set(s.hidden ?? []);
    let shown = 0;
    for (const [k, id] of [['hr', 'hr'], ['cad', 'cadence'], ['kmh', 'speed'], ['time', 'time']] as const) {
      const c = this.q(`.v-${k}`).closest<HTMLElement>('.cell');
      if (c) c.hidden = off.has(id);
      if (!off.has(id)) shown++;
    }
    this.q('.cells').style.setProperty('--n', String(Math.max(1, shown)));
    this.q('.cells').hidden = shown === 0;

    if (w) {
      this.q('.v-t').textContent = target === null ? '–' : String(target);
      const dev = this.q('.dev');
      const gauge = this.q('.gauge');
      if (target !== null && target > 0) {
        const d = targetDeviation(watts, target);
        dev.className = `dev ${d.tone}`;
        dev.textContent = d.tone === 'ok' ? L.inTarget : d.tone === 'lo' ? L.up(-d.deltaW) : L.down(d.deltaW);
        this.q('.mark').style.left = `${Math.max(0, Math.min(100, 50 + (d.ratio - 1) * 400))}%`;
        gauge.style.visibility = '';
      } else {
        dev.className = 'dev';
        dev.textContent = '';
        gauge.style.visibility = 'hidden';
      }
      this.q('.v-rem').textContent = fmtClock(w.stepRemainingS);
      this.q('.step').classList.toggle('soon', w.stepRemainingS <= 5 && !w.finished);
      this.q('.v-step').textContent = w.stepLabel;
      this.q('.v-next').textContent = w.nextLabel ?? '';
      const bar = this.q('.sbar i');
      bar.style.width = `${(Math.max(0, Math.min(1, w.stepProgress)) * 100).toFixed(1)}%`;
      this.q('.sbar').style.setProperty('--sc', target ? zoneColor(target, s.ftp) : OVERLAY_ZONE_COLORS[0]!);
      this.q('.v-m1').textContent = `${fmtClock(w.elapsedS)} ${L.elapsed}`;
      this.q('.v-m2').textContent = `${fmtClock(w.remainingS)} ${L.left}`;
    }
    this.drawPlot(s);
  }

  private drawPlot(s: OverlayState): void {
    const plot = this.q('.plot');
    const p = this.profile;
    const w = s.workout;
    const L = txAll(T[s.lang]);
    if (w) {
      const rows = p?.workout;
      if (!rows?.length) return void (plot.innerHTML = '');
      const key = `w:${p!.key}:${this.compact}`;
      if (key !== this.plotKey) {
        plot.innerHTML = workoutPlotHtml(rows, s.ftp, this.compact ? 60 : 34);
        this.pmax = workoutScale(rows, s.ftp);
        this.plotKey = key;
      }
      const total = w.durationS || 1;
      (plot.querySelector('.cur') as HTMLElement).style.left = `${((Math.min(w.elapsedS, total) / total) * 100).toFixed(2)}%`;
      plot.querySelectorAll<HTMLElement>('.bar').forEach((b) => b.classList.toggle('past', Number(b.dataset.end) <= w.elapsedS));
      if (p?.trace) plot.querySelector('polyline')?.setAttribute('points', tracePoints(p.trace, p.traceStepS ?? 5, total, this.pmax));
      return;
    }
    const r = s.route;
    const prof = p?.route;
    if (!r || !prof || prof.length < 4) {
      plot.innerHTML = '';
      this.plotKey = '';
      this.q('.v-m1').textContent = '';
      this.q('.v-m2').textContent = '';
      return;
    }
    const key = `r:${p!.key}:${this.compact}`;
    if (key !== this.plotKey) {
      plot.innerHTML = routePlotHtml(prof);
      this.plotKey = key;
    }
    const d0 = prof[0]!;
    const d1 = prof[prof.length - 2]!;
    (plot.querySelector('.cur') as HTMLElement).style.left = `${(Math.max(0, Math.min(1, (r.posM - d0) / Math.max(1, d1 - d0))) * 100).toFixed(2)}%`;
    plot.querySelectorAll<SVGElement>('polygon[data-end]').forEach((g) => g.classList.toggle('past', Number(g.dataset.end) <= r.posM));
    const gr = plot.querySelector<HTMLElement>('.grade');
    if (gr) {
      gr.textContent = `${L.grade} ${fmt1(r.gradePercent, s.lang)} %`;
      gr.style.color = gradeColor(r.gradePercent);
    }
    const km = (m: number) => fmt1(m / 1000, s.lang);
    const lap = r.lap && r.lap > 1 ? `${L.lap} ${r.lap} · ` : '';
    this.q('.v-m1').textContent = `${lap}${km(s.distM)} km ${L.done}`;
    const climb = Math.round(climbAhead(prof, r.posM));
    this.q('.v-m2').textContent = `${r.remainingM !== null ? `${km(r.remainingM)} km ${L.toGo}` : ''}${climb > 0 ? `${r.remainingM !== null ? ' · ' : ''}↗ ${climb} m` : ''}`;
  }
}
