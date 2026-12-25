/**
 * Marche des passants, calculée au chargement (testé dans test/passers.test.ts) : les personnages du public
 * (public/models/crowd) n'ont pas de squelette ni d'animation de marche, mais leur maillage au repos est debout, bras le
 * long du corps, face vers −z. Chaque sommet est rattaché à la cuisse, au tibia, au pied, au bras ou à l'avant-bras
 * d'après sa place, et tourné autour de la hanche, du genou, de la cheville, de l'épaule et du coude.
 */

/** Images d'un cycle (deux pas), et longueur de ce cycle (m) : les pieds ne glissent pas. */
export const WALK_FRAMES = 24;
export const STRIDE_M = 1.42;
/** Images à la suite : marche, marche en saluant, puis immobile et immobile en saluant. */
export const WAVE_ROW = WALK_FRAMES;
export const STAND_ROW = WALK_FRAMES * 2;
export const POSE_ROWS = WALK_FRAMES * 2 + 2;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface Pose {
  /** Angles (rad) par jambe et par bras, gauche (x < 0) puis droite ; positifs vers l'avant. */
  hip: [number, number];
  knee: [number, number];
  foot: [number, number];
  arm: [number, number];
  elbow: [number, number];
  /** Bras droit levé (0–1). */
  up: number;
}

function walkPose(phase: number, up: number): Pose {
  const leg = (f: number) => {
    const a = f * Math.PI * 2;
    const hip = 0.06 + 0.4 * Math.cos(a);
    // Genou : plié pour passer la jambe vers l'avant (seconde moitié du cycle), presque tendu à l'appui.
    const knee = 0.1 + 0.95 * Math.max(0, Math.sin(a - Math.PI * 1.02)) ** 1.5;
    // Pied à plat à l'appui, talon levé en fin d'appui, pointe relevée à l'attaque.
    return { hip, knee, foot: -(hip - knee) * 0.75 };
  };
  const l = leg(phase);
  const r = leg(phase + 0.5);
  const swing = 0.36 * Math.cos(phase * Math.PI * 2);
  return { hip: [l.hip, r.hip], knee: [l.knee, r.knee], foot: [l.foot, r.foot], arm: [-swing, swing], elbow: [0.35 - swing * 0.4, 0.35 + swing * 0.4], up };
}

const STAND = (up: number): Pose => ({ hip: [0.02, 0.02], knee: [0.03, 0.03], foot: [0.01, 0.01], arm: [0.03, 0.03], elbow: [0.18, 0.18], up });

/** Sommets des deux bras (1) sous l'aisselle (`cut`, m) : morceaux du maillage qui ne tiennent au corps que par l'épaule. */
export function armVertices(position: ArrayLike<number>, index: ArrayLike<number>, H: number): { arms: Uint8Array; cut: number } {
  const n = position.length / 3;
  // Coutures de texture : sommets doublés au même endroit, réunis.
  const first = new Map<string, number>();
  const weld = new Int32Array(n);
  let left = 0;
  let right = 0;
  for (let i = 0; i < n; i++) {
    const k = [0, 1, 2].map((c) => Math.round((position[i * 3 + c] as number) * 1e4)).join();
    const f = first.get(k);
    if (f === undefined) first.set(k, i);
    weld[i] = f ?? i;
    if ((position[i * 3] as number) < (position[left * 3] as number)) left = i;
    if ((position[i * 3] as number) > (position[right * 3] as number)) right = i;
  }
  const arms = new Uint8Array(n);
  for (let cut = 0.78; cut > 0.6; cut -= 0.02) {
    const parent = Int32Array.from({ length: n }, (_, i) => i);
    const root = (i: number): number => {
      let r = i;
      while (parent[r] !== r) r = parent[r] = parent[parent[r] as number] as number;
      return r;
    };
    const under = (i: number) => (position[i * 3 + 1] as number) < cut * H;
    for (let t = 0; t < index.length; t += 3)
      for (let e = 0; e < 3; e++) {
        const a = weld[index[t + e] as number] as number;
        const b = weld[index[t + ((e + 1) % 3)] as number] as number;
        if (under(a) && under(b)) parent[root(a)] = root(b);
      }
    const l = root(weld[left] as number);
    const r = root(weld[right] as number);
    if (l === r) continue;
    let feet = false;
    for (let i = 0; i < n; i++) {
      const g = root(weld[i] as number);
      arms[i] = under(i) && (g === l || g === r) ? 1 : 0;
      if (arms[i] && ((position[i * 3 + 1] as number) < 0.3 * H || Math.abs(position[i * 3] as number) < 0.02)) feet = true;
    }
    if (!feet) return { arms, cut: cut * H };
    arms.fill(0);
  }
  return { arms, cut: 0.76 * H };
}

