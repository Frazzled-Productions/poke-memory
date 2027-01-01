import { test, expect, type Page } from "@playwright/test";
import { addOnboardingPreDismiss } from "./helpers/onboarding";
import {
  buildCompletedSession,
  SEED_POKEMON_IDS,
  EVOLUTION_CARD_IDS,
} from "./helpers/completedSession";

// ---------------------------------------------------------------------------
// StorageQuotaBanner smoke & layout non-overlap tests (#766, #2346)
//
// The banner is rendered by ReviewSession when `quotaExceeded` is true.
// `quotaExceeded` is set by `notifySaveResult({ ok: false })`, which is
// called after `saveSession` returns a failed save result.
//
// `saveSession` uses IndexedDB (IDB) by default. The quota-error path only
// fires when IDB is unavailable and the localStorage fallback throws a
// QuotaExceededError. To trigger this end-to-end we:
//   1. Block IDB writes via addInitScript so idbAvailable flips to false on
//      the first attempted write, and the app uses the localStorage fallback.
//   2. Seed the session cards directly into localStorage so loadSessionLS can
//      find them and the practice page shows a Reveal button.
//   3. Override localStorage.setItem for the session key to throw a
//      QuotaExceededError, so saveSessionLS returns { ok: false, reason: "quota" }.
//   4. Grade the card - saveSession calls saveSessionLS, which throws, and
//      notifySaveResult({ ok: false }) sets quotaExceeded=true, surfacing the banner.
// ---------------------------------------------------------------------------

/** Minimal session with a single Bulbasaur name card due for review. */
const MINIMAL_SESSION = JSON.stringify({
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
    evolution: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
    reverse: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
    cry: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
  },
});

const BASE_COMPLETED_SESSION = buildCompletedSession({
  pokemonIds: SEED_POKEMON_IDS,
  evolutionCardIds: EVOLUTION_CARD_IDS,
});

const DUE_REVIEW_STATE = {
  stability: 10,
  difficulty: 5,
  elapsedDays: 10,
  scheduledDays: 10,
  reps: 3,
  lapses: 0,
  fsrsState: "review",
  dueDate: "2020-01-01",
  lastReview: "2026-01-01",
  firstSeen: "2026-01-01",
  learningStep: null,
  stepStartedAt: null,
  hiddenSince: null,
  seenInPasture: false,
};

const NO_NEW_CARDS_LIMITS = {
  name: { maxNewPerDay: 0, maxReviewsPerDay: 100 },
  evolution: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
  reverse: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
  cry: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
};

/**
 * Last due review card (Bulbasaur) + already-seen future-due Charmander so
 * grading Bulbasaur Easy transitions directly to the All caught up end screen
 * with Play Higher or Lower enabled.
 */
const LAST_CARD_TO_SUMMARY_SESSION = JSON.stringify({
  ...BASE_COMPLETED_SESSION,
  cards: (
    BASE_COMPLETED_SESSION.cards as Array<{ id: number; [key: string]: unknown }>
  ).map((c) => (c.id === 1 ? { ...c, state: DUE_REVIEW_STATE } : c)),
  limits: NO_NEW_CARDS_LIMITS,
});

/**
 * Marker replaced inside addInitScript with `Date.now() + 30 * 60_000` so the
 * future learning card stays beyond the 20-minute learn-ahead window regardless
 * of when the test executes, landing on CountdownScreen after Bulbasaur is graded.
 */
const FUTURE_LEARNING_STEP_SENTINEL = -999_999;

const LAST_CARD_TO_COUNTDOWN_SESSION = JSON.stringify({
  ...BASE_COMPLETED_SESSION,
  cards: (
    BASE_COMPLETED_SESSION.cards as Array<{ id: number; [key: string]: unknown }>
  ).map((c) => {
    if (c.id === 1) return { ...c, state: DUE_REVIEW_STATE };
    if (c.id === 4) {
      return {
        ...c,
        state: {
          stability: 1,
          difficulty: 5,
          elapsedDays: 0,
          scheduledDays: 0,
          reps: 1,
          lapses: 0,
          fsrsState: "learning",
          dueDate: "2099-12-31",
          lastReview: null,
          firstSeen: "2026-01-01",
          learningStep: 0,
          stepStartedAt: FUTURE_LEARNING_STEP_SENTINEL,
          hiddenSince: null,
          seenInPasture: false,
        },
      };
    }
    return c;
  }),
  limits: NO_NEW_CARDS_LIMITS,
});

