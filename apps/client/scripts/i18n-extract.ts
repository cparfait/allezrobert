import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseSync } from 'vite';

// biome-ignore lint: arbre syntaxique parcouru sans types
type Node = { type: string; [k: string]: any };

const isNode = (x: unknown): x is Node => !!x && typeof x === 'object' && typeof (x as Node).type === 'string';
const children = (n: Node): Node[] => Object.values(n).flatMap((v) => (Array.isArray(v) ? v.filter(isNode) : isNode(v) ? [v] : []));
const strip = (n: Node): Node => (/^(TSAsExpression|TSNonNullExpression|TSSatisfiesExpression|ParenthesizedExpression|ChainExpression)$/.test(n.type) ? strip(n.expression) : n);
const FN = /^(ArrowFunctionExpression|FunctionExpression|FunctionDeclaration)$/;

/** Clé d'un texte à trous : « {0} laps ». */
const templateKey = (n: Node): string => n.quasis.map((q: Node, i: number) => `${i ? `{${i - 1}}` : ''}${(q.value as { cooked: string }).cooked}`).join('');
const literal = (n: Node): string | null => (n.type === 'Literal' && typeof n.value === 'string' ? n.value : n.type === 'TemplateLiteral' && !n.expressions.length ? templateKey(n) : null);
/** Ce qui se traduit : au moins une lettre, ou un séparateur de nombres. Pas les noms de classe ni les codes. */
const useful = (s: string): boolean => s === '.' || s === ',' || /\p{L}/u.test(s.replace(/<[^>]*>|&\w+;|\{\d+\}/g, ''));

/** Catalogue des zones : une zone ajoutée apporte ses noms de parcours, à traduire avec `pnpm i18n`. */
export const ROUTES_FILE = 'apps/client/public/worlds/index.json';

