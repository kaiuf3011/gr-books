import { describe, expect, it } from "vitest";
import { maxOf, minOf } from "../src/numbers";

describe("largest and smallest of long lists", () => {
  it("work on lists that are too long for Math.max(...list) in some browsers", () => {
    const big = Array.from({ length: 500_000 }, (_, i) => (i * 7919) % 100_003);
    expect(maxOf(big)).toBe(big.reduce((a, b) => (b > a ? b : a), -Infinity));
    expect(minOf(big)).toBe(0);
  });
  it("use the start value, and behave like Math for an empty list", () => {
    expect(maxOf([3, 1], 10)).toBe(10);
    expect(minOf([3, 1], -5)).toBe(-5);
    expect(maxOf([])).toBe(-Infinity);
    expect(minOf([])).toBe(Infinity);
  });
});
