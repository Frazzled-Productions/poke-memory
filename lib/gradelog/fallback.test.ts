import { describe, it, expect } from "vitest";
import type { Grade } from "@/lib/srs/scheduler";
import type { GradeLog, GradeLogEntry } from "./persistence";
import { reconcileGradeLogStores, resolveFallbackBase } from "./fallback";
import { createRng } from "@/lib/testing/property";

function makeEntry(
  occurredAt: number,
  overrides: Partial<GradeLogEntry> = {},
): GradeLogEntry {
  return {
    date: "2026-05-09",
    grade: 4,
    cardType: "name",
    occurredAt,
    ...overrides,
  };
}

function multisetCounts(log: GradeLog): Map<string, number> {
  const counts = new Map<string, number>();
  for (const e of log) {
    const k = `${e.occurredAt}|${e.date}|${e.grade}|${e.cardType}|${e.subjectKey ?? ""}|${e.locale ?? ""}|${e.learningStep ?? ""}|${e.stepStartedAt ?? ""}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return counts;
}

describe("grade-log fallback reconciliation (#2336)", () => {
  it("returns idbLog directly when lsLog is null, empty, or a subset of idbLog", () => {
    const e1 = makeEntry(100, { subjectKey: "1" });
    const e2 = makeEntry(200, { subjectKey: "25" });
    const idb = [e1, e2];

    expect(reconcileGradeLogStores(idb, null)).toBe(idb);
    expect(reconcileGradeLogStores(idb, [])).toBe(idb);
    expect(reconcileGradeLogStores(idb, [e1])).toBe(idb);
    expect(reconcileGradeLogStores([], [e2])).toEqual([e2]);
  });

  it("merges distinct and same-millisecond fallback entries without losing either store", () => {
    const e1 = makeEntry(100, { subjectKey: "1" });
    const e1DupSameMs = makeEntry(100, { subjectKey: "1" });
    const e2 = makeEntry(150, { subjectKey: "25", locale: "ja" });
    const e3 = makeEntry(200, { subjectKey: "7", learningStep: 0, stepStartedAt: 190 });

    const reconciled = reconcileGradeLogStores([e1, e3], [e1, e1DupSameMs, e2]);
    expect(reconciled).toEqual([e1, e1DupSameMs, e2, e3]);
  });

  it("selects the right fallback base across idbSnapshot, lsLog, cachedLog, and empty states", () => {
    const e1 = makeEntry(100, { subjectKey: "1" });
    const e2 = makeEntry(200, { subjectKey: "25" });
    const e3 = makeEntry(300, { subjectKey: "7" });

    // 1. idbSnapshot present: reconciles with any lsLog
    expect(
      resolveFallbackBase({ idbSnapshot: [e1], cachedLog: [e3], lsLog: [e2] }),
    ).toEqual([e1, e2]);
    // 2. idbSnapshot null, lsLog present (including empty array after undo/clear): trusts lsLog
    expect(
      resolveFallbackBase({ idbSnapshot: null, cachedLog: [e1], lsLog: [] }),
    ).toEqual([]);
    expect(
      resolveFallbackBase({ idbSnapshot: null, cachedLog: [e1], lsLog: [e2] }),
    ).toEqual([e2]);
    // 3. idbSnapshot null, lsLog null, cachedLog present: preserves cachedLog
    expect(
      resolveFallbackBase({ idbSnapshot: null, cachedLog: [e1], lsLog: null }),
    ).toEqual([e1]);
    // 4. All absent: starts empty
    expect(
      resolveFallbackBase({ idbSnapshot: null, cachedLog: null, lsLog: null }),
    ).toEqual([]);
  });

  it("satisfies multiset-join semilattice and non-loss invariants across 1,000 seeded IDB failure/reload simulations", () => {
    const rng = createRng(2336_2026);
    const GRADES: readonly Grade[] = [1, 2, 4, 5];
    const CARD_TYPES: readonly GradeLogEntry["cardType"][] = [
      "name",
      "evolution",
      "reverse-evolution",
      "reverse",
      "cry",
    ];

    for (let trial = 0; trial < 1000; trial++) {
      let idb: GradeLog = [];
      let ls: GradeLog | null = null;
      let cached: GradeLog | null = null;
      let idbOn = true;
      let hadUnobservableIdbOpenFailure = false;
      let clock = 1_000_000;
      const committed: GradeLog = [];

      const steps = rng.int(6, 20);
      for (let step = 0; step < steps; step++) {
        const action = rng.int(0, 3);
        if (action <= 1) {
          // Append a new grade (occasionally sharing the previous ms timestamp).
          if (rng.int(0, 3) > 0) clock += rng.int(1, 50);
          const entry = makeEntry(clock, {
            grade: rng.pick(GRADES),
            cardType: rng.pick(CARD_TYPES),
            subjectKey: String(rng.int(1, 10)),
          });

          if (idbOn) {
            const failMode = rng.int(0, 4); // 0: fail before get, 1: fail on put, 2..4: succeed
            if (failMode >= 2) {
              const base = reconcileGradeLogStores(idb, ls);
              idb = [...base, entry];
              ls = null;
              cached = idb.slice();
              hadUnobservableIdbOpenFailure = false;
            } else {
              const idbSnapshot = failMode === 1 ? idb.slice() : null;
              if (failMode === 0 && cached === null && idb.length > 0) {
                hadUnobservableIdbOpenFailure = true;
              }
              idbOn = false;
              const base = resolveFallbackBase({
                idbSnapshot,
                cachedLog: cached,
                lsLog: ls,
              });
              ls = [...base, entry];
              cached = ls.slice();
            }
          } else {
            const base = resolveFallbackBase({
              idbSnapshot: null,
              cachedLog: cached,
              lsLog: ls,
            });
            ls = [...base, entry];
            cached = ls.slice();
          }
          committed.push(entry);
        } else if (action === 2) {
          // Simulated page reload: IDB comes back on, in-memory cache clears.
          idbOn = true;
          cached = null;
          hadUnobservableIdbOpenFailure = false;
        } else {
          // Verify algebraic laws of reconcileGradeLogStores directly on current pair.
          const mergedOnce = reconcileGradeLogStores(idb, ls);
          const mergedTwice = reconcileGradeLogStores(mergedOnce, ls);
          expect(mergedTwice).toEqual(mergedOnce);
          if (ls !== null) {
            const swapped = reconcileGradeLogStores(ls, idb);
            expect(multisetCounts(swapped)).toEqual(multisetCounts(mergedOnce));
          }
        }

        // Durable non-loss invariant: reconciling IDB + localStorage (what any
        // reload sees) NEVER loses a single committed grade, even after cold open failures.
        const durable = reconcileGradeLogStores(idb, ls);
        const expectedCounts = multisetCounts(committed);
        expect(multisetCounts(durable)).toEqual(expectedCounts);

        // Same-page invariant: whenever prior IDB contents were observable on
        // this page (either IDB is on, cache was warm, or failure happened at put),
        // the current page's view equals 100% of committed grades.
        if (!hadUnobservableIdbOpenFailure) {
          const samePage = idbOn ? durable : (ls ?? []);
          expect(multisetCounts(samePage)).toEqual(expectedCounts);
        }

        // Ordering invariant: reconciled entries are non-decreasing in occurredAt.
        for (let i = 1; i < durable.length; i++) {
          expect(durable[i].occurredAt).toBeGreaterThanOrEqual(durable[i - 1].occurredAt);
        }
      }
    }
  });
});
