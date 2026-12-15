import { atelierPostures, availableV3Equipment, getV3Catalog, type V3Glow, type V3Part, getV3Colors, getV3Gear, type V3SockHeight, readV3Equipment, V3_HAIR_COLORS, saveV3Equipment, type V3Bike, type V3Body, type V3Color, type V3Equipment, type V3Gear, mountedWheel, wheelsFor, type V3Wheel, resolvedBody, riderBmi, itemFits, V3_BIKE_COLORS, paintColor } from './visuals.ts';
import { addWardrobe, allowedWardrobeGear, createHueControl, onScreen, V3_LOCK, whenVisible } from './wardrobe.ts';
import { bikeLevel, playerLevel, wheelLevel } from './levels.ts';
import { V3_ICON } from './icons.ts';
import { COSMETICS, DEFAULT_BIKE, DEFAULT_TRAINER } from '@allezrobert/shared';
import { saveV3BikeSetup, v3BikeEffect } from './physics.ts';
import { createProfilesCard } from './profiles.ts';
import { canManageV3, onV3AdminChange, openV3Admin, v3Shown } from './catalogAdmin.ts';
import { v3Select } from './dropdown.ts';
import { bikeSwatch, css, type Rgb } from './swatch.ts';
import { roadEffectHtml } from '../ui/roadEffect.ts';
import { loadProgress } from '../ui/garage.ts';
import { loadSettings } from '../ui/settings.ts';
import { v3Resource } from '../engine/v3Access.ts';
import { getLang, strings, tx } from '../i18n/index.ts';
import '../ui/blocks.css';
import './garage.css';
import { REAL_V3 } from '../engine/style.ts';

/** Textes du garage Beta ; `{n}`, `{name}`… : valeurs remplacées à l'appel (voir `fill`). */
const S = strings(
  {
    navAria: 'Rubriques du garage V3',
    diceAll: 'Tout au hasard : personnage, tenue, vélo, coloris, roues et home trainer',
    admin: 'Gérer les objets V3',
    roadAria: 'Effet sur la route',
    effectLine: 'En selle : {kg} kg · traînée {drag} %',
    effectTitle: 'Vélo {bike} kg + équipement {gear} kg. Poids et traînée pris en compte à la prochaine sortie en style Bêta. Pneus : {tyre}.',
    tyreMtb: 'VTT',
    tyreGravel: 'gravel',
    tyreRoad: 'route',
    character: 'Personnage',
    kit: 'Tenue',
    bike: 'Vélo',
    diceKit: 'Tenue au hasard (maillot, casque, lunettes, gants, chaussettes et chaussures)',
    silhouette: 'Silhouette',
    man: 'Homme',
    woman: 'Femme',
    body: 'Corps',
    bodyStandard: 'Standard',
    bodySkinny: 'Mince',
    bodyBig: 'Fort',
    bodyAuto: 'Revenir à l’IMC',
    bmi: 'IMC',
    bmiValue: 'IMC {v}',
    byBmi: 'Selon ton {v} (Mensurations)',
    diceCharacter: 'Personnage au hasard (corps, tête, cheveux, barbe)',
    mainColour: 'Couleur principale',
    paintTint: 'Teinte',
    mainColourHint: 'Change les parties colorées de la peinture ; le noir, le gris et le blanc restent.',
    hueTitle: 'Fait tourner les couleurs de la peinture (coloris réglable) ; le noir, le gris et le blanc ne changent pas.',
    posture: 'Posture',
    pedal: '▶ Pédaler',
    pause: '❚❚ Pause',
    pedalTitle: 'Pédaler à 90 tr/min',
    wheels: 'Roues',
    stock: 'D’origine',
    drag: 'traînée',
    equipped: '✓ Équipé',
    lockState: 'Course en ligne · niveau {need}',
    racePurchase: 'Achat requis en course',
    previewSuffix: ' · aperçu, niveau {n}',
    preview: 'Aperçu · niveau {n}',
    stockWith: 'Livrées avec ce vélo : {name}',
    stockWithout: 'Livrées avec ce vélo',
    trainer: 'Home trainer',
    computer: 'Compteur',
    computerOn: 'Affiché',
    computerOff: 'Masqué',
    none: 'Aucun',
    catalog: 'Catalogue des vélos',
    bikeType: 'Type de vélo',
    searchBike: 'Rechercher un vélo',
    diceBike: 'Vélo au hasard (modèle, coloris et roues)',
    allTypes: 'Tous les types ({n})',
    noBrand: 'Sans marque',
    noBike: 'Aucun vélo ne correspond.',
    loadingCatalog: 'Chargement du catalogue…',
    colourway: 'Coloris',
    colourwayN: 'Coloris {n}',
    onlyColour: 'Ce vélo est disponible dans un seul coloris, sans teinte réglable.',
    typeRoute: 'Route',
    typeChrono: 'Chrono',
    typeGravel: 'Gravel',
    typeVtt: 'VTT',
    typeCruiser: 'Ville',
    typeConcept: 'Concept',
    typeTricycle: 'Tricycle',
    typeHandbike: 'Handbike',
    typeRecumbent: 'Couché',
  },
  {
    navAria: 'V3 garage sections',
    diceAll: 'All at random: character, kit, bike, colourway, wheels and home trainer',
    admin: 'Manage V3 items',
    roadAria: 'Effect on the road',
    effectLine: 'Riding: {kg} kg · drag {drag} %',
    effectTitle: 'Bike {bike} kg + gear {gear} kg. Weight and drag apply to the next Beta ride. Tyres: {tyre}.',
    tyreMtb: 'MTB',
    tyreGravel: 'gravel',
    tyreRoad: 'road',
    character: 'Character',
    kit: 'Kit',
    bike: 'Bike',
    diceKit: 'Random kit (jersey, helmet, glasses, gloves, socks and shoes)',
    silhouette: 'Build',
    man: 'Man',
    woman: 'Woman',
    body: 'Body',
    bodyStandard: 'Standard',
    bodySkinny: 'Slim',
    bodyBig: 'Heavy',
    bodyAuto: 'Back to BMI',
    bmi: 'BMI',
    bmiValue: 'BMI {v}',
    byBmi: 'From your {v} (Measurements)',
    diceCharacter: 'Random character (body, head, hair, beard)',
    mainColour: 'Main colour',
    paintTint: 'Tint',
    mainColourHint: 'Changes the coloured parts of the paint; black, grey and white stay.',
    hueTitle: 'Rotates the paint colours (adjustable colourway); black, grey and white do not change.',
    posture: 'Position',
    pedal: '▶ Pedal',
    pause: '❚❚ Pause',
    pedalTitle: 'Pedal at 90 rpm',
    wheels: 'Wheels',
    stock: 'Stock',
    drag: 'drag',
    equipped: '✓ Equipped',
    lockState: 'Online races · level {need}',
    racePurchase: 'Purchase required for races',
    previewSuffix: ' · preview, level {n}',
    preview: 'Preview · level {n}',
    stockWith: 'Supplied with this bike: {name}',
    stockWithout: 'Supplied with this bike',
    trainer: 'Home trainer',
    computer: 'Computer',
    computerOn: 'Shown',
    computerOff: 'Hidden',
    none: 'None',
    catalog: 'Bike catalogue',
    bikeType: 'Bike type',
    searchBike: 'Search for a bike',
    diceBike: 'Random bike (model, colourway and wheels)',
    allTypes: 'All types ({n})',
    noBrand: 'No brand',
    noBike: 'No bike matches.',
    loadingCatalog: 'Loading the catalogue…',
    colourway: 'Colourway',
    colourwayN: 'Colourway {n}',
    onlyColour: 'This bike comes in one colourway, with no adjustable tint.',
    typeRoute: 'Road',
    typeChrono: 'Time trial',
    typeGravel: 'Gravel',
    typeVtt: 'MTB',
    typeCruiser: 'City',
    typeConcept: 'Concept',
    typeTricycle: 'Tricycle',
    typeHandbike: 'Handbike',
    typeRecumbent: 'Recumbent',
  },
);
/** Gabarit du dictionnaire avec ses valeurs (`{n}` → 12). */
const fill = (text: string, values: Record<string, string | number>): string => text.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
/** Nombres à la française ou à l'anglaise selon la langue. */
const locale = (): string => (getLang() === 'fr' ? 'fr-FR' : tx('en-GB'));

