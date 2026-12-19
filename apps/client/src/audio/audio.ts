/**
 * Son procédural du jeu (WebAudio, aucun fichier) : moteur qui transforme l'état de la sortie en
 * couches continues (vent, roulement selon le revêtement, pluie, feuillage, grillons, rumeur du
 * village, public, voitures) et en événements (oiseaux, cloches, cliquets de roue libre,
 * dérailleur, souffle, cris du public). La logique des niveaux est dans soundscape.ts (testée) ;
 * le mixage par bus dans mix.ts. La musique est à part (music.ts).
 *
 * Graphe : couches → bus de catégorie (ambiance, vélo, souffle, public, trafic) → général →
 * gain de compensation → compresseur doux (les scènes chargées) → écrêteur doux (crête
 * < −0,9 dBFS quoi qu'il arrive) → sortie. Niveaux mesurés : apps/client/scripts/audio-bench.mjs.
 */
import { followSink } from './devices.ts';
import type { SoundSource } from './spatial.ts';
import { earFrom, nearestIndices, toEar, type Ear } from './earFrame.ts';
import { freewheelDef, loopVoices, type FreewheelDef } from './freewheels.ts';
import { BUSES, busGains, DEFAULT_MIX, type Bus, type SoundMix } from './mix.ts';
import { crackle, cricketChorus, hubClick, noise, roomImpulse, seeded } from './buffers.ts';
import {
  BreathModel,
  ambienceMix,
  apparentWind,
  breathEnvelope,
  crowdActivity,
  eventChance,
  freewheelClickGain,
  freewheelRate,
  isCoasting,
  reverbWet,
  overtakeIn,
  vehicleVoice,
  windMix,
  type AmbienceMix,
  type BreathParams,
  type Season,
  type Surface,
  type VehicleSound,
} from './soundscape.ts';
import { bells, bleat, clap, cowbell, dogBark, fanWhistle, moo, neigh, shiftSound, shout } from './voices.ts';
import { BirdSound, SONGBIRDS, type Bird } from './birdSound.ts';

export interface AudioState {
  speedMs: number;
  cadence: number;
  watts: number;
  ftp: number;
  /** Fréquence cardiaque mesurée et FC max (souffle). */
  hr?: number;
  hrMax?: number;
  surface: Surface;
  /** Chaussée mouillée (0–1). */
  wet: number;
  windMs: number;
  /** D'où vient le vent (radians, 0 = nord). */
  windFrom: number;
  /** Cap en radians (atan2(dirX, dirZ)). */
  heading: number;
  /** Position du coureur (gain des sons de l'itinéraire, public, Doppler). */
  x?: number;
  z?: number;
  /**
   * Caméra active : les sons du décor (animaux, cloches, eau, public, véhicules) s'entendent depuis elle, à gauche ou
   * à droite selon où elle regarde. Absente : depuis le coureur, dans son sens de marche.
   */
  ear?: { x: number; z: number; lookX: number; lookZ: number };
  env: { hour: number; season: Season; night: number; rain: number };
  /** Occupation du sol autour du coureur (0–1). */
  land: { forest: number; urban: number; open: number };
  /** Présence du public (0–1, voir crowdLevel). */
  crowd: number;
  /** Montée de montagne : cloches de vache dans le public. */
  mountain?: boolean;
  vehicles?: readonly VehicleSound[];
  /** Pause, intro : le vélo se tait, l'ambiance baisse. */
  paused?: boolean;
  /** Freinage avant un virage serré (cornerBrake) : frottement des patins. */
  braking?: boolean;
}

interface Layer {
  gain: GainNode;
  filter: BiquadFilterNode;
  src: AudioBufferSourceNode;
}

/** public/audio/traffic/supercar.ogg : instant où la voiture est à hauteur du micro (s), et volume. */
const SUPERCAR_PEAK_S = 1;
const SUPERCAR_GAIN = 1.3;

interface TrafficVoice {
  engine: OscillatorNode;
  engine2: OscillatorNode;
  lfo: OscillatorNode | null;
  tire: AudioBufferSourceNode;
  air: BiquadFilterNode;
  tireFilter: BiquadFilterNode;
  out: GainNode;
  /** Position binaurale (HRTF) dans le repère de l'auditeur : devant, derrière, à gauche, à droite. */
  pan: PannerNode;
  base: number;
  idle: number;
  /** Supercar : le coup d'échappement de ce dépassement est parti (une seule fois par voix). */
  passed: boolean;
  kind: VehicleSound['kind'];
}

/** Son ponctuel placé dans le monde (meuglement, cloches…) : sa position est recalculée tant qu'il sonne. */
interface Shot {
  pan: PannerNode;
  x: number;
  z: number;
  until: number;
}

/** Sources à la fois au plus : véhicules (moteur, pneus, HRTF) et sons ponctuels suivis. */
const MAX_VEHICLE_VOICES = 6;
const MAX_SHOTS = 12;

/**
 * Gain de compensation après le général (+13 dB) ; le compresseur de WebAudio ajoute sa propre
 * compensation automatique (~+4,5 dB avec ces réglages).
 */
const MAKEUP = 4.5;

