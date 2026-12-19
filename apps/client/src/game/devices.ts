import {
  DeviceManager,
  WebBluetoothTransport,
  NativeBleTransport,
  DirconTransport,
  AntTransport,
  SimulatorTransport,
  FanController,
  GamepadShifter,
  KeyboardShifter,
  DEFAULT_HID_REMOTE_BINDINGS,
  BATTERY_REARM_PERCENT,
  isTauri,
  type CalibrationEvent,
  type DeviceSummary,
  type DiscoveredDevice,
  type DeviceWarning,
  type Role,
  type Transport,
} from '@allezrobert/devices';
import { parseAntNetworkKey, type ExperimentalAdapters, type TacxRoadSurface } from '@allezrobert/protocols';
import { ROAD_FEEL_SURFACE_LABEL, type DeviceKind, type PairFanMode, type ShiftAction, type TrainerCommand, type TransportKind } from '@allezrobert/shared';
import type { DevicePanel } from '../ui/menu.ts';
import { renderHardwarePanel } from '../ui/hardware-panel.ts';
import { loadSettings } from '../ui/settings.ts';
import type { InputSource, RideInputs } from './inputs.ts';
import { loadHardwarePrefs, onHardwarePrefs, updateHardwarePrefs, type HardwarePrefs } from './hardware.ts';
import { getLang, strings, t, tx, txAll } from '../i18n/index.ts';
import { noBluetoothHint } from '../platform/bluetoothHint.ts';

export interface DeviceLayer {
  panel: DevicePanel;
  manager: DeviceManager;
  /** Source d'entrées pour la sortie : capteurs appairés et/ou simulateur. */
  source(): InputSource;
}

/** Réglages avancés du matériel, affichés sous les tuiles de l'onglet Capteurs (ui/hardware-panel.ts). */
export interface HardwareApi {
  manager: DeviceManager;
  prefs(): HardwarePrefs;
  update(change: (p: HardwarePrefs) => void): void;
  experimental(): ExperimentalAdapters;
  setExperimental(flags: Partial<ExperimentalAdapters>): void;
  /** Spin-down du trainer assigné : déroulé dans `calibration()`. */
  calibrate(): Promise<void>;
  calibration(): CalibrationEvent | undefined;
  calibrationSupport(): 'supported' | 'unsupported' | 'unknown';
  /** Appareils avec leur transport, état, firmware et batterie. */
  details(): Array<DeviceSummary & { firmware?: string; model?: string; manufacturer?: string }>;
  reconnect(id: string): void;
  /** Web Bluetooth : afficher tous les appareils dans le sélecteur (Di2, HEADWIND qui n'annoncent pas leur service). */
  showAllDevices: boolean;
  /** Ajoute un trainer Direct Connect par adresse IP (app Windows). */
  addDirconHost(host: string): void;
  isDesktop: boolean;
  /** Journal matériel (horodaté) à copier dans un signalement de problème. */
  log(): string;
  /** Essai du ventilateur : envoie une consigne tout de suite. */
  testFan(percent: number): Promise<void>;
  /** Le home trainer assigné reproduit-il le revêtement (Tacx NEO) ? */
  roadFeelSupported(): boolean;
  /** Essai du ressenti route : envoie tout de suite un motif ('off' pour arrêter). */
  testRoadFeel(surface: TacxRoadSurface, intensityPercent: number): Promise<void>;
  onChange(cb: () => void): void;
}

/** Libellés des modes de connexion et états des capteurs. */
const S = strings(
  {
    'web-bluetooth': 'Bluetooth (navigateur)',
    'native-ble': 'Bluetooth (app Windows)',
    // Home trainers Wahoo et manettes OpenBikeControl sur le Wi-Fi.
    dircon: 'Direct Connect (Wi-Fi)',
    'ant-usb': 'ANT+ (clé USB)',
    simulator: 'Simulateur',
    keyboard: 'Clavier',
    gamepad: 'Manette',
    companion: 'Appli compagnon',
    error: 'erreur',
    linkBluetooth: 'Bluetooth',
    linkAnt: 'ANT+',
    linkWifi: 'Wi-Fi',
  },
  {
    'web-bluetooth': 'Bluetooth (browser)',
    'native-ble': 'Bluetooth (Windows app)',
    dircon: 'Direct Connect (Wi-Fi)',
    'ant-usb': 'ANT+ (USB stick)',
    simulator: 'Simulator',
    keyboard: 'Keyboard',
    gamepad: 'Gamepad',
    companion: 'Companion app',
    error: 'error',
    linkBluetooth: 'Bluetooth',
    linkAnt: 'ANT+',
    linkWifi: 'Wi-Fi',
  },
);

