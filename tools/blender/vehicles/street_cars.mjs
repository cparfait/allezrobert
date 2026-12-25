/**
 * Voitures de tous les jours (1974 à 2002) tirées de « Rally Cars Low Poly 3D Models » de Kayque Rotondo (CC0 1.0,
 * https://github.com/kayquer/rally-cars-low-poly-3d-models) : un .glb par voiture, à passer ensuite dans optimize.mjs.
 *
 * - une carrosserie d'un seul tenant (portes, capot, hayon) et quatre roues « wheel_* » centrées sur leur axe ; ombre et
 *   sièges retirés, vitres sombres et opaques ;
 * - deux matières seulement : `paint` (texture de la carrosserie, dont l'alpha vaut 0 là où la peinture se recolore et 1 sur
 *   les phares, feux, joints et baguettes : apps/client/src/world/vehiclePaint.ts) et `trim` (roues, chromes, vitres et
 *   plaque française dans un petit atlas).
 *
 * Usage : node vehicles/street_cars.mjs <dossier du dépôt cloné> <dossier de sortie>
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';

const [SRC, OUT] = process.argv.slice(2);
if (!SRC || !OUT) {
  console.error('usage : street_cars.mjs <dépôt cloné> <sortie>');
  process.exit(1);
}
/** [modèle d'origine, nom dans le jeu, plaque] */
const CARS = [
  ['street_hatchback_bombom', 'petite-1974', '418 RB 75'],
  ['street_coupe_dengo', 'coupe-1977', '902 KV 78'],
  ['street_wagon_rapadura', 'break-1982', '257 TZ 63'],
  ['street_hatchback_fosforo', 'compacte-1983', '731 BD 91'],
  ['street_hatchback_rastilho', 'sportive-1984', '64 GTR 59'],
  ['street_hatchback_lampejo', 'compacte-1991', '385 HL 69'],
  ['street_hatchback_cocada', 'petite-1992', '516 PM 13'],
  ['street_minivan_pudim', 'monospace-1996', 'AK-274-RB'],
  ['street_hatchback_pirulito', 'citadine-1997', 'BT-618-VL'],
  ['street_hatchback_polvora', 'compacte-1998', 'CE-093-ZR'],
  ['street_hatchback_brigadeiro', 'compacte-1999', 'DP-547-KM'],
  ['street_hatchback_jujuba', 'citadine-2002', 'EH-302-TB'],
];
const BODY_PX = 1024;
/** Matières qui lisent la texture de carrosserie. */
const ON_BODY = ['Body', 'Headlights', 'Taillights'];
/** Atlas de 256 px : cases des textures, et pastilles unies de 16 px. */
const ATLAS = 256;
const CELLS = { Wheel: [0, 0, 256, 128], Plate: [0, 128, 128, 32] };
const FLAT = { Glass: '#0d1114', Housing: '#121214', Black: '#121214', Chrome: '#b9bcc2' };
const FLAT_Y = 208;

const io = new NodeIO();

/** Couleur des joints et baguettes des textures d'origine. */
const DARK = [41, 40, 43];

/**
 * Texture de carrosserie : alpha 0 sur la teinte dominante (la peinture), 1 sur le reste. Les traits sombres lissés ou à
 * demi transparents sont démêlés de la teinte d'origine, sans quoi un liseré vert resterait sur une voiture repeinte.
 */
async function bodyTexture(file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const count = new Map();
  for (let i = 0; i < data.length; i += 3) {
    const k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  const k = [...count].sort((a, b) => b[1] - a[1])[0][0];
  const main = [k >> 16, (k >> 8) & 255, k & 255];
  const axis = main.map((c, j) => c - DARK[j]);
  const len2 = axis.reduce((s, c) => s + c * c, 0);
  const tint = (c) => c.map((v) => v - (c[0] + c[1] + c[2]) / 3);
  const mainTint = tint(main);
  const vivid = Math.hypot(...mainTint) > 30;
  /** Même teinte que la peinture en plus sombre : bavure de la compression autour d'un joint. */
  const smudge = (px) => {
    const c = tint(px);
    const dot = c.reduce((s, v, j) => s + v * mainTint[j], 0);
    return vivid && Math.max(...px) < Math.max(...main) * 0.96 && dot > 0.85 * Math.hypot(...c) * Math.hypot(...mainTint);
  };
  const out = Buffer.alloc((data.length / 3) * 4);
  let painted = 0;
  for (let i = 0, o = 0; i < data.length; i += 3, o += 4) {
    const px = [data[i], data[i + 1], data[i + 2]];
    // Part de peinture d'un point pris entre la teinte dominante et le sombre des joints.
    const t = Math.min(1, Math.max(0, px.reduce((s, c, j) => s + (c - DARK[j]) * axis[j], 0) / len2));
    const off = Math.hypot(...px.map((c, j) => c - DARK[j] - axis[j] * t));
    const near = Math.hypot(...px.map((c, j) => c - main[j])) < 34;
    const mixed = near || off < 14 || smudge(px);
    if (mixed && t > 0.5) painted++;
    (mixed ? DARK : px).forEach((c, j) => (out[o + j] = c));
    out[o + 3] = near ? 0 : mixed ? Math.round((1 - t) * 255) : 255;
  }
  const png = await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).resize(BODY_PX, BODY_PX, { kernel: 'cubic' }).png().toBuffer();
  return { png, painted: painted / (data.length / 3) };
}

