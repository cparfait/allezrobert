/**
 * Textes des séances intégrées et des tests FTP dans la langue des menus. Les séances (packages/physics) les portent en
 * français : c'est aussi la clé des messages parlés (coachMessageKey). Un texte inconnu (séance importée) ne change pas.
 */
import { WORKOUT_LIBRARY } from '@allezrobert/physics';
import { getLang, tx } from '../i18n/index.ts';

type Rule = [fr: RegExp, en: (...values: string[]) => string];

/** Texte français, {} à la place des valeurs. */
const rule = (fr: string, en: Rule[1]): Rule => [new RegExp(`^${fr.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replaceAll('{}', '(\\d+)')}$`), en];

const RULES: readonly Rule[] = [
  rule('Échauffement progressif', () => tx('Gradual warm-up')),
  rule('Retour au calme', () => tx('Cool-down')),
  rule('Zone 2 : régulier, en aisance respiratoire', () => tx('Zone 2: steady, breathing easily')),
  rule('Tout en souplesse', () => tx('Nice and smooth')),
  rule('Seuil {}/{}', (i, n) => tx`Threshold ${i}/${n}`),
  rule('Pyramide', () => tx('Pyramid')),
  rule('{} min à 105 %', (m) => tx`${m} min at 105%`),
  rule('Sprint {}/8 : à fond !', (i) => tx`Sprint ${i}/8: all out!`),
  rule('Test rampe', () => tx('Ramp test')),
  rule('Test rampe douce', () => tx('Gentle ramp test')),
  rule('Test FTP 20 min', () => tx('20 min FTP test')),
  rule('Échauffement : pédale tranquillement, trouve ta position.', () => tx('Warm-up: pedal easily, find your position.')),
  rule('Le test : des paliers d’une minute qui montent jusqu’à ce que tu ne puisses plus suivre.', () => tx('The test: one-minute steps that go up until you can no longer follow.')),
  rule('Départ à {} W, puis +{} W chaque minute. Le home trainer règle la puissance.', (a, b) => tx`Start at ${a} W, then +${b} W every minute. The trainer sets the power.`),
  rule('Reste assis tout le test et garde une cadence régulière, entre {} et {} tr/min.', (a, b) => tx`Stay seated for the whole test and keep a steady cadence, between ${a} and ${b} rpm.`),
  rule('Ta FTP vient de ta meilleure minute : chaque coup de pédale compte à la fin.', () => tx('Your FTP comes from your best minute: every pedal stroke counts at the end.')),
  rule('Le début est très facile, c’est voulu. Ça devient dur d’un coup : c’est là qu’il faut tenir.', () => tx('The start is very easy, on purpose. It gets hard all at once: that’s when you have to hold on.')),
  rule('Le test s’arrête tout seul quand tu ne tiens plus le palier pendant 15 secondes.', () => tx('The test stops by itself when you can’t hold the step for 15 seconds.')),
  rule('Ventilateur, bidon, serviette : tout est prêt ? C’est parti dans une minute.', () => tx('Fan, bottle, towel: all set? We start in one minute.')),
  rule('Premier palier, {} W : très facile, installe ton rythme.', (w) => tx`First step, ${w} W: very easy, settle into your rhythm.`),
  rule('Toujours facile : régularité avant tout.', () => tx('Still easy: steadiness above all.')),
  rule('Ça commence à chauffer. Reste assis, souffle profondément.', () => tx('It’s warming up. Stay seated, breathe deeply.')),
  rule('Dur maintenant ? Encore une minute, puis une autre.', () => tx('Hard now? One more minute, then another.')),
  rule('Chaque palier tenu compte. Tiens jusqu’au bout de la minute !', () => tx('Every step you hold counts. Hold on to the end of the minute!')),
  rule('Énorme ! Tout ce que tu as, jusqu’à la dernière seconde.', () => tx('Huge! Everything you’ve got, to the last second.')),
  rule('Test FTP 20 min : 20 minutes d’échauffement progressif pour commencer.', () => tx('20 min FTP test: 20 minutes of gradual warm-up to begin.')),
  rule('Monte la cadence vers 90–100 tr/min, sans forcer.', () => tx('Bring your cadence up to 90–100 rpm, without forcing.')),
  rule('Ensuite : trois accélérations courtes, 5 min soutenues, puis 10 min faciles avant le test.', () => tx('Next: three short accelerations, 5 hard minutes, then 10 easy minutes before the test.')),
  rule('Ventilateur, bidon, serviette : prépare-toi tranquillement.', () => tx('Fan, bottle, towel: take your time to get ready.')),
  rule('5 minutes soutenues pour ouvrir les jambes.', () => tx('5 hard minutes to open up the legs.')),
  rule('Récupère : le test de 20 minutes commence dans 10 minutes.', () => tx('Recover: the 20-minute test starts in 10 minutes.')),
  rule('Dans 30 secondes : 20 minutes au maximum que tu peux tenir. Pars prudemment.', () => tx('In 30 seconds: 20 minutes at the most you can hold. Start carefully.')),
  rule('C’est parti : monte à la puissance que tu penses tenir 20 minutes.', () => tx('Off we go: build up to the power you think you can hold for 20 minutes.')),
  rule('5 minutes faites. Régulier !', () => tx('5 minutes done. Keep it steady!')),
  rule('Mi-parcours. Si c’est facile, ajoute 10 W.', () => tx('Halfway. If it feels easy, add 10 W.')),
  rule('5 minutes. Tiens ton allure.', () => tx('5 minutes. Hold your pace.')),
  rule('2 minutes : augmente si tu peux.', () => tx('2 minutes: push up if you can.')),
  rule('Dernière minute, tout ce qui reste !', () => tx('Last minute, everything you have left!')),
  rule('20 secondes, ne lâche rien !', () => tx('20 seconds, don’t let go!')),
  rule('Bravo ! Retour au calme.', () => tx('Well done! Cool down.')),
];

export function workoutText(fr: string): string {
  if (getLang() === 'fr') return fr;
  const name = WORKOUT_LIBRARY.find((w) => w.name.fr === fr)?.name.en;
  if (name) return tx(name);
  for (const [re, en] of RULES) {
    const m = re.exec(fr);
    if (m) return en(...m.slice(1));
  }
  return fr;
}
