import type { ReviewableCard, DailyLimits, PerTypeLimits } from "@/lib/review/session";
import { DEFAULT_LIMITS } from "@/lib/review/session";
import { Subject } from "@/lib/cards/subjectKey";
import {
  idbGet,
  idbReconnect,
  idbSet,
  idbTryGet,
  idbTrySet,
  idbTurnOff,
  idbUpdateKey,
  isIdbAvailable,
  openAppDb,
  type IdbTryGetResult,
} from "@/lib/idb/db";
import { KEY_REVIEW_SESSION } from "@/lib/storage/keys";
import { pageIsStale } from "@/lib/sync/deviceOwner";
import { isBaseCardShaped, isNonNullObject } from "@/lib/review/card-shape";
import { readLocalStorage } from "@/lib/storage/readLocalStorage";

export type { DailyLimits };

export type SavedSession = {
  cards: ReviewableCard[];
  limits: DailyLimits;
};

export const STORAGE_KEY = KEY_REVIEW_SESSION;

// Stricter than isMinimalCardShaped in backup/schema.ts:
//   - Validates the reverse-evolution edge shape (preEvoId + postEvoId).
//   - Requires name + spriteUrl on non-evolution cards so the legacy
//     migration path can backfill cardType="name" safely.
//
// Uses isBaseCardShaped from lib/review/card-shape.ts for the shared core,
// then layers the extra checks on top.
//
// Returns boolean (not a type predicate) because the checks here do not cover
// every field required to soundly narrow to ReviewableCard - subjectKey,
// flavorTexts, evolutionChain, pokemonId, and others are absent.  A
// type-predicate return would be a lie the compiler would trust.  The single
// authoritative cast lives in parseSession, at the point where the validated
// + migrated array is first used as ReviewableCard[].
function isReviewCardShaped(value: unknown): boolean {
  if (!isBaseCardShaped(value)) return false;
  // isBaseCardShaped narrows value to Record<string, unknown> and guarantees a
  // valid cardType, state.dueDate, id, and - for evolution cards - a recognised
  // evolution shape.  We only need to add the extra checks below.

  // Evolution cards were fully validated by isBaseCardShaped.
  if (value.cardType === "evolution") return true;

  if (value.cardType === "reverse-evolution") {
    // Edge card derived 1:1 from a forward EvolutionCard (#343). Shares the
    // postEvoId-keyed shape and is refreshed from seed on hydrate - no
    // name/spriteUrl is ever serialised for edge cards.
    return typeof value.preEvoId === "number" && typeof value.postEvoId === "number";
  }

  // Non-evolution cards still need name + spriteUrl present so the legacy
  // migration path can backfill cardType="name" safely.
  if (typeof value.name !== "string") return false;
  if (typeof value.spriteUrl !== "string") return false;
  return true;
}

// True when an evolution card is in either of the legacy per-pre-evo shapes
// retired by #262. Used to drop these from the loaded session on first read
// post-upgrade.
function isLegacyEvolutionCard(value: unknown): boolean {
  if (!isNonNullObject(value)) return false;
  if (value.cardType !== "evolution") return false;
  return typeof value.postEvoId !== "number";
}

function isPerTypeLimitsShaped(value: unknown): boolean {
  if (!isNonNullObject(value)) return false;
  return (
    typeof value.maxNewPerDay === "number" &&
    typeof value.maxReviewsPerDay === "number"
  );
}

function isDailyLimitsShaped(value: unknown): boolean {
  if (!isNonNullObject(value)) return false;
  // Current shape: per-type limits. `reverse` is optional for existing sessions.
  if (isPerTypeLimitsShaped(value.name) && isPerTypeLimitsShaped(value.evolution)) {
    return true;
  }
  // Legacy flat shape: { maxNewPerDay, maxReviewsPerDay }. Accepted for
  // migration; loadSession promotes it into the per-type shape on read.
  return (
    typeof value.maxNewPerDay === "number" &&
    typeof value.maxReviewsPerDay === "number"
  );
}

