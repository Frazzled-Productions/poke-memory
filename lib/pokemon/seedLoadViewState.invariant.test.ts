import { describe, it, expect } from "vitest";
import { resolveSeedLoadPhase } from "./seedLoadViewState";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("resolveSeedLoadPhase - exhaustive truth table (#2342)", () => {
  it("covers all 8 combinations of (hasSeed, hasError, dataReady)", () => {
    const err = new Error("fetch failed");
    const seed = { seedPokemon: [] };

    expect(resolveSeedLoadPhase({ seed: null, error: null, dataReady: false })).toBe("loading");
    expect(resolveSeedLoadPhase({ seed: null, error: null, dataReady: true })).toBe("loading");
    expect(resolveSeedLoadPhase({ seed: null, error: err, dataReady: false })).toBe("error");
    expect(resolveSeedLoadPhase({ seed: null, error: err, dataReady: true })).toBe("error");
    expect(resolveSeedLoadPhase({ seed, error: null, dataReady: false })).toBe("loading");
    expect(resolveSeedLoadPhase({ seed, error: null, dataReady: true })).toBe("ready");
    expect(resolveSeedLoadPhase({ seed, error: err, dataReady: false })).toBe("error");
    expect(resolveSeedLoadPhase({ seed, error: err, dataReady: true })).toBe("error");
  });
});

describe("resolveSeedLoadPhase - deterministic seeded invariants (300 seeds)", () => {
  it("never leaves a failed seed stuck in loading and transitions cleanly across retries and recovery", () => {
    const SEEDS = 300;
    const STEPS_PER_SEED = 30;
    const fakeSeed = { seedPokemon: [{ id: 1 }] };

    for (let s = 1; s <= SEEDS; s += 1) {
      const rand = mulberry32(s);
      let seed: unknown = null;
      let error: Error | null = null;
      let dataReady = false;

      for (let step = 0; step < STEPS_PER_SEED; step += 1) {
        const roll = rand();
        if (roll < 0.25) {
          // Seed fetch fails while seed has not loaded yet.
          if (seed === null) {
            error = new Error(`fail-${s}-${step}`);
          }
        } else if (roll < 0.45) {
          // User clicks Retry: SeedProvider clears error to null and re-fetches.
          if (error !== null) {
            error = null;
            expect(resolveSeedLoadPhase({ seed, error, dataReady })).toBe("loading");
          }
        } else if (roll < 0.65) {
          // Seed fetch succeeds.
          seed = fakeSeed;
          error = null;
        } else if (roll < 0.85) {
          // Local IDB session finishes loading once seed is present.
          if (seed !== null) {
            dataReady = true;
          }
        } else {
          // Full remount / reset back to initial state.
          seed = null;
          error = null;
          dataReady = false;
        }

        const phase = resolveSeedLoadPhase({ seed, error, dataReady });
        if (error !== null) {
          expect(phase).toBe("error");
        } else if (seed === null || !dataReady) {
          expect(phase).toBe("loading");
        } else {
          expect(phase).toBe("ready");
        }
      }
    }
  });
});
