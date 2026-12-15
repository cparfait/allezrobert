/**
 * Défi contre un ami sur une montée (idée du Tour du Pain) : quand on entre dans une côte où un ami a un
 * meilleur temps que le sien, son effort est rejoué à côté de soi (fantôme translucide) et le panneau du
 * défi montre l'écart en direct, jusqu'au sommet.
 *
 * Données : le temps de l'ami et ses temps de passage tous les 200 m (SEGMENT_SPLIT_STEP_M), envoyés avec les
 * temps de la sortie (POST /api/efforts) et relus des seuls amis (GET /api/friends/climbs). Entre deux
 * passages, l'allure est supposée constante (interpolation linéaire).
 */
import { tx } from '../i18n/index.ts';
import type * as THREE from 'three/webgpu';
import { plausibleSplits, segmentSplitCount, SEGMENT_SPLIT_STEP_M, type AvatarLook, type FriendClimbEffort, type RouteSegment, type RouteTrack } from '@allezrobert/shared';
import { ghostify } from './ghost.ts';
import type { ChallengeInfo } from './challenge.ts';
import type { RiderAvatarLike } from '../rider/gltfAvatar.ts';
import { BIKE_FRONT_M, BIKE_REAR_M, roadPose, type RoadPose } from '../world/roadHeight.ts';

const _pose: RoadPose = { y: 0, pitch: 0 };

/** Allure d'un effort : temps final (s), longueur (m) et temps de passage tous les 200 m (s depuis le pied). */
export interface ClimbPace {
  timeS: number;
  lenM: number;
  splitsS: readonly number[];
}

/** Allure tirée d'un effort d'ami (ms → s). */
export function paceOf(e: Pick<FriendClimbEffort, 'elapsedMs' | 'splitsMs'>, lenM: number): ClimbPace {
  return { timeS: e.elapsedMs / 1000, lenM, splitsS: e.splitsMs.map((v) => v / 1000) };
}

/** Point k de l'allure : (distance, temps), du pied (k = 0) au sommet (k = n + 1). */
function knot(p: ClimbPace, k: number): [number, number] {
  const n = p.splitsS.length;
  if (k <= 0) return [0, 0];
  if (k > n) return [p.lenM, p.timeS];
  return [k * SEGMENT_SPLIT_STEP_M, p.splitsS[k - 1] as number];
}

/** Temps (s) auquel l'ami avait parcouru `d` m depuis le pied (interpolé), ou null au-delà du sommet. */
export function paceTimeAt(p: ClimbPace, d: number): number | null {
  if (d > p.lenM + 1e-6) return null;
  if (d <= 0) return 0;
  // Les passages sont tous les 200 m : le tronçon se trouve sans recherche.
  const k = Math.min(Math.floor(d / SEGMENT_SPLIT_STEP_M), p.splitsS.length);
  const [d0, t0] = knot(p, k);
  const [d1, t1] = knot(p, k + 1);
  return d1 > d0 ? t0 + ((d - d0) / (d1 - d0)) * (t1 - t0) : t1;
}

/** Distance (m depuis le pied) atteinte par l'ami au temps `t` (s) ; bornée au sommet. */
export function paceDistAt(p: ClimbPace, t: number): number {
  if (t <= 0) return 0;
  if (t >= p.timeS) return p.lenM;
  const n = p.splitsS.length;
  let k = 0;
  while (k < n && (p.splitsS[k] as number) <= t) k++;
  const [d0, t0] = knot(p, k);
  const [d1, t1] = knot(p, k + 1);
  return t1 > t0 ? d0 + ((t - t0) / (t1 - t0)) * (d1 - d0) : d1;
}

/**
 * Écart avec l'ami : `deltaS` en temps à la même distance (négatif = en avance, comme le défi KOM ; null
 * au-delà du sommet), `gapM` en mètres au même instant (positif = l'ami est devant).
 */
export function climbGap(p: ClimbPace, elapsedS: number, relM: number): { deltaS: number | null; gapM: number } {
  const at = paceTimeAt(p, Math.max(0, relM));
  return { deltaS: at === null ? null : elapsedS - at, gapM: paceDistAt(p, elapsedS) - relM };
}

