/**
 * Règles des épreuves de piste (vélodrome de la Verrière) : scratch, élimination, course aux points, tempo et keirin.
 * Calcul pur, sans DOM ni Three.js (testé dans apps/client/test/trackRace.test.ts). Les règles s'inspirent de celles
 * de l'UCI, simplifiées pour un home-trainer :
 * - scratch : une seule arrivée au bout des tours ; un tour pris au peloton classe devant ;
 * - élimination : toutes les deux lignes, le dernier à passer sort ; à deux, le premier sur la ligne suivante gagne ;
 * - points : un sprint tous les 5 tours (5, 3, 2, 1 points), doublé à l'arrivée ; ± 20 points par tour pris ou perdu ;
 * - tempo : à partir du 5e tour, 1 point au premier sur la ligne à chaque tour ; ± 20 points par tour pris ou perdu ;
 * - keirin : derrière la derny qui monte de 30 à 50 km/h puis s'écarte à 2,5 tours de l'arrivée ; la doubler avant
 *   qu'elle sorte met hors course ;
 * - américaine : par équipes de deux qui se relaient (trackMadison.ts), un sprint tous les 10 tours, comme aux points.
 * Distances : depuis la ligne de départ de l'épreuve (m), dépliées (elles ne reviennent jamais à 0 à chaque tour).
 */

export type TrackEventKind = 'scratch' | 'elimination' | 'points' | 'tempo' | 'keirin' | 'madison';

export const TRACK_EVENTS: readonly TrackEventKind[] = ['scratch', 'elimination', 'points', 'tempo', 'keirin', 'madison'];

export function isTrackEventKind(v: unknown): v is TrackEventKind {
  return typeof v === 'string' && (TRACK_EVENTS as readonly string[]).includes(v);
}

/** Points d'un sprint intermédiaire (course aux points). */
export const SPRINT_POINTS = [5, 3, 2, 1] as const;
/** Tours entre deux sprints de la course aux points. */
export const POINTS_SPRINT_EVERY = 5;
/** Américaine : tours entre deux sprints, et au plus six équipes adverses. */
export const MADISON_SPRINT_EVERY = 10;
export const MADISON_FOES = 6;
export const sprintEvery = (kind: TrackEventKind): number => (kind === 'madison' ? MADISON_SPRINT_EVERY : POINTS_SPRINT_EVERY);
/** Tempo : premier tour qui rapporte un point. */
export const TEMPO_FIRST_LAP = 5;
/** Points d'un tour pris (ou perdus pour un tour concédé). */
export const LAP_POINTS = 20;
/** Élimination : une élimination toutes les N lignes. */
export const ELIMINATION_EVERY = 2;
/** Keirin : nombre de tours (piste de 250 m), départ et sortie de la derny. */
export const KEIRIN_LAPS = 6;
export const KEIRIN_RIDERS = 6;
export const DERNY_START_KMH = 30;
export const DERNY_END_KMH = 50;
/** La derny s'écarte quand il reste 2,5 tours. */
export const DERNY_OFF_LAPS_LEFT = 2.5;
/** Doubler la derny plus longtemps que ça (s) met hors course. */
export const DERNY_PASS_GRACE_S = 3;
/** Accélération de la derny (m/s²) jusqu'à son allure. */
export const DERNY_ACCEL_MS2 = 0.8;
/** Au-delà de cet écart (m) avec le premier coureur, la derny lève le pied. */
export const DERNY_WAIT_GAP_M = 15;
/** Vitesse de la derny au départ (km/h). */
export const DERNY_ROLL_KMH = 20;
/** Fin d'épreuve : ceux qui n'ont pas repassé la ligne N secondes après le vainqueur sont classés à la distance. */
export const FINISH_TIMEOUT_S = 90;

export interface TrackEntrant {
  id: string;
  name: string;
  /** Le joueur. */
  me?: boolean;
  nationality?: string;
}

