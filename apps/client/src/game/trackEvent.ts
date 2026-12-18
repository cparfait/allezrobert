import type * as THREE from 'three/webgpu';
import type { RouteTrack } from '@allezrobert/shared';
import { tx } from '../i18n/index.ts';
import { rng } from '../engine/noise.ts';
import { Derny } from '../world/derny.ts';
import { setVerriereScreen } from '../world/lands/verriereInfield.ts';
import { ringBell, TrackBoard, type TrackBoardRow, type TrackBoardView } from '../ui/trackBoard.ts';
import type { Peloton, PelotonRider } from './peloton.ts';
import type { StageResult } from './stageRace.ts';
import {
  dernyEndKmhFor,
  ELIMINATION_EVERY, POINTS_SPRINT_EVERY, TEMPO_FIRST_LAP, TrackRace,
  type TrackEventKind, type TrackRaceEvent, type TrackRow,
} from './trackRace.ts';

/**
 * Épreuve de piste en cours (vélodrome de la Verrière) : règles (trackRace.ts), tactique des IA du peloton (sprints
 * avant les lignes qui comptent, remontée des derniers en élimination, sprint long au keirin), derny du keirin,
 * tableau et annonces à l'écran (ui/trackBoard.ts), cloche du dernier tour, puis bilan pour l'écran de fin de sortie.
 * Branchée par main.ts en course locale sur la Verrière (réglage « Épreuve »).
 */

export const TRACK_EVENT_NAMES: Record<TrackEventKind, { fr: string; en: string }> = {
  scratch: { fr: 'Scratch', en: 'Scratch' },
  elimination: { fr: 'Élimination', en: 'Elimination' },
  points: { fr: 'Course aux points', en: 'Points race' },
  tempo: { fr: 'Tempo', en: 'Tempo race' },
  keirin: { fr: 'Keirin', en: 'Keirin' },
};

export function trackEventName(kind: TrackEventKind, fr: boolean): string {
  return fr ? TRACK_EVENT_NAMES[kind].fr : tx(TRACK_EVENT_NAMES[kind].en);
}

export interface TrackEventDeps {
  kind: TrackEventKind;
  /** Tours effectifs (trackLaps). */
  laps: number;
  scene: THREE.Scene;
  track: RouteTrack;
  peloton: Peloton;
  /** Distance du départ de l'épreuve sur l'itinéraire (m). */
  startD: number;
  me: { name: string; nationality?: string };
  fr: boolean;
  toast: (text: string) => void;
  /** Sortie audio pour la cloche (sortie voix du jeu), null si coupé. */
  bellOut: () => { ctx: BaseAudioContext; dest: AudioNode } | null;
}

/** Projet d'attaque d'une IA pour la prochaine ligne qui compte. */
interface Plan {
  line: number;
  atM: number;
  go: boolean;
  done: boolean;
}

const ME = 'me';

export class TrackEvent {
  readonly race: TrackRace;
  private readonly board = new TrackBoard();
  private readonly derny: Derny | null;
  private readonly positions = new Map<string, number>();
  private readonly plans = new Map<string, Plan>();
  private readonly random = rng(Math.floor(Math.random() * 1e6));
  private boardClock = 0;
  private t = 0;
  private myDist = 0;
  private finalShown = false;
  /** Fin de l'épreuve (classement final). */
  onDone?: (rows: TrackRow[]) => void;

  constructor(private readonly d: TrackEventDeps) {
    const entrants = [
      { id: ME, name: d.me.name, me: true, ...(d.me.nationality ? { nationality: d.me.nationality } : {}) },
      ...d.peloton.riders.map((r) => ({ id: r.id, name: r.name, nationality: r.nationality })),
    ];
    this.race = new TrackRace({ kind: d.kind, lapM: d.track.length, laps: d.laps, entrants });
    d.peloton.trackMode = true;
    d.peloton.trackPace = (r) => this.paceOf(r);
    if (this.race.derny) {
      // La derny part juste devant le premier de la grille.
      let front = 0;
      for (const r of d.peloton.riders) front = Math.max(front, r.state.distM - d.startD);
      this.race.derny.d = Math.max(8, front + 6);
      this.derny = new Derny(d.scene, d.track);
    } else this.derny = null;
  }

  private get fr(): boolean {
    return this.d.fr;
  }

