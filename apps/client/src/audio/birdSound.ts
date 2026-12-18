import CLIPS from '../data/birdClips.json';

/**
 * Oiseaux enregistrés (public/audio/birds, fabriqués par scripts/build-birds.mjs ; sources et licences dans
 * ASSETS_LICENSES.md). Un fichier par oiseau, plusieurs passages par fichier : on en tire un au hasard, jamais deux
 * fois de suite le même. Aucun son synthétisé : tant que l'enregistrement n'est pas chargé, l'oiseau se tait.
 */

export type Bird = keyof typeof CLIPS;
export const BIRDS = Object.keys(CLIPS) as Bird[];
/** Chanteurs du printemps et du matin, tirés au hasard. */
export const SONGBIRDS: Bird[] = ['merle', 'mesange', 'pouillot', 'pinson'];

/** Niveau des enregistrements (tous à −20 dB en moyenne) dans le bus d'ambiance. */
const LEVEL = 0.4;

/** Numéro de passage au hasard, différent du précédent. */
export function nextClip(n: number, last: number | undefined, random: () => number = Math.random): number {
  if (n < 2 || last === undefined) return Math.floor(random() * n);
  return (last + 1 + Math.floor(random() * (n - 1))) % n;
}

export class BirdSound {
  private readonly bufs = new Map<Bird, AudioBuffer>();
  private readonly last = new Map<Bird, number>();
  private loading = false;

  /** Charge tous les oiseaux (une fois). */
  load(ctx: BaseAudioContext): void {
    if (this.loading || typeof fetch !== 'function') return;
    this.loading = true;
    for (const bird of BIRDS)
      fetch(`${import.meta.env.BASE_URL}audio/birds/${bird}.ogg`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((a) => ctx.decodeAudioData(a))
        .then((b) => this.bufs.set(bird, b))
        .catch(() => undefined);
  }

  /** Fait chanter un oiseau. `gain` ≈ 1 tout près ; la distance est rendue par `lowpass` (Hz). */
  sing(ctx: BaseAudioContext, out: AudioNode, bird: Bird, gain: number, pan: number, lowpass: number): void {
    const buf = this.bufs.get(bird);
    if (!buf) return;
    const clips = CLIPS[bird];
    const i = nextClip(clips.length, this.last.get(bird));
    this.last.set(bird, i);
    const [from, dur] = clips[i] as [number, number];
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // Un autre individu à chaque fois : hauteur à ±3 %.
    src.playbackRate.value = 0.97 + Math.random() * 0.06;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lowpass;
    const g = ctx.createGain();
    g.gain.value = gain * LEVEL;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(f).connect(g).connect(p).connect(out);
    src.start(ctx.currentTime + 0.05, from, dur);
  }
}