function migrateDailyLimits(raw: unknown): DailyLimits {
  if (!isNonNullObject(raw)) return DEFAULT_LIMITS;
  if (isPerTypeLimitsShaped(raw.name) && isPerTypeLimitsShaped(raw.evolution)) {
    return {
      name: raw.name as PerTypeLimits,
      evolution: raw.evolution as PerTypeLimits,
      // `reverse` and `cry` are optional in persisted sessions; backfill with defaults.
      reverse: isPerTypeLimitsShaped(raw.reverse)
        ? (raw.reverse as PerTypeLimits)
        : { ...DEFAULT_LIMITS.reverse },
      cry: isPerTypeLimitsShaped(raw.cry)
        ? (raw.cry as PerTypeLimits)
        : { ...DEFAULT_LIMITS.cry },
    };
  }
  // Legacy flat shape - promote to name limits, the rest get defaults.
  if (
    typeof raw.maxNewPerDay === "number" &&
    typeof raw.maxReviewsPerDay === "number"
  ) {
    return {
      name: {
        maxNewPerDay: raw.maxNewPerDay,
        maxReviewsPerDay: raw.maxReviewsPerDay,
      },
      evolution: { ...DEFAULT_LIMITS.evolution },
      reverse: { ...DEFAULT_LIMITS.reverse },
      cry: { ...DEFAULT_LIMITS.cry },
    };
  }
  return DEFAULT_LIMITS;
}

// Backfills missing state fields from localStorage. No-op on already-present
// fields. Migrations applied in order so older sessions pick up every missing
// field regardless of which version they last saved on:
//   1. firstSeen - backfill from lastReview (added before learningStep)
//   2. learningStep - backfill to null (not in a step)
//   3. stepStartedAt - concrete timestamp for in-learning cards, null for graduated cards
//   4. SM-2 → FSRS - if `stability` is missing, derive FSRS fields from the
//      old SM-2 fields (repetitions / interval / easeFactor) and remove them.
//      Mirrors the formula in #263.
export function migrateReviewState(state: unknown): void {
  if (typeof state !== "object" || state === null) return;
  const s = state as Record<string, unknown>;
  if (s.firstSeen === undefined) {
    s.firstSeen = typeof s.lastReview === "string" ? s.lastReview : null;
  }
  if (s.learningStep === undefined) {
    s.learningStep = null;
  }
  if (s.stepStartedAt === undefined) {
    // Cards in a learning step get a concrete start time so the mount-time queue
    // builder can compute a real countdown; graduated cards keep null.
    s.stepStartedAt = s.learningStep !== null ? Date.now() : null;
  }
  if (s.hiddenSince === undefined) {
    // Backfill for sessions saved before #333. Null means "currently eligible
    // under the filter" - the reconciliation step on next load will set it
    // forward when applicable.
    s.hiddenSince = null;
  }
  if (typeof s.seenInPasture !== "boolean") {
    // Backfill for sessions saved before #350. Existing mastered cards have
    // not yet been acknowledged in the pasture - default to false so they
    // appear as "new arrivals" the first time the pasture page is visited.
    s.seenInPasture = false;
  }
  if (s.stability === undefined) {
    const repetitions = typeof s.repetitions === "number" ? s.repetitions : 0;
    const interval = typeof s.interval === "number" ? s.interval : 0;
    const easeFactor = typeof s.easeFactor === "number" ? s.easeFactor : 2.5;
    const lastReview = typeof s.lastReview === "string" ? s.lastReview : null;
    const isGraduated = repetitions > 0 || lastReview !== null;
    if (isGraduated) {
      s.stability = Math.max(1, interval);
      // Invert SM-2 ease (1.3..2.5) onto FSRS difficulty (10..1). Lower ease
      // means harder; FSRS difficulty 10 is hardest.
      const raw = 10 - (9 * (easeFactor - 1.3)) / 1.2;
      s.difficulty = Math.min(10, Math.max(1, raw));
      s.elapsedDays = 0;
      s.scheduledDays = interval;
      s.reps = repetitions;
      s.lapses = 0;
      s.fsrsState = "review";
    } else {
      s.stability = 0;
      s.difficulty = 0;
      s.elapsedDays = 0;
      s.scheduledDays = 0;
      s.reps = 0;
      s.lapses = 0;
      s.fsrsState = "new";
    }
    delete s.repetitions;
    delete s.interval;
    delete s.easeFactor;
  }
}