  /** Allure de tête d'une IA (× allure du groupe) : un peu plus vive dans le final. */
  private paceOf(r: PelotonRider): number {
    const race = this.race;
    // Derrière la derny, tout le monde suit : l'allure visée dépasse la sienne et c'est la roue de devant qui retient
    // (sinon les plus faibles décrochaient dès 35 km/h).
    if (race.derny?.on) return 1.6;
    const left = race.lapsLeft;
    let f = this.d.kind === 'points' || this.d.kind === 'tempo' ? 1.06 : 1;
    if (left <= 2) f *= 1.12;
    if (this.d.kind === 'keirin' && !race.derny?.on) f *= 1.25;
    // Un peu de variété d'un coureur à l'autre (le peloton ne roule pas comme un seul homme).
    return f * (0.97 + ((r.id.charCodeAt(r.id.length - 1) * 37) % 7) / 100);
  }

  /** Prochaine ligne qui compte pour ce coureur (n° de ligne) et si c'est l'arrivée. */
  private keyLine(dist: number): { line: number; finish: boolean } {
    const lap = this.d.track.length;
    const done = Math.floor(dist / lap);
    const laps = this.race.laps;
    switch (this.d.kind) {
      case 'elimination': {
        const k = (Math.floor(done / ELIMINATION_EVERY) + 1) * ELIMINATION_EVERY;
        return { line: k, finish: this.race.activeCount() <= 2 };
      }
      case 'points': {
        const k = Math.min(laps, (Math.floor(done / POINTS_SPRINT_EVERY) + 1) * POINTS_SPRINT_EVERY);
        return { line: k, finish: k >= laps };
      }
      case 'tempo':
        return done + 1 >= TEMPO_FIRST_LAP ? { line: Math.min(laps, done + 1), finish: done + 1 >= laps } : { line: laps, finish: true };
      default:
        return { line: laps, finish: true };
    }
  }

  /** Tactique des IA : chacune tire au sort où (et si) elle lance son effort avant la prochaine ligne qui compte. */
  private tactics(order: readonly string[]): void {
    const lap = this.d.track.length;
    const kind = this.d.kind;
    const dernyOn = !!this.race.derny?.on;
    for (const r of this.d.peloton.riders) {
      const dist = r.state.distM - this.d.startD;
      const { line, finish } = this.keyLine(dist);
      let plan = this.plans.get(r.id);
      if (!plan || plan.line !== line) {
        const pick = (lo: number, hi: number) => lo + this.random() * (hi - lo);
        const sprinter = r.ai.profile.maxPowerFtp >= 1.7;
        let atM: number, go: boolean;
        if (finish && kind === 'keirin') [atM, go] = [pick(280, 650), true];
        else if (finish) [atM, go] = [sprinter ? pick(130, 220) : pick(180, 330), true];
        else if (kind === 'points') [atM, go] = [pick(120, 260), this.random() < 0.55];
        else if (kind === 'tempo') [atM, go] = [pick(60, 150), this.random() < 0.2];
        else if (kind === 'elimination') [atM, go] = [pick(90, 180), this.random() < 0.25];
        else [atM, go] = [0, false];
        plan = { line, atM, go, done: false };
        this.plans.set(r.id, plan);
      }
      if (plan.done || (kind === 'keirin' && dernyOn)) continue;
      const toLine = plan.line * lap - dist;
      // Élimination : les trois derniers remontent quoi qu'il arrive avant la ligne.
      const nearLast = kind === 'elimination' && order.indexOf(r.id) >= order.length - 3;
      if (toLine > 0 && toLine < plan.atM && (plan.go || (nearLast && toLine < 160))) {
        plan.done = true;
        r.ai.orderAttack();
      }
    }
  }

