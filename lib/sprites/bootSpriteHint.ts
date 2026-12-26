import { KEY_BOOT_SPRITE_HINT } from "@/lib/storage/keys";

/**
 * Strict allowlist pattern for pre-generated practice sprite WebP variants
 * stored as boot preload hints. Matches only static practice/picker variants
 * under `public/sprites/pokemon/webp/`.
 */
export const VALID_BOOT_SPRITE_URL_RE =
  /^\/sprites\/pokemon\/webp\/\d+\/(?:150|320)\.webp$/;

/** At most 4 sprites (a 2x2 SpritePicker reverse card). */
export const MAX_BOOT_SPRITE_HINTS = 4;

/** Hints older than 24 hours are ignored so a stale day's shuffle is not preloaded. */
export const BOOT_SPRITE_HINT_TTL_MS = 24 * 60 * 60 * 1000;

export type BootSpriteHint = {
  urls: string[];
  updatedAt: number;
};

/**
 * Validate and normalise a raw candidate URL list into at most
 * {@link MAX_BOOT_SPRITE_HINTS} deduplicated, allowlisted WebP sprite URLs.
 */
export function sanitizeBootSpriteUrls(urls: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of urls) {
    if (typeof item !== "string") continue;
    if (!VALID_BOOT_SPRITE_URL_RE.test(item)) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= MAX_BOOT_SPRITE_HINTS) break;
  }
  return out;
}

/**
 * Persist the current Practice card's WebP sprite URL(s) so the next load of
 * `/` can emit `<link rel="preload" as="image" fetchpriority="high">` in the
 * inline `<head>` script before JS hydrates.
 */
export function writeBootSpriteHint(
  urls: readonly string[],
  now = Date.now(),
): void {
  if (typeof window === "undefined") return;
  const sanitized = sanitizeBootSpriteUrls(urls);
  try {
    if (sanitized.length === 0) {
      window.localStorage.removeItem(KEY_BOOT_SPRITE_HINT);
      return;
    }
    const payload: BootSpriteHint = { urls: sanitized, updatedAt: now };
    window.localStorage.setItem(KEY_BOOT_SPRITE_HINT, JSON.stringify(payload));
  } catch {
    // Best-effort hint: private browsing or quota exhaustion is non-fatal.
  }
}

/**
 * Read and validate the persisted boot sprite hint. Returns an empty array
 * when absent, malformed, or expired.
 */
export function readBootSpriteHint(now = Date.now()): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY_BOOT_SPRITE_HINT);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<BootSpriteHint> | null;
    if (!parsed || typeof parsed !== "object") return [];
    if (
      typeof parsed.updatedAt !== "number" ||
      !Number.isFinite(parsed.updatedAt) ||
      now - parsed.updatedAt > BOOT_SPRITE_HINT_TTL_MS ||
      parsed.updatedAt > now + 60_000
    ) {
      return [];
    }
    if (!Array.isArray(parsed.urls)) return [];
    return sanitizeBootSpriteUrls(parsed.urls);
  } catch {
    return [];
  }
}
