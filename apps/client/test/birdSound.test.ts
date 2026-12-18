import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BIRDS, nextClip } from '../src/audio/birdSound.ts';
import CLIPS from '../src/data/birdClips.json';

describe('oiseaux enregistrés', () => {
  it('a un fichier et des passages qui ne se chevauchent pas pour chaque oiseau', () => {
    for (const b of BIRDS) {
      expect(existsSync(new URL(`../public/audio/birds/${b}.ogg`, import.meta.url)), b).toBe(true);
      const clips = CLIPS[b] as number[][];
      expect(clips.length).toBeGreaterThan(1);
      clips.forEach(([from, dur], i) => {
        expect(dur).toBeGreaterThan(0.5);
        if (i) expect(from).toBeGreaterThan(clips[i - 1]![0]! + clips[i - 1]![1]!);
      });
    }
  });
  it('ne rejoue jamais deux fois de suite le même passage', () => {
    let last: number | undefined;
    for (let i = 0; i < 200; i++) {
      const k = nextClip(3, last);
      expect(k).not.toBe(last);
      expect(k).toBeGreaterThanOrEqual(0);
      expect(k).toBeLessThan(3);
      last = k;
    }
  });
});
