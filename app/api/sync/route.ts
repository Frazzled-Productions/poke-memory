import { sameOrigin } from "@/lib/api/sameOrigin";
import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/api/parseJsonBody";
import { requireAuth } from "@/lib/auth/requireAuth";
import { getDb } from "@/lib/db/env";
import { toDbError } from "@/lib/db/errors";
import { forUser, type ScopedDb } from "@/lib/db/scope";
import type { CloudRow } from "@/lib/sync/cloud";
import { CARD_REVIEWS_CONFLICT_COLS, isStructuralError } from "@/lib/sync/cloud";
import {
  GRADE_LOG_CONFLICT_COLS,
  isGradeLogEntry,
  toGradeLogDbRow,
} from "@/lib/sync/gradeLog";

type BeaconPayload = {
  /** Whose these are. Absent from older clients. */
  userId?: string;
  /** The service worker sends the stored queue as it is: each row names its owner. */
  cards: (CloudRow & { user_id?: string })[];
  /**
   * Grade-log entries of a just-committed held grade (#2052). Optional and
   * untrusted: validated entry by entry, best-effort.
   */
  gradeLog?: unknown;
};

/** Defensive cap on grade-log entries accepted per request. */
const MAX_GRADE_LOG_ENTRIES = 200;

// Two paths reach this route:
//   1. pagehide handler in useSyncOnUnload - uses sendBeacon, which does not
//      expose the server response code to the sender. The status code is
//      therefore advisory for that path; the client trusts the browser's
//      "queued" boolean and nothing more.
//   2. visibilitychange handler in useSyncOnUnload (post-#581) - uses
//      fetch+keepalive, which *does* observe the response. The client treats
//      a non-2xx as a failure and keeps the unsynced queue intact.
//
// To make path #2 reliable each batch is retried up to BATCH_RETRIES times
// before being declared failed, so a transient database blip does not turn
// into a user-visible "Sync failed" banner. Structural errors (42xxx, 23505,
// 23503) break out of the retry loop immediately and return HTTP 409 (#1358).
//
// The service worker's Background Sync replay (app/sw.ts) posts the same
// { cards } body here, so the request and response shapes must not change.
// Every read and write goes through forUser (lib/db/scope.ts), pinned to the
// session user.
export async function POST(request: Request) {
  const response = await handlePost(request);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

async function handlePost(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  const auth = await requireAuth(request, { withOkField: true });
  if (auth instanceof NextResponse) return auth;

  const parsed = await parseJsonBody<BeaconPayload>(request, 512_000);
  if (parsed instanceof NextResponse) return parsed;
  const payload = parsed.data;

  if (
    !Array.isArray(payload.cards) || payload.cards.length > 500 ||
    payload.cards.some((card) => !card || typeof card !== "object" || Array.isArray(card))
  ) {
    return NextResponse.json({ ok: false, error: "invalid_payload" }, { status: 400 });
  }

  // One tab can still hold the first account's grades after another has signed in
  // as someone else. Refuse them, as the data gateway refuses another user's row.
  if ([payload, ...payload.cards].some((p) => names(p) && names(p) !== auth.user.id)) {
    return NextResponse.json({ ok: false, error: "wrong_user" }, { status: 403 });
  }
  const db = forUser(await getDb(), auth.user.id);

  // Grade-log leg (#2052). The pagehide beacon is the only place a committed
  // held grade's grade_log row can leave the device once the page is going
  // away. Best-effort, like every non-card leg ("cards are the primary
  // contract"): started first so it runs concurrently, but the card leg never
  // waits on it; it is awaited only after the card leg has produced its
  // response (including on every early return, via `finally`). It never
  // rejects and never changes the response status.
  const gradeLogDone = upsertGradeLog(db, payload.gradeLog);
  try {
    return await syncCards(db, payload.cards);
  } finally {
    await gradeLogDone;
  }
}

/** The user a payload or a row says it belongs to, if it says. */
function names(part: { userId?: string; user_id?: string } | null): string | undefined {
  return part?.userId ?? part?.user_id;
}

/** Upserts the beacon's grade-log entries. Best-effort: never throws. */
async function upsertGradeLog(db: ScopedDb, raw: unknown): Promise<void> {
  if (!Array.isArray(raw)) return;
  const entries = raw.filter(isGradeLogEntry).slice(0, MAX_GRADE_LOG_ENTRIES);
  if (entries.length === 0) return;
  try {
    await db.upsert(
      "grade_log",
      entries.map((e) => toGradeLogDbRow(db.userId, e)),
      { onConflict: GRADE_LOG_CONFLICT_COLS, ignoreDuplicates: true },
    );
  } catch (err) {
    const error = toDbError(err);
    console.warn(`[sync/route] grade_log upsert failed (SQLSTATE ${error.code}): ${error.message}`);
  }
}

/** The card_reviews leg: the primary contract, with retries and structural-error handling. */
async function syncCards(db: ScopedDb, rows: CloudRow[]): Promise<NextResponse> {
  if (rows.length === 0) {
    return NextResponse.json({ ok: true });
  }

  // BATCH is sized larger than the 100 reviews/day soft cap as a defensive
  // measure - guards against future limit changes without requiring code updates.
  const BATCH = 200;
  // Bounded retry to absorb transient database failures. A permanent failure
  // (RLS regression, constraint violation) will still bubble up after the
  // attempts are exhausted, but with N=3 a flaky network blip on a single
  // batch is unlikely to surface to the user as a sync failure.
  //
  // Exception: structural errors (42xxx ON CONFLICT mismatch, 23505/23503
  // constraint violations) break out of the retry loop immediately - retrying
  // is pointless because the error always indicates a deploy/schema mismatch.
  // The route returns HTTP 409 for structural errors so the client (the
  // fetch+keepalive path) can distinguish them from transient 502 failures
  // and suppress the retry UI.
  const BATCH_RETRIES = 3;
  const RETRY_DELAY_MS = 100;
  let allOk = true;
  let structuralErrorCode: string | null = null;

  /** Build a single DB row from a CloudRow, ready for upsert. */
  function toDbRow(r: CloudRow) {
    return {
      user_id: db.userId,
      card_type: r.card_type,
      subject_key: r.subject_key,
      // Migration 029 field - coalesce absent key to "en" for pre-migration clients
      // and in-flight beacon queue entries that lack the field.
      locale: r.locale ?? "en",
      stability: r.stability,
      difficulty: r.difficulty,
      elapsed_days: r.elapsed_days,
      scheduled_days: r.scheduled_days,
      reps: r.reps,
      lapses: r.lapses,
      fsrs_state: r.fsrs_state,
      due_date: r.due_date,
      last_review: r.last_review,
      first_seen: r.first_seen,
      // Migration 007 field - coalesce absent key to null for old clients.
      hidden_since: r.hidden_since ?? null,
      // Migration 008 field - omit rather than coalesce to false: a false written
      // over an existing true would trip the one-way trigger (migration 017), and
      // omitting lets the DB column retain its current value on conflict.
      ...(r.seen_in_pasture != null ? { seen_in_pasture: r.seen_in_pasture } : {}),
      // updated_at is intentionally omitted: INSERT uses DEFAULT now(); UPDATE
      // uses the card_reviews_set_updated_at_trigger (migration 043). Sending a
      // server-clock value here (or worse, the client-clock value from the
      // beacon payload) would override the trigger and defeat the lastPullAt
      // clock-skew anchor documented in docs/sync.md (F22 / #1856).
    };
  }

  /** One upsert; null on success, otherwise the error with its Postgres-style code. */
  async function tryUpsert(batch: ReturnType<typeof toDbRow> | ReturnType<typeof toDbRow>[]) {
    try {
      await db.upsert("card_reviews", batch, { onConflict: CARD_REVIEWS_CONFLICT_COLS });
      return null;
    } catch (err) {
      return toDbError(err);
    }
  }

  outerLoop:
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH).map(toDbRow);
    let batchOk = false;
    for (let attempt = 0; attempt < BATCH_RETRIES; attempt++) {
      const error = await tryUpsert(batch);
      if (!error) {
        batchOk = true;
        break;
      }
      // isStructuralError reads only `code`, the same Postgres-style codes DbError carries.
      if (isStructuralError(error as unknown as Parameters<typeof isStructuralError>[0])) {
        // Structural errors are never transient - do not retry. Log for error
        // monitoring and break both loops to return a 409 immediately.
        console.error(
          `[sync/route] structural error on card_reviews upsert (SQLSTATE ${error.code}): ${error.message}`
        );
        structuralErrorCode = error.code;
        allOk = false;
        break outerLoop;
      }
      // 23514 = check_violation from the regression trigger. One stale row
      // in the batch aborts the whole atomic batch, preventing 199 valid rows
      // from landing. Fall back to per-row upserts so a single rejected row
      // cannot poison the batch (F23 / #1856).
      if (error.code === "23514") {
        let batchHadGoodRow = false;
        for (const row of batch) {
          const rowError = await tryUpsert(row);
          if (!rowError) {
            batchHadGoodRow = true;
          } else if (rowError.code !== "23514") {
            // Unexpected error on an individual row - log but continue.
            console.warn(
              `[sync/route] per-row upsert error (SQLSTATE ${rowError.code}): ${rowError.message}`
            );
          }
          // 23514 on an individual row: silently skip (the cloud row is newer).
        }
        // Count the batch as ok when at least one row landed; individual
        // rejections are intentional evictions, not failures.
        if (batchHadGoodRow) batchOk = true;
        break; // per-row fallback is its own retry; exit the attempt loop.
      }
      // Any other error may be transient - fall through to retry.
      if (attempt < BATCH_RETRIES - 1) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      }
    }
    if (!batchOk) allOk = false;
  }

  if (structuralErrorCode !== null) {
    // 409 Conflict: the client should NOT retry - the error means the ON CONFLICT
    // target no longer matches any unique constraint, or a constraint is violated.
    // This is distinguishable from a transient 502 so a future client version
    // can show the structural-error banner without waiting for FAILURE_THRESHOLD
    // retries. sendBeacon callers (pagehide path) cannot observe this code, but
    // the fetch+keepalive path (visibilitychange) can.
    return NextResponse.json(
      { ok: false, error: "structural_error", code: structuralErrorCode },
      { status: 409 }
    );
  }

  if (!allOk) {
    // Use 502 so the fetch+keepalive path (visibilitychange) sees `!res.ok` and
    // surfaces a real sync-failed banner. sendBeacon (pagehide) still cannot
    // observe this - the browser only reports "queued: true" regardless.
    return NextResponse.json({ ok: false, error: "partial_failure" }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
