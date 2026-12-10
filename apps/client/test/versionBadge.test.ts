import { describe, expect, it } from 'vitest';
import { isNewerBuild } from '../src/ui/versionBadge.ts';

describe('avis de nouvelle version', () => {
  const local = { version: '0.1.64', build: '2026-12-05T10:00:00.000Z' };
  it('autre construction ou autre numéro : nouvelle version', () => {
    expect(isNewerBuild({ version: '0.1.65', build: 'x' }, local)).toBe(true);
    expect(isNewerBuild({ version: '0.1.64', build: '2026-12-06T10:00:00.000Z' }, local)).toBe(true);
  });
  it('même construction, réponse vide ou jeu de développement : rien', () => {
    expect(isNewerBuild({ version: '0.1.64', build: local.build }, local)).toBe(false);
    expect(isNewerBuild(null, local)).toBe(false);
    expect(isNewerBuild({ version: '9.9.9', build: 'x' }, { version: 'dev', build: 'dev' })).toBe(false);
  });
});