  /**
   * Avance l'épreuve (après `peloton.update`).
   * @param myDistM distance du joueur sur l'itinéraire (m)
   */
  /**
   * Un pas de l'épreuve. Rend, au keirin tant que la derny roule, la distance que le joueur ne doit pas dépasser
   * (main.ts l'y retient, comme les IA : sur home trainer on ne freine pas à temps dans son abri) ; null sinon.
   */
  update(dt: number, myDistM: number, mySpeedMs: number): { maxDistM: number; speedMs: number } | null {
    // Départ donné : nom de l'épreuve en grand.
    if (this.t === 0) this.board.announce(trackEventName(this.d.kind, this.fr), 'info', 2400);
    this.t += dt;
    this.myDist = myDistM - this.d.startD;
    const race = this.race;
    const dy = race.derny;
    // Keirin : personne ne double la derny (les IA restent derrière elle).
    if (dy?.on) {
      for (const r of this.d.peloton.riders) {
        const limit = this.d.startD + dy.d - 1.6;
        if (r.state.distM > limit) {
          r.state.distM = limit;
          r.state.speedMs = Math.min(r.state.speedMs, dy.speedMs);
        }
      }
      this.d.peloton.trackWheel = { distM: this.d.startD + dy.d, speedMs: dy.speedMs, lateral: 0.6 };
      // Vitesse de la derny à la mesure du peloton (sinon, à 50 km/h, seuls les plus forts tenaient).
      race.dernyEndKmh = dernyEndKmhFor(this.d.peloton.paceWkgNow);
    } else this.d.peloton.trackWheel = null;
    this.positions.clear();
    this.positions.set(ME, this.myDist);
    for (const r of this.d.peloton.riders) this.positions.set(r.id, r.state.distM - this.d.startD);
    const events = race.update(this.t, this.positions);
    for (const e of events) this.handle(e);
    if (!race.done) this.tactics(race.onTrackOrder());
    if (this.derny && dy) {
      this.derny.update(dt, this.d.startD + dy.d, dy.speedMs, dy.on);
      if (this.derny.gone) this.derny.root.visible = false;
    }
    this.boardClock -= dt;
    if (this.boardClock <= 0) {
      this.boardClock = 0.25;
      const v = this.view(mySpeedMs);
      this.lastView = v;
      this.board.set(v);
      // Écran géant du vélodrome : la même chose en très gros.
      const leader = race.standings()[0];
      setVerriereScreen({
        title: v.title,
        big: race.done ? (leader ? leader.name.split(' ').at(-1)! : '') : v.bell ? (this.fr ? 'DERNIER TOUR' : tx('LAST LAP')) : `${v.big} ${v.bigUnit}`,
        lines: race.done ? [this.fr ? 'Vainqueur' : tx('Winner')] : [v.info],
        tone: v.bell ? 'bell' : 'info',
      });
    }
    const wheel = race.derny?.on ? race.derny : null;
    return wheel ? { maxDistM: this.d.startD + wheel.d - 1.6, speedMs: wheel.speedMs } : null;
  }

  private name(id: string): string {
    return id === ME ? (this.fr ? 'Toi' : tx('You')) : (this.d.peloton.riders.find((r) => r.id === id)?.name ?? this.race.standings().find((r) => r.id === id)?.name ?? id);
  }

  private handle(e: TrackRaceEvent): void {
    const L = this.fr;
    const b = this.board;
    switch (e.type) {
      case 'lap':
        if (e.lapsLeft === 5 || e.lapsLeft === 3 || e.lapsLeft === 2) this.d.toast(L ? `Encore ${e.lapsLeft} tours` : tx`${e.lapsLeft} laps to go`);
        break;
      case 'bell':
        b.announce(L ? 'Dernier tour !' : tx('Last lap!'), 'info');
        ringBell(this.d.bellOut());
        break;
      case 'sprint': {
        const mine = e.awards.find((a) => a.id === ME);
        if (mine) b.announce(`+${mine.points} ${L ? 'points' : tx('points')}`, 'good');
        const list = e.awards.map((a) => `${this.name(a.id)} ${a.points}`).join(' · ');
        this.d.toast(`${e.final ? (L ? 'Sprint final' : tx('Final sprint')) : L ? `Sprint du tour ${e.lap}` : tx`Lap ${e.lap} sprint`} : ${list}`);
        break;
      }
      case 'tempoPoint':
        if (e.id === ME) b.announce(L ? '+1 point' : tx('+1 point'), 'good', 1400);
        break;
      case 'lapChange':
        if (e.id === ME) b.announce(e.delta > 0 ? (L ? `Tour gagné !${e.points ? ' +20' : ''}` : tx`Lap gained!${e.points ? ' +20' : ''}`) : L ? `Tour perdu${e.points ? ' −20' : ''}` : tx`Lap lost${e.points ? ' −20' : ''}`, e.delta > 0 ? 'good' : 'bad');
        else if (e.delta > 0) this.d.toast(L ? `${this.name(e.id)} prend un tour` : tx`${this.name(e.id)} gains a lap`);
        break;
      case 'eliminated':
        if (e.id === ME) b.announce(L ? 'Éliminé !' : tx('Eliminated!'), 'bad', 3500);
        else {
          this.d.toast(L ? `Éliminé : ${this.name(e.id)} · ${e.left} en course` : tx`Eliminated: ${this.name(e.id)} · ${e.left} left`);
          this.d.peloton.retire(e.id);
        }
        break;
      case 'dernyWarning':
        if (e.id === ME) b.announce(L ? 'Reste derrière la derny !' : tx('Stay behind the derny!'), 'bad');
        break;
      case 'dq':
        if (e.id === ME) b.announce(L ? 'Hors course : derny doublée' : tx('Disqualified: passed the derny'), 'bad', 3500);
        else this.d.peloton.retire(e.id);
        break;
      case 'dernyOff':
        b.announce(L ? 'La derny s’écarte : sprint !' : tx('Derny pulls off: sprint!'), 'info');
        break;
      case 'finished':
        if (e.id === ME && this.d.kind !== 'elimination') b.announce(L ? (e.place === 1 ? 'Victoire !' : `${e.place}e`) : e.place === 1 ? tx('Victory!') : `#${e.place}`, e.place <= 3 ? 'good' : 'info', 3000);
        break;
      case 'done':
        this.finish();
        break;
    }
  }

