import { test, expect, type Page } from "@playwright/test";
import { addOnboardingPreDismiss } from "./helpers/onboarding";
import { seedSessionIdb, awaitSeedIdb } from "./helpers/seedIdb";
import {
  buildCompletedSession,
  SEED_POKEMON_IDS,
  EVOLUTION_CARD_IDS,
} from "./helpers/completedSession";

const BASE_COMPLETED_SESSION = buildCompletedSession({
  pokemonIds: SEED_POKEMON_IDS,
  evolutionCardIds: EVOLUTION_CARD_IDS,
});

const DETERMINISTIC_ONE_NAME_CARD_SESSION = {
  ...BASE_COMPLETED_SESSION,
  cards: (
    BASE_COMPLETED_SESSION.cards as Array<{ id: number; [key: string]: unknown }>
  ).map((c) =>
    c.id === 1
      ? {
          ...c,
          state: {
            stability: 10,
            difficulty: 5,
            elapsedDays: 10,
            scheduledDays: 10,
            reps: 3,
            lapses: 0,
            fsrsState: "review",
            dueDate: "2026-01-01",
            lastReview: "2026-04-01",
            firstSeen: "2026-03-01",
            learningStep: null,
            stepStartedAt: null,
            hiddenSince: null,
            seenInPasture: false,
          },
        }
      : c,
  ),
  limits: {
    name: { maxNewPerDay: 0, maxReviewsPerDay: 100 },
    evolution: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
    reverse: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
    cry: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
  },
};

/**
 * Regression suite for layout stability, bottom-nav anchoring, non-squashing
 * floating overlays, horizontal overflow, and cross-screen journey continuity.
 */

const SETTINGS_KEY = "poke-memory:settings:v1";

const DETERMINISTIC_ONE_REVERSE_CARD_SESSION = {
  ...BASE_COMPLETED_SESSION,
  cards: (
    BASE_COMPLETED_SESSION.cards as Array<{
      id: number;
      cardType?: string;
      [key: string]: unknown;
    }>
  ).map((c) =>
    c.cardType === "reverse" && c.pokemonId === 1
      ? {
          ...c,
          state: {
            stability: 10,
            difficulty: 5,
            elapsedDays: 10,
            scheduledDays: 10,
            reps: 3,
            lapses: 0,
            fsrsState: "review",
            dueDate: "2026-01-01",
            lastReview: "2026-04-01",
            firstSeen: "2026-03-01",
            learningStep: null,
            stepStartedAt: null,
            hiddenSince: null,
            seenInPasture: false,
          },
        }
      : c,
  ),
  limits: {
    name: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
    evolution: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
    reverse: { maxNewPerDay: 0, maxReviewsPerDay: 100 },
    cry: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
  },
};

async function seedCleanMobileSettings(
  page: Page,
  extraOnboarding: Record<string, unknown> = {},
) {
  await page.addInitScript(
    ({ key, onboarding }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          mobileNav: "bottom",
          onboarding: {
            firstVisitOnboardingDismissed: true,
            practiceScopeNudgeDismissed: true,
            offlineDownloadNudgeDismissed: true,
            higherOrLowerNudgeDismissed: true,
            masteryBlockersNudgeDismissed: true,
            installNudgeDismissed: true,
            ...onboarding,
          },
        }),
      );
    },
    { key: SETTINGS_KEY, onboarding: extraOnboarding },
  );
}

