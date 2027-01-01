/**
 * E2E timing assertion for grade->next-card visible swap (#1191, #2364).
 *
 * PRs #1194 and #1195 moved the visible card swap (setCards, setRevealed) to
 * fire *before* persistence awaits, capped the decode-ahead at 150 ms, and
 * introduced the `waitForAudioOnGrade` setting. The unit-test suite asserts
 * the ordering is correct, and this spec locks in both the non-blocking
 * swap-before-persistence order and wall-clock steady-state responsiveness at
 * the e2e level.
 *
 * Design choices:
 *   - chromium only: mobile-safari has too much CI variance for sub-second
 *     wall-clock assertions. One engine is sufficient to catch a regression
 *     where the reorder is undone.
 *   - `serviceWorkers: "block"` + `waitForLoadState("networkidle")` before
 *     measuring (#2364): in a fresh Playwright context against `next start`
 *     (HTTP/1.1, 6 concurrent connections per origin), the Service Worker's
 *     first-visit install immediately downloads ~75 precache assets (~3.7 MB)
 *     and the initial `SpritePreloader` burst occupies image decoding for
 *     ~1.3 s. Grading immediately on first `Reveal` starved `decodeSpriteUrls`
 *     into hitting its 150 ms `DECODE_GRADE_TIMEOUT_MS` ceiling on every
 *     single sample (turning a ~20 ms swap into ~180 ms locally and 329 ms on
 *     4-worker CI runners). Blocking SW install and waiting for initial boot
 *     network activity to settle isolates steady-state grade->swap latency.
 *   - `MutationObserver` + inter-grade persistence settle (#2364): resolves
 *     on the exact microtask React commits the next card's enabled `Reveal`
 *     button (no 16 ms `setTimeout` polling jitter), and waits for the
 *     background `poke-memory:grade-log-appended` event *after* recording
 *     `swapMs` so card `i`'s persistence cascade never contaminates card
 *     `i + 1`. Also asserts `swapMs < gradeLogPersistedMs` on every
 *     steady-state sample, directly proving persistence does not block the
 *     visible swap regardless of runner speed.
 *   - 7 samples collected, first 2 discarded as warm-up (#1299), keeping the
 *     250 ms median and 600 ms max guards on the 5 steady-state samples.
 */
import { test, expect } from "@playwright/test";
import {
  seedSessionIdb,
  awaitSeedIdb,
} from "./helpers/seedIdb";
import {
  buildCompletedSession,
  SEED_POKEMON_IDS,
  EVOLUTION_CARD_IDS,
} from "./helpers/completedSession";

// ---------------------------------------------------------------------------
// Session fixture: all known cards future-due so hydrateSession adds nothing,
// then override eight name cards (ids 1-8) to be past-due review cards. Seven
// are graded in the measurement loop (first two are warm-up, discarded before
// computing the median); the eighth stays on the queue so the seventh grade
// reveals the next card rather than ending the session.
// ---------------------------------------------------------------------------

const DUE_CARD_IDS = [1, 2, 3, 4, 5, 6, 7, 8];

const REVIEW_DUE_STATE = {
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
} as const;

const baseSession = buildCompletedSession({
  pokemonIds: SEED_POKEMON_IDS,
  evolutionCardIds: EVOLUTION_CARD_IDS,
});

/** Session with eight past-due name cards; seven are graded in the loop (first two are warm-up), the eighth prevents session-end on the last grade. */
const SESSION_WITH_EIGHT_DUE_NAME_CARDS = {
  ...baseSession,
  cards: (baseSession.cards as Array<{ id: number; [key: string]: unknown }>).map(
    (c) =>
      DUE_CARD_IDS.includes(c.id)
        ? { ...c, state: { ...REVIEW_DUE_STATE } }
        : c,
  ),
  limits: {
    // Allow up to 100 reviews per day across name cards; disable other types
    // so only name cards enter the session. This prevents evolution/reverse
    // cards from appearing mid-measurement and changing the swap path.
    name: { maxNewPerDay: 0, maxReviewsPerDay: 100 },
    evolution: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
    reverse: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
    cry: { maxNewPerDay: 0, maxReviewsPerDay: 0 },
  },
};

