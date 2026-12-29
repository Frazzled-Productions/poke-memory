import { parseJsonBody } from "@/lib/api/parseJsonBody";
import { sameOrigin } from "@/lib/api/sameOrigin";
/**
 * POST /api/db: the data gateway for the browser's data client (design D5).
 * Validation and execution live in lib/db/gateway.ts (wire format there);
 * this handler adds the request checks:
 *
 *   - same origin only: the Origin header must equal this request's origin
 *     (a cross-site page cannot drive the session cookie here);
 *   - a session (401 otherwise); the user id comes only from the session;
 *   - a body of at most MAX_BODY_BYTES that is JSON;
 *   - no caching of any answer.
 */
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/env";
import { handleGatewayRequest, MAX_BODY_BYTES, type GatewayResponseBody } from "@/lib/db/gateway";
import { requireAuth } from "@/lib/auth/requireAuth";

const NO_STORE = { "Cache-Control": "no-store" };

function answer(body: GatewayResponseBody, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function refused(status: number, code: string, message: string): NextResponse {
  return answer({ data: null, error: { code, message, details: null, hint: null } }, status);
}

export async function POST(request: Request): Promise<NextResponse> {
  if (!sameOrigin(request)) return refused(403, "42501", "cross-origin request refused");

  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return refused(401, "PGRST301", "not signed in");

  const parsed = await parseJsonBody(request, MAX_BODY_BYTES);
  if (parsed instanceof NextResponse) {
    if (parsed.status === 413) return refused(413, "54000", "request body too large");
    return refused(parsed.status, "42601", "expected an application/json object");
  }
  const query = parsed.data;
  const result = await handleGatewayRequest(await getDb(), auth.user.id, query);
  return answer(result.body, result.status);
}
