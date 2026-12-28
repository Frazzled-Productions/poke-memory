import { NextResponse } from "next/server";

function reject(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status });
}

/** Bound actual bytes even when Content-Length is absent or incorrect.
 * Callers validate the fields of the returned JSON object. */
export async function parseJsonBody<T>(
  request: Request,
  maxBytes = 16_384,
): Promise<{ ok: true; data: T } | NextResponse> {
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return reject(415, "unsupported_media_type");
  if (Number(request.headers.get("content-length")) > maxBytes) return reject(413, "too_large");
  const reader = request.body?.getReader();
  if (!reader) return reject(400, "invalid_json");
  try {
    const decoder = new TextDecoder();
    let size = 0;
    let text = "";
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        return reject(413, "too_large");
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    const data = JSON.parse(text + decoder.decode());
    if (!data || typeof data !== "object" || Array.isArray(data)) return reject(400, "invalid_json");
    return { ok: true, data };
  } catch {
    return reject(400, "invalid_json");
  } finally {
    reader.releaseLock();
  }
}

/** Both write paths feed the same subscription table read by the cron. */
export function validPushFields(row: Record<string, unknown>): boolean {
  return typeof row.endpoint === "string" && row.endpoint.length <= 2048 &&
    typeof row.p256dh === "string" && row.p256dh.length <= 256 &&
    typeof row.auth_secret === "string" && row.auth_secret.length <= 128;
}