// ---------------------------------------------------------------------------
// Settings written to localStorage before the page loads:
//
//   waitForAudioOnGrade: false - opt into the fast swap path (#1191)
//   playCryOnReveal: false - no audio queued; nothing to wait for
//   speakNameOnReveal: false
//   playCryOnAnswer: false
//   speakNameOnAnswer: false
//   evolutionCardsEnabled: false
//   cryCardsEnabled: false
//   maxNewPerDay: 0 - no new cards introduced mid-session
//   maxReviewsPerDay: 100 - high daily cap so session never stalls
//   mobileNav: "bottom" - avoids the hamburger-nav migration default
//
// nameCardsEnabled and reverseCardsEnabled were removed in #1234.
// Name and reverse cards are now always on - omit these stale fields.
// ---------------------------------------------------------------------------
const TIMING_SETTINGS = {
  waitForAudioOnGrade: false,
  playCryOnReveal: false,
  speakNameOnReveal: false,
  playCryOnAnswer: false,
  speakNameOnAnswer: false,
  evolutionCardsEnabled: false,
  cryCardsEnabled: false,
  maxNewPerDay: 0,
  maxReviewsPerDay: 100,
  mobileNav: "bottom",
  onboarding: { firstVisitOnboardingDismissed: true },
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Compute the median of a sorted (or unsorted) array of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

type GradeSample = {
  swapMs: number;
  gradeLogPersistedMs: number;
};

// ---------------------------------------------------------------------------
// Spec
// ---------------------------------------------------------------------------

test.describe("Grade->next-card swap timing (#1191)", () => {
  // Chromium only - mobile-safari CI variance is too high for sub-second
  // assertions. This mirrors the pattern in keyboard-review.spec.ts.
  test.skip(({ browserName }) => browserName !== "chromium", "chromium only");

  // Block first-visit Service Worker precache downloads (~75 assets over
  // HTTP/1.1 to `next start`) so background SW installation does not starve
  // next-card sprite decodes into the 150 ms timeout (#2364).
  test.use({ serviceWorkers: "block" });

  test.beforeEach(async ({ page }) => {
    // Register settings before the session seed so the onboarding flag
    // lands in the same localStorage key as the rest of the settings.
    await page.addInitScript((settings: Record<string, unknown>) => {
      localStorage.setItem(
        "poke-memory:settings:v1",
        JSON.stringify(settings),
      );
    }, TIMING_SETTINGS as unknown as Record<string, unknown>);

    // Seed the session AFTER settings so IdbMigration.tsx skips the
    // localStorage read and never overwrites our IDB payload.
    await seedSessionIdb(page, SESSION_WITH_EIGHT_DUE_NAME_CARDS);
  });

  test("median grade->next-card swap time is under 250 ms across five steady-state review cards", async ({
    page,
  }) => {
    await page.goto("/");
    await awaitSeedIdb(page);

    // Wait for the first card to be ready - the Reveal button is the canonical
    // "session active" indicator.
    const reveal = page.getByRole("button", { name: "Reveal" });
    await expect(reveal).toBeVisible({ timeout: 15_000 });

    // Wait for initial boot chunks and SpritePreloader's cold-start burst to
    // finish so steady-state grades are not measured inside first-load network
    // congestion (#2364).
    await page.waitForLoadState("networkidle");

    const gradeGroup = page.getByRole("group", { name: "Grade your answer" });
    // Collect 7 samples: the first 2 are warm-up (JIT + initial decode cache)
    // and are discarded before computing the median. The remaining 5
    // steady-state samples are checked for both swap-before-persistence order
    // and wall-clock bounds (#1299, #2364).
    const TOTAL_SAMPLES = 7;
    const WARMUP_COUNT = 2;
    const allSamples: GradeSample[] = [];

    for (let i = 0; i < TOTAL_SAMPLES; i++) {
      // Reveal the current card.
      await expect(reveal).toBeVisible({ timeout: 10_000 });
      await reveal.click();
      await expect(gradeGroup).toBeVisible({ timeout: 5_000 });

      // Measure inside the page context so there is no IPC round-trip
      // inflating the numbers. MutationObserver resolves in the exact
      // microtask React commits the next card's Reveal button, and we wait for
      // background persistence (`poke-memory:grade-log-appended`) afterwards
      // so the next iteration starts on an idle persistence chain.
      const sample = await page.evaluate(async (): Promise<GradeSample> => {
        const gradeGroupEl = document.querySelector(
          '[role="group"][aria-label="Grade your answer"]',
        );
        if (!gradeGroupEl) throw new Error("Grade group not found in page");

        const goodBtn = Array.from(
          gradeGroupEl.querySelectorAll("button"),
        ).find((b) => b.textContent?.trim().startsWith("Good"));
        if (!goodBtn) throw new Error('"Good" button not found in grade group');

        let gradeLogPersistedMs: number | null = null;
        let resolvePersisted!: () => void;
        const persistedPromise = new Promise<void>((resolve) => {
          resolvePersisted = resolve;
        });

        const t0 = performance.now();
        const onGradeLogAppended = () => {
          if (gradeLogPersistedMs === null) {
            gradeLogPersistedMs = performance.now() - t0;
            resolvePersisted();
          }
        };
        window.addEventListener("poke-memory:grade-log-appended", onGradeLogAppended);

        try {
          const swapMs = await new Promise<number>((resolve, reject) => {
            const timeoutId = setTimeout(() => {
              observer.disconnect();
              reject(new Error("Timed out waiting for Reveal button after grade"));
            }, 5_000);

            const check = () => {
              const revealBtn = Array.from(document.querySelectorAll("button")).find(
                (b) =>
                  b.textContent?.trim() === "Reveal" &&
                  !(b as HTMLButtonElement).disabled,
              );
              if (revealBtn) {
                clearTimeout(timeoutId);
                observer.disconnect();
                resolve(performance.now() - t0);
              }
            };

            const observer = new MutationObserver(check);
            observer.observe(document.body, {
              childList: true,
              subtree: true,
              attributes: true,
              attributeFilter: ["disabled"],
            });

            (goodBtn as HTMLButtonElement).click();
            check();
          });

          // Wait for background persistence to finish before returning so the
          // next grade does not compete with this grade's saveSession / IDB write.
          await Promise.race([
            persistedPromise,
            new Promise<void>((_, reject) =>
              setTimeout(
                () => reject(new Error("Timed out waiting for background grade persistence")),
                5_000,
              ),
            ),
          ]);

          return {
            swapMs,
            gradeLogPersistedMs: gradeLogPersistedMs ?? performance.now() - t0,
          };
        } finally {
          window.removeEventListener("poke-memory:grade-log-appended", onGradeLogAppended);
        }
      });

      allSamples.push(sample);
    }

    const steadySamples = allSamples.slice(WARMUP_COUNT);
    const steadySwapMs = steadySamples.map((s) => s.swapMs);
    const med = median(steadySwapMs);
    const max = Math.max(...steadySwapMs);

    console.log(
      `[grade-timing] all swapMs: [${allSamples.map((s) => s.swapMs.toFixed(1)).join(", ")}] ms` +
        ` | persistedMs: [${allSamples.map((s) => s.gradeLogPersistedMs.toFixed(1)).join(", ")}] ms` +
        ` | steady-state: [${steadySwapMs.map((s) => s.toFixed(1)).join(", ")}] ms` +
        ` | median: ${med.toFixed(1)} ms` +
        ` | max: ${max.toFixed(1)} ms`,
    );

    // Deterministic #1191 ordering guard: on every steady-state grade, the
    // visible card swap must commit BEFORE background persistence completes.
    for (const [idx, s] of steadySamples.entries()) {
      expect(
        s.swapMs,
        `Steady-state sample ${idx} swapped at ${s.swapMs.toFixed(1)} ms after persistence ` +
          `(${s.gradeLogPersistedMs.toFixed(1)} ms) - visible swap must precede persistence`,
      ).toBeLessThan(s.gradeLogPersistedMs);
    }

    // Median guard: catches a regression that re-adds blocking latency to the
    // grade critical path. With SW precache blocked and initial networkidle
    // settled, steady-state swaps run in ~20-40 ms locally, giving wide
    // headroom under shared CI runners while keeping the 250 ms bar intact.
    expect(
      med,
      `Median steady-state swap time (${med.toFixed(0)} ms) exceeded 250 ms threshold. ` +
        `All samples (warm-up first): [${allSamples.map((s) => s.swapMs.toFixed(0)).join(", ")}] ms`,
    ).toBeLessThan(250);

    // Max guard: catches a single pathological outlier on the steady-state path.
    expect(
      max,
      `Max steady-state swap time (${max.toFixed(0)} ms) exceeded 600 ms threshold. ` +
        `All samples (warm-up first): [${allSamples.map((s) => s.swapMs.toFixed(0)).join(", ")}] ms`,
    ).toBeLessThan(600);
  });
});
