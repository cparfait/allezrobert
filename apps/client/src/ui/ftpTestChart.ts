/**
 * Graphique du protocole de test FTP choisi (encart du menu) : consigne en watts au fil du temps, colorée par zone
 * d'après la FTP actuelle, effort libre du test 20 min en hachures, et pour la rampe la fin probable (le palier dont
 * 75 % égale la FTP actuelle). Les données viennent des protocoles du jeu (`ftpTestWorkout`).
 */
import { tx } from '../i18n/index.ts';
import { ftpTestWorkout, stepTargetWatts, type FtpTestProtocol } from '@allezrobert/physics';
import './ftpTestChart.css';

export interface FtpChartSeg {
  /** Début et durée (s). */
  t0: number;
  d: number;
  /** Consigne au début et à la fin (W) ; l'effort libre n'a pas de consigne (`free`). */
  a: number;
  b: number;
  free: boolean;
}

export interface FtpChartProfile {
  segs: FtpChartSeg[];
  totalS: number;
  /** Partie dessinée (s) : la rampe s'arrête 5 min après la fin probable. */
  shownS: number;
  /** Rampe : fin probable (s) et palier correspondant (W) ; null pour le test 20 min ou si aucun palier n'y arrive. */
  probableEndS: number | null;
  probableStepW: number | null;
}

/** Repère visuel de l'effort libre : un peu au-dessus de la FTP (allure d'un effort de 20 minutes). */
const FREE_LEVEL = 1.05;

/** Profil du protocole pour la FTP donnée. */
export function ftpTestProfile(p: FtpTestProtocol, ftp: number): FtpChartProfile {
  const w = ftpTestWorkout(p);
  const segs: FtpChartSeg[] = [];
  let t = 0;
  for (const s of w.steps) {
    const a = stepTargetWatts(s, 0, ftp);
    const b = stepTargetWatts(s, 1, ftp);
    const free = a === null || b === null;
    segs.push({ t0: t, d: s.durationS, a: free ? ftp * FREE_LEVEL : a, b: free ? ftp * FREE_LEVEL : b, free });
    t += s.durationS;
  }
  const totalS = t;
  let probableEndS: number | null = null;
  let probableStepW: number | null = null;
  if (p !== 'ftp20') {
    // Rampe : FTP = 75 % de la meilleure minute → le test s'arrête vers le palier de FTP / 0,75.
    const need = ftp / 0.75;
    const step = segs.find((s, i) => i > 0 && s.a >= need - 1e-6);
    if (step) {
      probableEndS = step.t0 + step.d;
      probableStepW = Math.round(step.a);
    }
  }
  const shownS = probableEndS === null ? totalS : Math.min(totalS, probableEndS + 300);
  return { segs, totalS, shownS, probableEndS, probableStepW };
}

const ZONES = [0.55, 0.75, 0.9, 1.05, 1.2, 1.5];
const ZONE_HEX = ['#9aa5b1', '#3b82f6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7'];
const zoneColor = (w: number, ftp: number): string => {
  const i = ZONES.findIndex((z) => w / Math.max(ftp, 1) < z);
  return ZONE_HEX[i === -1 ? 6 : i] as string;
};

