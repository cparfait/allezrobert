import { COSMETICS, TUNE_ITEMS, isTuneSlot, levelForXp, lookSex, lookWithItem, type AvatarLook, type RideMode } from '@allezrobert/shared';
import { REAL_V3, V3_RIDERS } from '../engine/style.ts';
import { getLang, tx } from '../i18n/index.ts';
import { v3Shown } from '../v3/catalogAdmin.ts';
import { bikeLevel, gearLevel, wheelLevel } from '../v3/levels.ts';
import { getV3Catalog, getV3Gear, itemFits, mountedWheel, readV3Equipment, wheelsFor, type V3Equipment } from '../v3/visuals.ts';
import { apiBase } from './account.ts';
import { loadProgress } from './garage.ts';
import type { Settings } from './settings.ts';
import './rideRecovery.css';

export type RaceEquipment = {
  equipped: ReturnType<typeof loadProgress>['equipped'];
  look: AvatarLook;
  v3?: V3Equipment;
};

export function onlineRace(s: Pick<Settings, 'mode' | 'raceFormat' | 'raceSolo'>, publicRoom?: boolean): boolean {
  return !publicRoom && s.mode === 'race' && !s.raceSolo && s.raceFormat !== 'tt' && s.raceFormat !== 'tour';
}

/** Un code peut être saisi depuis l'écran Groupe ou Course. Le mode de la salle fait foi. */
export async function invitedMode(code: string): Promise<RideMode> {
  const response = await fetch(`${apiBase()}/rides/code/${encodeURIComponent(code)}`, { credentials: 'include' });
  if (!response.ok) throw new Error(getLang() === 'fr' ? 'Ce code ne permet pas de rejoindre une sortie.' : tx('No ride found for this code.'));
  const info = await response.json() as { mode: RideMode };
  return info.mode;
}

type Option = { id: string; label: string; apply(): void };
type Change = { current: string; options: Option[] };

/** Choix par départ. La tenue courante et les achats restent dans le profil. */
export async function chooseRaceEquipment(s: Settings, accountLevel?: number): Promise<RaceEquipment | null> {
  const lang = getLang();
  const fr = lang === 'fr';
  const stock = fr ? 'Équipement d’origine' : tx('Stock equipment');
  const p = loadProgress();
  const level = accountLevel ?? levelForXp(p.xp);
  const choice: RaceEquipment = { equipped: { ...p.equipped }, look: { ...s.look } };
  const changes: Change[] = [];
  const atLevel = (label: string, needed: number) => `${label} · ${fr ? 'Niveau' : tx('Level')} ${needed}`;
  for (const [slot, id] of Object.entries(p.equipped)) {
    if (!id || slot === 'trainer') continue;
    if (V3_RIDERS && (!isTuneSlot(slot) || slot === 'wheelset')) {
      delete choice.equipped[slot as keyof RaceEquipment['equipped']];
      continue;
    }
    if (isTuneSlot(slot)) {
      const current = TUNE_ITEMS.find(item => item.id === id && item.slot === slot);
      if (!current || p.owned.includes(id)) continue;
      changes.push({ current: tx(current.name[lang]), options: [
        { id: '', label: stock, apply: () => { delete choice.equipped[slot]; } },
        ...TUNE_ITEMS.filter(item => item.slot === slot && p.owned.includes(item.id)).map(item => ({
          id: item.id, label: tx(item.name[lang]), apply: () => { choice.equipped[slot] = item.id; },
        })),
      ] });
    } else {
      const current = COSMETICS.find(item => item.id === id && item.slot === slot);
      if (!current || current.level <= level) continue;
      const allowed = COSMETICS.filter(item => item.slot === current.slot && item.level <= level);
      changes.push({ current: atLevel(tx(current.name[lang]), current.level), options: allowed.map(item => ({
        id: item.id, label: tx(item.name[lang]), apply: () => {
          choice.equipped[current.slot] = item.id;
          choice.look = lookWithItem(choice.look, item);
        },
      })) });
    }
  }
  if (V3_RIDERS) {
    const equipment = readV3Equipment();
    choice.v3 = { ...equipment, kit: { ...equipment.kit } };
    const v3 = choice.v3;
    const [{ bikes, wheels = [] }, items] = await Promise.all([getV3Catalog(), getV3Gear()]);
    const bike = bikes.find(row => row.id === equipment.bike);
    if (bike && bikeLevel(bike, bikes) > level) {
      const eligible = bikes.filter(row => v3Shown('bike', row.id) && bikeLevel(row, bikes) <= level);
      const sameType = eligible.filter(row => row.type === bike.type);
      changes.push({ current: atLevel(bike.name, bikeLevel(bike, bikes)), options: (sameType.length ? sameType : eligible).map(row => ({
        id: row.id, label: row.name, apply: () => { v3.bike = row.id; v3.color = 0; delete v3.hue; delete v3.livery; },
      })) });
    }
    const wheel = mountedWheel(equipment, bike, wheels);
    const wheelAllowed = (row: typeof wheels[number]) => row.realTune ? p.owned.includes(row.id) : wheelLevel(row, wheels) <= level;
    if (wheel && !wheelAllowed(wheel)) {
      changes.push({ current: wheel.realTune ? wheel.name : atLevel(wheel.name, wheelLevel(wheel, wheels)), options: [
        { id: '', label: stock, apply: () => { delete v3.wheels; } },
        ...wheelsFor(bike?.type, wheels).filter(row => v3Shown('wheel', row.id) && wheelAllowed(row)).map(row => ({
          id: row.id, label: row.name, apply: () => { v3.wheels = row.id; },
        })),
      ] });
    }
    for (const [type, selection] of Object.entries(equipment.kit ?? {})) {
      const item = items.find(row => row.id === selection.id && row.type === type);
      if (!item || gearLevel(item, items) <= level) continue;
      const allowed = items.filter(row => row.type === type && v3Shown('gear', row.id)
        && itemFits(row, equipment.sex ?? lookSex(s.look)) && gearLevel(row, items) <= level);
      changes.push({ current: atLevel(item.name || item.variant, gearLevel(item, items)), options: [
        { id: '', label: stock, apply: () => { delete v3.kit![type]; } },
        ...allowed.map(row => ({ id: String(row.id), label: row.name || row.variant, apply: () => { v3.kit![type] = { id: row.id, color: 0 }; } })),
      ] });
    }
  }
  if (!changes.length) return choice;
  if (!await ask(changes, stock, fr)) return null;
  if (REAL_V3 && choice.v3 && choice.v3.wheels && !p.owned.includes(choice.v3.wheels)) delete choice.v3.wheels;
  return choice;
}

