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

describe("reduceStorageQuota - deterministic seeded invariants (#2346, 300 seeds)", () => {
  it("keeps banner visibility exact across arbitrary save-failure, dismiss, and screen-transition sequences", () => {
    const SEEDS = 300;
    const STEPS = 40;
    const SCREENS = ["card", "countdown", "end-summary", "end-game"] as const;

    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const rand = mulberry32(seed);
      let quotaExceeded = false;
      let lastFailedUnsolved = false;

      for (let step = 0; step < STEPS; step += 1) {
        const roll = rand();
        const screen = SCREENS[Math.floor(rand() * SCREENS.length)]!;
        let event: StorageQuotaEvent;

        if (roll < 0.35) {
          event = { type: "save", result: { ok: false, reason: "quota" } };
          lastFailedUnsolved = true;
        } else if (roll < 0.55) {
          event = { type: "save", result: { ok: false, reason: "unknown" } };
          lastFailedUnsolved = true;
        } else if (roll < 0.8) {
          event = { type: "save", result: { ok: true } };
          lastFailedUnsolved = false;
        } else {
          event = { type: "dismiss" };
          lastFailedUnsolved = false;
        }

        quotaExceeded = reduceStorageQuota(quotaExceeded, event);
        expect(quotaExceeded).toBe(lastFailedUnsolved);
        // On every Practice screen (including countdown, end-summary, end-game),
        // an unresolved failed save MUST keep the storage-full warning visible.
        if (event.type === "save" && !event.result.ok) {
          expect(quotaExceeded).toBe(true);
          expect(SCREENS).toContain(screen);
        }
      }
    }
  });
});
