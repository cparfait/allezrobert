/**
 * Séance planifiée exportée par intervals.icu (GET …/events?ext=zwo ou …/events/{id}/download.zwo) : le .zwo
 * porte des balises et attributs propres à intervals.icu (`sportType`, `pace`, plages PowerLow/PowerHigh sur un
 * SteadyState, cadences, textevents). Notre lecteur doit les accepter sans erreur.
 */
import { describe, expect, it } from 'vitest';
import { parseWorkoutFile, workoutDuration } from '../src/workout/index.ts';

const INTERVALS_ZWO = `<?xml version="1.0" encoding="UTF-8"?>
<workout_file>
    <author>intervals.icu</author>
    <name>Seuil 2x20 &amp; sprints</name>
    <description>- 15m ramp 50-75%
- 2x20m 95-100% 90rpm, 5m 55%
- 4x10s max</description>
    <sportType>bike</sportType>
    <tags/>
    <workout>
        <Warmup Duration="900" PowerLow="0.5" PowerHigh="0.75" pace="0">
            <textevent timeoffset="0" message="Échauffement progressif"/>
        </Warmup>
        <SteadyState Duration="1200" PowerLow="0.95" PowerHigh="1.0" Cadence="90" pace="0"/>
        <SteadyState Duration="300" Power="0.55" pace="0"/>
        <SteadyState Duration="1200" PowerLow="0.95" PowerHigh="1.0" Cadence="90" pace="0"/>
        <Ramp Duration="300" PowerLow="0.55" PowerHigh="0.65" pace="0"/>
        <IntervalsT Repeat="4" OnDuration="10" OffDuration="170" PowerOnLow="1.5" PowerOnHigh="1.6" PowerOffLow="0.5" PowerOffHigh="0.5" pace="0"/>
        <FreeRide Duration="120" FlatRoad="0"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4" pace="0"/>
    </workout>
</workout_file>
`;

describe('.zwo exporté par intervals.icu', () => {
  it('se lit avec parseWorkoutFile (nom, étapes, puissances, durée)', () => {
    const w = parseWorkoutFile('Seuil 2x20.zwo', INTERVALS_ZWO);
    expect(w.name).toBe('Seuil 2x20 & sprints');
    expect(w.author).toBe('intervals.icu');
    expect(w.steps.map((s) => s.kind)).toEqual([
      'warmup', 'steady', 'steady', 'steady', 'ramp',
      'intervalOn', 'intervalOff', 'intervalOn', 'intervalOff', 'intervalOn', 'intervalOff', 'intervalOn', 'intervalOff',
      'freeRide', 'cooldown',
    ]);
    // Plage 95–100 % : milieu de la plage, cadence gardée.
    expect(w.steps[1]).toMatchObject({ powerStart: 0.975, powerEnd: 0.975, cadence: 90, mode: 'erg' });
    expect(w.steps[0]!.textEvents?.[0]?.message).toBe('Échauffement progressif');
    expect(w.steps[5]).toMatchObject({ powerStart: 1.5, powerEnd: 1.6, durationS: 10 });
    expect(w.steps[13]).toMatchObject({ mode: 'free', durationS: 120 });
    expect(workoutDuration(w)).toBe(900 + 1200 + 300 + 1200 + 300 + 4 * 180 + 120 + 600);
  });
});
