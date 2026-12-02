import type { GraphicStyle } from '../engine/style.ts';

export const ROBERT_ISLAND = 'ile-de-robert';
/** Second monde fictif du mode Poly (tools/massif) : mer, montagne, lac, plaine. */
export const ROBERT_LAND = 'pays-de-robert';
/** Mondes fictifs du mode Poly, dans l'ordre du choix du monde. */
/** Mondes Poly supplémentaires (world/lands/, générés par tools/<id>). */
export const POLY_LAND_IDS: readonly string[] = ['archipel-des-volcans', 'grand-nord', 'desert-rouge', 'rizieres', 'val-des-lanternes'];
export const POLY_WORLD_IDS: readonly string[] = [ROBERT_ISLAND, ROBERT_LAND, ...POLY_LAND_IDS];

export const isPolyWorld = (id: string): boolean => POLY_WORLD_IDS.includes(id);

/** Le mode Poly propose les mondes fictifs. Les styles Réel et Bêta proposent les zones françaises. */
export function worldAvailableInStyle(id: string, style: GraphicStyle): boolean {
  return isPolyWorld(id) === (style === 'lowpoly');
}

/** Une zone fictive a son propre repère. Seules les zones françaises se raccordent entre elles. */
export function worldIdsForStyle(requested: string, style: GraphicStyle): [string, ...string[]] {
  const [first, ...neighbors] = requested.split('+').filter(Boolean);
  if (first === 'dev') return [first];
  if (style === 'lowpoly') return [first && isPolyWorld(first) ? first : ROBERT_ISLAND];
  if (!first || !worldAvailableInStyle(first, style)) return ['longchamp'];
  return [first, ...neighbors.filter((id) => !isPolyWorld(id))];
}

