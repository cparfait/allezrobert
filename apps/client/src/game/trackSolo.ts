import type { FriendGhostLap } from '@allezrobert/shared';
import { DEFAULT_LOOK } from '@allezrobert/shared';
import { tx } from '../i18n/index.ts';
import { rng } from '../engine/noise.ts';
import { ringBell, TrackBoard, type TrackBoardRow, type TrackBoardView } from '../ui/trackBoard.ts';
import { setVerriereScreen } from '../world/lands/verriereInfield.ts';
import { trackVenue } from '../world/lands/velodromes.ts';
import { castRider, TrackFigure, type TrackCast } from './trackFigure.ts';
import { isPursuitKind, StandingStart, trackPlayName, type TrackGame, type TrackGameDeps, type TrackHold } from './trackGame.ts';
import { readTrackRecord, saveTrackRecord, type TrackRecord } from './trackRecords.ts';
import { fmtClock, fmtGap, pursuitState, simulateRun, soloSpec, tableAt, tableTimeAt, TimedRun, type SoloKind } from './trackTimed.ts';
import type { StageResult } from './stageRace.ts';

export type PursuitRival = 'ai' | 'best' | 'friend';

/** Identifiant de fantôme d'une épreuve de piste sur le serveur (PUT /ghost, GET /friends/ghost). */
export const trackGhostId = (routeId: string, kind: SoloKind): string => `${trackVenue(routeId)?.route ?? routeId}~${kind}`;

/** Puissance tenable d'une IA sur la durée de l'épreuve (× FTP). */
const EFFORT: Record<SoloKind, number> = { flyinglap: 2, tt500: 1.9, kilo: 1.65, hour: 0.97, pursuit3: 1.18, pursuit4: 1.13 };

interface Rival {
  who: PursuitRival;
  cast: TrackCast;
  table: number[];
  figure: TrackFigure;
}

/**
 * Chronos et poursuites : chronomètre, écarts à chaque demi-tour avec le record (ou l'adversaire), fantôme de son
 * record, adversaire de l'autre côté de la piste, cloche, record battu. Règles : trackTimed.ts.
 */
export class SoloGame implements TrackGame {
  lastView: TrackBoardView | null = null;
  onDone?: () => void;
  private readonly board = new TrackBoard();
  private readonly run: TimedRun;
  private readonly start: StandingStart | null;
  private readonly record: TrackRecord | null;
  private readonly ghost: TrackFigure | null = null;
  private rival: Rival | null = null;
  private readonly pursuit: boolean;
  private t = 0;
  private boardClock = 0;
  private over = false;
  private caught: 'me' | 'rival' | null = null;
  private rank = 0;
  private gap: number | null = null;
  private intro = false;
  private hidden = false;
  private gone = false;

  constructor(private readonly d: TrackGameDeps, readonly kind: SoloKind, rival: PursuitRival, friend?: Promise<FriendGhostLap | null>) {
    const lapM = d.track.length;
    this.pursuit = isPursuitKind(kind);
    this.run = new TimedRun(soloSpec(kind, lapM), lapM);
    this.record = readTrackRecord(d.track.route.id, kind);
    this.start = this.run.spec.standing ? new StandingStart(d, this.board) : null;
    if (this.pursuit) {
      const use = rival === 'best' && this.record ? 'best' : 'ai';
      this.setRival(use, use === 'best' ? { name: d.fr ? 'Mon record' : tx('My record'), nationality: d.me.nationality ?? 'FR', look: d.me.look } : null, use === 'best' ? this.record!.table : null);
      if (rival === 'best' && !this.record) d.toast(d.fr ? 'Pas encore de record : un adversaire IA le remplace' : tx('No record yet: an AI opponent steps in'));
      if (rival === 'friend')
        void (friend ?? Promise.resolve(null)).then((g) => {
          if (this.gone || (this.start ? !this.start.running : this.t > 0)) return;
          if (g) {
            this.setRival('friend', { name: g.name, nationality: g.look?.nationality ?? 'FR', look: { ...DEFAULT_LOOK, ...g.look } }, g.dist);
            d.toast(`${d.fr ? 'Poursuite contre' : tx('Pursuit against')} ${g.name} · ${fmtClock(g.lapTimeS, 1, d.fr)}`);
          } else d.toast(d.fr ? 'Aucun ami n’a encore couru cette poursuite : adversaire IA' : tx('No friend has ridden this pursuit yet: AI opponent'));
        });
      d.stage.gate(d.startD + lapM / 2, true, 1);
    } else if (this.record) this.ghost = new TrackFigure(d.scene, d.track, d.me.look, { ghost: true, lateral: -1.4 });
    this.ghost?.setVisible(false);
  }