  private finish(): void {
    if (this.finalShown) return;
    this.finalShown = true;
    const rows = this.race.standings();
    const mine = rows.find((r) => r.me);
    const L = this.fr;
    const n = rows.length;
    const place = mine ? mine.rank : n;
    const line = mine?.status === 'dq' ? (L ? 'Hors course' : tx('Disqualified')) : L ? `Tu finis ${place === 1 ? '1er' : `${place}e`} sur ${n}` : tx`You finished #${place} of ${n}`;
    if (mine?.rank === 1 && mine.status !== 'dq') ringBell(this.d.bellOut(), 2);
    this.board.showFinal(trackEventName(this.d.kind, L), rows.slice(0, 3).map((r) => ({ ...this.row(r), ...(r.status === 'out' ? { value: '', out: false } : {}) })), line);
    setTimeout(() => this.board.hideFinal(), 12000);
    this.onDone?.(rows);
  }

  private row(r: TrackRow): TrackBoardRow {
    const L = this.fr;
    let value = '';
    if (r.status === 'out') value = L ? 'éliminé' : tx('out');
    else if (r.status === 'dq') value = L ? 'hors course' : tx('DSQ');
    else if (this.d.kind === 'points' || this.d.kind === 'tempo') value = `${r.points} pt${Math.abs(r.points) > 1 ? 's' : ''}`;
    else if (r.lapsUp) value = `${r.lapsUp > 0 ? '+' : '−'}${Math.abs(r.lapsUp)} ${L ? 'tour' : tx('lap')}`;
    else if (r.status === 'racing' && this.d.kind !== 'elimination') {
      const lead = Math.max(...[...this.positions.entries()].filter(([id]) => this.race.isActive(id)).map(([, d]) => d));
      const gap = lead - (this.positions.get(r.id) ?? lead);
      value = gap >= 1 ? `−${Math.round(gap)} m` : '';
    }
    return { rank: r.rank, name: r.me ? (L ? 'Toi' : tx('You')) : r.name, ...(r.nationality ? { nationality: r.nationality } : {}), value, me: r.me, out: r.status === 'out' || r.status === 'dq' };
  }