/**
 * Enregistre les temps de passage de ses propres montées (tous les 200 m), pour que ses amis puissent les
 * rejouer. Les passages manqués entre deux images sont interpolés ; au sommet, ceux qui restent le sont entre
 * la dernière image et le temps final.
 */
export class SplitRecorder {
  private seg: RouteSegment | null = null;
  private lenM = 0;
  private t0 = 0;
  private prevT = 0;
  private prevD = 0;
  private splits: number[] = [];
  private readonly kept = new WeakMap<object, number[]>();

  /** Montée commencée (ride.onSegmentStart) ; les sprints ne sont pas suivis. */
  start(seg: RouteSegment, elapsedS: number): void {
    if (seg.kind !== 'kom') {
      this.seg = null;
      return;
    }
    this.seg = seg;
    this.lenM = seg.endM - seg.startM;
    this.t0 = elapsedS;
    this.prevT = 0;
    this.prevD = 0;
    this.splits = [];
  }

  /** @param relM distance depuis le pied (ride.segment.progress × longueur) ; null : segment abandonné. */
  update(elapsedS: number, relM: number | null): void {
    if (!this.seg) return;
    if (relM === null) {
      this.seg = null;
      return;
    }
    this.push(elapsedS - this.t0, Math.min(relM, this.lenM));
  }

  private push(t: number, d: number): void {
    const count = segmentSplitCount(this.lenM);
    while (this.splits.length < count) {
      const mark = (this.splits.length + 1) * SEGMENT_SPLIT_STEP_M;
      if (d < mark) break;
      const f = d > this.prevD ? (mark - this.prevD) / (d - this.prevD) : 1;
      this.splits.push(this.prevT + f * (t - this.prevT));
    }
    if (d >= this.prevD) {
      this.prevT = t;
      this.prevD = d;
    }
  }

  /**
   * Sommet (ride.onSegmentDone) : passages en ms, gardés pour l'envoi (`splitsFor`), ou null s'ils ne sont pas
   * vraisemblables (montée prise en route, retour en arrière).
   */
  finish(r: { seg: RouteSegment; timeS: number }): number[] | null {
    const seg = this.seg;
    this.seg = null;
    if (!seg || seg.id !== r.seg.id) return null;
    this.push(r.timeS, this.lenM);
    const ms = this.splits.map((s) => Math.round(s * 1000));
    if (!plausibleSplits(ms, Math.round(r.timeS * 1000), this.lenM)) return null;
    this.kept.set(r, ms);
    return ms;
  }

  /** Passages d'un résultat de segment (même objet que ride.segmentResults), pour POST /api/efforts. */
  splitsFor(r: object): number[] | undefined {
    return this.kept.get(r);
  }
}

export interface FriendClimbResult {
  name: string;
  segName: string;
  timeS: number;
  friendS: number;
  /** Temps de différence (s) : négatif = l'ami est battu. */
  deltaS: number;
  beaten: boolean;
}

interface Rival {
  effort: FriendClimbEffort;
  seg: RouteSegment;
  pace: ClimbPace;
  ghost: RiderAvatarLike | null;
  t0: number;
  elapsed: number;
  relM: number;
}

/**
 * Montées contre les amis d'une sortie : choisit l'ami à battre à l'entrée d'une côte, rejoue son allure
 * (fantôme) et donne l'écart pour le panneau du défi (hud.setChallenge).
 */
export class FriendClimb {
  private readonly track: RouteTrack;
  private readonly bySeg = new Map<string, { effort: FriendClimbEffort; seg: RouteSegment }>();
  private readonly ghosts = new Map<string, RiderAvatarLike | null>();
  private readonly fr: boolean;
  private active: Rival | null = null;
  /** Dernier résultat, montré quelques secondes dans le panneau. */
  private done: { info: ChallengeInfo; untilS: number } | null = null;
  private shown = true;
  private reGhost = 0;
  private readonly sample = { x: 0, y: 0, z: 0, dirX: 1, dirZ: 0, grade: 0, d: 0 };

