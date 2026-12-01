import { Color, CylinderGeometry, ExtrudeGeometry, Group, Mesh, Shape, Vector3 } from 'three/webgpu';
import type { RouteTrack } from '@allezrobert/shared';
import { box, flatVertexMaterial, LandProbe, MeshBuilder, part, template, type Template } from './lowPolyKit.ts';
import { drawnRoads, roadClearance } from './roadAvoid.ts';
import type { LoadedTile } from './types.ts';

function camperTemplate(accent: string, motorhome: boolean, awningSide: number) {
  const end = motorhome ? 3.1 : 2.4;
  const tail = motorhome ? -3.2 : -2.45;
  const profile = new Shape();
  profile.moveTo(tail, 0.54);
  profile.lineTo(end - 0.12, 0.54);
  profile.lineTo(end, motorhome ? 1.18 : 0.95);
  profile.lineTo(end - (motorhome ? 0.66 : 0.45), motorhome ? 2.05 : 2.26);
  if (motorhome) profile.lineTo(1.45, 2.05);
  profile.lineTo(motorhome ? 1.3 : end - 0.67, 2.5);
  profile.lineTo(tail + 0.22, 2.5);
  profile.lineTo(tail, 2.24);
  profile.closePath();
  const shell = new ExtrudeGeometry(profile, { depth: 2.13, bevelSize: 0.055, bevelThickness: 0.055, bevelSegments: 1, steps: 1, curveSegments: 1 })
    .translate(0, 0, -1.065);
  const pieces = [part(shell, '#ece8df')];
  const add = (w: number, h: number, d: number, x: number, y: number, z: number, paint: string) => {
    pieces.push(part(box(w, h, d, x, y, z), paint));
  };
  add(end - tail - 0.18, 0.19, 2.19, (end + tail) / 2, 0.69, 0, '#a2a19a');
  add(0.58, 0.09, 0.7, -0.5, 2.59, 0, '#525b61');
  for (const side of [-1, 1]) {
    const z = side * 1.11;
    for (const axle of motorhome ? [-1.85, 2.1] : [-0.26]) {
      const position = side * 1.02;
      pieces.push(part(new CylinderGeometry(0.37, 0.37, 0.25, 16).rotateX(Math.PI / 2).translate(axle, 0.36, position), '#292d30'));
      pieces.push(part(new CylinderGeometry(0.19, 0.19, 0.035, 12).rotateX(Math.PI / 2).translate(axle, 0.36, side * 1.15), '#91989b'));
    }
    add(motorhome ? 4.65 : 3.98, 0.13, 0.023, motorhome ? -0.72 : -0.21, 1.13, z, accent);
    add(1.39, 0.69, 0.027, -1.66, 1.85, z, '#28343c');
    add(1.28, 0.56, 0.027, -1.66, 1.85, z + side * 0.012, '#536d79');
    add(0.025, 0.56, 0.032, -1.66, 1.85, z + side * 0.019, '#303e48');
    add(0.17, 0.17, 0.09, tail + 0.04, 0.82, side * 0.96, '#9d3542');
    if (motorhome) {
      add(0.69, 0.56, 0.035, 2.10, 1.68, z, '#3a515e');
      add(0.17, 0.15, 0.19, 2.43, 1.59, side * 1.21, '#32393d');
      add(0.08, 0.16, 0.34, end + 0.025, 0.91, side * 0.77, '#e2e8de');
    }
  }
  add(0.77, 1.62, 0.025, 0.49, 1.48, awningSide * 1.115, '#a8aba5');
  add(0.70, 1.54, 0.026, 0.49, 1.48, awningSide * 1.126, '#eeeae1');
  add(0.38, 0.45, 0.029, 0.49, 1.84, awningSide * 1.14, '#455f6d');
  add(0.14, 0.044, 0.044, 0.72, 1.36, awningSide * 1.15, '#292d30');
  if (motorhome) {
    const windshield = box(0.055, 0.78, 1.84).rotateZ(0.65).translate(2.84, 1.61, 0);
    pieces.push(part(windshield, '#425c6c'));
    add(0.065, 0.18, 0.8, end + 0.017, 0.82, 0, '#555b5e');
    add(0.06, 0.095, 0.32, end + 0.008, 0.66, 0, '#dadbd9');
  } else {
    add(0.94, 0.12, 0.2, end + 0.27, 0.42, 0, '#575c61');
    add(0.10, 0.41, 0.10, end + 0.49, 0.2, 0, '#929699');
    pieces.push(part(box(2.8, 0.045, 1.62).rotateX(awningSide * 0.11)
      .translate(-0.49, 2.17, awningSide * 1.87), '#c9baa1'));
    for (const x of [-1.82, 0.84]) add(0.038, 2.09, 0.038, x, 1.045, awningSide * 2.61, '#7f8280');
  }
  return template(pieces);
}