const TRANSPORT_LABEL = (k: TransportKind): string => S(k);
/** Liaison en clair sur la ligne d'un capteur. */
const LINK_LABEL: Partial<Record<TransportKind, () => string>> = {
  'web-bluetooth': () => S('linkBluetooth'),
  'native-ble': () => S('linkBluetooth'),
  'ant-usb': () => S('linkAnt'),
  dircon: () => S('linkWifi'),
};

const ROLE_KIND: Record<Role, DeviceKind> = { trainer: 'trainer', power: 'power', heartRate: 'heartRate', cadence: 'cadence', shifter: 'shifter', fan: 'fan' };

const ROLE_LABEL: Record<Role, () => string> = {
  trainer: () => t('trainer'),
  power: () => t('powerMeter'),
  heartRate: () => t('hrm'),
  cadence: () => t('cadence'),
  shifter: () => t('shifter'),
  fan: () => t('fan'),
};

/** Rôles qui exigent un adaptateur expérimental : on prévient plutôt que d'ouvrir un sélecteur vide. */
const ROLE_ADAPTERS: Partial<Record<Role, Array<keyof ExperimentalAdapters>>> = {
  shifter: ['zwiftControllers', 'shimanoDfly', 'sramAxs', 'antControls'],
  fan: ['headwind'],
};

function stateLabel(s: DeviceSummary['state']): string {
  switch (s) {
    case 'connected':
      return t('connected');
    case 'connecting':
      return t('connecting');
    case 'reconnecting':
      return t('reconnecting');
    case 'silent':
      return t('silent');
    case 'error':
      return S('error');
    default:
      return t('disconnected');
  }
}

/** Manette : seulement les changements de vitesse (A/B/Start restent libres pour l'interface). */
const GAMEPAD_SHIFT_BINDINGS: Record<number, ShiftAction> = { 5: 'up', 4: 'down', 12: 'up', 13: 'down', 7: 'frontUp', 6: 'frontDown' };

/**
 * Couche matériel du jeu : un DeviceManager unique, des transports selon la plateforme
 * (Web Bluetooth dans Chrome/Edge ; Bluetooth natif, Direct Connect et ANT+ dans l'app Windows),
 * et le simulateur de capteurs pour rouler sans matériel.
 */
