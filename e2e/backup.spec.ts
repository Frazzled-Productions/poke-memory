import { test, expect, type Page } from "@playwright/test";
import { seedIdb, seedSessionIdb, awaitSeedIdb } from "./helpers/seedIdb";
import { addOnboardingPreDismiss } from "./helpers/onboarding";

test.beforeEach(async ({ page }) => {
  await addOnboardingPreDismiss(page);
});

// ---------------------------------------------------------------------------
// Backup section helpers
// ---------------------------------------------------------------------------

/**
 * Navigates to /settings and expands the "Data & backup" section, which
 * houses the Backup sub-section.
 */
async function openBackupSection(page: Page) {
  await page.goto("/settings");
  await expect(page.getByLabel("Loading settings")).toBeHidden();
  await page.getByRole("button", { name: /data & backup/i, exact: true }).click();
}

// ---------------------------------------------------------------------------
// Minimal valid backup payload.
//
// ID 1 (Bulbasaur) is always present in SEED_POKEMON; it passes the
// validateBackup() ID-whitelist check. The settings shape must satisfy
// isSettingsShaped() in lib/backup/schema.ts.
// ---------------------------------------------------------------------------
const MINIMAL_BACKUP = {
  version: 1,
  exportedAt: "2026-01-01T00:00:00.000Z",
  cards: [
    {
      id: 1,
      name: "Bulbasaur",
      spriteUrl: "/sprites/pokemon/1.png",
      cardType: "name",
      state: {
        stability: 0,
        difficulty: 0,
        elapsedDays: 0,
        scheduledDays: 0,
        reps: 0,
        lapses: 0,
        fsrsState: "new",
        dueDate: "2026-01-01",
        lastReview: null,
        firstSeen: null,
        learningStep: null,
        stepStartedAt: null,
      },
    },
  ],
  limits: {
    name: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
    evolution: { maxNewPerDay: 5, maxReviewsPerDay: 50 },
    reverse: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
    cry: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
  },
  settings: {
    masteryRepetitions: 3,
    maxNewPerDay: 10,
    maxReviewsPerDay: 100,
    maxNewEvolutionPerDay: 5,
    maxReviewsEvolutionPerDay: 50,
  },
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe("Backup section - export (#766)", () => {
  test("Export button is visible inside Data & backup", async ({ page }) => {
    await openBackupSection(page);

    // The backup sub-section heading must be present.
    await expect(page.getByText("Backup", { exact: true })).toBeVisible();

    // The Export button must be visible and enabled.
    await expect(
      page.getByRole("button", { name: /^export$/i }),
    ).toBeVisible();
  });

  test("clicking Export initiates a file download without a page error", async ({
    page,
    browserName,
  }) => {
    // Download interception is only reliable in Chromium; skip other engines
    // to avoid flakiness - the button-visibility test above covers presence.
    test.skip(
      browserName !== "chromium",
      "download assertion is Chromium-only",
    );

    const pageErrors: Error[] = [];
    page.on("pageerror", (err) => pageErrors.push(err));

    await openBackupSection(page);

    // Listen for the download event, then click Export.
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /^export$/i }).click(),
    ]);

    // The downloaded file must have the expected naming convention.
    expect(download.suggestedFilename()).toMatch(/^poke-memory-backup-\d{4}-\d{2}-\d{2}\.json$/);

    // No uncaught page errors must have occurred.
    expect(pageErrors).toHaveLength(0);
  });
});

test.describe("Backup section - import (#766)", () => {
  test("Import button is visible inside Data & backup", async ({ page }) => {
    await openBackupSection(page);

    await expect(
      page.getByRole("button", { name: /^import$/i }),
    ).toBeVisible();
  });

  test("importing a valid backup file shows a confirmation dialog then reloads", async ({
    page,
    browserName,
  }) => {
    // File-chooser interception is only reliable in Chromium.
    test.skip(
      browserName !== "chromium",
      "file-chooser interception is Chromium-only",
    );

    await openBackupSection(page);

    // Accept the window.confirm() that handleImport shows before applying.
    page.once("dialog", (dialog) => dialog.accept());

    // Trigger the hidden file input via the Import button and supply a
    // valid backup file constructed in memory.
    const [fileChooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: /^import$/i }).click(),
    ]);

    await fileChooser.setFiles({
      name: "poke-memory-backup-2026-01-01.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(MINIMAL_BACKUP)),
    });

    // handleImport calls window.location.reload() on confirmed import.
    // Await navigation to confirm the reload happened.
    await page.waitForURL("/settings");

    // After reload the settings page should still be intact.
    await expect(
      page.getByRole("heading", { level: 1, name: "Settings" }),
    ).toBeVisible();
  });

  test("importing an invalid file shows an error alert", async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "file-chooser interception is Chromium-only",
    );

    await openBackupSection(page);

    const [fileChooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: /^import$/i }).click(),
    ]);

    await fileChooser.setFiles({
      name: "not-a-backup.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ garbage: true })),
    });

    // An error message must appear without a confirmation dialog.
    // Scoped to the error text directly to avoid the Next.js route-announcer
    // <div role="alert"> that is always present in the DOM.
    await expect(
      page.getByText(/isn't a valid poke-memory backup/i),
    ).toBeVisible();
  });
});

