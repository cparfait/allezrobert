import { teamLateral } from './trackLineUp.ts';
import { tx } from '../i18n/index.ts';
import { rng } from '../engine/noise.ts';
import { ringBell, TrackBoard, type TrackBoardRow, type TrackBoardView } from '../ui/trackBoard.ts';
import { setVerriereScreen } from '../world/lands/verriereInfield.ts';
import { DROPPED_M, LINE_GAP_M, Paceline, steadySpeed, type LineEvent } from './paceline.ts';
import type { StageResult } from './stageRace.ts';
import { castRider, TrackFigure, type TrackCast } from './trackFigure.ts';
import { lineDraft, StandingStart, trackPlayName, type TrackGame, type TrackGameDeps, type TrackHold } from './trackGame.ts';
import { TRACK_LANES } from './trackLanes.ts';
import { readTrackRecord, saveTrackRecord, type TrackRecord } from './trackRecords.ts';
import { fmtClock, fmtGap, pursuitState } from './trackTimed.ts';

const PURSUIT_M = 4000;
const DRILL_LAPS = 20;
/** Relais normal d'une IA et relais le plus long du joueur (tours). */
const AI_PULL_LAPS = 1;
const MY_PULL_LAPS = 1.5;
const HIGH = 1.7;

interface Mate {
  cast: TrackCast;
  fig: TrackFigure;
}

/**
 * Poursuite par équipes (4 km, quatre contre quatre, temps pris sur le troisième) et exercice de relais (une file de
 * cinq). La file est calculée par paceline.ts ; le joueur y a sa place, retenu dans la roue de celui de devant, et passe
 * son relais depuis le compagnon (page Piste) ou le clavier.
 */
export class TeamGame implements TrackGame {
  lastView: TrackBoardView | null = null;
  onDone?: () => void;
  draft: number | null = 0;
  private readonly board = new TrackBoard();
  private readonly start: StandingStart | null;
  private readonly mine: Paceline;
  private readonly foes: Paceline | null = null;
  private readonly mates = new Map<string, Mate>();
  private readonly foeFigs = new Map<string, Mate>();
  private readonly pace: number;
  private readonly foePace: number = 0;
  private readonly record: TrackRecord | null;
  private readonly lapM: number;
  private readonly distM: number;
  /** Ligne de départ de la file : la première roue est devant le joueur. */
  private readonly lineM: number;
  private readonly crossed = new Map<string, number>();
  private readonly foeCrossed = new Map<string, number>();
  private readonly table: number[] = [0];
  private t = 0;
  private boardClock = 0;
  private timeS: number | null = null;
  private foeTimeS: number | null = null;
  private caught: 'me' | 'rival' | null = null;
  private over = false;
  private intro = false;
  private belled = false;
  private asked = false;
  private hidden = false;
  private gone = false;
  private half = 0;
  private gapS: number | null = null;
  private looseSum = 0;
  private looseT = 0;

  constructor(private readonly d: TrackGameDeps, readonly kind: 'teampursuit' | 'drillrelay') {
    const { me, params, aiLevel, track, scene, fr } = d;
    const drill = kind === 'drillrelay';
    this.lapM = track.length;
    this.distM = drill ? DRILL_LAPS * this.lapM : PURSUIT_M;
    this.lineM = d.startD + LINE_GAP_M;
    const random = rng(Math.floor(Math.random() * 1e6));
    const seed = Math.floor(random() * 900);
    const n = drill ? 5 : 4;
    const ids = Array.from({ length: n }, (_, i) => ({ id: i === 1 ? 'me' : `m${i}`, me: i === 1 }));
    this.mine = new Paceline(ids, this.lineM);
    ids.forEach(({ id, me: isMe }, i) => {
      if (isMe) return;
      const cast = castRider(seed + i * 7, me.look.jersey, me.look.jerseyAccent);
      this.mates.set(id, { cast, fig: new TrackFigure(scene, track, cast.look) });
    });
    // Allure : en tête ~1,3 × le seuil à la poursuite, 1 × à l'exercice ; l'abri des roues ramène la moyenne vers le seuil.
    this.pace = steadySpeed(me.ftpWatts * (drill ? 1 : 1.3 * Math.min(1.1, aiLevel)), params);
    this.record = drill ? null : readTrackRecord(track.route.id, 'team');
    if (!drill) {
      this.foePace = steadySpeed(me.ftpWatts * 1.3 * aiLevel, params) * (0.985 + random() * 0.03);
      const colors = [['#2f6db5', '#f4f4f4'], ['#f08a24', '#1d1d1b'], ['#1f9a52', '#f2c230']] as const;
      const [a, b] = colors[Math.floor(random() * colors.length)]!;
      const foes = Array.from({ length: 4 }, (_, i) => ({ id: `f${i}` }));
      this.foes = new Paceline(foes, 0);
      foes.forEach(({ id }, i) => {
        const cast = castRider(seed + 100 + i * 5, a, b);
        this.foeFigs.set(id, { cast, fig: new TrackFigure(scene, track, cast.look) });
      });
    }
    this.start = drill ? null : new StandingStart(d, this.board, false);
    if (drill) d.lane(TRACK_LANES.black);
    else {
      // Départ en biais, un mètre entre chaque (règlement), tous tenus : pas de porte au milieu de la file.
      for (const [line, from] of [[this.mine, 0], [this.foes!, d.startD + this.lapM / 2]] as const)
        line.members.forEach((m, i) => {
          const lateral = teamLateral(i);
          const fig = (this.mates.get(m.id) ?? this.foeFigs.get(m.id))?.fig;
          if (fig) fig.lateral = lateral;
          d.stage.holder(from + m.d, lateral);
        });
      d.lane(teamLateral(1));
    }
    this.placeAll(0.016);
  }

