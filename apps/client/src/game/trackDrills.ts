import { tx } from '../i18n/index.ts';
import { Derny } from '../world/derny.ts';
import { setVerriereScreen } from '../world/lands/verriereInfield.ts';
import { ringBell, TrackBoard, type TrackBoardRow, type TrackBoardView } from '../ui/trackBoard.ts';
import { steadySpeed } from './paceline.ts';
import { trackPlayName, type TrackGame, type TrackGameDeps, type TrackHold } from './trackGame.ts';
import { TRACK_LANES } from './trackLanes.ts';
import { readTrackRecord, saveTrackRecord } from './trackRecords.ts';
import { fmtClock } from './trackTimed.ts';

/** Exercices de piste en solo : derrière la derny (abri, accélérations) et sprints lancés de 200 m. */

const DERNY_LAPS = 20;
/** Place du joueur derrière la derny : au plus près, et limite de l'abri (m). */
const WHEEL_M = 1.6;
const SHELTER_M = 4;
/** Un tour vif tous les cinq tours. */
const SURGE_EVERY = 5;
export const SPRINTS = 5;
export const SPRINT_M = 200;

/** Abri de la derny selon la distance derrière elle (m). */
export function dernyShelter(gapM: number): number {
  return 0.5 * Math.max(0, Math.min(1, 1 - (gapM - 2.4) / 9));
}

/** Déroulé des sprints lancés : un sprint tous les trois tours (deux de récupération), chronométré sur 200 m. */
export class SprintPlan {
  readonly every: number;
  readonly times: number[] = [];
  private prevD = 0;
  private prevT = 0;
  private from: number | null = null;

  constructor(private readonly lapM: number) {
    this.every = 3 * lapM;
  }

  /** Arrivée du sprint en cours (m depuis le départ). */
  get lineM(): number {
    return (this.times.length + 1) * this.every;
  }

  get done(): boolean {
    return this.times.length >= SPRINTS;
  }

  phase(d: number): 'rest' | 'up' | 'dive' | 'sprint' {
    const left = this.lineM - d;
    return left <= SPRINT_M ? 'sprint' : left <= SPRINT_M + 60 ? 'dive' : left <= SPRINT_M + this.lapM ? 'up' : 'rest';
  }

  /** Rend le temps du 200 m quand il vient d'être bouclé. */
  update(t: number, d: number): number | null {
    const at = (goal: number) => (d > this.prevD ? this.prevT + ((goal - this.prevD) / (d - this.prevD)) * (t - this.prevT) : t);
    let out: number | null = null;
    if (!this.done) {
      const start = this.lineM - SPRINT_M;
      if (this.from === null && this.prevD < start && d >= start) this.from = at(start);
      if (this.from !== null && d >= this.lineM) {
        out = at(this.lineM) - this.from;
        this.from = null;
        this.times.push(out);
      }
    }
    this.prevT = t;
    this.prevD = d;
    return out;
  }

  clock(t: number): number | null {
    return this.from === null ? null : t - this.from;
  }
}

export class DrillGame implements TrackGame {
  lastView: TrackBoardView | null = null;
  onDone?: () => void;
  draft: number | null = null;
  private readonly board = new TrackBoard();
  private readonly derny: Derny | null = null;
  private readonly sprints: SprintPlan | null = null;
  private readonly pace: number;
  private dd = 6;
  private dv = 0;
  /** Derny lancée : jusque-là elle monte en allure avec le coureur, sans jamais le distancer. */
  private launched = false;
  /** Coureur décroché : elle ralentit jusqu'à ce qu'il ait repris sa roue. */
  private waiting = false;
  private t = 0;
  private boardClock = 0;
  private lap = 0;
  private sheltered = 0;
  private phase = '';
  private over = false;
  private hidden = false;
  private my = 0;
  private myV = 0;

  constructor(private readonly d: TrackGameDeps, readonly kind: 'drillderny' | 'drillsprints') {
    // Derrière la derny, à 0,9 × le seuil dans l'abri : c'est la vitesse que donne cette puissance avec moitié moins d'air.
    this.pace = steadySpeed(d.me.ftpWatts * 0.9, { ...d.params, cda: d.params.cda * 0.52 });
    if (kind === 'drillderny') {
      this.derny = new Derny(d.scene, d.track, TRACK_LANES.red);
      this.derny.update(0.016, d.startD + this.dd, 0, true);
      d.lane(TRACK_LANES.red);
    } else this.sprints = new SprintPlan(d.track.length);
  }

