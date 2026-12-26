import { stravaCompatibleHtml } from './stravaLink.ts';
import { PAIR_WEATHERS, worldToWgs84, type ActivityRecord, type PairWeather, type RideKind } from '@allezrobert/shared';
import { t, getLang, tx } from '../i18n/index.ts';
import type { SummaryVideoPanel } from './summaryvideo.ts';
import { apiBase, fetchMe } from './account.ts';
import { renderRideExports, uploadRideFit } from './rideExports.ts';
import type { AccountState } from './rideOutcome.ts';
import { renderRideInvite } from './friends.ts';
import type { RideSession } from '../game/ride.ts';
import type { Season } from '../world/environment.ts';
import { renderMusicControls, renderSoundSettings } from './soundSettings.ts';
import { saveExport } from '../platform/desktop.ts';
import { exportSaved } from './desktopUi.ts';
import { activityTitle } from '../game/virtualRide.ts';
import './settingsPage.css';
import './pauseMenu.css';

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
  /** Où en est la sortie : chrono arrêté, distance et dénivelé, en tête de l'écran. */
  ride?: { elapsedS: number; distanceM: number; climbM: number };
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
  /** Effets d'image, appliqués tout de suite (la qualité, qui attend la prochaine sortie, reste dans les Réglages). */
  effects?: PauseEffects;
  weather?: {
    hour: number;
    preset: PairWeather;
    onHour?(hour: number): void;
    onPreset?(preset: PairWeather): void;
  };
  /** Saison du décor, changée tout de suite et pour cette sortie seulement (propre à chaque joueur, même en salle). */
  season?: { value: Season; onChange(season: Season): void };
  /** Panneaux affichés en sortie : blocs masqués (HUD_BLOCKS) et bascule, appliquée tout de suite. */
  display?: { hidden: readonly string[]; onToggle(ids: string[], shown: boolean): void; ghost?: { shown: boolean; onToggle(shown: boolean): void } };
  /** Tout le son (jeu, voix, musique) : coupé ou non, et la bascule. */
  allSound?: { off(): boolean; toggle(): void };
  /** Overlay par-dessus une vidéo (src/overlay) : ouvert ou non, et la bascule. */
  overlay?: { open: boolean; onToggle(): void };
}

