/**
 * Langues du jeu. Les textes sont écrits en français et en anglais à côté de leur code ; les autres langues viennent
 * d'un catalogue « texte anglais → traduction » (apps/client/src/i18n/locales/<langue>.json), consulté par `tx`. Un
 * texte sans traduction reste en anglais.
 */
export const UI_LANGS = ['fr', 'en', 'es', 'de', 'it', 'pt', 'nl'] as const;
export type UiLang = (typeof UI_LANGS)[number];
/** Nom de chaque langue, dans cette langue. */
export const LANG_NAMES: Record<UiLang, string> = { fr: 'Français', en: 'English', es: 'Español', de: 'Deutsch', it: 'Italiano', pt: 'Português', nl: 'Nederlands' };
/** Drapeau montré à côté de chaque langue (code pays de `flagSvg`). */
export const LANG_FLAGS: Record<UiLang, string> = { fr: 'FR', en: 'GB', es: 'ES', de: 'DE', it: 'IT', pt: 'PT', nl: 'NL' };

export type Catalog = Readonly<Record<string, string>>;

export const isUiLang = (l: unknown): l is UiLang => (UI_LANGS as readonly unknown[]).includes(l);

/** Langue du jeu la plus proche d'une langue de navigateur (« es-MX » → es) ; anglais sinon. */
export function closestLang(tag: string): UiLang {
  const l = tag.toLowerCase().slice(0, 2);
  return isUiLang(l) ? l : 'en';
}

let catalog: Catalog | null = null;

/** Traductions de la langue en cours ; null en français et en anglais. */
export function setCatalog(c: Catalog | null): void {
  catalog = c;
}

/**
 * Trous d'un texte traduit : {0} = la valeur ; {0|un|plusieurs} = selon que la valeur est 1 (ou la marque du singulier,
 * vide) ou non, car les pluriels ne se forment pas partout en ajoutant un « s ».
 */
const fill = (s: string, values: readonly unknown[]): string =>
  s.replace(/\{(\d+)(?:\|([^|{}]*)\|([^|{}]*))?\}/g, (_, i: string, one?: string, many?: string) => {
    const v = String(values[Number(i)]);
    return one === undefined ? v : v === '' || v === '1' ? one : (many as string);
  });

/**
 * Texte anglais → texte de la langue en cours. Deux formes : tx('Cancel') et, pour un texte à trous, tx`${n} laps`
 * (clé du catalogue : « {0} laps »).
 */
export function tx(strings: TemplateStringsArray, ...values: unknown[]): string;
export function tx<T extends string | null | undefined>(text: T): T;
export function tx(text: TemplateStringsArray | string | null | undefined, ...values: unknown[]): string | null | undefined {
  if (typeof text === 'string') return catalog?.[text] ?? text;
  if (!text) return text;
  const found = catalog?.[text.reduce((k, s, i) => `${k}{${i - 1}}${s}`)];
  return found !== undefined ? fill(found, values) : text.reduce((k, s, i) => `${k}${String(values[i - 1])}${s}`);
}

const done = new WeakMap<Catalog, WeakMap<object, unknown>>();

/** Dictionnaire ou tableau de textes anglais, traduit en profondeur (les fonctions traduisent elles-mêmes leur résultat). */
export function txAll<T>(x: T): T {
  if (typeof x === 'string') return tx(x) as T;
  if (!catalog || !x || typeof x !== 'object') return x;
  let seen = done.get(catalog);
  if (!seen) done.set(catalog, (seen = new WeakMap()));
  let out = seen.get(x) as T | undefined;
  if (!out) {
    out = (Array.isArray(x) ? x.map(txAll) : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, txAll(v)]))) as T;
    seen.set(x, out);
  }
  return out;
}

/** Nom anglais d'un parcours (données des zones) dans la langue en cours ; formes répétées traduites par morceaux. */
export function txRoute(name: string): string {
  if (!catalog || catalog[name]) return tx(name);
  const note = /^(.+) \((reverse)?(?:, )?(?:start at (.+))?\)$/.exec(name);
  if (note?.[2] || note?.[3]) return `${txRoute(note[1] as string)} (${[note[2] && tx('reverse'), note[3] && tx`start at ${note[3]}`].filter(Boolean).join(', ')})`;
  const loop = /^(\d+) km loop from (.+)$/.exec(name);
  return loop ? tx`${loop[1]} km loop from ${loop[2]}` : name;
}