test.describe("Bottom nav anchoring across viewports and scroll positions", () => {
  const MOBILE_VIEWPORTS = [
    { label: "Mobile SE (375x667)", width: 375, height: 667, rootFontPx: null },
    { label: "Mobile standard (390x844)", width: 390, height: 844, rootFontPx: null },
    { label: "Mobile large text AX5 (390x844 @ 32px)", width: 390, height: 844, rootFontPx: 32 },
    { label: "Mobile landscape (667x375)", width: 667, height: 375, rootFontPx: null },
  ] as const;

  for (const vp of MOBILE_VIEWPORTS) {
    test(`stays flush with viewport bottom across routes and scroll on ${vp.label}`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "explicit viewport resize runs once on chromium");
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await seedCleanMobileSettings(page);

      for (const route of ["/", "/pokedex", "/stats", "/journey", "/settings"]) {
        await page.goto(route, { waitUntil: "domcontentloaded" });
        if (vp.rootFontPx) {
          await page.addStyleTag({
            content: `html { font-size: ${vp.rootFontPx}px !important; }`,
          });
        }

        const tabBar = page.getByRole("navigation", {
          name: "Mobile tab navigation",
        });
        await expect(tabBar).toBeVisible({ timeout: 10_000 });

        const posBefore = await tabBar.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return {
            position: getComputedStyle(el).position,
            top: r.top,
            bottom: r.bottom,
            width: r.width,
            vh: window.innerHeight,
            vw: window.innerWidth,
          };
        });

        expect(posBefore.position).toBe("fixed");
        expect(Math.abs(posBefore.bottom - posBefore.vh)).toBeLessThanOrEqual(2);
        expect(posBefore.width).toBeLessThanOrEqual(posBefore.vw + 1);

        // Scroll the scroll region to mid and bottom, then verify zero drift.
        await page.evaluate(() => {
          const region = document.querySelector("[data-scroll-region]") as HTMLElement | null;
          if (region && region.scrollHeight > region.clientHeight) {
            region.scrollTop = Math.min(400, region.scrollHeight);
          }
        });

        const posAfter = await tabBar.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, vh: window.innerHeight };
        });

        expect(Math.abs(posAfter.top - posBefore.top)).toBeLessThanOrEqual(2);
        expect(Math.abs(posAfter.bottom - posAfter.vh)).toBeLessThanOrEqual(2);
      }
    });
  }
});

test.describe("Non-squashing floating pop-ups, nudges, and banners", () => {
  test("active nudges, MT banner, and auth error banner never shift or squash the Practice card", async ({
    browser,
    browserName,
    baseURL,
  }) => {
    test.skip(browserName !== "chromium", "bounding-box parity runs once on chromium");
    const targetUrl = baseURL ?? "http://localhost:3000";

    // Context A: baseline Practice with zero pop-ups/nudges (deterministic card)
    const baselineCtx = await browser.newContext({
      viewport: { width: 375, height: 667 },
      hasTouch: true,
      isMobile: true,
    });
    const baselinePage = await baselineCtx.newPage();
    await seedCleanMobileSettings(baselinePage);
    await seedSessionIdb(baselinePage, DETERMINISTIC_ONE_NAME_CARD_SESSION);
    await baselinePage.goto(`${targetUrl}/`, { waitUntil: "domcontentloaded" });
    await awaitSeedIdb(baselinePage);
    await expect(baselinePage.getByRole("button", { name: "Reveal" })).toBeVisible({
      timeout: 15_000,
    });
    const baselineCardRegion = await baselinePage.locator("[data-card-region]").boundingBox();
    expect(baselineCardRegion).not.toBeNull();
    await baselineCtx.close();

    // Context B: same deterministic Practice card with multiple simultaneous
    // pop-ups (scope nudge + offline nudge + MachineTranslationBanner + ?error=auth)
    const popupCtx = await browser.newContext({
      viewport: { width: 375, height: 667 },
      hasTouch: true,
      isMobile: true,
    });
    await popupCtx.addCookies([
      {
        name: "poke-memory:locale",
        value: "ja",
        url: targetUrl,
      },
    ]);
    const popupPage = await popupCtx.newPage();
    await seedCleanMobileSettings(popupPage, {
      practiceSessionsCount: 5,
      slowSpriteLoadCount: 4,
      practiceScopeNudgeDismissed: false,
      offlineDownloadNudgeDismissed: false,
    });
    await seedSessionIdb(popupPage, DETERMINISTIC_ONE_NAME_CARD_SESSION);
    await popupPage.goto(`${targetUrl}/?error=auth`, { waitUntil: "domcontentloaded" });
    await awaitSeedIdb(popupPage);

    // Wait for floating notices to render
    await expect(popupPage.getByTestId("machine-translation-banner")).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      popupPage.locator('[role="alert"]:not(#__next-route-announcer__)'),
    ).toBeVisible();
    await expect(popupPage.locator("[data-card-region]")).toBeVisible();

    const popupCardRegion = await popupPage.locator("[data-card-region]").boundingBox();
    expect(popupCardRegion).not.toBeNull();

    // Bounding-box stability assertion: active floating pop-ups must NOT shift
    // or squash the Practice card region.
    expect(Math.abs(popupCardRegion!.y - baselineCardRegion!.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(popupCardRegion!.height - baselineCardRegion!.height)).toBeLessThanOrEqual(2);
    expect(popupCardRegion!.height).toBeGreaterThanOrEqual(280);

    // Floating overlay container must pass pointer events through to the page.
    const topStackPointerEvents = await popupPage
      .locator("#floating-top-stack")
      .evaluate((el) => getComputedStyle(el).pointerEvents);
    expect(topStackPointerEvents).toBe("none");

    // Dismissing the MT banner removes it without shifting the card region.
    await popupPage
      .getByTestId("machine-translation-banner")
      .getByRole("button")
      .click();
    await expect(popupPage.getByTestId("machine-translation-banner")).toHaveCount(0);

    const afterDismissCardRegion = await popupPage.locator("[data-card-region]").boundingBox();
    expect(Math.abs(afterDismissCardRegion!.y - baselineCardRegion!.y)).toBeLessThanOrEqual(2);
    expect(
      Math.abs(afterDismissCardRegion!.height - baselineCardRegion!.height),
    ).toBeLessThanOrEqual(2);

    await popupCtx.close();
  });
});

