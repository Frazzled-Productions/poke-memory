import { describe, it, expect } from "vitest";
import {
  createUndoSlot,
  clearUndoSlot,
  armUndoSnapshot,
  takeUndoSnapshot,
} from "@/lib/review/undoSlot";

/** Minimal deterministic Mulberry32 PRNG for reproducible property tests. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface PendingGrade {
  readonly gradeId: number;
  readonly generation: number;
}

describe("undoSlot pure transitions and seeded invariants (#2347)", () => {
  it("clears prior grade on next grade and ignores stale save completions", () => {
    let slot = createUndoSlot<string>();
    expect(slot).toEqual({ generation: 0, snapshot: null });

    // Grade A starts and saves cleanly.
    slot = clearUndoSlot(slot);
    const genA = slot.generation;
    const armA = armUndoSnapshot(slot, genA, "before-A");
    expect(armA.armed).toBe(true);
    slot = armA.slot;
    expect(slot.snapshot).toBe("before-A");

    // Grade B starts -> prior snapshot clears immediately.
    slot = clearUndoSlot(slot);
    expect(slot.snapshot).toBeNull();

    // Grade B fails to save -> nothing arms, and stale grade A cannot re-arm.
    const staleA = armUndoSnapshot(slot, genA, "before-A");
    expect(staleA.armed).toBe(false);
    expect(staleA.slot.snapshot).toBeNull();

    // Taking from an empty slot is a no-op.
    const emptyTake = takeUndoSnapshot(slot);
    expect(emptyTake.snapshot).toBeNull();
    expect(emptyTake.next).toBe(slot);
  });

  it("consumes an armed snapshot at most once and blocks re-arming it", () => {
    let slot = clearUndoSlot(createUndoSlot<string>());
    const gen = slot.generation;
    slot = armUndoSnapshot(slot, gen, "before-A").slot;

    const first = takeUndoSnapshot(slot);
    expect(first.snapshot).toBe("before-A");
    expect(first.next.snapshot).toBeNull();

    // Second undo is a no-op.
    const second = takeUndoSnapshot(first.next);
    expect(second.snapshot).toBeNull();

    // Late duplicate arm for the same generation is ignored.
    const lateArm = armUndoSnapshot(first.next, gen, "before-A");
    expect(lateArm.armed).toBe(false);
    expect(lateArm.slot.snapshot).toBeNull();
  });

  it("holds single-step and failed-save invariants across 300 deterministic seeds", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rand = mulberry32(seed);
      let slot = createUndoSlot<number>();
      let prevGeneration = slot.generation;
      let nextGradeId = 0;
      let latestGradeId: number | null = null;
      let latestGradeFailed = false;
      let latestGradeInvalidated = false;
      let expectedArmed: number | null = null;
      const pending: PendingGrade[] = [];

      for (let step = 0; step < 60; step++) {
        const roll = rand();

        if (roll < 0.35) {
          // New grade begins (guest or signed-in): immediately clears prior undo.
          nextGradeId += 1;
          slot = clearUndoSlot(slot);
          pending.push({ gradeId: nextGradeId, generation: slot.generation });
          latestGradeId = nextGradeId;
          latestGradeFailed = false;
          latestGradeInvalidated = false;
          expectedArmed = null;
        } else if (roll < 0.65 && pending.length > 0) {
          // An arbitrary in-flight grade completes (possibly out-of-order).
          const idx = Math.floor(rand() * pending.length);
          const [item] = pending.splice(idx, 1);
          const saveOk = rand() < 0.6;

          if (saveOk) {
            const res = armUndoSnapshot(slot, item.generation, item.gradeId);
            slot = res.slot;
            const shouldArm =
              item.gradeId === latestGradeId &&
              !latestGradeFailed &&
              !latestGradeInvalidated;
            expect(res.armed).toBe(shouldArm);
            if (shouldArm) {
              expectedArmed = item.gradeId;
            }
          } else {
            // Failed save never calls armUndoSnapshot.
            if (item.gradeId === latestGradeId) {
              latestGradeFailed = true;
              expectedArmed = null;
            }
          }
        } else if (roll < 0.8) {
          // Signed-in hold expires / commits (idle cap, visibility hidden, unmount).
          slot = clearUndoSlot(slot);
          latestGradeInvalidated = true;
          expectedArmed = null;
        } else {
          // User triggers Undo (button or Cmd/Ctrl+Z).
          const taken = takeUndoSnapshot(slot);
          expect(taken.snapshot).toBe(expectedArmed);
          if (taken.snapshot !== null) {
            // Single-step invariant: Undo can NEVER revert a grade older than latest.
            expect(taken.snapshot).toBe(latestGradeId);
            latestGradeInvalidated = true;
            expectedArmed = null;
          }
          slot = taken.next;
        }

        // Core invariants checked after every transition:
        expect(slot.generation).toBeGreaterThanOrEqual(prevGeneration);
        prevGeneration = slot.generation;
        expect(slot.snapshot).toBe(expectedArmed);
        if (slot.snapshot !== null) {
          expect(slot.snapshot).toBe(latestGradeId);
          expect(latestGradeFailed).toBe(false);
          expect(latestGradeInvalidated).toBe(false);
        }
      }
    }
  });
});
