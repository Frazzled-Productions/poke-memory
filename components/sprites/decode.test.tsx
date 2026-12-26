import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  decodeSpriteUrls,
  DECODE_TIMEOUT_MS,
  resolveSpriteDecodeUrl,
  warmDecodeSprites,
  _resetWarmDecodeCache,
} from "@/lib/sprites/decode";
import { PICKER_SPRITE_SIZE, PRACTICE_SPRITE_SIZE } from "@/lib/sprites/sizes";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * A fake `window.Image` whose `decode()` method is backed by a manually-
 * resolvable promise. Lets tests control exactly when decode resolves so we
 * can assert the timing-dependent behaviour of `decodeSpriteUrls`.
 */
function makeFakeImageClass(
  resolvers: Array<() => void>,
  opts: { decodeFails?: boolean } = {},
) {
  return class FakeImage {
    src = "";
    decode() {
      if (opts.decodeFails) {
        return Promise.reject(new Error("decode failed"));
      }
      return new Promise<void>((resolve) => {
        resolvers.push(resolve);
      });
    }
  } as unknown as typeof window.Image;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("decodeSpriteUrls", () => {
  let originalImage: typeof window.Image;
  let resolvers: Array<() => void>;

  beforeEach(() => {
    originalImage = window.Image;
    resolvers = [];
  });

  afterEach(() => {
    window.Image = originalImage;
    vi.restoreAllMocks();
  });

  it("resolves immediately when given an empty URL list", async () => {
    // No FakeImage needed - empty list short-circuits before creating any Image.
    await expect(decodeSpriteUrls([])).resolves.toBeUndefined();
  });

  it("resolves after all decode() promises settle", async () => {
    window.Image = makeFakeImageClass(resolvers);

    const promise = decodeSpriteUrls(["/sprites/1.png", "/sprites/2.png"]);

    // Resolve each decode in turn.
    expect(resolvers).toHaveLength(2);
    resolvers.forEach((resolve) => resolve());

    await expect(promise).resolves.toBeUndefined();
  });

  it("does not resolve before decode() promises settle", async () => {
    window.Image = makeFakeImageClass(resolvers);

    let resolved = false;
    const promise = decodeSpriteUrls(["/sprites/1.png"]).then(() => {
      resolved = true;
    });

    // At this point the decode promise is still pending.
    expect(resolved).toBe(false);

    // Resolve the decode and flush the microtask queue.
    resolvers.forEach((resolve) => resolve());
    await promise;

    expect(resolved).toBe(true);
  });

  it("resolves after the timeout even when decode never settles", async () => {
    vi.useFakeTimers();

    // FakeImage whose decode() never resolves (no resolver pushed).
    window.Image = class HangingImage {
      src = "";
      decode() {
        return new Promise<void>(() => {/* intentionally never resolves */});
      }
    } as unknown as typeof window.Image;

    const promise = decodeSpriteUrls(["/sprites/hanging.png"]);

    // Advance past the safety-valve timeout.
    vi.advanceTimersByTime(DECODE_TIMEOUT_MS + 1);

    await expect(promise).resolves.toBeUndefined();

    vi.useRealTimers();
  });

  it("resolves (does not throw) when decode() rejects for a URL", async () => {
    window.Image = makeFakeImageClass(resolvers, { decodeFails: true });

    // decodeSpriteUrls catches per-image failures and continues.
    await expect(decodeSpriteUrls(["/sprites/bad.png"])).resolves.toBeUndefined();
  });

  it("falls back gracefully when decode is not a function on the Image instance", async () => {
    window.Image = class NoDecodeImage {
      src = "";
      // No decode() method - simulates very old browsers or jsdom baseline.
    } as unknown as typeof window.Image;

    await expect(decodeSpriteUrls(["/sprites/old-browser.png"])).resolves.toBeUndefined();
  });

  it("calls onSlowLoad when the timeout wins the race", async () => {
    vi.useFakeTimers();

    window.Image = class HangingImage {
      src = "";
      decode() {
        return new Promise<void>(() => {/* intentionally never resolves */});
      }
    } as unknown as typeof window.Image;

    const onSlowLoad = vi.fn();
    const promise = decodeSpriteUrls(["/sprites/slow.png"], 500, onSlowLoad);

    // Advance past the safety-valve timeout.
    vi.advanceTimersByTime(501);
    await promise;

    expect(onSlowLoad).toHaveBeenCalledOnce();

    vi.useRealTimers();
  });

  it("does NOT call onSlowLoad when decode wins the race", async () => {
    window.Image = makeFakeImageClass(resolvers);

    const onSlowLoad = vi.fn();
    const promise = decodeSpriteUrls(["/sprites/fast.png"], 500, onSlowLoad);

    // Resolve the decode immediately - decode wins before the timeout.
    resolvers.forEach((resolve) => resolve());
    await promise;

    expect(onSlowLoad).not.toHaveBeenCalled();
  });

  it("does NOT call onSlowLoad when the URL list is empty", async () => {
    const onSlowLoad = vi.fn();
    await decodeSpriteUrls([], 500, onSlowLoad);
    expect(onSlowLoad).not.toHaveBeenCalled();
  });

  it("resolves raw /sprites/pokemon/<id>.png paths to matching WebP variants during decode", async () => {
    const loadedSrcs: string[] = [];
    window.Image = class RecordingImage {
      private _src = "";
      get src() {
        return this._src;
      }
      set src(v: string) {
        this._src = v;
        loadedSrcs.push(v);
      }
      decode() {
        return Promise.resolve();
      }
    } as unknown as typeof window.Image;

    await decodeSpriteUrls(["/sprites/pokemon/25.png"]);
    await decodeSpriteUrls(["/sprites/pokemon/1.png"], 500, undefined, PICKER_SPRITE_SIZE);

    expect(loadedSrcs).toEqual([
      `/sprites/pokemon/webp/25/${PRACTICE_SPRITE_SIZE}.webp`,
      `/sprites/pokemon/webp/1/${PICKER_SPRITE_SIZE}.webp`,
    ]);
  });
});

describe("resolveSpriteDecodeUrl", () => {
  it("maps raw sprite PNG paths to pre-generated WebP paths snapped to width and DPR (1x vs 2x Retina)", () => {
    expect(resolveSpriteDecodeUrl("/sprites/pokemon/25.png", PRACTICE_SPRITE_SIZE, 1)).toBe(
      `/sprites/pokemon/webp/25/${PRACTICE_SPRITE_SIZE}.webp`,
    );
    expect(resolveSpriteDecodeUrl("/sprites/pokemon/25.png", PICKER_SPRITE_SIZE, 1)).toBe(
      `/sprites/pokemon/webp/25/${PICKER_SPRITE_SIZE}.webp`,
    );
    // On 2x / 3x Retina displays, next/image's 2x srcSet candidate snaps
    // 150 * 2 = 300 -> 320.webp (matching img.currentSrc on Retina).
    expect(resolveSpriteDecodeUrl("/sprites/pokemon/25.png", PICKER_SPRITE_SIZE, 2)).toBe(
      `/sprites/pokemon/webp/25/${PRACTICE_SPRITE_SIZE}.webp`,
    );
    expect(resolveSpriteDecodeUrl("/sprites/pokemon/25.png", PICKER_SPRITE_SIZE, 3)).toBe(
      `/sprites/pokemon/webp/25/${PRACTICE_SPRITE_SIZE}.webp`,
    );
  });

  it("reads window.devicePixelRatio when dpr is omitted so 2x Retina decodes 320.webp for 150px picker tiles", async () => {
    const origDpr = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
    const origImage = window.Image;
    const loadedSrcs: string[] = [];
    Object.defineProperty(window, "devicePixelRatio", {
      value: 2,
      configurable: true,
    });
    window.Image = class RecordingImage {
      decoding = "";
      private _src = "";
      get src() {
        return this._src;
      }
      set src(v: string) {
        this._src = v;
        loadedSrcs.push(v);
      }
      decode() {
        return Promise.resolve();
      }
    } as unknown as typeof window.Image;

    try {
      _resetWarmDecodeCache();
      await decodeSpriteUrls(["/sprites/pokemon/25.png"], 500, undefined, PICKER_SPRITE_SIZE);
      warmDecodeSprites([{ src: "/sprites/pokemon/1.png", width: PICKER_SPRITE_SIZE }]);
      expect(loadedSrcs).toEqual([
        `/sprites/pokemon/webp/25/${PRACTICE_SPRITE_SIZE}.webp`,
        `/sprites/pokemon/webp/1/${PRACTICE_SPRITE_SIZE}.webp`,
      ]);
    } finally {
      window.Image = origImage;
      _resetWarmDecodeCache();
      if (origDpr) {
        Object.defineProperty(window, "devicePixelRatio", origDpr);
      } else {
        Object.defineProperty(window, "devicePixelRatio", {
          value: 1,
          configurable: true,
        });
      }
    }
  });

  it("passes already-resolved WebP paths and non-sprite paths through unchanged", () => {
    expect(resolveSpriteDecodeUrl("/sprites/pokemon/webp/25/150.webp")).toBe(
      "/sprites/pokemon/webp/25/150.webp",
    );
    expect(resolveSpriteDecodeUrl("/sprites/1.png")).toBe("/sprites/1.png");
  });
});

describe("warmDecodeSprites", () => {
  let originalImage: typeof window.Image;

  beforeEach(() => {
    originalImage = window.Image;
    _resetWarmDecodeCache();
  });

  afterEach(() => {
    window.Image = originalImage;
    _resetWarmDecodeCache();
  });

  it("decodes each resolved WebP variant once and deduplicates repeated entries", () => {
    const loadedSrcs: string[] = [];
    window.Image = class RecordingImage {
      decoding = "";
      private _src = "";
      get src() {
        return this._src;
      }
      set src(v: string) {
        this._src = v;
        loadedSrcs.push(v);
      }
      decode() {
        return Promise.resolve();
      }
    } as unknown as typeof window.Image;

    warmDecodeSprites([
      { src: "/sprites/pokemon/25.png", width: PRACTICE_SPRITE_SIZE },
      { src: "/sprites/pokemon/25.png", width: PRACTICE_SPRITE_SIZE },
      { src: "/sprites/pokemon/1.png", width: PICKER_SPRITE_SIZE },
      { src: "", width: PRACTICE_SPRITE_SIZE },
    ]);
    warmDecodeSprites([
      { src: "/sprites/pokemon/25.png", width: PRACTICE_SPRITE_SIZE },
    ]);

    expect(loadedSrcs).toEqual([
      `/sprites/pokemon/webp/25/${PRACTICE_SPRITE_SIZE}.webp`,
      `/sprites/pokemon/webp/1/${PICKER_SPRITE_SIZE}.webp`,
    ]);
  });

  it("allows retry when a prior background decode fails", async () => {
    let attempts = 0;
    window.Image = class FlakyImage {
      decoding = "";
      src = "";
      decode() {
        attempts += 1;
        return attempts === 1 ? Promise.reject(new Error("offline")) : Promise.resolve();
      }
    } as unknown as typeof window.Image;

    warmDecodeSprites([{ src: "/sprites/pokemon/7.png", width: PRACTICE_SPRITE_SIZE }]);
    await Promise.resolve();
    await Promise.resolve();
    warmDecodeSprites([{ src: "/sprites/pokemon/7.png", width: PRACTICE_SPRITE_SIZE }]);

    expect(attempts).toBe(2);
  });
});