// Backfills cardType on legacy name cards, backfills subjectKey for all card
// types that lack it, and migrates state fields. Exported so unit tests can
// exercise the legacy-shape migration without needing a localStorage harness.
//
// Legacy evolution cards (#262 retired the per-pre-evo shape): no migration
// is attempted here - they're filtered out at session-load time by
// isLegacyEvolutionCard() because there's no 1:N mapping to the new edge
// cards. This function is a no-op for them.
export function migrateReviewCard(card: unknown): void {
  if (typeof card !== "object" || card === null) return;
  const c = card as Record<string, unknown>;
  if (c.cardType === undefined) {
    c.cardType = "name";
  }
  // Backfill locale for cards saved before #1259 - all pre-existing cards are
  // English-language cards, so "en" is the correct default.
  if (c.locale === undefined) {
    c.locale = "en";
  }
  // Backfill subjectKey for cards saved before migration 010. This runs once
  // per device on the first loadSession after deploy; subsequent saves will
  // include the field.
  if (c.subjectKey === undefined) {
    const cardType = c.cardType as string;
    if (cardType === "name") {
      if (typeof c.id === "number" && c.id > 0) {
        try { c.subjectKey = Subject.forSpecies(c.id); } catch { /* leave undefined */ }
      }
    } else if (cardType === "reverse") {
      // reverse card: pokemonId is the species id
      const pokemonId = typeof c.pokemonId === "number" ? c.pokemonId : null;
      if (pokemonId !== null && pokemonId > 0) {
        try { c.subjectKey = Subject.forSpecies(pokemonId); } catch { /* leave undefined */ }
      }
    } else if (cardType === "cry") {
      const pokemonId = typeof c.pokemonId === "number" ? c.pokemonId : null;
      if (pokemonId !== null && pokemonId > 0) {
        try { c.subjectKey = Subject.forSpecies(pokemonId); } catch { /* leave undefined */ }
      }
    } else if (cardType === "evolution" || cardType === "reverse-evolution") {
      // Edge cards: derive from preEvoId/postEvoId when present.
      const preEvoId = typeof c.preEvoId === "number" ? c.preEvoId : null;
      const postEvoId = typeof c.postEvoId === "number" ? c.postEvoId : null;
      if (preEvoId !== null && postEvoId !== null) {
        try { c.subjectKey = Subject.forEdge(preEvoId, postEvoId); } catch { /* leave undefined */ }
      }
    }
  }
  migrateReviewState(c.state);
}

function parseSession(raw: string): SavedSession | null {
  try {
    const parsed: unknown = JSON.parse(raw);

    if (Array.isArray(parsed)) {
      if (!parsed.every(isReviewCardShaped)) {
        return null;
      }
      for (const card of parsed) {
        migrateReviewCard(card);
      }
      // isReviewCardShaped validates the shape but returns boolean (not a type
      // predicate) because it cannot soundly check every ReviewableCard field.
      // The every() guard above confirmed all elements pass validation, and
      // migrateReviewCard has backfilled any missing state fields, so a single
      // localised cast here is the honest narrowing point.
      const validated = parsed as ReviewableCard[];
      // isLegacyEvolutionCard identifies legacy cards to drop; it is not a type
      // predicate, so we use a plain boolean filter - no inline type assertion needed.
      const filtered = validated.filter((c) => !isLegacyEvolutionCard(c));
      return {
        cards: filtered,
        limits: DEFAULT_LIMITS,
      };
    }

    if (typeof parsed === "object" && parsed !== null) {
      const obj = parsed as Record<string, unknown>;
      if (
        Array.isArray(obj.cards) &&
        isDailyLimitsShaped(obj.limits)
      ) {
        if (!obj.cards.every(isReviewCardShaped)) {
          return null;
        }
        for (const card of obj.cards) {
          migrateReviewCard(card);
        }
        // Same rationale as the array branch above: every() + migrate guarantees
        // the shape; a single cast is the honest narrowing point.
        const validated = obj.cards as ReviewableCard[];
        const filtered = validated.filter((c) => !isLegacyEvolutionCard(c));
        return {
          cards: filtered,
          limits: migrateDailyLimits(obj.limits),
        };
      }
    }

    return null;
  } catch {
    return null;
  }
}

