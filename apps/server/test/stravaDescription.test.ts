import { describe, expect, it } from 'vitest';
import { UploadService } from '../src/integrations/uploads.ts';

describe('description Strava (idée Tour du Pain)', () => {
  it('lien du jeu en première ligne en production', () => {
    const u = new UploadService({} as never, null, fetch, 'https://allezrobert.example');
    expect(u.stravaDescription().split('\n')[0]).toBe('Allez Robert ! https://allezrobert.example');
  });
  it('pas de lien local', () => {
    expect(new UploadService({} as never, null, fetch, 'http://localhost:5173').stravaDescription()).toBe('Sortie virtuelle, Allez Robert !');
  });
});