export interface TrackRaceConfig {
  kind: TrackEventKind;
  /** Longueur d'un tour (m). */
  lapM: number;
  /** Tours de l'épreuve (scratch, points, tempo) ; imposés pour l'élimination (selon le nombre) et le keirin. */
  laps: number;
  entrants: readonly TrackEntrant[];
  /** Vitesse finale de la derny (km/h), selon le niveau du peloton ; DERNY_END_KMH par défaut. */
  dernyEndKmh?: number;
}

/**
 * Vitesse finale de la derny pour un peloton qui roule à `paceWkg` W/kg : sa vitesse seul sur le plat (Cx·S/m ≈ 0,0043,
 * Crr 0,004) plus 4 km/h, l'abri de la derny et des roues faisant le reste. Bornée entre 34 et 50 km/h.
 */
export function dernyEndKmhFor(paceWkg: number): number {
  let v = 8;
  for (let i = 0; i < 30; i++) v -= (0.0026 * v ** 3 + 0.039 * v - paceWkg) / (0.0078 * v ** 2 + 0.039);
  return Math.min(DERNY_END_KMH, Math.max(34, v * 3.6 + 4));
}

export type TrackStatus = 'racing' | 'out' | 'finished' | 'dq';

export interface TrackRow {
  id: string;
  name: string;
  me: boolean;
  nationality?: string;
  status: TrackStatus;
  /** Place actuelle (1 = premier). */
  rank: number;
  points: number;
  /** Tours d'avance (+) ou de retard (−) sur le peloton. */
  lapsUp: number;
  /** Élimination : n° d'ordre de sortie (1 = premier éliminé). */
  outOrder?: number;
  /** Instant d'arrivée, ou de sortie pour un éliminé (s). */
  timeS?: number;
}

export type TrackRaceEvent =
  | { type: 'lap'; lap: number; lapsLeft: number }
  | { type: 'bell' }
  | { type: 'sprint'; lap: number; final: boolean; awards: Array<{ id: string; points: number }> }
  | { type: 'tempoPoint'; lap: number; id: string }
  | { type: 'lapChange'; id: string; delta: 1 | -1; points: number }
  | { type: 'eliminated'; id: string; left: number }
  | { type: 'dernyOff' }
  | { type: 'dq'; id: string; why: 'derny' }
  | { type: 'dernyWarning'; id: string }
  | { type: 'finished'; id: string; place: number }
  | { type: 'done' };

interface RiderTrack {
  e: TrackEntrant;
  status: TrackStatus;
  /** Dernière distance et instant connus (pour dater au plus juste le passage de la ligne). */
  d: number;
  t: number;
  /** Dernière ligne passée (0 = départ). */
  line: number;
  /** Instant de passage de chaque ligne (index = n° de ligne). */
  crossings: number[];
  points: number;
  lapsUp: number;
  outOrder?: number;
  outT?: number;
  finishT?: number;
  /** Depuis quand il est devant la derny (s), ou null. */
  aheadOfDernySince: number | null;
  warned: boolean;
}

/** Tours de l'élimination : une sortie toutes les deux lignes jusqu'à deux, puis la ligne de la finale. */
export function eliminationLaps(entrants: number): number {
  return Math.max(1, entrants - 1) * ELIMINATION_EVERY;
}

/** Tours effectifs d'une épreuve. Points : arrondis au sprint suivant (au moins deux sprints). */
export function trackLaps(kind: TrackEventKind, laps: number, entrants: number): number {
  if (kind === 'elimination') return eliminationLaps(entrants);
  if (kind === 'keirin') return KEIRIN_LAPS;
  const n = Math.max(1, Math.round(laps));
  if (kind === 'points' || kind === 'madison') return Math.max(2, Math.ceil(n / sprintEvery(kind))) * sprintEvery(kind);
  if (kind === 'tempo') return Math.max(TEMPO_FIRST_LAP + 1, n);
  return n;
}

