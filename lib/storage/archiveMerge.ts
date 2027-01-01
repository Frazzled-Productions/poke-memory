import type { ReviewableCard, DailyLimits } from "@/lib/review/session";
import { DEFAULT_LIMITS } from "@/lib/review/session";
import {
  KEY_GRADE_LOG,
  KEY_PENDING_GRADE_QUEUE,
  KEY_REVIEW_SESSION,
  KEY_STREAK,
} from "@/lib/storage/keys";
import { isFurtherOn, isSyncSafe, toCloudRows, type CloudRow } from "@/lib/sync/cloud";
import { cardPushKey } from "@/lib/sync/heldGrade";
import { mergeGradeLog } from "@/lib/sync/gradeLog";
import type { GradeLogEntry } from "@/lib/gradelog/persistence";
import { mergeStreak } from "@/lib/sync/streak";

export type ArchiveBlob = {
  /** Version tag - increment if the shape changes to allow forward-compat guards. */
  v: 1;
  ls: Record<string, string>;
  idb: Record<string, string>;
};

type OwnedCloudRow = CloudRow & { user_id?: string };

function isStringRecord(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((v) => typeof v === "string");
}

export function isArchiveBlob(value: unknown): value is ArchiveBlob {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as Record<string, unknown>;
  return obj.v === 1 && isStringRecord(obj.ls) && isStringRecord(obj.idb);
}

function isCardStateShaped(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.reps === "number" &&
    Number.isFinite(s.reps) &&
    typeof s.lapses === "number" &&
    Number.isFinite(s.lapses) &&
    (s.lastReview === null || typeof s.lastReview === "string") &&
    (s.firstSeen === null || typeof s.firstSeen === "string") &&
    typeof s.dueDate === "string"
  );
}

function isQueueCard(item: unknown): item is ReviewableCard {
  if (typeof item !== "object" || item === null || Array.isArray(item)) return false;
  const r = item as Record<string, unknown>;
  return (
    "id" in r &&
    typeof r.cardType === "string" &&
    typeof r.subjectKey === "string" &&
    isCardStateShaped(r.state)
  );
}

function parseCardList(raw: string): ReviewableCard[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const filtered = parsed.filter(isQueueCard);
    if (parsed.length > 0 && filtered.length === 0) return null;
    return filtered;
  } catch {
    return null;
  }
}

function isOwnedCloudRow(item: unknown): item is OwnedCloudRow {
  if (typeof item !== "object" || item === null) return false;
  const r = item as Record<string, unknown>;
  return (
    typeof r.card_type === "string" &&
    typeof r.subject_key === "string" &&
    typeof r.reps === "number" &&
    typeof r.lapses === "number"
  );
}

function parseCloudRowList(raw: string): OwnedCloudRow[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const filtered = parsed.filter(isOwnedCloudRow);
    if (parsed.length > 0 && filtered.length === 0) return null;
    return filtered;
  } catch {
    return null;
  }
}

function parseSessionBlob(raw: string): { cards: ReviewableCard[]; limits: DailyLimits } | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const filtered = parsed.filter(isQueueCard);
      if (parsed.length > 0 && filtered.length === 0) return null;
      return { cards: filtered, limits: DEFAULT_LIMITS };
    }
    if (typeof parsed === "object" && parsed !== null) {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.cards)) {
        const filtered = obj.cards.filter(isQueueCard);
        if (obj.cards.length > 0 && filtered.length === 0) return null;
        return {
          cards: filtered,
          limits: (obj.limits as DailyLimits | undefined) ?? DEFAULT_LIMITS,
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

function parseStringArray(raw: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((x): x is string => typeof x === "string");
  } catch {
    return null;
  }
}

function parseGradeLogArray(raw: string): GradeLogEntry[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const filtered = parsed.filter(
      (x): x is GradeLogEntry =>
        typeof x === "object" &&
        x !== null &&
        typeof (x as Record<string, unknown>).occurredAt === "number",
    );
    if (parsed.length > 0 && filtered.length === 0) return null;
    return filtered;
  } catch {
    return null;
  }
}

function sessionCardKey(card: ReviewableCard): string {
  return `${card.cardType}:${card.subjectKey ?? card.id}:${card.locale ?? "en"}`;
}

function cloudRowKey(row: Pick<CloudRow, "card_type" | "subject_key" | "locale">): string {
  return `${row.card_type}:${row.subject_key}:${row.locale ?? "en"}`;
}

/**
 * True when `next` is strictly further on than `base` in FSRS progress.
 * Delegates to `isFurtherOn` whenever both cards are sync-safe (single source
 * of truth matching the DB regression trigger).
 */
function toSingleCloudRow(card: ReviewableCard): CloudRow | null {
  return toCloudRows([card])[0] ?? null;
}

