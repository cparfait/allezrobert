// Mesure la position des mains du coureur V3 dans une posture : c'est la seule façon de savoir si « le perso
// attrape le guidon » (les os ne sont que numérotés, rien ne le dit à l'œil dans le code).
//
//   node tools/blender/measure_hands.mjs <clip> <Male|Female> [modele.glb]
//   node tools/blender/measure_hands.mjs --file <clip.json de l'étude> [modele.glb]
//
// Sortie : position des mains dans le repère du vélo (x avant, y latéral, z haut), à comparer aux bornes du
// poste de pilotage données par tools/blender/bikes/inspect_mats.py.
import { readFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const fileIndex = argv.indexOf('--file');
const studyFile = fileIndex >= 0 ? argv[fileIndex + 1] : undefined;
const rest = argv.filter((value, index) => index !== fileIndex && index !== fileIndex + 1);
const [clipName, rig = 'Male', modelPath = 'apps/client/public/models/avatar/v3/rider/homme.glb'] = rest;
const V3 = 'apps/client/public/models/avatar/v3/';

function glbJson(path) {
  const buffer = readFileSync(path);
  let offset = 12;
  while (offset < buffer.length) {
    const length = buffer.readUInt32LE(offset);
    const type = buffer.readUInt32LE(offset + 4);
    if (type === 0x4e4f534a) return JSON.parse(buffer.toString('utf8', offset + 8, offset + 8 + length));
    offset += 8 + length;
  }
  throw new Error('bloc JSON absent : ' + path);
}

const normalize = (q) => {
  const length = Math.hypot(...q) || 1;
  return q.map((x) => x / length);
};

// Quaternion compact 30 bits (rotation() dans animation.ts).
function compactRotation(value) {
  const components = [20, 10, 0].map((shift) => (((value >>> shift) & 1023) - 511.5) * Math.SQRT1_2 / 511.5);
  components.splice(value >>> 30, 0, Math.sqrt(Math.max(0, 1 - components.reduce((length, x) => length + x * x, 0))));
  return normalize(components);
}

const multiply = (a, b) => {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
};

function rotate(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1];
  const iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0];
  const iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}

function decompose(m) {
  const m00 = m[0], m01 = m[4], m02 = m[8];
  const m10 = m[1], m11 = m[5], m12 = m[9];
  const m20 = m[2], m21 = m[6], m22 = m[10];
  const sx = Math.hypot(m00, m10, m20), sy = Math.hypot(m01, m11, m21), sz = Math.hypot(m02, m12, m22);
  const r00 = m00 / sx, r10 = m10 / sx, r20 = m20 / sx;
  const r01 = m01 / sy, r11 = m11 / sy, r21 = m21 / sy;
  const r02 = m02 / sz, r12 = m12 / sz, r22 = m22 / sz;
  const trace = r00 + r11 + r22;
  let q;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    q = [(r21 - r12) * s, (r02 - r20) * s, (r10 - r01) * s, 0.25 / s];
  } else if (r00 > r11 && r00 > r22) {
    const s = 2 * Math.sqrt(1 + r00 - r11 - r22);
    q = [0.25 * s, (r01 + r10) / s, (r02 + r20) / s, (r21 - r12) / s];
  } else if (r11 > r22) {
    const s = 2 * Math.sqrt(1 + r11 - r00 - r22);
    q = [(r01 + r10) / s, 0.25 * s, (r12 + r21) / s, (r02 - r20) / s];
  } else {
    const s = 2 * Math.sqrt(1 + r22 - r00 - r11);
    q = [(r02 + r20) / s, (r12 + r21) / s, 0.25 * s, (r10 - r01) / s];
  }
  return { t: [m[12], m[13], m[14]], q: normalize(q) };
}

// --- clip
// Un clip du jeu (clips.json) ou un clip d'origine de l'étude ({nom, duree, pistes}).
const clip = studyFile
  ? (() => {
      const source = JSON.parse(readFileSync(studyFile, 'utf8'));
      return { name: source.nom, rig: 'Origine', keys: source.pistes, duration: source.duree };
    })()
  : JSON.parse(readFileSync(V3 + 'clips.json', 'utf8')).find((entry) => entry.name === clipName && entry.rig === rig);
