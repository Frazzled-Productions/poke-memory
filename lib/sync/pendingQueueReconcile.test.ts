import { describe, it, expect } from "vitest";
import type { AppLocale } from "@/i18n/locales";
import type { NameReviewCard } from "@/lib/review/session";
import type { PushSingleCardResult } from "@/lib/sync/cloud";
import { cardPushKey } from "@/lib/sync/heldGrade";
import { createRng } from "@/lib/testing/property";
import {
  reconcileQueueAfterDrain,
  upsertQueuedCard,
  type QueuedCardEntry,
} from "./pendingQueueReconcile";

function makeCard(id: number, reps: number, locale: AppLocale = "en"): NameReviewCard {
  return {
    id,
    speciesId: id,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: `Pokemon ${id}`,
    name: `Pokemon ${id}`,
    spriteUrl: `/sprites/${id}.png`,
    types: ["normal"],
    stats: { hp: 50, attack: 50, defense: 50, specialAttack: 50, specialDefense: 50, speed: 50 },
    flavorText: "",
    flavorTexts: [],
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
    subjectKey: String(id),
    locale,
    state: {
      stability: reps + 1,
      difficulty: 5,
      elapsedDays: 1,
      scheduledDays: reps + 1,
      reps,
      lapses: 0,
      fsrsState: "review",
      dueDate: "2026-05-20",
      lastReview: "2026-05-12",
      firstSeen: "2026-05-01",
      learningStep: null,
      stepStartedAt: null,
      hiddenSince: null,
      seenInPasture: false,
    },
  };
}

describe("upsertQueuedCard and reconcileQueueAfterDrain (#2333)", () => {
  it("keeps a re-graded entry with a higher revision even when the stale push succeeded or was rejected", () => {
    const v1 = makeCard(1, 1);
    const v2 = makeCard(1, 2);

    const sent = upsertQueuedCard([], v1, 1);
    const current = upsertQueuedCard(sent, v2, 2);

    for (const staleResult of ["ok", "rejected", "failed"] as const) {
      const remaining = reconcileQueueAfterDrain(current, sent, [
        { card: v1, result: staleResult },
      ]);
      expect(remaining).toEqual([{ card: v2, rev: 2 }]);
    }
  });

  it("removes untouched ok/rejected entries, keeps untouched failed entries, and preserves newly arrived keys", () => {
    const okCard = makeCard(1, 1, "en");
    const rejCard = makeCard(1, 1, "ja");
    const failCard = makeCard(2, 1, "en");
    const newCard = makeCard(3, 1, "en");

    let sent: QueuedCardEntry[] = [];
    sent = upsertQueuedCard(sent, okCard, 1);
    sent = upsertQueuedCard(sent, rejCard, 2);
    sent = upsertQueuedCard(sent, failCard, 3);

    const current = upsertQueuedCard(sent, newCard, 4);
    const remaining = reconcileQueueAfterDrain(current, sent, [
      { card: okCard, result: "ok" },
      { card: rejCard, result: "rejected" },
      { card: failCard, result: "failed" },
    ]);

    expect(remaining.map((e) => `${cardPushKey(e.card)}@${e.rev}`)).toEqual([
      "2:en@3",
      "3:en@4",
    ]);
  });

  it("never drops the latest un-delivered revision across 1,000 seeded concurrent enqueue and out-of-order drain sequences", () => {
    const rng = createRng(2333_2026);
    const LOCALES: readonly AppLocale[] = ["en", "ja"];
    const OUTCOMES: readonly PushSingleCardResult[] = ["ok", "rejected", "failed"];

    for (let trial = 0; trial < 1000; trial++) {
      let queue: QueuedCardEntry[] = [];
      let rev = 0;
      const inFlight: QueuedCardEntry[][] = [];
      // Track the latest revision enqueued per key and whether that exact
      // revision has been settled (ok or rejected).
      const latestRevByKey = new Map<string, number>();
      const settledRevByKey = new Map<string, number>();

      const ops = rng.int(8, 25);
      for (let step = 0; step < ops; step++) {
        const action = rng.int(0, 2);

        if (action === 0 || (action === 2 && inFlight.length === 0)) {
          // Enqueue or re-grade a card.
          const id = rng.int(1, 4);
          const locale = rng.pick(LOCALES);
          rev += 1;
          const card = makeCard(id, rev, locale);
          const key = cardPushKey(card);
          queue = upsertQueuedCard(queue, card, rev);
          latestRevByKey.set(key, rev);
        } else if (action === 1) {
          // Start a drain snapshot (even if another drain is already in flight).
          if (queue.length > 0) {
            inFlight.push(queue.slice());
          }
        } else {
          // Complete an arbitrary in-flight drain (allows out-of-order responses!).
          const idx = rng.int(0, inFlight.length - 1);
          const sent = inFlight.splice(idx, 1)[0];
          const outcomes = sent.map((entry) => ({
            card: entry.card,
            result: rng.pick(OUTCOMES),
          }));

          queue = reconcileQueueAfterDrain(queue, sent, outcomes);

          for (let j = 0; j < sent.length; j++) {
            const key = cardPushKey(sent[j].card);
            if (outcomes[j].result !== "failed") {
              const prevSettled = settledRevByKey.get(key) ?? 0;
              if (sent[j].rev > prevSettled) {
                settledRevByKey.set(key, sent[j].rev);
              }
            }
          }
        }

        // Invariant 1: Queue keys are always unique.
        const keys = queue.map((e) => cardPushKey(e.card));
        expect(new Set(keys).size).toBe(keys.length);

        // Invariant 2: Every key whose latest revision has NOT yet been settled
        // (ok or rejected) MUST still be present in the queue at latestRev.
        const queueByKey = new Map(queue.map((e) => [cardPushKey(e.card), e]));
        for (const [key, latest] of latestRevByKey) {
          const settled = settledRevByKey.get(key) ?? 0;
          if (settled < latest) {
            expect(queueByKey.get(key)?.rev).toBe(latest);
          }
        }
      }

      // Final convergence: draining whatever remains with all "ok" empties the queue.
      if (queue.length > 0) {
        const finalSent = queue.slice();
        queue = reconcileQueueAfterDrain(
          queue,
          finalSent,
          finalSent.map((e) => ({ card: e.card, result: "ok" })),
        );
      }
      expect(queue).toEqual([]);
    }
  });
});
