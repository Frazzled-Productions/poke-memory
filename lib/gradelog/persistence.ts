import type { Grade } from "@/lib/srs/scheduler";
import {
  idbGet,
  idbSet,
  idbTurnOff,
  idbUpdateKey,
  isIdbAvailable,
  openAppDb,
} from "@/lib/idb/db";
import { KEY_GRADE_LOG } from "@/lib/storage/keys";
import type { AppLocale } from "@/i18n/locales";
import { readLocalStorage } from "@/lib/storage/readLocalStorage";
import { pageIsStale } from "@/lib/sync/deviceOwner";
import {
  buildNextFallbackRecord,
  reconcileConcurrentFallback,
  reconcileGradeLogStores,
  resolveFallbackBase,
  type FallbackUpdateMeta,
  type GradeLogFallbackRecord,
} from "@/lib/gradelog/fallback";

export type GradeLogEntry = {
  date: string;
  grade: Grade;
  cardType: "name" | "evolution" | "reverse-evolution" | "reverse" | "cry";
  /**
   * Epoch ms when the entry was recorded. Required since #308 - gives every
   * entry a stable unique key for cross-device sync deduplication. Legacy
   * entries written before #308 lack this field; `loadGradeLog` synthesizes
   * one deterministically from `date` and the entry's position within its
   * day so the cloud can still dedup against pre-existing local logs.
   */
  occurredAt: number;
  /**
   * The card's subject key (e.g. "25" for Pikachu name/reverse/cry, "1>>>2"
   * for a Bulbasaur→Ivysaur evolution edge). Added as part of #462 so the
   * FSRS optimizer can group reviews per card. Legacy entries (written before
   * #462) lack this field.
   */
  subjectKey?: string;
  /**
   * Pokémon-name locale for this grade log entry (#1259). Drives the `locale`
   * column on `grade_log` so the FSRS optimizer can group per-(card, locale).
   * Absent in pre-#1259 entries; back-fills to `"en"` on read.
   */
  locale?: AppLocale;
  /**
   * The scheduler's 0-based learning-step index at the moment this grade was
   * recorded (#1416). NULL (or absent) means the card was graduated - not in a
   * learning or relearning step - when graded. Pre-existing entries lack this
   * field; treated as NULL on read and on cloud round-trip.
   */
  learningStep?: number | null;
  /**
   * Epoch ms when the current learning step started (#1416). Matches the
   * occurred_at type (bigint epoch ms). NULL (or absent) for graduated cards
   * and pre-existing entries.
   */
  stepStartedAt?: number | null;
};

export type GradeLog = GradeLogEntry[];

export type GradeTotals = Record<Grade, number>;

const STORAGE_KEY = KEY_GRADE_LOG;

/**
 * Fires on every successful `appendGradeEntry`. The detail is the stamped
 * `GradeLogEntry` that was just persisted. Consumed by
 * `components/sync/AutoSyncOnChange.tsx` (#319) to push the entry to
 * the cloud without waiting for the next manual Sync.
 */
export const GRADE_LOG_APPENDED_EVENT = "poke-memory:grade-log-appended";

/**
 * Fires after ANY successful write to the grade log through this module -
 * `appendGradeEntry`, `removeGradeEntry`, and `saveGradeLog` alike. Carries
 * no detail (unlike `GRADE_LOG_APPENDED_EVENT`, whose detail is a single
 * appended entry - not meaningful for a bulk overwrite or a removal).
 *
 * This is the single choke point for "the persisted grade log may have
 * changed, re-derive anything computed from it" - used by
 * `lib/timeline/useSpeciesMasteryDate.ts` (#1956) to invalidate its
 * module-level replay cache after a cloud pull/merge (`saveGradeLog`, e.g.
 * `lib/sync/pullAndMerge.ts`, `lib/superuser/SuperuserContext.tsx`,
 * `app/auth/callback-complete/page.tsx`, `components/settings/ForcePullSection.tsx`)
 * or an undo (`removeGradeEntry`).
 *
 * Writers that bypass this module entirely and delete/restore the IDB store
 * directly (`lib/storage/reset.ts`, `lib/storage/userArchive.ts`,
 * `lib/qa-seed/apply.ts`) do NOT go through here - they already dispatch a
 * synthetic `StorageEvent` keyed to `KEY_GRADE_LOG` by established
 * convention (see `PracticeSidebar`'s dual-listener pattern); consumers that
 * need full coverage must listen to both.
 */
