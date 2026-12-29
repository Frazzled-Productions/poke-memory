import { sameOrigin } from "@/lib/api/sameOrigin";
import { NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { hashIp } from "@/lib/auth/rateLimitIp";
import { parseJsonBody } from "@/lib/api/parseJsonBody";
import { requireAuth } from "@/lib/auth/requireAuth";
import { getEnv } from "@/lib/db/env";
import { checkRateLimit, feedbackMessage, insertFeedback, type FeedbackCategory } from "@/lib/db/system";
import { sendBugReportAlert } from "@/lib/feedback/alerts";

/**
 * POST /api/feedback (#1621)
 *
 * Accepts in-app bug reports and feature requests from both guest and
 * authenticated users. Writes through lib/db/system (a guest row has no user,
 * so it cannot go through forUser).
 *
 * `user_id` is derived from the server-validated session - NEVER from the
 * request body - to prevent callers from spoofing another user's id.
 *
 * A bug report is also emailed to the company mailbox (#1653; Discord until
 * Fraser's ruling of 20 November 2026): the route sends it after responding,
 * through ctx.waitUntil, in place of the Postgres trigger of migration 042
 * (design D3), with lib/feedback/alerts.ts. Outside production nothing is
 * sent; without RESEND_API_KEY it is logged and skipped.
 *
 * Input shape:
 *   { category: 'bug' | 'feature' | 'other', message: string, page?: string, appVersion?: string }
 *
 * Responses:
 *   200 { ok: true } - inserted successfully
 *   400 { ok: false, error } - invalid input
 *   403 / 413 / 415 - refused origin, size or media type
 *   503 - unavailable rate limiter
 *   429 { ok: false, error: 'rate_limited' } - too many requests from this IP
 *   500 { ok: false } - unexpected server error
 */

const VALID_CATEGORIES = new Set(["bug", "feature", "other"]);
const MESSAGE_MAX_LENGTH = 2000;
const FIELD_MAX_LENGTH = 300;

type FeedbackBody = {
  category: unknown;
  message: unknown;
  page?: unknown;
  appVersion?: unknown;
};

/** The session user's id, or null for a guest (or any session error). */
async function sessionUserId(request: Request): Promise<string | null> {
  try {
    const auth = await requireAuth(request);
    return auth instanceof NextResponse ? null : auth.user.id;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  const env = await getEnv();
  // --- Per-IP rate limit (rate_limit_buckets, migrations 041 and 045; F28/F32) ---
  try {
    // Cloudflare sets CF-Connecting-IP; X-Forwarded-For is client-settable there.
    const rawIp = request.headers.get("cf-connecting-ip")?.trim() || "unknown";
    if (!(await checkRateLimit(env.DB, hashIp(rawIp, env.RATE_LIMIT_SALT, env.DEPLOY_ENV), "feedback"))) {
      return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
    }
  } catch {
    console.warn("[feedback] rate-limit check failed");
    return NextResponse.json({ ok: false, error: "unavailable" }, { status: 503 });
  }

  // --- Parse body ---
  const parsed = await parseJsonBody<FeedbackBody>(request, 16_384);
  if (parsed instanceof NextResponse) return parsed;
  const body = parsed.data;

  // --- Validate category ---
  if (typeof body.category !== "string" || !VALID_CATEGORIES.has(body.category)) {
    return NextResponse.json(
      { ok: false, error: "invalid_category" },
      { status: 400 },
    );
  }
  const category = body.category as FeedbackCategory;

  // --- Validate message ---
  if (typeof body.message !== "string" || body.message.trim().length === 0) {
    return NextResponse.json(
      { ok: false, error: "missing_message" },
      { status: 400 },
    );
  }
  // Truncate server-side to guard against oversized payloads.
  const message = body.message.slice(0, MESSAGE_MAX_LENGTH);

  // --- Optional fields - cap length to prevent oversized-payload spam (F28/F32) ---
  const page =
    typeof body.page === "string" && body.page.length > 0
      ? body.page.slice(0, FIELD_MAX_LENGTH)
      : null;
  const appVersion =
    typeof body.appVersion === "string" && body.appVersion.length > 0
      ? body.appVersion.slice(0, FIELD_MAX_LENGTH)
      : null;

  // --- Resolve user_id from server-validated session (never from request body) ---
  const userId = await sessionUserId(request);

  // --- Insert ---
  let inserted: { id: string; created_at: string };
  try {
    inserted = await insertFeedback(env.DB, {
      user_id: userId,
      category,
      message,
      page,
      app_version: appVersion,
    });
  } catch (err) {
    console.error("[feedback] insert error", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }

  // --- Bug-report email, after the response (was the 042 trigger) ---
  if (category === "bug") {
    const notification = sendBugReportAlert(env, (id) => feedbackMessage(env.DB, id), {
      id: inserted.id,
      page,
      app_version: appVersion,
      created_at: inserted.created_at,
      authenticated: userId !== null,
    }).catch((err) => console.error("[feedback] bug-report email threw", err));
    try {
      const { ctx } = await getCloudflareContext({ async: true });
      ctx.waitUntil(notification);
    } catch (err) {
      // No Worker context (should not happen on the Worker): send inline.
      console.warn("[feedback] no ctx.waitUntil; sending the notification inline", err);
      await notification;
    }
  }

  return NextResponse.json({ ok: true });
}