export interface SpectatorPlace {
  distance: number;
  side: number;
}

interface CamperArea {
  center: { x: number; z: number };
  places: SpectatorPlace[];
  mesh?: Mesh;
  parked: Array<{ x: number; z: number }>;
  tried: boolean;
}

const AREA_M = 110;
const BUILD_M = 260;
const FORGET_M = 380;
const colours = ['#527d78', '#b16f50', '#567895', '#a95345', '#8a8665'];

/** Décor de course généré à partir des spectateurs acceptés par Crowd. */
export class SpectatorCampers {
  readonly group = new Group();
  private readonly areas = new Map<number, CamperArea>();
  private readonly probe: LandProbe;
  private readonly material = flatVertexMaterial();
  private readonly templates = new Map<string, Template>();
  private readonly roads = new WeakMap<LoadedTile, ReturnType<typeof roadClearance>>();
  private untilScan = 0;

  constructor(
    private readonly track: RouteTrack,
    spectators: readonly SpectatorPlace[],
    tileAt: (x: number, z: number) => LoadedTile | undefined,
    heightAt: (x: number, z: number) => number,
    private readonly treesIn: (minX: number, minZ: number, maxX: number, maxZ: number) => number[],
  ) {
    this.probe = new LandProbe(tileAt, heightAt);
    this.group.name = 'spectator-campers';
    const sampled = new Set<number>();
    for (const place of spectators) {
      const bin = Math.floor(place.distance / 8) * 2 + (place.side > 0 ? 1 : 0);
      if (sampled.has(bin)) continue;
      sampled.add(bin);
      const key = Math.floor(place.distance / AREA_M);
      let area = this.areas.get(key);
      if (!area) {
        area = { center: track.sample(place.distance), places: [], parked: [], tried: false };
        this.areas.set(key, area);
      }
      area.places.push(place);
    }
    for (const [key, area] of this.areas) {
      const middle = (key + 0.5) * AREA_M;
      area.places.sort((a, b) => Math.abs(a.distance - middle) - Math.abs(b.distance - middle) || a.side - b.side);
    }
  }

  update(dt: number, focus: { x: number; z: number }): void {
    this.untilScan -= dt;
    if (this.untilScan > 0) return;
    this.untilScan = 0.3;
    for (const [key, area] of this.areas) {
      const distance = Math.hypot(area.center.x - focus.x, area.center.z - focus.z);
      if (area.mesh) {
        if (distance > FORGET_M) this.remove(area);
        else area.mesh.castShadow = distance < 110;
      } else if (distance < BUILD_M && !area.tried) this.build(key, area);
    }
  }