export const GRADE_LOG_CHANGED_EVENT = "poke-memory:grade-log-changed";

const EMPTY_TOTALS: GradeTotals = { 1: 0, 2: 0, 4: 0, 5: 0 };

/**
 * localStorage safety-valve threshold. Trim oldest entries when the
 * serialised grade log would exceed this many bytes. 4.5 MB leaves ~500 KB
 * headroom within the typical 5 MB origin quota for other poke-memory keys.
 * Only applied on the localStorage FALLBACK path - IndexedDB has no
 * meaningful per-key size limit.
 */
export const LS_QUOTA_BYTES = 4.5 * 1024 * 1024;

/**
 * Minimum entries to keep after a quota trim so the log is never emptied
 * entirely (e.g. if a single serialised entry somehow exceeded the threshold).
 */
const LS_MIN_KEEP_ENTRIES = 100;

function isGrade(v: unknown): v is Grade {
  return v === 1 || v === 2 || v === 4 || v === 5;
}

// Validate a stored entry shape. Legacy entries are allowed to lack
// `occurredAt` and `subjectKey`; the caller (loadGradeLog) backfills occurredAt.
function isStoredEntryShape(v: unknown): v is Omit<GradeLogEntry, "occurredAt"> & {
  occurredAt?: number;
} {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.date === "string" &&
    isGrade(e.grade) &&
    (e.cardType === "name" ||
      e.cardType === "evolution" ||
      e.cardType === "reverse-evolution" ||
      e.cardType === "reverse" ||
      e.cardType === "cry") &&
    (e.occurredAt === undefined || typeof e.occurredAt === "number") &&
    (e.subjectKey === undefined || typeof e.subjectKey === "string") &&
    (e.learningStep === undefined || e.learningStep === null || typeof e.learningStep === "number") &&
    (e.stepStartedAt === undefined || e.stepStartedAt === null || typeof e.stepStartedAt === "number")
  );
}

/**
 * Synthesize a deterministic `occurredAt` for a legacy entry that lacks it.
 * Uses noon UTC on the entry's date as the base, plus a per-day ordinal so
 * multiple legacy entries on the same day don't collide.
 */
function synthesizeOccurredAt(date: string, indexWithinDay: number): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d, 12, 0, 0) + indexWithinDay;
}

function parseEntryArray(items: unknown[]): GradeLog | null {
  if (!items.every(isStoredEntryShape)) return null;

  // Backfill `occurredAt` for legacy entries that lack it. Counts how many
  // legacy entries we've seen on each date so the synthesized timestamps
  // are unique within a day.
  const seenPerDay: Record<string, number> = {};
  return (items as Array<Omit<GradeLogEntry, "occurredAt"> & { occurredAt?: number }>).map(
    (entry) => {
      if (typeof entry.occurredAt === "number") {
        return entry as GradeLogEntry;
      }
      const index = seenPerDay[entry.date] ?? 0;
      seenPerDay[entry.date] = index + 1;
      const backfilled: GradeLogEntry = {
        date: entry.date,
        grade: entry.grade,
        cardType: entry.cardType,
        occurredAt: synthesizeOccurredAt(entry.date, index),
      };
      if (typeof entry.subjectKey === "string") {
        backfilled.subjectKey = entry.subjectKey;
      }
      return backfilled;
    },
  );
}

