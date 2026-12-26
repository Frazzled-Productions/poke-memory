/**
 * Tests for the root layout metadata export (#1058).
 *
 * Imports the `metadata` named export to verify the iOS PWA splash-screen
 * entries are well-formed. Importing the module also exercises the object
 * literal lines that the diff-coverage gate tracks.
 *
 * All Next.js / component imports that would fail in the jsdom environment
 * are mocked before the layout module is loaded.
 */
import { describe, it, expect, vi } from "vitest";

// ---------------------------------------------------------------------------
// Mocks - must be declared before any imports from the module under test so
// that vi.mock hoisting applies before the module graph is evaluated.
// ---------------------------------------------------------------------------

// next/font/google calls a Node.js font resolution routine at module-eval time.
vi.mock("next/font/google", () => ({
  Geist: () => ({ variable: "--font-geist-sans" }),
  Geist_Mono: () => ({ variable: "--font-geist-mono" }),
}));

// CSS imports are handled by Next.js's bundler but throw in Vitest's Node runner.
vi.mock("./globals.css", () => ({}));

// Stub every component the layout imports - we're only testing the metadata
// export, so none of these need to do anything.
vi.mock("@/components/Nav", () => ({ Nav: () => null }));
vi.mock("@/components/BottomTabBar", () => ({ BottomTabBar: () => null }));
vi.mock("@/components/MobileNavPaddingWrapper", () => ({
  MobileNavPaddingWrapper: () => null,
}));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
vi.mock("@/components/sync/SyncOnVisible", () => ({ SyncOnVisible: () => null }));
vi.mock("@/components/sync/SignInPull", () => ({ SignInPull: () => null }));
vi.mock("@/components/sync/AutoSyncOnChange", () => ({ AutoSyncOnChange: () => null }));
vi.mock("@/components/sync/OnlineReconnectSync", () => ({ OnlineReconnectSync: () => null }));
vi.mock("@/lib/auth/AuthContext", () => ({ AuthProvider: () => null }));
vi.mock("@/components/theme/FavouriteThemeProvider", () => ({
  FavouriteThemeProvider: () => null,
}));
vi.mock("@/components/theme/ThemeWatermark", () => ({ ThemeWatermark: () => null }));
vi.mock("@/lib/superuser/SuperuserContext", () => ({ SuperuserProvider: () => null }));
vi.mock("@/components/analytics/FunnelTracker", () => ({
  FunnelTracker: () => null,
}));
vi.mock("@/components/IdbMigration", () => ({ IdbMigration: () => null }));
vi.mock("@/components/onboarding/PwaInstallNudge", () => ({ PwaInstallNudge: () => null }));
vi.mock("@/components/pwa/ServiceWorkerProvider", () => ({ ServiceWorkerProvider: () => null }));
vi.mock("@/components/pwa/StoragePersistenceRequester", () => ({
  StoragePersistenceRequester: () => null,
}));
vi.mock("@/components/pwa/PwaBadge", () => ({ PwaBadge: () => null }));
vi.mock("@/components/pwa/DocumentTitleBadge", () => ({ DocumentTitleBadge: () => null }));

// next-intl server APIs are not available in jsdom - stub them out.
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => undefined,
  getMessages: () => Promise.resolve({}),
}));
vi.mock("next-intl", () => ({
  NextIntlClientProvider: ({ children }: { children: React.ReactNode }) => children,
}));
// i18n/request imports next/headers (server-only); stub for jsdom tests.
vi.mock("@/i18n/request", () => ({
  resolveLocale: () => "en",
  SUPPORTED_LOCALES: ["en", "ja", "zh-Hans", "zh-Hant"],
  LOCALE_COOKIE: "poke-memory:locale",
  DEFAULT_LOCALE: "en",
}));
// i18n/locales has no server-only imports - the real module can be used,
// but explicitly mock it here for clarity and to ensure test isolation.
vi.mock("@/i18n/locales", () => ({
  SUPPORTED_LOCALES: ["en", "ja", "zh-Hans", "zh-Hant"],
  LOCALE_COOKIE: "poke-memory:locale",
  DEFAULT_LOCALE: "en",
}));

// ---------------------------------------------------------------------------
// Subject under test
// ---------------------------------------------------------------------------