  /**
   * @param efforts meilleurs efforts des amis (fetchFriendClimbs) ; ceux dont le segment n'existe plus ou dont les
   * passages ne correspondent pas à sa longueur sont écartés.
   * @param makeGhost avatar translucide à l'apparence de l'ami (null : sans fantôme, l'écart reste affiché).
   */
  constructor(opts: { track: RouteTrack; efforts: readonly FriendClimbEffort[]; makeGhost?: (look: AvatarLook) => RiderAvatarLike | null; lang?: 'fr' | 'en' }) {
    this.track = opts.track;
    this.fr = (opts.lang ?? 'fr') === 'fr';
    for (const effort of opts.efforts) {
      const seg = opts.track.route.segments.find((g) => g.id === effort.segmentId && g.kind === 'kom');
      if (!seg) continue;
      const len = seg.endM - seg.startM;
      if (!plausibleSplits(effort.splitsMs, effort.elapsedMs, len) || len / (effort.elapsedMs / 1000) > 25) continue;
      this.bySeg.set(seg.id, { effort, seg });
      // Un avatar par ami, créé tout de suite (caché) : pas de chargement au pied de la côte.
      if (!this.ghosts.has(effort.name)) {
        const g = opts.makeGhost?.(effort.look) ?? null;
        if (g) g.root.visible = false;
        this.ghosts.set(effort.name, g);
      }
    }
  }

  /** Nombre de montées où un ami a un temps à battre. */
  get size(): number {
    return this.bySeg.size;
  }

  /** Défi en cours (pour ne pas le doubler avec un autre panneau). */
  get racing(): boolean {
    return !!this.active;
  }

  /** Effort de l'ami à battre sur cette montée : seulement s'il est plus rapide que son propre record (ou sans record). */
  rivalFor(segId: string, ownBestS: number | null): FriendClimbEffort | null {
    const r = this.bySeg.get(segId);
    if (!r) return null;
    return ownBestS === null || !(ownBestS > 0) || r.effort.elapsedMs / 1000 < ownBestS ? r.effort : null;
  }

  /** Entrée dans une montée (ride.onSegmentStart) : lance le défi si un ami y est plus rapide. */
  start(seg: RouteSegment, elapsedS: number, ownBestS: number | null): FriendClimbEffort | null {
    this.hideGhost();
    this.active = null;
    const effort = this.rivalFor(seg.id, ownBestS);
    const known = effort && this.bySeg.get(seg.id);
    if (!effort || !known) return null;
    this.done = null;
    this.active = { effort, seg: known.seg, pace: paceOf(effort, known.seg.endM - known.seg.startM), ghost: this.ghosts.get(effort.name) ?? null, t0: elapsedS, elapsed: 0, relM: 0 };
    return effort;
  }

  /** Fantôme affiché (même réglage que les autres fantômes) ; caché, l'écart reste donné. */
  setShown(on: boolean): void {
    this.shown = on;
    if (!on) this.hideGhost();
  }

  /**
   * @param relM distance depuis le pied (ride.segment.progress × longueur), null si la sortie n'est plus dans
   * cette montée (demi-tour) : le défi est alors abandonné.
   */
  update(dt: number, elapsedS: number, relM: number | null): void {
    const a = this.active;
    if (!a) return;
    if (relM === null) {
      this.abort();
      return;
    }
    a.elapsed = elapsedS - a.t0;
    a.relM = relM;
    const g = a.ghost;
    if (!g) return;
    const d = paceDistAt(a.pace, a.elapsed);
    // L'ami arrivé au sommet n'est plus montré (il attendrait là, au milieu de la route).
    g.root.visible = this.shown && d < a.pace.lenM;
    if (!g.root.visible) return;
    const speed = (paceDistAt(a.pace, a.elapsed + 1) - d) || 0;
    const p = this.track.positionAt(a.seg.startM + d, 0.3, this.sample);
    // Monde ouvert : roues posées sur la chaussée dessinée (roadHeight.ts).
    roadPose(p.x, p.z, p.dirX, p.dirZ, p.y + 0.06, Math.atan(p.grade / 100), BIKE_FRONT_M, BIKE_REAR_M, _pose);
    g.root.position.set(p.x, _pose.y, p.z);
    g.root.rotation.set(0, Math.atan2(p.dirX, p.dirZ), 0);
    g.root.rotateX(-_pose.pitch);
    g.update(dt, speed > 0.5 ? 80 : 0, speed, p.grade > 7 ? 'standing' : 'seated');
    // Vélo remonté après coup (famille chargée) : de nouveau translucide.
    if ((this.reGhost += dt) > 2) {
      this.reGhost = 0;
      ghostify(g.root);
    }
  }