test.describe("Zero horizontal overflow across 375px, 390px, and AX5", () => {
  const ROUTES = ["/", "/stats", "/journey", "/pokedex", "/pasture", "/settings", "/whats-new"];

  for (const vp of [
    { name: "375x667", width: 375, height: 667, rootFontPx: null },
    { name: "390x844", width: 390, height: 844, rootFontPx: null },
    { name: "390x844 AX5", width: 390, height: 844, rootFontPx: 32 },
  ] as const) {
    test(`zero horizontal overflow at ${vp.name}`, async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "explicit viewport check runs once on chromium");
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await seedCleanMobileSettings(page);

      for (const route of ROUTES) {
        await page.goto(route, { waitUntil: "domcontentloaded" });
        if (vp.rootFontPx) {
          await page.addStyleTag({
            content: `html { font-size: ${vp.rootFontPx}px !important; }`,
          });
        }
        // Assert zero overflow even during initial skeleton paint on /pokedex.
        if (route === "/pokedex") {
          const loadingOverflow = await page.evaluate(() => {
            const region = document.querySelector("[data-scroll-region]");
            return {
              docOverflow: document.documentElement.scrollWidth - window.innerWidth,
              regionOverflow: region ? region.scrollWidth - region.clientWidth : 0,
            };
          });
          expect(loadingOverflow.docOverflow, `/pokedex skeleton doc overflow at ${vp.name}`).toBeLessThanOrEqual(0);
          expect(loadingOverflow.regionOverflow, `/pokedex skeleton region overflow at ${vp.name}`).toBeLessThanOrEqual(0);
          await expect(page.getByRole("button", { name: "Filters" })).toBeVisible({ timeout: 15_000 });
        } else if (route === "/") {
          await expect(page.locator("[data-card-region]")).toBeVisible({ timeout: 15_000 });
        } else {
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 15_000 });
        }

        const overflow = await page.evaluate(() => {
          const region = document.querySelector("[data-scroll-region]");
          return {
            docOverflow: document.documentElement.scrollWidth - window.innerWidth,
            regionOverflow: region ? region.scrollWidth - region.clientWidth : 0,
          };
        });

        expect(overflow.docOverflow, `${route} document overflow at ${vp.name}`).toBeLessThanOrEqual(0);
        expect(overflow.regionOverflow, `${route} scroll-region overflow at ${vp.name}`).toBeLessThanOrEqual(0);

        // Also verify /pokedex with Filters expanded at AX5 never overflows.
        if (route === "/pokedex" && vp.rootFontPx) {
          await page.getByRole("button", { name: "Filters" }).click();
          await expect(page.getByLabel("Search Pokémon")).toBeVisible();
          const filterOverflow = await page.evaluate(() => {
            const region = document.querySelector("[data-scroll-region]");
            return {
              docOverflow: document.documentElement.scrollWidth - window.innerWidth,
              regionOverflow: region ? region.scrollWidth - region.clientWidth : 0,
            };
          });
          expect(filterOverflow.docOverflow, `/pokedex filters doc overflow at ${vp.name}`).toBeLessThanOrEqual(0);
          expect(filterOverflow.regionOverflow, `/pokedex filters region overflow at ${vp.name}`).toBeLessThanOrEqual(0);
        }
      }
    });
  }
});

