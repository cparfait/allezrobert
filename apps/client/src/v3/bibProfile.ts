import { MathUtils, Vector2, type Vector3 } from 'three/webgpu';

type Triangle = readonly [Vector3, Vector3, Vector3];
type Section = { centre: Vector2; edges: [Vector2, Vector2][] };

function section(triangles: readonly Triangle[], height: number, side: number): Section | undefined {
  const edges: Section['edges'] = [];
  const low = new Vector2(Infinity, Infinity), high = new Vector2(-Infinity, -Infinity);
  for (const [a, b, c] of triangles) {
    const points: Vector2[] = [];
    for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
      if ((from.y < height) === (to.y < height)) continue;
      const t = (height - from.y) / (to.y - from.y);
      points.push(new Vector2(MathUtils.lerp(from.x, to.x, t), MathUtils.lerp(from.z, to.z, t)));
    }
    if (points.length !== 2 || side * (points[0]!.y + points[1]!.y) <= 0) continue;
    const [p, q] = points as [Vector2, Vector2];
    low.min(p).min(q);
    high.max(p).max(q);
    edges.push([p, q]);
  }
  if (!edges.length) return undefined;
  const centre = low.add(high).multiplyScalar(0.5);
  for (const [p, q] of edges) { p.sub(centre); q.sub(centre); }
  return { centre, edges };
}

function radius(section: Section, along: Vector2): number {
  const edge = new Vector2();
  let outer = 0;
  for (const [from, to] of section.edges) {
    edge.subVectors(to, from);
    const determinant = along.cross(edge);
    if (Math.abs(determinant) < 1e-8) continue;
    const t = from.cross(along) / determinant;
    if (t >= 0 && t <= 1) outer = Math.max(outer, from.cross(edge) / determinant);
  }
  return outer;
}

/** Reforme la bande de l'ancien ourlet entre deux sections intactes, en pose de repos. */
export function fairBibProfile(triangles: readonly Triangle[]): void {
  const low = 0.54, high = 0.755;
  const vertices = new Set(triangles.flat());
  const centre = new Vector2(), radial = new Vector2();
  for (const side of [-1, 1]) {
    const bottom = section(triangles, low, side);
    const top = section(triangles, high, side);
    if (!bottom || !top) continue;
    for (const point of vertices) {
      if (point.y <= low || point.y >= high || side * point.z <= 0) continue;
      const t = (point.y - low) / (high - low);
      centre.copy(bottom.centre).lerp(top.centre, t);
      radial.set(point.x, point.z).sub(centre);
      const length = radial.length();
      if (length < 1e-6) continue;
      radial.multiplyScalar(1 / length);
      const lower = radius(bottom, radial), upper = radius(top, radial);
      if (!lower || !upper) continue;
      const blend = MathUtils.smoothstep(point.y, low, 0.595) * (1 - MathUtils.smoothstep(point.y, 0.688, high));
      const target = MathUtils.lerp(length, MathUtils.lerp(lower, upper, t), blend);
      point.x = centre.x + radial.x * target;
      point.z = centre.y + radial.y * target;
    }
  }
}