export class GameAudio {
  private ctx: BaseAudioContext | null = null;
  private master!: GainNode;
  private buses!: Record<Bus, GainNode>;
  private mix: SoundMix;
  private muted = false;
  private paused = false;
  private buf!: {
    pink: AudioBuffer;
    pinkMono: AudioBuffer;
    white: AudioBuffer;
    whiteMono: AudioBuffer;
    crackle: AudioBuffer;
    drops: AudioBuffer;
    crickets: AudioBuffer;
    clicks: AudioBuffer[];
  };
  private L!: {
    wind: Layer;
    brake: Layer;
    windAmb: Layer;
    foliage: Layer;
    crickets: Layer;
    village: Layer;
    rainHiss: Layer;
    rainDrops: Layer;
    rainLeaves: Layer;
    water: Layer;
    surf: Layer;
    crowdLow: Layer;
    crowdHigh: Layer;
    breath: Layer;
  };
  private waterPan!: PannerNode;
  private surfPan!: PannerNode;
  /** Écouteur de l'image en cours (caméra active, ou coureur). */
  private ear: Ear = { x: 0, z: 0, fx: 0, fz: 1 };
  private readonly shots: Shot[] = [];
  /** Public : quatre points au bord de la route (gauche/droite, près/devant) où naissent applaudissements et cris. */
  private crowdSpots: PannerNode[] = [];
  /** Positions du monde des boucles placées (source dominante la plus proche). */
  private readonly loopAt = { surf: { x: 0, z: 0 }, stream: { x: 0, z: 0 }, cows: { x: 0, z: 0 } };
  private readonly tmp = { x: 0, z: 0 };
  /** Envoi vers la réverbération (rues, sous-bois). */
  private reverbSend!: GainNode;
  private breathVca!: GainNode;
  private clickBus!: GainNode;
  private readonly breathModel = new BreathModel();
  private breathParams: BreathParams = { rate: 12, gain: 0, open: 0, effort: 0, hr: 0.5 };
  private nextBreath = 0;
  private nextClick = 0;
  private coastT = 0;
  private readonly loops = new Map<string, AudioBuffer | null>();
  private loopNode: { id: string; voices: { src: AudioBufferSourceNode; gain: GainNode }[] } | null = null;
  private gust = 1;
  private gustV = 0;
  private swell = 1;
  /**
   * Public enregistré (Gregor Quendel, CC-BY 4.0, voir ASSETS_LICENSES.md) : rumeur et bavardages,
   * encouragements forts, encouragements rythmés ; boucles chargées au premier public rencontré.
   */
  private crowdRec: { gains: GainNode[]; ready: boolean } | null = null;
  /**
   * Ambiances enregistrées (public/audio/ambience, de Golden Hour Ride avec l'accord de son auteur) : ruisseau,
   * alouette et cloches de vaches en boucles dont le niveau suit le lieu ; cloche d'église jouée à chaque volée.
   * Tant qu'elles ne sont pas chargées (ou sans réseau), les sons synthétisés restent.
   */
  /** Passage d'une supercar (enregistrement), chargé quand la première approche. */
  private supercarBuf: AudioBuffer | 'loading' | null = null;
  private ambRec: { loops: Partial<Record<'stream' | 'skylark' | 'cowbells', { g: GainNode; pan: AudioNode }>>; church: AudioBuffer | null } | null = null;
  /** Alouette enregistrée : niveau visé, relancé par chaque « chant » du paysage sonore, qui retombe ensuite. */
  private skylarkLevel = 0;
  private readonly birds = new BirdSound();
  private cadence = 0;
  private sources: SoundSource[] = [];
  private readonly nextEvent = new Map<SoundSource, number>();
  private readonly traffic = new Map<number, TrafficVoice>();
  private onVisibility: (() => void) | null = null;
  /** Dernières valeurs d'ambiance calculées (banc d'essai, débogage). */
  lastAmbience: AmbienceMix | null = null;

  constructor(mix: SoundMix = DEFAULT_MIX) {
    this.mix = { ...mix };
  }

  get context(): BaseAudioContext | null {
    return this.ctx;
  }

  /**
   * Construit le graphe. Sans argument : AudioContext réel (à appeler après un geste de
   * l'utilisateur, politique d'autoplay). Le banc d'essai passe un OfflineAudioContext.
   */
  start(context?: BaseAudioContext): void {
    if (this.ctx) return;
    const ctx = context ?? new AudioContext({ latencyHint: 'playback' });
    this.ctx = ctx;
    // Sortie choisie dans les réglages (pas pour le banc d'essai hors ligne).
    if (!context) followSink(ctx);
    const sr = ctx.sampleRate;
    const rnd = seeded(2026);
    const make = (chans: Float32Array[]): AudioBuffer => {
      const b = ctx.createBuffer(chans.length, (chans[0] as Float32Array).length, sr);
      chans.forEach((c, i) => b.getChannelData(i).set(c));
      return b;
    };
    this.buf = {
      pink: make([noise(sr, 4, true, rnd), noise(sr, 4, true, rnd)]),
      pinkMono: make([noise(sr, 4, true, rnd)]),
      white: make([noise(sr, 3, false, rnd), noise(sr, 3, false, rnd)]),
      whiteMono: make([noise(sr, 2, false, rnd)]),
      crackle: make([crackle(sr, 2, 400, rnd)]),
      drops: make([crackle(sr, 3, 700, rnd), crackle(sr, 3, 700, rnd)]),
      crickets: make(cricketChorus(sr, 6, 7, rnd)),
      clicks: [make([hubClick(sr, 0, rnd)]), make([hubClick(sr, 1, rnd)])],
    };

    // Écrêteur doux : linéaire jusqu'à 1,2 (entrée ×0,5), puis tangente vers 1,96 ; sortie ×0,5.
    const pre = ctx.createGain();
    pre.gain.value = 0.5;
    const shaper = ctx.createWaveShaper();
    const n = 2049;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = ((i / (n - 1)) * 2 - 1) * 2; // −2 … 2 (avant le ×0,5)
      const a = Math.abs(x);
      const y = a <= 1.2 ? a : 1.2 + 0.76 * Math.tanh((a - 1.2) / 0.76);
      curve[i] = (Math.sign(x) * y) / 2;
    }
    shaper.curve = curve;
    shaper.oversample = '2x';
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    // Les couches sont réglées avec de la marge (somme bornée) : on remonte l'ensemble ici.
    const makeup = ctx.createGain();
    makeup.gain.value = MAKEUP;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 6;
    comp.ratio.value = 4;
    comp.attack.value = 0.005;
    comp.release.value = 0.3;
    this.master.connect(makeup).connect(comp).connect(pre).connect(shaper).connect(ctx.destination);
    this.buses = Object.fromEntries(
      BUSES.map((b) => {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(this.master);
        return [b, g];
      }),
    ) as Record<Bus, GainNode>;