function parseFallbackRecord(raw: string): GradeLogFallbackRecord | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const entries = parseEntryArray(parsed);
      return entries === null ? null : { entries, tombstones: [], authoritative: false };
    }
    if (typeof parsed === "object" && parsed !== null) {
      const obj = parsed as Record<string, unknown>;
      if (
        obj.v === 2 &&
        Array.isArray(obj.entries) &&
        Array.isArray(obj.tombstones) &&
        obj.tombstones.every((t) => typeof t === "number" && Number.isFinite(t)) &&
        typeof obj.authoritative === "boolean"
      ) {
        const entries = parseEntryArray(obj.entries);
        if (entries === null) return null;
        return {
          entries,
          tombstones: obj.tombstones as number[],
          authoritative: obj.authoritative,
          ...(typeof obj.replacementId === "string" ? { replacementId: obj.replacementId } : {}),
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

function parseGradeLog(raw: string): GradeLog {
  return parseFallbackRecord(raw)?.entries ?? [];
}

// Raw localStorage read used for snapshot comparison before clearing a
// reconciled fallback copy (#2336).
function readRawFallbackLS(): string | null {
  return readLocalStorage<string | null>(STORAGE_KEY, (raw) => raw, null);
}

// Synchronous localStorage fallback read. Returns `null` when absent/unreadable
// so callers can distinguish "no fallback copy" from a persisted empty log.
function readFallbackRecordLS(): GradeLogFallbackRecord | null {
  const raw = readRawFallbackLS();
  return raw === null ? null : parseFallbackRecord(raw);
}

// Synchronous localStorage fallback used when IndexedDB is unavailable.
function loadGradeLogLS(): GradeLog {
  return readFallbackRecordLS()?.entries ?? [];
}

// Removes a reconciled or superseded localStorage fallback copy once IDB
// holds the authoritative log (#2336).
function clearGradeLogLS(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore restricted storage environments.
  }
}

/**
 * Compares the current raw localStorage fallback copy against the snapshot
 * captured before an IDB commit. Clears the fallback copy only when it is
 * unchanged so a concurrent second-tab fallback append between snapshot and
 * commit is never erased (#2336). Returns true when a concurrent localStorage
 * change was detected (so callers invalidate the in-memory read cache).
 */
function finalizeFallbackAfterIdbCommit(lsRawBefore: string | null): boolean {
  const lsRawAfter = readRawFallbackLS();
  if (lsRawAfter !== lsRawBefore) {
    return true;
  }
  if (lsRawBefore !== null) {
    clearGradeLogLS();
  }
  return false;
}

// In-memory grade-log read cache: avoids reading and JSON.parsing the unbounded
// grade log from IndexedDB multiple times per card grade.
//
// Cross-tab safety:
// - IndexedDB writes do NOT emit browser `storage` events. Every write notifies
//   sibling tabs via BroadcastChannel (when available) so their read caches
//   invalidate immediately.
// - Mutations (`appendGradeEntry`, `removeGradeEntry`) NEVER use `cachedGradeLog`
//   as their write base: they serialise within the tab and run a single atomic
//   IDB `readwrite` transaction (read -> mutate -> put), which IndexedDB
//   serialises across all tabs on the origin so concurrent tabs never clobber
//   each other.
const GRADE_LOG_CHANNEL = "poke-memory:grade-log";
let cachedGradeLog: GradeLog | null = null;
let cachedForWindow: unknown = null;
let broadcastChannel: BroadcastChannel | null = null;
let mutationChain: Promise<unknown> = Promise.resolve();

function notifyOtherTabs(): void {
  try {
    broadcastChannel?.postMessage("updated");
  } catch {
    // Ignore closed or unsupported channel errors.
  }
}

function enqueueMutation<T>(fn: () => Promise<T>): Promise<T> {
  const next = mutationChain.then(fn, fn);
  mutationChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function ensureCacheWindow(): void {
  if (typeof window === "undefined") {
    cachedGradeLog = null;
    cachedForWindow = null;
    if (broadcastChannel) {
      try {
        broadcastChannel.close();
      } catch {
        // ignore
      }
      broadcastChannel = null;
    }
    return;
  }
  if (cachedForWindow !== window) {
    cachedGradeLog = null;
    cachedForWindow = window;
    if (broadcastChannel) {
      try {
        broadcastChannel.close();
      } catch {
        // ignore
      }
      broadcastChannel = null;
    }
    if (typeof window.addEventListener === "function") {
      window.addEventListener("storage", (e: StorageEvent) => {
        if (e.key === STORAGE_KEY || e.key === null) {
          cachedGradeLog = null;
        }
      });
    }
    if (typeof BroadcastChannel !== "undefined") {
      try {
        broadcastChannel = new BroadcastChannel(GRADE_LOG_CHANNEL);
        broadcastChannel.onmessage = () => {
          cachedGradeLog = null;
        };
      } catch {
        broadcastChannel = null;
      }
    }
  }
}

type AtomicUpdateResult = {
  current: GradeLog;
  next: GradeLog;
  written: boolean;
};

let replacementSeq = 0;

function nextReplacementId(): string {
  replacementSeq += 1;
  return `${Date.now()}-${replacementSeq}`;
}

/**
 * Runs an atomic read-modify-write against IndexedDB (single `readwrite`
 * transaction on `STORE_KV`, serialised by IDB across all tabs) or falls back
 * to a fresh localStorage read-modify-write when IDB is unavailable.
 * Returns `{ current, next, written }` on success, or `null` if blocked/failed.
 */
async function atomicUpdateGradeLog(
  mutate: (current: GradeLog) => { next: GradeLog; write: boolean },
  meta?: FallbackUpdateMeta,
): Promise<AtomicUpdateResult | null> {
  if (pageIsStale()) return null;

  let idbSnapshot: GradeLog | null = null;
  if (isIdbAvailable(STORAGE_KEY)) {
    try {
      const db = await openAppDb();
      const { current, finalLog, write, lsRawBefore, lsFallback, needsWrite } = await idbUpdateKey(
        db,
        STORAGE_KEY,
        (raw) => {
          const lsRawBefore = readRawFallbackLS();
          const lsFallback = lsRawBefore !== null ? parseFallbackRecord(lsRawBefore) : null;
          idbSnapshot = typeof raw === "string" ? parseGradeLog(raw) : null;
          const current =
            idbSnapshot !== null
              ? reconcileGradeLogStores(idbSnapshot, lsFallback)
              : (lsFallback?.entries ?? []);
          const { next, write } = mutate(current);
          const needsWrite = write || lsFallback !== null;
          const result = {
            current,
            finalLog: write ? next : current,
            write,
            lsRawBefore,
            lsFallback,
            needsWrite,
          };
          return needsWrite
            ? { action: "put", value: JSON.stringify(next), result }
            : { action: "keep", result };
        },
      );
      let latestFinalLog = finalLog;
      let concurrentLsChange = needsWrite
        ? finalizeFallbackAfterIdbCommit(lsRawBefore)
        : readRawFallbackLS() !== lsRawBefore;

      if (concurrentLsChange && needsWrite) {
        // A concurrent tab updated the localStorage fallback while our IDB
        // commit was in flight. Reconcile whenever that fallback is
        // authoritative (leaving it would supersede IDB on reload) OR whenever
        // this commit deleted an entry (`meta.removedOccurredAt`, which an
        // ordinary concurrent fallback may still hold and resurrect on reload)
        // (#2336). Retry reconciling into IDB, and on exhaustion or follow-up
        // IDB failure re-read localStorage fresh to persist a reconciled
        // fallback (or return null if that save also fails).
        const requiresReconcile = (
          record: GradeLogFallbackRecord | null,
        ): record is GradeLogFallbackRecord =>
          record !== null && (record.authoritative || meta?.removedOccurredAt !== undefined);

        let prevFallback = lsFallback;
        let reconciled = false;

        for (let attempt = 0; attempt < 3; attempt++) {
          const lsRawNow = readRawFallbackLS();
          const lsNow = lsRawNow !== null ? parseFallbackRecord(lsRawNow) : null;
          if (!requiresReconcile(lsNow)) {
            reconciled = true;
            break;
          }

          try {
            await idbUpdateKey(db, STORAGE_KEY, (rawNow) => {
              const idbNow = typeof rawNow === "string" ? parseGradeLog(rawNow) : latestFinalLog;
              const nextRecord = reconcileConcurrentFallback({
                committedIdbLog: idbNow,
                appliedBefore: prevFallback,
                concurrentLs: lsNow,
                committedMeta: meta,
              });
              latestFinalLog = nextRecord.entries;
              return {
                action: "put",
                value: JSON.stringify(nextRecord.entries),
                result: undefined,
              };
            });
            concurrentLsChange = finalizeFallbackAfterIdbCommit(lsRawNow);
            prevFallback = lsNow;
            if (!concurrentLsChange) {
              reconciled = true;
              break;
            }
          } catch (reconcileErr) {
            console.warn(
              "[poke-memory] concurrent fallback reconcile failed, updating localStorage:",
              reconcileErr,
            );
            idbTurnOff(STORAGE_KEY);
            break;
          }
        }

        if (!reconciled) {
          const freshLs = readFallbackRecordLS();
          if (requiresReconcile(freshLs)) {
            const freshReconciled = reconcileConcurrentFallback({
              committedIdbLog: latestFinalLog,
              appliedBefore: prevFallback,
              concurrentLs: freshLs,
              committedMeta: meta,
            });
            if (!saveGradeLogLS(freshReconciled)) {
              cachedGradeLog = null;
              return null;
            }
            latestFinalLog = freshReconciled.entries;
            concurrentLsChange = true;
          }
        }
      }

      ensureCacheWindow();
      cachedGradeLog = concurrentLsChange ? null : latestFinalLog.slice();
      if (write) {
        notifyOtherTabs();
      }
      return { current, next: latestFinalLog, written: write };
    } catch (err) {
      console.warn("[poke-memory] atomic grade log IDB mutation failed, falling back:", err);
      idbTurnOff(STORAGE_KEY);
      // Fall through to localStorage fallback below.
    }
  }

  const lsRecord = readFallbackRecordLS();
  const current = resolveFallbackBase({
    idbSnapshot,
    cachedLog: cachedGradeLog,
    lsRecord,
  });
  const { next, write } = mutate(current);
  if (write) {
    const nextRecord = buildNextFallbackRecord(next, lsRecord, meta);
    const ok = saveGradeLogLS(nextRecord);
    if (!ok) return null;
  }
  const finalLog = write ? next : current;
  ensureCacheWindow();
  cachedGradeLog = finalLog.slice();
  if (write) {
    notifyOtherTabs();
  }
  return { current, next: finalLog, written: write };
}

/** Invalidate the in-memory grade-log cache (used by tests or external resets). */
export function invalidateGradeLogCache(): void {
  cachedGradeLog = null;
}

export async function loadGradeLog(): Promise<GradeLog> {
  if (typeof window === "undefined") return [];
  ensureCacheWindow();

  if (cachedGradeLog !== null) {
    return cachedGradeLog.slice();
  }

  if (!isIdbAvailable(STORAGE_KEY)) {
    const loaded = loadGradeLogLS();
    cachedGradeLog = loaded;
    return loaded.slice();
  }

  try {
    const raw = await idbGet(STORAGE_KEY);
    const lsFallback = readFallbackRecordLS();
    if (raw === null) {
      // IDB had nothing - fall back to localStorage as last resort.
      const loaded = lsFallback?.entries ?? [];
      // Only cache when non-empty or once confirmed stored, so an early empty
      // read before an async seed completes does not pin an empty cache.
      if (loaded.length > 0) {
        cachedGradeLog = loaded;
      }
      return loaded.slice();
    }
    const parsed = reconcileGradeLogStores(parseGradeLog(raw), lsFallback);
    cachedGradeLog = parsed;
    return parsed.slice();
  } catch {
    const loaded = loadGradeLogLS();
    return loaded.slice();
  }
}

/**
 * Trim oldest entries from `log` until `JSON.stringify(log)` fits within
 * `quotaBytes`, keeping at least `LS_MIN_KEEP_ENTRIES` entries.
 * Entries are assumed to be sorted oldest-first (appendGradeEntry appends at
 * the tail, so index 0 is the oldest). Exported for unit testing.
 */
export function trimToQuota(log: GradeLog, quotaBytes: number): GradeLog {
  let trimmed = log;
  while (
    trimmed.length > LS_MIN_KEEP_ENTRIES &&
    new Blob([JSON.stringify(trimmed)]).size > quotaBytes
  ) {
    // Drop the oldest 10 % in one step to avoid O(n²) iteration on a large log,
    // but never drop below LS_MIN_KEEP_ENTRIES.
    const maxDrop = trimmed.length - LS_MIN_KEEP_ENTRIES;
    const dropCount = Math.min(maxDrop, Math.max(1, Math.floor(trimmed.length * 0.1)));
    trimmed = trimmed.slice(dropCount);
  }
  return trimmed;
}

// Synchronous localStorage fallback for grade-log writes.
// Applies a quota-aware safety valve before writing to avoid exceeding the
// ~5 MB origin limit. Uses a plain JSON array when there are no tombstones and
// the record is not an authoritative full replacement, or a versioned envelope
// otherwise so deletions and replacements survive reload (#2336).
function saveGradeLogLS(record: GradeLogFallbackRecord): boolean {
  if (typeof window === "undefined") return true;
  if (pageIsStale()) return false;
  try {
    const trimmed = trimToQuota(record.entries, LS_QUOTA_BYTES);
    if (trimmed.length < record.entries.length) {
      console.warn(
        `poke-memory: grade log trimmed ${record.entries.length - trimmed.length} oldest entries to stay within localStorage quota`,
      );
    }
    const payload =
      record.tombstones.length === 0 && !record.authoritative
        ? trimmed
        : {
            v: 2,
            entries: trimmed,
            tombstones: record.tombstones,
            authoritative: record.authoritative,
            ...(record.replacementId !== undefined
              ? { replacementId: record.replacementId }
              : {}),
          };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch (err) {
    if (err instanceof DOMException && err.name === "QuotaExceededError") {
      console.warn("poke-memory: grade log write failed - localStorage quota exceeded");
    } else {
      console.error("poke-memory: grade log write failed", err);
    }
    return false;
  }
}

/**
 * `occurredAt` values of grade-log entries whose cloud push is being HELD
 * because the grade is still undoable (#2052). `AutoSyncOnChange` skips these
 * on `GRADE_LOG_APPENDED_EVENT`; `usePerGradeSync` pushes them at commit time
 * and releases the hold. Module-level (not React state) so the event handler
 * and the hook see the same set without a render round-trip.
 */
const cloudPushHeld = new Set<number>();

/** True while the entry's cloud push is held pending undo expiry (#2052). */
export function isCloudPushHeld(occurredAt: number): boolean {
  return cloudPushHeld.has(occurredAt);
}

/** Releases a cloud-push hold (on commit or discard). Idempotent. */
export function releaseCloudPushHold(occurredAt: number): void {
  cloudPushHeld.delete(occurredAt);
}

export async function appendGradeEntry(
  entry: Omit<GradeLogEntry, "occurredAt">,
  opts?: {
    /**
     * Mark the entry as held BEFORE the append event fires, so the cloud push
     * waits for the undo window to close (#2052). Local persistence and both
     * events (`GRADE_LOG_APPENDED_EVENT`, `GRADE_LOG_CHANGED_EVENT`) are
     * unaffected, so local readers such as the practice sidebar still update.
     */
    holdCloudPush?: boolean;
  },
): Promise<GradeLogEntry | null> {
  if (typeof window === "undefined") return null;
  return enqueueMutation(async () => {
    let heldKey: number | null = null;
    try {
      const stamped: GradeLogEntry = {
        date: entry.date,
        grade: entry.grade,
        cardType: entry.cardType,
        occurredAt: Date.now(),
        ...(typeof entry.subjectKey === "string" ? { subjectKey: entry.subjectKey } : {}),
        ...(entry.locale !== undefined ? { locale: entry.locale } : {}),
        ...(entry.learningStep !== undefined ? { learningStep: entry.learningStep } : {}),
        ...(entry.stepStartedAt !== undefined ? { stepStartedAt: entry.stepStartedAt } : {}),
      };

      const updated = await atomicUpdateGradeLog(
        (existing) => ({
          next: [...existing, stamped],
          write: true,
        }),
        { addedOccurredAt: stamped.occurredAt },
      );
      if (updated === null) return null;

      if (opts?.holdCloudPush) {
        cloudPushHeld.add(stamped.occurredAt);
        heldKey = stamped.occurredAt;
      }
      window.dispatchEvent(
        new CustomEvent(GRADE_LOG_APPENDED_EVENT, { detail: stamped }),
      );
      window.dispatchEvent(new CustomEvent(GRADE_LOG_CHANGED_EVENT));
      return stamped;
    } catch (err) {
      cachedGradeLog = null;
      if (heldKey !== null) cloudPushHeld.delete(heldKey);
      if (err instanceof DOMException && err.name === "QuotaExceededError") {
        console.warn("poke-memory: grade log write failed - localStorage quota exceeded");
      } else {
        console.error("poke-memory: grade log write failed", err);
      }
      return null;
    }
  });
}

/**
 * Remove the entry with the matching `occurredAt` from the persisted
 * grade log, if present. Used by the practice-page Undo affordance to
 * roll back the most recent grade - keyed on `occurredAt` rather than
 * by position so it survives parallel writes from sync.
 */
export async function removeGradeEntry(occurredAt: number): Promise<void> {
  if (typeof window === "undefined") return;
  cloudPushHeld.delete(occurredAt);
  await enqueueMutation(async () => {
    try {
      const updated = await atomicUpdateGradeLog(
        (existing) => ({
          next: existing.filter((e) => e.occurredAt !== occurredAt),
          write: true,
        }),
        { removedOccurredAt: occurredAt },
      );
      if (updated !== null) {
        window.dispatchEvent(new CustomEvent(GRADE_LOG_CHANGED_EVENT));
      }
    } catch (err) {
      cachedGradeLog = null;
      console.error("poke-memory: grade log remove failed", err);
    }
  });
}

export function pruneGradeLog(log: GradeLog, keepDays: number, today: string): GradeLog {
  const [y, m, d] = today.split("-").map(Number);
  const cutoff = new Date(Date.UTC(y, m - 1, d - keepDays));
  const cutoffStr = `${cutoff.getUTCFullYear()}-${String(cutoff.getUTCMonth() + 1).padStart(2, "0")}-${String(cutoff.getUTCDate()).padStart(2, "0")}`;
  return log.filter((e) => e.date >= cutoffStr);
}

export function computeGradeTotals(log: GradeLog): GradeTotals {
  const totals: GradeTotals = { ...EMPTY_TOTALS };
  for (const entry of log) {
    totals[entry.grade]++;
  }
  return totals;
}

/**
 * Reconstruct the ordered grade sequence for a single day from the grade log.
 * The grade log is the durable, append-only record of every grade (local-first
 * for both guest and authenticated users), so it can recover today's sequence
 * even when the best-effort `daily-summary` record is missing - e.g. after a
 * QuotaExceededError on its write, or when the user finished cards in an
 * earlier browsing session.
 *
 * Entries are sorted by `occurredAt` so the sequence reflects grade order
 * regardless of how the log array happens to be laid out after a sync merge.
 * `today` must be the user's-timezone "YYYY-MM-DD" calendar day
 * (`todayString(now, timezone)`), because every writer stamps `date` in that
 * domain (#1853): ReviewSession's handleGrade and KnownPokemonQuiz both stamp
 * the tz-local day, matching the streak and Stats-chart readers. Passing the
 * UTC day here would mismatch entries for any non-UTC user.
 */
export function todayGradeSequence(log: GradeLog, today: string): Grade[] {
  return log
    .filter((entry) => entry.date === today)
    .sort((a, b) => a.occurredAt - b.occurredAt)
    .map((entry) => entry.grade);
}

/**
 * Atomically merges incoming entries (e.g. cloud grade-log rows during
 * `pullAndMerge`) against fresh persisted contents inside the same serialised
 * mutation queue and IDB `readwrite` transaction used by `appendGradeEntry`
 * and `removeGradeEntry`.
 *
 * Never merges against `cachedGradeLog` or replaces the store with a stale
 * pre-transaction snapshot, so an overlapping same-tab or cross-tab append or
 * undo that commits beforehand is always preserved.
 */
export async function mergeGradeLogAtomic(
  merge: (current: GradeLog) => GradeLog,
): Promise<{ localLog: GradeLog; mergedLog: GradeLog; changed: boolean } | null> {
  if (typeof window === "undefined") return null;
  return enqueueMutation(async () => {
    try {
      const result = await atomicUpdateGradeLog((current) => {
        const merged = merge(current);
        const existingKeys = new Set(current.map((e) => e.occurredAt));
        const changed =
          merged.length !== current.length ||
          merged.some((e) => !existingKeys.has(e.occurredAt));
        return { next: merged, write: changed };
      });
      if (result === null) return null;
      if (result.written) {
        window.dispatchEvent(new CustomEvent(GRADE_LOG_CHANGED_EVENT));
      }
      return {
        localLog: result.current,
        mergedLog: result.next,
        changed: result.written,
      };
    } catch (err) {
      cachedGradeLog = null;
      console.error("poke-memory: grade log merge failed", err);
      return null;
    }
  });
}

/** Overwrites the grade log store with the given log. Used for deliberate full replacements (restore/reset/QA seed). */
export async function saveGradeLog(log: GradeLog): Promise<void> {
  if (typeof window === "undefined") return;
  await enqueueMutation(async () => {
    if (pageIsStale()) return;
    const json = JSON.stringify(log);
    const fallbackRecord: GradeLogFallbackRecord = {
      entries: log,
      tombstones: [],
      authoritative: true,
      replacementId: nextReplacementId(),
    };
    try {
      let concurrentLsChange = false;
      if (isIdbAvailable(STORAGE_KEY)) {
        const lsRawBefore = readRawFallbackLS();
        await idbSet(STORAGE_KEY, json);
        // idbSet swallows internal errors and turns IDB off for this key (#2336).
        // Re-check after the await so a silently-failed write falls back to
        // localStorage instead of dropping the log.
        if (isIdbAvailable(STORAGE_KEY)) {
          concurrentLsChange = finalizeFallbackAfterIdbCommit(lsRawBefore);
        } else if (!saveGradeLogLS(fallbackRecord)) {
          cachedGradeLog = null;
          return;
        }
      } else if (!saveGradeLogLS(fallbackRecord)) {
        cachedGradeLog = null;
        return;
      }
      ensureCacheWindow();
      cachedGradeLog = concurrentLsChange ? null : log.slice();
      notifyOtherTabs();
      window.dispatchEvent(new CustomEvent(GRADE_LOG_CHANGED_EVENT));
    } catch (err) {
      cachedGradeLog = null;
      if (err instanceof DOMException && err.name === "QuotaExceededError") {
        console.warn("poke-memory: grade log write failed - localStorage quota exceeded");
      } else {
        console.error("poke-memory: grade log write failed", err);
      }
    }
  });
}