  private view(_mySpeedMs: number): TrackBoardView {
    const L = this.fr;
    const race = this.race;
    const kind = this.d.kind;
    const all = race.standings();
    const left = race.lapsLeft;
    const lap = this.d.track.length;
    const myLapsToKey = Math.max(0, Math.ceil((race.nextKeyLineM() - this.myDist) / lap - 1e-6));
    const tours = (k: number) => (L ? `${k} tour${k > 1 ? 's' : ''}` : tx`${k} lap${k > 1 ? 's' : ''}`);
    let info: string;
    switch (kind) {
      case 'points':
        info = race.nextKeyLineM() >= race.laps * lap ? (L ? 'Sprint final : points doublés' : tx('Final sprint: double points')) : L ? `Sprint dans ${tours(myLapsToKey)} · 5-3-2-1` : tx`Sprint in ${tours(myLapsToKey)} · 5-3-2-1`;
        break;
      case 'tempo':
        info = race.leaderLap >= TEMPO_FIRST_LAP ? (L ? '1 point au premier sur la ligne' : tx('1 point to the first over the line')) : L ? `Points dès le tour ${TEMPO_FIRST_LAP}` : tx`Points from lap ${TEMPO_FIRST_LAP}`;
        break;
      case 'elimination':
        info = race.activeCount() <= 2 ? (L ? 'Finale : le premier sur la ligne gagne' : tx('Final: first over the line wins')) : L ? `Élimination dans ${tours(myLapsToKey)}` : tx`Elimination in ${tours(myLapsToKey)}`;
        break;
      case 'keirin':
        info = race.derny?.on ? (L ? `Derny à ${Math.round(race.derny.speedMs * 3.6)} km/h · ne la double pas` : tx`Derny at ${Math.round(race.derny.speedMs * 3.6)} km/h · don't pass it`) : L ? 'Sprint libre !' : tx('Free sprint!');
        break;
      default:
        info = L ? `Arrivée dans ${tours(left)}` : tx`Finish in ${tours(left)}`;
    }
    let danger: TrackBoardView['danger'] = 'none';
    let dangerText = '';
    if (kind === 'elimination' && race.isActive(ME) && race.activeCount() > 2) {
      const order = race.onTrackOrder();
      const fromLast = order.length - 1 - order.indexOf(ME);
      if (myLapsToKey <= 1 && fromLast === 0) [danger, dangerText] = ['last', L ? 'Tu es dernier !' : tx('You are last!')];
      else if (myLapsToKey <= 1 && fromLast <= 2) [danger, dangerText] = ['warn', L ? `Zone de danger : ${fromLast} derrière toi` : tx`Danger zone: ${fromLast} behind you`];
    }
    // Lignes : élimination = les derniers en course (et moi) ; sinon la tête (et moi).
    let shown: TrackRow[];
    if (kind === 'elimination') {
      const racing = all.filter((r) => r.status === 'racing');
      const order = race.onTrackOrder();
      const byTrack = [...racing].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).map((r, i) => ({ ...r, rank: i + 1 }));
      shown = byTrack.slice(-5);
      const me = byTrack.find((r) => r.me);
      if (me && !shown.includes(me)) shown = [me, ...shown.slice(1)];
    } else {
      shown = all.slice(0, 6);
      const me = all.find((r) => r.me);
      if (me && !shown.includes(me)) shown = [...shown.slice(0, 5), me];
    }
    const elim = kind === 'elimination';
    const active = race.activeCount();
    return {
      title: trackEventName(kind, L),
      lap: elim ? (L ? `Tour ${race.leaderLap}` : tx`Lap ${race.leaderLap}`) : L ? `Tour ${race.leaderLap} / ${race.laps}` : tx`Lap ${race.leaderLap} / ${race.laps}`,
      big: String(elim ? active : left),
      bigUnit: elim ? (L ? 'en course' : tx('left')) : left > 1 ? (L ? 'tours' : tx('laps')) : L ? 'tour' : tx('lap'),
      bell: !elim && left === 1,
      info,
      danger,
      dangerText,
      rows: shown.map((r) => this.row(r)),
    };
  }

  /** Bilan de l'épreuve pour l'écran de fin de sortie (game/raceReport.ts). */
  report(routeName: string): { result: StageResult; riders: Record<string, { name: string }> } {
    const rows = this.race.standings();
    const last = Math.max(0, ...rows.map((r) => r.timeS ?? 0));
    return {
      result: {
        kind: 'road',
        route: `${trackEventName(this.d.kind, this.fr)} · ${routeName}`,
        times: Object.fromEntries(rows.map((r) => [r.id, r.status === 'finished' ? (r.timeS ?? last) : last])),
        order: rows.map((r) => r.id),
        marks: [],
      },
      riders: Object.fromEntries(rows.map((r) => [r.id, { name: r.me ? this.d.me.name : r.name }])),
    };
  }

  /** Place du joueur une fois l'épreuve classée (0 : pas encore classée, ou mis hors course). */
  /** Dernier état du tableau (page Piste du compagnon). */
  lastView: TrackBoardView | null = null;

  myRank(): number {
    if (!this.race.done) return 0;
    const me = this.race.standings().find((r) => r.me);
    // Éliminé : classé à sa place d'élimination ; seul le coureur mis hors course (derny doublée) n'est pas classé.
    return me && me.status !== 'dq' && me.status !== 'racing' ? me.rank : 0;
  }

  /** Tableau, annonces et podium masqués pendant le bilan. */
  setVisible(on: boolean): void {
    this.board.setVisible(on);
  }

  dispose(): void {
    setVerriereScreen(null);
    this.board.dispose();
    this.derny?.dispose();
    this.d.peloton.trackMode = false;
    this.d.peloton.trackPace = null;
    this.d.peloton.trackWheel = null;
  }
}
