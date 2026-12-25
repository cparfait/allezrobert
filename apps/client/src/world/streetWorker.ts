/// <reference lib="webworker" />
import type { StreetInput } from './streetSurface.ts';
import { streetMeshes, type CellMesh } from './streetMesh.ts';

/** Web Worker des rues fusionnées (voir streetSurface.ts et streetMesh.ts) : quelques secondes par km² de ville dense, hors du fil principal. */

export interface StreetJob {
  seq: number;
  input: StreetInput;
}

export interface StreetReply {
  seq: number;
  cells?: Array<[string, CellMesh]>;
  error?: string;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (e: MessageEvent<StreetJob>) => {
  const { seq, input } = e.data;
  try {
    scope.postMessage({ seq, cells: [...streetMeshes(input)] } satisfies StreetReply);
  } catch (err) {
    scope.postMessage({ seq, error: String((err as Error)?.message ?? err) } satisfies StreetReply);
  }
};
