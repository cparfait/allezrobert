/**
 * Textes tirés au hasard sans redite : chaque sujet retient ses derniers tirages, d'un lancement du jeu à l'autre
 * (localStorage), et n'y revient qu'après avoir servi une bonne partie des autres variantes. Un simple
 * Math.random() sur trois ou quatre phrases redonnait souvent la même deux fois de suite.
 */
const KEY = 'ar.variety';
let recent: Record<string, number[]> | null = null;

function load(): Record<string, number[]> {
  if (recent) return recent;
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    recent = x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, number[]>) : {};
  } catch {
    recent = {};
  }
  return recent;
}

/** Numéro de variante (0 à n − 1) pour un sujet, parmi celles qui n'ont pas servi récemment. */
export function pickFresh(topic: string, n: number, random: () => number = Math.random): number {
  if (n <= 1) return 0;
  const all = load();
  const last = (Array.isArray(all[topic]) ? all[topic] : []).filter((i) => i >= 0 && i < n).slice(-Math.max(1, Math.floor(n * 0.6)));
  const free = Array.from({ length: n }, (_, i) => i).filter((i) => !last.includes(i));
  const k = free[Math.floor(random() * free.length)] ?? 0;
  all[topic] = [...last, k];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Stockage indisponible (navigation privée, tests) : la mémoire dure le temps de la sortie.
  }
  return k;
}

/** Une variante d'une liste, sans redite. */
export function freshOf<T>(topic: string, list: readonly T[], random?: () => number): T {
  return list[pickFresh(topic, list.length, random)] as T;
}
