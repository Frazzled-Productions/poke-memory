import { describe, it, expect } from "vitest";
import { SUPPORTED_LOCALES } from "@/i18n/locales";
import { initialReviewState, type ReviewState } from "@/lib/srs/scheduler";
import type { GradeLogEntry } from "@/lib/gradelog/persistence";
import {
  buildCollectionTimeline,
  dailyWindowStartMs,
  snapshotAtPosition,
} from "./reconstruct";

const DAY_MS = 86_400_000;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("buildCollectionTimeline - deterministic seeded invariants (#2341, 300 seeds)", () => {
  it("keeps pretendAllMastered flat at full across every checkpoint and slider position for arbitrary timestamps", () => {
    const SEEDS = 300;
    // Span 2020-01-01 through 2035-12-31 (leap years, all weekdays, all times of day).
    const BASE_EPOCH = Date.UTC(2020, 0, 1, 0, 0, 0);
    const SPAN_DAYS = 16 * 365;
    const POSITIONS = [-1, -0.99, -0.75, -0.5, -0.01, 0, 0.01, 0.5, 1];

    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const rand = mulberry32(seed);
      const dayOffset = Math.floor(rand() * SPAN_DAYS);
      // Force exact UTC midnight on 10% of seeds, 1 ms after midnight on 10%,
      // 1 ms before midnight on 10%, and uniform random ms on the rest.
      const bucket = seed % 10;
      const msInDay =
        bucket === 0
          ? 0
          : bucket === 1
            ? 1
            : bucket === 2
              ? DAY_MS - 1
              : Math.floor(rand() * DAY_MS);
      const nowMs = BASE_EPOCH + dayOffset * DAY_MS + msInDay;

      const speciesCount = 1 + Math.floor(rand() * 25);
      const locale = SUPPORTED_LOCALES[Math.floor(rand() * SUPPORTED_LOCALES.length)]!;
      const retentionTarget = 0.8 + Math.floor(rand() * 4) * 0.05;
      const horizonDays = 30 + Math.floor(rand() * 151);

      const cards = new Map<string, ReviewState>();
      const baseDate = new Date(nowMs);
      for (let id = 1; id <= speciesCount; id += 1) {
        cards.set(String(id), initialReviewState(baseDate));
      }

      const expectedStart = dailyWindowStartMs(nowMs);
      expect(expectedStart % DAY_MS).toBe(0);
      expect(nowMs - expectedStart).toBeGreaterThanOrEqual(90 * DAY_MS);
      expect(nowMs - expectedStart).toBeLessThan(91 * DAY_MS);

      const tl = buildCollectionTimeline({
        log: [],
        currentNameCards: cards,
        totalSpecies: speciesCount,
        retentionTarget,
        nowMs,
        horizonDays,
        forceAllMastered: true,
        locale,
      });

      const expectedPastLen = msInDay === 0 ? 91 : 92;
      expect(tl.past).toHaveLength(expectedPastLen);
      expect(tl.past[0]!.atMs).toBe(expectedStart);
      expect(tl.past[tl.past.length - 1]!.atMs).toBe(nowMs);

      for (let i = 0; i < tl.past.length; i += 1) {
        const snap = tl.past[i]!;
        if (i > 0) {
          expect(snap.atMs).toBeGreaterThan(tl.past[i - 1]!.atMs);
        }
        expect(snap.introduced).toBe(speciesCount);
        expect(snap.mastered).toBe(speciesCount);
      }

      expect(tl.future).toHaveLength(horizonDays + 1);
      for (let i = 0; i < tl.future.length; i += 1) {
        const snap = tl.future[i]!;
        if (i > 0) {
          expect(snap.atMs).toBeGreaterThan(tl.future[i - 1]!.atMs);
        }
        expect(snap.introduced).toBe(speciesCount);
        expect(snap.mastered).toBe(speciesCount);
      }

      for (const pos of POSITIONS) {
        const snap = snapshotAtPosition(tl, pos);
        expect(snap.introduced).toBe(speciesCount);
        expect(snap.mastered).toBe(speciesCount);
      }
    }
  });

  it("preserves strictly increasing checkpoints and monotonic counts for non-superuser logs across weekly and daily regions", () => {
    const SEEDS = 100;
    const BASE_EPOCH = Date.UTC(2025, 0, 1, 0, 0, 0);

    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const rand = mulberry32(seed + 10_000);
      const nowMs = BASE_EPOCH + Math.floor(rand() * 365 * DAY_MS) + Math.floor(rand() * DAY_MS);
      const entryCount = 1 + Math.floor(rand() * 15);
      const log: GradeLogEntry[] = [];

      for (let i = 0; i < entryCount; i += 1) {
        const ageDays = Math.floor(rand() * 200);
        const subjectKey = String(1 + Math.floor(rand() * 8));
        const cardType = rand() < 0.7 ? "name" : "reverse";
        log.push({
          date: "2026-01-01",
          grade: 4,
          cardType,
          occurredAt: nowMs - ageDays * DAY_MS - Math.floor(rand() * DAY_MS),
          subjectKey,
          locale: "en",
        });
      }

      const tl = buildCollectionTimeline({
        log,
        currentNameCards: new Map(),
        totalSpecies: 8,
        nowMs,
        forceAllMastered: false,
        locale: "en",
      });

      expect(tl.past.length).toBeGreaterThan(0);
      expect(tl.past[tl.past.length - 1]!.atMs).toBe(nowMs);
      for (let i = 0; i < tl.past.length; i += 1) {
        const snap = tl.past[i]!;
        expect(snap.mastered).toBeLessThanOrEqual(snap.introduced);
        if (i > 0) {
          expect(snap.atMs).toBeGreaterThan(tl.past[i - 1]!.atMs);
          expect(snap.introduced).toBeGreaterThanOrEqual(tl.past[i - 1]!.introduced);
          expect(snap.mastered).toBeGreaterThanOrEqual(tl.past[i - 1]!.mastered);
        }
      }
    }
  });
});
