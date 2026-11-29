import { describe, expect, it } from 'vitest';
import { DEFAULT_BIKE, RouteTrack, type RiderProfile } from '@allezrobert/shared';
import { RideSession } from '../src/game/ride.ts';
import type { InputSource } from '../src/game/inputs.ts';

/** Itinéraire droit de 3 km qui monte à 8 %, chaussée de 5 m. */
const track = new RouteTrack({
  id: 'w',
  name: 'w',
  loop: false,
  lengthM: 3000,
  elevationGainM: 240,
  points: Array.from({ length: 301 }, (_, i) => ({ x: i * 10, y: i * 0.8, z: 0, d: i * 10 })),
  segments: [],
  roadWidthM: 5,
  attribution: [],
});
const profile = { id: 'p', displayName: 'P', massKg: 75, heightCm: 178, ftpWatts: 250, bike: DEFAULT_BIKE } as RiderProfile;
const source = { read: () => ({ watts: 150, cadence: 90, steer: 0 }), sendTrainer: () => {} } as unknown as InputSource;

describe('échauffement sur place (zone d’échauffement)', () => {
  it('la roue tourne, mais le coureur ne bouge pas et l’échauffement ne compte pas dans la sortie', () => {
    const ride = new RideSession({ profile, track, trainerDifficulty: 0.5, startDistM: 500 });
    const lateral0 = ride.lateral;
    ride.inPlace = true;
    for (let i = 0; i < 600; i++) ride.update(0.05, source, -1);
    // Temps compté à part : ni temps de sortie, ni travail, ni moyenne, ni NP, ni mesures enregistrées.
    expect(ride.warmupS).toBeCloseTo(30, 5);
    expect(ride.elapsedS).toBe(0);
    expect(ride.workKJ).toBe(0);
    expect(ride.avgWatts()).toBe(0);
    expect(ride.normalizedPower()).toBe(0);
    expect(ride.records).toHaveLength(0);
    // La puissance 3 s reste affichée.
    expect(ride.watts3s()).toBeCloseTo(150, 5);
    expect(ride.state.distM).toBe(500);
    expect(ride.lateral).toBe(lateral0);
    // Vitesse virtuelle sur le plat (comme sur des rouleaux) : 150 W donnent bien plus que sur la pente à 8 %.
    expect(ride.state.speedMs * 3.6).toBeGreaterThan(25);
    expect(ride.gradePercent).toBe(0);
    expect(ride.elevationGainM).toBe(0);

    // Fin de l'échauffement : il s'élance depuis la zone, l'heure de départ devient celle du départ réel.
    const startBefore = ride.startT;
    ride.leaveWarmup(startBefore + 30_000);
    expect(ride.inPlace).toBe(false);
    // Au plus tôt l'instant donné, et toujours après la dernière mesure d'échauffement.
    expect(ride.startT).toBeGreaterThanOrEqual(startBefore + 30_000);
    expect(ride.startT).toBeGreaterThan(ride.warmupRecords.at(-1)!.t);
    const departT = ride.startT;
    for (let i = 0; i < 100; i++) ride.update(0.05, source, 0);
    expect(ride.state.distM).toBeGreaterThan(500);
    expect(ride.elapsedS).toBeCloseTo(5, 5);
    expect(ride.warmupS).toBeCloseTo(30, 5);
    expect(ride.records.length).toBeGreaterThanOrEqual(4);
    expect(ride.workKJ).toBeCloseTo(0.75, 2);
    expect(ride.gradePercent).toBeGreaterThan(7);
    // Premières mesures datées du départ réel, pas du début de l'échauffement.
    expect(ride.records[0]!.t).toBeGreaterThanOrEqual(departT);
    // Déjà en route : l'heure de départ ne bouge plus.
    ride.leaveWarmup(startBefore + 99_000);
    expect(ride.startT).toBe(departT);
  });
});

describe('échauffement dans le FIT', () => {
  it('mesures à part, premier tour du FIT, distances de la sortie à la suite', async () => {
    const { rideActivity, rideToFit } = await import('../src/game/rideFit.ts');
    const ride = new RideSession({ profile, track, trainerDifficulty: 0.5, startDistM: 500 });
    ride.inPlace = true;
    for (let i = 0; i < 200; i++) ride.update(0.05, source, 0); // 10 s d'échauffement
    expect(ride.warmupRecords).toHaveLength(10);
    expect(ride.records).toHaveLength(0);
    const warmDist = ride.warmupRecords.at(-1)!.distanceM;
    expect(warmDist).toBeGreaterThan(30); // distance virtuelle, comme sur des rouleaux
    expect(ride.warmupRecords.every((r, i, a) => i === 0 || r.t > a[i - 1]!.t)).toBe(true);
    ride.leaveWarmup(ride.warmupRecords.at(-1)!.t + 500);
    for (let i = 0; i < 200; i++) ride.update(0.05, source, 0); // 10 s de sortie
    expect(ride.records).toHaveLength(10);
    expect(ride.records[0]!.t).toBeGreaterThan(ride.warmupRecords.at(-1)!.t);

    const opts = { name: 'Essai', massKg: 75, ftp: 250, skipStrava: true };
    const a = rideActivity(ride, opts);
    expect(a.records).toHaveLength(20);
    expect(a.laps.length).toBeGreaterThanOrEqual(2);
    // Premier tour = l'échauffement ; la sortie commence au tour suivant.
    expect(a.laps[0]!.endIndex).toBe(9);
    expect(a.laps[1]!.startIndex).toBe(10);
    expect(a.startT).toBeLessThan(ride.startT);
    // Distances de la sortie à la suite de celle de l'échauffement.
    expect(a.records[10]!.distanceM).toBeGreaterThan(warmDist);
    expect(rideToFit(ride, opts).length).toBeGreaterThan(100);

    // Sans échauffement : un seul tour, départ = celui de la sortie.
    const plain = rideActivity({ startT: ride.startT, records: ride.records, lapTimes: [] }, opts);
    expect(plain.laps).toHaveLength(1);
    expect(plain.startT).toBe(ride.startT);
  });
});
