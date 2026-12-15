import { UI_LANGS, getUiLang, type UiLang } from '../i18n/index.ts';

/**
 * Langue des voix enregistrées (speaker, coach, directeur sportif, tutoriel), indépendante de celle des menus et des
 * sous-titres. FR et EN : scripts/bake-*.ts ; les autres :
 * scripts/bake-voice-local.ts.
 */
export const VOICE_LANGS = UI_LANGS;
export type VoiceLang = UiLang;
/** 'auto' : comme les menus. */
export type VoiceLangChoice = 'auto' | VoiceLang;

let choice: VoiceLangChoice = 'auto';

/** Réglage « Langue des voix » ; une valeur inconnue (réglages abîmés) revient à celle des menus. */
export function setVoiceLang(c: string | undefined): void {
  choice = (VOICE_LANGS as readonly string[]).includes(c ?? '') ? (c as VoiceLang) : 'auto';
}

export const getVoiceLang = (): VoiceLang => (choice === 'auto' ? getUiLang() : choice);

/** Banque d'une langue ; pas encore enregistrée : celle de l'anglais (même découpage des phrases). */
export const bankOf = <T>(table: Record<string, T | undefined>, l: VoiceLang): T | undefined => table[l] ?? (l === 'fr' ? undefined : table.en);

/** Clés des phrases composées : les traductions suivent le découpage anglais (seul le français a le sien). */
export const keysLang = (l: VoiceLang): 'fr' | 'en' => (l === 'fr' ? 'fr' : 'en');

/**
 * Cent tout seul : « cien » et « cem » ne se disent pas comme le début de « ciento veinte » et « cento e vinte ». Les
 * banques qui font la différence ont une clé `cs1` ; `c1` reste la forme suivie d'un autre nombre.
 */
export function loneHundred(keys: readonly string[], has: (key: string) => boolean): string[] {
  return keys.map((k, i) => (k === 'c1' && !/^n\d+$/.test(keys[i + 1] ?? '') && has('cs1') ? 'cs1' : k));
}