  private setRival(who: PursuitRival, cast: TrackCast | null, table: number[] | null): void {
    this.rival?.figure.dispose();
    const { me, params, aiLevel, scene, track } = this.d;
    const random = rng(Math.floor(Math.random() * 1e6));
    const c = cast ?? castRider(Math.floor(random() * 900), '#2f6db5', '#f4f4f4');
    const t = table ?? simulateRun(me.ftpWatts * aiLevel * EFFORT[this.kind] * (0.96 + random() * 0.08), params, this.run.spec.distM ?? 4000, { wobble: random });
    this.rival = { who, cast: c, table: t, figure: new TrackFigure(scene, track, c.look) };
    this.rival.figure.place(0.016, this.d.startD + this.d.track.length / 2, 0);
  }

  private get comma(): boolean {
    return this.d.fr;
  }

  update(dt: number, distM: number): TrackHold | null {
    const { d } = this;
    const L = d.fr;
    if (!this.intro) {
      this.intro = true;
      this.board.announce(trackPlayName(this.kind, L), 'info', 2400);
      if (!this.start) d.toast(L ? 'Deux tours d’élan, puis un tour chronométré' : tx('Two run-up laps, then one timed lap'));
    }
    const hold = this.start?.update(dt) ?? null;
    if (hold) {
      this.rival?.figure.place(dt, d.startD + d.track.length / 2, 0);
      this.draw(dt);
      return hold;
    }
    if (this.pursuit && this.t === 0) d.stage.gate(d.startD + d.track.length / 2, false, 1);
    // Départ arrêté : l'instant zéro est celui du signal.
    if (this.t === 0 && this.run.spec.standing) this.run.update(0, 0);
    this.t += dt;
    const my = distM - d.startD;
    for (const e of this.run.update(this.t, my)) {
      if (e.type === 'go' && !this.run.spec.standing) this.board.announce(L ? 'Chrono !' : tx('Timing!'), 'good', 1200);
      if (e.type === 'split' && !this.over) this.split(e.split.distM, e.split.t);
      if (e.type === 'bell') {
        ringBell(d.bellOut());
        this.board.announce(this.kind === 'hour' ? (L ? 'Dernière minute !' : tx('Last minute!')) : L ? 'Dernier tour !' : tx('Last lap!'), 'info', 3000);
      }
      if (e.type === 'done') this.finish(e.timeS, e.distM);
    }
    const clock = this.run.clock(this.t);
    if (this.ghost && this.record) {
      const on = this.run.started && !this.over;
      this.ghost.setVisible(on);
      if (on) this.placeOn(this.ghost, this.record.table, clock, d.startD + this.run.spec.launchM, dt);
    }
    if (this.rival) {
      const total = this.run.spec.distM ?? 0;
      const at = tableAt(this.rival.table, this.t);
      this.placeOn(this.rival.figure, this.rival.table, this.t, d.startD + d.track.length / 2, dt);
      if (!this.over && !this.caught) {
        const s = pursuitState(my, at, d.track.length);
        if (s.caught === 'me') {
          this.caught = 'me';
          this.board.announce(L ? 'Rattrapé ! Victoire' : tx('Caught! You win'), 'good', 3500);
          this.finish(this.t, my, true);
        } else if (s.caught === 'rival' && at < total) {
          this.caught = 'rival';
          this.board.announce(L ? 'Il t’a rattrapé… finis ton chrono !' : tx('Caught… finish for your time!'), 'bad', 3500);
        }
      }
    }
    this.draw(dt);
    return null;
  }