export function createDeviceLayer(): DeviceLayer {
  const prefs = loadHardwarePrefs();
  const sim = new SimulatorTransport({ rider: { powerW: 210, cadenceRpm: 88 }, seed: 7, devices: ['trainer', 'pedals', 'heartRate', 'click', 'headwind', 'dfly'] });
  const transports: Transport[] = [sim];
  // App Windows : Bluetooth natif proposé en premier (il se reconnecte tout seul au lancement) ;
  // le Web Bluetooth de la fenêtre redemande l'appairage à chaque fois, il passe après.
  const webBluetooth = (navigator as Navigator & { bluetooth?: unknown }).bluetooth ? new WebBluetoothTransport() : undefined;
  if (webBluetooth && !isTauri()) transports.push(webBluetooth);
  let dircon: DirconTransport | undefined;
  if (isTauri()) {
    let networkKey: Uint8Array | undefined;
    try {
      if (prefs.antNetworkKey.trim()) networkKey = parseAntNetworkKey(prefs.antNetworkKey);
    } catch {
      networkKey = undefined; // clé mal saisie : l'app desktop se rabat sur sa propre configuration
    }
    dircon = new DirconTransport();
    for (const h of prefs.dirconHosts) dircon.addManualDevice(h);
    let shimanoNetworkKey: Uint8Array | undefined;
    try {
      if (prefs.shimanoNetworkKey.trim()) shimanoNetworkKey = parseAntNetworkKey(prefs.shimanoNetworkKey);
    } catch {
      shimanoNetworkKey = undefined;
    }
    transports.push(new NativeBleTransport(), dircon, new AntTransport({
      ...(networkKey ? { networkKey } : {}),
      ...(shimanoNetworkKey ? { shimanoNetworkKey } : {}),
    }));
    if (webBluetooth) transports.push(webBluetooth);
  }
  const manager = new DeviceManager({
    transports,
    storage: { load: () => localStorage.getItem('ar.devices'), save: (d) => localStorage.setItem('ar.devices', d) },
  });

  // Journal matériel : ce que le coureur copie pour signaler un problème (docs/HARDWARE_TEST.md).
  // Les lignes du jour sont gardées d'un lancement à l'autre (localStorage) ; celles des jours précédents s'effacent.
  const JOURNAL_KEY = 'ar.deviceLog';
  const JOURNAL_MAX = 1500;
  const today = new Date().toLocaleDateString('fr-FR');
  const journal: string[] = [];
  try {
    const old = JSON.parse(localStorage.getItem(JOURNAL_KEY) ?? '[]') as unknown;
    const kept = Array.isArray(old) ? old.filter((x): x is string => typeof x === 'string' && x.startsWith(`${today} `)) : [];
    if (kept.length) journal.push(...kept.slice(-JOURNAL_MAX), `${today} ———— lancement précédent ci-dessus ————`);
  } catch {
    // journal illisible : on repart de zéro
  }
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const saveJournal = () => {
    saveTimer = undefined;
    try {
      localStorage.setItem(JOURNAL_KEY, JSON.stringify(journal.slice(-JOURNAL_MAX)));
    } catch {
      // stockage plein ou bloqué : le journal reste en mémoire
    }
  };
  window.addEventListener('pagehide', saveJournal);
  const log = (line: string) => {
    const d = new Date();
    journal.push(`${d.toLocaleDateString('fr-FR')} ${d.toLocaleTimeString('fr-FR')}.${String(d.getMilliseconds()).padStart(3, '0')} ${line}`);
    if (journal.length > JOURNAL_MAX) journal.splice(0, journal.length - JOURNAL_MAX);
    saveTimer ??= setTimeout(saveJournal, 2000);
  };
  log(`Démarrage · ${navigator.userAgent} · ${isTauri() ? 'app Windows' : 'navigateur'}`);
  manager.on('log', (m) => log(m));
  manager.on('deviceState', (e) => log(`${e.deviceId} → ${e.state}`));
  manager.on('powerSource', (s) => log(`source de puissance : ${s}`));
  // Écran Capteurs : dernières valeurs mesurées, montrées en direct sur les tuiles Puissance et Cadence.
  const liveVals = { watts: 0, wattsAt: -Infinity, cadence: 0, cadenceAt: -Infinity };
  manager.on('power', (p) => {
    liveVals.watts = p.rawWatts ?? p.watts;
    liveVals.wattsAt = performance.now();
    if (p.cadence !== undefined) {
      liveVals.cadence = p.cadence;
      liveVals.cadenceAt = liveVals.wattsAt;
    }
  });
  manager.on('cadence', (c) => {
    liveVals.cadence = c.cadence;
    liveVals.cadenceAt = performance.now();
  });
  manager.on('calibration', (c) => log(`calibration ${c.deviceId} : ${c.status}${c.targetSpeedLowKmh !== undefined ? ` (${c.targetSpeedLowKmh}–${c.targetSpeedHighKmh} km/h)` : ''}${c.reason ? ` — ${c.reason}` : ''}`));
  manager.on('shift', (s) => log(`vitesse ${s.action} (${s.sourceId})${s.realGear ? ` rapport réel ${s.realGear.front}/${s.realGear.rear}` : ''}`));
  (window as Window & { __arDeviceLog?: () => string }).__arDeviceLog = () => journal.join('\n');
  // Développement : simulateur accessible depuis la console (pannes, boutons) pour vérifier les parcours.
  if (import.meta.env.DEV) (window as Window & { __arSim?: SimulatorTransport }).__arSim = sim;

  const warnings: DeviceWarning[] = [];
  const listeners: Array<() => void> = [];
  const changed = () => listeners.forEach((l) => l());
  manager.on('devices', changed);
  // Un vrai home trainer ou capteur de puissance connecté : le simulateur s'efface aussitôt
  // (sinon il continuerait à « pédaler » à 210 W à la place du coureur).
  manager.on('devices', (list) => {
    const real = list.some((d) => d.transport !== 'simulator' && d.state === 'connected' && (d.kinds.includes('trainer') || d.kinds.includes('power')));
    if (real) for (const d of list.filter((x) => x.transport === 'simulator')) void manager.disconnect(d.id);
  });
  manager.on('roles', changed);
  manager.on('warning', (w) => {
    log(`⚠ ${w.deviceId} ${w.code}${w.details ? ` ${JSON.stringify(w.details)}` : ''}`);
    if (!warnings.some((x) => x.code === w.code && x.deviceId === w.deviceId)) warnings.push(w);
    changed();
  });
  // Capteur revenu : ses alertes passagères (muet, contrôle perdu) disparaissent.
  manager.on('deviceState', ({ deviceId, state }) => {
    if (state !== 'connected') return;
    for (let i = warnings.length - 1; i >= 0; i--) {
      const w = warnings[i] as DeviceWarning;
      if (w.deviceId === deviceId && (w.code === 'sensor-silent' || w.code === 'trainer-control-lost')) warnings.splice(i, 1);
    }
    changed();
  });
  // Pile changée ou capteur rechargé : l'alerte de batterie faible disparaît.
  manager.on('battery', ({ deviceId, percent }) => {
    if (percent <= BATTERY_REARM_PERCENT) return;
    const i = warnings.findIndex((w) => w.deviceId === deviceId && w.code === 'battery-low');
    if (i < 0) return;
    warnings.splice(i, 1);
    changed();
  });
  let lastCalibration: CalibrationEvent | undefined;
  manager.on('calibration', (c) => {
    // FTMS répète « requested » (réponse 0x80 avec la plage, puis statut 0x14 sans) : on garde la plage.
    const keep = lastCalibration?.status === c.status && c.targetSpeedLowKmh === undefined ? lastCalibration : undefined;
    lastCalibration = keep ? { ...keep, ...c, targetSpeedLowKmh: keep.targetSpeedLowKmh, targetSpeedHighKmh: keep.targetSpeedHighKmh } as CalibrationEvent : c;
    changed();
  });
  void manager.restore().catch(() => undefined);
  let available: TransportKind[] = ['simulator'];
  // Clé ANT+ branchée ou retirée après le lancement : la liste est relue à l'affichage de l'onglet
  // Capteurs (au plus toutes les 3 s), et l'écran se redessine si elle a changé.
  let availableAt = 0;
  const refreshTransports = () => {
    availableAt = performance.now();
    void manager.availableTransports().then((k) => {
      if (k.join() === available.join()) return;
      available = k;
      changed();
    });
  };
  refreshTransports();
  const freshTransports = () => {
    if (performance.now() - availableAt > 3000) refreshTransports();
    return available;
  };

  // Commandes locales : manette (API Gamepad) et télécommande HID (vue comme un clavier).
  const applyLocalShifters = (p: HardwarePrefs) => {
    if (p.gamepad) manager.addShifterSource(new GamepadShifter({ bindings: GAMEPAD_SHIFT_BINDINGS }));
    else manager.removeShifterSource('gamepad');
    const hid = { ...DEFAULT_HID_REMOTE_BINDINGS, ...p.hidBindings };
    manager.addShifterSource(new KeyboardShifter({ id: 'hid', name: 'Télécommande HID', bindings: hid }));
  };
  applyLocalShifters(prefs);
  onHardwarePrefs(applyLocalShifters);

  const connectSimulator = async () => {
    await manager.scan({ transports: ['simulator'], timeoutMs: 300 });
    const exp = manager.experimental;
    for (const d of manager.discovered.filter((x) => x.transport === 'simulator')) {
      // Ventilateur et commandes simulés seulement si l'adaptateur correspondant est activé.
      if (d.id === 'simulator:headwind' && !exp.headwind) continue;
      if (d.id === 'simulator:click' && !exp.zwiftControllers) continue;
      if (d.id === 'simulator:dfly' && !exp.shimanoDfly) continue;
      await manager.connect(d, { persist: false }).catch(() => undefined);
    }
  };

  let showAllDevices = false;
  const hardware: HardwareApi = {
    manager,
    prefs: () => loadHardwarePrefs(),
    update: (change) => {
      updateHardwarePrefs(change);
      changed();
    },
    experimental: () => manager.experimental,
    setExperimental: (flags) => {
      manager.setExperimental(flags);
      log(`adaptateurs expérimentaux : ${JSON.stringify(manager.experimental)}`);
      changed();
    },
    calibrate: async () => {
      lastCalibration = undefined;
      await manager.startCalibration();
    },
    calibration: () => lastCalibration,
    calibrationSupport: () => manager.calibrationSupport(),
    details: () =>
      manager.summaries().map((s) => {
        const info = manager.device(s.id)?.info;
        return { ...s, ...(info?.firmware ? { firmware: info.firmware } : {}), ...(info?.model ? { model: info.model } : {}), ...(info?.manufacturer ? { manufacturer: info.manufacturer } : {}) };
      }),
    reconnect: (id) => {
      log(`reconnexion demandée : ${id}`);
      manager.reconnect(id);
    },
    get showAllDevices() {
      return showAllDevices;
    },
    set showAllDevices(v: boolean) {
      showAllDevices = v;
    },
    addDirconHost: (host) => {
      const h = host.trim();
      if (!h || !dircon) return;
      dircon.addManualDevice(h);
      updateHardwarePrefs((p) => {
        if (!p.dirconHosts.includes(h)) p.dirconHosts.push(h);
      });
      log(`Direct Connect ajouté à la main : ${h}`);
      changed();
    },
    isDesktop: isTauri(),
    log: () => journal.join('\n'),
    testFan: (percent) => manager.sendFan({ kind: 'speed', percent }),
    roadFeelSupported: () => manager.roadFeelSupported,
    testRoadFeel: (surface, intensityPercent) => manager.setRoadFeel({ surface, intensityPercent: surface === 'off' ? 0 : intensityPercent }),
    onChange: (cb) => listeners.push(cb),
  };

  const panel: DevicePanel = {
    list: () =>
      manager.summaries().map((d) => ({
        id: d.id,
        name: d.name,
        role: d.roles.map((r) => ROLE_LABEL[r]()).join(', ') || d.kinds.join(', '),
        roleIds: [...d.roles],
        kinds: [...d.kinds],
        simulated: d.transport === 'simulator',
        state: stateLabel(d.state),
        // État brut (connected, connecting, reconnecting, silent, error, disconnected) : lu par l'écran de départ.
        raw: d.state,
        canReconnect: d.transport !== 'web-bluetooth' && available.includes(d.transport) && (d.state === 'disconnected' || d.state === 'error' || d.state === 'reconnecting'),
        ...(LINK_LABEL[d.transport] ? { link: LINK_LABEL[d.transport]!() } : {}),
        ...(d.battery !== undefined ? { detail: `🔋 ${d.battery} %` } : {}),
        ok: d.state === 'connected',
      })),
    // ANT+ d'abord quand une clé est branchée : choisi par défaut, et le Bluetooth prend le relais (voir pair).
    transports: () =>
      [...freshTransports()]
        .filter((k) => k !== 'simulator')
        .sort((a, b) => Number(b === 'ant-usb') - Number(a === 'ant-usb'))
        .map((id) => ({ id, label: TRANSPORT_LABEL(id) })),
    antStick: () => (isTauri() ? available.includes('ant-usb') : undefined),
    live: () => {
      // Source de la puissance (pédales prioritaires, sinon home trainer) et de la cadence (capteur dédié, sinon la même).
      const now = performance.now();
      const list = manager.summaries();
      const connected = (id: string | undefined) => !!id && list.some((d) => d.id === id && d.state === 'connected');
      const nameOf = (id: string | undefined) => list.find((d) => d.id === id)?.name;
      const r = manager.roles;
      const src = manager.powerSource;
      const powerId = src === 'pedals' ? r.power : src === 'trainer' ? r.trainer : undefined;
      const sensor = connected(r.cadence);
      const cadenceId = sensor ? r.cadence : powerId;
      const powerName = nameOf(powerId);
      const cadenceName = nameOf(cadenceId);
      const hr = manager.heartRate?.bpm;
      const gear = manager.realGear;
      const di2ButtonsOnly = r.shifters.some((id) => connected(id) && manager.device(id)?.activeProfiles.some((p) => p.name === 'shimano-dfly'));
      return {
        ...(src !== 'none' ? { powerFrom: src } : {}),
        ...(powerName ? { powerName } : {}),
        ...(now - liveVals.wattsAt < 3000 ? { watts: Math.round(liveVals.watts) } : {}),
        ...(sensor ? { cadenceFrom: 'sensor' as const } : src !== 'none' ? { cadenceFrom: src } : {}),
        ...(cadenceName ? { cadenceName } : {}),
        ...(now - liveVals.cadenceAt < 3000 ? { cadence: Math.round(liveVals.cadence) } : {}),
        ...(hr !== undefined ? { hr } : {}),
        ...(gear ? { gear: `${gear.front} · ${gear.rear}` } : {}),
        ...(di2ButtonsOnly ? { di2ButtonsOnly } : {}),
      };
    },
    async pair(role, transport) {
      const kind = ROLE_KIND[role];
      const tr = transport as TransportKind;
      const needed = ROLE_ADAPTERS[role];
      const exp = manager.experimental;
      // Commande de vitesses (Di2 D-Fly, Zwift Click / Play / Ride, SRAM AXS) ou ventilateur HEADWIND : demander
      // l'appairage vaut activation de l'adaptateur, sans passer par les réglages avancés.
      if (needed && !needed.some((k) => exp[k])) {
        const flags: Partial<ExperimentalAdapters> = role === 'fan' ? { headwind: true } : { zwiftControllers: true, shimanoDfly: true, sramAxs: true, ...(isTauri() ? { antControls: true } : {}) };
        manager.setExperimental(flags);
        log(`adaptateurs activés pour l'appairage ${role} : ${JSON.stringify(flags)}`);
        changed();
      }
      log(`appairage ${role} via ${tr}${showAllDevices ? ' (tous les appareils)' : ''}`);
      const search = async (via: TransportKind) => {
        if (via === 'web-bluetooth') {
          // Web Bluetooth : le navigateur affiche son sélecteur ; un seul appareil revient.
          await manager.scan({ kinds: [kind], transports: [via], acceptAll: showAllDevices });
        } else {
          await manager.scan({ kinds: [kind], transports: [via], timeoutMs: 5000 });
          await new Promise((r) => setTimeout(r, 5000));
          await manager.stopScan();
        }
        return manager.discovered.filter((d) => d.transport === via && (d.kinds.includes(kind) || (via === 'web-bluetooth' && showAllDevices)));
      };
      let candidates = await search(tr);
      // ANT+ d'abord, puis le Bluetooth de l'app : un capteur sans ANT+ est trouvé quand même.
      if (!candidates.length && tr === 'ant-usb' && available.includes('native-ble')) {
        log('rien en ANT+ : recherche en Bluetooth');
        candidates = await search('native-ble');
      }
      log(`trouvés : ${candidates.map((d) => `${d.name} [${d.kinds.join(',')}] ${d.rssi ?? ''}`).join(' ; ') || 'aucun'}`);
      const di2 = role === 'shifter' && tr === 'ant-usb' && loadSettings().drivetrain === 'cassette'
        ? candidates.find((d) => d.address?.['profile'] === 'shimanoDi2')
        : undefined;
      const best = di2 ?? candidates[0];
      if (!best) throw new Error(`Aucun ${ROLE_LABEL[role]().toLowerCase()} trouvé. Vérifiez qu'il est réveillé et libre (une seule appli à la fois).`);
      if (role === 'power' && tr === 'native-ble' && /^assioma\s*\d+[lr]$/i.test(best.name) &&
          candidates.some((d) => /^assioma\s*\d+l$/i.test(d.name)) && candidates.some((d) => /^assioma\s*\d+r$/i.test(d.name))) {
        throw new Error(getLang() === 'fr'
          ? 'Les Assioma gauche et droite sont détectées séparément. Dans l’appli Favero, ouvre « Compatibilité avec d’autres applis » et choisis le canal unifié G+D. Ferme Favero puis associe à nouveau les pédales.'
          : tx('The left and right Assioma pedals were detected separately. In the Favero app, open “Compatibility with other apps” and select the unified L+R channel. Close Favero and pair again.'));
      }
      const previous = manager.summaries().filter((d) => d.id !== best.id && d.transport !== 'simulator' && d.roles.includes(role)).map((d) => d.id);
      await manager.connect(best, { roles: [role] });
      // L'appareil remplacé (souvent le même home trainer, en Bluetooth quand on passe en ANT+) est lâché
      // s'il ne sert plus à rien : il ne tient plus la liaison et ne se reconnecte plus au lancement.
      for (const id of previous) {
        const old = manager.summaries().find((d) => d.id === id);
        if (old && old.roles.length === 0) {
          log(`${old.name} (${old.transport}) remplacé par ${best.name} (${best.transport}) : oublié`);
          await manager.forget(id);
        }
      }
      changed();
    },
    forget: (id) => {
      void manager.forget(id).then(() => {
        for (let i = warnings.length - 1; i >= 0; i--) if (warnings[i]?.deviceId === id) warnings.splice(i, 1);
        changed();
      });
    },
    reconnect: (id) => hardware.reconnect(id),
    useSimulator: (on) => {
      // Choix mémorisé : décoché, le simulateur ne se relance plus tout seul au départ.
      localStorage.setItem('ar.sim', on ? 'on' : 'off');
      if (on) void connectSimulator().then(changed);
      else for (const d of manager.summaries().filter((x) => x.transport === 'simulator')) void manager.disconnect(d.id).then(changed);
    },
    // Case cochée = simulateur autorisé (il ne roule que s'il n'y a aucun vrai capteur).
    simulatorOn: () => localStorage.getItem('ar.sim') !== 'off',
    warnings: () => [...new Set(warnings.map((w) => w.message))],
    di2Active: () => manager.experimental.shimanoDfly || manager.summaries().some((d) => d.kinds.includes('shifter') && /di2|d-?fly|shimano/i.test(d.name) && d.transport !== 'simulator'),
    adapters: async () => (isTauri() ? manager.listAdapters() : []),
    selectAdapter: (id) => manager.selectAdapter(id),
    onChange: (cb) => listeners.push(cb),
    renderExtras: (el) => renderHardwarePanel(el, hardware),
    roadFeelSupported: () => manager.roadFeelSupported,
  };

  return {
    panel,
    manager,
    source: () => {
      // Lissage 3 s : réglage du coureur (Réglages → Home trainer).
      const smooth = loadSettings().smoothing3s;
      if (manager.smoothingEnabled !== smooth) manager.setSmoothing(smooth);
      // Sans aucun capteur : simulateur automatique (rouler tout de suite sans matériel).
      if (localStorage.getItem('ar.sim') !== 'off' && !manager.summaries().some((d) => d.state === 'connected' || d.state === 'connecting' || d.state === 'reconnecting')) void connectSimulator().then(changed);
      return new ManagerInputSource(manager, sim);
    },
  };
}

