/**
 * Piste (vélodrome) : se placer sur la largeur de la piste en un appui, comme on le fait en vrai — à la corde, sur la
 * ligne rouge des sprinteurs, au-dessus de la ligne bleue, en haut du virage —, monter ou descendre d'un cran, passer
 * le relais (monter puis redescendre tout seul). Avec des coéquipiers IA : « roule pour moi » et « attaque ! ».
 * L'épreuve en cours (tours restants, prochaine ligne qui compte, place) reste en haut.
 */
import type { PairState, PairTrack } from '@allezrobert/shared';
import { $, esc, setText } from '../dom.ts';
import { icon, tile } from '../icons.ts';
import { laneHeight } from '../logic.ts';
import { t } from '../state.ts';

export const trackKey = (st: PairState): string => `${!!st.team}${!!st.track?.event}`;

const LANES = ['top', 'blue', 'red', 'black'] as const;

export function trackHtml(st: PairState): string {
  const name = { top: t.laneTop, blue: t.laneBlue, red: t.laneRed, black: t.laneBlack };
  return `<section class="piste${st.team ? ' team' : ''}">
    ${st.track?.event ? `<div class="pv-ev" id="pv-ev"><div><span id="pv-title"></span><small id="pv-info"></small></div><b id="pv-rank"></b><b class="pv-big"><span id="pv-big"></span><small id="pv-unit"></small></b></div>` : ''}
    <div class="pv-track">
      ${LANES.map((k) => `<button data-lane="${k}" id="pv-${k}"><b>${esc(name[k])}</b></button>`).join('')}
      <em id="pv-me">${icon('bike')}</em>
    </div>
    <div class="pv-move">
      <button data-lane="up">${icon('up')}<span>${esc(t.laneUp)}</span></button>
      <button data-lane="down">${icon('down')}<span>${esc(t.laneDown)}</span></button>
    </div>
    <div class="tiles pv-acts">
      ${tile('data-lane="swing"', 'uturn', esc(t.swing), { id: 'pv-swing', sub: esc(t.swingSub) })}
      ${st.team ? tile('data-cmd="team-pull"', 'pull', esc(t.teamPull)) + tile('data-cmd="team-attack"', 'attack', esc(t.teamAttack)) : ''}
    </div>
  </section>`;
}

export function updateTrack(st: PairState): void {
  const tr: PairTrack | undefined = st.track;
  if (!tr) return;
  for (const k of LANES) $(`pv-${k}`)?.classList.toggle('on', tr.lane === k && !tr.swing);
  $('pv-swing')?.classList.toggle('on', !!tr.swing);
  // Le vélo suit les rangées : en face de « Ligne rouge » quand il roule au-dessus de la ligne rouge.
  const me = $('pv-me');
  if (me) me.style.top = `calc((100% - 10px) * ${(1 - laneHeight(tr.pos)).toFixed(3)})`;
  const ev = tr.event;
  if (!ev) return;
  setText($('pv-title'), ev.title);
  setText($('pv-info'), ev.info);
  setText($('pv-big'), ev.big);
  setText($('pv-unit'), ev.unit);
  setText($('pv-rank'), ev.rank ? t.trackRank(ev.rank) : '');
  const box = $('pv-ev');
  box?.classList.toggle('warn', ev.danger === 'warn');
  box?.classList.toggle('last', ev.danger === 'last');
}
