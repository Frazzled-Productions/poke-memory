## Why

`preview-upload.yml`'s `preview-e2e` job (check name `Preview auth specs`) runs `main`'s
`e2e/auth.spec.ts` against each pull request's preview version. Every spec in that file skipped
itself there: they all need the test-only mock-auth seam (#751), and `isMockAuthEnabled()` refuses
the seam in any production build, which the preview Worker is. So the job ran green and tested
nothing (upload run 44953395004 on the throwaway PR #2434 reported "12 skipped"), while the workflow
comment claimed "the rest of the auth specs run against the preview". Nothing in the file covered the
signed-out surfaces a preview can exercise.

Fixes: poke-memory #2435

## What Changes

- **`e2e/auth.spec.ts` gains the half that needs no seam.** Three signed-out specs: the nav offers
  Sign in and no signed-in control, the SignInSheet opens from it with all three doors, and starting
  a social sign-in calls this deployment's own `/api/auth/sign-in/social`, so the provider is sent
  back to this deployment's callback rather than a hard-coded production URL. They run on every
  deployment, the preview included; each skips itself when a deployment renders no auth trigger.
- **The `preview-e2e` job stops claiming the seam is on.** It no longer sets
  `NEXT_PUBLIC_E2E_AUTH_MOCK`: a `NEXT_PUBLIC_*` value is inlined at build time and the bundle it
  tests is built before the job runs, so a runner-side value could not reach it. The job's comments
  now say which half runs against the preview and which skips itself.
- **A guard test** in `scripts/workflows-no-backups.test.mjs` (the preview guard) fails if the job
  stops running `e2e/auth.spec.ts`, drops either project, sets the seam flag again, or loses the
  zero-tests-run guard (the `--add-reporter=json` run, the report file it writes, or the step that
  reads it). It reads those pins from the one step that runs the suite and checks that the guard
  step comes after it, so prose in a comment cannot satisfy them.
- **A zero-tests-run guard.** `scripts/check-playwright-ran.mjs` reads the run's JSON report and
  fails the job when no test ran, because Playwright exits 0 when every test skips itself. A count
  that is missing, negative or not a number also counts as nothing ran, so it fails closed rather
  than trusting a report it cannot read. The job writes that report (`--add-reporter=json` plus
  `PLAYWRIGHT_JSON_OUTPUT_FILE`, the file ignored in `.gitignore`) and runs the script as a
  `Fail if no auth spec ran` step, so a later edit that re-skips the whole suite fails the job
  instead of passing quietly. Its cases live in `scripts/check-playwright-ran.test.mjs`.
- **Docs**: `WORKFLOW.md` (the Preview upload rows and Mock-auth seam) and `docs/testing.md` say the
  signed-out half is what runs against the preview. The same rows lose two stale claims about
  `CLOUDFLARE_PREVIEW_API_TOKEN` ("none exists today", "not created yet"): it was created on
  21 November 2026 and the uploads of 21 and 23 November used it.

## Also touches

- **Review and quiz screens (home), Pokédex, Pasture, Stats, Journey, Settings, What's new:** no
  change, no app code changes.
- **Guest mode (localStorage):** no change. The new specs read guest-mode state, they never write it.
- **Cloud sync and D1 migrations:** no change. The preview job still never writes D1.
- **Superuser mode and QA-seed scenarios:** no change.
- **Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale):** no change; the new specs match English
  accessible names, as the rest of `e2e/` does.
- **Push notifications and the service worker (offline):** no change.
- **Sign-in:** the signed-out surfaces are now covered against a real deployment; no product code
  changes, and no change to the seam's activation rule.
- **Privacy notice and sub-processors:** no change.
- **Accessibility (keyboard, screen reader, reduced motion):** no change to the app; the new specs
  use `getByRole` and `getByLabel`, so they fail if an accessible name regresses.
- **README screenshots:** no change.
- **Changelog fragments and the release:** no fragment, because nothing user-visible changes: this is
  CI and test code only, like the earlier workflow-only changes.
- **CI and GitHub Actions:** the `preview-e2e` job in `preview-upload.yml`, the preview guard test
  in `scripts/workflows-no-backups.test.mjs`, the zero-tests-run guard
  (`scripts/check-playwright-ran.mjs` with its test), and the `.gitignore` entry for the report the
  job writes.

## Removes

- The `NEXT_PUBLIC_E2E_AUTH_MOCK: "1"` line from `preview-e2e`. It could never reach the prebuilt
  bundle, so it only implied the signed-in specs run against the preview when they cannot.

## Out of scope

- Running the signed-in mock-seam specs against a preview: they need a non-production build, and the
  preview Worker is a production build by design.
- Running any other `e2e/` spec against the preview (#829: the full suite against a remote preview
  chronically timed out, and guest-mode smoke is covered by the required `e2e-browser` check).
- Reviving `deploy.yml`'s old `preview-e2e` job or the Vercel `deployment_status` trigger that
  preceded it.

## Owner decisions relied on

- Fraser's ruling of 19 November 2026 (ops #610): the deploy guard, and where the preview's config
  and secrets may live.
- Fraser's ruling of 20 November 2026: the preview upload runs from `Preview`, admits only `main`,
  and never writes D1.
- Issue #2435 (12 December 2026) itself: it offers two fixes, run the subset that needs no seam or
  drop the job and correct the comment, and lists the subset first.

## Clarifications

- No grilling session: this change was built from issue #2435 by an agent worker, so there is no
  question-and-answer list. The one choice the issue leaves open (run the seam-free subset, or remove
  the job) is taken as the issue lists it first, and the acceptance criteria allow either.