/** Mondes générés par tools/terrain (dossiers public/worlds/<id>/), dans l'ordre du menu. */
export const WORLD_LIST: Array<{ id: string; name: { fr: string; en: string }; hint: { fr: string; en: string } }> = [
  { id: ROBERT_ISLAND, name: { fr: "L'île de Robert", en: "Robert's Island" }, hint: { fr: "Monde imaginaire : l'Anneau, la mer, le col du Phare", en: 'Imaginary world: the Ring, the sea, the Lighthouse pass' } },
  { id: ROBERT_LAND, name: { fr: 'Le Pays de Robert', en: "Robert's Land" }, hint: { fr: "Monde imaginaire : col de l'Aigle, lac, gorges et calanques", en: 'Imaginary world: Eagle pass, lake, gorges and coves' } },
  { id: 'archipel-des-volcans', name: { fr: 'L’Archipel des volcans', en: 'The Volcano Archipelago' }, hint: { fr: 'Monde imaginaire : volcan, coulées noires, plages sombres', en: 'Imaginary world: volcano, black lava flows, dark beaches' } },
  { id: 'grand-nord', name: { fr: 'Le Grand Nord robertien', en: 'Robert’s Far North' }, hint: { fr: 'Monde imaginaire : fjords, toundra et aurores', en: 'Imaginary world: fjords, tundra and northern lights' } },
  { id: 'desert-rouge', name: { fr: 'Le Désert rouge', en: 'The Red Desert' }, hint: { fr: 'Monde imaginaire : canyons, mesas et oasis', en: 'Imaginary world: canyons, mesas and oases' } },
  { id: 'rizieres', name: { fr: 'Les Rizières et la jungle', en: 'Rice Terraces and Jungle' }, hint: { fr: 'Monde imaginaire : terrasses, jungle et temples', en: 'Imaginary world: terraces, jungle and temples' } },
  { id: 'val-des-lanternes', name: { fr: 'Le Val des Lanternes', en: 'Lantern Valley' }, hint: { fr: 'Vallée alpine, col et vélodrome', en: 'Alpine valley, pass and velodrome' } },
  { id: 'longchamp', name: { fr: 'Longchamp', en: 'Longchamp' }, hint: { fr: 'L’anneau du bois de Boulogne', en: 'The Bois de Boulogne loop' } },
  { id: 'chevreuse', name: { fr: 'Vallée de Chevreuse', en: 'Chevreuse Valley' }, hint: { fr: 'Saclay, Chevreuse, Rambouillet', en: 'Saclay, Chevreuse, Rambouillet' } },
  { id: 'vincennes', name: { fr: 'Vincennes', en: 'Vincennes' }, hint: { fr: 'Le tour de l’hippodrome', en: 'The racecourse loop' } },
  { id: 'meudon', name: { fr: 'Meudon — Clamart', en: 'Meudon — Clamart' }, hint: { fr: 'Forêt de Meudon, côte des Gardes · 13 km', en: 'Meudon forest, Côte des Gardes · 13 km' } },
  { id: 'limagne', name: { fr: 'Limagne — Neuville', en: 'Limagne — Neuville' }, hint: { fr: 'Monde ouvert, Puy-de-Dôme', en: 'Open world, Puy-de-Dôme' } },
  { id: 'billom', name: { fr: 'Limagne — Billom', en: 'Limagne — Billom' }, hint: { fr: 'Boucle billomoise, vers l’Allier', en: 'Billom cycle network, to the Allier' } },
  { id: 'comte', name: { fr: 'Comté — Châteaux perchés', en: 'Comté — Hilltop castles' }, hint: { fr: 'Laps, Saint-Babel, Sallèdes · 65 km', en: 'Laps, Saint-Babel, Sallèdes · 65 km' } },
  { id: 'livradois', name: { fr: 'Livradois — Châteaux', en: 'Livradois — Castles' }, hint: { fr: 'Glaine, Trézioux, Lezoux · 81 km', en: 'Glaine, Trézioux, Lezoux · 81 km' } },
  { id: 'puys', name: { fr: 'Chaîne des Puys', en: 'Chaîne des Puys' }, hint: { fr: 'Boucle des Dômes, Orcines · 83 km', en: 'Dômes loop, Orcines · 83 km' } },
  { id: 'issoire', name: { fr: "Val d'Allier — Issoire", en: "Val d'Allier — Issoire" }, hint: { fr: 'Usson, Sauxillanges · 61 km', en: 'Usson, Sauxillanges · 61 km' } },
  { id: 'sancy', name: { fr: 'Massif du Sancy', en: 'Sancy massif' }, hint: { fr: 'Tour du Sancy, Chaudefour · 75 km', en: 'Sancy loop, Chaudefour · 75 km' } },
  { id: 'etretat', name: { fr: "Étretat", en: 'Étretat' }, hint: { fr: 'Falaises, Bénouville, Le Tilleul', en: 'Cliffs, Bénouville, Le Tilleul' } },
  { id: 'opale', name: { fr: "Côte d'Opale", en: 'Opal Coast' }, hint: { fr: 'Blanc-Nez, Gris-Nez, Wissant', en: 'Blanc-Nez, Gris-Nez, Wissant' } },
  { id: 're', name: { fr: 'Île de Ré', en: 'Île de Ré' }, hint: { fr: 'Phare des Baleines, marais salants', en: 'Baleines lighthouse, salt marshes' } },
  { id: 'esterel', name: { fr: "Corniche de l'Estérel", en: 'Estérel corniche' }, hint: { fr: 'Saint-Raphaël, Agay, Valescure', en: 'Saint-Raphaël, Agay, Valescure' } },
  { id: 'roubaix', name: { fr: 'Paris–Roubaix', en: 'Paris–Roubaix' }, hint: { fr: 'Secteurs pavés, Trouée d’Arenberg', en: 'Cobbled sectors, Arenberg trench' } },
  { id: 'montmartre', name: { fr: 'Paris — Montmartre', en: 'Paris — Montmartre' }, hint: { fr: 'La butte, rue Lepic', en: 'The hill, rue Lepic' } },
  { id: 'tourmalet', name: { fr: 'Col du Tourmalet', en: 'Col du Tourmalet' }, hint: { fr: 'Par Luz ou par Sainte-Marie', en: 'From Luz or Sainte-Marie' } },
  { id: 'basque', name: { fr: 'Pays basque — Corniche', en: 'Basque Country — Corniche' }, hint: { fr: 'Saint-Jean-de-Luz, Urrugne, Ascain', en: 'Saint-Jean-de-Luz, Urrugne, Ascain' } },
  { id: 'annecy', name: { fr: "Lac d'Annecy", en: 'Lake Annecy' }, hint: { fr: 'Le tour du lac', en: 'The lake loop' } },
  { id: 'fontainebleau', name: { fr: 'Forêt de Fontainebleau', en: 'Fontainebleau forest' }, hint: { fr: 'Barbizon, Arbonne, Samois', en: 'Barbizon, Arbonne, Samois' } },
  { id: 'saint-cloud', name: { fr: 'Saint-Cloud — Marly', en: 'Saint-Cloud — Marly' }, hint: { fr: 'Côte de la Jonchère, forêt de Marly', en: 'Jonchère climb, Marly forest' } },
  { id: 'cote-de-nuits', name: { fr: 'Côte de Nuits — Grands crus', en: 'Côte de Nuits — Grands crus' }, hint: { fr: 'Gevrey, Vougeot, Nuits-Saint-Georges', en: 'Gevrey, Vougeot, Nuits-Saint-Georges' } },
  { id: 'alsace', name: { fr: "Route des vins d'Alsace", en: 'Alsace wine road' }, hint: { fr: 'Riquewihr, Ribeauvillé, Kaysersberg', en: 'Riquewihr, Ribeauvillé, Kaysersberg' } },
  { id: 'verrieres-velizy', name: { fr: 'Verrières -Vélizy', en: 'Verrières -Vélizy' }, hint: { fr: 'Essonne · Île-de-France', en: 'Essonne · Île-de-France' } },
  { id: 'idf-rambouillet', name: { fr: 'Rambouillet', en: 'Rambouillet' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Yvelines', en: '20, 30, 40, 50 km loops · Yvelines' } },
  { id: 'idf-ablis', name: { fr: 'Ablis', en: 'Ablis' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Yvelines', en: '20, 30, 40, 50 km loops · Yvelines' } },
  { id: 'idf-angerville', name: { fr: 'Angerville', en: 'Angerville' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Essonne', en: '20, 30, 40, 50 km loops · Essonne' } },
  { id: 'idf-aubergenville', name: { fr: 'Aubergenville', en: 'Aubergenville' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Yvelines', en: '20, 30, 40, 50 km loops · Yvelines' } },
  { id: 'idf-ballancourt-sur-essonne', name: { fr: 'Ballancourt-sur-Essonne', en: 'Ballancourt-sur-Essonne' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Essonne', en: '20, 30, 40, 50 km loops · Essonne' } },
  { id: 'idf-bazoches-les-bray', name: { fr: 'Bazoches-lès-Bray', en: 'Bazoches-lès-Bray' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-beaumont-du-gatinais', name: { fr: 'Beaumont-du-Gâtinais', en: 'Beaumont-du-Gâtinais' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-blaru', name: { fr: 'Blaru', en: 'Blaru' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Yvelines', en: '20, 30, 40, 50 km loops · Yvelines' } },
  { id: 'idf-boulogne-billancourt', name: { fr: 'Boulogne-Billancourt', en: 'Boulogne-Billancourt' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Hauts-de-Seine', en: '20, 30, 40, 50 km loops · Hauts-de-Seine' } },
  { id: 'idf-bures-sur-yvette', name: { fr: 'Bures-sur-Yvette', en: 'Bures-sur-Yvette' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Essonne', en: '20, 30, 40, 50 km loops · Essonne' } },
  { id: 'idf-bussy-saint-georges', name: { fr: 'Bussy-Saint-Georges', en: 'Bussy-Saint-Georges' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-cergy', name: { fr: 'Cergy', en: 'Cergy' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Val-d\'Oise', en: '20, 30, 40, 50 km loops · Val-d\'Oise' } },
  { id: 'idf-coulommiers', name: { fr: 'Coulommiers', en: 'Coulommiers' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-creteil', name: { fr: 'Créteil', en: 'Créteil' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Val-de-Marne', en: '20, 30, 40, 50 km loops · Val-de-Marne' } },
  { id: 'idf-crouy-sur-ourcq', name: { fr: 'Crouy-sur-Ourcq', en: 'Crouy-sur-Ourcq' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-dammarie-les-lys', name: { fr: 'Dammarie-les-Lys', en: 'Dammarie-les-Lys' }, hint: { fr: 'Boucles de 24, 30, 40, 50 km · Seine-et-Marne', en: '24, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-dammartin-en-goele', name: { fr: 'Dammartin-en-Goële', en: 'Dammartin-en-Goële' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-donnemarie-dontilly', name: { fr: 'Donnemarie-Dontilly', en: 'Donnemarie-Dontilly' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-egreville', name: { fr: 'Égreville', en: 'Égreville' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-etampes', name: { fr: 'Étampes', en: 'Étampes' }, hint: { fr: 'Boucles de 20, 23, 40, 50 km · Essonne', en: '20, 23, 40, 50 km loops · Essonne' } },
  { id: 'idf-evry-courcouronnes', name: { fr: 'Évry-Courcouronnes', en: 'Évry-Courcouronnes' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Essonne', en: '20, 30, 40, 50 km loops · Essonne' } },
  { id: 'idf-fontenay-tresigny', name: { fr: 'Fontenay-Trésigny', en: 'Fontenay-Trésigny' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-goussainville', name: { fr: 'Goussainville', en: 'Goussainville' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Val-d\'Oise', en: '20, 30, 40, 50 km loops · Val-d\'Oise' } },
  { id: 'idf-hermeray', name: { fr: 'Hermeray', en: 'Hermeray' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Yvelines', en: '20, 30, 40, 50 km loops · Yvelines' } },
  { id: 'idf-houdan', name: { fr: 'Houdan', en: 'Houdan' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Yvelines', en: '20, 30, 40, 50 km loops · Yvelines' } },
  { id: 'idf-jouy-le-chatel', name: { fr: 'Jouy-le-Châtel', en: 'Jouy-le-Châtel' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-la-ferte-gaucher', name: { fr: 'La Ferté-Gaucher', en: 'La Ferté-Gaucher' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-la-ferte-sous-jouarre', name: { fr: 'La Ferté-sous-Jouarre', en: 'La Ferté-sous-Jouarre' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-les-mureaux', name: { fr: 'Les Mureaux', en: 'Les Mureaux' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Yvelines', en: '20, 30, 40, 50 km loops · Yvelines' } },
  { id: 'idf-lizy-sur-ourcq', name: { fr: 'Lizy-sur-Ourcq', en: 'Lizy-sur-Ourcq' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-magny-en-vexin', name: { fr: 'Magny-en-Vexin', en: 'Magny-en-Vexin' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Val-d\'Oise', en: '20, 30, 40, 50 km loops · Val-d\'Oise' } },
  { id: 'idf-maisse', name: { fr: 'Maisse', en: 'Maisse' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Essonne', en: '20, 30, 40, 50 km loops · Essonne' } },
  { id: 'idf-mantes-la-jolie', name: { fr: 'Mantes-la-Jolie', en: 'Mantes-la-Jolie' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Yvelines', en: '20, 30, 40, 50 km loops · Yvelines' } },
  { id: 'idf-mantes-la-ville', name: { fr: 'Mantes-la-Ville', en: 'Mantes-la-Ville' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Yvelines', en: '20, 30, 40, 50 km loops · Yvelines' } },
  { id: 'idf-marines', name: { fr: 'Marines', en: 'Marines' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Val-d\'Oise', en: '20, 30, 40, 50 km loops · Val-d\'Oise' } },
  { id: 'idf-meaux', name: { fr: 'Meaux', en: 'Meaux' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-melun', name: { fr: 'Melun', en: 'Melun' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-milly-la-foret', name: { fr: 'Milly-la-Forêt', en: 'Milly-la-Forêt' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Essonne', en: '20, 30, 40, 50 km loops · Essonne' } },
  { id: 'idf-montereau-fault-yonne', name: { fr: 'Montereau-Fault-Yonne', en: 'Montereau-Fault-Yonne' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-montreuil', name: { fr: 'Montreuil', en: 'Montreuil' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-Saint-Denis', en: '20, 30, 40, 50 km loops · Seine-Saint-Denis' } },
  { id: 'idf-moret-loing-et-orvanne', name: { fr: 'Moret-Loing-et-Orvanne', en: 'Moret-Loing-et-Orvanne' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-nangis', name: { fr: 'Nangis', en: 'Nangis' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-nemours', name: { fr: 'Nemours', en: 'Nemours' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-paris', name: { fr: 'Paris', en: 'Paris' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Paris', en: '20, 30, 40, 50 km loops · Paris' } },
  { id: 'idf-persan', name: { fr: 'Persan', en: 'Persan' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Val-d\'Oise', en: '20, 30, 40, 50 km loops · Val-d\'Oise' } },
  { id: 'idf-plaisir', name: { fr: 'Plaisir', en: 'Plaisir' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Yvelines', en: '20, 30, 40, 50 km loops · Yvelines' } },
  { id: 'idf-provins', name: { fr: 'Provins', en: 'Provins' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-rueil-malmaison', name: { fr: 'Rueil-Malmaison', en: 'Rueil-Malmaison' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Hauts-de-Seine', en: '20, 30, 40, 50 km loops · Hauts-de-Seine' } },
  { id: 'idf-saint-clair-sur-epte', name: { fr: 'Saint-Clair-sur-Epte', en: 'Saint-Clair-sur-Epte' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Val-d\'Oise', en: '20, 30, 40, 50 km loops · Val-d\'Oise' } },
  { id: 'idf-saint-germain-laval', name: { fr: 'Saint-Germain-Laval', en: 'Saint-Germain-Laval' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-sarcelles', name: { fr: 'Sarcelles', en: 'Sarcelles' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Val-d\'Oise', en: '20, 30, 40, 50 km loops · Val-d\'Oise' } },
  { id: 'idf-savigny-sur-orge', name: { fr: 'Savigny-sur-Orge', en: 'Savigny-sur-Orge' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Essonne', en: '20, 30, 40, 50 km loops · Essonne' } },
  { id: 'idf-sourdun', name: { fr: 'Sourdun', en: 'Sourdun' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-versailles', name: { fr: 'Versailles', en: 'Versailles' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Yvelines', en: '20, 30, 40, 50 km loops · Yvelines' } },
  { id: 'idf-vert-saint-denis', name: { fr: 'Vert-Saint-Denis', en: 'Vert-Saint-Denis' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-villenauxe-la-petite', name: { fr: 'Villenauxe-la-Petite', en: 'Villenauxe-la-Petite' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-villeneuve-sur-bellot', name: { fr: 'Villeneuve-sur-Bellot', en: 'Villeneuve-sur-Bellot' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'idf-villeparisis', name: { fr: 'Villeparisis', en: 'Villeparisis' }, hint: { fr: 'Boucles de 20, 30, 40, 50 km · Seine-et-Marne', en: '20, 30, 40, 50 km loops · Seine-et-Marne' } },
  { id: 'alpe-dhuez', name: { fr: "Alpe d'Huez", en: "Alpe d'Huez" }, hint: { fr: '21 lacets', en: '21 hairpins' } },
  { id: 'mont-ventoux', name: { fr: 'Mont Ventoux', en: 'Mont Ventoux' }, hint: { fr: 'Par Bédoin', en: 'From Bédoin' } },
];