export function isCardFurtherOn(next: ReviewableCard, base: ReviewableCard): boolean {
  const nextReviewed = typeof next.state.lastReview === "string";
  const baseReviewed = typeof base.state.lastReview === "string";
  if (nextReviewed && baseReviewed) {
    const nextRow = toSingleCloudRow(next);
    const baseRow = toSingleCloudRow(base);
    if (nextRow !== null && baseRow !== null) {
      return isFurtherOn(nextRow, baseRow);
    }
  }
  if (nextReviewed && !baseReviewed) return true;
  if (!nextReviewed && baseReviewed) return false;
  if (next.state.reps !== base.state.reps) return next.state.reps > base.state.reps;
  if (next.state.lapses !== base.state.lapses) return next.state.lapses > base.state.lapses;
  return typeof next.state.firstSeen === "string" && typeof base.state.firstSeen !== "string";
}

/**
 * Union-merges two pending-grade queues (localStorage `ReviewableCard[]`),
 * deduplicated by `cardPushKey`, keeping the further-on copy on conflict
 * (breaking ties in favour of `currentCards`).
 */
export function mergePendingQueueCards(
  archivedCards: readonly ReviewableCard[],
  currentCards: readonly ReviewableCard[],
): ReviewableCard[] {
  const byKey = new Map<string, ReviewableCard>();
  for (const card of currentCards) {
    const key = cardPushKey(card);
    const existing = byKey.get(key);
    if (!existing || isCardFurtherOn(card, existing)) {
      byKey.set(key, card);
    }
  }
  for (const card of archivedCards) {
    const key = cardPushKey(card);
    const existing = byKey.get(key);
    if (!existing || isCardFurtherOn(card, existing)) {
      byKey.set(key, card);
    }
  }
  return Array.from(byKey.values());
}

function mergePendingQueueCloudRows(
  archivedRows: readonly OwnedCloudRow[],
  currentRows: readonly OwnedCloudRow[],
): OwnedCloudRow[] {
  const byKey = new Map<string, OwnedCloudRow>();
  for (const row of currentRows) {
    const key = cloudRowKey(row);
    const existing = byKey.get(key);
    if (!existing || isFurtherOn(row, existing)) {
      byKey.set(key, row);
    }
  }
  for (const row of archivedRows) {
    const key = cloudRowKey(row);
    const existing = byKey.get(key);
    if (!existing || isFurtherOn(row, existing)) {
      byKey.set(key, row);
    }
  }
  return Array.from(byKey.values());
}

/**
 * Pure per-key merge of an un-restored archived value into a live device value
 * (`currentRaw`). Monotonic progress keys union/take-further-on so neither
 * archived unsent grades nor newer device edits are lost; scalar/settings keys
 * keep `currentRaw` when already present.
 */
export function mergeArchiveValue(
  key: string,
  store: "ls" | "idb",
  archivedRaw: string,
  currentRaw: string | null,
): string {
  if (currentRaw === null) return archivedRaw;
  if (archivedRaw === currentRaw) return currentRaw;

  if (key === KEY_PENDING_GRADE_QUEUE) {
    if (store === "ls") {
      const archived = parseCardList(archivedRaw);
      const current = parseCardList(currentRaw);
      if (archived === null) return currentRaw;
      if (current === null) return archivedRaw;
      return JSON.stringify(mergePendingQueueCards(archived, current));
    }
    const archived = parseCloudRowList(archivedRaw);
    const current = parseCloudRowList(currentRaw);
    if (archived === null) return currentRaw;
    if (current === null) return archivedRaw;
    return JSON.stringify(mergePendingQueueCloudRows(archived, current));
  }

  if (key === KEY_REVIEW_SESSION) {
    const archived = parseSessionBlob(archivedRaw);
    const current = parseSessionBlob(currentRaw);
    if (archived === null) return currentRaw;
    if (current === null) return archivedRaw;

    const byKey = new Map<string, ReviewableCard>();
    for (const card of current.cards) {
      byKey.set(sessionCardKey(card), card);
    }
    for (const card of archived.cards) {
      const k = sessionCardKey(card);
      const existing = byKey.get(k);
      if (!existing || isCardFurtherOn(card, existing)) {
        byKey.set(k, card);
      }
    }
    return JSON.stringify({
      cards: Array.from(byKey.values()),
      limits: current.limits,
    });
  }

  if (key === KEY_GRADE_LOG) {
    const archived = parseGradeLogArray(archivedRaw);
    const current = parseGradeLogArray(currentRaw);
    if (archived === null) return currentRaw;
    if (current === null) return archivedRaw;
    return JSON.stringify(mergeGradeLog(current, archived));
  }

  if (key === KEY_STREAK) {
    const archived = parseStringArray(archivedRaw);
    const current = parseStringArray(currentRaw);
    if (archived === null) return currentRaw;
    if (current === null) return archivedRaw;
    return JSON.stringify(mergeStreak(current, archived));
  }

  return currentRaw;
}

/**
 * Pure merge of a leftover un-restored archive (`leftover`) with a newly
 * snapshotted archive (`current`) when an account switches out before its
 * previous partial restore completed (#2479).
 */