    const layer = (buf: AudioBuffer, bus: AudioNode, type: BiquadFilterType, freq: number, q = 0.7): Layer => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(bus);
      src.start(0, rnd() * buf.duration);
      return { gain, filter, src };
    };
    const B = this.buses;
    const b = this.buf;
    // Eau et ressac : boucles continues placées sur la source la plus proche (panoramique simple, peu coûteux).
    this.waterPan = this.panner('equalpower');
    this.waterPan.connect(B.ambience);
    this.surfPan = this.panner('equalpower');
    this.surfPan.connect(B.ambience);
    this.breathVca = ctx.createGain();
    this.breathVca.gain.value = 0;
    this.breathVca.connect(B.breath);
    this.L = {
      // Vent : bus à part (curseur « Vent »), l'air de la course comme celui de la météo.
      wind: layer(b.pink, B.wind, 'lowpass', 400),
      // Freinage : frottement aigu et étroit des patins sur la jante (bande serrée).
      brake: layer(b.whiteMono, B.bike, 'bandpass', 3400, 7),
      windAmb: layer(b.pink, B.wind, 'lowpass', 380),
      foliage: layer(b.white, B.ambience, 'bandpass', 3500, 0.4),
      crickets: layer(b.crickets, B.ambience, 'highpass', 2500),
      village: layer(b.pink, B.ambience, 'bandpass', 450, 0.6),
      rainHiss: layer(b.white, B.ambience, 'highpass', 1800),
      rainDrops: layer(b.drops, B.ambience, 'highpass', 1500),
      rainLeaves: layer(b.pink, B.ambience, 'bandpass', 1200, 0.8),
      water: layer(b.whiteMono, this.waterPan, 'bandpass', 1800, 0.6),
      // Ressac : bruit grave qui enfle et retombe avec les vagues.
      surf: layer(b.pink, this.surfPan, 'lowpass', 700),
      crowdLow: layer(b.pink, B.crowd, 'bandpass', 650, 0.9),
      crowdHigh: layer(b.pink, B.crowd, 'bandpass', 1800, 1.2),
      breath: layer(b.pinkMono, this.breathVca, 'bandpass', 1000, 1.1),
    };
    this.L.breath.gain.gain.value = 1;
    // Réverbération : le vélo, la circulation et le public renvoyés par les façades d'une rue de village
    // ou les troncs d'une forêt ; rien en rase campagne (dosée dans update selon l'occupation du sol).
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0;
    const reverb = ctx.createConvolver();
    reverb.buffer = make(roomImpulse(sr, 1.2, rnd));
    for (const bus of [B.bike, B.traffic, B.crowd]) bus.connect(this.reverbSend);
    this.reverbSend.connect(reverb).connect(this.master);
    this.clickBus = ctx.createGain();
    this.clickBus.gain.value = 0;
    this.clickBus.connect(B.bike);

    this.applyBuses(1);
    // Onglet caché : la boucle de rendu s'arrête, on suspend le son plutôt que de figer les nappes.
    if (ctx instanceof AudioContext && typeof document !== 'undefined') {
      this.onVisibility = () => void (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => undefined);
      document.addEventListener('visibilitychange', this.onVisibility);
    }
  }

  /** Volumes des bus (fondu `tau` s). */
  private applyBuses(tau = 0.25): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const g = busGains(this.mix, { paused: this.paused, muted: this.muted });
    const now = ctx.currentTime;
    this.master.gain.setTargetAtTime(g.master, now, tau);
    for (const b of BUSES) this.buses[b].gain.setTargetAtTime(g[b], now, tau);
  }

  /** Sortie de la voix de course (après le volume général, avant la compression) ; null tant que l'audio n'est pas lancé. */
  voiceOut(): { ctx: BaseAudioContext; dest: AudioNode } | null {
    if (!this.ctx) return null;
    // Bus « voix » du mixage : réglable dans Réglages > Son et dans le menu pause.
    return { ctx: this.ctx, dest: this.buses.voice };
  }

  /** Bus « public » du mixage (foule du vélodrome, audio/hallSound.ts) ; null tant que l'audio n'est pas lancé. */
  crowdOut(): { ctx: BaseAudioContext; dest: AudioNode } | null {
    return this.ctx ? { ctx: this.ctx, dest: this.buses.crowd } : null;
  }

  setMix(m: SoundMix): void {
    this.mix = { ...m };
    this.applyBuses(0.08);
  }

  /** Volume général (compatibilité). */
  setVolume(v: number): void {
    this.setMix({ ...this.mix, master: v });
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.applyBuses(0.08);
    return this.muted;
  }

  setSources(list: SoundSource[]): void {
    this.sources = list;
    // prochains événements des sources disparues (tuiles déchargées, troupeaux oubliés)
    if (this.nextEvent.size > list.length * 2 + 64) {
      const keep = new Set(list);
      for (const s of this.nextEvent.keys()) if (!keep.has(s)) this.nextEvent.delete(s);
    }
  }

  /** Changement de vitesse virtuelle : `front` = plateau. */
  shift(front: boolean): void {
    const ctx = this.ctx;
    if (!ctx || this.paused) return;
    shiftSound(ctx, this.buses.bike, this.buf.whiteMono, ctx.currentTime + 0.01, front, this.cadence > 20, 1);
  }

  private set(p: AudioParam, v: number, tau = 0.15): void {
    p.setTargetAtTime(Number.isFinite(v) ? v : 0, (this.ctx as BaseAudioContext).currentTime, tau);
  }

  /**
   * Panoramique 3D sans atténuation propre (les gains suivent déjà la distance, réglés source par source) : il ne
   * fait que placer le son autour de l'écouteur. HRTF (devant, derrière) pour les sources marquantes, panoramique à
   * puissance constante pour les nappes et le public (moins coûteux).
   */
  private panner(model: PanningModelType = 'HRTF'): PannerNode {
    const p = ctx(this).createPanner();
    p.panningModel = model;
    p.distanceModel = 'linear';
    p.rolloffFactor = 0;
    p.refDistance = 1;
    p.maxDistance = 100000;
    return p;
  }

  /** Place un panoramique sur un point du monde, dans le repère de l'écouteur (fondu `tau` s, 0 = immédiat). */
  private place(p: PannerNode, wx: number, wz: number, tau = 0.05): void {
    const e = toEar(this.ear, wx, wz, this.tmp);
    if (tau <= 0) {
      p.positionX.value = e.x;
      p.positionZ.value = e.z;
      return;
    }
    this.set(p.positionX, e.x, tau);
    this.set(p.positionZ, e.z, tau);
  }

  /**
   * Sortie d'un son ponctuel posé en (wx, wz), qui dure `dur` s : suivi image par image (la caméra peut tourner
   * pendant qu'il sonne) tant qu'il y a de la place, sinon placé une fois pour toutes.
   */
  private shotAt(wx: number, wz: number, dur: number): AudioNode {
    const p = this.panner(this.shots.length < MAX_SHOTS ? 'HRTF' : 'equalpower');
    this.place(p, wx, wz, 0);
    p.connect(this.buses.ambience);
    if (this.shots.length < MAX_SHOTS) this.shots.push({ pan: p, x: wx, z: wz, until: ctx(this).currentTime + dur });
    return p;
  }

  /** Sons ponctuels en cours : nouvelle position dans le repère de l'écouteur ; oubliés une fois finis. */
  private updateShots(now: number): void {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const sh = this.shots[i] as Shot;
      if (now > sh.until) {
        this.shots.splice(i, 1);
        continue;
      }
      this.place(sh.pan, sh.x, sh.z);
    }
  }

  update(s: AudioState, dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const paused = !!s.paused;
    if (paused !== this.paused) {
      this.paused = paused;
      this.applyBuses(0.3);
    }
    const now = ctx.currentTime;
    const v = paused ? 0 : Math.max(0, s.speedMs);
    this.cadence = s.cadence;
    if (s.ear) this.ear = earFrom(s.ear.x, s.ear.z, s.ear.lookX, s.ear.lookZ, s.heading);
    else if (s.x !== undefined && s.z !== undefined) this.ear = earFrom(s.x, s.z, 0, 0, s.heading);
    this.updateShots(now);
    // Rafales : marche aléatoire lissée autour de 1.
    this.gustV += (Math.random() - 0.5) * dt * 1.6 - this.gustV * dt * 0.8;
    this.gust = Math.min(1.5, Math.max(0.55, this.gust + this.gustV * dt));

    // Vélo : air (pas de son de roulement des pneus, retiré car irréaliste).
    const air = windMix(apparentWind(v, s.windMs * (0.8 + 0.2 * this.gust), s.windFrom, s.heading));
    this.set(this.L.wind.gain.gain, air.gain);
    this.set(this.L.wind.filter.frequency, air.freq);
    // Frein : plus fort avec la vitesse, coupé à l'arrêt.
    this.set(this.L.brake.gain.gain, s.braking && v > 1.5 ? Math.min(0.16, 0.03 + v * 0.008) : 0);
    this.set(this.L.brake.filter.frequency, 2900 + Math.min(v, 15) * 60);

    // Roue libre : cliquets programmés un peu à l'avance, rythme selon la vitesse de roue.
    const coasting = !paused && isCoasting(s.cadence, s.watts, v);
    this.coastT = coasting ? this.coastT + dt : 0;
    const def = freewheelDef(this.mix.freewheel);
    const loopBuf = coasting ? this.freewheelLoop(def) : null;
    if (loopBuf) this.playLoop(def, loopBuf, Math.min(freewheelRate(v), 400), now);
    else this.stopLoop(now);
    if (coasting) {
      const rate = Math.min(freewheelRate(v), 400);
      this.set(this.clickBus.gain, Math.min(1, this.coastT / 0.25), 0.05);
      if (this.nextClick < now) this.nextClick = now + 0.02;
      const g = freewheelClickGain(rate);
      let k = 0;
      while (!loopBuf && this.nextClick < now + 0.1 && k++ < 64) {
        const src = ctx.createBufferSource();
        src.buffer = this.buf.clicks[k & 1] as AudioBuffer;
        src.playbackRate.value = 0.92 + Math.random() * 0.2;
        const cg = ctx.createGain();
        cg.gain.value = g * (0.8 + Math.random() * 0.4);
        src.connect(cg).connect(this.clickBus);
        src.start(this.nextClick);
        this.nextClick += (1 / rate) * (0.92 + Math.random() * 0.16);
      }
    } else this.set(this.clickBus.gain, 0, 0.04);

    // Écho des façades en village, plus doux en forêt.
    this.set(this.reverbSend.gain, reverbWet(s.land), 0.6);
    this.updateBreath(s, dt, coasting, now);
    this.updateAmbience(s, dt, now);
    this.updateCrowd(s, dt, now);
    this.updateTraffic(s, dt);
  }

  /** Boucle de moyeu décodée, ou null (variante synthétisée, pas encore chargée, échec). */
  private freewheelLoop(def: FreewheelDef): AudioBuffer | null {
    if (!def.file) return null;
    const cached = this.loops.get(def.id);
    if (cached !== undefined) return cached;
    this.loops.set(def.id, null);
    const ctx = this.ctx;
    if (ctx && typeof fetch === 'function') {
      void fetch(`${import.meta.env.BASE_URL}audio/freewheel/${def.file}`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((a) => ctx.decodeAudioData(a))
        .then((b) => this.loops.set(def.id, b))
        .catch(() => undefined); // repli : cliquet synthétisé
    }
    return null;
  }

  private playLoop(def: FreewheelDef, buf: AudioBuffer, clicksPerSecond: number, now: number): void {
    const ctx = this.ctx as BaseAudioContext;
    if (this.loopNode && this.loopNode.id !== def.id) this.stopLoop(now);
    const { voices, rate } = loopVoices(def, clicksPerSecond);
    const node = (this.loopNode ??= { id: def.id, voices: [] });
    // Plusieurs copies décalées de la boucle : plus de cliquets par seconde sans transposer le son.
    while (node.voices.length < voices) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = 0.05;
      src.loopEnd = buf.duration - 0.05;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain).connect(this.clickBus);
      src.start(0, 0.05 + Math.random() * Math.max(0, buf.duration - 0.3));
      node.voices.push({ src, gain });
    }
    // Les boucles sont normalisées : le niveau suit la vitesse de la roue sans exploser au sprint ;
    // en puissance constante quel que soit le nombre de copies.
    const level = Math.min(1, 0.35 + 0.65 * Math.min(1, clicksPerSecond / 60));
    node.voices.forEach((v, i) => {
      v.src.playbackRate.setTargetAtTime(rate, now, 0.08);
      v.gain.gain.setTargetAtTime(i < voices ? ((def.gain ?? 1) * level) / Math.sqrt(voices) : 0, now, 0.1);
    });
  }

  private stopLoop(now: number): void {
    const n = this.loopNode;
    if (!n) return;
    this.loopNode = null;
    for (const v of n.voices) {
      v.gain.gain.setTargetAtTime(0, now, 0.04);
      try {
        v.src.stop(now + 0.3);
      } catch {
        // déjà arrêtée
      }
    }
  }

  /** Souffle : un cycle (inspiration, expiration) programmé à l'avance selon l'effort. */
  private updateBreath(s: AudioState, dt: number, coasting: boolean, now: number): void {
    const hrFrac = s.hr !== undefined && s.hr > 0 ? s.hr / (s.hrMax ?? 190) : undefined;
    this.breathParams = this.breathModel.update(dt, s.watts / Math.max(s.ftp, 1), hrFrac, coasting);
    if (this.nextBreath < now) this.nextBreath = now + 0.05;
    if (this.nextBreath > now + 0.15) return;
    const p = this.breathParams;
    const t0 = this.nextBreath;
    const env = breathEnvelope(p.rate, p.gain * (0.9 + Math.random() * 0.2));
    const g = this.breathVca.gain;
    g.cancelScheduledValues(t0);
    g.setValueAtTime(0, t0);
    for (const [dtk, val] of env) g.linearRampToValueAtTime(val, t0 + dtk);
    // Inspiration plus aiguë (nez, sifflante) ; expiration plus ouverte quand ça tire.
    const f = this.L.breath.filter.frequency;
    const inhaleEnd = (env[2] as [number, number])[0];
    f.cancelScheduledValues(t0);
    f.setValueAtTime(1500 + 300 * p.open, t0);
    f.setValueAtTime(650 + 450 * p.open, t0 + inhaleEnd);
    this.nextBreath = t0 + 60 / p.rate;
  }

  private updateAmbience(s: AudioState, dt: number, now: number): void {
    // Sons positionnés (OSM) : eau continue ; cloches, vaches, proximité des villages. Entendus depuis la caméra
    // (this.ear) : plus forts en s'approchant, à gauche ou à droite selon où elle regarde.
    let surf = 0;
    let villageNear = 0;
    const bellsOk = s.env.hour >= 7 && s.env.hour <= 21.5;
    const amb0 = this.lastAmbience;
    this.startAmbienceRecordings();
    let stream = 0;
    let cows = 0;
    const at = this.loopAt;
    if (s.x !== undefined && s.z !== undefined) {
      const ear = this.ear;
      for (const src of this.sources) {
        const dx = src.x - ear.x;
        const dz = src.z - ear.z;
        const d = Math.hypot(dx, dz);
        if (d > src.range) continue;
        const gain = Math.min(1, (1 - d / src.range) ** 2 * (40 / Math.max(d, 40)) * 1.5);
        if (src.kind === 'surf') {
          if (gain > surf) {
            surf = gain;
            at.surf.x = src.x;
            at.surf.z = src.z;
          }
          continue;
        }
        // Fontaine : même filet d'eau qu'un ruisseau, entendu de tout près seulement.
        if (src.kind === 'stream' || src.kind === 'fountain') {
          if (gain > stream) {
            stream = gain;
            at.stream.x = src.x;
            at.stream.z = src.z;
          }
          continue;
        }
        // Étangs et lacs : muets (voir plus bas).
        if (src.kind === 'water') continue;
        if (src.kind === 'village') {
          villageNear = Math.max(villageNear, 1 - d / src.range);
          continue;
        }
        // Vaches : leurs cloches sonnent en continu tant qu'on passe près du pré.
        if (src.kind === 'cows' && gain > cows) {
          cows = gain;
          at.cows.x = src.x;
          at.cows.z = src.z;
        }
        const next = this.nextEvent.get(src);
        const herd = src.herd === true || src.kind === 'sheep' || src.kind === 'horses';
        if (next === undefined) {
          // troupeaux visibles (style jeu vidéo) : premier cri vite, le coureur ne fait que passer
          this.nextEvent.set(src, now + Math.random() * (src.kind === 'bells' ? 60 : herd ? 6 : 20));
          continue;
        }
        if (now < next) continue;
        // Cris et cloches : panoramique 3D posé sur la source (pan 0 dans les voix, le panoramique fait le reste).
        if (src.kind === 'bells') {
          if (bellsOk) this.churchBells(now + 0.05, gain, src.x, src.z);
          this.nextEvent.set(src, now + 90 + Math.random() * 120);
        } else if (herd) {
          // mêmes heures et saisons que les vaches ; plus bavards quand le coureur est tout près
          if (amb0?.cows ?? true) {
            if (src.kind === 'sheep') {
              const out = this.shotAt(src.x, src.z, 3);
              bleat(ctx(this), out, now + 0.05, gain, 0);
              if (Math.random() < 0.4) bleat(ctx(this), out, now + 0.6 + Math.random() * 0.8, gain * 0.7, 0);
            } else if (src.kind === 'horses') neigh(ctx(this), this.shotAt(src.x, src.z, 2.5), now + 0.05, gain, 0);
            else moo(ctx(this), this.shotAt(src.x, src.z, 3), now + 0.05, gain, 0);
          }
          this.nextEvent.set(src, now + (d < 60 ? 5 : 10) + Math.random() * (src.kind === 'sheep' ? 12 : 22));
        } else {
          if (amb0?.cows ?? true) moo(ctx(this), this.shotAt(src.x, src.z, 3), now + 0.05, gain, 0);
          this.nextEvent.set(src, now + 12 + Math.random() * 25);
        }
      }
    }
    const loops = this.ambRec?.loops;
    // Étangs et lacs : silence (le bruit filtré qui les jouait faisait un souffle). Ruisseau enregistré seulement en
    // croisant un ruisseau ; sans l'enregistrement (pas encore chargé, hors ligne), un peu de bruit filtré à sa place.
    // Niveaux baissés le 02/12/2026 (« le son de l'eau est trop fort quand on passe à côté »).
    this.set(this.L.water.gain.gain, loops?.stream ? 0 : stream * 0.022, 0.5);
    if (loops?.stream) {
      this.set(loops.stream.g.gain, Math.min(1, stream) * 0.28, 0.4);
      if (stream > 0) this.place(loops.stream.pan as PannerNode, at.stream.x, at.stream.z, 0.3);
    }
    if (loops?.cowbells) {
      // Mêmes heures et saisons que les meuglements.
      this.set(loops.cowbells.g.gain, (amb0?.cows ?? true) ? Math.min(1, cows) * 0.5 : 0, 0.6);
      if (cows > 0) this.place(loops.cowbells.pan as PannerNode, at.cows.x, at.cows.z, 0.3);
    }
    // Vagues toutes les 7 s environ ; mouettes et goélands au-dessus du rivage le jour.
    const swell = 0.45 + 0.55 * Math.max(0, Math.sin(now * 0.9)) ** 2 * (0.7 + 0.3 * Math.sin(now * 0.23));
    // Vagues plus fortes par vent fort (jusqu'à × 1,5 vers 9 m/s).
    this.set(this.L.surf.gain.gain, surf * 0.11 * swell * (0.75 + Math.min(1, s.windMs / 9) * 0.75), 0.35);
    this.set(this.L.surf.filter.frequency, 420 + 520 * swell, 0.35);
    if (surf > 0) this.place(this.surfPan, at.surf.x, at.surf.z, 0.4);
    if (surf > 0.12 && s.env.night < 0.5 && Math.random() < eventChance(3 * surf, dt)) this.birds.sing(ctx(this), this.buses.ambience, 'goeland', 0.5 + 0.5 * surf, Math.random() * 1.6 - 0.8, 9000);
    if (stream > 0) this.place(this.waterPan, at.stream.x, at.stream.z, 0.3);

    const a = ambienceMix({
      hour: s.env.hour,
      season: s.env.season,
      night: s.env.night,
      rain: s.env.rain,
      windMs: s.windMs,
      forest: s.land.forest,
      urban: Math.max(s.land.urban, villageNear * 0.8),
      open: s.land.open,
    });
    this.lastAmbience = a;
    const g = this.gust;
    this.set(this.L.windAmb.gain.gain, a.wind * g, 0.4);
    this.set(this.L.windAmb.filter.frequency, 260 + 120 * g, 0.4);
    this.set(this.L.foliage.gain.gain, a.foliage * g * g, 0.3);
    this.set(this.L.crickets.gain.gain, a.crickets, 1);
    // Rumeur : houle lente.
    this.set(this.L.village.gain.gain, a.village * (0.8 + 0.2 * Math.sin(now * 0.37) * Math.sin(now * 0.13)), 0.8);
    this.set(this.L.rainHiss.gain.gain, a.rainHiss, 0.8);
    this.set(this.L.rainDrops.gain.gain, a.rainDrops, 0.8);
    this.set(this.L.rainLeaves.gain.gain, a.rainLeaves, 0.8);

    // Événements : oiseaux et compagnie, position et distance au hasard.
    const c = ctx(this);
    const out = this.buses.ambience;
    const noiseBuf = this.buf.whiteMono;
    const spot = () => {
      const far = Math.random();
      return { gain: (1 - 0.7 * far) * a.birdGain, pan: Math.random() * 1.8 - 0.9, lp: 14000 - far * 8500 };
    };
    const fire = (perMin: number, play: () => void) => {
      if (Math.random() < eventChance(perMin, dt)) play();
    };
    fire(a.songbirds, () => {
      const p = spot();
      this.birds.sing(c, out, SONGBIRDS[Math.floor(Math.random() * SONGBIRDS.length)] as Bird, p.gain, p.pan, p.lp);
    });
    fire(a.calls, () => {
      const p = spot();
      this.birds.sing(c, out, 'cri', p.gain, p.pan, p.lp);
    });
    // Alouette : l'enregistrement monte à chaque chant et retombe en une vingtaine de secondes.
    const lark = this.ambRec?.loops.skylark;
    fire(a.skylark, () => (this.skylarkLevel = 1));
    if (lark) {
      this.skylarkLevel = Math.max(0, this.skylarkLevel - dt / 20);
      this.set(lark.g.gain, this.skylarkLevel * 0.35 * (a.skylark > 0 ? 1 : 0), 1.5);
    }
    fire(a.cuckoo, () => this.birds.sing(c, out, 'coucou', 0.5, Math.random() * 1.6 - 0.8, 5000));
    fire(a.woodpecker, () => {
      const p = spot();
      this.birds.sing(c, out, 'pic', p.gain, p.pan, p.lp);
    });
    fire(a.pigeon, () => this.birds.sing(c, out, 'ramier', 0.6, Math.random() * 1.6 - 0.8, 4000));
    fire(a.crows, () => this.birds.sing(c, out, 'corneille', 0.4 + Math.random() * 0.4, Math.random() * 1.8 - 0.9, 7000));
    fire(a.owl, () => this.birds.sing(c, out, 'hulotte', 0.5 + Math.random() * 0.4, Math.random() * 1.6 - 0.8, 3500));
    fire(a.dogs, () => dogBark(c, out, noiseBuf, now + 0.05, 0.4 + Math.random() * 0.5, Math.random() * 1.8 - 0.9));
  }

  /** Charge les ambiances enregistrées, lancées en silence. */
  private startAmbienceRecordings(): void {
    const c = this.ctx;
    if (!c || this.ambRec || typeof fetch !== 'function') return;
    this.birds.load(c);
    const rec: NonNullable<GameAudio['ambRec']> = { loops: {}, church: null };
    this.ambRec = rec;
    const load = (name: string) =>
      fetch(`${import.meta.env.BASE_URL}audio/ambience/${name}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((a) => c.decodeAudioData(a));
    for (const name of ['stream', 'skylark', 'cowbells'] as const) {
      load(name)
        .then((buf) => {
          const src = c.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          const g = c.createGain();
          g.gain.value = 0;
          // Ruisseau et cloches du pré : placés sur la source ; l'alouette chante au-dessus, partout à la fois.
          // Panoramique simple : en HRTF, l'eau longée de près sonnait trop fort dans une oreille.
          const pan = name === 'skylark' ? c.createStereoPanner() : this.panner(name === 'stream' ? 'equalpower' : 'HRTF');
          src.connect(g).connect(pan).connect(this.buses.ambience);
          src.start(0, Math.random() * buf.duration);
          rec.loops[name] = { g, pan };
        })
        .catch(() => undefined); // repli : son synthétisé
    }
    load('church')
      .then((buf) => (rec.church = buf))
      .catch(() => undefined);
  }

  /** Volée de cloches de l'église en (x, z) : l'enregistrement si chargé, sinon les cloches synthétisées. */
  private churchBells(at: number, gain: number, x: number, z: number): void {
    const c = ctx(this);
    const buf = this.ambRec?.church;
    if (!buf) {
      bells(c, this.shotAt(x, z, 14), at, gain, 0);
      return;
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.value = Math.min(1, gain) * 0.9;
    // Plus l'église est loin, plus le son est sourd.
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2500 + 9000 * Math.min(1, gain);
    src.connect(lp).connect(g).connect(this.shotAt(x, z, buf.duration + 0.5));
    src.start(at);
  }

  /** Boucles du public enregistré, lancées en silence (le niveau suit ensuite la densité du public). */
  private startCrowdRecordings(): void {
    const c = this.ctx;
    if (!c || this.crowdRec || typeof fetch !== 'function') return;
    const rec: { gains: GainNode[]; ready: boolean } = { gains: [], ready: false };
    this.crowdRec = rec;
    const files = ['murmure.ogg', 'encouragements.ogg', 'rythme.ogg'];
    void Promise.all(
      files.map((f) =>
        fetch(`${import.meta.env.BASE_URL}audio/crowd/${f}`)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
          .then((a) => c.decodeAudioData(a)),
      ),
    )
      .then((bufs) => {
        for (const buf of bufs) {
          const src = c.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          const g = c.createGain();
          g.gain.value = 0;
          src.connect(g).connect(this.buses.crowd);
          // départ au hasard dans la boucle : les trois couches ne repartent jamais ensemble
          src.start(0, Math.random() * buf.duration);
          rec.gains.push(g);
        }
        rec.ready = true;
      })
      .catch(() => undefined); // repli : public synthétisé
  }

  /** Public : rumeur qui enfle, applaudissements, « Allez ! », sifflets, cloches de vache. */
  private updateCrowd(s: AudioState, dt: number, now: number): void {
    const act = crowdActivity(this.paused ? 0 : s.crowd, s.watts / Math.max(s.ftp, 1), s.mountain);
    this.swell += ((0.75 + 0.5 * Math.random()) - this.swell) * Math.min(1, dt * 0.7);
    if (act.bed > 0) this.startCrowdRecordings();
    const rec = this.crowdRec?.ready ? this.crowdRec : null;
    if (rec) {
      // Enregistrements : rumeur selon la densité, encouragements forts quand l'effort monte, rythmés dans
      // les côtes ; la rumeur synthétisée se tait.
      const l = this.paused ? 0 : Math.min(1, Math.max(0, s.crowd));
      const excite = Math.min(1, Math.max(0, (s.watts / Math.max(s.ftp, 1) - 0.75) / 0.5));
      // Niveaux à la mesure d'un public de bord de route (quelques dizaines de personnes, pas un stade).
      this.set(rec.gains[0]!.gain, 0.42 * l, 0.6);
      this.set(rec.gains[1]!.gain, 0.32 * l * (0.2 + 0.8 * excite) * this.swell, 0.6);
      this.set(rec.gains[2]!.gain, (s.mountain ? 0.3 : 0.1) * l * l * (0.3 + 0.7 * excite), 0.8);
      this.set(this.L.crowdLow.gain.gain, 0, 0.5);
      this.set(this.L.crowdHigh.gain.gain, 0, 0.5);
    } else {
      this.set(this.L.crowdLow.gain.gain, act.bed * this.swell, 0.5);
      this.set(this.L.crowdHigh.gain.gain, act.bed * 0.5 * this.swell, 0.5);
    }
    if (act.bed <= 0) return;
    const c = ctx(this);
    // Le public borde la route : applaudissements, cris et cloches naissent à 5 m de part et d'autre, à hauteur du
    // coureur et un peu devant, et s'entendent depuis la caméra (panoramique simple, quatre nœuds pour tout le public).
    if (!this.crowdSpots.length) {
      this.crowdSpots = [0, 1, 2, 3].map(() => {
        const p = this.panner('equalpower');
        p.connect(this.buses.crowd);
        return p;
      });
    }
    const spots = this.crowdSpots;
    if (s.x !== undefined && s.z !== undefined) {
      const fx = Math.sin(s.heading);
      const fz = Math.cos(s.heading);
      for (let i = 0; i < spots.length; i++) {
        const lat = (i % 2 ? 1 : -1) * 5;
        const along = i < 2 ? -3 : 14;
        this.place(spots[i] as PannerNode, s.x + fx * along - fz * lat, s.z + fz * along + fx * lat, 0.1);
      }
    }
    const out = (): AudioNode => spots[Math.floor(Math.random() * spots.length)] as PannerNode;
    const n = (perS: number) => {
      // Plusieurs événements possibles par image quand le public est dense.
      let k = 0;
      let lambda = perS * dt;
      while (lambda > 0 && Math.random() < 1 - Math.exp(-lambda) && k < 6) {
        k++;
        lambda -= 1;
      }
      return k;
    };
    // Avec les enregistrements : applaudissements synthétisés plus rares, plus de « Allez ! » de synthèse.
    for (let i = n(act.claps * (rec ? 0.3 : 1)); i > 0; i--) clap(c, out(), this.buf.whiteMono, now + Math.random() * 0.05, 0.5 + Math.random() * 0.5, 0);
    if (!rec) for (let i = n(act.shouts); i > 0; i--) shout(c, out(), now + Math.random() * 0.1, 0.5 + Math.random() * 0.5, 0);
    for (let i = n(act.whistles); i > 0; i--) fanWhistle(c, out(), now + 0.02, 0.6 + Math.random() * 0.4, 0);
    for (let i = n(act.cowbells); i > 0; i--) cowbell(c, out(), now + 0.02, 0.6 + Math.random() * 0.4, 0);
  }

  /**
   * Véhicules (voitures, tracteurs, moto, trains) : moteur + roulement, entendus depuis la caméra (gain selon la
   * distance, position HRTF dans son repère), effet Doppler selon la vitesse du coureur. Seuls les plus proches
   * ont une voix (MAX_VEHICLE_VOICES).
   */
  private updateTraffic(s: AudioState, dt: number): void {
    const c = ctx(this);
    const list = s.vehicles ?? [];
    const seen = new Set<number>();
    if (s.x !== undefined && s.z !== undefined && list.length) {
      const ear = this.ear;
      const listener = { x: ear.x, z: ear.z, vx: Math.sin(s.heading) * s.speedMs, vz: Math.cos(s.heading) * s.speedMs, heading: s.heading };
      const voices = list.map((veh) => vehicleVoice(veh, listener));
      const keep = nearestIndices(
        voices.map((vv) => (vv.gain > 0 ? vv.dist : Number.POSITIVE_INFINITY)),
        MAX_VEHICLE_VOICES,
      );
      for (const i of keep) {
        const veh = list[i] as VehicleSound;
        const vv = voices[i] as (typeof voices)[number];
        let voice = this.traffic.get(veh.id);
        if (!voice || voice.kind !== veh.kind) {
          // Une voix qui s'éteint encore compte : on ne dépasse pas le plafond de beaucoup.
          if (this.traffic.size >= MAX_VEHICLE_VOICES + 2) continue;
          if (voice) this.stopVehicle(voice, c);
          voice = this.makeVehicle(veh.kind);
          this.traffic.set(veh.id, voice);
        }
        seen.add(veh.id);
        const speed = Math.hypot(veh.vx, veh.vz);
        const f0 =
          veh.kind === 'tractor'
            ? voice.base
            : veh.kind === 'train'
              ? voice.base + speed * 0.6
              : voice.base + speed * (veh.kind === 'van' ? 1.3 : veh.kind === 'moto' ? 4 : 1.6);
        this.set(voice.engine.frequency, f0 * vv.doppler, 0.08);
        this.set(voice.engine2.frequency, f0 * 2.01 * vv.doppler, 0.08);
        this.set(voice.tireFilter.frequency, (veh.kind === 'train' ? 250 + speed * 8 : 500 + speed * 25) * vv.doppler, 0.08);
        this.set(voice.air.frequency, vv.lowpass, 0.08);
        // Train : battement des bogies sur les joints de rail, plus serré quand il va vite.
        if (veh.kind === 'train' && voice.lfo) this.set(voice.lfo.frequency, Math.min(8, Math.max(1, speed / 6)), 0.2);
        this.place(voice.pan, veh.x, veh.z);
        this.set(voice.out.gain, vv.gain * 0.25, 0.06);
        voice.idle = 0;
        if (veh.kind === 'supercar') this.supercarPass(voice, overtakeIn(veh, listener));
      }
    }
    // Véhicules disparus, hors de portée ou plus parmi les plus proches : la voix s'éteint, libérée au bout de 1 s.
    for (const [id, voice] of this.traffic) {
      if (seen.has(id)) continue;
      if (voice.idle === 0) this.set(voice.out.gain, 0, 0.15);
      voice.idle += dt;
      if (voice.idle > 1) {
        this.stopVehicle(voice, c);
        this.traffic.delete(id);
      }
    }
  }

  /** Supercar qui double : coup d'échappement enregistré, calé pour culminer à la hauteur du coureur. */
  private supercarPass(voice: TrafficVoice, inS: number | null): void {
    const c = ctx(this);
    if (!this.supercarBuf && typeof fetch === 'function') {
      this.supercarBuf = 'loading';
      fetch(`${import.meta.env.BASE_URL}audio/traffic/supercar.ogg`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((a) => c.decodeAudioData(a))
        .then((b) => (this.supercarBuf = b))
        .catch(() => undefined); // repli : bruit d'une voiture normale
    }
    const buf = this.supercarBuf;
    if (voice.passed || inS === null || inS > SUPERCAR_PEAK_S || !buf || buf === 'loading') return;
    voice.passed = true;
    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.value = SUPERCAR_GAIN;
    // Sans passer par `out` : l'enregistrement contient déjà l'approche et l'éloignement.
    src.connect(g).connect(voice.pan);
    src.start(c.currentTime, SUPERCAR_PEAK_S - inS);
  }

  private stopVehicle(voice: TrafficVoice, c: BaseAudioContext): void {
    this.set(voice.out.gain, 0, 0.05);
    const end = c.currentTime + 0.3;
    voice.engine.stop(end);
    voice.engine2.stop(end);
    voice.lfo?.stop(end);
    voice.tire.stop(end);
  }

  private makeVehicle(kind: VehicleSound['kind']): TrafficVoice {
    const c = ctx(this);
    const out = c.createGain();
    out.gain.value = 0;
    // Volume réglé par vehicleVoice (distance, portée) : le panoramique 3D ne fait que placer le son.
    const pan = this.panner('HRTF');
    const air = c.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = 2000;
    out.connect(air).connect(pan).connect(this.buses.traffic);
    // Moteur : dent de scie + harmonique, filtrés bas ; tracteur : ronflement diesel haché ; moto : plus aiguë ;
    // train : bourdonnement grave des moteurs sous un gros roulement battu par les bogies.
    const engineLp = c.createBiquadFilter();
    engineLp.type = 'lowpass';
    engineLp.frequency.value = kind === 'tractor' ? 420 : kind === 'train' ? 280 : kind === 'moto' ? 1400 : 650;
    engineLp.Q.value = 1.5;
    const engineGain = c.createGain();
    engineGain.gain.value = kind === 'tractor' ? 0.9 : kind === 'train' ? 0.35 : kind === 'moto' ? 0.4 : 0.45;
    engineLp.connect(engineGain).connect(out);
    const engine = c.createOscillator();
    engine.type = 'sawtooth';
    const engine2 = c.createOscillator();
    engine2.type = 'square';
    const e2g = c.createGain();
    e2g.gain.value = 0.25;
    engine.connect(engineLp);
    engine2.connect(e2g).connect(engineLp);
    let lfo: OscillatorNode | null = null;
    if (kind === 'tractor') {
      lfo = c.createOscillator();
      lfo.frequency.value = 9 + Math.random() * 3;
      const depth = c.createGain();
      depth.gain.value = 0.45;
      lfo.connect(depth).connect(engineGain.gain);
      lfo.start();
    }
    const tire = c.createBufferSource();
    tire.buffer = this.buf.pinkMono;
    tire.loop = true;
    const tireFilter = c.createBiquadFilter();
    tireFilter.type = 'bandpass';
    tireFilter.Q.value = 0.7;
    tireFilter.frequency.value = 800;
    const tireGain = c.createGain();
    tireGain.gain.value = kind === 'tractor' ? 0.5 : kind === 'train' ? 2.2 : kind === 'moto' ? 0.6 : 1.4;
    tire.connect(tireFilter).connect(tireGain).connect(out);
    if (kind === 'train') {
      // Battement des bogies : le roulement enfle et retombe (fréquence suivie dans updateTraffic).
      lfo = c.createOscillator();
      lfo.frequency.value = 3;
      const depth = c.createGain();
      depth.gain.value = 1.2;
      lfo.connect(depth).connect(tireGain.gain);
      lfo.start();
    }
    const now = c.currentTime;
    engine.start(now);
    engine2.start(now);
    tire.start(now, Math.random() * 3);
    const base =
      kind === 'tractor'
        ? 30 + Math.random() * 6
        : kind === 'train'
          ? 42 + Math.random() * 6
          : kind === 'moto'
            ? 60 + Math.random() * 10
            : kind === 'van'
              ? 34 + Math.random() * 6
              : 40 + Math.random() * 10;
    return { engine, engine2, lfo, tire, air, tireFilter, out, pan, base, idle: 0, passed: false, kind };
  }

  /** Arrêt avec un fondu court (fin de sortie). */
  dispose(): void {
    const c = this.ctx;
    if (!c) return;
    this.ctx = null;
    if (this.onVisibility) document.removeEventListener('visibilitychange', this.onVisibility);
    this.master.gain.setTargetAtTime(0, c.currentTime, 0.08);
    if (c instanceof AudioContext) setTimeout(() => void c.close().catch(() => undefined), 400);
  }
}

function ctx(a: GameAudio): BaseAudioContext {
  return a.context as BaseAudioContext;
}