  private placeOn(f: TrackFigure, table: readonly number[], t: number, fromM: number, dt: number): void {
    const a = tableAt(table, t), b = tableAt(table, t + 0.25);
    f.place(dt, fromM + a, Math.max(0, (b - a) * 4));
  }

  /** Écart à chaque demi-tour : avec l'adversaire en poursuite, sinon avec le record. */
  private split(distM: number, t: number): void {
    const ref = this.rival ? tableTimeAt(this.rival.table, distM) : (this.record?.splits.find((s) => Math.abs(s.distM - distM) < 1)?.t ?? (this.record ? tableTimeAt(this.record.table, distM) : null));
    this.gap = ref === null ? null : t - ref;
    // Heure : une annonce par kilomètre environ, sinon à chaque demi-tour.
    if (this.gap !== null && this.kind !== 'hour') this.board.announce(fmtGap(this.gap, this.comma), this.gap <= 0 ? 'good' : 'bad', 1300);
  }

  private finish(timeS: number, distM: number, byCatch = false): void {
    if (this.over) return;
    this.over = true;
    const { d } = this;
    const L = d.fr;
    const splits = this.run.splits.map(({ distM: m, t }) => ({ distM: m, t }));
    // Poursuite gagnée par rattrapage avant la distance : pas de temps, donc pas de record.
    const saved = byCatch ? { previous: this.record, record: false } : saveTrackRecord(d.track.route.id, this.kind, { timeS, distM, splits, table: this.run.table });
    const val = (t: number, m: number) => (this.kind === 'hour' ? `${(m / 1000).toFixed(3).replace('.', L ? ',' : '.')} km` : fmtClock(t, 2, this.comma));
    const mine = val(timeS, distM);
    const me = { name: L ? 'Toi' : tx('You'), me: true, out: false, ...(d.me.nationality ? { nationality: d.me.nationality } : {}) };
    let rows: TrackBoardRow[];
    let line: string;
    if (this.rival) {
      const theirs = tableTimeAt(this.rival.table, this.run.spec.distM ?? 0);
      const win = byCatch || (this.caught !== 'rival' && (theirs === null || timeS <= theirs));
      this.rank = win ? 1 : 2;
      const other = { name: this.rival.cast.name, nationality: this.rival.cast.nationality, me: false, out: false, value: theirs === null ? '' : fmtClock(theirs, 2, this.comma) };
      const mineRow = { ...me, value: byCatch ? (L ? 'rattrapage' : tx('catch')) : mine };
      rows = (win ? [mineRow, other] : [other, mineRow]).map((r, i) => ({ ...r, rank: i + 1 }));
      const gap = theirs === null || byCatch ? '' : ` (${fmtGap(timeS - theirs, this.comma)})`;
      line = win ? (L ? `Victoire${gap}` : tx`You win${gap}`) : L ? `Battu${gap}` : tx`Beaten${gap}`;
    } else {
      this.rank = 1;
      rows = [{ ...me, rank: 1, value: mine }];
      if (saved.previous) {
        const old = { name: saved.record ? (L ? 'Ancien record' : tx('Old record')) : L ? 'Ton record' : tx('Your record'), me: false, out: false, value: val(saved.previous.timeS, saved.previous.distM) };
        rows = (saved.record ? [rows[0]!, { ...old, rank: 2 }] : [{ ...old, rank: 1 }, { ...rows[0]!, rank: 2 }]);
        this.rank = saved.record ? 1 : 2;
      }
      line = saved.record && saved.previous
        ? this.kind === 'hour' ? (L ? `Record battu de ${Math.round(distM - saved.previous.distM)} m !` : tx`Record beaten by ${Math.round(distM - saved.previous.distM)} m!`) : L ? `Record battu de ${fmtClock(saved.previous.timeS - timeS, 2)} s !` : tx`Record beaten by ${fmtClock(saved.previous.timeS - timeS, 2, false)} s!`
        : saved.record ? (L ? 'Premier temps de référence enregistré' : tx('First reference time saved')) : saved.previous ? (this.kind === 'hour' ? `−${Math.round(saved.previous.distM - distM)} m` : fmtGap(timeS - saved.previous.timeS, this.comma)) : '';
    }
    if (saved.record) {
      this.onRecord?.({ lapTimeS: timeS, dist: this.run.table });
      if (this.rival) line += L ? ' · record personnel !' : tx(' · personal best!');
    }
    if (!byCatch) this.board.announce(mine, this.rank === 1 ? 'good' : 'info', 3500);
    if (this.rank === 1) ringBell(d.bellOut(), 2);
    setTimeout(() => {
      if (this.gone) return;
      this.board.showFinal(trackPlayName(this.kind, L), rows, line, true);
      // Podium de la salle : à la poursuite, ou pour un record battu.
      if (this.rival || (saved.record && saved.previous)) d.stage.podium(rows.filter((r) => this.rival || r.me).map((r) => ({ name: r.name, value: r.value, me: r.me, look: r.me ? d.me.look : this.rival!.cast.look })));
    }, 2600);
    setTimeout(() => this.board.hideFinal(), 14000);
    this.onDone?.();
  }

