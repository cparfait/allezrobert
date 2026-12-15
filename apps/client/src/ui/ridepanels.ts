import { stravaCompatibleHtml } from './stravaLink.ts';
import { phoneIcon } from './companionQr.ts';
import { PAIR_WEATHERS, worldToWgs84, type ActivityRecord, type PairWeather, type RideKind } from '@allezrobert/shared';
import { t, getLang, tx } from '../i18n/index.ts';
import type { SummaryVideoPanel } from './summaryvideo.ts';
import { apiBase, fetchMe } from './account.ts';
import { renderRideExports, uploadRideFit } from './rideExports.ts';
import type { AccountState } from './rideOutcome.ts';
import { renderRideInvite } from './friends.ts';
import type { RideSession } from '../game/ride.ts';
import { renderMusicControls, renderSoundSettings } from './soundSettings.ts';
import type { QualityLevel } from '../engine/quality.ts';
import { saveExport } from '../platform/desktop.ts';
import { exportSaved } from './desktopUi.ts';
import { activityTitle } from '../game/virtualRide.ts';
import { ICONS } from './startCheck.ts';
import './blocks.css';

export { rideToFit, rideActivity } from '../game/rideFit.ts';

/** Trace GPX 1.1 de la sortie (positions, altitude, temps ; puissance, FC et cadence en extensions). */
export function rideToGpx(ride: RideSession, opts: { name: string; originL93?: { x: number; y: number } }): Uint8Array {
  const pts = ride.records
    .map((r) => {
      const rec = r as ActivityRecord & { x?: number; z?: number };
      if (!opts.originL93 || rec.x === undefined || rec.z === undefined) return '';
      const g = worldToWgs84(rec.x, rec.z, opts.originL93);
      const ext = [
        rec.watts !== undefined ? `<power>${Math.round(rec.watts)}</power>` : '',
        rec.hr !== undefined || rec.cadence !== undefined
          ? `<gpxtpx:TrackPointExtension>${rec.hr !== undefined ? `<gpxtpx:hr>${Math.round(rec.hr)}</gpxtpx:hr>` : ''}${rec.cadence !== undefined ? `<gpxtpx:cad>${Math.round(rec.cadence)}</gpxtpx:cad>` : ''}</gpxtpx:TrackPointExtension>`
          : '',
      ].join('');
      return `<trkpt lat="${g.lat.toFixed(7)}" lon="${g.lon.toFixed(7)}"><ele>${rec.altitudeM.toFixed(1)}</ele><time>${new Date(rec.t).toISOString()}</time>${ext ? `<extensions>${ext}</extensions>` : ''}</trkpt>`;
    })
    .filter(Boolean)
    .join('\n');
  const name = activityTitle(opts.name, opts.originL93).replace(/[<&>]/g, '');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Allez Robert !" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
<metadata><name>${name}</name><desc>Sortie virtuelle, Allez Robert !</desc><time>${new Date(ride.startT).toISOString()}</time></metadata>
<trk><name>${name}</name><type>VirtualRide</type><trkseg>
${pts}
</trkseg></trk>
</gpx>
`;
  return new TextEncoder().encode(xml);
}

/**
 * Fichier exporté : téléchargé dans un navigateur ; dans l'application Windows, enregistré directement
 * (sorties FIT/GPX dans Documents\Allez Robert\Sorties, images dans Images\Allez Robert) et montré.
 */
export function download(bytes: Uint8Array, filename: string, mime = 'application/octet-stream'): void {
  const kind = /\.(png|jpe?g)$/i.test(filename) ? 'screenshot' : 'ride';
  saveExport(kind, filename, bytes, mime)
    .then((path) => path && exportSaved(path))
    .catch((err) => alert(`${getLang() === 'fr' ? 'Enregistrement impossible' : tx('Could not save')} : ${String(err)}`));
}

export interface PauseCallbacks {
  onResume(): void;
  onFinish(): void;
  /** Libellé du bouton de fin (ex. « Abandonner la course »). */
  finishLabel?: string;
  /** Sortie de groupe en cours : la pause propose d'y inviter des amis. */
  roomId?: string;
  /** Affiche le QR code de l'appli compagnon. */
  onCompanion?(): void;
  /** Capteurs : ouvre leur écran (associer, reconnecter) sans quitter la sortie ; `summary` dit leur état du moment. */
  sensors?: { onOpen(): void; summary: { tone: 'ok' | 'info' | 'bad'; text: string } };
  /** Graphismes : préréglage (appliqué à la prochaine sortie) et effets d'image (tout de suite). */
  graphics?: PauseGraphics;
  weather?: {
    hour: number;
    preset: PairWeather;
    onHour?(hour: number): void;
    onPreset?(preset: PairWeather): void;
  };
  /** Panneaux affichés en sortie : blocs masqués (HUD_BLOCKS) et bascule, appliquée tout de suite. */
  display?: { hidden: readonly string[]; onToggle(ids: string[], shown: boolean): void; ghost?: { shown: boolean; onToggle(shown: boolean): void } };
  /** Overlay par-dessus une vidéo (src/overlay) : ouvert ou non, et la bascule. */
  overlay?: { open: boolean; onToggle(): void };
}

function renderPauseWeather(box: HTMLElement, weather: NonNullable<PauseCallbacks['weather']>, fr: boolean): void {
  const mins = Math.floor(weather.hour * 60) % (24 * 60);
  const time = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  const labels = fr ? { sun: 'Soleil', cloudy: 'Couvert', rain: 'Pluie', fog: 'Brouillard' }
    : { sun: tx('Sunny'), cloudy: tx('Cloudy'), rain: tx('Rain'), fog: tx('Fog') };
  box.innerHTML = `<h3 class="ab-section">${fr ? 'Heure et météo' : tx('Time and weather')}</h3>`;
  if (!weather.onHour || !weather.onPreset) {
    box.insertAdjacentHTML('beforeend', `<p class="pz-help">${time} · ${labels[weather.preset]} · ${fr ? 'Conditions partagées par la salle.' : tx('Conditions shared by the room.')}</p>`);
    return;
  }
  // Curseur à la souris sur toute la journée : 00:00 → 23:59, par pas de 1 minute.
  const slider = Math.min(1439 / 60, Math.max(0, weather.hour));
  box.insertAdjacentHTML('beforeend', `
    <div class="mm-opt mm-opt-first"><label class="mm-opt-l" for="p-weather-hour"><b>${fr ? 'Heure dans le jeu' : tx('In-game time')} <span id="p-weather-hourv">${time}</span></b></label>
      <input id="p-weather-hour" type="range" min="0" max="23.9833333333" step="0.0166666667" value="${slider}"></div>
    <div class="pz-seg" role="group" aria-label="${fr ? 'Météo' : tx('Weather')}">${PAIR_WEATHERS.map(preset =>
      `<button type="button" class="${preset === weather.preset ? 'on' : ''}" aria-pressed="${preset === weather.preset}" data-weather="${preset}">${labels[preset]}</button>`
    ).join('')}</div>`);
  const hour = box.querySelector<HTMLInputElement>('#p-weather-hour')!;
  const hourv = box.querySelector<HTMLElement>('#p-weather-hourv')!;
  hour.addEventListener('input', () => {
    const value = hour.valueAsNumber;
    if (!Number.isFinite(value)) return;
    const m = Math.floor(value * 60) % (24 * 60);
    hourv.textContent = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    weather.onHour?.(value);
  });
  const buttons = box.querySelectorAll<HTMLButtonElement>('[data-weather]');
  buttons.forEach((button, i) => button.addEventListener('click', () => {
    const preset = PAIR_WEATHERS[i];
    if (!preset) return;
    weather.onPreset?.(preset);
    for (const other of buttons) {
      other.classList.toggle('on', other === button);
      other.setAttribute('aria-pressed', String(other === button));
    }
  }));
}

/** Panneaux de la sortie proposés dans la pause, avec les blocs du HUD qu'ils regroupent. */
const PAUSE_PANELS: ReadonlyArray<[ids: string[], fr: string, en: string]> = [
  [['draft', 'wind', 'alt', 'lap'], 'Aspiration, vent, altitude', 'Draft, wind, altitude'],
  [['group'], 'Radar du groupe', 'Group radar'],
  [['riders'], 'Coureurs à proximité', 'Nearby riders'],
  [['map'], 'Mini-carte', 'Mini-map'],
  [['profile'], 'Profil du parcours', 'Route profile'],
];

export interface PauseGraphics {
  /** Préréglage enregistré pour les prochaines sorties. */
  level: QualityLevel;
  /** Préréglage de la sortie en cours. */
  current: QualityLevel;
  onLevel(level: QualityLevel): void;
  effects: { ao: boolean; bloom: boolean; taa: boolean };
  onEffect(key: 'ao' | 'bloom' | 'taa'): void;
}

/** Bloc « Graphismes » de la pause, redessiné à chaque changement. */
function renderGraphics(box: HTMLElement | null, g: PauseGraphics): void {
  if (!box) return;
  const fr = getLang() === 'fr';
  const levels: Array<[QualityLevel, string]> = [
    ['low', t('low')],
    ['medium', t('medium')],
    ['high', t('high')],
    ['ultra', t('ultra')],
  ];
  const fx: Array<['ao' | 'bloom' | 'taa', string]> = [
    ['ao', fr ? 'Ombrage des recoins' : tx('Ambient occlusion')],
    ['bloom', fr ? 'Halo lumineux' : tx('Bloom')],
    ['taa', fr ? 'Lissage' : tx('Anti-aliasing')],
  ];
  const later = g.level !== g.current;
  box.innerHTML = `<h3 class="ab-section">${fr ? 'Image' : tx('Image')}</h3>
    <div class="mm-opt mm-opt-first mm-opt-col"><div class="mm-opt-l"><b>${fr ? 'Qualité' : tx('Quality')}</b><small>${later ? (fr ? 'Appliquée à la prochaine sortie.' : tx('Applies from the next ride.')) : fr ? 'Un changement s’applique à la prochaine sortie.' : tx('A change applies from the next ride.')}</small></div>
      <div class="pz-seg" role="group">${levels.map(([l, name]) => `<button type="button" class="${l === g.level ? 'on' : ''}" aria-pressed="${l === g.level}" data-q="${l}">${name}</button>`).join('')}</div></div>
    <div class="mm-opt mm-opt-col"><div class="mm-opt-l"><b>${fr ? 'Effets d’image' : tx('Image effects')}</b><small>${fr ? 'Appliqués tout de suite ; les couper rend le jeu plus fluide.' : tx('Applied at once; turning them off makes the game smoother.')}</small></div>
      <div class="pz-seg" role="group">${fx.map(([k, name]) => `<button type="button" class="${g.effects[k] ? 'on' : ''}" aria-pressed="${g.effects[k]}" data-fx="${k}">${name}</button>`).join('')}</div></div>`;
  box.querySelectorAll<HTMLElement>('[data-q]').forEach((b) =>
    b.addEventListener('click', () => {
      g.level = b.dataset.q as QualityLevel;
      g.onLevel(g.level);
      renderGraphics(box, g);
    }),
  );
  box.querySelectorAll<HTMLElement>('[data-fx]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = b.dataset.fx as 'ao' | 'bloom' | 'taa';
      g.effects[k] = !g.effects[k];
      g.onEffect(k);
      renderGraphics(box, g);
    }),
  );
}

/** Raccourcis clavier de la sortie, une touche par ligne (menu pause). */
function shortcutsHtml(): string {
  const fr = getLang() === 'fr';
  const keys: [string[], string, string][] = [
    [['↑', '↓'], 'Vitesses', 'Gears'],
    [['←', '→'], 'Direction aux carrefours', 'Steer at junctions'],
    [['C'], 'Caméra', 'Camera'],
    [['X'], 'Regarder derrière (maintenu)', 'Look back (hold)'],
    [['U'], 'Demi-tour', 'U-turn'],
    [['P'], 'Photo', 'Photo'],
    [['H'], 'Afficher / masquer l’interface', 'Show / hide interface'],
    [['B'], 'Musique', 'Music'],
    [['N'], 'Morceau suivant', 'Next track'],
    [['M'], 'Couper le son', 'Mute sound'],
    [['O'], 'Overlay par-dessus une vidéo', 'Overlay on top of a video'],
    [['J'], 'Séance : passer le bloc', 'Workout: skip block'],
    [['Q'], 'Code de l’appli compagnon', 'Companion app code'],
    [['R'], 'Équipiers : « Ralentissez ! »', 'Teammates: “Ease up!”'],
    [['K'], 'Équipiers : « Attendez-moi »', 'Teammates: “Wait for me”'],
    [['A'], 'Équipiers : « Attaque ! » (le plus frais part)', 'Teammates: “Attack!” (the freshest goes)'],
    [['E'], 'Équipiers : « Roule pour moi » (il roule devant toi)', 'Teammates: “Pull for me” (rides in front of you)'],
    [[fr ? 'Espace' : tx('Space'), fr ? 'Échap' : tx('Esc')], 'Pause / reprendre', 'Pause / resume'],
  ];
  return `<div class="pause-keys">${keys.map(([k, f, e]) => `<span>${k.map((x) => `<kbd>${x}</kbd>`).join(' ')}</span><span>${fr ? f : tx(e)}</span>`).join('')}</div>`;
}

export function showPause(root: HTMLElement, cb: PauseCallbacks): void {
  const fr = getLang() === 'fr';
  // Trois gros blocs d'action en tête (une seule action jaune : reprendre), puis les réglages, un par ligne.
  const ico = (path: string): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const keys = fr ? '<kbd>Espace</kbd> ou <kbd>Échap</kbd>' : tx('<kbd>Space</kbd> or <kbd>Esc</kbd>');
  root.innerHTML = `<div class="pause-overlay"><div class="pause-card pz">
    <header class="pz-head"><h2 class="ab-title">${t('pause')}</h2><p class="ab-sub">${fr ? 'Le chrono et la distance attendent ton retour.' : tx('Time and distance wait for you.')}</p></header>
    <div class="ab-grid ${['ab-grid-2', '', 'ab-grid-4'][(cb.onCompanion ? 1 : 0) + (cb.sensors ? 1 : 0)]} pz-actions">
      <button type="button" class="ab-tile pz-act pz-go" id="p-resume"><span class="ab-ico">${ico('<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>')}</span><span class="ab-name">${t('resume')}</span><span class="ab-detail">${keys}</span></button>
      <button type="button" class="ab-tile pz-act pz-quit" id="p-finish"><span class="ab-ico">${ico('<path d="M6 21V4"/><path d="M6 4h11l-2.2 4L17 12H6"/>')}</span><span class="ab-name">${cb.finishLabel ?? t('finish')}</span><span class="ab-detail">${fr ? 'Arrête la sortie et affiche le bilan.' : tx('Ends the ride and shows the summary.')}</span></button>
      ${cb.sensors ? `<button type="button" class="ab-tile pz-act is-${cb.sensors.summary.tone}" id="p-sensors"><span class="ab-ico">${ICONS.trainer}</span><span class="ab-name">${fr ? 'Capteurs' : tx('Sensors')}</span><span class="ab-detail">${cb.sensors.summary.text}</span></button>` : ''}
      ${cb.onCompanion ? `<button type="button" class="ab-tile pz-act" id="p-companion"><span class="ab-ico">${phoneIcon(46)}</span><span class="ab-name">${fr ? 'Appli compagnon' : tx('Companion app')}</span><span class="ab-detail">${fr ? 'Affiche le code à scanner avec le téléphone.' : tx('Shows the code to scan with your phone.')}</span></button>` : ''}
    </div>
    <div id="p-friends"></div>
    <div class="pz-grid">
      <div class="pz-col">
        ${cb.weather ? '<section class="pz-sec" id="p-weather"></section>' : ''}
        ${cb.graphics ? '<section class="pz-sec" id="p-graphics"></section>' : ''}
        ${cb.display ? `<section class="pz-sec" id="p-display"><h3 class="ab-section">${fr ? 'Affichage' : tx('Display')}</h3><p class="pz-help">${fr ? 'Panneaux montrés pendant la sortie (H masque tout).' : tx('Panels shown while riding (H hides everything).')}</p><div class="pz-toggles">${PAUSE_PANELS.map(([ids, f, e], i) => `<label class="pz-toggle"><input type="checkbox" data-panel="${i}" ${ids.some((id) => !cb.display!.hidden.includes(id)) ? 'checked' : ''}/> <span>${fr ? f : tx(e)}</span></label>`).join('')}${cb.display.ghost ? `<label class="pz-toggle"><input type="checkbox" id="p-ghost" ${cb.display.ghost.shown ? 'checked' : ''}/> <span>${fr ? 'Fantôme (G)' : tx('Ghost (G)')}</span></label>` : ''}</div>${cb.overlay ? `<p class="pz-help">${fr ? 'Petite fenêtre toujours devant, pour rouler en regardant une vidéo ou une série.' : tx('Small always-on-top window, to ride while watching a video.')}</p><button type="button" class="ab-btn" id="p-overlay">${cb.overlay.open ? (fr ? 'Fermer l’overlay (O)' : tx('Close the overlay (O)')) : fr ? 'Afficher par-dessus une vidéo (O)' : tx('Show on top of a video (O)')}</button>` : ''}</section>` : ''}
        <section class="pz-sec"><h3 class="ab-section">${fr ? 'Roue libre et sortie audio' : tx('Freewheel and audio output')}</h3><div id="p-sound-more"></div></section>
      </div>
      <section class="pz-sec pz-sound"><h3 class="ab-section">${fr ? 'Son' : tx('Sound')}</h3><div id="p-music"></div><div id="p-sound"></div></section>
    </div>
    <details class="pz-sec pz-keys"><summary>${fr ? 'Raccourcis clavier' : tx('Keyboard shortcuts')}</summary>${shortcutsHtml()}</details>
  </div></div>`;
  if (cb.graphics) renderGraphics(root.querySelector('#p-graphics'), cb.graphics);
  if (cb.weather) renderPauseWeather(root.querySelector('#p-weather')!, cb.weather, fr);
  renderMusicControls(root.querySelector('#p-music'));
  renderSoundSettings(root.querySelector('#p-sound'));
  // Choix rares (roue libre, micro, sortie audio) : déplacés tels quels dans la colonne de gauche, écouteurs compris.
  const more = root.querySelector<HTMLElement>('#p-sound-more');
  const sound = root.querySelector<HTMLElement>('#p-sound');
  if (more && sound) {
    const freewheel = sound.querySelector('#snd-freewheel')?.closest('label');
    if (freewheel) more.appendChild(freewheel);
    const devices = sound.querySelector('.snd-devices');
    if (devices) more.appendChild(devices);
  }
  const overlayBtn = root.querySelector<HTMLElement>('#p-overlay');
  if (overlayBtn) overlayBtn.onclick = () => cb.overlay?.onToggle();
  const ghostBox = root.querySelector<HTMLInputElement>('#p-ghost');
  if (ghostBox) ghostBox.onchange = () => cb.display?.ghost?.onToggle(ghostBox.checked);
  root.querySelectorAll<HTMLInputElement>('#p-display [data-panel]').forEach((box) => {
    box.onchange = () => {
      const panel = PAUSE_PANELS[Number(box.dataset.panel)];
      if (panel) cb.display?.onToggle(panel[0], box.checked);
    };
  });
  (root.querySelector('#p-resume') as HTMLElement).onclick = cb.onResume;
  // « Terminer » en deux temps : le premier appui demande confirmation (4 s), le second termine. Évite d'arrêter
  // une longue sortie par un appui de trop sur la manette ou le cintre.
  const finishBtn = root.querySelector('#p-finish') as HTMLElement;
  let armed: ReturnType<typeof setTimeout> | null = null;
  finishBtn.onclick = () => {
    if (armed) {
      clearTimeout(armed);
      armed = null;
      cb.onFinish();
      return;
    }
    const name = finishBtn.querySelector('.ab-name');
    const detail = finishBtn.querySelector('.ab-detail');
    const before = [name?.textContent ?? '', detail?.textContent ?? ''] as const;
    if (name) name.textContent = fr ? 'Confirmer ?' : tx('Confirm?');
    if (detail) detail.textContent = fr ? 'Appuie encore pour terminer la sortie.' : tx('Press again to end the ride.');
    finishBtn.classList.add('pz-armed');
    armed = setTimeout(() => {
      armed = null;
      if (name) name.textContent = before[0];
      if (detail) detail.textContent = before[1];
      finishBtn.classList.remove('pz-armed');
    }, 4000);
  };
  const sensorsBtn = root.querySelector<HTMLElement>('#p-sensors');
  if (sensorsBtn && cb.sensors) sensorsBtn.onclick = cb.sensors.onOpen;
  const cmp = root.querySelector<HTMLElement>('#p-companion');
  if (cmp && cb.onCompanion) cmp.onclick = cb.onCompanion;
  if (cb.roomId) void renderRideInvite(root.querySelector('#p-friends') as HTMLElement, cb.roomId);
}

/**
 * Compte connecté : enregistrement de la sortie sur le serveur (XP, segments), envoi
 * automatique vers Strava (sauf option « Garmin ») et intervals.icu s'ils sont reliés.
 */
/** Lien avec l'historique : la sortie envoyée remplace celle déjà synchronisée (même identifiant). */
export interface UploadMeta {
  clientRideId: string;
  kind: RideKind;
  workoutId?: string | null;
  workoutName?: string | null;
  ftp: number;
  /** FIT bien enregistré sur le compte. */
  onSaved?: () => void;
  /** État de l'envoi sur le compte, pour le bloc « Compte » du bilan. */
  onAccount?: (state: AccountState) => void;
}

export async function onlinePanel(box: HTMLElement, ride: RideSession, fit: () => Uint8Array, video?: SummaryVideoPanel, meta?: UploadMeta): Promise<void> {
  const fr = getLang() === 'fr';
  const me = await fetchMe();
  video?.setLoggedIn(!!me);
  meta?.onAccount?.(me ? 'to_send' : 'signed_out');
  if (!me) {
    box.innerHTML = `<p class="meta" style="color:var(--ar-muted);font-size:13px">${fr ? 'Connecte-toi pour enregistrer la sortie sur ton compte et l’envoyer vers Strava / intervals.icu.' : tx('Sign in to save the ride and send it to Strava / intervals.icu.')}</p>`;
    return;
  }
  const api = (p: string, init?: RequestInit) => fetch(`${apiBase()}${p}`, { credentials: 'include', ...init });
  const integ = (await api('/integrations').then((r) => (r.ok ? r.json() : null)).catch(() => null)) as null | {
    strava: { available: boolean; connected: boolean; athleteName: string | null };
    intervals: { connected: boolean };
  };
  const st = JSON.parse(localStorage.getItem('ar.settings') ?? '{}') as { skipStrava?: boolean };
  box.innerHTML = `<h4 class="sum-sub">${fr ? 'Compte et services' : tx('Account and services')}</h4><div class="device-list">
    <div class="device"><div><b>${fr ? 'Mon compte' : tx('My account')}</b><div class="meta" id="o-save-msg">${fr ? 'Enregistre la sortie, l’XP et les segments' : tx('Saves the ride, XP and segments')}</div></div><button class="btn small primary" id="o-save">${fr ? 'Enregistrer' : tx('Save')}</button></div>
    <div class="device"><div><b>Strava</b> ${stravaCompatibleHtml()}<div class="meta">${!integ?.strava.available ? (fr ? 'non configuré sur le serveur' : tx('not configured on the server')) : integ.strava.connected ? `${fr ? 'relié' : tx('linked')}${integ.strava.athleteName ? ` · ${integ.strava.athleteName}` : ''}${st.skipStrava ? (fr ? ' · envoi désactivé (Garmin)' : tx(' · upload off (Garmin)')) : ''}` : fr ? 'non relié' : tx('not linked')}</div></div>
      ${integ?.strava.available && !integ.strava.connected ? `<button class="btn small" id="o-strava">${fr ? 'Relier' : tx('Link account')}</button>` : ''}</div>
    <div class="device"><div><b>intervals.icu</b><div class="meta">${integ?.intervals.connected ? (fr ? 'relié' : tx('linked')) : fr ? 'clé API (Réglages → Developer settings)' : tx('API key (Settings → Developer settings)')}</div></div>
      ${integ?.intervals.connected ? '' : `<form id="o-int" class="row"><input id="o-intkey" type="password" placeholder="${fr ? 'clé API' : tx('API key')}" class="btn small" style="width:160px;text-align:left"/><button class="btn small" type="submit">${fr ? 'Relier' : tx('Link')}</button></form>`}</div>
  </div><div class="rx" id="o-exports"></div>`;
  box.querySelector('#o-strava')?.addEventListener('click', () => (location.href = `${apiBase()}/integrations/strava/start?redirect=${encodeURIComponent(location.pathname)}`));
  box.querySelector('#o-int')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = (box.querySelector('#o-intkey') as HTMLInputElement).value.trim();
    const r = await api('/integrations/intervals', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ apiKey: key }) }).catch(() => null);
    if (r?.ok) void onlinePanel(box, ride, fit, video, meta);
    else alert(fr ? 'intervals.icu a refusé cette clé.' : tx('intervals.icu rejected this key.'));
  });
  box.querySelector('#o-save')?.addEventListener('click', async (e) => {
    const b = e.target as HTMLButtonElement;
    b.disabled = true;
    meta?.onAccount?.('sending');
    const sent = await uploadRideFit(fit(), {
      name: activityTitle(ride.route.name),
      routeId: ride.route.id,
      skipStrava: !!st.skipStrava,
      ...(meta ? { clientRideId: meta.clientRideId, kind: meta.kind, ftp: meta.ftp, workoutId: meta.workoutId ?? null, workoutName: meta.workoutName ?? null } : {}),
    });
    const msg = box.querySelector('#o-save-msg') as HTMLElement;
    if (sent) {
      if (sent.activityId) video?.setActivity(sent.activityId);
      meta?.onSaved?.();
      meta?.onAccount?.('sent');
      msg.textContent = sent.duplicate ? (fr ? 'Déjà sur ton compte.' : tx('Already on your account.')) : `${fr ? 'Enregistrée' : tx('Saved')} · +${sent.xpGained} XP · ${fr ? 'niveau' : tx('level')} ${sent.level}`;
      b.textContent = fr ? 'Envoyée' : tx('Sent');
      // Strava et intervals.icu partent en arrière-plan : on montre leur résultat, et un nouvel essai en cas d'échec.
      const exportsBox = box.querySelector<HTMLElement>('#o-exports');
      if (exportsBox && sent.activityId) void renderRideExports(exportsBox, sent.activityId, fr, { settle: true });
    } else {
      meta?.onAccount?.('failed');
      msg.textContent = fr ? 'Envoi impossible pour le moment : réessaie, ou télécharge le FIT.' : tx('Could not send right now: try again, or download the FIT.');
      b.disabled = false;
      b.textContent = fr ? 'Réessayer' : tx('Try again');
    }
  });
}