export function mergeArchiveBlobs(leftover: ArchiveBlob, current: ArchiveBlob): ArchiveBlob {
  const ls: Record<string, string> = { ...current.ls };
  for (const [key, archivedVal] of Object.entries(leftover.ls)) {
    ls[key] = mergeArchiveValue(key, "ls", archivedVal, ls[key] ?? null);
  }

  const idb: Record<string, string> = { ...current.idb };
  for (const [key, archivedVal] of Object.entries(leftover.idb)) {
    idb[key] = mergeArchiveValue(key, "idb", archivedVal, idb[key] ?? null);
  }

  return { v: 1, ls, idb };
}

/**
 * Returns every sync-safe reviewed card from an archived session that is
 * missing from or strictly further on than the device's current session, so a
 * retried archive restore can also queue them for cloud sync (#2479).
 */
export function extractAheadArchivedCards(
  archivedSessionRaw: string,
  currentSessionRaw: string | null,
): ReviewableCard[] {
  const archived = parseSessionBlob(archivedSessionRaw);
  if (archived === null) return [];
  const current = currentSessionRaw === null ? null : parseSessionBlob(currentSessionRaw);

  const currentByKey = new Map<string, ReviewableCard>();
  if (current !== null) {
    for (const card of current.cards) {
      currentByKey.set(sessionCardKey(card), card);
    }
  }

  const ahead: ReviewableCard[] = [];
  for (const card of archived.cards) {
    if (card.state.lastReview === null || !isSyncSafe(card)) continue;
    const existing = currentByKey.get(sessionCardKey(card));
    if (!existing || isCardFurtherOn(card, existing)) {
      ahead.push(card);
    }
  }
  return ahead;
}

/**
 * Pure reconciliation of the persisted pending-grade queue against freshly
 * pulled cloud rows (#2479).
 *
 * - Deduplicates queued cards by `cardPushKey`, keeping the further-on copy.
 * - Drops in-step (non-sync-safe) cards and cards already confirmed in
 *   `cloudRows` (where the cloud row is equal or ahead under `isFurtherOn`).
 * - Leaves any live held cards untouched (excluded from immediate push).
 * - Returns the exact remaining unconfirmed cards that must be pushed.
 */
export function selectUnsentPendingCards(
  queued: readonly ReviewableCard[],
  cloudRows: readonly CloudRow[],
  heldKeys: ReadonlySet<string> = new Set(),
): { remaining: ReviewableCard[]; confirmed: ReviewableCard[]; confirmedCount: number } {
  const cloudByKey = new Map<string, CloudRow>();
  for (const row of cloudRows) {
    cloudByKey.set(cloudRowKey(row), row);
  }

  const deduped = mergePendingQueueCards([], queued);
  const remaining: ReviewableCard[] = [];
  const confirmed: ReviewableCard[] = [];

  for (const card of deduped) {
    if (card.state.lastReview === null || !isSyncSafe(card)) continue;
    if (heldKeys.has(cardPushKey(card))) continue;
    const row = toSingleCloudRow(card);
    if (row === null) continue;
    const cloudRow = cloudByKey.get(cloudRowKey(row));
    if (cloudRow !== undefined && !isFurtherOn(row, cloudRow)) {
      confirmed.push(card);
      continue;
    }
    remaining.push(card);
  }

  return { remaining, confirmed, confirmedCount: confirmed.length };
}

function sameCardRevision(a: ReviewableCard, b: ReviewableCard): boolean {
  const sa = a.state;
  const sb = b.state;
  return (
    sa.reps === sb.reps &&
    sa.lapses === sb.lapses &&
    sa.lastReview === sb.lastReview &&
    sa.firstSeen === sb.firstSeen &&
    sa.stability === sb.stability &&
    sa.difficulty === sb.difficulty &&
    sa.scheduledDays === sb.scheduledDays &&
    sa.dueDate === sb.dueDate &&
    sa.fsrsState === sb.fsrsState &&
    sa.learningStep === sb.learningStep &&
    sa.stepStartedAt === sb.stepStartedAt &&
    sa.seenInPasture === sb.seenInPasture &&
    sa.hiddenSince === sb.hiddenSince
  );
}

/**
 * Removes from `liveQueue` only the entries whose exact revision was
 * acknowledged (confirmed in cloud or pushed with `"ok"` / `"rejected"`),
 * preserving concurrently enqueued cards, re-graded cards (including same-day
 * lapses with lower `scheduledDays`), failed cards, and held cards (#2479).
 */
export function acknowledgePendingQueueCards(
  liveQueue: readonly ReviewableCard[],
  acknowledged: readonly ReviewableCard[],
): ReviewableCard[] {
  const ackByKey = new Map<string, ReviewableCard[]>();
  for (const card of acknowledged) {
    const key = cardPushKey(card);
    const list = ackByKey.get(key);
    if (list) list.push(card);
    else ackByKey.set(key, [card]);
  }
  const kept: ReviewableCard[] = [];
  for (const live of liveQueue) {
    const matches = ackByKey.get(cardPushKey(live));
    if (matches && matches.some((ack) => sameCardRevision(live, ack))) {
      continue;
    }
    kept.push(live);
  }
  return mergePendingQueueCards([], kept);
}