if (!clip) throw new Error('clip introuvable : ' + clipName + '/' + rig);
const poses = new Map();
const push = (bone, key) => {
  if (!poses.has(bone)) poses.set(bone, []);
  poses.get(bone).push(key);
};
if (clip.keys) {
  for (const { b, t, q, p } of clip.keys) {
    t.forEach((time, i) => push(b, {
      rotation: q && q.length >= i * 4 + 4 ? normalize(q.slice(i * 4, i * 4 + 4)) : undefined,
      position: p && p.length >= i * 3 + 3 ? p.slice(i * 3, i * 3 + 3) : undefined,
    }));
  }
} else {
  const view = new DataView(Uint8Array.from(Buffer.from(clip.data, 'base64')).buffer);
  for (const [offset0, count, bone, flags] of clip.tracks) {
    let offset = offset0;
    for (let i = 0; i < count; i++) {
      offset += clip.timeBytes ?? 1;
      const key = {};
      if (flags & 1) { key.rotation = compactRotation(view.getUint32(offset, true)); offset += 4; }
      if (flags & 2) {
        key.position = [0, 2, 4].map((i2) => {
          const n = view.getUint16(offset + i2, true);
          return (n & 32768 ? -1 : 1) * (n & 32767) / 32768;
        });
        offset += 6;
      }
      push(bone, key);
    }
  }
}
const pose = new Map();
for (const [bone, keys] of poses) pose.set(bone, keys[Math.floor(keys.length / 3)] ?? keys[0]);

// --- squelette + cinématique directe
const rider = glbJson(modelPath);
const joints = rider.skins[0].joints;
const parent = new Map();
rider.nodes.forEach((node, index) => (node.children ?? []).forEach((child) => parent.set(child, index)));

function localOf(nodeIndex) {
  const node = rider.nodes[nodeIndex];
  const rest = node.matrix ? decompose(node.matrix) : { t: node.translation ?? [0, 0, 0], q: normalize(node.rotation ?? [0, 0, 0, 1]) };
  const boneIndex = joints.indexOf(nodeIndex);
  const key = boneIndex >= 0 ? pose.get(boneIndex) : undefined;
  return { t: key?.position ?? rest.t, q: key?.rotation ?? rest.q };
}

function worldOf(nodeIndex) {
  const chain = [];
  for (let index = nodeIndex; index !== undefined; index = parent.get(index)) chain.unshift(index);
  let position = [0, 0, 0];
  let rotation = [0, 0, 0, 1];
  for (const index of chain) {
    const { t, q } = localOf(index);
    const offset = rotate(rotation, t);
    position = position.map((value, i) => value + offset[i]);
    rotation = multiply(rotation, q);
  }
  return position;
}

const bones = rider.nodes
  .map((node, index) => ({ name: node.name, index }))
  .filter((bone) => /^os_/.test(bone.name ?? ''))
  .map((bone) => {
    const [x, y, z] = worldOf(bone.index);
    return { name: bone.name, forward: x, up: y, lateral: z }; // glTF : x avant, y haut, z latéral
  });

if (process.env.DUMP) {
  console.log('tous les os (avant | latéral | haut) :');
  for (const bone of bones.slice().sort((a, b) => b.up - a.up)) {
    console.log('  ' + bone.name.padEnd(8) + ' ' + bone.forward.toFixed(3).padStart(6) + ' | ' + bone.lateral.toFixed(3).padStart(6) + ' | ' + bone.up.toFixed(3).padStart(5));
  }
}
const feet = bones.filter((bone) => bone.up < 0.45 && Math.abs(bone.lateral) > 0.03).sort((a, b) => a.up - b.up).slice(0, 4);
console.log('  pieds (les plus bas) :');
for (const foot of feet) console.log('    ' + foot.name.padEnd(8) + ' avant ' + foot.forward.toFixed(3) + ' | latéral ' + foot.lateral.toFixed(3) + ' | haut ' + foot.up.toFixed(3));
const HAND_BONES = ['os_47', 'os_49', 'os_50', 'os_67', 'os_69', 'os_70'];
const hands = bones.filter((bone) => HAND_BONES.includes(bone.name));
console.log(`${clip.name}/${rig} — ${modelPath.split(/[\\/]/).pop()}`);
for (const hand of hands) {
  console.log(`  ${hand.name.padEnd(8)} avant ${hand.forward.toFixed(3)} | latéral ${hand.lateral.toFixed(3)} | haut ${hand.up.toFixed(3)}`);
}
