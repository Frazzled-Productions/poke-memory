import { describe, it, expect } from "vitest";
import {
  distanceToGrade,
  gradeTypedAnswer,
  levenshtein,
  normaliseInput,
} from "@/lib/srs/typedEntryGrade";
import { checkProperty, type SeededRng } from "@/lib/testing/property";

const ALPHABET = "abcdefghijklmnopqrstuvwxyzé";
const SEPARATORS = [" ", "-", "'", ".", ":", "!", "?", "\t", "’", "‘", "♀", "♂"] as const;

function randomWord(rng: SeededRng, minLen: number, maxLen: number): string {
  const len = rng.int(minLen, maxLen);
  let out = "";
  for (let i = 0; i < len; i++) {
    out += ALPHABET[rng.int(0, ALPHABET.length - 1)];
  }
  return out;
}

function decorateWithNoise(rng: SeededRng, base: string): string {
  let out = "";
  for (let i = 0; i < base.length; i++) {
    if (rng.bool(0.35)) out += rng.pick(SEPARATORS);
    const ch = base[i];
    out += rng.bool(0.5) ? ch.toUpperCase() : ch;
  }
  if (rng.bool(0.5)) out += rng.pick(SEPARATORS);
  return out;
}

describe("lib/srs/typedEntryGrade invariants", () => {
  it("satisfies all metric-space axioms for levenshtein", () => {
    checkProperty(
      { iterations: 600, seed: 2001 },
      (rng) => ({
        a: randomWord(rng, 0, 12),
        b: randomWord(rng, 0, 12),
        c: randomWord(rng, 0, 12),
      }),
      ({ a, b, c }) => {
        const dab = levenshtein(a, b);
        const dba = levenshtein(b, a);
        const dac = levenshtein(a, c);
        const dbc = levenshtein(b, c);

        // Identity of indiscernibles.
        expect(levenshtein(a, a)).toBe(0);
        expect(dab === 0).toBe(a === b);

        // Symmetry.
        expect(dab).toBe(dba);

        // Non-negativity and tight length bounds.
        expect(Number.isInteger(dab)).toBe(true);
        expect(dab).toBeGreaterThanOrEqual(Math.abs(a.length - b.length));
        expect(dab).toBeLessThanOrEqual(Math.max(a.length, b.length));

        // Triangle inequality.
        expect(dac).toBeLessThanOrEqual(dab + dbc);
      },
    );
  });

  it("normaliseInput is idempotent and invariant to ASCII case, punctuation, spaces, and gender symbols", () => {
    checkProperty(
      { iterations: 600, seed: 2002 },
      (rng) => {
        const core = randomWord(rng, 0, 14);
        const noisy = decorateWithNoise(rng, core);
        return { core, noisy };
      },
      ({ core, noisy }) => {
        const normCore = normaliseInput(core);
        const normNoisy = normaliseInput(noisy);

        // Idempotence.
        expect(normaliseInput(normNoisy)).toBe(normNoisy);
        // Noise invariance.
        expect(normNoisy).toBe(normCore);
      },
    );
  });

  it("gradeTypedAnswer returns valid grades, exact-match Good on separator variants, and Again on empty input", () => {
    checkProperty(
      { iterations: 600, seed: 2003 },
      (rng) => {
        const canonical = decorateWithNoise(rng, randomWord(rng, 1, 12));
        const matchingVariant = decorateWithNoise(rng, normaliseInput(canonical));
        const noiseOnly = Array.from({ length: rng.int(0, 6) }, () => rng.pick(SEPARATORS)).join("");
        const arbitrary = decorateWithNoise(rng, randomWord(rng, 0, 14));
        return { canonical, matchingVariant, noiseOnly, arbitrary };
      },
      ({ canonical, matchingVariant, noiseOnly, arbitrary }) => {
        const normCanon = normaliseInput(canonical);

        // Any case/separator variant of a non-empty canonical name grades Good (4), distance 0.
        const exact = gradeTypedAnswer(matchingVariant, canonical);
        expect(exact).toEqual({ grade: 4, distance: 0 });

        // Empty or punctuation-only input always grades Again (1) with full canonical length.
        const empty = gradeTypedAnswer(noiseOnly, canonical);
        expect(empty).toEqual({ grade: 1, distance: normCanon.length });

        // Arbitrary input always yields a valid grade in {1, 2, 4} consistent with distanceToGrade.
        const arb = gradeTypedAnswer(arbitrary, canonical);
        expect([1, 2, 4]).toContain(arb.grade);
        expect(Number.isInteger(arb.distance)).toBe(true);
        expect(arb.distance).toBeGreaterThanOrEqual(0);
        if (normaliseInput(arbitrary).length > 0) {
          expect(arb.grade).toBe(distanceToGrade(arb.distance));
        } else {
          expect(arb.grade).toBe(1);
        }
      },
    );
  });

  it("grades 1- or 2-character perturbations of a canonical name as Hard or Good (distance <= 2)", () => {
    checkProperty(
      { iterations: 500, seed: 2004 },
      (rng) => {
        const base = randomWord(rng, 3, 12);
        const edits = rng.int(1, 2);
        const chars = [...base];
        for (let e = 0; e < edits; e++) {
          const op = rng.int(0, 2);
          const idx = rng.int(0, Math.max(0, chars.length - 1));
          if (op === 0 && chars.length > 1) {
            chars.splice(idx, 1); // delete
          } else if (op === 1) {
            chars.splice(idx, 0, ALPHABET[rng.int(0, ALPHABET.length - 1)]); // insert
          } else if (chars.length > 0) {
            chars[idx] = ALPHABET[rng.int(0, ALPHABET.length - 1)]; // substitute
          }
        }
        return { base, perturbed: chars.join(""), edits };
      },
      ({ base, perturbed, edits }) => {
        const res = gradeTypedAnswer(perturbed, base);
        expect(res.distance).toBeLessThanOrEqual(edits);
        expect(res.grade === 2 || res.grade === 4).toBe(true);
      },
    );
  });
});