export interface V3GarageActions {
  equipment(equipment: V3Equipment): void;
  pose(name: string | undefined): void;
  playing(on: boolean): void;
  /** Pièce à faire pulser sur le coureur (récompense venue de la page Progression). */
  highlight?(target: V3Glow, delayed?: boolean): void;
  /** Photo d'un article porté par le coureur V3 (vignettes des articles sans icône dans le catalogue). */
  photo?(item: V3Gear, sex: 'male' | 'female', wanted?: () => boolean): Promise<string>;
  /** Silhouette effective du coureur V3. */
  sex?(): 'male' | 'female' | undefined;
  /** Photo de profil d'un vélo sans icône dans le catalogue. */
  photoBike?(id: string, wanted: () => boolean): Promise<string>;
  /** Photo de profil d'une roue sans icône dans le catalogue. */
  photoWheel?(id: string, wanted: () => boolean): Promise<string>;
  /** Tête nue (casque retiré) tant que la catégorie Cheveux est ouverte. */
  bareHead?(on: boolean): void;
}

/** Libellés des types de vélos du catalogue V3, dans l'ordre d'affichage. */
const BIKE_TYPES: Array<[string, Parameters<typeof S>[0]]> = [
  ['route', 'typeRoute'], ['chrono', 'typeChrono'], ['gravel', 'typeGravel'], ['vtt', 'typeVtt'], ['cruiser', 'typeCruiser'],
  ['concept', 'typeConcept'], ['tricycle', 'typeTricycle'], ['handbike', 'typeHandbike'], ['couché', 'typeRecumbent'],
];
const typeLabel = (type: string) => { const key = BIKE_TYPES.find(([id]) => id === type)?.[1]; return key ? S(key) : type; };
const bikeName = (bike: V3Bike) => {
  const model = bike.name.replace(/\b(20\d{2})\s+20\d{2}$/, '$1');
  return (model.toLowerCase().startsWith(bike.brand.toLowerCase()) ? model : bike.brand + ' ' + model).trim();
};

function field(parent: HTMLElement, label: string, control: HTMLElement): HTMLLabelElement {
  const wrap = document.createElement('label');
  wrap.className = 'field';
  wrap.append(label, control);
  parent.append(wrap);
  return wrap;
}

function select(parent: HTMLElement, label: string): HTMLSelectElement {
  const control = document.createElement('select');
  field(parent, label, control);
  // Liste aux couleurs de l'appli (refaite à chaque ouverture : les choix changent après coup).
  v3Select(control);
  return control;
}

/** Bouton « au hasard » : dé à points pleins sur fond jaune, pour qu'on le repère au premier coup d'œil. */
function diceButton(title: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'v3-dice';
  button.innerHTML = V3_ICON.dice;
  button.title = title;
  button.setAttribute('aria-label', title);
  return button;
}

const pick = <T>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];

/** Photo de profil d'un vélo (studio de l'atelier) ; fournie par le garage. */
let bikePhoto: ((id: string, wanted: () => boolean) => Promise<string>) | undefined;

function bikeIcon(bike: V3Bike | undefined, big = false): HTMLElement {
  // Tous les vélos en photo de profil roues comprises (les icônes du catalogue ne montrent que le cadre).
  if (!bike?.preview || bikePhoto) {
    const empty = document.createElement('span');
    empty.className = 'mm-bikeicon' + (big ? ' big' : '');
    const photo = bikePhoto;
    if (bike && photo) {
      // Photo du vélo quand la ligne devient visible.
      // Photographiée à son tour seulement si la ligne est encore à l'écran ; sinon redemandée quand elle y revient.
      const take = () => {
        void photo(bike.id, () => onScreen(empty)).then(url => {
          const image = document.createElement('img');
          image.className = empty.className;
          image.src = url;
          image.alt = '';
          empty.replaceWith(image);
        }).catch(() => { if (empty.isConnected) whenVisible(empty, take); });
      };
      whenVisible(empty, take);
    }
    return empty;
  }
  const image = document.createElement('img');
  image.className = 'mm-bikeicon' + (big ? ' big' : '');
  image.src = v3Resource('bike/' + bike.id + '.png');
  image.loading = 'lazy';
  image.decoding = 'async';
  image.alt = '';
  return image;
}

/**
 * Garage V3 sur le modèle du garage Réel et Poly : trois rubriques (Tenue, Vélo, Personnage) en tête
 * du panneau (`top`), leur contenu dans le corps (`panel`).
 */