// Synchronous localStorage fallback used when IndexedDB is unavailable.
function loadSessionLS(): SavedSession | null {
  return readLocalStorage(STORAGE_KEY, parseSession, null);
}

export async function loadSession(): Promise<SavedSession | null> {
  if (typeof window === "undefined") return null;

  // E2E test hook: seedIdb (e2e/helpers/seedIdb.ts) sets __seedIdbReady before
  // page.goto. Awaiting it here ensures the seed transaction has committed
  // before we open our own IDB read, eliminating a race where the app's
  // load-effect idbGet resolves before the seed tx.oncomplete fires. This
  // promise is never set in production so the await is a no-op there.
  if (window.__seedIdbReady) {
    await window.__seedIdbReady;
  }

  if (!isIdbAvailable(STORAGE_KEY)) {
    return loadSessionLS();
  }

  try {
    const raw = await idbGet(STORAGE_KEY);
    if (raw === null) {
      // IDB had nothing - check localStorage as a last resort (covers the
      // window between migration running and a fresh install).
      return loadSessionLS();
    }
    return parseSession(raw);
  } catch {
    return loadSessionLS();
  }
}

/** True when `held` has every reviewed card of `stored`, at least as far on. */
function covers(held: SavedSession | null, stored: SavedSession): boolean {
  const key = (c: ReviewableCard) => `${c.cardType}:${c.subjectKey ?? c.id}:${c.locale ?? "en"}`;
  const heldByKey = new Map(held?.cards.map((c) => [key(c), c.state]));
  return stored.cards.every((card) => {
    const { firstSeen, lastReview, reps, lapses } = card.state;
    if (firstSeen === null && lastReview === null && reps === 0 && lapses === 0) return true;
    const mine = heldByKey.get(key(card));
    return (
      mine !== undefined &&
      (firstSeen === null || mine.firstSeen !== null) &&
      (mine.lastReview ?? "") >= (lastReview ?? "") &&
      mine.reps >= reps &&
      mine.lapses >= lapses
    );
  });
}

export type ExportSessionReadInput = {
  idb: IdbTryGetResult;
  hasIndexedDB: boolean;
  idbWasAvailable: boolean;
  ls: { ok: true; raw: string | null } | { ok: false };
};

export type ExportSessionReadResult =
  | { ok: true; session: SavedSession | null }
  | {
      ok: false;
      reason: "idb-failed" | "idb-unavailable" | "ls-failed" | "corrupt" | "diverged";
    };

function parseLsForExport(
  ls: { ok: true; raw: string | null } | { ok: false },
): ExportSessionReadResult {
  if (!ls.ok) return { ok: false, reason: "ls-failed" };
  if (ls.raw === null) return { ok: true, session: null };
  const parsed = parseSession(ls.raw);
  if (parsed === null) return { ok: false, reason: "corrupt" };
  return { ok: true, session: parsed };
}

/**
 * Pure decision core for backup export session reads (#2474).
 *
 * Guarantees that a failed, unavailable, corrupt, or split-brain store read
 * never silently collapses to an empty or partial backup:
 *   - Persistent IndexedDB read failure (`failed`) fails closed.
 *   - Present non-string IndexedDB record (`corrupt`) fails closed instead of
 *     being mistaken for a missing record.
 *   - IndexedDB open failure (`unavailable`) fails closed whenever the browser
 *     supports IndexedDB (matching `archiveUserData`), and falls back to
 *     localStorage only when IndexedDB does not exist at all.
 *   - A non-null stored record that fails `parseSession` fails closed.
 *   - Whenever IndexedDB returns `ok` (even when IndexedDB is currently
 *     enabled after a reload), compares both IndexedDB and localStorage so a
 *     fallback copy written during an earlier failure (#2236) is never dropped:
 *     exports whichever side covers every reviewed card of the other, favouring
 *     the active store (`stored` when `idbWasAvailable`, `fallback` otherwise)
 *     on mutual card coverage so authoritative limits are preserved, or fails
 *     closed if they diverged.
 */
