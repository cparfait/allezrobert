/**
 * Lien direct pour rejoindre une sortie en groupe (idée Tour du Pain) : `/?sortie=CODE`. Le code est mis de côté au
 * lancement (il survit à une connexion), le menu ouvre alors la sortie en groupe avec le code déjà rempli.
 */
const KEY = 'ar.rideLink';
const VALID = /^[A-Za-z0-9-]{3,32}$/;

/** Code trouvé dans une adresse (`?sortie=…`), ou null. */
export function rideCodeFromSearch(search: string): string | null {
  const code = new URLSearchParams(search).get('sortie')?.trim() ?? '';
  return VALID.test(code) ? code : null;
}

/** Au lancement : code de l'adresse mis de côté, et retiré de la barre d'adresse. */
export function captureRideLink(): void {
  try {
    const code = rideCodeFromSearch(location.search);
    if (!code) return;
    sessionStorage.setItem(KEY, code);
    const url = new URL(location.href);
    url.searchParams.delete('sortie');
    history.replaceState(history.state, '', url);
  } catch {
    // Stockage indisponible : le lien sera simplement ignoré.
  }
}

export function pendingRideCode(): string | null {
  try {
    const v = sessionStorage.getItem(KEY);
    return v && VALID.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function clearRideCode(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // rien
  }
}

/** Lien à envoyer aux amis pour rejoindre la sortie. */
export function rideShareUrl(code: string, base = `${location.origin}${location.pathname}`): string {
  return `${base}?sortie=${encodeURIComponent(code)}`;
}