  update(dt: number, distM: number, speedMs: number): TrackHold | null {
    const L = this.d.fr;
    if (this.t === 0) this.board.announce(trackPlayName(this.kind, L), 'info', 2400);
    this.t += dt;
    this.my = distM - this.d.startD;
    this.myV = speedMs;
    const hold = this.derny ? this.stepDerny(dt) : this.stepSprints();
    this.draw(dt);
    return hold;
  }

  private stepDerny(dt: number): TrackHold | null {
    const L = this.d.fr;
    const lapM = this.d.track.length;
    const total = DERNY_LAPS * lapM;
    const lap = Math.floor(this.dd / lapM);
    const surge = lap > 0 && lap % SURGE_EVERY === SURGE_EVERY - 1;
    if (lap > this.lap && !this.over) {
      this.lap = lap;
      if (surge) this.board.announce(L ? 'La derny accélère !' : tx('The derny speeds up!'), 'info', 2000);
      else if (DERNY_LAPS - lap === 1) {
        ringBell(this.d.bellOut());
        this.board.announce(L ? 'Dernier tour !' : tx('Last lap!'), 'info', 2600);
      }
    }
    const gap = this.dd - this.my;
    // Montée progressive, un tour vif sur cinq ; elle attend si on décroche.
    let target = this.pace * Math.min(1, 0.72 + (0.28 * this.dd) / (4 * lapM)) * (surge ? 1.07 : 1);
    if (!this.launched) {
      if (this.dv >= this.pace * 0.97) this.launched = true;
      else target = Math.min(target, Math.max(3, this.myV + (gap > SHELTER_M ? -0.6 : 0.5)));
    } else {
      if (gap > 10) this.waiting = true;
      else if (gap < 2.5) this.waiting = false;
      if (this.waiting) target = Math.min(target, Math.max(4, this.myV * 0.94));
    }
    if (!this.over) {
      this.dv += Math.max(-1.2, Math.min(0.8, target - this.dv)) * dt;
      this.dd += this.dv * dt;
      if (gap <= SHELTER_M) this.sheltered += dt;
    }
    this.derny!.update(dt, this.d.startD + this.dd, this.dv, !this.over);
    if (this.derny!.gone) this.derny!.root.visible = false;
    this.draft = this.over ? null : dernyShelter(gap);
    if (!this.over && this.my >= total) {
      const pct = Math.round((this.sheltered / this.t) * 100);
      this.finish([{ rank: 1, name: L ? `${pct} % du temps dans l’abri` : tx`${pct}% of the time sheltered`, value: `${((total / this.t) * 3.6).toFixed(1).replace('.', L ? ',' : '.')} km/h`, me: true, out: false }], pct >= 90 ? (L ? 'Parfait, collé à la derny' : tx('Perfect, glued to the derny')) : L ? 'Vise 90 % la prochaine fois' : tx('Aim for 90% next time'));
    }
    return this.over ? null : { maxDistM: this.d.startD + this.dd - WHEEL_M, speedMs: this.dv };
  }

  private stepSprints(): null {
    const L = this.d.fr;
    const s = this.sprints!;
    if (s.done) return null;
    const time = s.update(this.t, this.my);
    if (time !== null) {
      const best = Math.min(...s.times);
      this.board.announce(`${fmtClock(time, 2, L)} s`, time <= best ? 'good' : 'info', 3000);
      const id = this.d.track.route.id;
      const saved = saveTrackRecord(id, 'sprint200', { timeS: time, distM: SPRINT_M, splits: [], table: [0, SPRINT_M] });
      if (saved.record && saved.previous) this.d.toast(L ? `Record du 200 m : ${fmtClock(time)} s` : tx`200 m record: ${fmtClock(time, 2, false)} s`);
      if (s.done) {
        const rows = [...s.times].map((t, i) => ({ t, i })).sort((a, b) => a.t - b.t).slice(0, 3).map(({ t, i }, k): TrackBoardRow => ({ rank: k + 1, name: L ? `Sprint ${i + 1}` : tx`Sprint ${i + 1}`, value: `${fmtClock(t, 2, L)} s · ${Math.round((SPRINT_M / t) * 3.6)} km/h`, me: k === 0, out: false }));
        this.finish(rows, L ? `Record : ${fmtClock(readTrackRecord(id, 'sprint200')?.timeS ?? best)} s` : tx`Record: ${fmtClock(readTrackRecord(id, 'sprint200')?.timeS ?? best, 2, false)} s`);
        return null;
      }
    }
    const phase = s.phase(this.my);
    if (phase !== this.phase) {
      this.phase = phase;
      if (phase === 'up') {
        this.d.lane(TRACK_LANES.top);
        this.board.announce(L ? 'Monte en haut du virage' : tx('Climb to the top of the bend'), 'info', 1800);
      } else if (phase === 'dive') {
        this.d.lane(TRACK_LANES.red);
        this.board.announce(L ? 'Plonge !' : tx('Dive!'), 'good', 1400);
      } else if (phase === 'rest') this.d.lane(TRACK_LANES.blue);
    }
    return null;
  }

