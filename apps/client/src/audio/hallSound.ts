/**
 * Foule du vélodrome couvert (la Verrière) : gradins pleins, entendus tout le long du tour. Enregistrements du public
 * (public/audio/crowd : rumeur, encouragements, encouragements rythmés), dans la résonance de la salle.
 *
 * Le bruit suit la course : rumeur quand ça roule tranquille ; clameur dès que quelqu'un accélère (le joueur ou une IA
 * qui attaque près de lui), puis elle retombe en quelques secondes ; gradins debout dans les derniers tours.
 * Aucun son synthétisé. La logique (HallMood) est sans WebAudio, testée sous Node.
 */

export interface HallInput {
  /** Puissance du joueur / FTP (3 s) et vitesse (m/s). */
  ftpFrac: number;
  speedMs: number;
  /** IA en train d'attaquer à portée de vue. */
  attackers: number;
  /** Final de la course (derniers tours) : 0 à 1. */
  finale: number;
}

/** Dans la salle : ni oiseaux, ni insectes, ni pluie, ni vent de la météo (ambienceMix donne alors zéro partout). */
export const INDOOR = { env: { hour: 3, season: 'winter' as const, night: 1, rain: 0 }, land: { forest: 0, urban: 0, open: 0 }, crowd: 0, mountain: false, windMs: 0, wet: 0, braking: false };

const clamp01 = (x: number): number => Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0));
/** Délai entre deux clameurs (s). */
const ROAR_GAP_S = 6;

export class HallMood {
  /** Excitation de la foule (0–1) : monte en une demi-seconde, retombe en une dizaine. */
  level = 0;
  private slow: number | null = null;
  private slowEffort = 0;
  /** Élan donné par la dernière attaque adverse, qui s'épuise en quelques secondes. */
  private spark = 0;
  private attackers = 0;
  private quiet = 0;

  /** @returns force de la clameur à lancer maintenant (0 = aucune) */
  update(dt: number, s: HallInput): number {
    // Accélération : vitesse comparée à sa moyenne des dernières secondes (2,5 km/h de plus ≈ une relance).
    if (this.slow === null) {
      this.slow = s.speedMs;
      this.slowEffort = s.ftpFrac;
    }
    this.slow += (s.speedMs - this.slow) * (1 - Math.exp(-dt / 5));
    // Départ arrêté : ce n'est pas une attaque.
    const surge = s.speedMs > 6 ? clamp01((s.speedMs - this.slow - 0.25) / 1.1) : 0;
    // Puissance : c'est la hausse qui compte. Un gros effort qui dure ne laisse qu'un fond d'encouragements, sinon
    // la foule resterait au maximum et une relance ne s'entendrait plus.
    this.slowEffort += (s.ftpFrac - this.slowEffort) * (1 - Math.exp(-dt / 8));
    const rise = s.speedMs > 6 ? clamp01((s.ftpFrac - this.slowEffort - 0.08) / 0.4) : 0;
    const steady = 0.25 * clamp01((s.ftpFrac - 0.85) / 0.5);
    const started = s.attackers > this.attackers;
    this.attackers = s.attackers;
    this.spark = started ? 1 : this.spark * Math.exp(-dt / 5);
    const target = clamp01(Math.max(surge, rise, this.spark, steady) * 0.85 + 0.35 * clamp01(s.finale));
    this.level += (target - this.level) * (1 - Math.exp(-dt / (target > this.level ? 0.5 : 4)));
    this.quiet -= dt;
    if (this.quiet > 0 || !(started || Math.max(surge, rise) > 0.5)) return 0;
    this.quiet = ROAR_GAP_S;
    return Math.max(started ? 0.7 : 0, surge, rise);
  }
}

/** Volumes des trois enregistrements selon l'excitation. */
export function hallGains(level: number, finale: number): { murmur: number; cheer: number; chant: number } {
  const l = clamp01(level);
  return { murmur: 0.45 + 0.25 * l, cheer: 0.05 + 1.25 * l ** 1.5, chant: 0.04 + 0.4 * l * l + 0.35 * clamp01(finale) };
}

const FILES = ['murmure.ogg', 'encouragements.ogg', 'rythme.ogg'];

