import { Vector3 } from 'three/webgpu';
import { DEFAULT_LOOK, encodeFace, type AvatarLook, type FaceShape } from '@allezrobert/shared';
import type { createEngine } from '../engine/renderer.ts';
import { hasV3Access, requestV3Access } from '../engine/v3Access.ts';
import { settleV3 } from '../game/v3Crowd.ts';
import { loadBikeFamily } from '../rider/bikes.ts';
import { GltfRiderAvatar } from '../rider/gltfAvatar.ts';
import { V3_DEFAULT_BIKE, V3_DEFAULT_KIT, V3Visual } from '../v3/visuals.ts';

declare const __AR_V3_PROTECTED__: boolean;

// Réglages d'essai des morphes MPFB déjà utilisés par le jeu. Ils ne changent pas le squelette de départ.
const courseShape = {
  male: { weight: -0.34, muscle: 0.72, shoulders: 0.28, neckWidth: -0.45, headDepth: -0.34, headWidth: -0.18 },
  female: { weight: -0.22, muscle: 0.48, shoulders: 0.16, neckWidth: -0.28, headDepth: -0.24, headWidth: -0.12 },
} satisfies Record<'male' | 'female', FaceShape>;

export async function showMorphologyTrial(engine: Awaited<ReturnType<typeof createEngine>>, params: URLSearchParams): Promise<void> {
  const { scene, camera, renderer } = engine;
  const source = renderer.domElement;
  const log = document.getElementById('log');
  const female = params.has('female');
  const sex = female ? 'female' : 'male';
  const pose = params.has('danseuse') ? 'standing' : 'seated';
  const crank = Math.PI / 2;
  const baseShape: FaceShape = female ? { sex: -1 } : {};
  const look: AvatarLook = {
    ...DEFAULT_LOOK, heightCm: female ? 165 : 175, face: encodeFace(baseShape),
    bikeModel: 's26-04-visma-s5', jersey: '#e9edf0', jerseyAccent: '#e9edf0',
  };
  await loadBikeFamily('aero');
  const baseline = new GltfRiderAvatar(look);
  const trial = new GltfRiderAvatar({ ...look, face: encodeFace({ ...baseShape, ...courseShape[sex] }) });
  for (const avatar of [baseline, trial]) {
    avatar.setGesture({ hands: 'hoods', crank });
    for (let frame = 0; frame < 75; frame++) avatar.update(1 / 60, 80, 9, pose);
    scene.add(avatar.root);
    avatar.root.updateMatrixWorld(true);
  }

  const contacts = Object.fromEntries(['hand_l', 'hand_r', 'foot_l', 'foot_r'].map(name => {
    const before = baseline.root.getObjectByName(name)?.getWorldPosition(new Vector3());
    const after = trial.root.getObjectByName(name)?.getWorldPosition(new Vector3());
    return [name, before && after ? before.distanceTo(after) * 1000 : null];
  }));

  if (log) log.textContent = 'Chargement de la référence Bêta…';
  const betaAvatar = new GltfRiderAvatar(look);
  scene.add(betaAvatar.root);
  let reference: V3Visual | undefined;
  if (!__AR_V3_PROTECTED__ || await hasV3Access() || await requestV3Access()) {
    reference = new V3Visual(betaAvatar.v3Mount(), undefined, error => console.warn('[morphologie] Bêta', error));
    reference.set(look, { bike: V3_DEFAULT_BIKE, color: 0, body: 'standard', sex, kit: { ...V3_DEFAULT_KIT } });
    await settleV3([reference], 30_000);
    reference.update(0, 80, 9, pose, { crank });
  }

  const figures = [
    { title: 'Réel actuel', avatar: baseline },
    { title: 'Réel · essai de morphologie', avatar: trial },
  ];
  if (reference?.posed) figures.push({ title: 'Bêta · référence', avatar: betaAvatar });
  else betaAvatar.root.visible = false;

  const width = 600;
  const height = 440;
  const sheet = document.createElement('canvas');
  sheet.width = width * figures.length;
  sheet.height = height * 2;
  sheet.setAttribute('aria-label', 'Comparaison des silhouettes de cyclistes, de profil et de trois quarts');
  sheet.dataset.morphology = sex;
  sheet.dataset.beta = reference?.posed ? 'visible' : 'unavailable';
  sheet.dataset.contacts = JSON.stringify(contacts);
  sheet.dataset.backend = engine.backend;
  const context = sheet.getContext('2d');
  if (!context) throw new Error('Le comparatif de morphologie ne peut pas être dessiné.');

  const views = [
    { name: 'Profil', position: [-4.5, 1.0, 0.0] },
    { name: 'Trois quarts avant', position: [-3.1, 1.55, 3.2] },
  ] as const;
  camera.fov = pose === 'standing' ? 28 : 26;
  camera.updateProjectionMatrix();
  for (const [column, { avatar, title }] of figures.entries()) {
    for (const figure of figures) figure.avatar.root.visible = figure.avatar === avatar;
    for (const [row, { name, position }] of views.entries()) {
      camera.position.set(position[0], position[1], position[2]);
      camera.lookAt(0, 0.89, 0.04);
      for (let frame = 0; frame < 3; frame++) engine.renderManual();
      const cropWidth = source.height * width / height;
      const x = width * column;
      const y = height * row;
      context.drawImage(source, (source.width - cropWidth) / 2, 0, cropWidth, source.height, x, y, width, height);
      context.fillStyle = '#18232b';
      context.fillRect(x, y, width, 44);
      context.fillStyle = '#fff';
      context.font = '600 19px system-ui';
      context.fillText(title, x + 16, y + 28);
      context.font = '15px system-ui';
      context.textAlign = 'right';
      context.fillText(name, x + width - 16, y + 27);
      context.textAlign = 'left';
      if (column) context.fillRect(x, y, 1, height);
    }
  }

  const navigation = document.createElement('nav');
  navigation.style.cssText = 'display:flex;gap:1rem;padding:0.8rem 1rem;font:15px system-ui;color:#fff';
  const variants = [
    ['Coureur', false, pose === 'standing'], ['Coureuse', true, pose === 'standing'],
    ['Assis', female, false], ['Danseuse', female, true],
  ] as const;
  for (const [label, woman, standing] of variants) {
    const url = new URL(location.href);
    if (woman) url.searchParams.set('female', '1');
    else url.searchParams.delete('female');
    if (standing) url.searchParams.set('danseuse', '1');
    else url.searchParams.delete('danseuse');
    const link = document.createElement('a');
    link.href = url.href;
    link.style.color = 'inherit';
    link.textContent = label;
    navigation.append(link);
  }
  if (!reference?.posed) navigation.append('Référence Bêta indisponible.');
  sheet.style.cssText = 'display:block;width:100%;height:auto';
  document.body.style.height = 'auto';
  document.body.replaceChildren(navigation, sheet);
}