  private get drill(): boolean {
    return this.kind === 'drillrelay';
  }

  private nameOf(id: string): string {
    return id === 'me' ? (this.d.fr ? 'Toi' : tx('You')) : (this.mates.get(id)?.cast.name ?? this.foeFigs.get(id)?.cast.name ?? id);
  }

  update(dt: number, distM: number, speedMs: number): TrackHold | null {
    const { d } = this;
    const L = d.fr;
    if (!this.intro) {
      if (this.drill) d.toast(L ? 'Garde la roue, prends ton relais d’un tour, puis « Relais »' : tx('Hold the wheel, take a one-lap pull, then “Relay”'));
      this.intro = true;
      this.board.announce(trackPlayName(this.kind, L), 'info', 2400);
    }
    const held = this.start?.update(dt) ?? null;
    if (held) {
      this.placeAll(dt);
      this.draw(dt);
      return held;
    }
    if (this.t === 0 && !this.drill) {
      d.stage.releaseHolders();
      d.lane(TRACK_LANES.black);
    }
    this.t += dt;
    // Joueur qui peine à tenir : la file lève un peu le pied plutôt que de le lâcher tout de suite.
    const loose = this.mine.looseM('me');
    const ease = loose > 3 && loose < DROPPED_M ? 0.955 : 1;
    // Mise en route : le premier attend que tout le monde ait pris la roue.
    const settling = distM - d.startD < this.lapM && loose > 0.8 ? speedMs + 0.2 : Infinity;
    const push = (d.me.ftpWatts * 1.75) / d.params.massKg;
    const before = this.mine.front;
    const beforeD = before.d;
    const events = this.mine.update(dt, this.over ? this.pace * 0.75 : Math.min(settling, this.pace * ease), { d: distM, v: speedMs }, push);
    this.relays(events);
    for (const e of events) this.handle(e);
    this.foes?.update(dt, this.over && this.foeTimeS !== null ? this.foePace * 0.75 : this.foePace, undefined, push * 0.75);
    if (this.foes) {
      const f = this.foes.front;
      if (f.d - f.pullFrom > this.lapM * AI_PULL_LAPS && this.distM - f.d > this.lapM) this.foes.swing(f.id);
    }
    if (!this.over) this.times(dt);
    if (this.mine.slotOf('me') > 0) {
      this.looseSum += loose * dt;
      this.looseT += dt;
    }
    this.halfLaps(beforeD, dt);
    this.placeAll(dt);
    const slot = this.mine.slotOf('me');
    this.draft = slot >= 0 ? lineDraft(slot, loose) : 0;
    this.draw(dt);
    return this.over ? null : this.mine.hold(distM);
  }

  /** Relais des IA, et rappel puis relais imposé au joueur resté trop longtemps devant. */
  private relays(out: LineEvent[]): void {
    const f = this.mine.front;
    const left = this.lineM + this.distM - f.d;
    const pulled = f.d - f.pullFrom;
    // Dernier tour : plus de relais, tout le monde finit dans la roue.
    if (left < this.lapM * 1.1) return;
    if (!f.me) {
      if (pulled > this.lapM * AI_PULL_LAPS && this.mine.line.length > 2) this.mine.swing(f.id, out);
      return;
    }
    if (pulled > this.lapM * 0.9 && !this.asked) {
      this.asked = true;
      this.board.announce(this.d.fr ? 'Passe le relais !' : tx('Pass the relay!'), 'info', 1800);
    }
    if (pulled > this.lapM * MY_PULL_LAPS) this.mine.swing('me', out);
  }