test.describe("Ordered screen-to-screen journey continuity", () => {
  test("Practice -> Reveal -> Grade -> Scope -> Stats -> Journey -> Pokédex -> Settings stays anchored and consistent", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "journey continuity check runs once on chromium");
    await page.setViewportSize({ width: 375, height: 667 });
    await addOnboardingPreDismiss(page);
    await seedCleanMobileSettings(page, {
      practiceSessionsCount: 5,
      practiceScopeNudgeDismissed: false,
    });
    await seedSessionIdb(page, DETERMINISTIC_ONE_NAME_CARD_SESSION);

    // 1. Practice with an active floating nudge
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await awaitSeedIdb(page);
    const tabBar = page.getByRole("navigation", { name: "Mobile tab navigation" });
    await expect(tabBar).toBeVisible({ timeout: 15_000 });
    await expect(tabBar.getByRole("link", { name: "Practice" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    const nudge = page.locator('[role="note"]', { hasText: /filter by generation/i });
    await expect(nudge).toBeVisible({ timeout: 10_000 });

    // Dismiss the floating nudge
    await nudge.getByRole("button", { name: /dismiss hint/i }).click();
    await expect(nudge).toHaveCount(0);

    // Reveal & grade a card
    const revealBtn = page.getByRole("button", { name: "Reveal" });
    await expect(revealBtn).toBeVisible({ timeout: 10_000 });
    await revealBtn.click();
    await expect(page.getByRole("group", { name: "Grade your answer" })).toBeVisible();
    await page.getByRole("button", { name: /^Good/ }).click();

    // Verify bottom nav stayed anchored flush with bottom
    const assertAnchored = async () => {
      const box = await tabBar.boundingBox();
      expect(box).not.toBeNull();
      expect(Math.abs(box!.y + box!.height - 667)).toBeLessThanOrEqual(2);
    };
    await assertAnchored();

    // 2. Navigate through every primary tab and check active state + nav anchoring
    for (const { label, url } of [
      { label: "Stats", url: "/stats" },
      { label: "Journey", url: "/journey" },
      { label: "Pokédex", url: "/pokedex" },
      { label: "Settings", url: "/settings" },
    ]) {
      await tabBar.getByRole("link", { name: label }).click();
      await expect(page).toHaveURL(url);
      await expect(tabBar.getByRole("link", { name: label })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await assertAnchored();
    }

    // 3. On Settings, scrolling all the way to the bottom must clear the fixed
    // BottomTabBar completely so the last section (Advanced) is never obscured.
    await page.evaluate(() => {
      const region = document.querySelector("[data-scroll-region]") as HTMLElement | null;
      if (region) region.scrollTop = region.scrollHeight;
    });
    const advancedBtn = page.getByRole("button", { name: "Advanced" });
    await expect(advancedBtn).toBeVisible();
    const advancedBox = await advancedBtn.boundingBox();
    const navBox = await tabBar.boundingBox();
    expect(advancedBox).not.toBeNull();
    expect(navBox).not.toBeNull();
    expect(advancedBox!.y + advancedBox!.height).toBeLessThanOrEqual(navBox!.y + 1);
  });
});

test.describe("AX5 Practice card visibility and SpritePicker non-clipping", () => {
  test("390x844 @ 32px keeps the name-card sprite visible and unclipped", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "AX5 layout check runs once on chromium");
    await page.setViewportSize({ width: 390, height: 844 });
    await seedCleanMobileSettings(page);
    await seedSessionIdb(page, DETERMINISTIC_ONE_NAME_CARD_SESSION);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await awaitSeedIdb(page);
    await page.addStyleTag({ content: "html { font-size: 32px !important; }" });

    const revealBtn = page.getByRole("button", { name: "Reveal" });
    await expect(revealBtn).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("[data-scroll-region]")).toHaveAttribute(
      "data-ax5-scroll",
      "true",
    );

    const sprite = page.locator("[data-card-region] img").first();
    await expect(sprite).toBeVisible();

    const regionBox = await page.locator("[data-card-region]").boundingBox();
    const spriteBox = await sprite.boundingBox();
    expect(regionBox).not.toBeNull();
    expect(spriteBox).not.toBeNull();

    // Sprite must render at full visible dimensions (>= 96x96) and stay
    // completely unclipped inside [data-card-region] and within the viewport.
    expect(spriteBox!.width).toBeGreaterThanOrEqual(96);
    expect(spriteBox!.height).toBeGreaterThanOrEqual(96);
    expect(spriteBox!.y).toBeGreaterThanOrEqual(regionBox!.y - 1);
    expect(spriteBox!.y + spriteBox!.height).toBeLessThanOrEqual(
      regionBox!.y + regionBox!.height + 1,
    );
    expect(spriteBox!.y + spriteBox!.height).toBeLessThanOrEqual(844);
  });

  test("390x844 @ 32px keeps all four SpritePicker tiles visible and unclipped", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "AX5 picker check runs once on chromium");
    await page.setViewportSize({ width: 390, height: 844 });
    await seedCleanMobileSettings(page);
    await seedSessionIdb(page, DETERMINISTIC_ONE_REVERSE_CARD_SESSION);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await awaitSeedIdb(page);
    await page.addStyleTag({ content: "html { font-size: 32px !important; }" });

    const firstOption = page.getByRole("button", { name: "Option 1 of 4" });
    await expect(firstOption).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("[data-scroll-region]")).toHaveAttribute(
      "data-ax5-scroll",
      "true",
    );

    const regionBox = await page.locator("[data-card-region]").boundingBox();
    expect(regionBox).not.toBeNull();

    for (let i = 1; i <= 4; i += 1) {
      const tile = page.getByRole("button", { name: `Option ${i} of 4` });
      await expect(tile).toBeVisible();
      const box = await tile.boundingBox();
      expect(box, `Option ${i} of 4 boundingBox`).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(72);
      expect(box!.height).toBeGreaterThanOrEqual(72);
      expect(box!.y).toBeGreaterThanOrEqual(regionBox!.y - 1);
      expect(box!.y + box!.height).toBeLessThanOrEqual(
        regionBox!.y + regionBox!.height + 1,
      );
    }
  });
});