export class TrackRace {
  readonly kind: TrackEventKind;
  readonly lapM: number;
  readonly laps: number;
  private readonly riders = new Map<string, RiderTrack>();
  /** Lignes déjà traitées (sprint, point du tempo, élimination, annonce du tour). */
  private readonly handled = new Set<string>();
  private outCount = 0;
  private finishCount = 0;
  /** Instant où le premier a fini (fermeture de l'arrivée). */
  private closedAt: number | null = null;
  private doneFlag = false;
  private belled = false;
  private leaderLine = 0;
  /** Derny (keirin) : distance et vitesse, `off` une fois écartée. */
  readonly derny: { d: number; speedMs: number; on: boolean } | null;
  private lastT: number | null = null;
  /** Vitesse finale de la derny (km/h) ; l'épreuve la recale en cours de route sur l'allure du peloton. */
  dernyEndKmh: number;

  constructor(cfg: TrackRaceConfig) {
    this.kind = cfg.kind;
    this.lapM = Math.max(50, cfg.lapM);
    this.laps = trackLaps(cfg.kind, cfg.laps, cfg.entrants.length);
    this.dernyEndKmh = cfg.dernyEndKmh ?? DERNY_END_KMH;
    for (const e of cfg.entrants) {
      this.riders.set(e.id, { e, status: 'racing', d: 0, t: 0, line: 0, crossings: [0], points: 0, lapsUp: 0, aheadOfDernySince: null, warned: false });
    }
    // La derny part juste devant le groupe, à la vitesse de départ.
    // Départ lancé à 20 km/h : les coureurs partent arrêtés derrière elle, elle prend vite un peu d'avance.
    this.derny = cfg.kind === 'keirin' ? { d: 8, speedMs: DERNY_ROLL_KMH / 3.6, on: true } : null;
  }

  get done(): boolean {
    return this.doneFlag;
  }

  /** Distance (depuis le départ) où la derny s'écarte. */
  get dernyOffM(): number {
    return (this.laps - DERNY_OFF_LAPS_LEFT) * this.lapM;
  }

  /** Tour en cours du premier (1-based) et tours restants à faire après celui-ci. */
  get leaderLap(): number {
    return Math.min(this.laps, this.leaderLine + 1);
  }

  get lapsLeft(): number {
    return Math.max(0, this.laps - this.leaderLine);
  }

  /** Coureurs encore en course. */
  activeCount(): number {
    let n = 0;
    for (const r of this.riders.values()) if (r.status === 'racing') n++;
    return n;
  }

  isActive(id: string): boolean {
    return this.riders.get(id)?.status === 'racing';
  }

  /**
   * Avance l'épreuve.
   * @param t instant (s)
   * @param positions distance de chacun depuis la ligne de départ (m)
   */
  update(t: number, positions: ReadonlyMap<string, number>): TrackRaceEvent[] {
    const out: TrackRaceEvent[] = [];
    if (this.doneFlag) return out;
    const dt = this.lastT === null ? 0 : Math.max(0, t - this.lastT);
    this.lastT = t;
    this.stepDerny(dt, positions, out);
    // 1. Passages de la ligne, datés par interpolation entre deux images.
    for (const r of this.riders.values()) {
      const d = positions.get(r.e.id);
      if (d === undefined) continue;
      if (r.status === 'racing' || r.status === 'finished') {
        const line = Math.floor(d / this.lapM);
        for (let k = r.line + 1; k <= line; k++) {
          const at = k * this.lapM;
          const f = d > r.d ? Math.min(1, Math.max(0, (at - r.d) / (d - r.d))) : 1;
          r.crossings[k] = r.t + f * (t - r.t);
        }
        if (line > r.line) r.line = line;
      }
      r.d = d;
      r.t = t;
    }
    this.checkDerny(t, out);
    // 2. Tour du premier : annonce et cloche.
    let lead = 0;
    for (const r of this.riders.values()) if (r.status === 'racing') lead = Math.max(lead, r.line);
    if (lead > this.leaderLine) {
      this.leaderLine = Math.min(lead, this.laps);
      if (this.leaderLine < this.laps) out.push({ type: 'lap', lap: this.leaderLine + 1, lapsLeft: this.laps - this.leaderLine });
    }
    // Course d'un seul tour : la cloche suit le départ de quelques secondes (le nom de l'épreuve s'affiche d'abord).
    if (!this.belled && this.lastLap && (this.laps > 1 || t >= 3)) {
      this.belled = true;
      out.push({ type: 'bell' });
    }
    // 3. Règles propres à l'épreuve.
    if (this.kind === 'elimination') this.stepElimination(out);
    else {
      if (this.kind === 'points' || this.kind === 'madison') this.stepSprints(out);
      if (this.kind === 'tempo') this.stepTempo(out);
      if (this.kind !== 'keirin') this.stepLaps(out);
      this.stepFinish(t, out);
    }
    return out;
  }