const clock = (hour: number): string => {
  const m = Math.floor(hour * 60) % (24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Une ligne de réglage : son nom (et son aide) à gauche, sa commande à droite. Toutes les pages de la pause en sont faites. */
const row = (name: string, control: string, help = '', cls = ''): string =>
  `<div class="pz-row${cls ? ` ${cls}` : ''}"><div class="pz-l"><b>${name}</b>${help ? `<small>${help}</small>` : ''}</div><div class="pz-c">${control}</div></div>`;

/** Choix en mots, collés l'un à l'autre : un seul est pris. */
const choices = (attr: string, name: string, current: string, list: ReadonlyArray<readonly [id: string, label: string]>): string =>
  `<div class="pz-seg" role="group" aria-label="${name}">${list.map(([id, label]) => `<button type="button" class="${id === current ? 'on' : ''}" aria-pressed="${id === current}" ${attr}="${id}">${label}</button>`).join('')}</div>`;

/** Heure et ciel : réglables, ou lus seulement quand la salle les partage. */
function weatherHtml(weather: NonNullable<PauseCallbacks['weather']>, fr: boolean): string {
  const labels = fr ? { sun: 'Soleil', cloudy: 'Couvert', rain: 'Pluie', fog: 'Brouillard' }
    : { sun: tx('Sunny'), cloudy: tx('Cloudy'), rain: tx('Rain'), fog: tx('Fog') };
  const name = fr ? 'Heure dans le jeu' : tx('In-game time');
  const time = `<output id="p-weather-hourv">${clock(weather.hour)}</output>`;
  const sky = fr ? 'Météo' : tx('Weather');
  if (!weather.onHour || !weather.onPreset) {
    return row(name, time, fr ? 'Conditions partagées par la salle.' : tx('Conditions shared by the room.')) + row(sky, `<output>${labels[weather.preset]}</output>`);
  }
  // Curseur à la souris sur toute la journée : 00:00 → 23:59, par pas de 1 minute.
  return row(name, `<input class="set-sky" id="p-weather-hour" type="range" data-remote-step="15" aria-valuetext="${clock(weather.hour)}" aria-label="${name}" min="0" max="23.9833333333" step="0.0166666667" value="${Math.min(1439 / 60, Math.max(0, weather.hour))}">${time}`)
    + row(sky, choices('data-weather', sky, weather.preset, PAIR_WEATHERS.map((p) => [p, labels[p]] as const)));
}

function seasonHtml(current: Season): string {
  return row(t('season'), choices('data-season', t('season'), current, (['spring', 'summer', 'autumn', 'winter'] as const).map((s) => [s, t(s)] as const)));
}

function bindSeason(root: HTMLElement, season: NonNullable<PauseCallbacks['season']>): void {
  const buttons = root.querySelectorAll<HTMLButtonElement>('[data-season]');
  buttons.forEach((button) => button.addEventListener('click', () => {
    season.onChange(button.dataset.season as Season);
    for (const other of buttons) {
      other.classList.toggle('on', other === button);
      other.setAttribute('aria-pressed', String(other === button));
    }
  }));
}

function bindWeather(root: HTMLElement, weather: NonNullable<PauseCallbacks['weather']>): void {
  const hour = root.querySelector<HTMLInputElement>('#p-weather-hour');
  hour?.addEventListener('input', () => {
    const value = hour.valueAsNumber;
    if (!Number.isFinite(value)) return;
    const out = root.querySelector('#p-weather-hourv');
    if (out) out.textContent = clock(value);
    hour.setAttribute('aria-valuetext', clock(value));
    weather.onHour?.(value);
  });
  const buttons = root.querySelectorAll<HTMLButtonElement>('[data-weather]');
  buttons.forEach((button) => button.addEventListener('click', () => {
    weather.onPreset?.(button.dataset.weather as PairWeather);
    for (const other of buttons) {
      other.classList.toggle('on', other === button);
      other.setAttribute('aria-pressed', String(other === button));
    }
  }));
}

/** Chrono de la sortie : « 31:20 », « 1:04:09 ». */
function stopwatch(s: number): string {
  const v = Math.floor(s);
  const tail = `${String(Math.floor(v / 60) % 60).padStart(v >= 3600 ? 2 : 1, '0')}:${String(v % 60).padStart(2, '0')}`;
  return v >= 3600 ? `${Math.floor(v / 3600)}:${tail}` : tail;
}

/** Panneaux de la sortie proposés dans la pause, avec les blocs du HUD qu'ils regroupent. */
const PAUSE_PANELS: ReadonlyArray<[ids: string[], fr: string, en: string]> = [
  [['draft', 'wind', 'alt', 'lap'], 'Aspiration, vent, altitude', 'Draft, wind, altitude'],
  [['group'], 'Radar du groupe', 'Group radar'],
  [['riders'], 'Coureurs à proximité', 'Nearby riders'],
  [['map'], 'Mini-carte', 'Mini-map'],
  [['profile'], 'Profil du parcours', 'Route profile'],
];

export interface PauseEffects {
  on: { ao: boolean; bloom: boolean; taa: boolean };
  onToggle(key: 'ao' | 'bloom' | 'taa'): void;
}

/** Raccourcis clavier de la sortie, rangés en trois listes. */
function shortcutsHtml(fr: boolean): string {
  const groups: Array<[title: string, keys: Array<[string[], string, string]>]> = [
    [fr ? 'Sur la route' : tx('On the road'), [
      [['↑', '↓'], 'Vitesses', 'Gears'],
      [['←', '→'], 'Direction aux carrefours', 'Steer at junctions'],
      [['U'], 'Demi-tour', 'U-turn'],
      [['J'], 'Séance : passer le bloc', 'Workout: skip block'],
      [[fr ? 'Espace' : tx('Space'), fr ? 'Échap' : tx('Esc')], 'Pause / reprendre', 'Pause / resume'],
    ]],
    [fr ? 'Image et son' : tx('Picture and sound'), [
      [['C'], 'Caméra', 'Camera'],
      [['X'], 'Regarder derrière (maintenu)', 'Look back (hold)'],
      [['P'], 'Photo', 'Photo'],
      [['H'], 'Afficher / masquer l’interface', 'Show / hide interface'],
      [['O'], 'Overlay par-dessus une vidéo', 'Overlay on top of a video'],
      [['B'], 'Musique', 'Music'],
      [['N'], 'Morceau suivant', 'Next track'],
      [['M'], 'Couper le son', 'Mute sound'],
      [['Q'], 'Code de l’appli compagnon', 'Companion app code'],
    ]],
    [fr ? 'Équipiers' : tx('Teammates'), [
      [['R'], '« Ralentissez ! »', '“Ease up!”'],
      [['K'], '« Attendez-moi »', '“Wait for me”'],
      [['A'], '« Attaque ! » (le plus frais part)', '“Attack!” (the freshest goes)'],
      [['E'], '« Roule pour moi » (il roule devant toi)', '“Pull for me” (rides in front of you)'],
    ]],
  ];
  return groups.map(([title, keys]) => `<section class="pz-keys"><h3>${title}</h3><dl>${keys.map(([k, f, e]) => `<dt>${k.map((x) => `<kbd>${x}</kbd>`).join(' ')}</dt><dd>${fr ? f : tx(e)}</dd>`).join('')}</dl></section>`).join('');
}

/**
 * Écran de pause. À gauche, ce qui ne change pas : la sortie arrêtée (chrono, distance, dénivelé) et les actions, « Reprendre »
 * seul en jaune. À droite, les réglages, une ligne chacun, rangés en quatre pages. Chaque page tient sans défiler sur un
 * ordinateur, et tout ce qui est montré agit sur la sortie en cours.
 */
export function showPause(root: HTMLElement, cb: PauseCallbacks): void {
  const fr = getLang() === 'fr';
  // Redessinée au retour des capteurs ou de l'overlay : la page ouverte reste la même.
  const before = root.querySelector<HTMLElement>('.pz [data-pausecat].on')?.dataset.pausecat;
  const check = (attrs: string, on: boolean, name: string, help = ''): string =>
    `<label class="pz-toggle"><input type="checkbox" ${attrs} ${on ? 'checked' : ''}/><span><b>${name}</b>${help ? `<small>${help}</small>` : ''}</span></label>`;
  const checks = (list: string[]): string => `<div class="pz-checks">${list.join('')}</div>`;

  const act = (id: string, cls: string, name: string, detail: string, attrs = ''): string =>
    `<button type="button" class="pz-act ${cls}" id="${id}" ${attrs}><span class="pz-n">${name}</span><span class="pz-d">${detail}</span></button>`;
  // Les actions restent à l'écran quelle que soit la page ouverte.
  const actions = `<div class="pz-actions">
      ${act('p-resume', 'pz-go', t('resume'), `<kbd>${fr ? 'Espace' : tx('Space')}</kbd>`, 'data-focus-first')}
      ${cb.sensors ? act('p-sensors', `is-${cb.sensors.summary.tone}`, fr ? 'Capteurs' : tx('Sensors'), cb.sensors.summary.text) : ''}
      ${cb.onCompanion ? act('p-companion', '', fr ? 'Appli compagnon' : tx('Companion app'), fr ? 'Affiche le code à scanner avec le téléphone.' : tx('Shows the code to scan with your phone.')) : ''}
      ${act('p-finish', 'pz-quit', cb.finishLabel ?? t('finish'), fr ? 'Arrête la sortie et affiche le bilan.' : tx('Ends the ride and shows the summary.'))}
    </div>`;
  const now = cb.ride
    ? `<p class="pz-clock">${stopwatch(cb.ride.elapsedS)}</p><p class="pz-done"><span><b>${(cb.ride.distanceM / 1000).toFixed(1).replace('.', fr ? ',' : tx('.'))}</b> km</span><span><b>${Math.round(cb.ride.climbM)}</b> m ${fr ? 'de dénivelé' : tx('climbing')}</span></p>`
    : '';

  const ride = `${cb.weather ? weatherHtml(cb.weather, fr) : ''}${cb.season ? seasonHtml(cb.season.value) : ''}<div id="p-friends"></div>`;

  const fx: Array<['ao' | 'bloom' | 'taa', string, string]> = [
    ['ao', fr ? 'Ombrage des recoins' : tx('Ambient occlusion'), fr ? 'Ombres douces dans les creux' : tx('Soft shadows in corners')],
    ['bloom', fr ? 'Halo lumineux' : tx('Bloom'), fr ? 'Lueur autour des lumières' : tx('Glow around lights')],
    ['taa', fr ? 'Lissage' : tx('Anti-aliasing'), fr ? 'Contours moins crénelés' : tx('Smoother edges')],
  ];
  const display = [
    cb.display
      ? row(fr ? 'Panneaux' : tx('Panels'), checks([
          ...PAUSE_PANELS.map(([ids, f, e], i) => check(`data-panel="${i}"`, ids.some((id) => !cb.display!.hidden.includes(id)), fr ? f : tx(e))),
          ...(cb.display.ghost ? [check('id="p-ghost"', cb.display.ghost.shown, fr ? 'Fantôme (G)' : tx('Ghost (G)'))] : []),
        ]), fr ? 'Panneaux montrés pendant la sortie (H masque tout).' : tx('Panels shown while riding (H hides everything).'), 'pz-top')
      : '',
    cb.effects
      ? row(fr ? 'Effets d’image' : tx('Image effects'), checks(fx.map(([k, name, help]) => check(`data-fx="${k}"`, cb.effects!.on[k], name, help))),
          fr ? 'Appliqués tout de suite ; les couper rend le jeu plus fluide.' : tx('Applied at once; turning them off makes the game smoother.'), 'pz-top')
      : '',
    cb.overlay
      ? row(fr ? 'Overlay par-dessus une vidéo' : tx('Overlay on top of a video'),
          `<button type="button" class="pz-btn" id="p-overlay">${cb.overlay.open ? (fr ? 'Fermer l’overlay (O)' : tx('Close the overlay (O)')) : fr ? 'Afficher par-dessus une vidéo (O)' : tx('Show on top of a video (O)')}</button>`,
          fr ? 'Petite fenêtre toujours devant, pour rouler en regardant une vidéo ou une série.' : tx('Small always-on-top window, to ride while watching a video.'), 'pz-top')
      : '',
  ].join('');

  const muteText = (off: boolean): string => (off ? (fr ? 'Remettre le son' : tx('Turn the sound back on')) : fr ? 'Couper tout le son' : tx('Mute all sound'));
  // Les contrôles communs (soundSettings.ts) : boutons de la musique, puis un curseur par ligne sur deux colonnes.
  const sound = `${cb.allSound ? '<button type="button" class="pz-btn pz-mute" id="p-mute"></button>' : ''}<div id="p-music"></div><div id="p-sound"></div>`;

  const cats: Array<[id: string, name: string, body: string]> = [
    ['ride', fr ? 'Sortie' : tx('Riding'), ride],
    ['display', fr ? 'Affichage' : tx('Display'), display],
    ['sound', fr ? 'Son' : tx('Sound'), sound],
    ['keys', fr ? 'Raccourcis clavier' : tx('Keyboard shortcuts'), shortcutsHtml(fr)],
  ];
  const cur = cats.some(([id]) => id === before) ? before : 'ride';
  root.innerHTML = `<div class="pause-overlay"><section class="mm-panel mm-settings pz" role="dialog" aria-modal="true" aria-label="${t('pause')}">
      <div class="pz-side"><h2>${t('pause')}</h2>${now}${actions}</div>
      <div class="pz-main">
        <nav class="pz-tabs" data-remote-tabs aria-label="${t('pause')}">${cats.map(([id, name]) => `<button type="button" data-pausecat="${id}" class="${id === cur ? 'on' : ''}" aria-current="${id === cur}">${name}</button>`).join('')}</nav>
        <div class="set-panes">${cats.map(([id, name, body]) => `<div class="pz-page pz-page-${id}" data-pausepane="${id}" aria-label="${name}" ${id === cur ? '' : 'hidden'}>${body}</div>`).join('')}</div>
      </div>
    </section></div>`;

  const panes = root.querySelector<HTMLElement>('.set-panes')!;
  const tabs = root.querySelectorAll<HTMLElement>('[data-pausecat]');
  tabs.forEach((tab) => {
    tab.onclick = () => {
      tabs.forEach((x) => {
        x.classList.toggle('on', x === tab);
        x.setAttribute('aria-current', String(x === tab));
      });
      root.querySelectorAll<HTMLElement>('[data-pausepane]').forEach((x) => (x.hidden = x.dataset.pausepane !== tab.dataset.pausecat));
      panes.scrollTop = 0;
    };
  });

  if (cb.weather) bindWeather(root, cb.weather);
  if (cb.season) bindSeason(root, cb.season);
  renderMusicControls(root.querySelector('#p-music'));
  renderSoundSettings(root.querySelector('#p-sound'));
  // Piste des curseurs remplie jusqu'à la valeur.
  const paint = (el: EventTarget | null): void => {
    if (el instanceof HTMLInputElement && el.type === 'range') el.style.setProperty('--p', `${((Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min) || 1)) * 100}%`);
  };
  panes.querySelectorAll('input[type="range"]').forEach(paint);
  panes.addEventListener('input', (e) => paint(e.target));

  root.querySelectorAll<HTMLInputElement>('[data-fx]').forEach((box) => {
    box.onchange = () => cb.effects?.onToggle(box.dataset.fx as 'ao' | 'bloom' | 'taa');
  });
  const overlayBtn = root.querySelector<HTMLElement>('#p-overlay');
  if (overlayBtn) overlayBtn.onclick = () => cb.overlay?.onToggle();
  const ghostBox = root.querySelector<HTMLInputElement>('#p-ghost');
  if (ghostBox) ghostBox.onchange = () => cb.display?.ghost?.onToggle(ghostBox.checked);
  root.querySelectorAll<HTMLInputElement>('[data-panel]').forEach((box) => {
    box.onchange = () => {
      const panel = PAUSE_PANELS[Number(box.dataset.panel)];
      if (panel) cb.display?.onToggle(panel[0], box.checked);
    };
  });
  (root.querySelector('#p-resume') as HTMLElement).onclick = cb.onResume;
  // « Terminer » en deux temps : le premier appui demande confirmation (4 s), le second termine. Évite d'arrêter
  // une longue sortie par un appui de trop sur la manette ou le cintre.
  const finishBtn = root.querySelector('#p-finish') as HTMLElement;
  const finishTexts = [...finishBtn.querySelectorAll<HTMLElement>('.pz-n, .pz-d')];
  const finishBefore = finishTexts.map((x) => x.textContent ?? '');
  const ask = [fr ? 'Confirmer ?' : tx('Confirm?'), fr ? 'Appuie encore pour terminer la sortie.' : tx('Press again to end the ride.')];
  const setFinish = (texts: string[]): void => finishTexts.forEach((x, i) => (x.textContent = texts[i] ?? ''));
  let armed: ReturnType<typeof setTimeout> | null = null;
  finishBtn.onclick = () => {
    if (armed) {
      clearTimeout(armed);
      armed = null;
      cb.onFinish();
      return;
    }
    setFinish(ask);
    finishBtn.classList.add('pz-armed');
    armed = setTimeout(() => {
      armed = null;
      setFinish(finishBefore);
      finishBtn.classList.remove('pz-armed');
    }, 4000);
  };
  // Tout couper d'un appui : jeu, voix et musique ; le second appui remet tout comme avant.
  const muteBtn = root.querySelector<HTMLButtonElement>('#p-mute');
  if (muteBtn && cb.allSound) {
    const sound = cb.allSound;
    const draw = (): void => {
      const off = sound.off();
      muteBtn.textContent = muteText(off);
      muteBtn.classList.toggle('on', off);
    };
    muteBtn.onclick = () => {
      sound.toggle();
      draw();
    };
    draw();
  }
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
