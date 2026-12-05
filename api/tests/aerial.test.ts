import { describe, expect, it } from 'vitest';
import { IMAGE_HEIGHT, IMAGE_WIDTH, overlaySvg, planView, tilesFor } from '../src/services/aerial.js';

// Empire State Building footprint (approx.) — ~130 m × 60 m.
const esb: Array<[number, number]> = [
  [-73.98645, 40.74786],
  [-73.98536, 40.74832],
  [-73.98490, 40.74770],
  [-73.98600, 40.74724],
  [-73.98645, 40.74786],
];

describe('aerial thumbnail geometry', () => {
  it('picks the largest zoom that keeps the footprint inside the frame with context around it', () => {
    const v = planView([esb])!;
    expect(v.zoom).toBe(18);
    const svg = overlaySvg([esb], v);
    const xs = [...svg.matchAll(/(-?\d+\.\d),(-?\d+\.\d)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    for (const [x, y] of xs) {
      expect(x).toBeGreaterThan(IMAGE_WIDTH * 0.2);
      expect(x).toBeLessThan(IMAGE_WIDTH * 0.8);
      expect(y).toBeGreaterThan(IMAGE_HEIGHT * 0.2);
      expect(y).toBeLessThan(IMAGE_HEIGHT * 0.8);
    }
  });

  it('covers the frame with whole tiles and falls back to a centred marker without a footprint', () => {
    const v = planView([], [-73.9857, 40.7484])!;
    expect(v.zoom).toBe(19);
    const t = tilesFor(v);
    expect(t.x0 * 256).toBeLessThanOrEqual(v.left);
    expect((t.x0 + t.cols) * 256).toBeGreaterThanOrEqual(v.left + IMAGE_WIDTH);
    expect((t.y0 + t.rows) * 256).toBeGreaterThanOrEqual(v.top + IMAGE_HEIGHT);
    expect(overlaySvg([], v, [-73.9857, 40.7484])).toMatch(/<circle cx="(399|400)\.\d" cy="(249|250)\.\d"/);
    expect(planView([])).toBeNull();
  });
});
