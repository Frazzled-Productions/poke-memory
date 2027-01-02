import type { ReviewableCard, DailyLimits } from "@/lib/review/session";
import { DEFAULT_LIMITS } from "@/lib/review/session";
import { dbTypeToAppType } from "@/lib/cards/subjectKey";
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
import { isSameCloudRowRevision } from "@/lib/pwa/swSyncReplay";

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

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isIsoDateString(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function isCardStateShaped(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.reps === "number" &&
    Number.isFinite(s.reps) &&
    s.reps >= 0 &&
    typeof s.lapses === "number" &&
    Number.isFinite(s.lapses) &&
    s.lapses >= 0 &&
    (s.lastReview === null || isIsoDateString(s.lastReview)) &&
    (s.firstSeen === null || isIsoDateString(s.firstSeen)) &&
    isIsoDateString(s.dueDate)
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
  if (typeof item !== "object" || item === null || Array.isArray(item)) return false;
  const r = item as Record<string, unknown>;
  return (
    typeof r.card_type === "string" &&
    typeof r.subject_key === "string" &&
    typeof r.reps === "number" &&
    Number.isFinite(r.reps) &&
    r.reps >= 0 &&
    typeof r.lapses === "number" &&
    Number.isFinite(r.lapses) &&
    r.lapses >= 0 &&
    (r.last_review === null || r.last_review === undefined || isIsoDateString(r.last_review)) &&
    (r.first_seen === null || r.first_seen === undefined || isIsoDateString(r.first_seen)) &&
    (r.due_date === undefined || isIsoDateString(r.due_date))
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

function ownedCloudRowKey(
  row: Pick<OwnedCloudRow, "user_id" | "card_type" | "subject_key" | "locale">,
): string {
  return `${row.user_id ?? ""}\0${cloudRowKey(row)}`;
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
  if (!isCardStateShaped(next.state)) return false;
  if (!isCardStateShaped(base.state)) return true;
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
    const key = ownedCloudRowKey(row);
    const existing = byKey.get(key);
    if (!existing || isFurtherOn(row, existing)) {
      byKey.set(key, row);
    }
  }
  for (const row of archivedRows) {
    const key = ownedCloudRowKey(row);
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
  if (currentRaw !== null && archivedRaw === currentRaw) return currentRaw;

  if (key === KEY_PENDING_GRADE_QUEUE) {
    if (store === "ls") {
      const archived = parseCardList(archivedRaw);
      const current = currentRaw === null ? null : parseCardList(currentRaw);
      if (archived === null) return current === null ? "[]" : currentRaw!;
      if (current === null) return JSON.stringify(mergePendingQueueCards(archived, []));
      return JSON.stringify(mergePendingQueueCards(archived, current));
    }
    const archived = parseCloudRowList(archivedRaw);
    const current = currentRaw === null ? null : parseCloudRowList(currentRaw);
    if (archived === null) return current === null ? "[]" : currentRaw!;
    if (current === null) return JSON.stringify(mergePendingQueueCloudRows(archived, []));
    return JSON.stringify(mergePendingQueueCloudRows(archived, current));
  }

  if (key === KEY_REVIEW_SESSION) {
    const archived = parseSessionBlob(archivedRaw);
    const current = currentRaw === null ? null : parseSessionBlob(currentRaw);
    if (archived === null) {
      return current === null ? JSON.stringify({ cards: [], limits: DEFAULT_LIMITS }) : currentRaw!;
    }
    if (current === null) {
      return JSON.stringify({ cards: archived.cards, limits: archived.limits });
    }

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
    const current = currentRaw === null ? null : parseGradeLogArray(currentRaw);
    if (archived === null) return current === null ? "[]" : currentRaw!;
    if (current === null) return JSON.stringify(mergeGradeLog([], archived));
    return JSON.stringify(mergeGradeLog(current, archived));
  }

  if (key === KEY_STREAK) {
    const archived = parseStringArray(archivedRaw);
    const current = currentRaw === null ? null : parseStringArray(currentRaw);
    if (archived === null) return current === null ? "[]" : currentRaw!;
    if (current === null) return JSON.stringify(mergeStreak([], archived));
    return JSON.stringify(mergeStreak(current, archived));
  }

  return currentRaw ?? archivedRaw;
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

function isValidFsrsState(value: unknown): value is "new" | "learning" | "review" | "relearning" {
  return value === "new" || value === "learning" || value === "review" || value === "relearning";
}

function cloudRowToQueueCard(row: OwnedCloudRow): ReviewableCard | null {
  const cardType = dbTypeToAppType(row.card_type);
  if (cardType === null || row.subject_key === null || !isIsoDateString(row.due_date)) return null;
  const lastReview = row.last_review ?? null;
  const firstSeen = row.first_seen ?? null;
  if (lastReview === null && firstSeen !== null) return null;
  const numericId = Number(row.subject_key);
  const id = Number.isInteger(numericId) && numericId > 0 ? numericId : row.subject_key;
  return {
    id,
    cardType,
    subjectKey: row.subject_key,
    locale: (row.locale ?? "en") as ReviewableCard["locale"],
    state: {
      stability: typeof row.stability === "number" && Number.isFinite(row.stability) ? row.stability : 0,
      difficulty: typeof row.difficulty === "number" && Number.isFinite(row.difficulty) ? row.difficulty : 0,
      elapsedDays: typeof row.elapsed_days === "number" && Number.isFinite(row.elapsed_days) ? row.elapsed_days : 0,
      scheduledDays: typeof row.scheduled_days === "number" && Number.isFinite(row.scheduled_days) ? row.scheduled_days : 0,
      reps: row.reps,
      lapses: row.lapses,
      fsrsState: isValidFsrsState(row.fsrs_state) ? row.fsrs_state : "review",
      dueDate: row.due_date,
      lastReview,
      firstSeen,
      hiddenSince: row.hidden_since ?? null,
      seenInPasture: row.seen_in_pasture === true,
      learningStep: null,
      stepStartedAt: null,
    },
  } as ReviewableCard;
}

/**
 * Projects valid `OwnedCloudRow[]` entries (from IndexedDB's pending-grade
 * queue) for `userId` into pushable `ReviewableCard[]` entries so localStorage
 * and IndexedDB pending queues stay reconciled without overwriting IDB-only
 * rows (#2479).
 */
export function extractQueueCardsFromCloudRows(
  raw: string,
  userId: string,
): ReviewableCard[] {
  const rows = parseCloudRowList(raw);
  if (rows === null) return [];
  const cards: ReviewableCard[] = [];
  for (const row of rows) {
    if (row.user_id !== undefined && row.user_id !== userId) continue;
    const card = cloudRowToQueueCard(row);
    if (card !== null) cards.push(card);
  }
  return cards;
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

/**
 * Removes from an IndexedDB `OwnedCloudRow[]` queue ONLY the owner rows whose
 * exact revision matches `acknowledged`, preserving unacknowledged/unread rows,
 * newer/re-graded revisions, and any foreign-owner rows (#2479).
 * Returns `null` when `currentRaw` is absent/unparseable or nothing matched.
 */
export function pruneAcknowledgedCloudRowsRaw(
  currentRaw: string | null,
  acknowledged: readonly ReviewableCard[],
  ownerUserId: string | null,
): string | null {
  if (currentRaw === null || acknowledged.length === 0) return null;
  const currentRows = parseCloudRowList(currentRaw);
  if (currentRows === null) return null;

  const ackRows = toCloudRows([...acknowledged]);
  if (ackRows.length === 0) return null;

  const ackByKey = new Map<string, CloudRow[]>();
  for (const row of ackRows) {
    const key = cloudRowKey(row);
    const list = ackByKey.get(key);
    if (list) list.push(row);
    else ackByKey.set(key, [row]);
  }

  let removed = false;
  const kept: OwnedCloudRow[] = [];
  for (const row of currentRows) {
    if (ownerUserId !== null && row.user_id !== undefined && row.user_id !== ownerUserId) {
      kept.push(row);
      continue;
    }
    const matches = ackByKey.get(cloudRowKey(row));
    if (matches && matches.some((ack) => isSameCloudRowRevision(row, ack))) {
      removed = true;
      continue;
    }
    kept.push(row);
  }

  if (!removed) return null;
  return JSON.stringify(kept);
}

/**
 * Removes ONLY exact acknowledged pending-queue revisions from a persisted
 * archive blob's `KEY_PENDING_GRADE_QUEUE` entries (keeping the keys present,
 * even as `"[]"`, so a later retry still reconciles any unread live IDB rows
 * before dropping the archive, #2479).
 */
export function pruneAcknowledgedArchiveBlobRaw(
  raw: string | null,
  acknowledged: readonly ReviewableCard[],
  ownerUserId: string | null,
): string | null {
  if (raw === null || acknowledged.length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isArchiveBlob(parsed)) return null;

  let changed = false;
  const nextLs = { ...parsed.ls };
  const nextIdb = { ...parsed.idb };

  if (nextLs[KEY_PENDING_GRADE_QUEUE] !== undefined) {
    const currentCards = parseCardList(nextLs[KEY_PENDING_GRADE_QUEUE]);
    if (currentCards !== null) {
      const nextCards = acknowledgePendingQueueCards(currentCards, acknowledged);
      const nextJson = JSON.stringify(nextCards);
      if (nextJson !== nextLs[KEY_PENDING_GRADE_QUEUE]) {
        nextLs[KEY_PENDING_GRADE_QUEUE] = nextJson;
        changed = true;
      }
    }
  }

  if (nextIdb[KEY_PENDING_GRADE_QUEUE] !== undefined) {
    const nextRows = pruneAcknowledgedCloudRowsRaw(
      nextIdb[KEY_PENDING_GRADE_QUEUE],
      acknowledged,
      ownerUserId,
    );
    if (nextRows !== null) {
      nextIdb[KEY_PENDING_GRADE_QUEUE] = nextRows;
      changed = true;
    }
  }

  if (!changed) return null;
  return JSON.stringify({ v: 1, ls: nextLs, idb: nextIdb } satisfies ArchiveBlob);
}

/**
 * Replaces or clears ONLY the active owner's rows in an IndexedDB
 * `OwnedCloudRow[]` pending-grade queue, preserving every foreign-owner row.
 * When `nextOwnerRowsJson` is `null` (clear path) and zero rows remain across
 * all owners, returns `null` so the caller deletes the IndexedDB key (#2479).
 */
export function replaceOwnerCloudRowsRaw(
  currentRaw: string | null,
  ownerUserId: string | null,
  nextOwnerRowsJson: string | null,
): string | null {
  const currentRows = currentRaw === null ? [] : (parseCloudRowList(currentRaw) ?? []);
  const foreignRows = currentRows.filter(
    (row) => row.user_id !== undefined && row.user_id !== ownerUserId,
  );
  if (nextOwnerRowsJson === null) {
    return foreignRows.length === 0 ? null : JSON.stringify(foreignRows);
  }
  const nextOwnerRows = parseCloudRowList(nextOwnerRowsJson) ?? [];
  return JSON.stringify(mergePendingQueueCloudRows(nextOwnerRows, foreignRows));
}

/**
 * Partitions an IndexedDB `OwnedCloudRow[]` pending-grade queue by owner so an
 * account switch archives ONLY `ownerUserId`'s rows under `ownerUserId` and
 * routes every foreign owner's rows into their own archive instead (#2479).
 */
export function partitionCloudRowsByOwner(
  raw: string,
  ownerUserId: string,
): { ownerRaw: string | null; foreignByOwner: Map<string, string> } {
  const rows = parseCloudRowList(raw);
  if (rows === null) {
    return { ownerRaw: raw, foreignByOwner: new Map() };
  }
  const ownerRows: OwnedCloudRow[] = [];
  const foreignBuckets = new Map<string, OwnedCloudRow[]>();
  for (const row of rows) {
    if (typeof row.user_id === "string" && row.user_id.length > 0 && row.user_id !== ownerUserId) {
      const bucket = foreignBuckets.get(row.user_id);
      if (bucket) bucket.push(row);
      else foreignBuckets.set(row.user_id, [row]);
    } else {
      ownerRows.push(row);
    }
  }
  const foreignByOwner = new Map<string, string>();
  for (const [foreignUserId, bucket] of foreignBuckets) {
    foreignByOwner.set(foreignUserId, JSON.stringify(bucket));
  }
  return {
    ownerRaw: ownerRows.length > 0 ? JSON.stringify(ownerRows) : null,
    foreignByOwner,
  };
}