  /** Le premier est dans le dernier tour (en élimination : la finale à deux). */
  get lastLap(): boolean {
    return !this.doneFlag && this.laps - this.leaderLine === 1 && (this.kind !== 'elimination' || this.activeCount() <= 2);
  }

  /** Classement en direct. */
  standings(): TrackRow[] {
    const list = [...this.riders.values()];
    const k = this.kind;
    const order = (r: RiderTrack) => (r.status === 'dq' ? 3 : r.status === 'out' ? 2 : 0);
    list.sort((a, b) => {
      if (order(a) !== order(b)) return order(a) - order(b);
      if (a.status === 'out' && b.status === 'out') return (b.outOrder ?? 0) - (a.outOrder ?? 0);
      if (k === 'points' || k === 'tempo' || k === 'madison') if (a.points !== b.points) return b.points - a.points;
      if (k === 'scratch' && a.lapsUp !== b.lapsUp) return b.lapsUp - a.lapsUp;
      const fa = a.finishT ?? Infinity, fb = b.finishT ?? Infinity;
      if (fa !== fb) return fa - fb;
      return b.d - a.d;
    });
    return list.map((r, i) => ({
      id: r.e.id,
      name: r.e.name,
      me: !!r.e.me,
      ...(r.e.nationality ? { nationality: r.e.nationality } : {}),
      status: r.status,
      rank: i + 1,
      points: r.points,
      lapsUp: r.lapsUp,
      ...(r.outOrder !== undefined ? { outOrder: r.outOrder } : {}),
      ...(r.finishT !== undefined ? { timeS: r.finishT } : r.outT !== undefined ? { timeS: r.outT } : {}),
    }));
  }

  /** Coureurs en course, du premier au dernier sur la piste. */
  onTrackOrder(): string[] {
    return [...this.riders.values()].filter((r) => r.status === 'racing').sort((a, b) => b.d - a.d).map((r) => r.e.id);
  }

  /** Élimination : écart (m) du coureur au dernier en course (0 = c'est lui le dernier), ou null. */
  marginOverLast(id: string): number | null {
    const me = this.riders.get(id);
    if (!me || me.status !== 'racing') return null;
    let last = Infinity;
    for (const r of this.riders.values()) if (r.status === 'racing' && r !== me) last = Math.min(last, r.d);
    return last === Infinity ? null : me.d - last;
  }

  /** Prochaine ligne qui compte (sprint, élimination, arrivée) : distance depuis le départ (m). */
  nextKeyLineM(): number {
    if (this.kind === 'elimination') {
      const k = (Math.floor(this.leaderLine / ELIMINATION_EVERY) + 1) * ELIMINATION_EVERY;
      return k * this.lapM;
    }
    if (this.kind === 'points' || this.kind === 'madison') {
      const every = sprintEvery(this.kind);
      const k = (Math.floor(this.leaderLine / every) + 1) * every;
      return Math.min(k, this.laps) * this.lapM;
    }
    return this.laps * this.lapM;
  }

  // --- Keirin ---------------------------------------------------------------------------------------------------

