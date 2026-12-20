import { describe, it, expect } from "vitest";
import { checkProperty, createRng } from "@/lib/testing/property";

describe("lib/testing/property", () => {
  it("produces identical sequences for identical seeds and distinct ones for different seeds", () => {
    const a = createRng(123456);
    const b = createRng(123456);
    const c = createRng(654321);

    const seqA = Array.from({ length: 50 }, () => a.next());
    const seqB = Array.from({ length: 50 }, () => b.next());
    const seqC = Array.from({ length: 50 }, () => c.next());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("respects bounds on int, bool, and pick, and rejects empty pick arrays", () => {
    checkProperty(
      { iterations: 500, seed: 42 },
      (rng) => ({
        n: rng.int(-7, 13),
        flag: rng.bool(0.3),
        choice: rng.pick(["a", "b", "c"] as const),
      }),
      ({ n, flag, choice }) => {
        expect(Number.isInteger(n)).toBe(true);
        expect(n).toBeGreaterThanOrEqual(-7);
        expect(n).toBeLessThanOrEqual(13);
        expect(typeof flag).toBe("boolean");
        expect(["a", "b", "c"]).toContain(choice);
      },
    );

    const rng = createRng(7);
    expect(() => rng.pick([])).toThrow(RangeError);
  });

  it("runs the default 500 iterations when iterations is omitted", () => {
    let count = 0;
    checkProperty(
      { seed: 99 },
      (rng) => rng.int(0, 10),
      () => {
        count++;
      },
    );
    expect(count).toBe(500);
  });

  it("reports exact seed, iteration index, and generated input when prop returns false", () => {
    expect(() =>
      checkProperty(
        { iterations: 20, seed: 777 },
        (rng) => ({ x: rng.int(1, 100) }),
        ({ x }) => x !== 777 && x < 80,
      ),
    ).toThrow(/seed=777, iteration=\d+, input=\{"x":\d+\}/);
  });

  it("reports exact seed, iteration index, input, and error message when prop throws", () => {
    expect(() =>
      checkProperty(
        { iterations: 10, seed: 1337 },
        (rng) => ({ v: rng.next() > -1 ? Number.NaN : 0 }),
        () => {
          throw new Error("boom");
        },
      ),
    ).toThrow(/Property failed \(seed=1337, iteration=0, input=\{"v":"NaN"\}\): boom/);
  });

  it("handles non-Error throws, undefined inputs, and unserialisable inputs cleanly", () => {
    expect(() =>
      checkProperty(
        { iterations: 5, seed: 55 },
        () => undefined,
        () => {
          throw "plain-string-error";
        },
      ),
    ).toThrow(/seed=55, iteration=0, input=undefined\): plain-string-error/);

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() =>
      checkProperty(
        { iterations: 5, seed: 56 },
        () => circular,
        () => false,
      ),
    ).toThrow(/seed=56, iteration=0, input=\[object Object\]/);
  });
});
