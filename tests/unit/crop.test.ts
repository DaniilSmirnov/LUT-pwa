import { describe, expect, it } from 'vitest';
import { geometry, noCrop, isNoCrop, outSize, pan, IDENTITY, type Affine, type Crop } from '../../src/crop.ts';

const apply = (m: Affine, u: number, v: number): [number, number] => [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]];
const close = (a: number[], b: number[], eps = 1e-9) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], -Math.log10(eps)));
const c = (x: Partial<Crop>): Crop => ({ ...noCrop(), ...x });

describe('crop geometry', () => {
  it('no crop is the identity at full size', () => {
    const g = geometry(noCrop(), 1200, 800);
    close(g.m, IDENTITY);
    expect([g.w, g.h]).toEqual([1200, 800]);
    expect(isNoCrop(noCrop())).toBe(true);
    expect(isNoCrop(c({ aspect: 1 }))).toBe(false);
  });

  it('a square from a landscape photo is its centre', () => {
    const g = geometry(c({ aspect: 1 }), 1200, 800);
    expect([g.w, g.h]).toEqual([800, 800]);
    close(apply(g.m, 0, 0), [200 / 1200, 0]);
    close(apply(g.m, 1, 1), [1000 / 1200, 1]);
  });

  it('a quarter turn clockwise swaps the sides and maps corners', () => {
    const g = geometry(c({ turns: 1 }), 1200, 800);
    expect([g.w, g.h]).toEqual([800, 1200]);
    // Top-left of the output is the bottom-left of the source.
    close(apply(g.m, 0, 0), [0, 1]);
    close(apply(g.m, 1, 0), [0, 0]);
    close(apply(g.m, 0, 1), [1, 1]);
    const g3 = geometry(c({ turns: 3 }), 1200, 800);
    close(apply(g3.m, 0, 0), [1, 0]);
    const g2 = geometry(c({ turns: 2 }), 1200, 800);
    close(apply(g2.m, 0, 0), [1, 1]);
  });

  it('straightening zooms in just enough to keep the corners inside', () => {
    for (const angle of [-45, -12.5, 3, 30, 45]) {
      const g = geometry(c({ angle }), 1200, 800);
      expect(g.w / g.h).toBeCloseTo(1.5, 2);
      expect(g.w).toBeLessThan(1200);
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const [x, y] = apply(g.m, u, v);
        expect(x).toBeGreaterThanOrEqual(-1e-6); expect(x).toBeLessThanOrEqual(1 + 1e-6);
        expect(y).toBeGreaterThanOrEqual(-1e-6); expect(y).toBeLessThanOrEqual(1 + 1e-6);
      }
    }
  });

  it('the centre is clamped to the photo, and panning follows the finger', () => {
    const g = geometry(c({ aspect: 1, x: 0.9 }), 1200, 800);
    expect(g.crop.x).toBeCloseTo(200 / 1200, 5);            // all the way right, no further
    close(apply(g.m, 1, 0.5), [1, 0.5], 1e-5);
    // Dragging the picture right shows more of its left.
    const p = pan(c({ aspect: 1 }), 1200, 800, 0.1, 0);
    expect(p.x).toBeCloseTo(-80 / 1200, 5);
    expect(p.y).toBeCloseTo(0, 5);
    expect(pan(c({ aspect: 1 }), 1200, 800, 0, 0.5).y).toBeCloseTo(0, 5);  // no room vertically
  });

  it('zoom crops the centre; outSize gives the same size from the matrix', () => {
    const g = geometry(c({ zoom: 2 }), 1200, 800);
    expect([g.w, g.h]).toEqual([600, 400]);
    expect(outSize(g.m, 1200, 800)).toEqual([600, 400]);
    expect(outSize(g.m, 600, 400)).toEqual([300, 200]);    // the preview is the same crop, smaller
    const r = geometry(c({ turns: 1, angle: 10, aspect: 4 / 5 }), 1200, 800);
    expect(outSize(r.m, 1200, 800)).toEqual([r.w, r.h]);
  });
});