/** Positions et normales de toutes les images (4 flottants par sommet, comme une texture RGBA). */
export function bakeWalk(position: ArrayLike<number>, normal: ArrayLike<number>, index: ArrayLike<number>): { position: Float32Array; normal: Float32Array } {
  const n = position.length / 3;
  let H = 0;
  let half = 0;
  for (let i = 0; i < n; i++) {
    H = Math.max(H, position[i * 3 + 1] as number);
    half = Math.max(half, Math.abs(position[i * 3] as number));
  }
  const { arms, cut } = armVertices(position, index, H);
  const hipY = 0.5 * H;
  const kneeY = 0.275 * H;
  const ankleY = 0.05 * H;
  const shoulderY = 0.79 * H;
  const shoulderX = 0.58 * half;
  const elbowY = 0.6 * H;
  const elbowX = 0.78 * half;
  const out = { position: new Float32Array(n * 4 * POSE_ROWS), normal: new Float32Array(n * 4 * POSE_ROWS) };
  const p = [0, 0, 0] as [number, number, number];
  const q = [0, 0, 0] as [number, number, number];
  /** Rotation autour de l'axe des x (vers l'arrière pour ce qui pend sous l'axe, si positif) ou de z (vers l'extérieur du côté droit). */
  const turnX = (a: number, y: number, z: number) => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const dy = p[1] - y;
    const dz = p[2] - z;
    p[1] = y + dy * c + dz * s;
    p[2] = z + dz * c - dy * s;
    const ny = q[1];
    q[1] = ny * c + q[2] * s;
    q[2] = q[2] * c - ny * s;
  };
  const turnZ = (a: number, x: number, y: number) => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const dx = p[0] - x;
    const dy = p[1] - y;
    p[0] = x + dx * c - dy * s;
    p[1] = y + dx * s + dy * c;
    const nx = q[0];
    q[0] = nx * c - q[1] * s;
    q[1] = nx * s + q[1] * c;
  };
  for (let row = 0; row < POSE_ROWS; row++) {
    const waving = row >= STAND_ROW ? row - STAND_ROW : row >= WAVE_ROW ? 1 : 0;
    const pose = row >= STAND_ROW ? STAND(waving) : walkPose((row % WALK_FRAMES) / WALK_FRAMES, waving);
    const base = row * n * 4;
    let low = Infinity;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) {
        p[c] = position[i * 3 + c] as number;
        q[c] = normal[i * 3 + c] as number;
      }
      const [x, y] = p;
      const side = x < 0 ? 0 : 1;
      const sg = x < 0 ? -1 : 1;
      const ax = Math.abs(x);
      // Au-dessus de l'aisselle, l'épaule suit de moins en moins le bras.
      const arm = arms[i] ? 1 : y >= cut && y < 0.86 * H ? smooth(0.44 * half, 0.56 * half, ax) * (1 - smooth(0.79 * H, 0.85 * H, y)) : 0;
      if (arm > 0) {
        const lift = side === 1 ? pose.up : 0;
        const bend = 1 - smooth(elbowY - 0.03 * H, elbowY + 0.03 * H, y);
        // Bras levé sur le côté, avant-bras vers le haut.
        turnX(-(pose.elbow[side] as number) * bend * (1 - lift), elbowY, 0);
        if (lift) turnZ(1.05 * bend * lift, elbowX, elbowY);
        turnX(-(pose.arm[side] as number) * arm * (1 - lift), shoulderY, 0.02);
        if (lift) turnZ(1.75 * arm * lift, shoulderX, shoulderY);
      } else {
        const leg = 1 - smooth(hipY - 0.06 * H, hipY + 0.05 * H, y);
        if (leg > 0) {
          turnX(-(pose.foot[side] as number) * (1 - smooth(ankleY - 0.01 * H, ankleY + 0.02 * H, y)), ankleY, 0.045);
          turnX((pose.knee[side] as number) * (1 - smooth(kneeY - 0.035 * H, kneeY + 0.035 * H, y)), kneeY, 0.02);
          turnX(-(pose.hip[side] as number) * leg, hipY, 0.02);
          // Au repos les pieds sont écartés de 30 cm : ramenés sous le corps.
          turnZ(-0.075 * sg * leg, 0.27 * half * sg, hipY);
        } else {
          // Buste : léger contre-mouvement des épaules.
          p[2] += (pose.arm[1] - pose.arm[0]) * -0.05 * (x / half) * smooth(0.5 * H, 0.78 * H, y) * (1 - pose.up * 0.5);
        }
      }
      low = Math.min(low, p[1]);
      const o = base + i * 4;
      out.position.set(p, o);
      out.normal.set(q, o);
    }
    // Pied d'appui au sol : le bassin monte et descend de lui-même.
    for (let i = 0; i < n; i++) {
      const o = base + i * 4 + 1;
      out.position[o] = (out.position[o] as number) - low;
    }
  }
  return out;
}