/** Entrées de jeu lues sur le DeviceManager (puissance de référence, cadence, FC, vitesses). */
class ManagerInputSource implements InputSource {
  private readonly manager: DeviceManager;
  private readonly sim: SimulatorTransport;
  private readonly offs: Array<() => void> = [];
  private readonly shiftCbs: Array<(a: ShiftAction) => void> = [];
  private inputs: RideInputs = { watts: 0, cadence: 0, steer: 0 };
  /** Dernier ressenti route transmis (revêtement:intensité), et ce réglage pour la puce du HUD. */
  private roadFeelKey: string | undefined;
  private roadFeelSent: { surface: TacxRoadSurface; intensityPercent: number } | undefined;
  private lastPowerT = 0;
  private simCheckedAt = -Infinity;
  private readonly fan = new FanController(loadHardwarePrefs().fan);
  private readonly onKey = (e: KeyboardEvent) => {
    // Simulateur : + / − règlent la puissance du coureur virtuel.
    if (e.key === '+' || e.key === '=') this.sim.riderPowerW = Math.min(this.sim.riderPowerW + 10, 1500);
    if (e.key === '-') this.sim.riderPowerW = Math.max(this.sim.riderPowerW - 10, 0);
    if (e.key === '0') this.sim.riderCadenceRpm = this.sim.riderCadenceRpm > 0 ? 0 : 88;
  };