  /** Record battu : table à envoyer au serveur (les amis le retrouvent). */
  onRecord?: (lap: { lapTimeS: number; dist: number[] }) => void;

  private draw(dt: number): void {
    this.boardClock -= dt;
    if (this.boardClock > 0) return;
    this.boardClock = 0.1;
    const v = this.view();
    this.lastView = v;
    if (!this.hidden) this.board.set(v);
    setVerriereScreen({ title: v.title, big: v.big, lines: [v.info], tone: v.bell ? 'bell' : 'info', ...(v.rows.length > 1 ? { rows: v.rows.map((r) => ({ rank: r.rank, name: r.name, value: r.value, me: r.me })) } : {}) });
    const { distM, launchM, durationS } = this.run.spec;
    this.d.stage.laps(durationS ? Math.ceil((durationS - this.run.clock(this.t)) / 60) : Math.max(0, Math.ceil(((distM ?? 0) + launchM - this.run.position) / this.d.track.length - 0.01)));
  }

  private view(): TrackBoardView {
    const L = this.d.fr;
    const lap = this.d.track.length;
    const { distM, launchM, durationS } = this.run.spec;
    const clock = this.run.clock(this.t);
    const my = this.run.done ? this.run.distM : Math.max(0, this.run.position - launchM);
    const laps = distM ? Math.ceil(distM / lap - 0.01) : 0;
    const rows: TrackBoardRow[] = [];
    let info: string;
    if (this.start?.running) info = this.pursuit ? `${L ? 'Contre' : tx('Against')} ${this.rival?.cast.name ?? ''}` : this.record ? `${L ? 'Record' : tx('Record')} : ${this.kind === 'hour' ? `${(this.record.distM / 1000).toFixed(3)} km` : fmtClock(this.record.timeS, 2, this.comma)}` : L ? 'Premier essai : pose ton temps' : tx('First go: set your time');
    else if (!this.run.started) info = L ? 'Élan : lance-toi pour la ligne' : tx('Run-up: build speed for the line');
    else if (this.pursuit && this.rival) {
      const s = pursuitState(my, tableAt(this.rival.table, this.t), lap);
      info = this.caught === 'rival' ? (L ? 'Finis pour ton chrono' : tx('Finish for your time')) : s.leadM >= 0 ? (L ? `Encore ${Math.round(s.toCatchM)} m pour le rattraper` : tx`${Math.round(s.toCatchM)} m to catch them`) : L ? `Il est à ${Math.round(lap / 2 + s.leadM)} m derrière toi` : tx`They are ${Math.round(lap / 2 + s.leadM)} m behind you`;
      const lead = this.gap ?? 0;
      const a = { name: L ? 'Toi' : tx('You'), ...(this.d.me.nationality ? { nationality: this.d.me.nationality } : {}), me: true, out: false, value: lead <= 0 ? '' : fmtGap(lead, this.comma) };
      const b = { name: this.rival.cast.name, nationality: this.rival.cast.nationality, me: false, out: false, value: lead <= 0 ? fmtGap(-lead, this.comma) : '' };
      rows.push(...(lead <= 0 ? [a, b] : [b, a]).map((r, i) => ({ ...r, rank: i + 1 })));
    } else {
      info = this.gap === null ? (this.record ? (L ? 'Contre ton record' : tx('Against your record')) : L ? 'Temps de référence' : tx('Reference time')) : `${L ? 'Écart au record' : tx('Gap to record')} : ${fmtGap(this.gap, this.comma)}`;
      for (const s of this.run.splits.slice(-4)) {
        const prev = this.run.splits[s.k - 2];
        rows.push({ rank: s.k, name: `${Math.round(s.distM)} m`, me: false, out: false, value: fmtClock(s.t - (prev?.t ?? 0), 2, this.comma) });
      }
    }
    const last = distM !== undefined && distM >= 1000 && this.run.started && !this.run.done && distM - my <= lap;
    return {
      title: trackPlayName(this.kind, L),
      lap: durationS ? `${(my / 1000).toFixed(2).replace('.', L ? ',' : '.')} km` : !this.run.started && !this.run.spec.standing ? (L ? 'Élan' : tx('Run-up')) : laps > 1 ? `${L ? 'Tour' : tx('Lap')} ${Math.min(laps, Math.floor(my / lap) + 1)} / ${laps}` : '',
      big: fmtClock(clock, this.run.done ? 2 : 1, this.comma),
      bigUnit: '',
      bell: last,
      info,
      danger: 'none',
      dangerText: '',
      rows,
    };
  }