test.describe("Backup - export then import round-trip (#766)", () => {
  test("exported backup can be re-imported (round-trip)", async ({
    page,
    browserName,
  }) => {
    // Full round-trip test: export a file, then import it back.
    // Only Chromium supports both download and file-chooser interception.
    test.skip(
      browserName !== "chromium",
      "download + file-chooser interception requires Chromium",
    );

    // Seed a single card so the export is non-trivial.
    await seedSessionIdb(page, {
      cards: [
        {
          id: 1,
          name: "Bulbasaur",
          spriteUrl: "/sprites/pokemon/1.png",
          cardType: "name",
          state: {
            stability: 0,
            difficulty: 0,
            elapsedDays: 0,
            scheduledDays: 0,
            reps: 0,
            lapses: 0,
            fsrsState: "new",
            dueDate: "2026-01-01",
            lastReview: null,
            firstSeen: null,
            learningStep: null,
            stepStartedAt: null,
          },
        },
      ],
      limits: {
        name: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
        evolution: { maxNewPerDay: 5, maxReviewsPerDay: 50 },
        reverse: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
        cry: { maxNewPerDay: 10, maxReviewsPerDay: 100 },
      },
    });

    await page.goto("/settings");
    await awaitSeedIdb(page);
    await expect(page.getByLabel("Loading settings")).toBeHidden();
    await page.getByRole("button", { name: /data & backup/i, exact: true }).click();

    // Step 1: Export - capture the downloaded file contents.
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /^export$/i }).click(),
    ]);
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
    }
    const exportedJson = Buffer.concat(chunks).toString("utf-8");
    const exportedBackup = JSON.parse(exportedJson) as Record<string, unknown>;

    // The exported file must be a valid backup structure.
    expect(exportedBackup.version).toBe(1);
    expect(typeof exportedBackup.exportedAt).toBe("string");
    expect(Array.isArray(exportedBackup.cards)).toBe(true);

    // Step 2: Import the exported file back.
    page.once("dialog", (dialog) => dialog.accept());

    const [fileChooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: /^import$/i }).click(),
    ]);

    await fileChooser.setFiles({
      name: download.suggestedFilename(),
      mimeType: "application/json",
      buffer: Buffer.from(exportedJson),
    });

    // Import accepted: page reloads back to /settings.
    await page.waitForURL("/settings");
    await expect(
      page.getByRole("heading", { level: 1, name: "Settings" }),
    ).toBeVisible();
  });
});