  /** Relais demandé par le joueur. */
  relay(): boolean {
    if (this.over || this.mine.front.id !== 'me') {
      this.d.toast(this.d.fr ? 'Attends d’être en tête pour passer le relais' : tx('Wait until you are in front to pass the relay'));
      return true;
    }
    const out: LineEvent[] = [];
    this.mine.swing('me', out);
    for (const e of out) this.handle(e);
    return true;
  }

  private handle(e: LineEvent): void {
    const L = this.d.fr;
    const b = this.board;
    if (e.id !== 'me') {
      if (e.type === 'front' && this.mine.slotOf('me') === 1) this.d.toast(L ? 'À toi au prochain relais' : tx('You are next to pull'));
      return;
    }
    if (e.type === 'front') {
      this.asked = false;
      b.announce(L ? 'À toi de mener !' : tx('Your pull!'), 'good', 1800);
    } else if (e.type === 'swing') {
      this.d.lane(HIGH);
      b.announce(L ? 'Monte et laisse passer' : tx('Swing up and let them by'), 'info', 1600);
    } else if (e.type === 'back') {
      this.d.lane(TRACK_LANES.black);
      b.announce(L ? 'Prends la roue !' : tx('Take the wheel!'), 'info', 1500);
    } else if (e.type === 'loose') b.announce(L ? 'Tu as perdu la roue !' : tx('You lost the wheel!'), 'bad', 1800);
    else {
      this.d.lane(TRACK_LANES.black);
      b.announce(L ? 'Décroché…' : tx('Dropped…'), 'bad', 2600);
    }
  }

  /** Passages de la ligne d'arrivée : temps du troisième. */
  private times(dt: number): void {
    const done = (p: Paceline, from: number, into: Map<string, number>): number | null => {
      for (const m of p.members) {
        const over = m.d - (from + this.distM);
        if (over >= 0 && !into.has(m.id)) into.set(m.id, this.t - Math.min(dt, over / Math.max(1, m.v)));
      }
      const list = [...into.values()].sort((a, b) => a - b);
      return list[this.drill ? 0 : 2] ?? null;
    };
    while (this.table.length <= Math.floor(this.t)) this.table.push(Math.max(0, this.mine.front.d - this.lineM));
    this.foeTimeS ??= this.foes ? done(this.foes, 0, this.foeCrossed) : null;
    this.timeS ??= done(this.mine, this.lineM, this.crossed);
    if (this.timeS !== null) return this.finish();
    if (this.foes && !this.caught) {
      const s = pursuitState(this.mine.front.d - this.lineM, this.foes.front.d, this.lapM);
      if (s.caught === 'me') {
        this.caught = 'me';
        this.finish();
      } else if (s.caught === 'rival' && this.foeTimeS === null) {
        this.caught = 'rival';
        this.board.announce(this.d.fr ? 'Ils vous ont rattrapés… finissez !' : tx('They caught you… finish it!'), 'bad', 3200);
      }
    }
  }

  private halfLaps(beforeD: number, dt: number): void {
    const run = this.mine.front.d - this.lineM;
    const k = Math.floor(run / (this.lapM / 2));
    if (!this.over && k > this.half) {
      this.half = k;
      if (this.foes) {
        // Écart en temps au passage du demi-tour, d'après l'avance et l'allure du moment.
        const lead = run - this.foes.front.d;
        this.gapS = -lead / Math.max(4, this.foes.front.v);
        if (k % 2 === 0 && k > 1) this.board.announce(fmtGap(this.gapS, this.d.fr), this.gapS <= 0 ? 'good' : 'bad', 1200);
      }
    }
    if (!this.belled && !this.over && this.distM - run <= this.lapM && beforeD + dt > 0) {
      this.belled = true;
      ringBell(this.d.bellOut());
      this.board.announce(this.d.fr ? 'Dernier tour !' : tx('Last lap!'), 'info', 2600);
    }
  }

  private place(m: Paceline['members'][number], fig: TrackFigure, from: number, dt: number): void {
    const start = !this.drill && this.start?.running ? fig.lateral : TRACK_LANES.black;
    fig.place(dt, from + m.d, m.v, m.state === 'swing' ? HIGH : start);
  }

