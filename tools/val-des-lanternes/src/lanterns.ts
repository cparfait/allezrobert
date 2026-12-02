/**
 * Mise au point : points de la montée sud du Col des Lanternes tous les 60 m (x, z, direction), repris par le décor du
 * client (apps/client/src/world/lands/val-des-lanternes.ts, COL_LANTERNS). À relancer si le col change.
 */
import { designedRoads } from './build.ts';
const D = designedRoads();
const r = D.roads.find((q) => q.id === 'col-sud')!;
const out: number[][] = [];
let acc = 60;
for (let i = 1; i < r.pts.length; i++) {
  const [ax, , az] = r.pts[i - 1]!;
  const [bx, , bz] = r.pts[i]!;
  acc += Math.hypot(bx - ax, bz - az);
  if (acc < 60 || i > r.pts.length - 3) continue;
  acc = 0;
  out.push([Math.round(bx), Math.round(bz), Math.round(Math.atan2(bz - az, bx - ax) * 100) / 100]);
}
console.log(JSON.stringify(out));
console.log('col', JSON.stringify(r.pts[r.pts.length - 1]!.map(Math.round)));
