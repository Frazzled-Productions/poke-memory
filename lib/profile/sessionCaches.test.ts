import { describe, it, expect, beforeEach } from "vitest";
import type { AppLocale } from "@/i18n/locales";
import type { NameReviewCard, ReverseReviewCard, ReviewableCard } from "@/lib/review/session";
import { initialReviewState, nextReview, type Grade, type ReviewState } from "@/lib/srs/scheduler";
import { filterMastered } from "@/lib/pasture/arrivals";
import { readMasteredCountCache } from "@/lib/profile/masteredCountCache";
import { readDueCountCache, readHasHistoryCache } from "@/lib/profile/dueCountCache";
import { createRng } from "@/lib/testing/property";
import { deriveProfileSessionCaches, syncProfileSessionCaches } from "./sessionCaches";

const TODAY = "2026-05-12";
const YESTERDAY = "2026-05-11";
const TOMORROW = "2026-05-13";
const REVERSE_ID_OFFSET = 2_000_000;
const LOCALES: readonly AppLocale[] = ["en", "ja", "zh-Hans", "zh-Hant"];

function makeLocalStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    get length() {
      return store.size;
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
  };
}

function makeState(overrides: Partial<ReviewState> = {}): ReviewState {
  return {
    ...initialReviewState(new Date(`${TODAY}T12:00:00Z`)),
    ...overrides,
  };
}

function makeNameCard(
  speciesId: number,
  locale: AppLocale,
  stateOverrides: Partial<ReviewState> = {},
): NameReviewCard {
  return {
    id: speciesId,
    speciesId,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: `Pokemon ${speciesId}`,
    name: `Pokemon ${speciesId}`,
    spriteUrl: `/sprites/${speciesId}.png`,
    types: ["normal"],
    stats: { hp: 50, attack: 50, defense: 50, specialAttack: 50, specialDefense: 50, speed: 50 },
    flavorText: "A pokemon.",
    flavorTexts: ["A pokemon."],
    evolutionChain: [],
    height: 7,
    weight: 69,
    baseExperience: 64,
    genus: "Generic",
    generation: "generation-i",
    captureRate: 45,
    baseHappiness: 50,
    growthRate: "medium",
    habitat: null,
    genderRate: 0,
    isLegendary: false,
    isMythical: false,
    cryUrl: null,
    cardType: "name",
    subjectKey: String(speciesId),
    locale,
    state: makeState(stateOverrides),
  };
}

function makeReverseCard(
  speciesId: number,
  locale: AppLocale,
  stateOverrides: Partial<ReviewState> = {},
): ReverseReviewCard {
  return {
    ...makeNameCard(speciesId, locale, stateOverrides),
    id: REVERSE_ID_OFFSET + speciesId,
    pokemonId: speciesId,
    cardType: "reverse",
  };
}

beforeEach(() => {
  const ls = makeLocalStorage();
  const win = {
    localStorage: ls,
    dispatchEvent: () => true,
  };
  Object.defineProperty(globalThis, "window", { value: win, configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: ls, configurable: true });
});