/** Plaque d'immatriculation française (numéros inventés) : anciennes en noir sur blanc, récentes à bandes bleues. */
const plate = (text) => {
  const euro = text.includes('-');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="32"><rect width="128" height="32" fill="#f3f3ee"/>${euro ? '<rect width="12" height="32" fill="#1d3f94"/><rect x="116" width="12" height="32" fill="#1d3f94"/>' : ''}<text x="64" y="24" font-family="DejaVu Sans" font-weight="bold" font-size="${euro ? 17 : 19}" text-anchor="middle" fill="#111">${text}</text></svg>`);
};

async function convert([id, name, number]) {
  const src = await io.read(join(SRC, 'models', `${id}.glb`));
  const layers = [];
  for (const [m, [x, y, w, h]] of Object.entries(CELLS)) {
    const from = m === 'Wheel' ? readFileSync(join(SRC, 'textures_hd', `${id}_wheel.webp`)) : plate(number);
    layers.push({ input: await sharp(from).resize(w, h, { fit: 'fill' }).flatten({ background: '#121214' }).png().toBuffer(), left: x, top: y });
  }
  Object.values(FLAT).forEach((c, i) => layers.push({ input: { create: { width: 16, height: 16, channels: 3, background: c } }, left: i * 16, top: FLAT_Y }));
  const atlas = await sharp({ create: { width: ATLAS, height: ATLAS, channels: 3, background: '#121214' } }).composite(layers).png().toBuffer();
  const body = await bodyTexture(join(SRC, 'textures_hd', `${id}_body.webp`));

  const doc = new Document();
  const buffer = doc.createBuffer();
  const mats = {
    paint: doc.createMaterial('paint').setBaseColorTexture(doc.createTexture('paint').setImage(body.png).setMimeType('image/png')).setMetallicFactor(0).setRoughnessFactor(0.4),
    trim: doc.createMaterial('trim').setBaseColorTexture(doc.createTexture('trim').setImage(atlas).setMimeType('image/png')).setMetallicFactor(0).setRoughnessFactor(0.4),
  };
  const scene = doc.createScene(name);
  const empty = () => ({ paint: { p: [], n: [], t: [] }, trim: { p: [], n: [], t: [] } });
  const add = (into, node, origin) => {
    const M = node.getWorldMatrix();
    for (const prim of node.getMesh().listPrimitives()) {
      const m = prim.getMaterial().getName();
      const cell = CELLS[m];
      const flat = Object.keys(FLAT).indexOf(m);
      if (!ON_BODY.includes(m) && !cell && flat < 0) throw new Error(`${id} : matière inconnue ${m}`);
      const g = into[ON_BODY.includes(m) ? 'paint' : 'trim'];
      const [P, N, T] = ['POSITION', 'NORMAL', 'TEXCOORD_0'].map((s) => prim.getAttribute(s));
      for (const i of prim.getIndices().getArray()) {
        const [x, y, z] = P.getElement(i, []);
        const [a, b, c] = N.getElement(i, []);
        // Repères sans rotation ni échelle dans ces fichiers : translation seule.
        g.p.push(x + M[12] - origin[0], y + M[13] - origin[1], z + M[14] - origin[2]);
        g.n.push(a, b, c);
        let [u, v] = T ? T.getElement(i, []) : [0.5, 0.5];
        if (cell) {
          // Demi-texel de marge : pas de débordement d'une case sur l'autre.
          u = (cell[0] + 1 + Math.min(1, Math.max(0, u)) * (cell[2] - 2)) / ATLAS;
          v = (cell[1] + 1 + Math.min(1, Math.max(0, v)) * (cell[3] - 2)) / ATLAS;
        } else if (flat >= 0) {
          u = (flat * 16 + 8) / ATLAS;
          v = (FLAT_Y + 8) / ATLAS;
        }
        g.t.push(u, v);
      }
    }
  };
  const emit = (label, groups, at) => {
    const mesh = doc.createMesh(label);
    for (const [m, g] of Object.entries(groups)) {
      if (!g.p.length) continue;
      const acc = (type, a) => doc.createAccessor().setType(type).setArray(new Float32Array(a)).setBuffer(buffer);
      mesh.addPrimitive(doc.createPrimitive().setMaterial(mats[m]).setAttribute('POSITION', acc('VEC3', g.p)).setAttribute('NORMAL', acc('VEC3', g.n)).setAttribute('TEXCOORD_0', acc('VEC2', g.t)));
    }
    scene.addChild(doc.createNode(label).setMesh(mesh).setTranslation(at));
  };
  const shell = empty();
  let ground = Infinity;
  const wheels = [];
  for (const node of src.getRoot().listNodes()) {
    const label = node.getName();
    if (!node.getMesh() || /^(Shadow|Interior)$/.test(label)) continue;
    if (/^Wheel_/.test(label)) wheels.push(node);
    else add(shell, node, [0, 0, 0]);
  }
  for (const w of wheels) {
    const g = empty();
    const at = w.getWorldTranslation();
    add(g, w, at);
    for (let i = 1; i < g.trim.p.length; i += 3) ground = Math.min(ground, g.trim.p[i] + at[1]);
    emit(w.getName().toLowerCase(), g, at);
  }
  emit('body', shell, [0, 0, 0]);
  if (wheels.length !== 4 || Math.abs(ground) > 0.03) throw new Error(`${id} : ${wheels.length} roues, bas à ${ground.toFixed(3)} m`);
  const ys = shell.paint.p.filter((_, i) => i % 3 === 2);
  await io.write(join(OUT, `${name}.glb`), doc);
  console.log(`${name} : ${(Math.max(...ys) - Math.min(...ys)).toFixed(2)} m, peinture ${(body.painted * 100).toFixed(0)} % de la texture`);
}

mkdirSync(OUT, { recursive: true });
for (const car of CARS) await convert(car);