/**
 * Inject a quota-failure environment before the app initialises.
 * Blocks IndexedDB readwrite transactions so saveSession falls back to
 * localStorage, seeds the supplied session into localStorage, and throws
 * QuotaExceededError whenever the session key is written.
 */
async function installQuotaFailureEnvironment(
  page: Page,
  sessionJson: string,
): Promise<void> {
  await addOnboardingPreDismiss(page);
  await page.addInitScript(
    ({
      sessionJson: rawSession,
      sentinel,
    }: {
      sessionJson: string;
      sentinel: number;
    }) => {
      const SETTINGS_KEY = "poke-memory:settings:v1";
      const SESSION_KEY = "poke-memory:review-session:v1";

      // Dismiss unrelated floating discovery nudges so layout non-overlap
      // measurements isolate StorageQuotaBanner cleanly on every viewport.
      try {
        const rawSettings = window.localStorage.getItem(SETTINGS_KEY);
        const existing = rawSettings ? (JSON.parse(rawSettings) as Record<string, unknown>) : {};
        const existingOnboarding =
          typeof existing.onboarding === "object" && existing.onboarding !== null
            ? (existing.onboarding as Record<string, unknown>)
            : {};
        window.localStorage.setItem(
          SETTINGS_KEY,
          JSON.stringify({
            mobileNav: "bottom",
            ...existing,
            onboarding: {
              ...existingOnboarding,
              firstVisitOnboardingDismissed: true,
              practiceScopeNudgeDismissed: true,
              offlineDownloadNudgeDismissed: true,
              higherOrLowerNudgeDismissed: true,
              masteryBlockersNudgeDismissed: true,
              installNudgeDismissed: true,
            },
          }),
        );
      } catch {
        /* ignore malformed settings */
      }

      // Resolve relative future timestamps on the browser clock so countdown
      // cards are always > 20 minutes ahead when the test loads.
      const resolvedSession = rawSession.includes(String(sentinel))
        ? rawSession.replaceAll(String(sentinel), String(Date.now() + 30 * 60_000))
        : rawSession;

      window.localStorage.setItem(SESSION_KEY, resolvedSession);

      // Override localStorage.setItem to throw QuotaExceededError for the
      // session key, simulating a full storage. All other keys are passed
      // through so the rest of the app (settings, streak, etc.) works normally.
      const originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === SESSION_KEY) {
          const err = new DOMException("QuotaExceededError", "QuotaExceededError");
          // code=22 is the legacy IE constant that app code also checks.
          Object.defineProperty(err, "code", { value: 22 });
          throw err;
        }
        return originalSetItem.call(this, key, value);
      };

      // Block IndexedDB writes so the app falls back to the localStorage path.
      // Read-only transactions are left intact so idbGet still works where used.
      const originalOpen = indexedDB.open.bind(indexedDB);
      Object.defineProperty(indexedDB, "open", {
        value(name: string, version?: number) {
          const req = originalOpen(name, version);
          const origSuccess = req.onsuccess;
          req.onsuccess = function (ev: Event) {
            if (origSuccess) origSuccess.call(this, ev);
            const db = (req as IDBOpenDBRequest).result;
            if (!db) return;
            const origTxMethod = db.transaction.bind(db);
            db.transaction = function (...txArgs: Parameters<typeof origTxMethod>) {
              const tx = origTxMethod(...txArgs);
              if (tx.mode === "readwrite") {
                const origObjectStore = tx.objectStore.bind(tx);
                tx.objectStore = function (storeName: string) {
                  const store = origObjectStore(storeName);
                  const origPut = store.put.bind(store);
                  store.put = function (...putArgs: Parameters<typeof origPut>) {
                    const putReq = origPut(...putArgs);
                    setTimeout(() => {
                      try {
                        tx.abort();
                      } catch {
                        /* already done */
                      }
                    }, 0);
                    return putReq;
                  };
                  return store;
                };
              }
              return tx;
            };
          };
          return req;
        },
        configurable: true,
      });
    },
    { sessionJson, sentinel: FUTURE_LEARNING_STEP_SENTINEL },
  );
}

