import { describe, it, expect } from "vitest";
import type { Grade } from "@/lib/srs/scheduler";
import type { GradeLog, GradeLogEntry } from "./persistence";
import {
  buildNextFallbackRecord,
  reconcileGradeLogStores,
  resolveFallbackBase,
  type GradeLogFallbackRecord,
} from "./fallback";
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

function record(
  entries: GradeLog,
  tombstones: number[] = [],
  authoritative = false,
): GradeLogFallbackRecord {
  return { entries, tombstones, authoritative };
}

describe("grade-log fallback reconciliation (#2336)", () => {
  it("returns idbLog directly when lsFallback is null, empty, or a subset of idbLog", () => {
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

  it("honours tombstones and authoritative fallback replacements against stale IDB copies", () => {
    const e1 = makeEntry(100, { subjectKey: "1" });
    const e2 = makeEntry(200, { subjectKey: "25" });
    const e3 = makeEntry(300, { subjectKey: "7" });

    // Tombstone suppresses stale IDB entry even when fallback entries omit it or are empty.
    expect(reconcileGradeLogStores([e1, e2], record([e1], [200]))).toEqual([e1]);
    expect(reconcileGradeLogStores([e2], record([], [200]))).toEqual([]);
    expect(reconcileGradeLogStores([e1, e2], record([e1, e3], [200]))).toEqual([e1, e3]);

    // Authoritative fallback (failed saveGradeLog replacement) supersedes stale IDB.
    expect(reconcileGradeLogStores([e1, e2], record([e1], [], true))).toEqual([e1]);
    expect(reconcileGradeLogStores([e1, e2], record([], [], true))).toEqual([]);
  });

  it("builds next fallback records preserving tombstones and authoritative flags", () => {
    const e1 = makeEntry(100, { subjectKey: "1" });
    const e3 = makeEntry(300, { subjectKey: "7" });

    const afterUndo = buildNextFallbackRecord([e1], null, { removedOccurredAt: 200 });
    expect(afterUndo).toEqual({ entries: [e1], tombstones: [200], authoritative: false });

    const afterSecondUndo = buildNextFallbackRecord([], afterUndo, { removedOccurredAt: 100 });
    expect(afterSecondUndo).toEqual({ entries: [], tombstones: [100, 200], authoritative: false });

    const afterReAdd = buildNextFallbackRecord([e1], afterSecondUndo, { addedOccurredAt: 100 });
    expect(afterReAdd).toEqual({ entries: [e1], tombstones: [200], authoritative: false });

    const afterAuthAppend = buildNextFallbackRecord([e1, e3], record([e1], [], true), {
      addedOccurredAt: 300,
    });
    expect(afterAuthAppend).toEqual({ entries: [e1, e3], tombstones: [], authoritative: true });
  });

  it("selects the right fallback base across idbSnapshot, lsRecord, cachedLog, and empty states", () => {
    const e1 = makeEntry(100, { subjectKey: "1" });
    const e2 = makeEntry(200, { subjectKey: "25" });
    const e3 = makeEntry(300, { subjectKey: "7" });

    // 1. idbSnapshot present: reconciles with any lsRecord (including tombstones)
    expect(
      resolveFallbackBase({ idbSnapshot: [e1], cachedLog: [e3], lsRecord: record([e2]) }),
    ).toEqual([e1, e2]);
    expect(
      resolveFallbackBase({ idbSnapshot: [e1, e2], cachedLog: [e3], lsRecord: record([e1], [200]) }),
    ).toEqual([e1]);
    // 2. idbSnapshot null, lsRecord present (including empty array after undo/clear): trusts lsRecord
    expect(
      resolveFallbackBase({ idbSnapshot: null, cachedLog: [e1], lsRecord: record([]) }),
    ).toEqual([]);
    expect(
      resolveFallbackBase({ idbSnapshot: null, cachedLog: [e1], lsRecord: record([e2]) }),
    ).toEqual([e2]);
    // 3. idbSnapshot null, lsRecord null, cachedLog present: preserves cachedLog
    expect(
      resolveFallbackBase({ idbSnapshot: null, cachedLog: [e1], lsRecord: null }),
    ).toEqual([e1]);
    // 4. All absent: starts empty
    expect(
      resolveFallbackBase({ idbSnapshot: null, cachedLog: null, lsRecord: null }),
    ).toEqual([]);
  });

  it("satisfies non-loss, non-resurrection, and ordering invariants across 1,000 seeded IDB failure/undo/reload simulations", () => {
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
      let ls: GradeLogFallbackRecord | null = null;
      let cached: GradeLog | null = null;
      let idbOn = true;
      let hadUnobservableIdbOpenFailure = false;
      let clock = 1_000_000;
      let committed: GradeLog = [];

      const steps = rng.int(6, 20);
      for (let step = 0; step < steps; step++) {
        const action = rng.int(0, 4);
        if (action <= 1) {
          // Append a new grade (distinct ms so undo removes unambiguously).
          clock += rng.int(1, 50);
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
                lsRecord: ls,
              });
              ls = buildNextFallbackRecord([...base, entry], ls, {
                addedOccurredAt: entry.occurredAt,
              });
              cached = ls.entries.slice();
            }
          } else {
            const base = resolveFallbackBase({
              idbSnapshot: null,
              cachedLog: cached,
              lsRecord: ls,
            });
            ls = buildNextFallbackRecord([...base, entry], ls, {
              addedOccurredAt: entry.occurredAt,
            });
            cached = ls.entries.slice();
          }
          committed = [...committed, entry];
        } else if (action === 2 && committed.length > 0) {
          // Undo the most recently committed grade.
          const target = committed[committed.length - 1];
          committed = committed.filter((e) => e.occurredAt !== target.occurredAt);

          if (idbOn) {
            const failMode = rng.int(0, 3); // 0: fail before get, 1: fail on put, 2..3: succeed
            if (failMode >= 2) {
              const base = reconcileGradeLogStores(idb, ls);
              idb = base.filter((e) => e.occurredAt !== target.occurredAt);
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
                lsRecord: ls,
              });
              const next = base.filter((e) => e.occurredAt !== target.occurredAt);
              ls = buildNextFallbackRecord(next, ls, {
                removedOccurredAt: target.occurredAt,
              });
              cached = ls.entries.slice();
            }
          } else {
            const base = resolveFallbackBase({
              idbSnapshot: null,
              cachedLog: cached,
              lsRecord: ls,
            });
            const next = base.filter((e) => e.occurredAt !== target.occurredAt);
            ls = buildNextFallbackRecord(next, ls, {
              removedOccurredAt: target.occurredAt,
            });
            cached = ls.entries.slice();
          }
        } else if (action === 3) {
          // Simulated page reload: IDB comes back on, in-memory cache clears.
          idbOn = true;
          cached = null;
          hadUnobservableIdbOpenFailure = false;
        } else {
          // Verify idempotence of reconcileGradeLogStores directly on current pair.
          const mergedOnce = reconcileGradeLogStores(idb, ls);
          const mergedTwice = reconcileGradeLogStores(mergedOnce, ls);
          expect(mergedTwice).toEqual(mergedOnce);
        }

        // Durable invariant: reconciling IDB + localStorage (what any reload
        // sees) keeps every committed grade AND never resurrects an undone one.
        const durable = reconcileGradeLogStores(idb, ls);
        const expectedCounts = multisetCounts(committed);
        expect(multisetCounts(durable)).toEqual(expectedCounts);

        // Same-page invariant: whenever prior IDB contents were observable on
        // this page, the current page's view equals 100% of committed grades.
        if (!hadUnobservableIdbOpenFailure) {
          const samePage = idbOn ? durable : (ls?.entries ?? []);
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