  private placeAll(dt: number): void {
    for (const m of this.mine.members) {
      const mate = this.mates.get(m.id);
      if (mate) this.place(m, mate.fig, 0, dt);
    }
    if (this.foes) for (const m of this.foes.members) this.place(m, this.foeFigs.get(m.id)!.fig, this.d.startD + this.lapM / 2, dt);
  }

  private get win(): boolean {
    return this.caught === 'me' || (this.caught !== 'rival' && this.timeS !== null && (this.foeTimeS === null || this.timeS <= this.foeTimeS));
  }

  private finish(): void {
    if (this.over) return;
    this.over = true;
    const { d } = this;
    const L = d.fr;
    const me = this.mine.get('me')!;
    if (this.drill) {
      const gap = this.looseT ? this.looseSum / this.looseT : 0;
      const grade = gap < 0.35 ? (L ? 'Roue parfaite' : tx('Perfect wheel')) : gap < 1.2 ? (L ? 'Bonne roue' : tx('Good wheel')) : L ? 'Reste plus près de la roue' : tx('Stay closer to the wheel');
      this.board.showFinal(trackPlayName(this.kind, L), [{ rank: 1, name: grade, value: L ? `${me.pulls} relais · ${gap.toFixed(1).replace('.', ',')} m d’écart moyen` : tx`${me.pulls} pulls · ${gap.toFixed(1)} m average gap`, me: true, out: false }], L ? 'Exercice terminé' : tx('Drill complete'), true);
    } else {
      // L'équipe adverse n'a pas fini : son temps se déduit de ce qu'il lui reste à faire.
      const foe = this.foes!;
      const third = [...foe.members].sort((a, b) => b.d - a.d)[2]!;
      this.foeTimeS ??= this.t + Math.max(0, this.distM - third.d) / Math.max(4, this.foePace);
      const win = this.win;
      const saved = this.timeS !== null ? saveTrackRecord(d.track.route.id, 'team', { timeS: this.timeS, distM: this.distM, splits: [], table: this.table }) : null;
      const rows = this.finalRows(win);
      const line = `${win ? (L ? 'Victoire de ton équipe !' : tx('Your team wins!')) : L ? 'Deuxièmes' : tx('Second place')}${saved?.record ? (L ? ' · record d’équipe !' : tx(' · team record!')) : ''}`;
      this.board.announce(this.caught === 'me' ? (L ? 'Rattrapés ! Victoire' : tx('Caught! You win')) : fmtClock(this.timeS ?? this.t, 2, L), win ? 'good' : 'info', 3200);
      if (win) ringBell(d.bellOut(), 2);
      setTimeout(() => {
        if (this.gone) return;
        this.board.showFinal(trackPlayName(this.kind, L), rows, line, true);
        // Sur le podium : trois coureurs de l'équipe gagnante.
        const names = win ? ['me', ...this.mates.keys()] : [...this.foeFigs.keys()];
        d.stage.podium(names.slice(0, 3).map((id) => ({ name: this.nameOf(id), value: '', me: id === 'me', look: id === 'me' ? d.me.look : (this.mates.get(id) ?? this.foeFigs.get(id))!.cast.look })));
      }, 2600);
    }
    setTimeout(() => this.board.hideFinal(), 14000);
    this.onDone?.();
  }

  private finalRows(win: boolean): TrackBoardRow[] {
    const L = this.d.fr;
    const t = (s: number | null) => (s === null ? '' : fmtClock(s, 2, L));
    const a = { name: L ? 'Ton équipe' : tx('Your team'), me: true, out: false, value: this.caught === 'me' ? (L ? 'rattrapage' : tx('catch')) : t(this.timeS) };
    const b = { name: L ? 'Adversaires' : tx('Opponents'), me: false, out: false, value: this.caught === 'me' ? '' : t(this.foeTimeS) };
    return (win ? [a, b] : [b, a]).map((r, i) => ({ ...r, rank: i + 1 }));
  }

  private draw(dt: number): void {
    this.boardClock -= dt;
    if (this.boardClock > 0) return;
    this.boardClock = 0.1;
    const v = this.view();
    this.lastView = v;
    if (!this.hidden) this.board.set(v);
    setVerriereScreen({ title: v.title, big: v.big, lines: [v.info], tone: v.bell ? 'bell' : 'info', ...(this.foes ? { rows: this.scoreRows().map((r) => ({ rank: r.rank, name: r.name, value: r.value, me: r.me })) } : {}) });
    this.d.stage.laps(Math.max(0, Math.ceil((this.distM - (this.mine.front.d - this.lineM)) / this.lapM - 0.01)));
  }