const fmtMin = (s: number): string => {
  const m = Math.round(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`;
};

/**
 * Graphique du protocole, au même style que les cartes de séances (ui/workoutStudio) : barres arrondies colorées par
 * zone posées sur la silhouette du profil, ligne FTP en pointillés, effort libre hachuré, fin probable de la rampe en
 * rouge, repères de temps dessous.
 */
export function ftpTestChartHtml(p: FtpTestProtocol, ftpWatts: number, fr: boolean): string {
  const ftp = Math.max(50, Math.round(ftpWatts));
  const prof = ftpTestProfile(p, ftp);
  const shown = prof.segs.filter((s) => s.t0 < prof.shownS);
  const maxW = Math.max(...shown.map((s) => Math.max(s.a, s.b)), ftp) * 1.08;
  const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(2)}%`;
  const h = (w: number) => ((Math.min(w, maxW) / maxW) * 100).toFixed(1);
  // Un palier d'une minute = une barre ; les longues étapes (échauffement, retour au calme) sont découpées.
  const ch = prof.shownS / 36;
  const bars: string[] = [];
  const sil: string[] = ['0,100'];
  for (const s of shown) {
    const d = Math.min(s.d, prof.shownS - s.t0);
    // Fin de segment coupée à la partie dessinée : la consigne est interpolée.
    const bEnd = s.a + (s.b - s.a) * (d / s.d);
    sil.push(`${pct(s.t0, prof.shownS).slice(0, -1)},${(100 - Number(h(s.a)) + 4).toFixed(1)}`, `${pct(s.t0 + d, prof.shownS).slice(0, -1)},${(100 - Number(h(bEnd)) + 4).toFixed(1)}`);
    if (s.free) {
      bars.push(`<i class="ftpc-bar free" style="flex:${Math.round(d)};height:${h(s.a)}%"><svg aria-hidden="true"><rect width="100%" height="100%" fill="url(#ftpc-hatch)"/></svg></i>`);
      continue;
    }
    const n = Math.max(1, Math.min(24, Math.floor(d / ch)));
    for (let i = 0; i < n; i++) {
      const w = s.a + (bEnd - s.a) * ((i + 0.5) / n);
      bars.push(`<i class="ftpc-bar" style="flex:${Math.max(1, Math.round(d / n))};height:${h(w)}%;--c:${zoneColor(w, ftp)}"></i>`);
    }
  }
  sil.push('100,100');
  const ftpPct = h(ftp);
  const tick = prof.shownS > 3600 ? 900 : prof.shownS > 1500 ? 600 : 300;
  const ticks: string[] = [];
  for (let t = tick; t < prof.shownS - tick / 3; t += tick) ticks.push(`<span style="left:${pct(t, prof.shownS)}">${fmtMin(t)}</span>`);
  const free = prof.segs.find((s) => s.free);
  const endPct = prof.probableEndS === null ? null : (prof.probableEndS / prof.shownS) * 100;
  const caption =
    p === 'ftp20'
      ? fr
        ? `Durée totale ${fmtMin(prof.totalS)} · les 20 minutes libres (hachures) se font à ton allure ; la ligne en pointillés est ta FTP actuelle (${ftp} W).`
        : tx`Total ${fmtMin(prof.totalS)} · the 20 free minutes (hatched) are at your own pace; the dashed line is your current FTP (${ftp} W).`
      : prof.probableEndS !== null
        ? fr
          ? `Avec ta FTP actuelle (${ftp} W), le test devrait s’arrêter vers ${fmtMin(prof.probableEndS)}, au palier de ${prof.probableStepW} W (75 % de ${prof.probableStepW} W ≈ ${ftp} W).`
          : tx`With your current FTP (${ftp} W), the test should end around ${fmtMin(prof.probableEndS)}, at the ${prof.probableStepW} W step (75% of ${prof.probableStepW} W ≈ ${ftp} W).`
        : fr
          ? `Ta FTP actuelle (${ftp} W) dépasse les paliers de ce protocole : choisis la rampe standard.`
          : tx`Your current FTP (${ftp} W) is beyond this protocol's steps: choose the standard ramp.`;
  return `<figure class="ftpc">
    <div class="ftpc-box">
      <div class="ftpc-plot" aria-hidden="true">
        <svg class="ftpc-sil" viewBox="0 0 100 100" preserveAspectRatio="none"><defs><pattern id="ftpc-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="rgba(154,165,177,.12)"/><line x1="0" y1="0" x2="0" y2="8" stroke="rgba(190,200,215,.5)" stroke-width="3"/></pattern></defs><polygon points="${sil.join(' ')}"/></svg>
        <span class="ftpc-bars">${bars.join('')}</span>
        <i class="ftpc-ftp" style="bottom:${ftpPct}%"><span>FTP ${ftp} W</span></i>
        ${endPct === null ? '' : `<i class="ftpc-end" style="left:${endPct.toFixed(2)}%"><span class="${endPct > 70 ? 'l' : 'r'}">${fr ? 'fin probable' : tx('likely end')}</span></i>`}
        ${free ? `<span class="ftpc-free-lbl" style="left:${pct(free.t0 + free.d / 2, prof.shownS)}">${fr ? '20 min libres' : tx('20 free min')}</span>` : ''}
      </div>
      <div class="ftpc-ticks">${ticks.join('')}</div>
    </div>
    <figcaption class="mm-hint">${caption}</figcaption>
  </figure>`;
}
