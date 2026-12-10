import { describe, expect, it } from 'vitest';
import { bluetoothPlatform } from '../src/platform/bluetoothHint.ts';

describe('conseil sans Bluetooth', () => {
  it('iPhone, iPad (même déguisé en Mac), Safari sur Mac, Bluefy', () => {
    expect(bluetoothPlatform({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1' })).toBe('ios');
    expect(bluetoothPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15', maxTouchPoints: 5 })).toBe('ios');
    expect(bluetoothPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15', maxTouchPoints: 0 })).toBe('macSafari');
    expect(bluetoothPlatform({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Bluefy', bluetooth: {} })).toBe('other');
    expect(bluetoothPlatform({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36' })).toBe('other');
  });
});
