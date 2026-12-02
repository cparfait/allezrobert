// Mise au point : étapes du relief en quelques points (x,z passés en arguments : x1 z1 x2 z2…).
import { terrainSteps } from './design.ts';
const a = process.argv.slice(2).map(Number);
for (let i = 0; i + 1 < a.length; i += 2) console.log(a[i], a[i + 1], JSON.stringify(terrainSteps(a[i]!, a[i + 1]!)));