  report(routeName: string): { result: StageResult; riders: Record<string, { name: string }> } | null {
    if (!this.rival || !this.over) return null;
    const theirs = tableTimeAt(this.rival.table, this.run.spec.distM ?? 0) ?? this.run.timeS;
    const order = this.rank === 1 ? ['me', 'rival'] : ['rival', 'me'];
    const mine = this.run.done ? this.run.timeS : this.t;
    return {
      result: { kind: 'tt', route: `${trackPlayName(this.kind, this.d.fr)} · ${routeName}`, times: { me: mine, rival: theirs }, order, marks: [] },
      riders: { me: { name: this.d.me.name }, rival: { name: this.rival.cast.name } },
    };
  }

  myRank(): number {
    return this.over && this.rival ? this.rank : 0;
  }

  setVisible(on: boolean): void {
    this.hidden = !on;
    this.board.setVisible(on);
  }

  dispose(): void {
    this.gone = true;
    setVerriereScreen(null);
    this.board.dispose();
    this.ghost?.dispose();
    this.rival?.figure.dispose();
  }
}

/** Poursuite en direct contre un ami (salle de course du serveur) : tableau, écart et cloche ; le serveur classe. */
export class LivePursuit {
  lastView: TrackBoardView | null = null;
  private readonly board = new TrackBoard();
  private clock = 0;
  private half = 0;
  private belled = false;
  private caught = false;
  private hidden = false;

  constructor(private readonly d: Pick<TrackGameDeps, 'track' | 'startD' | 'fr' | 'bellOut' | 'stage'>, private readonly laps: number) {
    d.stage.gated = true;
    d.stage.gate(d.startD, true, 0);
    d.stage.gate(d.startD + d.track.length / 2, true, 1);
  }

  /** Heure du départ et temps affiché (s) : horloge réelle, comme celle du serveur, arrêtée à l'arrivée. */
  private t0 = 0;
  private clockS = 0;

