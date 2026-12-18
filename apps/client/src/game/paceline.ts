/**
 * File de piste (poursuite par équipes, exercice de relais) : calcul pur, testé dans test/paceline.test.ts.
 * Le premier donne l'allure, chacun tient la roue de celui de devant. Relais : le premier monte dans le virage, se
 * laisse glisser le long de la file et reprend la dernière roue.
 */

/** Écart entre deux coureurs en file (centre à centre, m). */
export const LINE_GAP_M = 1.95;
/** Un coureur qui a fini son relais roule d'autant moins vite que la file (m/s). */
const SWING_DROP_MS = 2.1;
/** Sans la roue depuis cette distance (m), on passe en queue ; au-delà de la seconde, on est lâché. */
export const LOOSE_M = 6;
export const DROPPED_M = 45;

export interface LineMember {
  id: string;
  /** Joueur : sa distance et sa vitesse viennent du jeu. */
  me: boolean;
  d: number;
  v: number;
  state: 'line' | 'swing' | 'dropped';
  /** Distance du début du relais en cours (m). */
  pullFrom: number;
  pulls: number;
}

export type LineEvent = { type: 'swing'; id: string } | { type: 'front'; id: string } | { type: 'back'; id: string } | { type: 'loose'; id: string } | { type: 'dropped'; id: string };

export class Paceline {
  /** De la première à la dernière roue (ceux qui glissent en queue n'y sont plus). */
  line: LineMember[];
  readonly members: LineMember[];
  /** Distance que le joueur ne dépasse pas pendant qu'il se laisse glisser (m). */
  private glideM = 0;

  constructor(ids: ReadonlyArray<{ id: string; me?: boolean }>, startM = 0) {
    this.members = ids.map(({ id, me }, i) => ({ id, me: !!me, d: startM - i * LINE_GAP_M, v: 0, state: 'line', pullFrom: startM, pulls: 0 }));
    this.line = [...this.members];
  }

  get front(): LineMember {
    return this.line[0]!;
  }

  get(id: string): LineMember | undefined {
    return this.members.find((m) => m.id === id);
  }

  slotOf(id: string): number {
    return this.line.findIndex((m) => m.id === id);
  }

  /** Le premier termine son relais. Faux s'il n'y a personne pour passer, ou si `id` n'est pas en tête. */
  swing(id: string, out: LineEvent[] = []): boolean {
    const m = this.front;
    if (m.id !== id || this.line.length < 2) return false;
    this.line.shift();
    m.state = 'swing';
    m.pulls++;
    if (m.me) this.glideM = m.d;
    this.front.pullFrom = this.front.d;
    out.push({ type: 'swing', id }, { type: 'front', id: this.front.id });
    return true;
  }

  /**
   * @param targetMs allure du premier quand c'est une IA
   * @param me distance et vitesse du joueur, s'il est dans la file
   * @param push puissance de relance par kilo (W/kg) : l'accélération faiblit avec la vitesse, comme en vrai
   */
  update(dt: number, targetMs: number, me?: { d: number; v: number }, push = 8): LineEvent[] {
    const out: LineEvent[] = [];
    if (dt <= 0) return out;
    const mine = this.members.find((m) => m.me);
    if (mine && me) {
      mine.d = me.d;
      mine.v = me.v;
    }
    // Joueur décollé de sa roue : ceux de derrière le passent, il se retrouve en queue.
    if (mine && mine.state === 'line') {
      const k = this.line.indexOf(mine);
      const gap = k > 0 ? this.line[k - 1]!.d - mine.d - LINE_GAP_M : 0;
      if (k > 0 && k < this.line.length - 1 && gap > LOOSE_M) {
        this.line.splice(k, 1);
        this.line.push(mine);
        out.push({ type: 'loose', id: mine.id });
      } else if (k > 0 && gap > DROPPED_M) {
        this.line.splice(k, 1);
        mine.state = 'dropped';
        out.push({ type: 'dropped', id: mine.id });
      }
    }
    const lead = this.front;
    if (!lead.me) {
      lead.v += Math.max(-1.5, Math.min(1.5, push / Math.max(2, lead.v), (targetMs - lead.v) * 0.5)) * dt;
      lead.d += lead.v * dt;
    }
    for (let i = 1; i < this.line.length; i++) {
      const m = this.line[i]!, w = this.line[i - 1]!;
      if (m.me) continue;
      // Celui de devant a déjà avancé sur ce pas : comparé avant son déplacement, sinon l'écart dépend de la cadence d'images.
      const err = w.d - w.v * dt - LINE_GAP_M - m.d;
      const want = Math.max(0, w.v + Math.max(-2.5, Math.min(2.2, err * 0.9)));
      m.v += Math.max(-4 * dt, Math.min(2.4 * dt, want - m.v));
      m.d += m.v * dt;
    }
    this.glideM += Math.max(0, lead.v - SWING_DROP_MS) * dt;
    for (const m of this.members) {
      const tail = this.line.at(-1)!;
      // Lâché puis revenu au contact : il reprend la dernière roue.
      if (m.state === 'dropped' && tail.d - m.d < LOOSE_M) {
        m.state = 'line';
        this.line.push(m);
        out.push({ type: 'back', id: m.id });
        continue;
      }
      if (m.state !== 'swing') continue;
      if (!m.me) {
        m.v = Math.max(0, lead.v - SWING_DROP_MS);
        m.d += m.v * dt;
      }
      if (m.d <= tail.d - LINE_GAP_M * 0.8) {
        m.state = 'line';
        this.line.push(m);
        out.push({ type: 'back', id: m.id });
      }
    }
    return out;
  }

  /** Ce que la file impose au joueur : ne pas dépasser la roue de devant, ou se laisser glisser après son relais. */
  hold(myD: number): { maxDistM: number; speedMs: number } | null {
    const mine = this.members.find((m) => m.me);
    if (!mine) return null;
    if (mine.state === 'swing') {
      return { maxDistM: this.glideM, speedMs: Math.max(0, this.front.v - SWING_DROP_MS) };
    }
    const k = this.line.indexOf(mine);
    if (k <= 0) return null;
    const w = this.line[k - 1]!;
    const maxDistM = w.d - LINE_GAP_M;
    return myD > maxDistM ? { maxDistM, speedMs: w.v } : { maxDistM, speedMs: Infinity };
  }

  /** Retard du joueur sur la place normale derrière sa roue (m), 0 en tête. */
  looseM(id: string): number {
    const k = this.slotOf(id);
    return k <= 0 ? 0 : Math.max(0, this.line[k - 1]!.d - LINE_GAP_M - this.line[k]!.d);
  }
}

/** Allure tenable seul sur le plat pour `watts` (m/s), même physique que le jeu (Cx·S, roulement). */
export function steadySpeed(watts: number, p: { cda: number; crr: number; massKg: number }, airDensity = 1.2): number {
  let v = 10;
  for (let i = 0; i < 40; i++) {
    const f = 0.5 * airDensity * p.cda * v ** 3 + p.crr * p.massKg * 9.81 * v - watts * 0.97;
    v -= f / (1.5 * airDensity * p.cda * v * v + p.crr * p.massKg * 9.81);
  }
  return Math.max(3, v);
}