function ask(changes: Change[], stock: string, fr: boolean): Promise<boolean> {
  const dialog = document.createElement('dialog');
  dialog.className = 'rr-card';
  dialog.style.maxHeight = 'min(80vh, 680px)';
  dialog.style.overflowY = 'auto';
  dialog.setAttribute('aria-labelledby', 'race-equipment-title');
  dialog.innerHTML = `<form method="dialog"><header><h2 class="ab-title" id="race-equipment-title">${fr ? 'Équipement de course' : tx('Race equipment')}</h2>
    <p class="ab-sub">${fr ? 'Choisis un remplacement pour chaque pièce encore verrouillée en course en ligne.' : tx('Choose a replacement for each item still locked for online races.')}</p></header>
    <div data-changes class="set-body"></div><footer class="ab-foot"><div class="ab-btns">
    <button type="button" class="ab-btn" data-back>${fr ? 'Annuler' : tx('Cancel')}</button>
    <button class="ab-btn ab-go" value="start">${fr ? 'Continuer' : tx('Continue')}</button></div></footer></form>`;
  const selections = changes.map(change => {
    const field = document.createElement('label');
    field.className = 'field';
    const name = document.createElement('span');
    name.textContent = change.current;
    const select = document.createElement('select');
    select.className = 'mm-input';
    select.required = true;
    select.add(new window.Option(fr ? 'Choisir une pièce' : tx('Choose an item'), '', true, true));
    select.options[0]!.disabled = true;
    change.options.forEach((option, index) => select.add(new window.Option(option.label || stock, String(index))));
    field.append(name, select);
    dialog.querySelector('[data-changes]')!.append(field);
    return select;
  });
  dialog.querySelector<HTMLButtonElement>('[data-back]')!.onclick = () => dialog.close();
  document.body.append(dialog);
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => {
    const accepted = dialog.returnValue === 'start';
    if (accepted) selections.forEach((select, index) => changes[index]?.options[Number(select.value)]?.apply());
    dialog.remove();
    resolve(accepted);
  }, { once: true }));
}
