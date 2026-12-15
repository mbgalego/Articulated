import { describe, expect, it } from 'vitest';
import { DynamicResolution } from '../DynamicResolution';

describe('DynamicResolution', () => {
  it('downscales after sustained >20ms frames and recovers on sustained <14ms frames within [0.5, 1.0]', () => {
    const drs = new DynamicResolution();
    expect(drs.getScale()).toBe(1.0);

    // Simulate slow frames (~30ms each) for > 1.5s
    for (let i = 0; i < 60; i++) {
      drs.update(30, 60);
    }
    expect(drs.getScale()).toBeLessThan(1.0);
    expect(drs.getScale()).toBeGreaterThanOrEqual(0.5);

    // Push all the way to floor to verify clamping
    for (let i = 0; i < 400; i++) {
      drs.update(32, 60);
    }
    expect(drs.getScale()).toBe(0.5);

    // Recover upward on fast 9ms frames (> 2.0s)
    for (let i = 0; i < 320; i++) {
      drs.update(9, 60);
    }
    expect(drs.getScale()).toBeGreaterThan(0.5);
    expect(drs.getScale()).toBeLessThanOrEqual(1.0);
  });

  it('ignores tab-switch spikes above 250ms without corrupting EMA', () => {
    const drs = new DynamicResolution();
    const beforeEma = drs.getEmaMs();
    const res = drs.update(1800, 60);
    expect(res.changed).toBe(false);
    expect(res.scale).toBe(1.0);
    expect(drs.getEmaMs()).toBe(beforeEma);
  });
});