  /** Panneau du défi (forme de hud.setChallenge), ou null hors défi. */
  info(elapsedS: number): ChallengeInfo | null {
    const a = this.active;
    if (!a) {
      if (this.done && elapsedS <= this.done.untilS) return this.done.info;
      this.done = null;
      return null;
    }
    const { deltaS } = climbGap(a.pace, a.elapsed, a.relM);
    return {
      name: this.label(a),
      phase: 'climbing',
      toGoM: Math.max(0, a.pace.lenM - a.relM),
      elapsedS: a.elapsed,
      recordS: a.pace.timeS,
      deltaS,
      progress: Math.min(1, Math.max(0, a.relM / a.pace.lenM)),
    };
  }

  /** Sommet (ride.onSegmentDone) : résultat contre l'ami, ou null si ce n'était pas la montée du défi. */
  finish(r: { seg: RouteSegment; timeS: number }, elapsedS: number, showS = 6): FriendClimbResult | null {
    const a = this.active;
    if (!a || a.seg.id !== r.seg.id) return null;
    this.hideGhost();
    this.active = null;
    const deltaS = r.timeS - a.pace.timeS;
    this.done = {
      info: { name: this.label(a), phase: 'done', toGoM: 0, elapsedS: r.timeS, recordS: a.pace.timeS, deltaS, progress: 1 },
      untilS: elapsedS + showS,
    };
    return { name: a.effort.name, segName: a.seg.name, timeS: r.timeS, friendS: a.pace.timeS, deltaS, beaten: deltaS < 0 };
  }

  /** Défi abandonné (demi-tour, sortie arrêtée). */
  abort(): void {
    this.hideGhost();
    this.active = null;
  }

  dispose(scene: THREE.Scene): void {
    this.abort();
    for (const g of this.ghosts.values()) if (g) scene.remove(g.root);
    this.ghosts.clear();
  }

  private label(a: Rival): string {
    return `${a.seg.name} · ${this.fr ? 'contre' : tx('vs')} ${a.effort.name}`;
  }

  private hideGhost(): void {
    const g = this.active?.ghost;
    if (g) g.root.visible = false;
  }
}

/** Texte du sommet contre l'ami (toast). */
export function friendClimbText(r: FriendClimbResult, fr: boolean): string {
  const gap = Math.abs(r.deltaS).toFixed(1).replace('.', fr ? ',' : tx('.'));
  if (r.beaten) return fr ? `🏆 ${r.segName} : ${r.name} battu de ${gap} s` : tx`🏆 ${r.segName}: beat ${r.name} by ${gap} s`;
  return fr ? `${r.segName} : ${r.name} garde ${gap} s d’avance` : tx`${r.segName}: ${r.name} stays ${gap} s ahead`;
}

/** Meilleurs efforts des amis sur les montées de cet itinéraire ; [] sans compte, sans amis ou hors ligne. */
export async function fetchFriendClimbs(routeId: string): Promise<FriendClimbEffort[]> {
  try {
    const { apiBase } = await import('../ui/account.ts');
    const res = await fetch(`${apiBase()}/friends/climbs?routeId=${encodeURIComponent(routeId)}`, { credentials: 'include' });
    return res.ok ? ((await res.json()) as FriendClimbEffort[]) : [];
  } catch {
    return [];
  }
}
