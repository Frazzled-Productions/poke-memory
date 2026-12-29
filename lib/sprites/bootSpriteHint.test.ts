import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  BOOT_SPRITE_HINT_TTL_MS,
  MAX_BOOT_SPRITE_HINTS,
  readBootSpriteHint,
  sanitizeBootSpriteUrls,
  writeBootSpriteHint,
} from "@/lib/sprites/bootSpriteHint";
import { KEY_BOOT_SPRITE_HINT } from "@/lib/storage/keys";

function makeLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k) => store.get(k) ?? null,
    key: (i) => Array.from(store.keys())[i] ?? null,
    removeItem: (k) => {
      store.delete(k);
    },
    setItem: (k, v) => {
      store.set(k, String(v));
    },
  };
}

describe("sanitizeBootSpriteUrls", () => {
  it("accepts allowlisted 150px and 320px WebP practice sprite paths", () => {
    expect(
      sanitizeBootSpriteUrls([
        "/sprites/pokemon/webp/25/320.webp",
        "/sprites/pokemon/webp/1/150.webp",
      ]),
    ).toEqual([
      "/sprites/pokemon/webp/25/320.webp",
      "/sprites/pokemon/webp/1/150.webp",
    ]);
  });

  it("rejects raw PNGs, disallowed widths, non-strings, and external URLs", () => {
    expect(
      sanitizeBootSpriteUrls([
        "/sprites/pokemon/25.png",
        "/sprites/pokemon/webp/25/64.webp",
        "https://evil.example/sprites/pokemon/webp/25/320.webp",
        "/sprites/pokemon/webp/25/320.webp?x=1",
        null,
        42,
        "",
      ]),
    ).toEqual([]);
  });

  it("deduplicates and caps at MAX_BOOT_SPRITE_HINTS", () => {
    const input = [
      "/sprites/pokemon/webp/1/150.webp",
      "/sprites/pokemon/webp/1/150.webp",
      "/sprites/pokemon/webp/2/150.webp",
      "/sprites/pokemon/webp/3/150.webp",
      "/sprites/pokemon/webp/4/150.webp",
      "/sprites/pokemon/webp/5/150.webp",
    ];
    const out = sanitizeBootSpriteUrls(input);
    expect(out).toHaveLength(MAX_BOOT_SPRITE_HINTS);
    expect(out).toEqual([
      "/sprites/pokemon/webp/1/150.webp",
      "/sprites/pokemon/webp/2/150.webp",
      "/sprites/pokemon/webp/3/150.webp",
      "/sprites/pokemon/webp/4/150.webp",
    ]);
  });
});

describe("writeBootSpriteHint / readBootSpriteHint", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { localStorage: makeLocalStorage() });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("persists and reads back valid hints within TTL", () => {
    const now = 1_700_000_000_000;
    writeBootSpriteHint(["/sprites/pokemon/webp/25/320.webp"], now);
    expect(readBootSpriteHint(now + 10_000)).toEqual([
      "/sprites/pokemon/webp/25/320.webp",
    ]);
  });

  it("removes the key when written with no valid URLs", () => {
    const now = 1_700_000_000_000;
    writeBootSpriteHint(["/sprites/pokemon/webp/25/320.webp"], now);
    writeBootSpriteHint([], now);
    expect(window.localStorage.getItem(KEY_BOOT_SPRITE_HINT)).toBeNull();
    expect(readBootSpriteHint(now)).toEqual([]);
  });

  it("returns empty array when expired, future-dated, malformed, or absent", () => {
    const now = 1_700_000_000_000;
    expect(readBootSpriteHint(now)).toEqual([]);

    writeBootSpriteHint(["/sprites/pokemon/webp/25/320.webp"], now);
    expect(readBootSpriteHint(now + BOOT_SPRITE_HINT_TTL_MS + 1)).toEqual([]);
    expect(readBootSpriteHint(now - 120_000)).toEqual([]);

    window.localStorage.setItem(KEY_BOOT_SPRITE_HINT, "{not-json");
    expect(readBootSpriteHint(now)).toEqual([]);

    window.localStorage.setItem(
      KEY_BOOT_SPRITE_HINT,
      JSON.stringify({ updatedAt: now, urls: "not-an-array" }),
    );
    expect(readBootSpriteHint(now)).toEqual([]);
  });

  it("swallows storage errors gracefully", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("quota");
        },
        removeItem: () => {
          throw new Error("blocked");
        },
      },
    });
    expect(() =>
      writeBootSpriteHint(["/sprites/pokemon/webp/25/320.webp"]),
    ).not.toThrow();
    expect(readBootSpriteHint()).toEqual([]);
  });

  it("is a safe no-op when window is undefined (SSR)", () => {
    vi.stubGlobal("window", undefined);
    expect(() =>
      writeBootSpriteHint(["/sprites/pokemon/webp/25/320.webp"]),
    ).not.toThrow();
    expect(readBootSpriteHint()).toEqual([]);
  });
});
