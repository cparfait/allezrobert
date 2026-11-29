/**
 * Nouveau monde : une petite carte, une seule fois, puis une pastille sur le bouton du choix du parcours jusqu'à ce que
 * le monde soit ouvert. Un joueur qui arrive pour la première fois n'est prévenu de rien (tout est nouveau pour lui) :
 * on note seulement ce qui existe. Laissée sans réponse, la carte s'efface au bout de 20 s et revient une seule fois à
 * la visite suivante. (Idée reprise de Golden Hour Ride, MIT, Jamie Marsland.)
 *
 * Le menu n'a que trois appels à faire : `markWorldSeen(id)` quand un monde est ouvert, `decorateNewWorlds(root, ids)`
 * après chaque rendu, `maybeShowNewWorldCard(...)` une fois par session.
 */
import './blocks.css';

const KEY = 'ar.worldsSeen';
/** Carte déjà montrée : nombre de fois (0, 1 ou 2), par monde. */
const CARD_KEY = 'ar.worldsCarded';
const CARD_MS = 20000;

type Seen = Record<string, 1>;

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* navigation privée : on ne retient rien */
  }
}

/**
 * Mondes nouveaux pour ce joueur parmi `ids`. Première visite : tous sont notés comme connus, rien n'est nouveau.
 * Exporté pour les tests.
 */
export function newWorlds(ids: readonly string[]): string[] {
  const seen = read<Seen>(KEY);
  if (!seen) {
    write(KEY, Object.fromEntries(ids.map((id) => [id, 1])));
    return [];
  }
  return ids.filter((id) => !seen[id]);
}

/** Monde ouvert : plus de pastille ni de carte pour lui. */
export function markWorldSeen(id: string): void {
  const seen = read<Seen>(KEY);
  if (!seen || seen[id]) return;
  seen[id] = 1;
  write(KEY, seen);
}

/** Pastille sur les boutons qui mènent aux mondes nouveaux (choix du parcours, onglets des mondes Poly). */
export function decorateNewWorlds(root: HTMLElement, ids: readonly string[]): void {
  const fresh = new Set(newWorlds(ids));
  root.querySelectorAll<HTMLElement>('[data-picker="zones"]').forEach((el) => el.classList.toggle('ar-new-dot', fresh.size > 0));
  root.querySelectorAll<HTMLElement>('[data-poly-world]').forEach((el) => el.classList.toggle('ar-new-dot', fresh.has(el.dataset.polyWorld ?? '')));
  ensureStyle();
}

let shownThisSession = false;

/** Montre la carte du premier monde nouveau qui n'a pas déjà eu ses deux chances. */
export function maybeShowNewWorldCard(
  root: HTMLElement,
  ids: readonly string[],
  info: (id: string) => { name: string; hint: string } | null,
  onRide: (id: string) => void,
  fr: boolean,
): void {
  if (shownThisSession) return;
  const carded = read<Record<string, number>>(CARD_KEY) ?? {};
  const id = newWorlds(ids).find((w) => (carded[w] ?? 0) < 2);
  const w = id ? info(id) : null;
  if (!id || !w) return;
  shownThisSession = true;
  ensureStyle();
  const card = document.createElement('aside');
  card.className = 'ar-newworld ab-tile ab-plain is-info';
  card.setAttribute('role', 'status');
  card.innerHTML = `<span class="ab-tag">${fr ? 'Nouveau' : 'New'}</span><b class="ab-name"></b><p class="ab-detail"></p><div class="ar-newworld-act"><button type="button" class="ab-btn" data-later>${fr ? 'Plus tard' : 'Later'}</button><button type="button" class="ab-btn ab-go" data-ride>${fr ? 'Y aller' : 'Ride it'}</button></div>`;
  (card.querySelector('.ab-name') as HTMLElement).textContent = w.name;
  (card.querySelector('.ab-detail') as HTMLElement).textContent = w.hint;
  const close = (answered: boolean) => {
    clearTimeout(timer);
    card.remove();
    // Une réponse vaut les deux chances ; une carte ignorée en garde une pour la visite suivante.
    carded[id] = answered ? 2 : (carded[id] ?? 0) + 1;
    write(CARD_KEY, carded);
  };
  const timer = setTimeout(() => close(false), CARD_MS);
  card.querySelector('[data-later]')?.addEventListener('click', () => close(true));
  card.querySelector('[data-ride]')?.addEventListener('click', () => {
    close(true);
    onRide(id);
  });
  root.appendChild(card);
}

let styled = false;
function ensureStyle(): void {
  if (styled) return;
  styled = true;
  const st = document.createElement('style');
  st.textContent = `
.ar-new-dot { position: relative; }
.ar-new-dot::after { content: ''; position: absolute; top: 8px; right: 10px; width: 11px; height: 11px; border-radius: 50%; background: var(--ar-accent, #ffd23f); box-shadow: 0 0 0 3px rgba(0,0,0,.35); }
.ar-newworld { position: fixed; left: clamp(12px, 2vw, 28px); bottom: clamp(12px, 2vw, 28px); z-index: 60; width: min(420px, calc(100vw - 24px)); padding: 18px 20px; border-radius: 20px; border: 2px solid rgba(96,165,250,.6); background: rgba(14,20,30,.94); color: var(--ar-fg, #f5f7fa); animation: ar-nw-in .35s ease-out; }
.ar-newworld .ab-detail { margin: 6px 0 14px; }
.ar-newworld-act { display: flex; justify-content: flex-end; gap: 10px; }
@keyframes ar-nw-in { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .ar-newworld { animation: none; } }`;
  document.head.appendChild(st);
}
