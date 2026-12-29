import { resolveResponsiveSpriteWidth } from "@/lib/sprites/imageLoaderHelpers";
import { PRACTICE_SPRITE_SIZE } from "@/lib/sprites/sizes";
import { spriteVariantUrl } from "@/lib/sprites/url";

/**
 * Default safety-valve timeout for sprite decode. If any sprite is slow
 * (e.g. a cold CDN edge), we let the caller proceed anyway so the UI is never
 * stuck. Sprites are self-hosted static assets, so in practice decode
 * completes well under 100 ms after the first visit.
 */
export const DECODE_TIMEOUT_MS = 500;

/**
 * Tighter ceiling used on the grade critical path (#1191). The swap should
 * be bounded even on a cold sprite - 150 ms is enough to eliminate visible
 * pop-in on already-warmed assets while not noticeably delaying the swap.
 */
export const DECODE_GRADE_TIMEOUT_MS = 150;

const RAW_SPRITE_PATH_RE = /^\/sprites\/pokemon\/(\d+)\.png$/;

/**
 * Resolve a raw Pokémon sprite path (`/sprites/pokemon/<id>.png`) to the exact
 * pre-generated WebP variant URL (`/sprites/pokemon/webp/<id>/<width>.webp`)
 * that `next/image` and `SpritePreloader` actually fetch through the custom
 * image loader.
 *
 * Already-resolved WebP paths and non-sprite URLs pass through unchanged.
 */
export function resolveSpriteDecodeUrl(
  url: string,
  width: number = PRACTICE_SPRITE_SIZE,
  dpr?: number,
): string {
  const match = url.match(RAW_SPRITE_PATH_RE);
  if (!match) return url;
  const id = Number.parseInt(match[1]!, 10);
  if (!Number.isFinite(id)) return url;
  return spriteVariantUrl(id, resolveResponsiveSpriteWidth(width, dpr));
}

// Bounded set of resolved URLs already proactively decoded in this tab so
// repeated renders of `SpritePreloader` do not re-create Image instances.
const MAX_WARMED_DECODE_URLS = 64;
const warmedDecodeUrls = new Set<string>();

/**
 * Proactively warm GPU image decode for upcoming sprites in the background
 * without blocking any user interaction. Each `{ src, width }` is mapped to the
 * exact WebP variant URL rendered by `next/image` and decoded at most once
 * while retained in the bounded cache.
 */
export function warmDecodeSprites(
  entries: readonly { src: string; width: number }[],
): void {
  if (typeof window === "undefined" || typeof window.Image !== "function") {
    return;
  }
  for (const { src, width } of entries) {
    if (!src) continue;
    const resolved = resolveSpriteDecodeUrl(src, width);
    if (warmedDecodeUrls.has(resolved)) continue;
    if (warmedDecodeUrls.size >= MAX_WARMED_DECODE_URLS) {
      const oldest = warmedDecodeUrls.values().next().value;
      if (oldest !== undefined) warmedDecodeUrls.delete(oldest);
    }
    warmedDecodeUrls.add(resolved);
    const img = new window.Image();
    img.decoding = "async";
    img.src = resolved;
    if (typeof img.decode === "function") {
      void img.decode().catch(() => {
        // Remove on failure so a later retry (e.g. after reconnect) can warm it.
        warmedDecodeUrls.delete(resolved);
      });
    }
  }
}

/** @internal - test use only. Clears the proactive lookahead decode cache. */
export function _resetWarmDecodeCache(): void {
  warmedDecodeUrls.clear();
}

/**
 * Decode a list of sprite URLs via `HTMLImageElement.decode()` so the browser
 * fully fetches and decodes each image before the caller swaps visible state.
 *
 * Raw `/sprites/pokemon/<id>.png` inputs are mapped to the exact pre-generated
 * WebP variant via {@link resolveSpriteDecodeUrl} so decode warms the same
 * cache entry that `next/image` and `SpritePreloader` render rather than
 * fetching an uncached raw PNG.
 *
 * A combined `Promise.race` with a timeout acts as a safety valve: if any
 * image is unexpectedly slow the UI advances anyway rather than blocking
 * indefinitely.
 *
 * @param urls - Sprite URLs to decode. Empty arrays resolve immediately.
 * @param timeoutMs - Safety-valve ceiling in milliseconds. Defaults to
 *   {@link DECODE_TIMEOUT_MS} (500 ms). Pass {@link DECODE_GRADE_TIMEOUT_MS}
 *   (150 ms) on the grade critical path where speed is the priority.
 * @param onSlowLoad - Optional callback invoked when the timeout wins the race,
 *   indicating a slow sprite load. Used by the grade critical path in
 *   `ReviewSession` to increment `slowSpriteLoadCount` for the offline-download
 *   nudge (#1538). Not called when `urls` is empty (no decode attempted).
 * @param width - Render width in CSS px used to resolve raw sprite paths to
 *   the matching WebP variant. Defaults to {@link PRACTICE_SPRITE_SIZE} (320).
 */
export async function decodeSpriteUrls(
  urls: readonly string[],
  timeoutMs = DECODE_TIMEOUT_MS,
  onSlowLoad?: () => void,
  width: number = PRACTICE_SPRITE_SIZE,
): Promise<void> {
  if (urls.length === 0) return;
  const decodes = urls.map((url) => {
    const img = new window.Image();
    img.src = resolveSpriteDecodeUrl(url, width);
    // `decode()` is a modern browser API; it may be absent in test environments
    // (jsdom) or very old browsers. Fall back gracefully - the swap proceeds
    // immediately rather than blocking.
    if (typeof img.decode !== "function") return Promise.resolve();
    return img.decode().catch(() => {
      // Ignore per-image failures - better to show the next card with a brief
      // pop-in than to block the swap indefinitely.
    });
  });

  let timedOut = false;
  const timeoutPromise = new Promise<void>((resolve) =>
    setTimeout(() => {
      timedOut = true;
      resolve();
    }, timeoutMs),
  );

  await Promise.race([Promise.all(decodes), timeoutPromise]);

  if (timedOut) {
    onSlowLoad?.();
  }
}
