/**
 * E2E checks for the UX craft and accessibility overhaul
 * (openspec/changes/ux-craft-a11y-2026).
 *
 * Covers the shell (zoom, skip link, <html lang>), the shortcut overlay key
 * trap, and the landscape-phone Practice layout.
 */
import { test, expect, type Page } from "@playwright/test";
import { seedSessionIdb, awaitSeedIdb } from "./helpers/seedIdb";
import {
  buildCompletedSession,
  SEED_POKEMON_IDS,
  EVOLUTION_CARD_IDS,
} from "./helpers/completedSession";
import { addOnboardingPreDismiss } from "./helpers/onboarding";

const LOCALE_COOKIE = "poke-memory:locale";

// Every card future-due except Bulbasaur (id 1), which is review-due, so the
// session serves exactly one flip name card (same shape as keyboard-review).
const baseSession = buildCompletedSession({
  pokemonIds: SEED_POKEMON_IDS,
  evolutionCardIds: EVOLUTION_CARD_IDS,
});
const SESSION_WITH_ONE_DUE_CARD = {
  ...baseSession,
  cards: (baseSession.cards as Array<{ id: number; [key: string]: unknown }>).map((c) =>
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

async function seedAndGo(page: Page) {
  await addOnboardingPreDismiss(page);
  await seedSessionIdb(page, SESSION_WITH_ONE_DUE_CARD);
  await page.goto("/");
  await awaitSeedIdb(page);
  await expect(page.getByRole("button", { name: "Reveal" })).toBeVisible({ timeout: 10_000 });
}

test.describe("Shell accessibility", () => {
  test("the viewport allows pinch-to-zoom", async ({ page }) => {
    await page.goto("/pokedex");
    const content = await page.locator('meta[name="viewport"]').getAttribute("content");
    expect(content).not.toContain("user-scalable=no");
    expect(content).not.toContain("maximum-scale=1");
  });

  test("<html lang> follows the app locale", async ({ page, context }) => {
    await context.addCookies([{ name: LOCALE_COOKIE, value: "ja", domain: "localhost", path: "/" }]);
    await page.goto("/pokedex");
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  });

  test("the skip link is the first Tab stop and jumps to the page content", async ({
    page,
    browserName,
  }) => {
    // WebKit only tabs to links with the Safari "Press Tab to highlight" setting.
    test.skip(browserName === "webkit", "WebKit does not tab to links by default");
    await page.goto("/pokedex");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();
  });
});

test.describe("Practice keyboard and layout", () => {
  test("the shortcut overlay keeps grade keys away from the card behind it", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "chromium only: keyboard events match across engines");
    await seedAndGo(page);
    await page.keyboard.press("Space");
    const gradeGroup = page.getByRole("group", { name: "Grade your answer" });
    await expect(gradeGroup).toBeVisible();

    await page.keyboard.press("?");
    const overlay = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(overlay).toBeVisible();

    // 4 would grade Good; with the overlay open it must not reach the card.
    await page.keyboard.press("4");
    await expect(overlay).toBeVisible();
    await expect(page.getByText("All caught up!")).toHaveCount(0);

    await page.keyboard.press("Escape");
    await expect(overlay).toBeHidden();
    await page.keyboard.press("4");
    await expect(page.getByText("All caught up!")).toBeVisible({ timeout: 10_000 });
  });

  test("Tab then Enter on Practice follows the skip link without revealing the card", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "WebKit does not tab to links by default");
    await seedAndGo(page);
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(page.locator("#main-content")).toBeFocused();
    await expect(page.getByRole("button", { name: "Reveal" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Grade your answer" })).toHaveCount(0);

    // With focus back on the page region, Enter still reveals.
    await page.keyboard.press("Enter");
    await expect(page.getByRole("group", { name: "Grade your answer" })).toBeVisible();
  });

  test("landscape phone shows the card and can reach every grade button", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "layout check runs once");
    await page.setViewportSize({ width: 667, height: 375 });
    // A returning user: the one-shot Practice hints are already dismissed, so
    // the check measures the steady-state layout, not a first-run hint.
    await page.addInitScript(() => {
      const key = "poke-memory:settings:v1";
      const s = JSON.parse(localStorage.getItem(key) ?? "{}");
      s.onboarding = {
        ...s.onboarding,
        practiceHintDismissed: true,
        audioHintDismissed: true,
        cardTypesHintDismissed: true,
        pwaInstallDismissed: true,
        higherOrLowerNudgeDismissed: true,
      };
      localStorage.setItem(key, JSON.stringify(s));
    });
    await seedAndGo(page);
    await page.getByRole("button", { name: "Reveal" }).click();
    const gradeGroup = page.getByRole("group", { name: "Grade your answer" });
    await expect(gradeGroup).toBeVisible();
    // The card keeps a usable height instead of collapsing to 0 px.
    const cardRegion = page.locator("[data-card-region]");
    expect((await cardRegion.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(150);
    // Every grade button can be scrolled fully into view and pressed.
    for (const name of [/^Again/, /^Hard/, /^Good/, /^Easy/]) {
      const button = gradeGroup.getByRole("button", { name });
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport({ ratio: 1 });
    }
    await gradeGroup.getByRole("button", { name: /^Good/ }).click();
    await expect(page.getByText("All caught up!")).toBeVisible({ timeout: 10_000 });
  });
});