  constructor(manager: DeviceManager, sim: SimulatorTransport) {
    this.manager = manager;
    this.sim = sim;
    this.offs.push(
      manager.on('power', (p) => {
        this.lastPowerT = performance.now();
        const i = this.inputs;
        i.watts = p.watts;
        if (p.cadence !== undefined) i.cadence = p.cadence;
        if (p.balanceLeft !== undefined) i.balanceLeft = p.balanceLeft;
        if (p.teLeft !== undefined) {
          i.teLeft = p.teLeft;
          i.teRight = p.teRight;
        }
        if (p.psLeft !== undefined) {
          i.psLeft = p.psLeft;
          i.psRight = p.psRight;
        }
      }),
      manager.on('cadence', (c) => (this.inputs.cadence = c.cadence)),
      manager.on('shift', (s) => {
        this.shiftCbs.forEach((cb) => cb(s.action));
      }),
      // Changement de mode du ventilateur dans le menu : appliqué tout de suite.
      onHardwarePrefs((p) => {
        this.fan.settings = p.fan;
        this.fan.reset();
      }),
      // Ventilateur reconnecté : renvoyer la consigne.
      manager.on('deviceState', ({ deviceId, state }) => {
        if (state === 'connected' && deviceId === manager.roles.fan) this.fan.reset();
      }),
    );
    window.addEventListener('keydown', this.onKey);
  }

