/**
 * Télécommande des menus (page « Accueil » hors sortie, quand le jeu est là) : une grande zone de glisse déplace le cadre
 * jaune d'un bouton à l'autre de l'écran du jeu, toucher le centre valide ; Retour, onglet voisin (nommé), + / −.
 * En haut, l'écran du jeu et le bouton encadré, pour ne pas lever les yeux à chaque geste.
 *
 * Première fois : proposition d'un tutoriel par exercices (« Glisse vers la droite »… « Bravo ! »), revu depuis les réglages.
 */
import type { PairNavAction, PairState } from '@allezrobert/shared';
import { $, esc, setText } from '../dom.ts';
import { PAD_HOLD, padSwipe, padTap, splitAdjust, TUTO_STEPS, tutoMatches } from '../remoteLogic.ts';
import { haptic, lang, send, t } from '../state.ts';

const TUTO_KEY = 'ar-cmp-remote-tuto';

/** Tutoriel : null = fermé ; 'intro' = proposition ; nombre = étape en cours. */
let tuto: null | 'intro' | number = localStorage.getItem(TUTO_KEY) ? null : 'intro';
let tutoMsg: { ok: boolean; text: string } | null = null;

const arrow = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;

export const remoteKey = (): string => `${lang}`;

export function remoteHtml(): string {
  return `<section class="rm" data-noswipe>
    <div class="rm-now">
      <button class="rm-tab" data-nav="tabPrev" id="rm-tprev">${arrow('M15 5l-7 7 7 7')}</button>
      <div class="rm-now-txt"><small id="rm-screen"></small><strong id="rm-focus"></strong></div>
      <button class="rm-tab" data-nav="tabNext" id="rm-tnext">${arrow('M9 5l7 7-7 7')}</button>
    </div>
    <div class="rm-mid">
      <div class="rm-pad" id="rm-pad" role="application" aria-label="${esc(t.rmHint)}">
        <span class="rm-chev u">${arrow('M5 15l7-7 7 7')}</span><span class="rm-chev d">${arrow('M5 9l7 7 7-7')}</span>
        <span class="rm-chev l">${arrow('M15 5l-7 7 7 7')}</span><span class="rm-chev r">${arrow('M9 5l7 7-7 7')}</span>
        <span class="rm-ring">OK</span><span class="rm-hint">${esc(t.rmHint)}</span><i class="rm-dot" id="rm-dot"></i>
      </div>
      <div class="rm-adj">
        <button data-nav="plus" aria-label="+" id="rm-plus">+</button>
        <div class="rm-val"><small id="rm-adj-k"></small><b id="rm-adj-v"></b></div>
        <button data-nav="minus" aria-label="−" id="rm-minus">−</button>
      </div>
    </div>
    <div class="rm-keys"><button data-nav="back" id="rm-back"><b>↩</b>${esc(t.rmBack)}</button><button class="go" data-nav="ok" id="rm-ok"><b>✓</b>${esc(t.rmOk)}</button></div>
    <div class="rm-tuto" id="rm-tuto" hidden></div>
  </section>`;
}

/** Met la page à jour depuis l'état du jeu (et le tutoriel). */
export function updateRemote(st: PairState | null): void {
  if (!$('rm-pad')) return;
  const m = st?.menu;
  if (typeof tuto === 'number') {
    setText($('rm-screen'), `Tuto ${tuto + 1} / ${TUTO_STEPS.length}`);
    setText($('rm-focus'), t.rmSteps[tuto]![0]);
  } else {
    setText($('rm-screen'), m?.screen ?? '');
    setText($('rm-focus'), m?.focus || t.rmStart);
  }
  const [k, v] = m?.adjust ? splitAdjust(m.adjust) : [t.rmScroll, '⇅'];
  setText($('rm-adj-k'), k);
  setText($('rm-adj-v'), v);
  $('rm-pad')!.closest('.rm')!.classList.toggle('scroll', !m?.adjust);
  setText($('rm-plus'), m?.adjust ? '+' : '▲');
  setText($('rm-minus'), m?.adjust ? '−' : '▼');
  const tab = (id: string, name: string | null | undefined) => {
    const b = $(id) as HTMLButtonElement | null;
    if (!b) return;
    b.disabled = !name && typeof tuto !== 'number';
    // Petites flèches autour du titre : le nom de l'onglet voisin pour les lecteurs d'écran.
    const label = name ? `${t.rmTab} : ${name}` : t.rmTab;
    if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
  };
  tab('rm-tprev', m?.tabPrev);
  tab('rm-tnext', m?.tabNext);
  renderTuto();
}

