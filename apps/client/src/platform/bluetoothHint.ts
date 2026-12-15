/**
 * Message quand le navigateur n'a pas le Bluetooth (idée Tour du Pain) : sur iPhone et iPad, Safari et Chrome n'y ont
 * pas accès, mais l'appli gratuite Bluefy (navigateur avec Web Bluetooth) le permet ; sur Mac, Safari non plus.
 */
import { getLang, t, tx } from '../i18n/index.ts';

export type BluetoothPlatform = 'ios' | 'macSafari' | 'other';

/** Plateforme d'après le navigateur (iPadOS se présente comme un Mac tactile). */
export function bluetoothPlatform(nav: { userAgent: string; maxTouchPoints?: number; bluetooth?: unknown } = navigator as Navigator & { bluetooth?: unknown }): BluetoothPlatform {
  // Bluefy et les navigateurs Chromium ont le Bluetooth : rien de particulier à conseiller.
  if (nav.bluetooth) return 'other';
  const ua = nav.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1)) return 'ios';
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) return 'macSafari';
  return 'other';
}

/** Conseil à afficher quand Web Bluetooth manque. */
export function noBluetoothHint(p: BluetoothPlatform = bluetoothPlatform()): string {
  const fr = getLang() === 'fr';
  if (p === 'ios')
    return fr
      ? 'Sur iPhone et iPad, Safari et Chrome n’ont pas accès au Bluetooth. Ouvre Allez Robert dans l’appli gratuite Bluefy (App Store) pour connecter ton home trainer.'
      : tx('On iPhone and iPad, Safari and Chrome have no Bluetooth access. Open Allez Robert in the free Bluefy app (App Store) to connect your trainer.');
  if (p === 'macSafari')
    return fr ? 'Safari n’a pas accès au Bluetooth : utilise Chrome ou Edge, ou l’application Mac.' : tx('Safari has no Bluetooth access: use Chrome or Edge, or the Mac app.');
  return t('noWebBluetooth');
}