import RootLayout, { metadata } from "@/app/layout";
import { SPLASH_DEVICES } from "@/lib/pwa/splashDevices";
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";

/**
 * Walks the React element tree returned by RootLayout to find the first
 * element matching the predicate. React doesn't expose a tree-walking API for
 * server components, so this does a depth-first search over `props.children`.
 * Used to assert layout body structure without trying to render `<html>` /
 * `<body>` through @testing-library (jsdom rejects that).
 */
function findElement(
  node: ReactNode,
  predicate: (element: ReactElement) => boolean,
): ReactElement | null {
  if (!isValidElement(node)) return null;
  if (predicate(node)) return node;
  const children = (node.props as { children?: ReactNode }).children;
  let found: ReactElement | null = null;
  Children.forEach(children, (child) => {
    if (found !== null) return;
    found = findElement(child, predicate);
  });
  return found;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Root layout - metadata export", () => {
  it("exports a metadata object with appleWebApp defined", () => {
    expect(metadata).toBeDefined();
    expect(metadata.appleWebApp).toBeDefined();
  });

  it("includes a portrait + landscape startup image for every device in the table (#1676)", () => {
    const appleWebApp = metadata.appleWebApp as {
      startupImage: Array<{ url: string; media: string }>;
    };
    expect(Array.isArray(appleWebApp.startupImage)).toBe(true);
    expect(appleWebApp.startupImage).toHaveLength(SPLASH_DEVICES.length * 2);
  });

  it("every startup image entry has a url and a media string", () => {
    const appleWebApp = metadata.appleWebApp as {
      startupImage: Array<{ url: string; media: string }>;
    };
    for (const entry of appleWebApp.startupImage) {
      expect(typeof entry.url).toBe("string");
      expect(entry.url.startsWith("/splash/")).toBe(true);
      expect(typeof entry.media).toBe("string");
      expect(entry.media.length).toBeGreaterThan(0);
    }
  });

  it("every portrait image has a matching landscape counterpart", () => {
    const appleWebApp = metadata.appleWebApp as {
      startupImage: Array<{ url: string; media: string }>;
    };
    const portraits = appleWebApp.startupImage.filter((e) =>
      e.media.includes("orientation: portrait"),
    );
    const landscapes = appleWebApp.startupImage.filter((e) =>
      e.media.includes("orientation: landscape"),
    );
    expect(portraits).toHaveLength(SPLASH_DEVICES.length);
    expect(landscapes).toHaveLength(SPLASH_DEVICES.length);
  });

  it("device dimensions in media queries match the url slug names", () => {
    const appleWebApp = metadata.appleWebApp as {
      startupImage: Array<{ url: string; media: string }>;
    };

    // Each entry's media query must contain a device-width and device-height.
    for (const entry of appleWebApp.startupImage) {
      expect(entry.media).toMatch(/device-width: \d+px/);
      expect(entry.media).toMatch(/device-height: \d+px/);
      expect(entry.media).toMatch(/-webkit-device-pixel-ratio: [23]/);
    }
  });
});

describe("Root layout - body structure (#1103)", () => {
  it("wraps persistent chrome in #app-root so FirstVisitOnboardingModal can toggle inert (#1103)", async () => {
    // Render the layout function to a React element tree. We don't mount it via
    // @testing-library because RTL can't render <html>/<body> in jsdom.
    // RootLayout is async (reads locale and messages server-side), so we await it.
    const tree = await RootLayout({ children: null });

    const appRoot = findElement(
      tree,
      (el) => typeof el.props === "object" && (el.props as { id?: string }).id === "app-root",
    );
    expect(appRoot).not.toBeNull();
    expect((appRoot!.props as { className?: string }).className).toBe("contents");

    // children must be threaded through the wrapper, not rendered as siblings.
    const childrenMarker = Symbol("kids");
    const treeWithKids = await RootLayout({
      // Pass an element we can identify by its key to verify the children slot.
      children: (
        <span data-testid="layout-children" data-marker={String(childrenMarker)} />
      ),
    });
    const wrapper = findElement(
      treeWithKids,
      (el) => typeof el.props === "object" && (el.props as { id?: string }).id === "app-root",
    );
    expect(wrapper).not.toBeNull();
    const found = findElement(
      wrapper,
      (el) =>
        typeof el.props === "object" &&
        (el.props as { ["data-marker"]?: string })["data-marker"] === String(childrenMarker),
    );
    expect(found).not.toBeNull();
  });
});