export function resolveSessionForExport(
  input: ExportSessionReadInput,
): ExportSessionReadResult {
  const { idb } = input;
  if (idb.status === "failed") {
    return { ok: false, reason: "idb-failed" };
  }

  if (idb.status === "corrupt") {
    return { ok: false, reason: "corrupt" };
  }

  if (idb.status !== "ok") {
    if (input.hasIndexedDB) {
      return { ok: false, reason: "idb-unavailable" };
    }
    return parseLsForExport(input.ls);
  }

  let stored: SavedSession | null = null;
  if (idb.value !== null) {
    stored = parseSession(idb.value);
    if (stored === null) {
      return { ok: false, reason: "corrupt" };
    }
  }

  const lsParsed = parseLsForExport(input.ls);
  if (!lsParsed.ok) {
    return lsParsed;
  }
  const fallback = lsParsed.session;

  if (stored === null) {
    return { ok: true, session: fallback };
  }
  if (fallback === null) {
    return { ok: true, session: stored };
  }
  if (input.idbWasAvailable) {
    if (covers(stored, fallback)) return { ok: true, session: stored };
    if (covers(fallback, stored)) return { ok: true, session: fallback };
  } else {
    if (covers(fallback, stored)) return { ok: true, session: fallback };
    if (covers(stored, fallback)) return { ok: true, session: stored };
  }
  return { ok: false, reason: "diverged" };
}

function readSessionLSRaw(): { ok: true; raw: string | null } | { ok: false } {
  try {
    return { ok: true, raw: window.localStorage.getItem(STORAGE_KEY) };
  } catch {
    return { ok: false };
  }
}

/**
 * Strict, read-only session loader for backup export (#2474).
 * Retries once via `idbTryGet`, never disables or reconnects IndexedDB on the
 * open page, compares both IndexedDB and localStorage whenever IndexedDB
 * succeeds, and fails closed instead of returning an empty session on error.
 */
export async function readSessionForExport(): Promise<ExportSessionReadResult> {
  if (typeof window === "undefined") return { ok: true, session: null };
  if (window.__seedIdbReady) await window.__seedIdbReady;
  const idbWasAvailable = isIdbAvailable(STORAGE_KEY);
  const idb = await idbTryGet(STORAGE_KEY);
  const needsLs =
    (idb.status === "unavailable" && typeof indexedDB === "undefined") ||
    idb.status === "ok";
  const ls = needsLs ? readSessionLSRaw() : { ok: true as const, raw: null };
  return resolveSessionForExport({
    idb,
    hasIndexedDB: typeof indexedDB !== "undefined",
    idbWasAvailable,
    ls,
  });
}

/**
 * What this page can say about the stored session:
 *   - "seen": `session` is all there is to know, null included;
 *   - "unseen": IndexedDB holds reviewed cards that the page, which has fallen back
 *     to localStorage, does not have;
 *   - "unreadable": the record fails however often it is read. The page uses
 *     localStorage from then on, and must leave the record alone: it may hold
 *     progress, and may be readable on a later load.
 */
async function lookAtSession(): Promise<
  { kind: "seen" | "unreadable"; session: SavedSession | null } | { kind: "unseen" }
> {
  const read = await idbTryGet(STORAGE_KEY);
  if (read.status === "failed") {
    idbTurnOff(STORAGE_KEY);
    return { kind: "unreadable", session: loadSessionLS() };
  }
  const stored = read.status === "ok" && read.value !== null ? parseSession(read.value) : null;
  if (isIdbAvailable(STORAGE_KEY) && read.status === "ok" && read.value !== null) {
    return { kind: "seen", session: stored };
  }
  const fallback = loadSessionLS();
  if (stored !== null && !covers(fallback, stored)) return { kind: "unseen" };
  return { kind: "seen", session: fallback ?? stored };
}

