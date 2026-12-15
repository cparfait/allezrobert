import { getVoiceLang, keysLang } from '../audio/voiceLang.ts';
import { applySink } from '../audio/devices.ts';
import { getLang, tx } from '../i18n/index.ts';
import { ONBOARDING_SCRIPT, plainText, spoken } from './script.ts';
import { serverEndpoint } from '../game/multiplayer.ts';
import { music } from '../audio/music.ts';

/** Audio Cartesia déjà reçu (par texte et langue) : chaque réplique n'est téléchargée qu'une fois. */
const audioCache = new Map<string, Promise<string | null>>();

/**
 * Répliques livrées avec le jeu (`public/voice/`, FR et EN, générées une fois pour toutes par
 * `pnpm --filter @allezrobert/client voice`) : clé `langue|texte prononcé` → fichier. Seule une
 * réplique modifiée sans régénération repart vers le serveur.
 */
let baked: Promise<Record<string, string>> | null = null;
const bakedVoice = (): Promise<Record<string, string>> =>
  (baked ??= fetch('/voice/index.json')
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, string>>) : {}))
    .catch(() => ({})));

/** Autres langues (scripts/bake-voice-local.ts) : langue → « clé du script-numéro de la réplique » → fichier. */
type Tutorial = Record<string, Record<string, string> | undefined>;
let tutorial: Promise<Tutorial> | null = null;
const tutorialUrl = (id: string, lang: string): Promise<string | null> =>
  (tutorial ??= fetch('/voice/tutorial/tutorial.json')
    .then((r): Promise<Tutorial> | Tutorial => (r.ok ? (r.json() as Promise<Tutorial>) : {}))
    .catch((): Tutorial => ({}))).then((t) => {
    const file = t[lang]?.[id];
    return file ? `/voice/tutorial/${file}` : null;
  });

/** Audio d'une réplique dans la langue des voix ; null : voix du système. */
function lineUrl(line: { fr: string; en: string }, id: string): Promise<string | null> {
  const lang = getVoiceLang();
  return lang === 'fr' || lang === 'en' ? cartesiaUrl(line[lang], lang) : tutorialUrl(id, lang).then((url) => url ?? cartesiaUrl(line.en, 'en'));
}

/** Voix de qualité (Cartesia) : fichier livré avec le jeu, sinon le serveur qui garde la clé ; null si indisponible. */
export function cartesiaUrl(display: string, lang: 'fr' | 'en'): Promise<string | null> {
  const text = spoken(display, lang);
  const key = `${lang}|${text}`;
  let p = audioCache.get(key);
  if (!p) {
    p = bakedVoice().then((files) => {
      const file = files[key];
      if (file) return `/voice/${file}`;
      const api = `${serverEndpoint().replace(/\/colyseus$/, '')}/api`;
      return fetch(`${api}/tts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, lang }) })
        .then(async (r) => (r.ok ? URL.createObjectURL(await r.blob()) : null))
        .catch(() => null);
    });
    audioCache.set(key, p);
  }
  return p;
}

/**
 * Voix off du tutoriel : synthèse vocale du système (Web Speech API), voix française ou
 * anglaise de meilleure qualité disponible, sous-titres synchronisés. Coupable à tout moment.
 */
export class VoiceOver {
  enabled = localStorage.getItem('ar.voice') !== 'off';
  private readonly subtitle: HTMLElement;
  private queue: Promise<void> = Promise.resolve();
  /** Génération courante : un arrêt invalide toutes les répliques encore en file. */
  private gen = 0;

  constructor(container: HTMLElement) {
    this.subtitle = document.createElement('div');
    this.subtitle.className = 'subtitle hidden';
    container.appendChild(this.subtitle);
  }

  private voice(): SpeechSynthesisVoice | undefined {
    const lang = keysLang(getVoiceLang());
    const voices = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang));
    // Voix « naturelles » / en ligne d'abord (Edge, Chrome), sinon la première de la langue.
    return voices.find((v) => /natural|neural|online|google/i.test(v.name)) ?? voices[0];
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    localStorage.setItem('ar.voice', on ? 'on' : 'off');
    if (!on) {
      speechSynthesis.cancel();
      this.current?.pause();
    }
  }

  /** Lit les répliques d'une clé du script, à la suite des précédentes. */
  say(key: keyof typeof ONBOARDING_SCRIPT): Promise<void> {
    const lines = ONBOARDING_SCRIPT[key] ?? [];
    const g = this.gen;
    // Préchargement : toutes les répliques de la clé partent en synthèse tout de suite.
    if (this.enabled) lines.forEach((line, i) => void lineUrl(line, `${key}-${i}`));
    lines.forEach((line, i) => {
      this.queue = this.queue.then(() => (g === this.gen ? this.speak(line, `${key}-${i}`) : undefined));
    });
    return this.queue;
  }

  /**
   * Sous-titre dans la langue des menus, voix dans la sienne. Le texte peut contenir des balises Cartesia : envoyées à
   * la synthèse, retirées de l'affichage.
   */
  private speak(line: { fr: string; en: string }, id: string): Promise<void> {
    const text = getLang() === 'fr' ? line.fr : tx(line.en);
    this.subtitle.textContent = plainText(text);
    this.subtitle.classList.remove('hidden');
    const hide = () => this.subtitle.classList.add('hidden');
    if (!this.enabled || !('speechSynthesis' in window)) {
      // Sans voix : sous-titre affiché le temps de lecture estimé.
      const g = this.gen;
      return new Promise((res) =>
        setTimeout(() => {
          if (g === this.gen) hide();
          res();
        }, Math.max(2500, plainText(text).length * 55)),
      );
    }
    const g = this.gen;
    // Musique baissée dès la réplique demandée (le temps de télécharger l'audio compris).
    music.talkOver(true);
    const done = () => (hide(), music.talkOver(false));
    return lineUrl(line, id).then(
      (url) =>
        new Promise<void>((res) => {
          if (g !== this.gen) return res();
          if (url) {
            const audio = new Audio(url);
            applySink(audio);
            this.current = audio;
            audio.onended = () => (done(), res());
            audio.onerror = () => (done(), res());
            void audio.play().catch(() => (done(), res()));
            return;
          }
          this.speakSystem(line[keysLang(getVoiceLang())], done, res);
        }),
    );
  }

  private current: HTMLAudioElement | null = null;

  /** Repli : synthèse vocale du système (Web Speech API), en français ou en anglais. */
  private speakSystem(text: string, hide: () => void, res: () => void): void {
    {
      const u = new SpeechSynthesisUtterance(spoken(plainText(text), keysLang(getVoiceLang())));
      const v = this.voice();
      if (v) u.voice = v;
      u.lang = getLang() === 'fr' ? 'fr-FR' : tx('en-GB');
      u.rate = 1.02;
      u.onend = () => (hide(), res());
      u.onerror = () => (hide(), res());
      speechSynthesis.speak(u);
    }
  }

  stop(): void {
    this.gen++;
    this.queue = Promise.resolve();
    speechSynthesis.cancel();
    this.current?.pause();
    this.current = null;
    this.subtitle.classList.add('hidden');
    music.talkOver(false);
  }
}