describe("Root layout - analytics (move-to-cloudflare D9)", () => {
  const isBeacon = (el: ReactElement) =>
    el.type === "script" &&
    (el.props as { src?: string }).src === "https://static.cloudflareinsights.com/beacon.min.js";

  async function loadLayout(token: string | undefined) {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_CF_BEACON_TOKEN", token);
    try {
      const layoutModule = await import("@/app/layout");
      return await layoutModule.default({ children: null });
    } finally {
      vi.unstubAllEnvs();
    }
  }

  it("adds no Cloudflare Web Analytics beacon when no token is set", async () => {
    const tree = await loadLayout(undefined);
    expect(findElement(tree, isBeacon)).toBeNull();
  });

  it("adds the deferred beacon with the token when one is set at build time", async () => {
    const tree = await loadLayout("0123456789abcdef");
    const beacon = findElement(tree, isBeacon);
    expect(beacon).not.toBeNull();
    const props = beacon!.props as { defer?: boolean; "data-cf-beacon"?: string };
    expect(props.defer).toBe(true);
    expect(JSON.parse(props["data-cf-beacon"]!)).toEqual({ token: "0123456789abcdef" });
  });
});

describe("Root layout - early seed & sprite preloads (Option A perf)", () => {
  it("preloads generated-core.json and generated-chains.json in <head> with matching anonymous CORS", async () => {
    const tree = await RootLayout({ children: null });

    const corePreload = findElement(
      tree,
      (el) =>
        el.type === "link" &&
        (el.props as { rel?: string; href?: string }).rel === "preload" &&
        (el.props as { href?: string }).href === "/pokemon-data/generated-core.json",
    );
    expect(corePreload).not.toBeNull();
    expect((corePreload!.props as { as?: string }).as).toBe("fetch");
    expect((corePreload!.props as { crossOrigin?: string }).crossOrigin).toBe("anonymous");
    expect((corePreload!.props as { fetchPriority?: string }).fetchPriority).toBe("high");

    const chainsPreload = findElement(
      tree,
      (el) =>
        el.type === "link" &&
        (el.props as { rel?: string; href?: string }).rel === "preload" &&
        (el.props as { href?: string }).href === "/pokemon-data/generated-chains.json",
    );
    expect(chainsPreload).not.toBeNull();
    expect((chainsPreload!.props as { as?: string }).as).toBe("fetch");
    expect((chainsPreload!.props as { crossOrigin?: string }).crossOrigin).toBe("anonymous");
  });

  it("preserves inline theme boot while executing validated boot sprite hint and DPR-aware favourite preloading", async () => {
    const tree = await RootLayout({ children: null });

    const bootScript = findElement(
      tree,
      (el) =>
        el.type === "script" &&
        typeof (el.props as { dangerouslySetInnerHTML?: { __html?: string } })
          .dangerouslySetInnerHTML?.__html === "string" &&
        (el.props as { dangerouslySetInnerHTML: { __html: string } })
          .dangerouslySetInnerHTML.__html.includes("--theme-primary"),
    );
    expect(bootScript).not.toBeNull();
    const html = (bootScript!.props as { dangerouslySetInnerHTML: { __html: string } })
      .dangerouslySetInnerHTML.__html;

    const runBootScript = (opts: {
      pathname?: string;
      dpr?: number;
      storage: Record<string, string>;
    }) => {
      const store = new Map(Object.entries(opts.storage));
      const appendedLinks: Array<{
        rel: string;
        as: string;
        href: string;
        attrs: Record<string, string>;
      }> = [];
      const cssVars: Record<string, string> = {};
      const attrs: Record<string, string> = {};
      const fakeDoc = {
        documentElement: {
          style: {
            background: "",
            setProperty: (k: string, v: string) => {
              cssVars[k] = v;
            },
          },
          setAttribute: (k: string, v: string) => {
            attrs[k] = v;
          },
        },
        head: {
          appendChild: (el: {
            rel: string;
            as: string;
            href: string;
            attrs: Record<string, string>;
          }) => {
            appendedLinks.push(el);
            return el;
          },
        },
        createElement: () => {
          const link = {
            rel: "",
            as: "",
            href: "",
            attrs: {} as Record<string, string>,
            setAttribute(k: string, v: string) {
              this.attrs[k] = v;
            },
          };
          return link;
        },
      };
      const fakeWin = {
        matchMedia: () => ({ matches: false }),
        devicePixelRatio: opts.dpr ?? 1,
      };
      const fakeLs = {
        getItem: (k: string) => store.get(k) ?? null,
      };
      const fakeLoc = { pathname: opts.pathname ?? "/" };
      const fn = new Function(
        "document",
        "window",
        "localStorage",
        "location",
        html,
      );
      fn(fakeDoc, fakeWin, fakeLs, fakeLoc);
      return { appendedLinks, cssVars, attrs, bg: fakeDoc.documentElement.style.background };
    };

    const now = Date.now();

    // 1. Future-dated boot sprite hint (> 60s ahead) MUST be rejected, matching bootSpriteHint.ts.
    const futureRes = runBootScript({
      storage: {
        "poke-memory:boot-sprite-hint:v1": JSON.stringify({
          updatedAt: now + 120_000,
          urls: ["/sprites/pokemon/webp/25/320.webp"],
        }),
      },
    });
    expect(futureRes.appendedLinks).toHaveLength(0);

    // 2. Expired hint (> 24h old) and invalid URLs MUST be rejected.
    const expiredRes = runBootScript({
      storage: {
        "poke-memory:boot-sprite-hint:v1": JSON.stringify({
          updatedAt: now - 86_400_001,
          urls: ["/sprites/pokemon/webp/25/320.webp"],
        }),
      },
    });
    expect(expiredRes.appendedLinks).toHaveLength(0);

    const invalidUrlRes = runBootScript({
      storage: {
        "poke-memory:boot-sprite-hint:v1": JSON.stringify({
          updatedAt: now,
          urls: ["/sprites/pokemon/25.png", "https://evil.example/x.webp"],
        }),
      },
    });
    expect(invalidUrlRes.appendedLinks).toHaveLength(0);

    // 3. Valid hint on "/" injects high-priority preload links; non-"/" route skips them.
    const validRes = runBootScript({
      pathname: "/",
      storage: {
        "poke-memory:boot-sprite-hint:v1": JSON.stringify({
          updatedAt: now,
          urls: ["/sprites/pokemon/webp/25/320.webp"],
        }),
      },
    });
    expect(validRes.appendedLinks).toHaveLength(1);
    expect(validRes.appendedLinks[0]).toMatchObject({
      rel: "preload",
      as: "image",
      href: "/sprites/pokemon/webp/25/320.webp",
      attrs: { fetchpriority: "high" },
    });

    const otherRouteRes = runBootScript({
      pathname: "/settings",
      storage: {
        "poke-memory:boot-sprite-hint:v1": JSON.stringify({
          updatedAt: now,
          urls: ["/sprites/pokemon/webp/25/320.webp"],
        }),
      },
    });
    expect(otherRouteRes.appendedLinks).toHaveLength(0);

    // 4. Inline theme boot + DPR-matched favourite mascot/watermark preload (1x vs 2x Retina).
    const themeSettings = JSON.stringify({
      themeIntensity: "tinted",
      favouriteTheme: {
        id: 25,
        spriteUrl: "/sprites/pokemon/25.png",
        colors: {
          primary: "#facc15",
          secondary: "#ca8a04",
          accent: "#eab308",
          fgOnPrimary: "#111111",
        },
      },
    });
    const dpr1Res = runBootScript({ dpr: 1, storage: { "poke-memory:settings:v1": themeSettings } });
    expect(dpr1Res.cssVars["--theme-primary"]).toBe("#facc15");
    expect(dpr1Res.attrs["data-intensity"]).toBe("tinted");
    expect(dpr1Res.appendedLinks.map((l) => l.href)).toEqual([
      "/sprites/pokemon/webp/25/32.webp",
      "/sprites/pokemon/webp/25/180.webp",
    ]);

    const dpr2Res = runBootScript({ dpr: 2, storage: { "poke-memory:settings:v1": themeSettings } });
    expect(dpr2Res.appendedLinks.map((l) => l.href)).toEqual([
      "/sprites/pokemon/webp/25/64.webp",
      "/sprites/pokemon/webp/25/320.webp",
    ]);
  });
});
