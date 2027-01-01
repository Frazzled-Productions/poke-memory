import { test, expect } from "@playwright/test";
import path from "node:path";
import { addOnboardingPreDismiss } from "./helpers/onboarding";
import { seedSessionIdb, awaitSeedIdb } from "./helpers/seedIdb";
import { masteredReverseCard } from "./helpers/mastery";

// Block service workers so `page.route` intercepts `/pokemon-data/generated-core.json`
// deterministically in both dev and production builds (#1650 / #1773).
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await addOnboardingPreDismiss(page);
});

async function maybeShot(page: import("@playwright/test").Page, name: string) {
  const dir = process.env.CAPTURE_SEED_RETRY_DIR;
  if (!dir) return;
  await page.screenshot({ path: path.join(dir, name), fullPage: false });
}

async function installSeedFailureRoute(page: import("@playwright/test").Page) {
  let failSeed = true;
  let failedAttempts = 0;
  let succeededAttempts = 0;
  await page.route("**/pokemon-data/generated-core.json", async (route) => {
    if (failSeed) {
      failedAttempts += 1;
      await route.fulfill({ status: 503, body: "Service Unavailable" });
      return;
    }
    succeededAttempts += 1;
    await route.continue();
  });
  return {
    allowRecovery: () => {
      failSeed = false;
    },
    counts: () => ({ failedAttempts, succeededAttempts }),
  };
}

test.describe("Seed load error recovery (#2342)", () => {
  test("Pokédex shows SeedLoadError on failed seed fetch and recovers into populated grid on Retry", async ({
    page,
  }) => {
    const seedRoute = await installSeedFailureRoute(page);

    await page.goto("/pokedex");

    const alert = page.getByRole("alert").filter({ hasText: "Could not load game data" });
    await expect(alert).toBeVisible({ timeout: 15_000 });
    await expect(alert).toContainText("Check your connection and try again.");
    const retryBtn = page.getByRole("button", { name: "Try again" });
    await expect(retryBtn).toBeVisible();
    await maybeShot(page, "01-pokedex-failure.png");

    seedRoute.allowRecovery();
    await retryBtn.click();

    await expect(alert).toBeHidden({ timeout: 15_000 });
    await expect(page.getByText(/0 \/ 1,025 introduced/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: /filters/i })).toBeVisible({
      timeout: 15_000,
    });
    await maybeShot(page, "02-pokedex-recovered.png");
    expect(seedRoute.counts().failedAttempts).toBeGreaterThanOrEqual(1);
    expect(seedRoute.counts().succeededAttempts).toBe(1);
  });

  test("Pasture shows SeedLoadError on failed seed fetch and recovers into populated biome on Retry", async ({
    page,
  }) => {
    const masteredPikachu = {
      id: 25,
      speciesId: 25,
      cardType: "name",
      subjectKey: "25",
      locale: "en",
      name: "Pikachu",
      displayName: "Pikachu",
      spriteUrl: "/sprites/pokemon/25.png",
      habitat: "forest",
      types: ["electric"],
      state: {
        stability: 30,
        difficulty: 5,
        elapsedDays: 0,
        scheduledDays: 28,
        reps: 4,
        lapses: 0,
        fsrsState: "review",
        dueDate: "2099-01-01",
        lastReview: "2026-05-01",
        firstSeen: "2026-04-01",
        learningStep: null,
        stepStartedAt: null,
        hiddenSince: null,
        seenInPasture: true,
      },
    };
    await seedSessionIdb(page, {
      cards: [masteredPikachu, masteredReverseCard(25)],
      limits: {
        name: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
        evolution: { maxNewPerDay: 5, maxReviewsPerDay: 50 },
        reverse: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
        cry: { maxNewPerDay: 5, maxReviewsPerDay: 50 },
      },
    });

    const seedRoute = await installSeedFailureRoute(page);

    await page.goto("/pasture");
    await awaitSeedIdb(page);

    const alert = page.getByRole("alert").filter({ hasText: "Could not load game data" });
    await expect(alert).toBeVisible({ timeout: 15_000 });
    await expect(alert).toContainText("Check your connection and try again.");
    const retryBtn = page.getByRole("button", { name: "Try again" });
    await expect(retryBtn).toBeVisible();
    await maybeShot(page, "03-pasture-failure.png");

    seedRoute.allowRecovery();
    await retryBtn.click();

    await expect(alert).toBeHidden({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: /forest/i })).toBeVisible({
      timeout: 15_000,
    });
    await maybeShot(page, "04-pasture-recovered.png");
    expect(seedRoute.counts().failedAttempts).toBeGreaterThanOrEqual(1);
    expect(seedRoute.counts().succeededAttempts).toBe(1);
  });
});
