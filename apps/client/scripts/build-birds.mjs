/**
 * Oiseaux enregistrés : découpe les passages propres des enregistrements d'origine (sources et licences dans
 * ASSETS_LICENSES.md, non versionnées), filtre le bruit de fond, met au même niveau et les range bout à bout, un
 * fichier par oiseau, dans public/audio/birds/ ; départs et durées dans src/data/birdClips.json.
 *   node scripts/build-birds.mjs <dossier des sources>
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const src = resolve(process.argv[2] ?? '.');
const root = resolve(import.meta.dirname, '..');
const out = join(root, 'public/audio/birds');
/** Oiseau → fichier, filtre, passages [début, fin] en secondes. */
const BIRDS = {
  merle: ['merle.ogg', 'highpass=f=1200', [[1.3, 3.5], [6.7, 9.3], [13.7, 16.1], [21.6, 23.7]]],
  mesange: ['mesange.ogg', 'highpass=f=3000,highpass=f=3000', [[43.5, 46.7], [49.3, 51.7], [54.5, 57.6], [61, 64.7], [103.6, 106.4], [110, 113]]],
  cri: ['mesange.ogg', 'highpass=f=3000,highpass=f=3000', [[43.5, 44.4], [103.6, 104.5], [110, 110.9]]],
  pouillot: ['pouillot.ogg', 'highpass=f=3000', [[6.9, 10.5], [19.1, 22.6]]],
  pinson: ['pinson.ogg', 'highpass=f=1800', [[1.2, 4.3], [10.1, 13.2], [20.9, 24]]],
  coucou: ['coucou.ogg', 'highpass=f=400,lowpass=f=1000,lowpass=f=1000', [[1.3, 5.5], [7, 11], [12.5, 16.8]]],
  ramier: ['ramier.ogg', 'highpass=f=280,lowpass=f=900,lowpass=f=900', [[1.5, 4.1], [4.2, 7], [7.1, 9.8]]],
  pic: ['pic.ogg', 'highpass=f=450,lowpass=f=2600,lowpass=f=2600', [[2.4, 3.6], [8.5, 9.7], [17.4, 18.7], [24.3, 25.5], [30.6, 31.8]]],
  corneille: ['corneille.ogg', 'highpass=f=700,highpass=f=700', [[11.1, 13.9], [11.1, 12.45], [11.75, 13.9]]],
  hulotte: ['hulotte.ogg', 'highpass=f=900', [[2.9, 4.1], [6.1, 7.4], [8.6, 9.9], [14.6, 15.8], [17.6, 18.9]]],
  goeland: ['goeland.mp3', 'highpass=f=900,highpass=f=900', [[1, 4.2], [4.6, 6.9], [7, 9.8]]],
};
const GAP = 0.15;
const ff = (...a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a]);
const tmp = mkdtempSync(join(tmpdir(), 'oiseaux-'));
mkdirSync(out, { recursive: true });
const table = {};
for (const [name, [file, filter, cuts]] of Object.entries(BIRDS)) {
  const parts = [];
  table[name] = [];
  let at = 0;
  cuts.forEach(([a, b], i) => {
    const d = +(b - a).toFixed(3);
    const w = join(tmp, `${name}${i}.wav`);
    // Filtré avant d'être coupé : pas de claquement au bord.
    const cut = `aformat=channel_layouts=mono:sample_rates=44100,${filter},afftdn=nr=14:nf=-45,atrim=${a}:${b},asetpts=PTS-STARTPTS,afade=t=in:d=0.04,afade=t=out:st=${d - 0.15}:d=0.15`;
    const log = spawnSync('ffmpeg', ['-hide_banner', '-i', join(src, file), '-af', `${cut},volumedetect`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    const mean = +/mean_volume: (\S+)/.exec(log)[1];
    const max = +/max_volume: (\S+)/.exec(log)[1];
    // Même niveau moyen pour tous (−20 dB), sans dépasser −3 dB de crête.
    const gain = Math.min(-20 - mean, -3 - max);
    ff('-i', join(src, file), '-af', `${cut},volume=${gain.toFixed(2)}dB,apad=pad_dur=${GAP}`, w);
    parts.push(w);
    table[name].push([+at.toFixed(3), d]);
    at += d + GAP;
  });
  ff(...parts.flatMap((p) => ['-i', p]), '-filter_complex', `${parts.map((_, i) => `[${i}:a]`).join('')}concat=n=${parts.length}:v=0:a=1`, '-map_metadata', '-1', '-c:a', 'libvorbis', '-q:a', '3', join(out, `${name}.ogg`));
}
writeFileSync(join(root, 'src/data/birdClips.json'), `${JSON.stringify(table)}\n`);
rmSync(tmp, { recursive: true, force: true });