  private scoreRows(): TrackBoardRow[] {
    const L = this.d.fr;
    const g = this.gapS ?? 0;
    const a = { name: L ? 'Ton équipe' : tx('Your team'), me: true, out: false, value: g > 0 ? fmtGap(g, L) : '' };
    const b = { name: L ? 'Adversaires' : tx('Opponents'), me: false, out: false, value: g <= 0 && this.gapS !== null ? fmtGap(-g, L) : '' };
    return (g <= 0 ? [a, b] : [b, a]).map((r, i) => ({ ...r, rank: i + 1 }));
  }

  private view(): TrackBoardView {
    const L = this.d.fr;
    const run = Math.max(0, Math.min(this.distM, this.mine.front.d - this.lineM));
    const laps = Math.round(this.distM / this.lapM);
    const slot = this.mine.slotOf('me');
    const me = this.mine.get('me')!;
    const loose = this.mine.looseM('me');
    const left = Math.max(0, this.lapM - (me.d - me.pullFrom));
    let info: string;
    if (this.start?.running) info = L ? 'Deuxième roue au départ' : tx('Second wheel at the start');
    else if (slot === 0) info = L ? `Tu mènes · relais dans ${Math.round(left)} m` : tx`Pulling · relay in ${Math.round(left)} m`;
    else if (me.state === 'swing') info = L ? 'Laisse-toi glisser derrière' : tx('Drift back to the tail');
    else if (me.state === 'dropped') info = L ? 'Décroché : reviens ou finis' : tx('Dropped: get back or finish');
    else info = L ? `${slot + 1}e roue · ${slot === 1 ? 'à toi ensuite' : `encore ${slot} devant`}` : slot === 1 ? tx('2nd wheel · you are next') : tx`Wheel ${slot + 1} · ${slot} ahead`;
    const rows = this.mine.line.map((m, i): TrackBoardRow => ({ rank: i + 1, name: this.nameOf(m.id), ...(m.me ? (this.d.me.nationality ? { nationality: this.d.me.nationality } : {}) : { nationality: this.mates.get(m.id)!.cast.nationality }), value: i === 0 ? (L ? 'mène' : tx('pulls')) : '', me: m.me, out: false }));
    return {
      title: trackPlayName(this.kind, L),
      lap: `${L ? 'Tour' : tx('Lap')} ${Math.min(laps, Math.floor(run / this.lapM) + 1)} / ${laps}`,
      big: this.drill ? `${Math.round(this.mine.front.v * 3.6)}` : fmtClock(this.timeS ?? this.t, this.timeS !== null ? 2 : 1, L),
      bigUnit: this.drill ? 'km/h' : this.gapS !== null ? fmtGap(this.gapS, L) : '',
      bell: !this.over && this.belled,
      info,
      danger: slot > 0 && loose > 1.5 ? (loose > LINE_GAP_M * 2 ? 'last' : 'warn') : 'none',
      dangerText: L ? `Roue à ${loose.toFixed(1).replace('.', ',')} m : recolle !` : tx`Wheel ${loose.toFixed(1)} m ahead: close it!`,
      rows,
    };
  }

  report(routeName: string): { result: StageResult; riders: Record<string, { name: string }> } | null {
    if (this.drill || !this.over) return null;
    const L = this.d.fr;
    const order = this.win ? ['me', 'rival'] : ['rival', 'me'];
    return {
      result: { kind: 'tt', route: `${trackPlayName(this.kind, L)} · ${routeName}`, times: { me: this.timeS ?? this.t, rival: this.foeTimeS ?? this.t }, order, marks: [] },
      riders: { me: { name: L ? 'Ton équipe' : tx('Your team') }, rival: { name: L ? 'Adversaires' : tx('Opponents') } },
    };
  }

  myRank(): number {
    return this.over && !this.drill ? (this.win ? 1 : 2) : 0;
  }

  setVisible(on: boolean): void {
    this.hidden = !on;
    this.board.setVisible(on);
  }

  dispose(): void {
    this.gone = true;
    setVerriereScreen(null);
    this.board.dispose();
    for (const m of [...this.mates.values(), ...this.foeFigs.values()]) m.fig.dispose();
  }

  /** Coureurs à présenter avant le départ. */
  field(): Array<{ name: string; root: TrackFigure['avatar']['root'] }> {
    return [...this.mates.values()].map((m) => ({ name: m.cast.name, root: m.fig.avatar.root }));
  }
}