  private finish(rows: TrackBoardRow[], line: string): void {
    this.over = true;
    ringBell(this.d.bellOut(), 2);
    this.board.showFinal(trackPlayName(this.kind, this.d.fr), rows, line, true);
    setTimeout(() => this.board.hideFinal(), 12000);
    this.onDone?.();
  }

  private draw(dt: number): void {
    this.boardClock -= dt;
    if (this.boardClock > 0) return;
    this.boardClock = 0.1;
    const v = this.derny ? this.dernyView() : this.sprintView();
    this.lastView = v;
    if (!this.hidden) this.board.set(v);
    setVerriereScreen({ title: v.title, big: `${v.big} ${v.bigUnit}`.trim(), lines: [v.info], tone: 'info' });
  }

  private dernyView(): TrackBoardView {
    const L = this.d.fr;
    const gap = Math.max(0, this.dd - this.my);
    const left = Math.max(0, DERNY_LAPS - Math.floor(Math.max(0, this.my) / this.d.track.length));
    this.d.stage.laps(left);
    const pct = this.t ? Math.round((this.sheltered / this.t) * 100) : 0;
    return {
      title: trackPlayName(this.kind, L),
      lap: `${L ? 'Tour' : tx('Lap')} ${Math.min(DERNY_LAPS, DERNY_LAPS - left + 1)} / ${DERNY_LAPS}`,
      big: String(Math.round(this.dv * 3.6)),
      bigUnit: 'km/h',
      bell: left === 1,
      info: L ? `À l’abri ${pct} % du temps` : tx`Sheltered ${pct}% of the time`,
      danger: gap > 8 ? 'last' : gap > SHELTER_M ? 'warn' : 'none',
      dangerText: L ? `Derny à ${Math.round(gap)} m : recolle !` : tx`Derny ${Math.round(gap)} m ahead: close it!`,
      rows: [],
    };
  }

  private sprintView(): TrackBoardView {
    const L = this.d.fr;
    const s = this.sprints!;
    const clock = s.clock(this.t);
    const toGo = Math.max(0, s.lineM - SPRINT_M - this.my);
    this.d.stage.laps(Math.max(0, Math.ceil((s.lineM - this.my) / this.d.track.length)));
    const best = s.times.length ? Math.min(...s.times) : 0;
    const info = { rest: L ? 'Récupère, petit braquet' : tx('Recover, spin easy'), up: L ? 'Prends de la hauteur et de l’élan' : tx('Gain height and momentum'), dive: L ? 'Plonge vers la corde' : tx('Dive to the bottom'), sprint: L ? 'À fond jusqu’à la ligne !' : tx('All out to the line!') }[s.done ? 'rest' : s.phase(this.my)];
    return {
      title: trackPlayName(this.kind, L),
      lap: `${Math.min(SPRINTS, s.times.length + 1)} / ${SPRINTS}`,
      big: clock !== null ? fmtClock(clock, 1, L) : String(Math.round(toGo)),
      bigUnit: clock !== null ? 's' : L ? 'm avant le 200' : tx('m to the 200'),
      bell: false,
      info,
      danger: 'none',
      dangerText: '',
      rows: s.times.map((t, i) => ({ rank: i + 1, name: L ? `Sprint ${i + 1}` : tx`Sprint ${i + 1}`, value: `${fmtClock(t, 2, L)} s`, me: t === best, out: false })),
    };
  }

  report(): null {
    return null;
  }

  myRank(): number {
    return 0;
  }

  setVisible(on: boolean): void {
    this.hidden = !on;
    this.board.setVisible(on);
  }

  dispose(): void {
    setVerriereScreen(null);
    this.board.dispose();
    this.derny?.dispose();
  }
}
