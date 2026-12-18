import { describe, expect, it } from 'vitest';
import { lanePos, laneTarget, nearestLine, SWING_S, TRACK_LANES, TrackLanes } from '../src/game/trackLanes.ts';

describe('vélodrome : place sur la largeur de la piste', () => {
  it('les lignes visées suivent les lignes peintes, de la corde au haut du virage', () => {
    expect(TRACK_LANES.black).toBeGreaterThan(-3.0); // au-dessus de la ligne noire (−3,0 à −2,95)
    expect(TRACK_LANES.black).toBeLessThan(-2.4); // sous la ligne rouge
    expect(TRACK_LANES.red).toBeGreaterThan(-2.35);
    expect(TRACK_LANES.blue).toBeGreaterThan(-0.75); // au-dessus de la ligne bleue (−0,8 à −0,75)
    expect(lanePos(TRACK_LANES.black)).toBe(0);
    expect(lanePos(TRACK_LANES.top)).toBe(1);
  });

  it('monter et descendre vont d’une ligne à la voisine, sans sortir de la piste', () => {
    expect(laneTarget('up', TRACK_LANES.red)).toBe(TRACK_LANES.blue);
    expect(laneTarget('down', TRACK_LANES.red)).toBe(TRACK_LANES.black);
    expect(laneTarget('down', TRACK_LANES.black)).toBe(TRACK_LANES.black);
    expect(laneTarget('up', TRACK_LANES.top)).toBe(TRACK_LANES.top);
    expect(nearestLine(0)).toBe('blue');
  });

  it('le relais monte en haut puis redescend seul sur la ligne rouge', () => {
    const ride = { laneIntent: TRACK_LANES.red as number, setLaneIntent(m: number) { this.laneIntent = m; } };
    const lanes = new TrackLanes(ride);
    lanes.command('swing');
    expect(ride.laneIntent).toBe(TRACK_LANES.top);
    expect(lanes.state(0).swing).toBe(true);
    lanes.update(SWING_S + 0.1);
    expect(ride.laneIntent).toBe(TRACK_LANES.red);
    expect(lanes.state(TRACK_LANES.red)).toEqual({ pos: 0.11, lane: 'red' });
  });
});