  private stepDerny(dt: number, positions: ReadonlyMap<string, number>, out: TrackRaceEvent[]): void {
    const dy = this.derny;
    if (!dy || !dy.on) return;
    const f = Math.min(1, Math.max(0, dy.d / this.dernyOffM));
    const start = Math.min(DERNY_START_KMH, this.dernyEndKmh - 10);
    let target = (start + (this.dernyEndKmh - start) * f) / 3.6;
    // Le premier coureur décroche : la derny l'attend (elle ne s'échappe jamais seule, quel que soit le niveau).
    let lead = -Infinity;
    for (const r of this.riders.values()) if (r.status === 'racing') lead = Math.max(lead, positions.get(r.e.id) ?? r.d);
    const gap = dy.d - lead;
    if (Number.isFinite(gap) && gap > DERNY_WAIT_GAP_M) target = Math.min(target, DERNY_ROLL_KMH / 3.6);
    // Elle monte doucement jusqu'à son allure et ralentit sans à-coup.
    dy.speedMs = target > dy.speedMs ? Math.min(target, dy.speedMs + DERNY_ACCEL_MS2 * dt) : Math.max(target, dy.speedMs - 2 * DERNY_ACCEL_MS2 * dt);
    dy.d += dy.speedMs * dt;
    if (dy.d >= this.dernyOffM) {
      dy.on = false;
      out.push({ type: 'dernyOff' });
    }
  }

  private checkDerny(t: number, out: TrackRaceEvent[]): void {
    const dy = this.derny;
    if (!dy || !dy.on) return;
    for (const r of this.riders.values()) {
      if (r.status !== 'racing') continue;
      if (r.d > dy.d + 0.5) {
        r.aheadOfDernySince ??= t;
        if (!r.warned) {
          r.warned = true;
          out.push({ type: 'dernyWarning', id: r.e.id });
        }
        if (t - r.aheadOfDernySince > DERNY_PASS_GRACE_S) {
          r.status = 'dq';
          out.push({ type: 'dq', id: r.e.id, why: 'derny' });
        }
      } else r.aheadOfDernySince = null;
    }
  }

  // --- Élimination ----------------------------------------------------------------------------------------------

  private stepElimination(out: TrackRaceEvent[]): void {
    for (;;) {
      const active = [...this.riders.values()].filter((r) => r.status === 'racing');
      if (active.length <= 1) {
        this.finishElimination(active, out);
        return;
      }
      // Prochaine ligne d'élimination pas encore jugée.
      let k = ELIMINATION_EVERY;
      while (this.handled.has(`elim:${k}`)) k += ELIMINATION_EVERY;
      const crossed = active.filter((r) => r.crossings[k] !== undefined).sort((a, b) => a.crossings[k]! - b.crossings[k]!);
      if (active.length === 2) {
        // Finale : le premier sur la ligne gagne.
        if (!crossed.length) return;
        this.handled.add(`elim:${k}`);
        const loser = active.find((r) => r !== crossed[0])!;
        this.eliminate(loser, out);
        this.finishElimination([crossed[0]!], out);
        return;
      }
      // Tous sauf un ont passé la ligne : le dernier sort sans attendre qu'il la passe.
      if (crossed.length < active.length - 1) return;
      this.handled.add(`elim:${k}`);
      const last = crossed.length === active.length ? crossed[crossed.length - 1]! : active.find((r) => r.crossings[k] === undefined)!;
      this.eliminate(last, out);
    }
  }

  private eliminate(r: RiderTrack, out: TrackRaceEvent[]): void {
    r.status = 'out';
    r.outOrder = ++this.outCount;
    r.outT = r.t;
    out.push({ type: 'eliminated', id: r.e.id, left: this.activeCount() });
  }

  private finishElimination(winners: RiderTrack[], out: TrackRaceEvent[]): void {
    for (const w of winners) {
      w.status = 'finished';
      w.finishT = w.t;
      out.push({ type: 'finished', id: w.e.id, place: 1 });
    }
    this.doneFlag = true;
    out.push({ type: 'done' });
  }

  // --- Sprints, tempo, tours pris -------------------------------------------------------------------------------