  read(): RideInputs {
    // Plus de puissance depuis 3 s : on considère que le coureur ne pédale plus.
    if (performance.now() - this.lastPowerT > 3000) {
      this.inputs.watts = 0;
      this.inputs.cadence = 0;
    }
    const hr = this.manager.heartRate?.bpm;
    if (hr === undefined) delete this.inputs.hr;
    else this.inputs.hr = hr;
    const gear = this.manager.realGear;
    if (gear === undefined) delete this.inputs.realGear;
    else this.inputs.realGear = gear;
    // Cadence du simulateur (aucun vrai capteur de puissance, de cadence ni home trainer) : calculée par la sortie.
    const now = performance.now();
    if (now - this.simCheckedAt > 1000) {
      this.simCheckedAt = now;
      const list = this.manager.summaries();
      this.inputs.cadenceSimulated =
        list.some((d) => d.transport === 'simulator' && d.state === 'connected') &&
        !list.some((d) => d.transport !== 'simulator' && d.state === 'connected' && (d.kinds.includes('trainer') || d.kinds.includes('power') || d.kinds.includes('cadence')));
    }
    return this.inputs;
  }

  sendTrainer(cmd: TrainerCommand): void {
    void this.manager.sendTrainer(cmd).catch(() => undefined);
  }

