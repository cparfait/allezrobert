// Mise au point : trace un parcours entre deux points sur le graphe d'un essai et donne son défaut (routeFlaw).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { routeFlaw } from './build.ts';
import { planRoute } from './routes.ts';
const dir = process.argv[2]!;
const pts = process.argv.slice(3).map((s) => s.split(',').map(Number) as [number, number]);
const graph = JSON.parse(readFileSync(join(dir, 'graph.json'), 'utf8'));
const r = planRoute(graph, { id: 'essai', name: 'essai', loop: false, mode: 'road', waypoints: pts, landmarks: [] });
if (!r) console.log('impossible');
else {
  console.log(`${(r.lengthM / 1000).toFixed(1)} km, D+ ${r.elevationGainM.toFixed(0)} m, défaut : ${routeFlaw(r) ?? 'aucun'}`);
  for (let i = 1; i < r.points.length; i++) {
    const a = r.points[i - 1]!;
    const b = r.points[i]!;
    if (Math.abs(b.y - a.y) > 0.4) console.log(`  marche ${(b.y - a.y).toFixed(2)} m à ${Math.round(b.x)}, ${Math.round(b.z)}`);
  }
}