/* ───────── Gestes ───────── */

/** Un geste : envoyé au jeu (sauf Valider pendant le tutoriel : pour de faux), vibration, étape du tutoriel. */
export function navPress(action: PairNavAction, repeated = false): void {
  haptic(action === 'ok' ? 20 : 8);
  if (typeof tuto === 'number') {
    const step = TUTO_STEPS[tuto]!;
    // Doigt resté posé après « glisse et garde » : les répétitions suivantes ne sont pas des erreurs.
    if (repeated && step !== 'hold') return;
    if (tutoMatches(step, action, repeated)) {
      if (action !== 'ok') send({ kind: 'nav', action });
      haptic([20, 40, 20]);
      tuto++;
      tutoMsg = { ok: true, text: tuto >= TUTO_STEPS.length ? t.rmDone : t.rmBravo };
      if (tuto >= TUTO_STEPS.length) {
        localStorage.setItem(TUTO_KEY, '1');
        tuto = null;
        setTimeout(() => {
          tutoMsg = null;
          renderTuto();
        }, 2600);
      }
    } else if (!(step === 'hold' && !repeated && padDirs.has(action))) {
      // Pendant « garde le doigt posé », le premier cran du glissement n'est pas une erreur.
      tutoMsg = { ok: false, text: t.rmAlmost + t.rmSteps[tuto]![0].toLowerCase() };
    }
    if (step === 'hold' && padDirs.has(action)) send({ kind: 'nav', action });
    updateRemote(lastSt);
    return;
  }
  send({ kind: 'nav', action });
}

const padDirs = new Set<PairNavAction>(['up', 'down', 'left', 'right']);
let lastSt: PairState | null = null;
export function rememberState(st: PairState | null): void {
  lastSt = st;
}