  setRiderWeights(riderKg: number, bikeKg: number): void {
    this.manager.setUserConfiguration({ userWeightKg: riderKg, bikeWeightKg: bikeKg });
  }

  /** Ressenti route : appelé à chaque image ; on ne transmet que les changements de revêtement ou d'intensité. */
  setRoadFeel(setting: { surface: TacxRoadSurface; intensityPercent: number }): void {
    const key = `${setting.surface}:${setting.intensityPercent}`;
    if (key === this.roadFeelKey || !this.manager.roadFeelSupported) return;
    this.roadFeelKey = key;
    this.roadFeelSent = { ...setting };
    void this.manager.setRoadFeel({ surface: setting.surface, intensityPercent: setting.intensityPercent }).catch(() => undefined);
  }

  roadFeelSupported(): boolean {
    return this.manager.roadFeelSupported;
  }

  /** Consigne de l'appli compagnon : le ventilateur passe en manuel à ce pourcentage. */
  setFan(percent: number): void {
    updateHardwarePrefs((p) => {
      p.fan = { ...p.fan, mode: 'manual', manualPercent: Math.round(percent) };
    });
  }

  /** Consigne de l'appli compagnon : mode du ventilateur (fixe, vitesse, cardio, pente ou arrêt). */
  setFanMode(mode: PairFanMode): void {
    updateHardwarePrefs((p) => {
      p.fan = { ...p.fan, mode };
    });
  }