/** Passages les plus nourris d'un enregistrement (départs en s, du plus fort au moins fort), sur des fenêtres de `len` s. */
export function loudSpots(data: Float32Array, sampleRate: number, len: number, count: number): number[] {
  const hop = Math.max(1, Math.floor(sampleRate / 2));
  const win = Math.floor(len * sampleRate);
  const spots: Array<[number, number]> = [];
  for (let a = 0; a + win <= data.length; a += hop) {
    let q = 0;
    for (let i = a; i < a + win; i += 16) q += (data[i] as number) ** 2;
    spots.push([q, a / sampleRate]);
  }
  // Écartés d'au moins une demi-fenêtre : des clameurs différentes, pas dix fois la même.
  const out: number[] = [];
  for (const [, t] of spots.sort((x, y) => y[0] - x[0])) if (out.length < count && out.every((o) => Math.abs(o - t) >= len / 2)) out.push(t);
  return out;
}

export class HallSound {
  readonly mood = new HallMood();
  private loops: GainNode[] = [];
  private cheer: AudioBuffer | null = null;
  private spots: number[] = [0];
  private input: AudioNode | null = null;
  private loading = false;

  /** `out` : bus « public » du mixage (curseur Public, muet en pause). */
  constructor(private readonly out: () => { ctx: BaseAudioContext; dest: AudioNode } | null) {}

  update(dt: number, s: HallInput): void {
    const o = this.out();
    if (!o) return;
    if (!this.loading) this.load(o.ctx, o.dest);
    const roar = this.mood.update(dt, s);
    if (!this.loops.length) return;
    const g = hallGains(this.mood.level, s.finale);
    const now = o.ctx.currentTime;
    [g.murmur, g.cheer, g.chant].forEach((v, i) => this.loops[i]?.gain.setTargetAtTime(v, now, 0.25));
    if (roar > 0) this.roar(o.ctx, roar);
  }

  /** Clameur : un passage des encouragements, qui enfle d'un coup et s'éteint en quatre secondes. */
  private roar(ctx: BaseAudioContext, force: number): void {
    const buf = this.cheer;
    if (!buf || !this.input) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // Jamais deux fois la même : passage et hauteur au hasard.
    src.playbackRate.value = 0.94 + Math.random() * 0.14;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    const hold = 1 + Math.random() * 1.2;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.9 + 1.1 * force, t + 0.45);
    g.gain.setTargetAtTime(0, t + 0.45 + hold, 0.9);
    src.connect(g).connect(this.input);
    src.start(t, this.spots[Math.floor(Math.random() * this.spots.length)] as number);
    src.stop(t + hold + 5.5);
  }

  private load(ctx: BaseAudioContext, dest: AudioNode): void {
    this.loading = true;
    // Grande salle fermée : un peu plus de deux secondes de résonance, aigus amortis.
    const len = Math.floor(ctx.sampleRate * 2.2);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const x = i / len;
        lp += (Math.random() * 2 - 1 - lp) * (0.5 - 0.38 * x);
        d[i] = lp * (1 - x) ** 4;
      }
    }
    const input = ctx.createGain();
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    const room = ctx.createConvolver();
    room.buffer = ir;
    input.connect(dest);
    input.connect(room).connect(wet).connect(dest);
    this.input = input;
    void Promise.all(
      FILES.map((f) =>
        fetch(`${import.meta.env.BASE_URL}audio/crowd/${f}`)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
          .then((a) => ctx.decodeAudioData(a)),
      ),
    )
      .then((bufs) => {
        this.cheer = bufs[1] ?? null;
        if (this.cheer) this.spots = loudSpots(this.cheer.getChannelData(0), this.cheer.sampleRate, 3, 6);
        this.loops = bufs.map((buf) => {
          const g = ctx.createGain();
          g.gain.value = 0;
          g.connect(input);
          // Deux lectures décalées d'une demi-boucle : les creux de l'une sont comblés par l'autre.
          const from = Math.random() * buf.duration;
          for (const shift of [0, 0.5]) {
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.loop = true;
            src.connect(g);
            src.start(0, (from + shift * buf.duration) % buf.duration);
          }
          return g;
        });
      })
      .catch(() => undefined); // sans les enregistrements : salle silencieuse plutôt qu'une foule de synthèse
  }
}
