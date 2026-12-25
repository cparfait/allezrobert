import type { StreetInput } from './streetSurface.ts';
import type { CellMesh } from './streetMesh.ts';
import type { StreetJob, StreetReply } from './streetWorker.ts';

/**
 * Une tuile à la fois est envoyée au Web Worker des rues (streetWorker.ts) ; les autres attendent ici, la plus proche
 * du coureur d'abord, et une tuile déchargée entre-temps n'est jamais calculée. Sans Worker, rien n'est calculé : les
 * rues gardent leurs rubans simples.
 */
interface Wait {
  input: StreetInput;
  priority: () => number;
  alive: () => boolean;
  done: (cells: Map<string, CellMesh>) => void;
}

const waiting: Wait[] = [];
let worker: Worker | null | undefined;
let current: Wait | null = null;
let seq = 0;

function open(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  if (typeof Worker === 'undefined') return null;
  try {
    const w = new Worker(new URL('./streetWorker.ts', import.meta.url), { type: 'module', name: 'rues' });
    w.onmessage = (e: MessageEvent<StreetReply>) => {
      if (e.data.seq !== seq) return;
      const job = current;
      current = null;
      if (e.data.error) console.warn('Rues fusionnées : tuile laissée en rubans simples', e.data.error);
      else if (job?.alive() && e.data.cells) job.done(new Map(e.data.cells));
      next();
    };
    w.onerror = (e) => {
      console.warn('Rues fusionnées indisponibles (Worker)', e.message);
      w.terminate();
      worker = null;
      current = null;
      waiting.length = 0;
    };
    worker = w;
  } catch (err) {
    console.warn('Rues fusionnées indisponibles (Worker)', err);
  }
  return worker;
}

function next(): void {
  if (current || !worker) return;
  for (let i = waiting.length - 1; i >= 0; i--) if (!(waiting[i] as Wait).alive()) waiting.splice(i, 1);
  let best = -1;
  let p = Infinity;
  waiting.forEach((w, i) => {
    const q = w.priority();
    if (best < 0 || q < p) {
      p = q;
      best = i;
    }
  });
  if (best < 0) return;
  current = waiting.splice(best, 1)[0] as Wait;
  worker.postMessage({ seq: ++seq, input: current.input } satisfies StreetJob);
}

export function requestStreets(w: Wait): void {
  if (!open()) return;
  waiting.push(w);
  next();
}
