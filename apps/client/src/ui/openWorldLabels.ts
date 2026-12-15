/** Libellés et petites fonctions pures du monde ouvert (menu), sans accès au DOM : testables telles quelles. */
import { tx } from '../i18n/index.ts';
import type { WorldCatalogue } from '@allezrobert/shared';

/** Zone du catalogue qui contient l'itinéraire public. */
export function zoneOfRoute(zones: WorldCatalogue['zones'], routeId: string): WorldCatalogue['zones'][number] | undefined {
  return zones.find((z) => z.routes.some((r) => r.id === routeId));
}

/** « 1 coureur en ligne », « 12 coureurs en ligne », « Personne pour l'instant ». */
export function ridersLabel(n: number, fr: boolean): string {
  if (n <= 0) return fr ? 'Personne pour l’instant : sois le premier' : tx('Nobody yet: be the first');
  return fr ? `${n} coureur${n > 1 ? 's' : ''} en ligne` : tx`${n} rider${n > 1 ? 's' : ''} online`;
}

/** « Léa roule ici », « Léa et Paul roulent ici », « Léa, Paul et 2 autres roulent ici ». */
/** Amis qui viennent de lancer leur session dans la zone (jeu en chargement) : « Léa arrive ». */
export function arrivingLabel(names: string[], fr: boolean): string {
  if (!names.length) return '';
  const [a = '', b = ''] = names;
  if (names.length === 1) return fr ? `${a} arrive` : tx`${a} is joining`;
  if (names.length === 2) return fr ? `${a} et ${b} arrivent` : tx`${a} and ${b} are joining`;
  const rest = names.length - 2;
  return fr ? `${a}, ${b} et ${rest} autre${rest > 1 ? 's' : ''} arrivent` : tx`${a}, ${b} and ${rest} other${rest > 1 ? 's' : ''} are joining`;
}

export function friendsLabel(names: string[], fr: boolean): string {
  if (!names.length) return '';
  const [a = '', b = ''] = names;
  if (names.length === 1) return fr ? `${a} roule ici` : tx`${a} is riding here`;
  if (names.length === 2) return fr ? `${a} et ${b} roulent ici` : tx`${a} and ${b} are riding here`;
  const rest = names.length - 2;
  return fr ? `${a}, ${b} et ${rest} autre${rest > 1 ? 's' : ''} roulent ici` : tx`${a}, ${b} and ${rest} other${rest > 1 ? 's' : ''} are riding here`;
}
