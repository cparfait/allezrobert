// Mise au point : altitudes des lieux clés du Val (villes, Circuit, vélodrome, col, sommets).
import { ANNEAU, MASSIF, TOWNS, VERRIERE, terrain } from './design.ts';
terrain(0, 0);
for (const t of TOWNS) console.log(t.id.padEnd(16), String(Math.round(t.x)).padStart(7), String(Math.round(t.z)).padStart(7), 'niveau', t.level.toFixed(1));
console.log('anneau', ANNEAU.level, 'verriere', VERRIERE.level);
console.log('pic', Math.round(terrain(...MASSIF.phare)), 'mont', Math.round(terrain(...MASSIF.mont)), 'selle', Math.round(terrain(3450, -5150)));
let mx = 0;
for (let x = -18000; x < 18000; x += 250) for (let z = -12500; z < 12500; z += 250) mx = Math.max(mx, terrain(x, z));
console.log('max', Math.round(mx));