  private stepSprints(out: TrackRaceEvent[]): void {
    const every = sprintEvery(this.kind);
    for (let k = every; k <= this.laps; k += every) {
      const key = `sprint:${k}`;
      if (this.handled.has(key)) continue;
      const contenders = [...this.riders.values()].filter((r) => r.status === 'racing' || r.status === 'finished');
      const crossed = contenders.filter((r) => r.crossings[k] !== undefined).sort((a, b) => a.crossings[k]! - b.crossings[k]!);
      const need = Math.min(SPRINT_POINTS.length, contenders.length);
      // Le sprint est jugé quand ses quatre places sont passées (ou que tout le monde est passé).
      if (crossed.length < need) return;
      this.handled.add(key);
      const final = k === this.laps;
      const awards = crossed.slice(0, SPRINT_POINTS.length).map((r, i) => ({ id: r.e.id, points: SPRINT_POINTS[i]! * (final ? 2 : 1) }));
      for (const a of awards) this.riders.get(a.id)!.points += a.points;
      out.push({ type: 'sprint', lap: k, final, awards });
    }
  }

  private stepTempo(out: TrackRaceEvent[]): void {
    for (let k = TEMPO_FIRST_LAP; k <= this.laps; k++) {
      const key = `tempo:${k}`;
      if (this.handled.has(key)) continue;
      const first = [...this.riders.values()].filter((r) => r.status !== 'dq' && r.crossings[k] !== undefined).sort((a, b) => a.crossings[k]! - b.crossings[k]!)[0];
      if (!first) return;
      this.handled.add(key);
      first.points += 1;
      out.push({ type: 'tempoPoint', lap: k, id: first.e.id });
    }
  }

  /**
   * Tours pris ou perdus : écart au peloton (médiane des distances de ceux en course). Un tour compte quand l'écart
   * dépasse un tour entier ; on ne le rend qu'en revenant à moins d'un demi-tour (hystérésis).
   */
  private stepLaps(out: TrackRaceEvent[]): void {
    const active = [...this.riders.values()].filter((r) => r.status === 'racing');
    if (active.length < 3) return;
    const ds = active.map((r) => r.d).sort((a, b) => a - b);
    const bunch = ds[Math.floor(ds.length / 2)]!;
    for (const r of active) {
      const rel = (r.d - bunch) / this.lapM;
      let want = r.lapsUp;
      if (rel >= r.lapsUp + 1) want = r.lapsUp + 1;
      else if (rel <= r.lapsUp - 1) want = r.lapsUp - 1;
      else if (r.lapsUp > 0 && rel < r.lapsUp - 0.5) want = r.lapsUp - 1;
      else if (r.lapsUp < 0 && rel > r.lapsUp + 0.5) want = r.lapsUp + 1;
      if (want === r.lapsUp) continue;
      const delta = (want > r.lapsUp ? 1 : -1) as 1 | -1;
      r.lapsUp = want;
      const points = this.kind === 'scratch' ? 0 : delta * LAP_POINTS;
      r.points += points;
      out.push({ type: 'lapChange', id: r.e.id, delta, points });
    }
  }

  private stepFinish(t: number, out: TrackRaceEvent[]): void {
    for (const r of this.riders.values()) {
      if (r.status !== 'racing') continue;
      // Arrivée : les tours faits, ou la ligne suivante une fois l'arrivée fermée par le premier.
      const k = r.crossings.length - 1;
      const finishedLaps = r.line >= this.laps;
      const afterClose = this.closedAt !== null && r.crossings[k] !== undefined && r.crossings[k]! > this.closedAt;
      if (!finishedLaps && !afterClose) continue;
      r.status = 'finished';
      r.finishT = finishedLaps ? r.crossings[this.laps]! : r.crossings[k]!;
      this.closedAt ??= r.finishT;
      out.push({ type: 'finished', id: r.e.id, place: ++this.finishCount });
    }
    const left = [...this.riders.values()].filter((r) => r.status === 'racing');
    if (this.closedAt !== null && (!left.length || t - this.closedAt > FINISH_TIMEOUT_S)) {
      // Délai passé : les retardataires sont classés à la distance.
      left.sort((a, b) => b.d - a.d);
      for (const r of left) {
        r.status = 'finished';
        r.finishT = t + (this.laps * this.lapM - r.d);
        out.push({ type: 'finished', id: r.e.id, place: ++this.finishCount });
      }
      this.doneFlag = true;
      out.push({ type: 'done' });
    }
  }
}
