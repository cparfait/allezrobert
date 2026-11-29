import { beforeEach, describe, expect, it } from 'vitest';
import { markWorldSeen, newWorlds } from '../src/ui/newWorldCard.ts';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
});

describe('nouveau monde', () => {
  it('première visite : rien de nouveau, tout est noté', () => {
    expect(newWorlds(['a', 'b'])).toEqual([]);
    expect(newWorlds(['a', 'b'])).toEqual([]);
  });
  it('un monde ajouté ensuite est nouveau jusqu’à son ouverture', () => {
    newWorlds(['a', 'b']);
    expect(newWorlds(['a', 'b', 'c'])).toEqual(['c']);
    markWorldSeen('c');
    expect(newWorlds(['a', 'b', 'c'])).toEqual([]);
  });
});
