import { describe, expect, it } from "vitest";
import { hasLook, radians, sourceRect, turnedSize } from "../src/picdraw";

describe("cropped and turned pictures", () => {
  it("knows which part of the image shows", () => {
    expect(sourceRect({ cropLeft: 10000, cropRight: 25000, cropTop: 5000 }, 200, 100)).toEqual({ sx: 20, sy: 5, sw: 130, sh: 95 });
    expect(sourceRect({}, 200, 100)).toEqual({ sx: 0, sy: 0, sw: 200, sh: 100 });
  });
  it("never cuts everything away", () => {
    const s = sourceRect({ cropLeft: 90000, cropRight: 90000 }, 100, 100);
    expect(s.sw).toBeGreaterThan(0);
  });
  it("turns and measures", () => {
    expect(radians({ rotation: 5400000 })).toBeCloseTo(Math.PI / 2);
    const t = turnedSize({ rotation: 5400000 }, 200, 100);
    expect(t.w).toBeCloseTo(100);
    expect(t.h).toBeCloseTo(200);
    expect(hasLook({})).toBe(false);
    expect(hasLook({ rotation: 1 })).toBe(true);
    expect(hasLook({ flipV: true })).toBe(true);
  });
});