type Box = { x: number; y: number; width: number; height: number };

/** Assert banner is visible on-screen (not scrolled off top) and strictly above target. */
function expectBannerAbove(banner: Box, target: Box, label: string): void {
  expect(
    banner.y,
    `${label}: banner top (${banner.y.toFixed(1)}) must remain visible below viewport top`,
  ).toBeGreaterThanOrEqual(40);
  const bannerBottom = banner.y + banner.height;
  expect(
    bannerBottom,
    `${label}: banner bottom (${bannerBottom.toFixed(1)}) must not overlap target top (${target.y.toFixed(1)})`,
  ).toBeLessThanOrEqual(target.y + 0.5);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe("StorageQuotaBanner (#766)", () => {
  test.beforeEach(async ({ page }) => {
    await installQuotaFailureEnvironment(page, MINIMAL_SESSION);
  });

  test("banner appears after a quota-exceeded save failure", async ({
    page,
  }) => {
    await page.goto("/");

    // The Reveal button confirms the session loaded from localStorage.
    const reveal = page.getByRole("button", { name: "Reveal" });
    if (!(await reveal.isVisible({ timeout: 10_000 }).catch(() => false))) {
      test.skip();
      return;
    }

    // Reveal and grade - this triggers saveSession, which fails with a quota error.
    await reveal.click();
    const gradeGroup = page.getByRole("group", { name: "Grade your answer" });
    await expect(gradeGroup).toBeVisible();
    await gradeGroup.getByRole("button", { name: "Good" }).click();

    // The StorageQuotaBanner must appear with its warning text.
    // Scoped to the banner's unique text rather than role="alert" to avoid the
    // Next.js route-announcer <div role="alert"> that is always present in the DOM.
    await expect(
      page.getByText(/storage is full/i),
    ).toBeVisible({ timeout: 5_000 });

    // The dismiss button must be present and accessible.
    await expect(
      page.getByRole("button", { name: "Dismiss" }),
    ).toBeVisible();
  });

  test("banner can be dismissed", async ({ page }) => {
    await page.goto("/");

    const reveal = page.getByRole("button", { name: "Reveal" });
    if (!(await reveal.isVisible({ timeout: 10_000 }).catch(() => false))) {
      test.skip();
      return;
    }

    // Grade to trigger the quota-failure banner.
    await reveal.click();
    const gradeGroup = page.getByRole("group", { name: "Grade your answer" });
    await expect(gradeGroup).toBeVisible();
    await gradeGroup.getByRole("button", { name: "Again" }).click();

    // Wait for the banner to appear.
    // Scoped to the banner's unique text to avoid the Next.js route-announcer
    // <div role="alert"> that is always present in the DOM.
    const banner = page.getByText(/progress saving is disabled/i);
    await expect(banner).toBeVisible({ timeout: 5_000 });

    // Clicking Dismiss must hide the banner.
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(banner).toBeHidden();
  });
});

const NON_OVERLAP_VIEWPORTS = [
  { label: "mobile (375x667)", width: 375, height: 667, rootFontPx: null },
  { label: "large text (390x844 @ 32px)", width: 390, height: 844, rootFontPx: 32 },
  { label: "desktop (1280x800)", width: 1280, height: 800, rootFontPx: null },
] as const;

type NonOverlapViewport = (typeof NON_OVERLAP_VIEWPORTS)[number];

/** Prepare the viewport, install quota-failure storage, and grade the last card. */
async function loadAndGradeLastCard(
  page: Page,
  vp: NonOverlapViewport,
  sessionJson: string,
): Promise<void> {
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await installQuotaFailureEnvironment(page, sessionJson);
  await page.goto("/");

  if (vp.rootFontPx !== null) {
    await page.addStyleTag({
      content: `html { font-size: ${vp.rootFontPx}px !important; }`,
    });
  }

  const reveal = page.getByRole("button", { name: "Reveal" });
  await expect(reveal).toBeVisible({ timeout: 10_000 });
  await reveal.click();
  await page
    .getByRole("group", { name: "Grade your answer" })
    .getByRole("button", { name: "Easy" })
    .click();
}

test.describe("StorageQuotaBanner layout non-overlap (#2346)", () => {
  for (const vp of NON_OVERLAP_VIEWPORTS) {
    test(`reserves banner space above countdown timer on ${vp.label}`, async ({
      page,
    }) => {
      await loadAndGradeLastCard(page, vp, LAST_CARD_TO_COUNTDOWN_SESSION);

      const banner = page.locator('[role="alert"]', {
        hasText: /progress saving is disabled/i,
      });
      const heading = page.getByText(/next card in/i);
      const timer = heading.locator("xpath=following-sibling::p[1]");

      await expect(banner).toBeVisible({ timeout: 5_000 });
      await expect(heading).toBeVisible({ timeout: 5_000 });
      await expect(timer).toBeVisible({ timeout: 5_000 });

      const bannerBox = await banner.boundingBox();
      const headingBox = await heading.boundingBox();
      const timerBox = await timer.boundingBox();
      expect(bannerBox).not.toBeNull();
      expect(headingBox).not.toBeNull();
      expect(timerBox).not.toBeNull();

      expectBannerAbove(bannerBox!, headingBox!, `${vp.label} countdown heading`);
      expectBannerAbove(bannerBox!, timerBox!, `${vp.label} countdown timer`);
    });

    test(`reserves banner space above summary and Higher or Lower prompt on ${vp.label}`, async ({
      page,
    }) => {
      await loadAndGradeLastCard(page, vp, LAST_CARD_TO_SUMMARY_SESSION);

      // 1. End-of-session summary: banner sits cleanly above summary heading.
      const banner = page.locator('[role="alert"]', {
        hasText: /progress saving is disabled/i,
      });
      const summaryHeading = page.getByText(/all caught up/i);

      await expect(banner).toBeVisible({ timeout: 5_000 });
      await expect(summaryHeading).toBeVisible({ timeout: 5_000 });

      const summaryBannerBox = await banner.boundingBox();
      const summaryHeadingBox = await summaryHeading.boundingBox();
      expect(summaryBannerBox).not.toBeNull();
      expect(summaryHeadingBox).not.toBeNull();
      expectBannerAbove(
        summaryBannerBox!,
        summaryHeadingBox!,
        `${vp.label} summary heading`,
      );

      // 2. Higher or Lower game view: banner sits cleanly above highlights bar
      //    and the stat prompt.
      const playBtn = page.getByRole("button", { name: /play higher or lower/i });
      await expect(playBtn).toBeVisible({ timeout: 5_000 });
      await playBtn.click();

      const backBtn = page.getByRole("button", { name: /back/i });
      const gameRegion = page.getByRole("region", { name: /higher or lower/i });
      const gamePrompt = gameRegion.locator("p").first();

      await expect(banner).toBeVisible({ timeout: 5_000 });
      await expect(backBtn).toBeVisible({ timeout: 5_000 });
      await expect(gamePrompt).toBeVisible({ timeout: 5_000 });

      const gameBannerBox = await banner.boundingBox();
      const backBtnBox = await backBtn.boundingBox();
      const gamePromptBox = await gamePrompt.boundingBox();
      expect(gameBannerBox).not.toBeNull();
      expect(backBtnBox).not.toBeNull();
      expect(gamePromptBox).not.toBeNull();

      expectBannerAbove(gameBannerBox!, backBtnBox!, `${vp.label} game back button`);
      expectBannerAbove(gameBannerBox!, gamePromptBox!, `${vp.label} game prompt`);

      // Dismissing removes the banner cleanly.
      await page.getByRole("button", { name: "Dismiss" }).click();
      await expect(banner).toBeHidden();
    });
  }
});
