/**
 * @allezrobert/physics — physique du vélo (Martin 1998), aspiration, groupe soudé,
 * vitesses virtuelles et pente trainer, posture d'avatar, coureurs IA, indicateurs
 * d'entraînement et séances (.zwo / .erg / .mrc). Code pur et déterministe, partagé par
 * le client (60 Hz) et le serveur (10 Hz).
 */
export * from './model.ts';
export * from './conditions.ts';
export * from './ride-inputs.ts';
export * from './drafting.ts';
export * from './sticky-group.ts';
export * from './gearing.ts';
export * from './pose.ts';
export * from './rng.ts';
export * from './training.ts';
export * from './training-load.ts';
export * from './riderType.ts';
export * from './ai.ts';
export * from './regroup.ts';
export * from './workout/index.ts';
export * from './tuning.ts';
export * from './formation.ts';
export * from './collision.ts';
export * from './building-obstacles.ts';
export * from './building-collision.ts';
export * from './collision-manifest.ts';
export * from './overtake.ts';
export * from './lanes.ts';
export * from './start-grid.ts';