/** Textes anglais du jeu → fichiers où ils se trouvent ; `unknown` : appels dont le texte n'a pas été retrouvé. */
export function collectTexts(repo: string): { texts: Map<string, string[]>; unknown: string[] } {
  const texts = new Map<string, string[]>();
  const unknown: string[] = [];
  const files = ['apps/client/src/**/*.ts', 'apps/companion/src/**/*.ts', 'packages/{shared,physics,sequences}/src/**/*.ts']
    .flatMap((g) => globSync(g, { cwd: repo }))
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => !/audio\/\w*[lL]ines\.ts$|avatar-test|\/dev\/|i18n\.ts$|\.d\.ts$/.test(f) || f.endsWith('companion/src/i18n.ts'))
    .sort();
  const add = (s: string, f: string): void => {
    if (!useful(s)) return;
    const at = texts.get(s);
    if (!at) texts.set(s, [f]);
    else if (!at.includes(f)) at.push(f);
  };
  /** Textes fixes d'un dictionnaire ; ce qui est dans une fonction passe par `tx`. */
  const deep = (n: Node, f: string): void => {
    const s = literal(n);
    if (s !== null) add(s, f);
    else if (n.type === 'ObjectExpression') for (const p of n.properties) isNode(p.value) && deep(strip(p.value), f);
    else if (!FN.test(n.type)) for (const c of children(n)) deep(strip(c), f);
  };
  const consts = new Map<string, Array<{ f: string; init: Node }>>();
  const trees = files.map((f) => ({ f, src: readFileSync(resolve(repo, f), 'utf8') })).map(({ f, src }) => ({ f, src, ast: parseSync(f, src).program as unknown as Node }));
  for (const { f, ast } of trees)
    (function v(n: Node): void {
      if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) consts.set(n.id.name, [...(consts.get(n.id.name) ?? []), { f, init: strip(n.init) }]);
      children(n).forEach(v);
    })(ast);
  /** Tableaux [fr, en] ou [id, fr, en] : colonne anglaise d'une constante. */
  const column = (name: string, i: number, f: string): boolean => {
    const all = consts.get(name) ?? [];
    const d = all.find((x) => x.f === f) ?? all[0];
    if (!d) return false;
    (function v(n: Node): void {
      if (n.type === 'ArrayExpression') {
        const s = n.elements[i] ? literal(strip(n.elements[i])) : null;
        if (s !== null && n.elements.length > i) add(s, d.f);
      }
      children(n).forEach(v);
    })(d.init);
    return true;
  };
  const rootName = (n: Node): string | null => {
    n = strip(n);
    if (n.type === 'Identifier') return n.name;
    if (n.type === 'MemberExpression') return rootName(n.object);
    if (n.type === 'LogicalExpression') return rootName(n.left);
    if (n.type === 'CallExpression') return rootName(n.callee);
    return null;
  };
  for (const { f, src, ast } of trees)
    (function v(n: Node, cols: ReadonlyMap<string, [string, number]>): void {
      // TABLEAU.map(([id, f, e]) => … tx(e)) : le nom renvoie à une colonne du tableau.
      if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.arguments[0]?.params?.[0]?.type === 'ArrayPattern') {
        const base = rootName(n.callee.object);
        if (base) cols = new Map([...cols, ...n.arguments[0].params[0].elements.flatMap((e: Node | null, i: number): Array<[string, [string, number]]> => (e?.type === 'Identifier' ? [[e.name, [base, i]]] : []))]);
      }
      if (n.type === 'TaggedTemplateExpression' && n.tag.name === 'tx') add(templateKey(n.quasi), f);
      if (n.type === 'CallExpression' && (n.callee.name === 'tx' || n.callee.name === 'txAll') && n.arguments[0]) {
        const a = strip(n.arguments[0]);
        const s = literal(a);
        if (s !== null) add(s, f);
        else if (a.type === 'MemberExpression' && a.computed) {
          const ix = strip(a.property);
          if (ix.type === 'ConditionalExpression' && typeof strip(ix.alternate).value === 'number' && !column(rootName(a.object) ?? '', strip(ix.alternate).value, f)) unknown.push(`${f} : ${src.slice(a.start, a.end)}`);
        } else if (a.type === 'Identifier') {
          const d = consts.get(a.name)?.find((x) => x.f === f);
          const col = cols.get(a.name);
          if (col && column(col[0], col[1], f)) void 0;
          else if (d && /^(Object|Array)Expression$/.test(d.init.type)) deep(d.init, f);
          else unknown.push(`${f} : ${src.slice(a.start, a.end)}`);
        } else if (!(a.type === 'MemberExpression' && /^(en|\w+En)$/.test(a.property.name))) unknown.push(`${f} : ${src.slice(a.start, a.end)}`);
      }
      if (n.type === 'CallExpression' && n.callee.name === 'strings' && n.arguments[1]) deep(strip(n.arguments[1]), f);
      if (n.type === 'Property' && (n.key.name === 'en' || n.key.name === 'labelEn') && isNode(n.value)) deep(strip(n.value), f);
      if (f.endsWith('i18n/index.ts') || f.endsWith('companion/src/i18n.ts')) if (n.type === 'VariableDeclarator' && n.id.name === 'en') deep(strip(n.init), f);
      for (const c of children(n)) v(c, cols);
    })(ast, new Map());
  // Catalogues d'objets (tenues, pièces, vélos) : paires { fr, en } des fichiers JSON.
  for (const f of ['cosmetics', 'tuning', 'bikes'].map((x) => `packages/shared/src/${x}.json`))
    (function v(x: unknown): void {
      if (Array.isArray(x)) x.forEach(v);
      else if (x && typeof x === 'object')
        for (const [k, y] of Object.entries(x)) {
          if (k === 'en' && typeof y === 'string') add(y, f);
          else v(y);
        }
    })(JSON.parse(readFileSync(resolve(repo, f), 'utf8')));
  // Parcours des zones livrées ; « 40 km loop from … » est composé par txRoute.
  (function v(x: unknown): void {
    if (Array.isArray(x)) x.forEach(v);
    else if (x && typeof x === 'object')
      for (const [k, y] of Object.entries(x)) {
        if (k === 'nameEn' && typeof y === 'string' && !/^\d+ km loop from /.test(y)) add(y, ROUTES_FILE);
        else v(y);
      }
  })(JSON.parse(readFileSync(resolve(repo, ROUTES_FILE), 'utf8')));
  return { texts, unknown };
}
