import { describe, expect, it } from 'vitest';
import { rideCodeFromSearch, rideShareUrl } from '../src/ui/rideLink.ts';

describe('lien de sortie (idée Tour du Pain)', () => {
  it('lit un code valide, refuse le reste', () => {
    expect(rideCodeFromSearch('?sortie=AB12-cd')).toBe('AB12-cd');
    expect(rideCodeFromSearch('?sortie=<script>')).toBeNull();
    expect(rideCodeFromSearch('?ami=k7qm')).toBeNull();
  });
  it('fabrique le lien', () => {
    expect(rideShareUrl('AB12', 'https://exemple.fr/')).toBe('https://exemple.fr/?sortie=AB12');
  });
});
