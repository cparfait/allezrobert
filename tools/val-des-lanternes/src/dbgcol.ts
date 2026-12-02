// Mise au point : routes dessinées du col (longueur, altitudes aux bouts, écart au terrain).
import { designedRoads } from './build.ts';
import { terrain } from './design.ts';
const D = designedRoads();
for (const r of D.roads.filter((q) => q.id.startsWith('col-') || q.id.startsWith('route-') || q.id === 'velodrome')) {
  let L = 0;
  let dev = 0;
  r.pts.forEach((p, i) => {
    if (i) L += Math.hypot(p[0] - r.pts[i - 1]![0], p[2] - r.pts[i - 1]![2]);
    dev = Math.max(dev, Math.abs(p[1] - terrain(p[0], p[2])));
  });
  const a = r.pts[0]!;
  const b = r.pts[r.pts.length - 1]!;
  console.log(r.id, `${(L / 1000).toFixed(2)} km`, `début ${a.map(Math.round).join(',')} (terrain ${terrain(a[0], a[2]).toFixed(0)})`, `fin ${b.map(Math.round).join(',')} (terrain ${terrain(b[0], b[2]).toFixed(0)})`, `écart max ${dev.toFixed(0)} m`);
}
const nord = D.roads.find((q) => q.id === (process.argv[2] ?? 'col-nord'));
if (nord) {
  let L = 0;
  nord.pts.forEach((p, i) => {
    if (i) L += Math.hypot(p[0] - nord.pts[i - 1]![0], p[2] - nord.pts[i - 1]![2]);
    if (i % 150 === 0) console.log(`  ${(L / 1000).toFixed(2)} km  route ${p[1].toFixed(0)}  terrain ${terrain(p[0], p[2]).toFixed(0)}  (${Math.round(p[0])}, ${Math.round(p[2])})`);
  });
}