/**
 * Loads the session for a caller that acts on there being none, such as "this is
 * a new device". `loadSession` answers null both when nothing is stored and when
 * one read failed; this tries again, and looks behind a fallback.
 *
 * `ok: false` means IndexedDB holds reviewed cards this page has not seen. Change
 * nothing then. A record that cannot be read at all does not stop the caller: it
 * gets the localStorage copy, and every save on this page goes there too.
 */
export async function readSession(): Promise<
  { ok: true; session: SavedSession | null } | { ok: false }
> {
  if (typeof window === "undefined") return { ok: true, session: null };
  if (window.__seedIdbReady) await window.__seedIdbReady;
  const found = await lookAtSession();
  return found.kind === "unseen" ? { ok: false } : { ok: true, session: found.session };
}

// Strips large seed-derived arrays from name and reverse cards before
// serialization. hydrateSession re-injects them from the seed on every mount,
// so persisting them wastes quota and can fill localStorage on mobile.
function serializeCard(card: ReviewableCard): unknown {
  if (card.cardType === "name" || card.cardType === "reverse") {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { flavorTexts: _ft, evolutionChain: _ec, ...rest } = card as Record<string, unknown>;
    return rest;
  }
  return card;
}

export type SaveResult = { ok: true } | { ok: false; reason: "quota" | "unknown" };

export type MergeSessionResult =
  | { ok: true; before: SavedSession | null; after: SavedSession }
  | { ok: false; reason: "quota" | "unseen" | "unknown" };

// Serialise all in-tab session writes and atomic merges so an overlapping
// saveSession (e.g. a grade saved while pullAndMerge finishes) can never
// interleave with a read-modify-write merge (#2481). Cross-tab serialisation
// is enforced by IndexedDB's single readwrite transaction on STORE_KV.
let sessionMutationChain: Promise<unknown> = Promise.resolve();

function enqueueSessionMutation<T>(fn: () => Promise<T>): Promise<T> {
  const next = sessionMutationChain.then(fn, fn);
  sessionMutationChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

// Synchronous localStorage fallback used when IndexedDB is unavailable.
function saveSessionLS(session: SavedSession): SaveResult {
  if (typeof window === "undefined") return { ok: true };
  const payload = { cards: session.cards.map(serializeCard), limits: session.limits };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    if (
      err instanceof DOMException &&
      (err.name === "QuotaExceededError" || err.code === 22)
    ) {
      console.warn("[poke-memory] saveSession: localStorage quota exceeded", err);
      return { ok: false, reason: "quota" };
    }
    console.warn("[poke-memory] saveSession: localStorage write failed", err);
    return { ok: false, reason: "unknown" };
  }
  return { ok: true };
}

export type SessionChangedDetail = {
  session?: SavedSession;
  epoch?: number;
};

/**
 * CustomEvent name dispatched on `window` whenever the review session is
 * written to IndexedDB (or localStorage). Same-tab writers (`saveSession`,
 * `replaceSession`) attach `{ session, epoch }` in `event.detail` so badge
 * hooks can update without re-reading and re-parsing the full IndexedDB blob
 * on every card grade.
 */
export const SESSION_CHANGED_EVENT = "poke-memory:session-changed";

// ─── Global write-epoch ───────────────────────────────────────────────────────
//
// Every IDB (or localStorage) session write bumps a monotonically increasing
// counter on `window`. Components that subscribe to SESSION_CHANGED_EVENT can
// capture this counter at mount time and then check in a `requestAnimationFrame`
// whether the counter advanced before their listener attached - catching the
// race where the write (and event dispatch) happened before the React tree
// hydrated and the listener was registered.
//
// The counter is also bumped by the E2E seed helper (`e2e/helpers/seedIdb.ts`)
// so tests behave identically to production writes.
declare global {
  interface Window {
    __pokeMemorySessionWriteEpoch?: number;
    // Set by the E2E seed helper (e2e/helpers/seedIdb.ts) before page.goto.
    // Resolves when the IDB seed transaction commits. loadSession awaits this
    // when present so the app never reads IDB before the test seed is durable.
    // Never set in production - the guard is a no-op outside the test harness.
    __seedIdbReady?: Promise<void>;
  }
}