/** Zone de glisse : branchée une fois sur la racine de l'appli (la page est reconstruite à volonté). */
export function watchRemote(app: HTMLElement): void {
  let start: { x: number; y: number; id: number } | null = null;
  let moved = false;
  let repeated = false;
  /** Le geste a commencé pendant l'étape « glisse et garde » du tutoriel. */
  let onHold = false;
  let hold: ReturnType<typeof setTimeout> | undefined;
  let rep: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    clearTimeout(hold);
    clearInterval(rep);
  };
  const lit = (dir: PairNavAction) => {
    const c = document.querySelector(`.rm-chev.${dir[0]}`);
    c?.classList.add('hit');
    setTimeout(() => c?.classList.remove('hit'), 180);
  };
  const dot = (e: PointerEvent, pad: HTMLElement) => {
    const r = pad.getBoundingClientRect();
    const d = $('rm-dot');
    if (d) {
      d.style.left = `${e.clientX - r.left}px`;
      d.style.top = `${e.clientY - r.top}px`;
      d.classList.add('on');
    }
  };
  app.addEventListener('pointerdown', (e) => {
    const pad = (e.target as HTMLElement).closest<HTMLElement>('#rm-pad');
    if (!pad || start) return;
    try {
      pad.setPointerCapture?.(e.pointerId);
    } catch {
      // Pointeur déjà relâché (ou simulé) : on suit quand même le geste via la racine.
    }
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    moved = false;
    repeated = false;
    onHold = isHoldStep();
    pad.classList.add('tap');
    dot(e, pad);
  });
  app.addEventListener('pointermove', (e) => {
    const pad = $('rm-pad');
    if (!start || e.pointerId !== start.id || !pad) return;
    dot(e, pad);
    // Un cran par glissement ; pour aller plus loin, on garde le doigt posé (répétition) ou on glisse à nouveau.
    if (moved) return;
    const dir = padSwipe(e.clientX - start.x, e.clientY - start.y);
    if (!dir) return;
    moved = true;
    pad.classList.remove('tap');
    lit(dir);
    navPress(dir);
    // Doigt gardé posé : le cadre continue dans la même direction.
    stop();
    hold = setTimeout(() => {
      rep = setInterval(() => {
        repeated = true;
        lit(dir);
        navPress(dir, true);
      }, PAD_HOLD.everyMs);
    }, PAD_HOLD.delayMs);
  });
  const end = (e: PointerEvent, ok: boolean) => {
    const pad = $('rm-pad');
    if (!start || e.pointerId !== start.id) return;
    stop();
    if (onHold && moved && !repeated) holdTooShort();
    if (ok && !moved && pad) {
      const r = pad.getBoundingClientRect();
      const a = padTap((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      if (a !== 'ok') lit(a);
      navPress(a);
    }
    start = null;
    pad?.classList.remove('tap');
    $('rm-dot')?.classList.remove('on');
  };
  app.addEventListener('pointerup', (e) => end(e, true));
  app.addEventListener('pointercancel', (e) => end(e, false));
}

/* ───────── Tutoriel ───────── */

/** Étape « glisse et garde » : doigt levé avant que le cadre reparte tout seul. */
const isHoldStep = (): boolean => typeof tuto === 'number' && TUTO_STEPS[tuto] === 'hold';

function holdTooShort(): void {
  if (!isHoldStep()) return;
  tutoMsg = { ok: false, text: t.rmHoldLonger };
  updateRemote(lastSt);
}

export function startTuto(): void {
  tuto = 0;
  tutoMsg = null;
  updateRemote(lastSt);
}

/** Touches du tutoriel (`data-rmtuto`) : apprendre, plus tard, passer. */
export function tutoAction(what: string): void {
  if (what === 'go') return startTuto();
  localStorage.setItem(TUTO_KEY, '1');
  tuto = null;
  tutoMsg = null;
  updateRemote(lastSt);
}

/** Touche à presser à l'étape en cours : elle clignote. */
const TARGETS: Record<string, string> = { right: '.rm-chev.r', down: '.rm-chev.d', hold: '.rm-chev.d', ok: '.rm-ring', back: '#rm-back', tabNext: '#rm-tnext', plus: '#rm-plus' };

/** Contenu posé dans la boîte du tutoriel : rien n'est reconstruit tant qu'il ne change pas (un appui ne se perd pas). */
function setTuto(box: HTMLElement, cls: string, html: string, show: boolean): void {
  box.hidden = !show;
  if (box.className !== cls) box.className = cls;
  if (box.dataset.html !== html) {
    box.dataset.html = html;
    box.innerHTML = html;
  }
}

function renderTuto(): void {
  const box = $('rm-tuto');
  if (!box) return;
  document.querySelectorAll('.rm .pulse').forEach((el) => el.classList.remove('pulse'));
  box.closest('.rm')?.classList.toggle('demo-hold', typeof tuto === 'number' && TUTO_STEPS[tuto] === 'hold');
  if (tuto === 'intro') {
    setTuto(box, 'rm-tuto intro', `<div class="rm-art" aria-hidden="true"><i class="ph"></i><b>→</b><i class="tv"></i></div>
      <h1>${esc(t.rmIntroTitle)}</h1><p>${esc(t.rmIntroText)}</p><p>${esc(t.rmIntroText2)}</p><span class="sp"></span>
      <button class="btn go" data-rmtuto="go">${esc(t.rmIntroGo)}</button><button class="btn ghost" data-rmtuto="later">${esc(t.rmIntroLater)}</button>`, true);
    return;
  }
  if (typeof tuto === 'number') {
    const [title, sub] = t.rmSteps[tuto]!;
    setTuto(box, `rm-tuto step${['plus', 'tabNext'].includes(TUTO_STEPS[tuto]!) ? ' low' : ''}`, `<div class="rm-tcard"><button class="rm-skip" data-rmtuto="skip">${esc(t.rmSkip)}</button><small>${tuto + 1} / ${TUTO_STEPS.length}</small>
      <strong>${esc(title)}</strong><p>${esc(sub)}</p>
      <div class="rm-dots">${TUTO_STEPS.map((_, i) => `<i class="${i < (tuto as number) ? 'ok' : i === tuto ? 'on' : ''}"></i>`).join('')}</div>
      ${tutoMsg ? `<div class="rm-msg ${tutoMsg.ok ? 'good' : 'bad'}">${esc(tutoMsg.text)}</div>` : ''}</div>`, true);
    const target = document.querySelector(TARGETS[TUTO_STEPS[tuto]!]!);
    target?.classList.add('pulse');
    return;
  }
  // Fin : le « Bravo » reste un instant par-dessus la télécommande.
  setTuto(box, 'rm-tuto step', tutoMsg ? `<div class="rm-tcard"><div class="rm-msg good">${esc(tutoMsg.text)}</div></div>` : '', !!tutoMsg);
}
