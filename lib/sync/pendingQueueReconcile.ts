/**
 * Pure queue-entry upsert and post-drain reconciliation for `usePerGradeSync`
 * (#2333).
 *
 * Each queued card carries a strictly monotonic `rev` stamped when it enters
 * the queue. When an in-flight drain resolves, entries whose `rev` changed
 * mid-flight (a newer re-grade replaced the card under the same `id:locale`
 * key) are always preserved regardless of whether the stale push succeeded,
 * failed transiently, or was rejected with 23514.
 */

import type { ReviewableCard } from "@/lib/review/session";
import type { PushSingleCardResult } from "@/lib/sync/cloud";
import { cardPushKey } from "@/lib/sync/heldGrade";

export type QueuedCardEntry = {
  readonly card: ReviewableCard;
  readonly rev: number;
};

type DrainCardOutcome = {
  readonly card: ReviewableCard;
  readonly result: PushSingleCardResult;
};

/**
 * Inserts or replaces `card` in `queue` under its locale-aware key (`id:locale`),
 * stamping it with `rev`. Guarantees at most one entry per key.
 */
export function upsertQueuedCard(
  queue: readonly QueuedCardEntry[],
  card: ReviewableCard,
  rev: number,
): QueuedCardEntry[] {
  const key = cardPushKey(card);
  const idx = queue.findIndex((entry) => cardPushKey(entry.card) === key);
  const next = queue.slice();
  if (idx >= 0) next[idx] = { card, rev };
  else next.push({ card, rev });
  return next;
}

/**
 * Computes the surviving queue entries after a drain of `sent` finishes with
 * `outcomes`:
 *   - Key absent from `sent` (new card arrived mid-flight) -> keep.
 *   - Revision differs from `sent` (same card re-graded mid-flight, #2333) -> keep.
 *   - Revision matches `sent` and outcome is `"failed"` (transient) -> keep.
 *   - Revision matches `sent` and outcome is `"ok"` or `"rejected"` -> remove.
 */
export function reconcileQueueAfterDrain(
  currentQueue: readonly QueuedCardEntry[],
  sent: readonly QueuedCardEntry[],
  outcomes: readonly DrainCardOutcome[],
): QueuedCardEntry[] {
  const sentRevByKey = new Map<string, number>();
  for (const entry of sent) {
    sentRevByKey.set(cardPushKey(entry.card), entry.rev);
  }

  const outcomeByKey = new Map<string, PushSingleCardResult>();
  for (const outcome of outcomes) {
    outcomeByKey.set(cardPushKey(outcome.card), outcome.result);
  }

  return currentQueue.filter((entry) => {
    const key = cardPushKey(entry.card);
    const sentRev = sentRevByKey.get(key);
    if (sentRev === undefined) return true;
    if (entry.rev !== sentRev) return true;
    return outcomeByKey.get(key) === "failed";
  });
}