export function createV3Garage(actions: V3GarageActions) {
  bikePhoto = actions.photoBike;
  const top = document.createElement('div');
  top.className = 'v3-top';
  const nav = document.createElement('nav');
  nav.className = 'gr-groups';
  nav.setAttribute('aria-label', S('navAria'));
  // Dé général à côté des rubriques : tout tiré ensemble (tenue, personnage, vélo, coloris, roues, home trainer).
  const navRow = document.createElement('div');
  navRow.className = 'v3-navrow';
  const allDice = diceButton(S('diceAll'));
  allDice.onclick = () => {
    void (async () => {
      await randomKit();
      await randomCharacter();
      await randomBike(true);
      randomTrainer();
    })().catch(report);
  };
  // Page de gestion des objets V3 (masquer des articles, vélos ou roues du garage et des tirages).
  const adminButton = document.createElement('button');
  adminButton.type = 'button';
  adminButton.className = 'v3-admin-open';
  adminButton.innerHTML = V3_ICON.admin;
  adminButton.title = S('admin');
  adminButton.setAttribute('aria-label', S('admin'));
  adminButton.onclick = () => { void openV3Admin(actions.photo).catch(report); };
  // Montré seulement en développement ou au compte administrateur.
  adminButton.hidden = true;
  void canManageV3().then(allowed => { adminButton.hidden = !allowed; });
  navRow.append(nav, adminButton, allDice);
  top.append(navRow);
  const panel = document.createElement('div');
  panel.className = 'ar-v3-garage';
  const sections = new Map<string, { head: HTMLElement; section: HTMLElement; button: HTMLButtonElement }>();
  const status = document.createElement('output');
  status.className = 'v3-status';
  status.setAttribute('role', 'status');
  const report = (error: unknown) => { status.textContent = error instanceof Error ? error.message : String(error); };
  let equipment = readV3Equipment();
  // Essai d'une pièce venue de la page Progression (voir `reveal`).
  let trialTimer: ReturnType<typeof setInterval> | undefined;
  let trying = false;
  function apply(value: V3Equipment) {
    stopTrial();
    equipment = value;
    // L'affichage d'abord, l'enregistrement ensuite : une persistance qui échoue ne doit pas empêcher le
    // coureur de changer (sexe, corpulence, vélo, couleurs passent tous par ici).
    actions.equipment(equipment);
    saveV3Equipment(equipment);
    // Effet sur la route et fiches de profil : un incident ici ne doit pas empêcher l'appelant de remettre
    // les boutons et la liste à jour (sinon Silhouette, Corps et le choix du vélo semblaient sans effet).
    try { updateEffect(); } catch (error) { report(error); }
    try { profiles.sync(); } catch (error) { report(error); }
  }
  // Profils de coureur (tout l'équipement sous un nom), en tête du panneau, visibles dans chaque rubrique.
  const profiles = createProfilesCard({
    current: () => equipment,
    load: value => {
      apply(availableV3Equipment(value));
      refreshAll();
    },
  });
  top.append(profiles.element);
  /**
   * Effet du vélo et des accessoires sur la sortie (poids, traînée) d'après leurs caractéristiques dans le catalogue :
   * affiché sous la fiche du vélo et enregistré pour la prochaine sortie en style V3.
   */
  let gearItems: V3Gear[] = [];
  // Panneau « Effet sur la route » des garages Réel et Poly (barres Aéro, Légèreté, Chemins, gains à mêmes watts),
  // pour le vélo V3 roulé : placé par l'atelier à gauche du panneau, comme dans les autres styles.
  const road = document.createElement('aside');
  road.className = 'gr-road';
  road.setAttribute('aria-label', S('roadAria'));
  // Poids changé dans « Mensurations » (pied du garage) : effet sur la route recalculé une fois le réglage enregistré.
  document.addEventListener('change', event => {
    const id = (event.target as HTMLElement | null)?.id;
    if (id === 'm-mass' || id === 'm-ftp') setTimeout(updateEffect, 0);
  });
  function updateEffect() {
    if (!catalogBikes.length) return;
    const effect = v3BikeEffect(equipment, catalogBikes, gearItems, catalogWheels);
    saveV3BikeSetup(effect.setup);
    const rider = loadSettings();
    const html = document.createElement('template');
    html.innerHTML = roadEffectHtml(effect.setup, rider.massKg, rider.ftpWatts);
    road.replaceChildren(...(html.content.firstElementChild?.childNodes ?? []));
    const kg = (value: number) => value.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const drag = Math.round(effect.dragPct * 10) / 10;
    effectLine.textContent = fill(S('effectLine'), { kg: kg(effect.setup.massKg), drag: (drag > 0 ? '+' : '') + drag.toLocaleString(locale()) });
    effectLine.title = fill(S('effectTitle'), { bike: kg(effect.bikeKg), gear: kg(effect.gearKg), tyre: S(effect.setup.tyre === 'mtb' ? 'tyreMtb' : effect.setup.tyre === 'gravel' ? 'tyreGravel' : 'tyreRoad') });
  }
  function sectionFor(id: string, title: string, icon: string) {
    const head = document.createElement('div');
    head.className = 'v3-head';
    const section = document.createElement('section');
    section.id = 'v3-garage-' + id;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'gr-group';
    button.innerHTML = icon;
    const name = document.createElement('span');
    name.textContent = title;
    button.append(name);
    button.setAttribute('aria-controls', section.id);
    // Rubrique ouverte : un nouveau clic la referme (garage replié sur son en-tête).
    button.onclick = () => show(opened === id ? null : id);
    nav.append(button);
    top.append(head);
    panel.append(section);
    sections.set(id, { head, section, button });
    return { head, section };
  }
  let opened: string | null = null;
  function show(id: string | null) {
    stopTrial();
    opened = id;
    for (const [key, { head, section, button }] of sections) {
      const on = key === id;
      head.hidden = section.hidden = !on;
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', String(on));
    }
    status.textContent = '';
    actions.bareHead?.(id === 'character' && characterType === 'HAIR');
    // Comme dans les garages Réel et Poly : pas d'effet sur la route pour le visage et le corps.
    road.hidden = !id || id === 'character';
    panel.parentElement?.scrollTo({ top: 0 });
    // Chaque menu s'ouvre sur l'équipement porté (famille ou marque dépliée, article visible).
    if (id === 'kit') openKit();
    if (id === 'character') openCharacter();
    if (id === 'bikes') foldBikes();
  }

  // Ordre des rubriques : Personnage, Tenue, Vélo.
  const character = sectionFor('character', S('character'), V3_ICON.face);
  const kit = sectionFor('kit', S('kit'), V3_ICON.tenue);
  const bikes = sectionFor('bikes', S('bike'), V3_ICON.bike);
  const wardrobeActions = {
    equipment: apply, report, photo: actions.photo, sex: actions.sex,
    // Article choisi : il clignote en jaune sur le coureur (même retour visuel que dans la Bêta).
    highlight: (item: V3Gear) => actions.highlight?.({ kind: 'gear', item }),
    tryOn: (item: V3Gear) => startTrial({ ...equipment, kit: { ...equipment.kit, [item.type]: { id: item.id, color: 0 } } }),
  };
  // Personnage › Cheveux : tête nue pour voir la coiffure (le casque revient dans les autres catégories et rubriques).
  let characterType = '';
  const characterActions = { ...wardrobeActions, view: (type: string) => { characterType = type; actions.bareHead?.(type === 'HAIR'); } };
  const kitWardrobe = addWardrobe(kit.head, kit.section, () => equipment, wardrobeActions);
  const openKit = kitWardrobe.open;
  // Dé de la tenue seule, à droite des emplacements (maillot, casque, gants…), comme ceux du personnage et du vélo.
  const kitDice = diceButton(S('diceKit'));
  kitDice.onclick = () => { void randomKit().catch(report); };
  const kitSlots = kit.head.querySelector<HTMLElement>('.gr-slots');
  if (kitSlots) {
    const kitRow = document.createElement('div');
    kitRow.className = 'v3-navrow';
    kitSlots.replaceWith(kitRow);
    kitRow.append(kitSlots, kitDice);
  } else kit.head.prepend(kitDice);
  // En tête du choix du personnage, avant les catégories : silhouette puis corps, en boutons segmentés.
  const identity = document.createElement('div');
  identity.className = 'v3-identity';
  const sexField = document.createElement('div');
  sexField.className = 'field';
  const sexSeg = document.createElement('div');
  sexSeg.className = 'mm-seg';
  sexSeg.setAttribute('role', 'radiogroup');
  sexSeg.setAttribute('aria-label', S('silhouette'));
  // Homme ou femme ; sans choix enregistré, la silhouette effective (celle du profil) est cochée.
  const sexes: Array<['male' | 'female', string]> = [['male', S('man')], ['female', S('woman')]];
  function showSex() {
    const current = equipment.sex ?? actions.sex?.() ?? 'male';
    for (const button of sexSeg.querySelectorAll<HTMLButtonElement>('button')) {
      const on = button.dataset.v3Sex === current;
      button.classList.toggle('on', on);
      button.setAttribute('aria-checked', String(on));
    }
  }
  for (const [value, text] of sexes) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.dataset.v3Sex = value;
    button.textContent = text;
    button.onclick = () => {
      apply({ ...equipment, sex: value });
      showSex();
      showBody();
      kitWardrobe.refresh();
      characterWardrobe.refresh();
    };
    sexSeg.append(button);
  }
  sexField.append(S('silhouette'));
  // Silhouettes : standard, mince, fort (le corps fort n'existe que pour le coureur).
  const bodyField = document.createElement('div');
  bodyField.className = 'field';
  const bodySeg = document.createElement('div');
  bodySeg.className = 'mm-seg';
  bodySeg.setAttribute('role', 'radiogroup');
  bodySeg.setAttribute('aria-label', S('body'));
  const bodies: Array<[V3Body, string]> = [['standard', S('bodyStandard')], ['skinny', S('bodySkinny')], ['big', S('bodyBig')]];
  // Corps par défaut selon l'IMC (Mensurations) tant qu'aucun n'est choisi ; un bouton y revient après un choix.
  const bodyHint = document.createElement('small');
  bodyHint.className = 'v3-body-hint';
  const bodyAuto = document.createElement('button');
  bodyAuto.type = 'button';
  bodyAuto.className = 'v3-link';
  bodyAuto.textContent = S('bodyAuto');
  bodyAuto.onclick = () => { const { body: _, ...rest } = equipment; apply(rest); showBody(); };
  function showBody() {
    const female = (actions.sex?.() ?? equipment.sex) === 'female';
    const chosen = resolvedBody(equipment, female ? 'female' : 'male');
    for (const button of bodySeg.querySelectorAll<HTMLButtonElement>('button')) {
      button.hidden = female && button.dataset.v3Body === 'big';
      const on = button.dataset.v3Body === chosen;
      button.classList.toggle('on', on);
      button.setAttribute('aria-checked', String(on));
    }
    const bmi = riderBmi();
    const value = bmi === undefined ? '' : fill(S('bmiValue'), { v: bmi.toLocaleString(locale()) });
    bodyHint.replaceChildren(equipment.body ? value + (value ? ' · ' : '') : fill(S('byBmi'), { v: value || S('bmi') }), ...(equipment.body ? [bodyAuto] : []));
  }
  // Poids ou taille changés dans « Mensurations » : le corps par défaut suit.
  document.addEventListener('change', event => {
    const id = (event.target as HTMLElement | null)?.id;
    if (id !== 'm-mass' && id !== 'm-height') return;
    setTimeout(() => {
      // Corps choisi à la main : il reste (c'est un choix), sinon le corps suit le nouvel IMC.
      showBody();
      if (!equipment.body) actions.equipment(equipment);
    }, 0);
  });
  for (const [body, text] of bodies) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.dataset.v3Body = body;
    button.textContent = text;
    button.onclick = () => { apply({ ...equipment, body }); showBody(); };
    bodySeg.append(button);
  }
  bodyField.append(S('body'), bodySeg, bodyHint);
  // Personnage au hasard : corps, tête, coiffure et couleur, barbe ; la silhouette choisie est gardée.
  const sexNow = () => equipment.sex ?? actions.sex?.() ?? 'male';
  async function randomCharacter(): Promise<void> {
    const items = (await getV3Gear()).filter(item => v3Shown('gear', item.id));
    const sex = sexNow();
    const fits = (item: V3Gear, type: string) => item.type === type && itemFits(item, sex);
    const kit = { ...equipment.kit };
    const wear = (type: string, item: V3Gear | undefined) => {
      if (item) kit[type] = { id: item.id, color: 0 };
      else delete kit[type];
    };
    wear('HEAD_TYPE', pick(items.filter(item => fits(item, 'HEAD_TYPE'))));
    // Toujours des cheveux (« Clean Shaven » écarté) ; barbe une fois sur deux pour le coureur.
    wear('HAIR', pick(items.filter(item => fits(item, 'HAIR') && !/clean shaven/i.test(item.variant))));
    const beards = items.filter(item => fits(item, 'FACIAL_HAIR') && !/clean shaven/i.test(item.variant));
    // Barbe une fois sur deux ; sinon « sans barbe » (sinon la moustache d'origine du visage resterait).
    const shaven = items.find(item => item.type === 'FACIAL_HAIR' && /clean shaven/i.test(item.variant));
    wear('FACIAL_HAIR', sex === 'male' && Math.random() < 0.5 ? pick(beards) : shaven);
    const bodies: V3Body[] = sex === 'male' ? ['standard', 'standard', 'skinny', 'big'] : ['standard', 'standard', 'skinny'];
    const hairColor = Math.floor(Math.random() * (V3_HAIR_COLORS.length - 1)); // le bleu reste un choix délibéré
    apply({ ...equipment, sex, kit, body: pick(bodies), hairColor, beardColor: Math.random() < 0.8 ? hairColor : Math.floor(Math.random() * 5), hairTint: undefined, beardTint: undefined });
    showSex();
    showBody();
    characterWardrobe.refresh();
  }
  const HELMET_COSTUME = /GarminUnbound|HelmetBowl|80sHelmet|Neokyo|BigSpin|OnBoarding/i;
  // Tenue au hasard (dé général et dé de la tenue) : maillot, casque, gants, chaussettes et chaussures, lunettes deux fois sur trois.
  async function randomKit(): Promise<void> {
    // Toute la tenue, verrouillée comprise (choix de l'utilisateur du 23/11) : au niveau 1, il n'y avait ni lunettes ni
    // gants, une seule paire de chaussures et deux de chaussettes, et le dé semblait ne rien changer.
    const items = (await getV3Gear()).filter(item => v3Shown('gear', item.id));
    const sex = sexNow();
    const kit = { ...equipment.kit };
    for (const type of ['CYCLING_JERSEY', 'HEAD_GEAR', 'GLASSES', 'GLOVES', 'SOCKS', 'CYCLING_SHOES']) {
      // Casque : un vrai casque de vélo (ni casquette, bandeau ou écouteurs, ni déguisement comme le T-Rex de Garmin Unbound).
      const pool = items.filter(item => item.type === type && itemFits(item, sex) && !/^none$/i.test(item.variant)
        && allowedWardrobeGear(item)
        && (type !== 'HEAD_GEAR' || (item.hairGeom === undefined && !HELMET_COSTUME.test(item.variant))));
      // Toujours une autre pièce que celle portée.
      const others = pool.filter(item => item.id !== equipment.kit?.[type]?.id);
      const choice = pick(others.length ? others : pool);
      if (choice && (type !== 'GLASSES' || Math.random() < 2 / 3)) kit[type] = { id: choice.id, color: Math.floor(Math.random() * Math.max(1, choice.colors.length)) };
      else delete kit[type];
    }
    apply({ ...equipment, kit, sockHeight: pick<V3SockHeight>(['low', 'mid', 'high']) });
    kitWardrobe.refresh();
  }
  const dice = diceButton(S('diceCharacter'));
  dice.onclick = () => { void randomCharacter().catch(report); };
  const sexRow = document.createElement('div');
  sexRow.className = 'v3-sexrow';
  sexRow.append(sexSeg, dice);
  sexField.append(sexRow);
  identity.append(sexField, bodyField);
  character.head.append(identity);
  showSex();
  const characterWardrobe = addWardrobe(character.head, character.section, () => equipment, characterActions, true);
  const openCharacter = () => { characterWardrobe.open(); showSex(); showBody(); };

  // Vélo : fiche du vélo équipé (vignette, coloris, teinte), posture, puis le catalogue par type et par marque.
  const focus = document.createElement('div');
  focus.className = 'v3-bikefocus';
  const focusText = document.createElement('div');
  focusText.className = 'mm-bike-txt';
  const focusName = document.createElement('b');
  const focusType = document.createElement('small');
  const effectLine = document.createElement('small');
  effectLine.className = 'v3-effect';
  focusText.append(focusName, focusType, effectLine);
  focus.append(bikeIcon(undefined, true), focusText);
  bikes.section.append(focus);
  // Teinte des coloris réglables : fait tourner les couleurs de la peinture (noir, gris et blanc restent).
  // Proposée avec les coloris, sous le vélo choisi dans la liste.
  const hue = createHueControl(value => apply({ ...equipment, hue: value }), S(REAL_V3 ? 'paintTint' : 'mainColour'),
    REAL_V3 ? undefined : S('mainColourHint'));
  if (!REAL_V3) hue.field.title = S('hueTitle');
  // Réglages du vélo équipé, regroupés dans une carte : une ligne par réglage (posture, roues, home trainer).
  const settingsCard = document.createElement('div');
  settingsCard.className = 'v3-settings';
  bikes.section.append(settingsCard);
  // Coloris et teinte du vélo équipé, toujours accessibles (première ligne des réglages).
  const colorRow = document.createElement('div');
  colorRow.className = 'v3-color-row';
  colorRow.hidden = true;
  settingsCard.append(colorRow);
  const ride = document.createElement('div');
  ride.className = 'v3-ride';
  const poses = select(ride, S('posture'));
  poses.dataset.v3Posture = '';
  let poseType: string | undefined;
  function showPostures(bike: string, reset = false): void {
    const type = catalogBikes.find(row => row.id === bike)?.type
      ?? ({ 'base-tt': 'chrono', 'base-gravel': 'gravel', 'base-mtb': 'vtt' } as Record<string, string>)[bike] ?? 'route';
    if (poseType === type && !reset) return;
    poseType = type;
    const options = atelierPostures(type);
    poses.closest('label')!.hidden = options.length === 0;
    poses.replaceChildren(...options.map(({ clip, label }) => new Option(label, clip)));
    actions.pose(options[0]?.clip);
  }
  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'gr-sub v3-play';
  play.title = S('pedalTitle');
  function setPlaying(on: boolean): void {
    play.setAttribute('aria-pressed', String(on));
    play.classList.toggle('on', on);
    play.textContent = S(on ? 'pause' : 'pedal');
    actions.playing(on);
  }
  play.onclick = () => setPlaying(play.getAttribute('aria-pressed') === 'false');
  function resetRide(): void {
    profiles.close();
    showPostures(equipment.bike, true);
    setPlaying(true);
  }
  ride.append(play);
  settingsCard.append(ride);
  // Roues (les pneus sont inclus). Même présentation que la liste des
  // vélos : intitulé repliable (paire montée), puis lignes avec vignette, marques repliées sauf celle de la paire montée.
  const wheelField = document.createElement('div');
  wheelField.className = 'field';
  wheelField.hidden = true;
  const wheelToggle = document.createElement('button');
  wheelToggle.type = 'button';
  wheelToggle.className = 'v3-fold v3-setting-toggle';
  wheelToggle.setAttribute('aria-expanded', 'false');
  const wheelName = document.createElement('span');
  wheelToggle.append(S('wheels'), wheelName);
  const wheelList = document.createElement('div');
  wheelList.className = 'mm-bikelist v3-wheels';
  wheelList.hidden = true;
  wheelToggle.onclick = () => {
    wheelList.hidden = !wheelList.hidden;
    wheelToggle.setAttribute('aria-expanded', String(!wheelList.hidden));
    showWheels();
  };
  wheelField.append(wheelToggle, wheelList);
  settingsCard.append(wheelField);
  const openWheelBrands = new Set<string>();
  const wheelLabel = (wheel: V3Wheel) => wheel.name.toLowerCase().startsWith(wheel.brand.toLowerCase()) ? wheel.name : wheel.brand + ' ' + wheel.name;
  function wheelIcon(wheel: V3Wheel | undefined): HTMLElement {
    if (!wheel?.preview) {
      const empty = document.createElement('span');
      empty.className = 'mm-bikeicon v3-wheelicon';
      empty.innerHTML = V3_ICON.bike;
      // Pas d'icône dans le catalogue : roue photographiée au studio quand la ligne devient visible.
      const photo = actions.photoWheel;
      if (wheel && photo) {
        const take = () => {
          void photo(wheel.id, () => onScreen(empty)).then(url => {
            const image = document.createElement('img');
            image.className = empty.className;
            image.src = url;
            image.alt = '';
            empty.replaceWith(image);
          }).catch(() => { if (empty.isConnected) whenVisible(empty, take); });
        };
        whenVisible(empty, take);
      }
      return empty;
    }
    const image = document.createElement('img');
    image.className = 'mm-bikeicon v3-wheelicon';
    image.src = v3Resource('wheel/' + wheel.id + '.png');
    image.loading = 'lazy';
    image.decoding = 'async';
    image.alt = '';
    return image;
  }
  function showWheels() {
    const bike = catalogBikes.find(row => row.id === equipment.bike);
    const level = playerLevel();
    // Toutes les roues ; celles pas encore gagnées (progression Beta, levels.ts) portent un cadenas et s'essaient.
    const offered = wheelsFor(bike?.type, catalogWheels).filter(wheel => v3Shown('wheel', wheel.id))
      .sort((a, b) => a.brand.localeCompare(b.brand, 'fr') || a.name.localeCompare(b.name, 'fr', { numeric: true }));
    wheelField.hidden = !offered.length;
    const current = mountedWheel(equipment, bike, catalogWheels);
    const origin = bike?.wheels?.id ? catalogWheels.find(wheel => wheel.id === bike.wheels?.id) : undefined;
    wheelName.textContent = current ? wheelLabel(current) : S('stock');
    if (wheelList.hidden) return;
    const owned = new Set(loadProgress().owned);
    // Poids et traînée de la paire par rapport aux roues d'origine du vélo.
    const versus = (wheel: V3Wheel) => {
      const own = bike?.wheels;
      const kind = S(wheel.kind === 'gravel' ? 'typeGravel' : 'typeRoute');
      if (!own && !wheel.realTune) return kind + ' · ' + wheel.weightG.toLocaleString(locale()) + ' g';
      const grams = Math.round(wheel.weightG - (wheel.realTune ? 0 : own?.weightG ?? 0));
      const drag = Math.round((wheel.cdaBias - (wheel.realTune ? 0 : own?.cdaBias ?? 0)) / DEFAULT_BIKE.cda * 1000) / 10;
      return kind + ' · ' + (grams > 0 ? '+' : '') + grams.toLocaleString(locale()) + ' g · ' + S('drag') + ' ' + (drag > 0 ? '+' : '') + drag.toLocaleString(locale()) + ' %';
    };
    const row = (wheel: V3Wheel | undefined, name: string, detail: string) => {
      const on = current?.id === wheel?.id;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'mm-bike' + (on ? ' on' : '');
      button.setAttribute('aria-pressed', String(on));
      const text = document.createElement('span');
      text.className = 'mm-bike-txt';
      const title = document.createElement('b');
      title.textContent = name;
      const sub = document.createElement('small');
      sub.textContent = detail;
      text.append(title, sub);
      const side = document.createElement('span');
      side.className = 'mm-bike-side';
      if (on) side.innerHTML = '<span class="mm-bike-state">' + S('equipped') + '</span>';
      if (wheel) button.dataset.v3Wheel = wheel.id;
      const need = wheel && !wheel.realTune ? wheelLevel(wheel, catalogWheels) : 0;
      if (need > level || (wheel?.realTune && !owned.has(wheel.id))) {
        button.classList.add('locked');
        const note = wheel?.realTune ? S('racePurchase') : fill(S('lockState'), { need });
        side.innerHTML = '<span class="mm-bike-state v3-locked">' + V3_LOCK + ' ' + note + '</span>';
        button.title = note;
      }
      button.append(wheelIcon(wheel ?? origin), text, side);
      button.onclick = () => {
        apply({ ...equipment, wheels: wheel?.id });
        showWheels();
      };
      return button;
    };
    const rows: HTMLElement[] = [row(undefined, S('stock'), origin ? fill(S('stockWith'), { name: wheelLabel(origin) }) : S('stockWithout'))];
    for (const brand of [...new Set(offered.map(wheel => wheel.brand))]) {
      const own = offered.filter(wheel => wheel.brand === brand);
      const heading = document.createElement('h5');
      heading.className = 'mm-bl-brand';
      const count = document.createElement('span');
      count.textContent = String(own.length);
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'v3-fold';
      toggle.setAttribute('aria-expanded', String(openWheelBrands.has(brand)));
      toggle.append(brand, count);
      toggle.onclick = () => {
        if (openWheelBrands.has(brand)) openWheelBrands.delete(brand);
        else { openWheelBrands.clear(); openWheelBrands.add(brand); }
        showWheels();
      };
      heading.append(toggle);
      rows.push(heading);
      if (openWheelBrands.has(brand)) rows.push(...own.map(wheel => row(wheel, wheelLabel(wheel), versus(wheel))));
    }
    wheelList.replaceChildren(...rows);
  }
  // Home trainer du garage (ceux du jeu) : le vélo V3 est monté dessus, roue arrière retirée.
  const trainerField = document.createElement('div');
  trainerField.className = 'field';
  const trainers = document.createElement('div');
  trainers.className = 'v3-inline-colors v3-trainers';
  trainers.setAttribute('role', 'radiogroup');
  trainers.setAttribute('aria-label', S('trainer'));
  const trainerOptions: Array<[string | null, string]> = [
    [null, S('none')], ...COSMETICS.filter(item => item.slot === 'trainer').map(item => [item.id, tx(item.name[getLang() === 'fr' ? 'fr' : 'en'])] as [string, string]),
  ];
  // Replié par défaut : l'intertitre montre le home trainer choisi.
  const trainerToggle = document.createElement('button');
  trainerToggle.type = 'button';
  trainerToggle.className = 'v3-fold v3-setting-toggle';
  trainerToggle.setAttribute('aria-expanded', 'false');
  const trainerName = document.createElement('span');
  trainerToggle.append(S('trainer'), trainerName);
  trainers.hidden = true;
  trainerToggle.onclick = () => {
    trainers.hidden = !trainers.hidden;
    trainerToggle.setAttribute('aria-expanded', String(!trainers.hidden));
  };
  function showTrainer() {
    const current = equipment.trainer === undefined ? DEFAULT_TRAINER : equipment.trainer;
    trainerName.textContent = trainerOptions.find(([id]) => id === current)?.[1] ?? '';
    trainers.querySelectorAll<HTMLButtonElement>('button').forEach((button, i) => {
      const on = trainerOptions[i]?.[0] === current;
      button.classList.toggle('on', on);
      button.setAttribute('aria-checked', String(on));
    });
  }
  for (const [id, name] of trainerOptions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'gr-sub';
    button.setAttribute('role', 'radio');
    button.textContent = name;
    button.onclick = () => { apply({ ...equipment, trainer: id }); showTrainer(); };
    trainers.append(button);
  }
  trainerField.append(trainerToggle, trainers);
  settingsCard.append(trainerField);
  showTrainer();
  // Compteur du cintre : affiché ou masqué avec son support.
  const computerField = document.createElement('div');
  computerField.className = 'field';
  const computerSeg = document.createElement('div');
  computerSeg.className = 'mm-seg';
  computerSeg.setAttribute('role', 'radiogroup');
  computerSeg.setAttribute('aria-label', S('computer'));
  function showComputer() {
    const on = equipment.computer !== false;
    for (const button of computerSeg.querySelectorAll<HTMLButtonElement>('button')) {
      const selected = (button.dataset.v3Computer === 'on') === on;
      button.classList.toggle('on', selected);
      button.setAttribute('aria-checked', String(selected));
    }
  }
  for (const [value, text] of [[true, S('computerOn')], [false, S('computerOff')]] as Array<[boolean, string]>) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.dataset.v3Computer = value ? 'on' : 'off';
    button.textContent = text;
    button.onclick = () => { apply({ ...equipment, computer: value }); showComputer(); };
    computerSeg.append(button);
  }
  computerField.append(S('computer'), computerSeg);
  settingsCard.append(computerField);
  showComputer();
  const catalogTitle = document.createElement('h4');
  catalogTitle.className = 'v3-subtitle ab-section';
  catalogTitle.textContent = S('catalog');
  // Choix du type de vélo : une rangée de chips (le menu déroulant passait inaperçu dans la ligne de
  // recherche), et la liste des marques reste repliée tant qu'on n'en ouvre pas une.
  const types = document.createElement('div');
  types.className = 'mm-seg v3-typechips';
  types.setAttribute('role', 'radiogroup');
  types.setAttribute('aria-label', S('bikeType'));
  const searchBike = document.createElement('input');
  searchBike.type = 'search';
  searchBike.placeholder = S('searchBike');
  searchBike.setAttribute('aria-label', searchBike.placeholder);
  const list = document.createElement('div');
  list.className = 'mm-bikelist';
  // Catalogue en cours de lecture : la liste l'annonce, au lieu de paraître vide à l'arrivée.
  const loadingHint = document.createElement('p');
  loadingHint.className = 'mm-hint';
  loadingHint.textContent = S('loadingCatalog');
  list.append(loadingHint);
  // Vélo au hasard, avec un coloris au hasard.
  const bikeDice = diceButton(S('diceBike'));
  bikeDice.onclick = () => { void randomBike().catch(report); };
  const searchRow = document.createElement('div');
  searchRow.className = 'v3-searchrow v3-catalog-row';
  searchRow.append(searchBike, bikeDice);
  bikes.section.append(catalogTitle, types, searchRow, list);

  panel.append(status);

  let catalogBikes: V3Bike[] = [];
  let catalogWheels: V3Wheel[] = [];
  let bikeType = 'all';
  function showFocus() {
    const bike = catalogBikes.find(row => row.id === equipment.bike);
    focus.firstElementChild?.replaceWith(bikeIcon(bike, true));
    focusName.textContent = bike ? bikeName(bike) : equipment.bike;
    focusType.textContent = bike ? typeLabel(bike.type) : '';
    showPostures(equipment.bike);
  }
  const openBrands = new Set<string>();
  function fillBikes() {
    const query = searchBike.value.trim().toLowerCase();
    const level = playerLevel();
    // Tous les vélos ; ceux pas encore gagnés (progression Beta, levels.ts) portent un cadenas et s'essaient.
    const earned = catalogBikes;
    const counts = new Map<string, number>();
    for (const bike of earned) counts.set(bike.type, (counts.get(bike.type) ?? 0) + 1);
    const known = BIKE_TYPES.filter(([id]) => counts.has(id));
    const other = [...counts.keys()].filter(id => !BIKE_TYPES.some(([type]) => type === id)).map(id => [id, id] as [string, string]);
    const options: Array<[string, string]> = [['all', getLang() === 'fr' ? 'Tous' : tx('All')],
      ...[...known, ...other].map(([id, label]): [string, string] =>
        [id, BIKE_TYPES.some(([type]) => type === id) ? typeLabel(id) : label])];
    // Le type demandé peut avoir disparu (recherche, catalogue) : on retombe sur « Tous ».
    if (!options.some(([id]) => id === bikeType)) bikeType = 'all';
    // Les libellés portent les effectifs : on reconstruit quand ils changent (pas seulement leur nombre).
    const signature = options.map(([id, label]) => id + '=' + label).join('|');
    if (types.dataset.signature !== signature) {
      types.dataset.signature = signature;
      types.replaceChildren(...options.map(([id, label]) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.setAttribute('role', 'radio');
        chip.dataset.v3Type = id;
        chip.textContent = label;
        chip.onclick = () => { bikeType = id; fillBikes(); };
        return chip;
      }));
    }
    for (const chip of types.querySelectorAll<HTMLButtonElement>('button')) {
      const selected = chip.dataset.v3Type === bikeType;
      chip.classList.toggle('on', selected);
      chip.setAttribute('aria-checked', String(selected));
    }
    const shown = earned
      .filter(bike => v3Shown('bike', bike.id))
      .filter(bike => bikeType === 'all' || bike.type === bikeType)
      .filter(bike => (bike.brand + ' ' + bike.name + ' ' + typeLabel(bike.type)).toLowerCase().includes(query))
      .sort((a, b) => a.brand.localeCompare(b.brand, 'fr') || bikeName(a).localeCompare(bikeName(b), 'fr'));
    const rows: HTMLElement[] = [];
    let brand: string | undefined;
    for (const bike of shown) {
      if (bike.brand !== brand) {
        brand = bike.brand;
        const title = document.createElement('h5');
        title.className = 'mm-bl-brand';
        const count = document.createElement('span');
        count.textContent = String(shown.filter(row => row.brand === bike.brand).length);
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'v3-fold';
        toggle.setAttribute('aria-expanded', String(!!query || openBrands.has(bike.brand)));
        toggle.append(brand || S('noBrand'), count);
        const name = bike.brand;
        toggle.onclick = () => {
          // Une seule marque ouverte à la fois : en ouvrir une ferme les autres.
          if (openBrands.has(name)) openBrands.delete(name);
          else { openBrands.clear(); openBrands.add(name); }
          fillBikes();
        };
        title.append(toggle);
        rows.push(title);
      }
      if (!query && !openBrands.has(bike.brand)) continue;
      const on = bike.id === equipment.bike;
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'mm-bike' + (on ? ' on' : '');
      row.dataset.v3Bike = bike.id;
      row.setAttribute('aria-pressed', String(on));
      const text = document.createElement('span');
      text.className = 'mm-bike-txt';
      const name = document.createElement('b');
      name.textContent = bikeName(bike);
      const sub = document.createElement('small');
      sub.textContent = typeLabel(bike.type);
      text.append(name, sub);
      const side = document.createElement('span');
      side.className = 'mm-bike-side';
      if (on) side.innerHTML = '<span class="mm-bike-state">' + S('equipped') + '</span>';
      const need = bikeLevel(bike, catalogBikes);
      if (need > level) {
        row.classList.add('locked');
        const note = fill(S('lockState'), { need });
        side.innerHTML = '<span class="mm-bike-state v3-locked">' + V3_LOCK + ' ' + note + '</span>';
        row.title = note;
      }
      row.append(bikeIcon(bike), text, side);
      row.onclick = () => choose(bike.id);
      rows.push(row);
    }
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'mm-hint';
      empty.textContent = S('noBike');
      rows.push(empty);
    }
    list.replaceChildren(...rows);
    // Coloris et teinte du vélo équipé, sous sa ligne (si sa marque est dépliée).
    void showInlineColors(equipment.bike);
  }
  /** Vélo au hasard ; le dé général se limite aux vélos de route, gravel, chrono et VTT. */
  /**
   * Vélo au hasard : modèle, coloris et roues (d'origine deux fois sur cinq ; sinon une paire de la famille du vélo,
   * gravel ou route), appliqués d'un coup (un seul chargement du vélo).
   */
  async function randomBike(usual = false): Promise<void> {
    const catalog = await getV3Catalog();
    const list = catalog.bikes.filter(row => v3Shown('bike', row.id));
    const pool = usual ? list.filter(row => ['route', 'gravel', 'chrono', 'vtt'].includes(row.type)) : list;
    // Toujours un autre vélo que celui monté (peu de vélos au début : sinon le dé semblait sans effet).
    const others = pool.filter(row => row.id !== equipment.bike);
    const bike = pick(others.length ? others : pool);
    if (!bike) return;
    const { colors: options } = await getV3Colors(bike.id).catch(() => ({ colors: [] as V3Color[] }));
    const offered = wheelsFor(bike.type, catalog.wheels ?? []).filter(wheel => v3Shown('wheel', wheel.id) && wheel.kind === (bike.type === 'gravel' ? 'gravel' : 'route'));
    const wheels = offered.length && Math.random() < 0.6 ? pick(offered)?.id : undefined;
    const color = options.length > 1 ? Math.floor(Math.random() * options.length) : 0;
    apply({ ...equipment, bike: bike.id, color, hue: undefined, livery: options[color]?.livery, wheels });
    showFocus();
    fillBikes();
    showWheels();
  }
  /** Home trainer au hasard parmi ceux du jeu (dé général). */
  function randomTrainer(): void {
    // Toujours un autre home trainer que celui installé.
    const all = trainerOptions.map(([id]) => id).filter((id): id is string => !!id);
    const others = all.filter(id => id !== equipment.trainer);
    const trainer = pick(others.length ? others : all);
    if (!trainer) return;
    apply({ ...equipment, trainer });
    showTrainer();
  }
  /** Coloris (s'il y en a plusieurs) et teinte (coloris réglable) du vélo équipé, en tête des réglages. */
  let inlineFor = '';
  function markInline() {
    const name = colorRow.querySelector('.v3-paint-name');
    colorRow.querySelectorAll<HTMLButtonElement>('button[role="radio"]').forEach((button, i) => {
      const on = button.dataset.livery ? button.dataset.livery === (equipment.livery ?? 'stock') : i === equipment.color;
      button.classList.toggle('on', on);
      button.setAttribute('aria-checked', String(on));
      if (name && on) name.textContent = button.getAttribute('aria-label');
    });
  }
  /**
   * Couleur d'un coloris du vélo (pastille, dégradé du réglage de teinte). En style Réel les coloris sont
   * génériques : la couleur est celle du coloris, sans texture à interroger.
   */
  const swatchOf = (id: string, index: number): Promise<Rgb | undefined> => {
    const choice = REAL_V3 ? V3_BIKE_COLORS[index] : undefined;
    return choice?.swatch ? Promise.resolve(paintColor(choice.swatch)) : bikeSwatch(id, index);
  };
  async function showInlineColors(id: string) {
    inlineFor = id;
    if (REAL_V3) colorRow.hidden = true;
    const options = (await getV3Colors(id).catch((error: unknown) => { report(error); return { colors: [] as V3Color[] }; })).colors;
    if (inlineFor !== id || equipment.bike !== id) return;
    if (REAL_V3 && !options.length) {
      colorRow.hidden = true;
      colorRow.replaceChildren();
      return;
    }
    // En Bêta, un coloris de catalogue sans teinte réglable reste indiqué par son nom.
    colorRow.hidden = false;
    if (options.length <= 1 && options[0]?.hue === undefined) {
      const only = document.createElement('div');
      only.className = 'v3-setting-line';
      const name = document.createElement('b');
      name.textContent = options[0]?.name && options[0].name !== 'Default' ? options[0].name : S('stock');
      only.append(S('colourway'), name);
      only.title = S('onlyColour');
      colorRow.replaceChildren(only);
      return;
    }
    const title = document.createElement('div');
    title.className = 'v3-color-title';
    title.textContent = S('colourway');
    if (REAL_V3) {
      title.classList.add('v3-paint-heading');
      const current = document.createElement('span');
      current.className = 'v3-paint-name';
      title.append(current);
    }
    // Pastille de couleur de chaque coloris (couleur dominante de sa peinture), noms du catalogue souvent peu parlants.
    const dot = (index: number) => {
      const swatch = document.createElement('i');
      swatch.className = 'v3-color-dot';
      void swatchOf(id, index).then(color => {
        if (color) swatch.style.background = css(color);
        else swatch.classList.add('neutral');
      });
      return swatch;
    };
    const box = document.createElement('div');
    box.className = REAL_V3 && !options[0]?.livery ? 'v3-paint-swatches' : 'v3-inline-colors';
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', S('colourway'));
    function showHue() {
      const index = equipment.color;
      const option = options[index];
      const base = REAL_V3 && option?.swatch ? paintColor(option.swatch) : undefined;
      // La rotation de teinte n'agit pas sur le blanc, le noir ou le gris de la palette Réel.
      const neutral = base && Math.max(...base) - Math.min(...base) < 14;
      hue.set(neutral ? undefined : option, equipment.hue);
      hue.paint(undefined);
      if (!hue.field.hidden) void swatchOf(id, index).then(color => {
        if (equipment.bike === id && equipment.color === index) hue.paint(color);
      });
    }
    if (options.length > 1) options.forEach((option, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'radio');
      const label = option.name || fill(S('colourwayN'), { n: i + 1 });
      button.setAttribute('aria-label', label);
      if (REAL_V3 && option.swatch) {
        button.className = 'gr-sw';
        button.style.backgroundColor = option.swatch;
        button.title = label;
        button.setAttribute('aria-label', label);
      } else if (option.livery) {
        button.className = 'gr-sub';
        button.dataset.livery = option.livery;
        button.textContent = label;
      } else {
        button.className = 'gr-sub';
        button.append(dot(i), label);
      }
      button.onclick = () => {
        apply({ ...equipment, color: i, hue: undefined, livery: option.livery });
        showHue();
        markInline();
      };
      box.append(button);
    });
    showHue();
    if (REAL_V3) colorRow.replaceChildren(title, box, hue.field);
    else {
      box.append(hue.field);
      colorRow.replaceChildren(title, box);
    }
    markInline();
  }
  /**
   * Arrivée dans la rubrique Vélo : tout replié (marques, roues, home trainer) ; le vélo équipé est en tête (fiche),
   * les roues et le home trainer montés dans leurs intitulés.
   */
  /** Marque dépliée du vélo portant cet identifiant (rien si le vélo n'est pas au catalogue). */
  function openBrandOf(id: string): void {
    const brand = catalogBikes.find(bike => bike.id === id)?.brand;
    if (brand) openBrands.add(brand);
  }
  function foldBikes() {
    // Toutes les marques repliées SAUF celle du vélo équipé : ses modèles sont visibles tout de suite, les
    // autres marques s'ouvrent à la demande. Replier aussi la marque du vélo équipé laissait une liste de
    // marques sans un seul vélo — le garage paraissait vide.
    openBrands.clear();
    openBrandOf(equipment.bike);
    // Type par défaut : celui du vélo équipé, sinon « Tous ».
    bikeType = catalogBikes.find(bike => bike.id === equipment.bike)?.type ?? 'all';
    openWheelBrands.clear();
    searchBike.value = '';
    wheelList.hidden = true;
    wheelToggle.setAttribute('aria-expanded', 'false');
    trainers.hidden = true;
    trainerToggle.setAttribute('aria-expanded', 'false');
    if (catalogBikes.length) fillBikes();
    showWheels();
  }
  function choose(bike: string) {
    if (bike === equipment.bike) return;
    apply({ ...equipment, bike, color: 0, hue: undefined, livery: undefined });
    showFocus();
    fillBikes();
    showWheels();
    // Le vélo choisi clignote en jaune : sa ligne dans la liste (après reconstruction, sinon la ligne est
    // remplacée et l'animation ne se voit pas) et le vélo sur le coureur.
    flash(list.querySelector<HTMLElement>(`[data-v3-bike="${CSS.escape(bike)}"]`));
    actions.highlight?.({ kind: 'bike', id: bike });
  }
  poses.onchange = () => actions.pose(poses.value);
  searchBike.oninput = fillBikes;
  void getV3Catalog().then(catalog => {
    catalogBikes = catalog.bikes;
    catalogWheels = catalog.wheels ?? [];
    showWheels();
    void getV3Gear().then(items => { gearItems = items; updateEffect(); }).catch(() => updateEffect());
    if (!catalogBikes.some(bike => bike.id === equipment.bike) && catalogBikes[0]) choose(catalogBikes[0].id);
    showFocus();
    openBrandOf(equipment.bike);
    fillBikes();
  }).catch(report);
  // Gestion des objets changée : listes du garage refaites.
  onV3AdminChange(() => refreshAll());
  /** Tout le panneau remis d'accord avec l'équipement (profil chargé). */
  function refreshAll(): void {
    showSex();
    showBody();
    kitWardrobe.refresh();
    characterWardrobe.refresh();
    showFocus();
    if (catalogBikes.length) fillBikes();
    showWheels();
    showTrainer();
  }
  /**
   * Essai venu de la page Progression (comme aux garages Réel et Poly) : la pièce est montrée sur le coureur sans
   * être enregistrée ; un article de la tenue clignote quelques secondes (il apparaît et disparaît). L'essai cesse
   * dès qu'on équipe autre chose ou qu'on change de rubrique.
   */
  function stopTrial() {
    clearInterval(trialTimer);
    trialTimer = undefined;
    if (!trying) return;
    trying = false;
    actions.equipment(equipment);
    showFocus();
    showWheels();
  }
  function startTrial(trial: V3Equipment) {
    trying = true;
    actions.equipment(trial);
    showPostures(trial.bike);
  }
  /**
   * Ligne ou pastille de la pièce mise en vue : elle clignote en jaune dans la liste (comme la Bêta), et la
   * pièce clignote aussi sur le coureur (V3Visual.highlight).
   */
  function flash(target: HTMLElement | null) {
    if (!target) return;
    target.scrollIntoView({ block: 'center' });
    target.classList.remove('v3-blink');
    // Une image d'écart : retirer et remettre la classe dans le même tour ne rejoue pas l'animation.
    void target.offsetWidth;
    target.classList.add('v3-blink');
    window.clearTimeout(Number(target.dataset.v3BlinkEnd ?? 0));
    target.dataset.v3BlinkEnd = String(window.setTimeout(() => target.classList.remove('v3-blink'), 4 * 650 + 200));
  }
  /**
   * Récompense choisie dans la page Progression (`gear:…`, `bike:…`, `wheel:…`) : la rubrique s'ouvre sur la pièce
   * (catégorie, famille ou marque dépliée), qui clignote dans la liste et s'essaie sur le coureur.
   */
  async function reveal(id: string): Promise<void> {
    const cut = id.indexOf(':');
    const kind = id.slice(0, cut);
    const key = id.slice(cut + 1);
    if (kind === 'gear') {
      const item = (await getV3Gear()).find(row => String(row.id) === key);
      if (!item || !allowedWardrobeGear(item)) return;
      show('kit');
      flash(await kitWardrobe.reveal(item));
      if (equipment.kit?.[item.type]?.id !== item.id) startTrial({ ...equipment, kit: { ...equipment.kit, [item.type]: { id: item.id, color: 0 } } });
      actions.highlight?.({ kind: 'gear', item }, true);
      return;
    }
    const catalog = await getV3Catalog();
    catalogBikes = catalog.bikes;
    catalogWheels = catalog.wheels ?? [];
    if (kind === 'bike') {
      const bike = catalogBikes.find(row => row.id === key);
      if (!bike) return;
      show('bikes');
      bikeType = bike.type;
      openBrands.clear();
      openBrands.add(bike.brand);
      fillBikes();
      const row = list.querySelector<HTMLElement>(`[data-v3-bike="${CSS.escape(bike.id)}"]`);
      if (equipment.bike !== bike.id) startTrial({ ...equipment, bike: bike.id, color: 0, hue: undefined, livery: undefined });
      actions.highlight?.({ kind: 'bike', id: bike.id }, true);
      // Vélo pas encore gagné (absent de la liste) : la fiche du haut le montre le temps de l'essai.
      if (!row) {
        focus.firstElementChild?.replaceWith(bikeIcon(bike, true));
        focusName.textContent = bikeName(bike);
        focusType.textContent = fill(S('preview'), { n: bikeLevel(bike, catalogBikes) });
      }
      flash(row ?? focus);
    } else if (kind === 'wheel') {
      const wheel = catalogWheels.find(row => row.id === key);
      if (!wheel) return;
      show('bikes');
      wheelList.hidden = false;
      wheelToggle.setAttribute('aria-expanded', 'true');
      openWheelBrands.clear();
      openWheelBrands.add(wheel.brand);
      showWheels();
      const row = wheelList.querySelector<HTMLElement>(`[data-v3-wheel="${CSS.escape(wheel.id)}"]`);
      const bike = catalogBikes.find(other => other.id === equipment.bike);
      if (mountedWheel(equipment, bike, catalogWheels)?.id !== wheel.id) startTrial({ ...equipment, wheels: wheel.id });
      actions.highlight?.({ kind: 'wheel', id: wheel.id }, true);
      // Paire pas encore gagnée (ou d'une autre famille que le vélo) : l'intitulé des roues la montre le temps de l'essai.
      if (!row) wheelName.textContent = wheelLabel(wheel) + fill(S('previewSuffix'), { n: wheelLevel(wheel, catalogWheels) });
      flash(row ?? wheelToggle);
    }
  }
  /**
   * Clic sur une pièce de la vue du garage (vélo, roues, maillot, gants, casque, chaussures, cheveux…) : la rubrique
   * correspondante s'ouvre sur l'objet porté, qui pulse sur le coureur.
   */
  async function focusPart(part: V3Part): Promise<void> {
    if (part.kind === 'bike') {
      show('bikes');
      const bike = catalogBikes.find(row => row.id === equipment.bike);
      if (bike) {
        openBrands.add(bike.brand);
        fillBikes();
        flash(list.querySelector<HTMLElement>(`[data-v3-bike="${CSS.escape(bike.id)}"]`) ?? focus);
      }
      actions.highlight?.({ kind: 'bike', id: '' });
      return;
    }
    if (part.kind === 'trainer') {
      // Home trainer : liste des home trainers dépliée, celui monté en vue (le pulse vient de l'atelier).
      show('bikes');
      trainers.hidden = false;
      trainerToggle.setAttribute('aria-expanded', 'true');
      flash(trainers.querySelector<HTMLElement>('[aria-checked="true"]') ?? trainerToggle);
      return;
    }
    if (part.kind === 'wheel') {
      show('bikes');
      const bike = catalogBikes.find(row => row.id === equipment.bike);
      const wheel = mountedWheel(equipment, bike, catalogWheels);
      wheelList.hidden = false;
      wheelToggle.setAttribute('aria-expanded', 'true');
      if (wheel) openWheelBrands.add(wheel.brand);
      showWheels();
      flash((wheel && wheelList.querySelector<HTMLElement>(`[data-v3-wheel="${CSS.escape(wheel.id)}"]`)) || wheelToggle);
      actions.highlight?.({ kind: 'wheel', id: '' });
      return;
    }
    const characterSlot = ['HEAD_TYPE', 'HAIR', 'FACIAL_HAIR'].includes(part.type);
    show(characterSlot ? 'character' : 'kit');
    actions.highlight?.({ kind: 'slot', type: part.type });
    await (characterSlot ? characterWardrobe : kitWardrobe).focus(part.type);
  }
  // Le garage s'ouvre replié : en-tête seul, rubriques au choix.
  show(null);
  resetRide();
  return { top, panel, road, report, reveal, focusPart, resetRide };
}
