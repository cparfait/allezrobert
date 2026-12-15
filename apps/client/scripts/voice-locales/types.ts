/**
 * Répliques du jeu dans une langue de plus, pour `bake-voice-local.ts`. Mêmes clés que les banques FR/EN
 * (announcerLines.ts, coachLines.ts, dsLines.ts, onboarding/script.ts) : le script refuse une clé manquante ou en trop.
 *
 * Le jeu enchaîne les morceaux dans un ordre fixe : la traduction doit s'y plier. D'où trois écarts avec le français :
 *  - classement : `youFinish` se termine par « place » et les ordinaux `o1`…`o99` sont de simples nombres
 *    (« Du landest auf Platz » « zwei »), ce qui évite les accords ;
 *  - `cs1` : « cien » / « cem » (cent tout seul), différent de `c1` « ciento » / « cento e » (suivi d'un nombre) ;
 *  - `n…` du speaker : accordés avec minutes et secondes ; ceux du coach : avec les watts.
 */
export interface VoiceLocale {
  /** Voix Piper (nom du fichier .onnx). */
  voice: string;
  /** Graphies dites à la place du texte écrit (« Allez » lu à la française, sigles épelés) : [écrit, dit]. */
  spoken: [string, string][];
  announcer: Record<string, string>;
  coach: Record<string, string>;
  ds: Record<string, string>;
  tutorial: Record<string, string[]>;
  /** Nombre de 0 à 99 ; `unit` : accordé avec minutes et secondes (speaker). */
  number(n: number, unit: boolean): string;
  /** Centaine ; `alone` : rien derrière. */
  hundred(h: number, alone: boolean): string;
}