  /** @param rivalM distance de l'ami, décalage d'un demi-tour compris (m), ou null s'il n'est pas là */
  update(dt: number, elapsedS: number, distM: number, rival: { name: string; distM: number; speedMs: number } | null): void {
    const lap = this.d.track.length;
    const L = this.d.fr;
    if (this.d.stage.gated) {
      this.d.stage.gated = false;
      for (const slot of [0, 1]) this.d.stage.gate(this.d.startD, false, slot);
      this.t0 = performance.now() - elapsedS * 1000;
    }
    const my = Math.max(0, distM - this.d.startD);
    if (my < this.laps * lap) this.clockS = (performance.now() - this.t0) / 1000;
    const theirs = rival ? rival.distM - lap / 2 - this.d.startD : 0;
    const s = pursuitState(my, theirs, lap);
    const gapS = rival ? -s.leadM / Math.max(4, rival.speedMs) : 0;
    const k = Math.floor(my / (lap / 2));
    if (k > this.half) {
      this.half = k;
      if (rival && k > 1 && my < this.laps * lap) this.board.announce(fmtGap(gapS, L), gapS <= 0 ? 'good' : 'bad', 1200);
    }
    if (!this.belled && my >= (this.laps - 1) * lap) {
      this.belled = true;
      ringBell(this.d.bellOut());
      this.board.announce(L ? 'Dernier tour !' : tx('Last lap!'), 'info', 2600);
    }
    if (rival && s.caught && !this.caught) {
      this.caught = true;
      this.board.announce(s.caught === 'me' ? (L ? 'Rattrapé !' : tx('Caught!')) : L ? 'Il t’a rattrapé…' : tx('You were caught…'), s.caught === 'me' ? 'good' : 'bad', 3200);
    }
    this.clock -= dt;
    if (this.clock > 0) return;
    this.clock = 0.1;
    const a = { name: L ? 'Toi' : tx('You'), me: true, out: false, value: gapS > 0 ? fmtGap(gapS, L) : '' };
    const b = { name: rival?.name ?? '…', me: false, out: false, value: gapS <= 0 && rival ? fmtGap(-gapS, L) : '' };
    const v: TrackBoardView = {
      title: L ? 'Poursuite en direct' : tx('Live pursuit'),
      lap: `${L ? 'Tour' : tx('Lap')} ${Math.min(this.laps, Math.floor(my / lap) + 1)} / ${this.laps}`,
      big: fmtClock(this.clockS, 1, L),
      bigUnit: '',
      bell: this.belled && my < this.laps * lap,
      info: !rival ? (L ? 'En attente de ton ami' : tx('Waiting for your friend')) : this.caught ? (s.leadM >= 0 ? (L ? 'Rattrapé !' : tx('Caught!')) : L ? 'Il t’a rattrapé…' : tx('You were caught…')) : s.leadM >= 0 ? (L ? `Encore ${Math.round(s.toCatchM)} m pour le rattraper` : tx`${Math.round(s.toCatchM)} m to catch them`) : L ? `Il est à ${Math.round(lap / 2 + s.leadM)} m derrière toi` : tx`They are ${Math.round(lap / 2 + s.leadM)} m behind you`,
      danger: 'none',
      dangerText: '',
      rows: (gapS <= 0 ? [a, b] : [b, a]).map((r, i) => ({ ...r, rank: i + 1 })),
    };
    this.lastView = v;
    if (!this.hidden) this.board.set(v);
    setVerriereScreen({ title: v.title, big: v.big, lines: [v.info], tone: v.bell ? 'bell' : 'info', rows: v.rows.map((r) => ({ rank: r.rank, name: r.name, value: r.value, me: r.me })) });
    this.d.stage.laps(Math.max(0, this.laps - Math.floor(my / lap)));
  }

  setVisible(on: boolean): void {
    this.hidden = !on;
    this.board.setVisible(on);
  }

  dispose(): void {
    setVerriereScreen(null);
    this.board.dispose();
  }
}
