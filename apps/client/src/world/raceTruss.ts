import { BoxGeometry, Quaternion, Vector3 } from 'three/webgpu';

/** Four steel chords with diagonals in all four faces, along local +Y. */
export function raceTrussParts(length: number, width: number, depth: number): BoxGeometry[] {
  const parts: BoxGeometry[] = [];
  const up = new Vector3(0, 1, 0);
  const direction = new Vector3();
  const rotation = new Quaternion();
  const corners = [
    new Vector3(-width / 2, 0, -depth / 2),
    new Vector3(width / 2, 0, -depth / 2),
    new Vector3(width / 2, 0, depth / 2),
    new Vector3(-width / 2, 0, depth / 2),
  ];
  for (const { x, z } of corners) {
    parts.push(new BoxGeometry(0.055, length, 0.055).translate(x, length / 2, z));
  }
  const bays = Math.max(1, Math.round(length / 0.66));
  const step = length / bays;
  for (let side = 0; side < corners.length; side++) {
    const a = corners[side]!;
    const b = corners[(side + 1) % corners.length]!;
    const cross = (y0: number, y1: number): void => {
      direction.set(b.x - a.x, y1 - y0, b.z - a.z);
      const span = direction.length();
      rotation.setFromUnitVectors(up, direction.divideScalar(span));
      parts.push(new BoxGeometry(0.032, span, 0.032)
        .applyQuaternion(rotation)
        .translate((a.x + b.x) / 2, (y0 + y1) / 2, (a.z + b.z) / 2));
    };
    for (let i = 0; i < bays; i++) {
      const bottom = i * step;
      const top = bottom + step;
      cross(bottom, bottom);
      if (i % 2 === 0) cross(bottom, top);
      else cross(top, bottom);
    }
    cross(length, length);
  }
  return parts;
}