test.describe("Touch targets >= 44x44px on mobile and desktop", () => {
  for (const vp of [
    { name: "375x667", width: 375, height: 667 },
    { name: "390x844", width: 390, height: 844 },
  ] as const) {
    test(`StatusChips and LanguageSwitcher meet 44x44px at ${vp.name}`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "touch-target check runs once on chromium");
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await seedCleanMobileSettings(page);
      await page.goto("/", { waitUntil: "domcontentloaded" });

      const group = page.getByRole("group", { name: "Profile status" });
      await expect(group).toBeVisible({ timeout: 15_000 });

      const buttons = group.getByRole("button");
      const count = await buttons.count();
      expect(count).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < count; i += 1) {
        const box = await buttons.nth(i).boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }
    });
  }

  test("AccuracySparkline window tabs meet 44x44px at 1440x900 desktop", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "desktop target check runs once on chromium");
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedCleanMobileSettings(page);
    await page.goto("/stats", { waitUntil: "domcontentloaded" });

    const tablist = page.getByRole("tablist", { name: "Accuracy window" });
    await expect(tablist).toBeVisible({ timeout: 15_000 });

    const tabs = tablist.getByRole("tab");
    const count = await tabs.count();
    expect(count).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < count; i += 1) {
      const box = await tabs.nth(i).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  });
});