  private build(key: number, area: CamperArea): void {
    this.probe.forget();
    const { x, z } = area.center;
    const radius = AREA_M + 25;
    this.probe.setTrees(this.treesIn(x - radius, z - radius, x + radius, z + radius));
    const builder = new MeshBuilder(2400);
    let pending = false;
    for (const { distance, side } of area.places) {
      const width = this.track.widthAt(distance) / 2;
      // Au-delà du public et des barrières, en privilégiant la place la plus proche de la route.
      for (const setback of [7, 11, 15]) {
        const p = this.track.positionAt(distance, side * (width + setback));
        if ([...this.areas.values()].some(other => other.parked.some(q => Math.hypot(p.x - q.x, p.z - q.z) < 10))) continue;
        const sideX = -p.dirZ;
        const sideZ = p.dirX;
        let flat = true;
        const heights: number[] = [];
        for (const along of [-3.6, 0, 3.6]) {
          for (const cross of [-2.7, 0, 2.7]) {
            const x = p.x + p.dirX * along + sideX * cross;
            const z = p.z + p.dirZ * along + sideZ * cross;
            const tile = this.probe.tileAt(x, z);
            const y = this.probe.heightAt(x, z);
            if (!tile || !Number.isFinite(y)) { pending = true; flat = false; break; }
            if (!this.probe.read(x, z)) { pending = true; flat = false; break; }
            // Le raster peut signaler une forêt entière ou du sable. Les troncs placés et la pente
            // décident si l'on peut se garer dans une clairière, près d'un col ou dans un désert.
            if (this.probe.water > 0.15 || this.probe.urban > 0.72 || this.probe.buildingNear(x, z, 0.9) || this.probe.treeNear(x, z, 0.85)) { flat = false; break; }
            let clearance = this.roads.get(tile);
            if (!clearance) {
              clearance = roadClearance(drawnRoads(tile.features.roads ?? [], true));
              this.roads.set(tile, clearance);
            }
            if ((clearance(x, z)?.d ?? Infinity) < 0.8) { flat = false; break; }
            heights.push(y);
          }
          if (!flat) break;
        }
        if (!flat) continue;
        const forwardGrade = (heights[7]! - heights[1]!) / 7.2;
        const crossGrade = (heights[5]! - heights[3]!) / 5.4;
        if (Math.abs(forwardGrade) > 0.27 || Math.abs(crossGrade) > 0.22) continue;
        if (heights.some((h, i) => Math.abs(h - (heights[4]! + forwardGrade * (Math.floor(i / 3) - 1) * 3.6 + crossGrade * (i % 3 - 1) * 2.7)) > 0.28)) continue;
        const forward = new Vector3(p.dirX, forwardGrade, p.dirZ).normalize();
        const up = new Vector3(sideX, crossGrade, sideZ).cross(forward).normalize();
        const across = forward.clone().cross(up);
        const n = area.parked.length;
        const motorhome = (key + n) % 2 === 0;
        const colour = colours[(key + n * 2) % colours.length]!;
        const id = `${colour}|${motorhome}|${side}`;
        let model = this.templates.get(id);
        if (!model) {
          model = camperTemplate(colour, motorhome, -side);
          this.templates.set(id, model);
        }
        builder.putBasis(model, p.x, heights[4]! - 0.04, p.z,
          forward.x, forward.y, forward.z, up.x, up.y, up.z, across.x, across.y, across.z, 1, 1, 1);
        if (!motorhome) {
          const poleSide = -side * 2.45;
          const x = p.x + across.x * poleSide;
          const z = p.z + across.z * poleSide;
          const y = this.probe.heightAt(x, z);
          const yaw = Math.atan2(-p.dirZ, p.dirX);
          builder.put(flag, x, y, z, yaw, 1, 1, 1, white);
        }
        area.parked.push(p);
        break;
      }
      if (area.parked.length === 2) break;
    }
    const geometry = builder.geometry();
    area.tried = !!geometry || !pending;
    if (!geometry) return;
    const mesh = new Mesh(geometry, this.material);
    mesh.name = `spectator-camp-${key}`;
    mesh.receiveShadow = true;
    area.mesh = mesh;
    this.group.add(mesh);
  }

  private remove(area: CamperArea): void {
    area.mesh?.geometry.dispose();
    area.mesh?.removeFromParent();
    area.mesh = undefined;
    area.parked.length = 0;
    area.tried = false;
  }

  dispose(): void {
    for (const area of this.areas.values()) this.remove(area);
    this.group.removeFromParent();
    this.material.dispose();
  }
}

const white = new Color(0xffffff);
const flag = template([
  part(box(0.045, 2.8, 0.045, 0, 1.4, 0), '#717479'),
  ...['#264e98', '#faf3e6', '#c4323e'].map((shade, i) => part(box(0.31, 0.51, 0.028, 0.17 + i * 0.31, 2.55 - i * 0.04, 0), shade)),
]);