test.describe("Backup export failure - contrast and 320x700 125% text clearance (#2474)", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`keeps the full export error alert above the footer with >= 4.5:1 contrast at 320x700 125% text (${colorScheme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width: 320, height: 700 });
      // Hamburger nav renders the visible <footer> below the scroll region on mobile
      // (existing-user default and Settings -> Navigation -> Hamburger).
      await page.addInitScript(() => {
        const key = "poke-memory:settings:v1";
        const current = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, unknown>;
        localStorage.setItem(
          key,
          JSON.stringify({
            ...current,
            mobileNav: "hamburger",
            onboarding: {
              ...(typeof current.onboarding === "object" && current.onboarding !== null
                ? current.onboarding
                : {}),
              firstVisitOnboardingDismissed: true,
            },
          }),
        );
      });
      await seedIdb(page, {
        "poke-memory:review-session:v1": "{corrupt-json",
      });

      await page.goto("/settings");
      await awaitSeedIdb(page);
      await expect(page.getByLabel("Loading settings")).toBeHidden();

      // Simulate 125% text size (20px root font-size).
      await page.addStyleTag({ content: "html { font-size: 125% !important; }" });

      await page.getByRole("button", { name: /data & backup/i, exact: true }).click();
      const exportButton = page.getByRole("button", { name: /^export$/i });
      await exportButton.click();

      const alert = page.getByText(/couldn't read your saved progress/i);
      await expect(alert).toBeVisible();

      // 1. WCAG AA contrast check (>= 4.5:1 for small text) against effective opaque background.
      const contrast = await alert.evaluate((el) => {
        function parseRgb(colorStr: string): [number, number, number, number] {
          // Use a canvas 2d context so oklch()/color-mix()/rgb() all resolve to sRGB bytes.
          const canvas = document.createElement("canvas");
          canvas.width = 1;
          canvas.height = 1;
          const ctx = canvas.getContext("2d")!;
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = colorStr;
          ctx.fillRect(0, 0, 1, 1);
          const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
          return [r, g, b, a / 255];
        }
        function luminance([r, g, b]: [number, number, number, number]): number {
          const toLin = (c: number) => {
            const s = c / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
        }
        const fg = parseRgb(getComputedStyle(el).color);
        let bg: [number, number, number, number] = [255, 255, 255, 1];
        let cur: HTMLElement | null = el as HTMLElement;
        while (cur) {
          const c = parseRgb(getComputedStyle(cur).backgroundColor);
          if (c[3] > 0.99) {
            bg = c;
            break;
          }
          cur = cur.parentElement;
        }
        const l1 = luminance(fg);
        const l2 = luminance(bg);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      });
      expect(contrast).toBeGreaterThanOrEqual(4.5);

      // 2. Geometry clearance check: the full alert must clear the scroll-region
      //    clip and footer/bottom-nav without manual scrolling after clicking Export.
      await expect
        .poll(
          async () =>
            alert.evaluate((el) => {
              const rect = el.getBoundingClientRect();
              const scrollRegion = document.querySelector("[data-scroll-region]");
              let bottomLimit = window.innerHeight;
              if (scrollRegion) {
                bottomLimit = Math.min(bottomLimit, scrollRegion.getBoundingClientRect().bottom);
              }
              const footer = document.querySelector("footer");
              if (footer) {
                const style = getComputedStyle(footer);
                const r = footer.getBoundingClientRect();
                if (style.display !== "none" && style.visibility !== "hidden" && r.height > 0) {
                  bottomLimit = Math.min(bottomLimit, r.top);
                }
              }
              for (const nav of document.querySelectorAll("nav")) {
                const style = getComputedStyle(nav);
                const r = nav.getBoundingClientRect();
                if (
                  style.position === "fixed" &&
                  style.display !== "none" &&
                  style.visibility !== "hidden" &&
                  r.height > 0 &&
                  r.bottom >= window.innerHeight - 2
                ) {
                  bottomLimit = Math.min(bottomLimit, r.top);
                }
              }
              const hitEl = document.elementFromPoint(
                rect.left + Math.min(rect.width / 2, 40),
                rect.bottom - 2,
              );
              const obscuredPx = Math.max(0, Math.round(rect.bottom - bottomLimit));
              return {
                obscuredPx,
                hitInsideAlert: hitEl === el || el.contains(hitEl),
              };
            }),
          { timeout: 3000 },
        )
        .toEqual({
          obscuredPx: 0,
          hitInsideAlert: true,
        });
    });

    test(`keeps the full export error alert above the fixed bottom tab bar at 320x700 125% text (${colorScheme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width: 320, height: 700 });
      await seedIdb(page, {
        "poke-memory:review-session:v1": "{corrupt-json",
      });

      await page.goto("/settings");
      await awaitSeedIdb(page);
      await expect(page.getByLabel("Loading settings")).toBeHidden();
      await page.addStyleTag({ content: "html { font-size: 125% !important; }" });

      await page.getByRole("button", { name: /data & backup/i, exact: true }).click();
      const exportButton = page.getByRole("button", { name: /^export$/i });
      // Position the Export button just above the fixed bottom tab bar (worst-case tap position).
      await exportButton.evaluate((btn) => {
        const sr = document.querySelector("[data-scroll-region]");
        const bar = Array.from(document.querySelectorAll("nav")).find(
          (n) => getComputedStyle(n).position === "fixed",
        );
        if (!sr || !bar) return;
        const barTop = bar.getBoundingClientRect().top;
        const btnBottom = btn.getBoundingClientRect().bottom;
        sr.scrollTop += btnBottom - (barTop - 8);
      });
      await exportButton.click();

      const alert = page.getByText(/couldn't read your saved progress/i);
      await expect(alert).toBeVisible();

      await expect
        .poll(
          async () =>
            alert.evaluate((el) => {
              const rect = el.getBoundingClientRect();
              const bar = Array.from(document.querySelectorAll("nav")).find(
                (n) => getComputedStyle(n).position === "fixed",
              );
              const bottomLimit = bar ? bar.getBoundingClientRect().top : window.innerHeight;
              const hitEl = document.elementFromPoint(
                rect.left + Math.min(rect.width / 2, 40),
                rect.bottom - 2,
              );
              return {
                obscuredPx: Math.max(0, Math.round(rect.bottom - bottomLimit)),
                hitInsideAlert: hitEl === el || el.contains(hitEl),
              };
            }),
          { timeout: 3000 },
        )
        .toEqual({
          obscuredPx: 0,
          hitInsideAlert: true,
        });
    });
  }
});
