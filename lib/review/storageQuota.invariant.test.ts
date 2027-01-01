import { describe, it, expect } from "vitest";
import { reduceStorageQuota, type StorageQuotaEvent } from "./useStorageQuota";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Independent history-based behavioral oracle for the storage-quota warning
 * state: the banner is visible iff the most recent event was a failed save
 * (`quota` or `unknown`). Computed directly from the event trace without
 * invoking `reduceStorageQuota`.
 */
function expectedBannerVisibleFromHistory(
  history: readonly StorageQuotaEvent[],
): boolean {
  if (history.length === 0) return false;
  const last = history[history.length - 1]!;
  return last.type === "save" && !last.result.ok;
}

describe("reduceStorageQuota - independent behavioral invariants (#2346, 300 seeds)", () => {
  it("matches the independent event-history oracle and algebraic laws across 300 seeded traces", () => {
    const SEEDS = 300;
    const STEPS = 40;

    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const rand = mulberry32(seed);
      let state = false;
      const history: StorageQuotaEvent[] = [];

      for (let step = 0; step < STEPS; step += 1) {
        const roll = rand();
        let event: StorageQuotaEvent;

        if (roll < 0.35) {
          event = { type: "save", result: { ok: false, reason: "quota" } };
        } else if (roll < 0.55) {
          event = { type: "save", result: { ok: false, reason: "unknown" } };
        } else if (roll < 0.8) {
          event = { type: "save", result: { ok: true } };
        } else {
          event = { type: "dismiss" };
        }

        const prev = state;
        state = reduceStorageQuota(prev, event);
        history.push(event);

        // Independent history oracle: banner visibility depends solely on
        // whether the latest event was an unresolved failed save.
        expect(state).toBe(expectedBannerVisibleFromHistory(history));

        // Prior-state independence: applying the same event from `false` or
        // `true` must converge to the same post-state.
        expect(reduceStorageQuota(false, event)).toBe(state);
        expect(reduceStorageQuota(true, event)).toBe(state);

        // Explicit dismissal always clears, and an immediate subsequent failed
        // save always re-raises the banner.
        if (event.type === "dismiss") {
          expect(state).toBe(false);
          expect(
            reduceStorageQuota(state, {
              type: "save",
              result: { ok: false, reason: "quota" },
            }),
          ).toBe(true);
        }
      }
    }
  });
});