  fanMode(): PairFanMode {
    return this.fan.settings.mode;
  }

  updateFan(ctx: { speedKmh: number; gradePercent: number; heartRateBpm?: number }): void {
    if (!this.manager.roles.fan) return;
    const pct = this.fan.update(ctx, performance.now());
    if (pct === undefined) return;
    const cmd = this.fan.settings.mode === 'off' ? ({ kind: 'mode', mode: 'off' } as const) : ({ kind: 'speed', percent: pct } as const);
    void this.manager.sendFan(cmd).catch(() => this.fan.reset());
  }

  haptic(cue: 'shift' | 'limit' | 'confirm' | 'success'): void {
    this.manager.haptic(cue);
  }

  onShift(cb: (a: ShiftAction) => void): void {
    this.shiftCbs.push(cb);
  }

  wake(): void {
    this.manager.wake();
  }

  /** Appareils vus connectés pendant la sortie. */
  private readonly seenConnected = new Set<string>();
  lostSensors(): string[] {
    const roles = this.manager.roles;
    const ids = new Set([roles.trainer, roles.power].filter((x): x is string => !!x));
    const lost: string[] = [];
    for (const d of this.manager.summaries()) {
      if (!ids.has(d.id) || d.transport === 'simulator') continue;
      if (d.state === 'connected') this.seenConnected.add(d.id);
      else if (this.seenConnected.has(d.id)) lost.push(d.name);
    }
    return lost;
  }

  onWarning(cb: (message: string) => void): void {
    this.offs.push(this.manager.on('warning', (w) => cb(w.message)));
  }

  /** Puce du home trainer : revêtement simulé en ce moment (« · pavés 30 % »), pour voir le ressenti suivre la route. */
  private roadFeelChip(deviceId: string): string {
    const rf = this.roadFeelSent;
    if (!rf || rf.surface === 'off' || this.manager.roles.trainer !== deviceId) return '';
    return ` · ${txAll(ROAD_FEEL_SURFACE_LABEL[getLang() === 'fr' ? 'fr' : 'en'])[rf.surface] ?? rf.surface} ${rf.intensityPercent} %`;
  }

  status(): Array<{ label: string; state: 'ok' | 'warn' | 'off' }> {
    const list = this.manager.summaries().map((d) => {
      // État affiché en clair hors « connecté » : reconnexion, muet, erreur… visibles pendant la sortie.
      // En tête du libellé : la puce du HUD tronque la fin des noms longs.
      const st = d.state === 'connected' ? '' : `${stateLabel(d.state).toUpperCase()} · `;
      return {
        label: `${st}${d.transport === 'simulator' ? `${t('simulator')} · ` : ''}${d.name}${d.transport === 'simulator' && d.kinds.includes('trainer') ? ` · ${this.sim.riderPowerW} W (+/−)` : ''}${this.roadFeelChip(d.id)}`,
        state: (d.state === 'connected' ? 'ok' : d.state === 'connecting' || d.state === 'reconnecting' || d.state === 'silent' ? 'warn' : 'off') as 'ok' | 'warn' | 'off',
      };
    });
    return list.length ? list : [{ label: noBluetoothHint(), state: 'off' }];
  }

  dispose(): void {
    this.offs.forEach((o) => o());
    window.removeEventListener('keydown', this.onKey);
  }
}