/**
 * Dispatches a synthetic StorageEvent against the session-storage key. Used by
 * `saveSession` to wake same-tab `useLocalStorageKey` subscribers, and by
 * `pullAndMerge` (auxiliary table merges) to surface non-session writes
 * through the same notification channel without an extra subscription.
 */
export function bumpSessionStorageKey(): void {
  dispatchStorageEvent();
}

function dispatchStorageEvent(session?: SavedSession): void {
  // Bump the write epoch so components can detect missed events at mount time
  // and deduplicate same-tab StorageEvent + SESSION_CHANGED_EVENT pairs.
  const epoch = (window.__pokeMemorySessionWriteEpoch ?? 0) + 1;
  window.__pokeMemorySessionWriteEpoch = epoch;
  // Same-tab subscribers (useLocalStorageKey) require a synthetic StorageEvent
  // to re-render. The browser only fires the native event in *other* tabs.
  // Even though data now lives in IndexedDB rather than localStorage, browsers
  // don't validate storageArea when you construct a StorageEvent yourself, so
  // the dispatch still reaches all window.addEventListener("storage", …) handlers
  // on the same tab. Centralising the dispatch here means every writer satisfies
  // the invariant without remembering it explicitly.
  try {
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: STORAGE_KEY,
        storageArea: window.localStorage,
        newValue: null,
      }),
    );
  } catch {
    // Older browsers / non-standard envs without a StorageEvent constructor.
  }
  // Also dispatch a CustomEvent carrying the already-in-memory session and
  // epoch so same-tab listeners (badges, WebKit) can react without re-reading
  // and re-parsing IndexedDB.
  try {
    const detail: SessionChangedDetail = session ? { session, epoch } : { epoch };
    window.dispatchEvent(new CustomEvent<SessionChangedDetail>(SESSION_CHANGED_EVENT, { detail }));
  } catch {
    // Non-standard envs.
  }
}

function serializeSession(session: SavedSession): string {
  return JSON.stringify({ cards: session.cards.map(serializeCard), limits: session.limits });
}

function saveSessionToLocalStorage(session: SavedSession): SaveResult {
  const result = saveSessionLS(session);
  if (result.ok) {
    dispatchStorageEvent(session);
  }
  return result;
}

async function mergeSessionFallbackLS(
  merge: (current: SavedSession | null) => SavedSession,
): Promise<MergeSessionResult> {
  const found = await lookAtSession();
  if (found.kind === "unseen") return { ok: false, reason: "unseen" };
  if (pageIsStale()) return { ok: false, reason: "unknown" };
  const before = found.session;
  const after = merge(before);
  const saved = saveSessionToLocalStorage(after);
  return saved.ok ? { ok: true, before, after } : saved;
}

function runSessionWrite(write: () => Promise<SaveResult>): Promise<SaveResult> {
  if (typeof window === "undefined") return Promise.resolve({ ok: true });
  return enqueueSessionMutation(async () => {
    // The device is another account's by now: these cards must not become theirs.
    if (pageIsStale()) return { ok: false, reason: "unknown" };
    return write();
  });
}

export async function saveSession(session: SavedSession): Promise<SaveResult> {
  return runSessionWrite(async () => {
    if (!isIdbAvailable(STORAGE_KEY)) {
      return saveSessionToLocalStorage(session);
    }

    await idbSet(STORAGE_KEY, serializeSession(session));

    // idbSet swallows internal errors without throwing - it just flips
    // idbAvailable to false. Check after the await so a silently-failed write
    // falls back to localStorage instead of returning a false-positive ok.
    if (!isIdbAvailable(STORAGE_KEY)) {
      return saveSessionToLocalStorage(session);
    }

    dispatchStorageEvent(session);
    return { ok: true };
  });
}