describe("deriveProfileSessionCaches and syncProfileSessionCaches (#2343)", () => {
  it("reverts mastered count, due count, and hasHistory after a mastery crossing is undone", () => {
    const before: ReviewableCard[] = [
      makeNameCard(1, "en", {
        stability: 19,
        difficulty: 5,
        elapsedDays: 19,
        reps: 3,
        scheduledDays: 19,
        fsrsState: "review",
        dueDate: YESTERDAY,
        lastReview: "2026-04-20",
        firstSeen: "2026-04-01",
      }),
      makeReverseCard(1, "en", {
        stability: 30,
        reps: 4,
        scheduledDays: 30,
        fsrsState: "review",
        dueDate: TOMORROW,
        lastReview: YESTERDAY,
        firstSeen: "2026-04-01",
      }),
      makeNameCard(2, "ja", {
        stability: 4,
        reps: 1,
        scheduledDays: 4,
        fsrsState: "review",
        dueDate: TODAY,
        lastReview: YESTERDAY,
        firstSeen: YESTERDAY,
      }),
    ];

    const now = new Date(`${TODAY}T12:00:00Z`);
    const after: ReviewableCard[] = [
      { ...before[0], state: nextReview(before[0].state, 4, now) },
      before[1],
      before[2],
    ];

    syncProfileSessionCaches(before, "en", TODAY);
    expect(readMasteredCountCache().en).toBe(0);
    expect(readDueCountCache()).toEqual({ en: 1, ja: 1, "zh-Hans": 0, "zh-Hant": 0 });
    expect(readHasHistoryCache()).toEqual({ en: true, ja: true, "zh-Hans": false, "zh-Hant": false });

    syncProfileSessionCaches(after, "en", TODAY);
    expect(readMasteredCountCache().en).toBe(1);
    expect(readDueCountCache()).toEqual({ en: 0, ja: 1, "zh-Hans": 0, "zh-Hant": 0 });

    // Undo restores the exact pre-grade snapshot.
    syncProfileSessionCaches(before, "en", TODAY);
    expect(readMasteredCountCache().en).toBe(0);
    expect(readDueCountCache()).toEqual({ en: 1, ja: 1, "zh-Hans": 0, "zh-Hant": 0 });
  });

  it("respects writeMastered: false while still updating due counts and hasHistory", () => {
    syncProfileSessionCaches(
      [
        makeNameCard(1, "en", { stability: 30, lastReview: YESTERDAY, firstSeen: YESTERDAY, dueDate: TOMORROW }),
        makeReverseCard(1, "en", { stability: 30, lastReview: YESTERDAY, firstSeen: YESTERDAY, dueDate: TOMORROW }),
      ],
      "en",
      TODAY,
    );
    expect(readMasteredCountCache().en).toBe(1);

    // Passing writeMastered: false keeps the existing mastered cache untouched.
    syncProfileSessionCaches([], "en", TODAY, { writeMastered: false });
    expect(readMasteredCountCache().en).toBe(1);
    expect(readDueCountCache().en).toBe(0);
    expect(readHasHistoryCache().en).toBe(false);
  });

  it("preserves exact grade+undo round-trip and multi-locale isolation invariants across 1,000 seeded transitions", () => {
    const rng = createRng(2343_2026);
    const GRADES: readonly Grade[] = [1, 2, 4, 5];
    const now = new Date(`${TODAY}T12:00:00Z`);

    for (let i = 0; i < 1000; i++) {
      const activeLocale = rng.pick(LOCALES);
      const deck: ReviewableCard[] = [];

      for (const locale of LOCALES) {
        const speciesCount = rng.int(1, 3);
        for (let sp = 1; sp <= speciesCount; sp++) {
          for (const isRev of [false, true]) {
            const mode = rng.int(0, 4);
            let st: ReviewState;
            if (mode === 0) {
              // Brand-new unseen card.
              st = makeState();
            } else if (mode === 1) {
              // Due graduated review near mastery boundary.
              const stability = rng.pick([5, 19, 21, 30]);
              st = makeState({
                stability,
                difficulty: 5,
                reps: 3,
                scheduledDays: Math.round(stability),
                fsrsState: "review",
                dueDate: rng.bool() ? YESTERDAY : TODAY,
                lastReview: YESTERDAY,
                firstSeen: "2026-04-01",
                learningStep: null,
              });
            } else if (mode === 2) {
              // Future graduated review (already mastered or learning).
              const stability = rng.pick([10, 25]);
              st = makeState({
                stability,
                difficulty: 5,
                reps: 3,
                scheduledDays: Math.round(stability),
                fsrsState: "review",
                dueDate: TOMORROW,
                lastReview: YESTERDAY,
                firstSeen: "2026-04-01",
                learningStep: null,
              });
            } else if (mode === 3) {
              // In-step learning card (excluded from due reviews).
              st = makeState({
                stability: 1,
                difficulty: 5,
                reps: 0,
                fsrsState: "learning",
                dueDate: TODAY,
                lastReview: null,
                firstSeen: TODAY,
                learningStep: 0,
              });
            } else {
              // Graduated card already reviewed today (must be excluded from dueCounts).
              st = makeState({
                stability: 4,
                difficulty: 5,
                reps: 2,
                scheduledDays: 0,
                fsrsState: "review",
                dueDate: TODAY,
                lastReview: TODAY,
                firstSeen: "2026-04-01",
                learningStep: null,
              });
            }
            deck.push(isRev ? makeReverseCard(sp, locale, st) : makeNameCard(sp, locale, st));
          }
        }
      }

      const beforeCaches = syncProfileSessionCaches(deck, activeLocale, TODAY);
      expect(beforeCaches.masteredCount).toBe(
        filterMastered(deck, false, activeLocale).length,
      );
      for (const loc of LOCALES) {
        const expectedDue = deck.filter(
          (c) =>
            (c.locale ?? "en") === loc &&
            c.state.lastReview !== null &&
            c.state.learningStep === null &&
            c.state.dueDate <= TODAY &&
            c.state.lastReview !== TODAY,
        ).length;
        expect(beforeCaches.dueCounts[loc]).toBe(expectedDue);
      }

      // Pick a card in activeLocale, grade it, sync caches, then undo and re-sync.
      const candidates = deck
        .map((c, idx) => ({ c, idx }))
        .filter(({ c }) => (c.locale ?? "en") === activeLocale);
      const chosen = rng.pick(candidates);
      const grade = rng.pick(GRADES);
      const wasDueReview =
        chosen.c.state.lastReview !== null &&
        chosen.c.state.learningStep === null &&
        chosen.c.state.dueDate <= TODAY &&
        chosen.c.state.lastReview !== TODAY;

      const gradedDeck = deck.map((c, idx) =>
        idx === chosen.idx ? { ...c, state: nextReview(c.state, grade, now) } : c,
      );
      const afterCaches = syncProfileSessionCaches(gradedDeck, activeLocale, TODAY);

      // Invariant 1: Multi-locale isolation on grade.
      for (const loc of LOCALES) {
        if (loc !== activeLocale) {
          expect(afterCaches.dueCounts[loc]).toBe(beforeCaches.dueCounts[loc]);
          expect(afterCaches.hasHistory[loc]).toBe(beforeCaches.hasHistory[loc]);
        }
      }

      // Invariant 2: Grading a due review decrements that locale's due count by 1.
      if (wasDueReview) {
        expect(afterCaches.dueCounts[activeLocale]).toBe(
          beforeCaches.dueCounts[activeLocale] - 1,
        );
      }

      // Invariant 3: Undoing restores exact pre-grade caches in memory and localStorage.
      const undoneCaches = syncProfileSessionCaches(deck, activeLocale, TODAY);
      expect(undoneCaches).toEqual(beforeCaches);
      expect(readMasteredCountCache()[activeLocale]).toBe(beforeCaches.masteredCount);
      expect(readDueCountCache()).toEqual(beforeCaches.dueCounts);
      expect(readHasHistoryCache()).toEqual(beforeCaches.hasHistory);
      expect(deriveProfileSessionCaches(deck, activeLocale, TODAY)).toEqual(beforeCaches);
    }
  });
});