/**
 * Atomically reads the latest persisted session, computes the merged session
 * synchronously via `merge`, and writes it back inside a single IndexedDB
 * `readwrite` transaction (serialised across tabs by IDB and within this tab
 * by `enqueueSessionMutation`).
 *
 * Used by `pullAndMerge` (#2481) so a local grade saved while the pull was in
 * flight or right at the commit boundary is never overwritten by a stale
 * pre-pull snapshot.
 *
 * Respects the same safety guards as `readSession` and `saveSession`:
 *   - Returns `{ ok: false, reason: "unknown" }` when `pageIsStale()` is true.
 *   - When IDB is already disabled for `STORAGE_KEY` (or the browser has no
 *     IndexedDB), checks `lookAtSession()`: refuses with `{ ok: false, reason: "unseen" }`
 *     if IDB holds reviewed cards not covered by localStorage, and leaves an
 *     unreadable IDB record untouched while merging against localStorage.
 *   - If the `merge` callback throws, aborts the transaction and rethrows the
 *     error without retrying on different data, disabling IDB, or writing
 *     localStorage.
 *   - If opening, reading, or committing the IDB transaction fails on an
 *     IndexedDB-capable browser, aborts and returns `{ ok: false, reason: "unknown" }`
 *     without disabling IDB, writing stale localStorage, or advancing cursors.
 */
export async function mergeSessionAtomic(
  merge: (current: SavedSession | null) => SavedSession,
): Promise<MergeSessionResult> {
  if (typeof window === "undefined") {
    const after = merge(null);
    return { ok: true, before: null, after };
  }
  if (window.__seedIdbReady) {
    await window.__seedIdbReady;
  }

  return enqueueSessionMutation(async () => {
    if (pageIsStale()) return { ok: false, reason: "unknown" };
    if (!isIdbAvailable(STORAGE_KEY) || typeof indexedDB === "undefined") {
      return mergeSessionFallbackLS(merge);
    }

    let mergeThrew = false;
    let mergeError: unknown;
    try {
      const db = await openAppDb();
      const outcome = await idbUpdateKey<MergeSessionResult>(db, STORAGE_KEY, (raw) => {
        const before = typeof raw === "string" ? parseSession(raw) : loadSessionLS();
        let after: SavedSession;
        try {
          after = merge(before);
        } catch (err) {
          mergeThrew = true;
          mergeError = err;
          throw err;
        }
        if (pageIsStale()) {
          return { action: "abort", result: { ok: false, reason: "unknown" } };
        }
        return {
          action: "put",
          value: serializeSession(after),
          result: { ok: true, before, after },
        };
      });
      if (outcome.ok) dispatchStorageEvent(outcome.after);
      return outcome;
    } catch (err) {
      if (mergeThrew) throw mergeError;
      console.warn("[poke-memory] mergeSessionAtomic IDB path failed, aborting merge:", err);
      return { ok: false, reason: "unknown" };
    }
  });
}

/**
 * Saves a session that replaces this device's whole copy, or changes nothing.
 *
 * `saveSession` answers a failed IndexedDB write by saving to localStorage, which
 * suits a grade but not a replacement: the next page load reads the old IndexedDB
 * copy again (#2236), and until then the open page reads localStorage only. Here
 * localStorage is used only on a device where IndexedDB cannot be opened at all.
 *
 * If the page has fallen back and IndexedDB holds reviewed cards it never saw, that
 * is a failure too: nothing is written, and IndexedDB goes back on so a second try
 * sees them. If the record cannot be read at all, the save goes to localStorage and
 * the record is left as it is.
 */
export async function replaceSession(session: SavedSession): Promise<SaveResult> {
  return runSessionWrite(async () => {
    if (!isIdbAvailable(STORAGE_KEY)) {
      const found = await lookAtSession();
      if (found.kind === "unseen") {
        idbReconnect(STORAGE_KEY);
        return { ok: false, reason: "unknown" };
      }
      if (found.kind === "unreadable") {
        return saveSessionToLocalStorage(session);
      }
    }
    const written = await idbTrySet(STORAGE_KEY, serializeSession(session));
    if (written === "failed") return { ok: false, reason: "unknown" };
    if (written === "ok") {
      dispatchStorageEvent(session);
      return { ok: true };
    }
    return saveSessionToLocalStorage(session);
  });
}
