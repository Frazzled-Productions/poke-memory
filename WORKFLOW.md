# Workflow

> ## ⚠️ Partly historical as of 2026-08-16
>
> The **fourteen Claude-driven GitHub Actions workflows were removed** on 2026-08-16:
> `auto-issue`, `auto-pr`, `auto-review`, `auto-resolve`, `auto-retro`,
> `auto-retro-harvest`, `auto-backlog-groom`, `auto-deep-audit`,
> `auto-workflow-suggest`, `auto-app-suggest`, `auto-codequality-suggest`,
> `issue-overlap-scan`, `settings-coverage-audit`, and `auto-digest-fanout`
> (whose four digest producers had all gone).
>
> Agent automation then moved to a Mac-local loop (Porter, `Frazzled-Productions/frazzled-loop`).
> Porter was retired in September 2026 and its repo archived on 2026-10-14 (ops decision 0010
> update); agent work now runs from interactive Claude Code sessions.
>
> **What this means for this document.** Everything below describing genuine CI
> (`ci`, `coverage`, `e2e`, `codeql`, `visual-regression`, the policy and drift
> gates), the qa-to-main promotion, and the issue conventions is **still current**.
> Everything describing the `auto-*` workflows, the `/go` `/fix` `/continue`
> comment commands, the digest fan-out, and the states they drove is **historical**:
> those triggers no longer exist and nothing responds to them.
>
> This banner is deliberate rather than a rewrite. Describing the replacement
> process would mean inventing one before it has been decided, and a confidently
> wrong process map is worse than an honestly dated one.
>
> The **GitHub Actions catalog** has since been pruned to the workflows that still
> exist (#2020 / #2022): the removed ones, plus the two dead autofix workflows,
> are listed once under [Removed workflows](#removed-workflows).

This is the **process map** for poke-memory - how work flows through this repo end-to-end. It covers the sub-agent roster, orchestration playbook, GitHub Actions catalog, issue lifecycle, build gates, and retrospectives.

For implementation conventions (caching, SRS, PokéAPI integration, file ownership), see [AGENTS.md](AGENTS.md).

**Update rule:** update this file in the same commit that changes a workflow, automation, or orchestration behavior - no separate docs-only commit.

---

## Sub-agent roster

Custom agents live in `.claude/agents/`. Invoke via the Agent tool with `subagent_type: "<name>"`.

| Agent | Role | Read-only? |
|---|---|---|
| [planner](.claude/agents/planner.md) | Designs implementation plans; surfaces unknowns before any code is written; runs the pre-flight staleness (#1322), AC-quality (#1321), centralisation, and testability + first-contact UX (#1276) checks before drafting a plan | Yes |
| [next16-expert](.claude/agents/next16-expert.md) | Next.js 16 API, caching, routing, rendering questions | Yes |
| [pokeapi-expert](.claude/agents/pokeapi-expert.md) | PokéAPI endpoint selection, schemas, caching strategy - low-frequency: the dataset is build-time-seeded, so invoke only when changing the seed script or adding a data category | Yes |
| [srs-expert](.claude/agents/srs-expert.md) | Spaced-repetition algorithm design and scheduler-code review (data-coder implements) | No |
| [d1-expert](.claude/agents/d1-expert.md) | Schema and authorisation design for persisted user data on Cloudflare D1 (migrations in `db/d1/migrations/`, the per-user scope helper `lib/db/scope.ts`, cross-user queries in `lib/db/system.ts`, Better Auth tables; currently FSRS scheduling state on `card_reviews`, plus `streak_days`, `user_settings`, `grade_log`) | Yes |
| [researcher](.claude/agents/researcher.md) | Generalist investigation that doesn't fit a specialist | Yes |
| [ui-coder](.claude/agents/ui-coder.md) | Pages, layouts, components, styling | No |
| [data-coder](.claude/agents/data-coder.md) | API routes, Server Actions, persistence, integrations | No |
| [playwright](.claude/agents/playwright.md) | E2E smoke tests after user-facing changes; owns `e2e/**` | No |
| [code-reviewer](.claude/agents/code-reviewer.md) | Independent diff review at the end of a change, including synchronous-scale perf-budget impact (count of items processed synchronously, module-load JSON parses) - see #1234 / #1263 - acceptance-criteria coverage cross-checked against the linked issue's body (resolved via `closes/fixes/resolves #N` in PR body, branch name, or commit messages, with an uncovered criterion raised as a Blocker, closing the partial-scope gap surfaced by #1259 / #1260), and a fragmentation check that raises any new direct field access on a domain concept (`p.displayName`, inline date formatting, ad-hoc mastery check, inline class-name literal) as a Blocker tagged "fragmentation" - see #1328 and AGENTS.md "Single source of truth for shared concepts" | Yes |
| [privacy-expert](.claude/agents/privacy-expert.md) | Data-protection / compliance advice - GDPR/UK-GDPR controller obligations, Children's Code, PECR/cookies, privacy notice + Terms drafting, DPIA upkeep, sub-processor classification | Yes |
| [i18n-expert](.claude/agents/i18n-expert.md) | Multi-locale design - `pokemonNameLocale` vs. `appLocale`, transliteration sources (rōmaji, pinyin), message catalogs, `next-intl` routing, locale-aware sync, `<lang>` placement, adding a new locale | Yes |
| [ux-advisor](.claude/agents/ux-advisor.md) | Information architecture, feature discoverability, onboarding patterns, empty/locked-state design, accessibility - invoked on the brief for any change adding a user-facing feature or changing how something is displayed/discovered; advises, `ui-coder` implements | Yes |
| [workflow-expert](.claude/agents/workflow-expert.md) | Mandatory review on EVERY GitHub Actions / orchestration change - idempotency markers, fork-PR and author guards, required-check names | Yes |

---

## File ownership

Moved out of `AGENTS.md` (2026-10-14). Default routing for which agent edits what.

| Path | Owner |
|---|---|
| `app/**/page.tsx`, `app/**/layout.tsx`, `app/**/loading.tsx`, `app/**/error.tsx` | ui-coder |
| `components/**` | ui-coder |
| `app/api/**` | data-coder |
| `lib/**` | data-coder |
| `db/**` | data-coder |
| Server Actions | data-coder (implementation), ui-coder (call sites) |
| SRS scheduler | srs-expert designs the algorithm; data-coder implements + persists |
| PokéAPI integration | pokeapi-expert designs endpoints/caching; data-coder implements |
| D1 schema / scope helper (`db/d1/migrations/`, `lib/db/**`) | d1-expert designs; data-coder implements |
| Privacy notice / Terms / `docs/` compliance files (`dpia.md`, `childrens-code-assessment.md`, `cookies-pecr.md`); any third-party SDK/service install that could collect, transmit, or log personal data (analytics, error monitoring, messaging, A/B testing) | privacy-expert advises (read-only); ui-coder edits the `/privacy` and `/terms` pages, orchestrator edits the `docs/` compliance files |
| Multi-locale work (`pokemonNameLocale`, `appLocale`, transliteration, message catalogs, locale routing, locale-aware sync, adding a new locale) | i18n-expert advises (read-only); data-coder implements settings/sync/seed changes, ui-coder implements rendering, catalogs, and `<lang>` placement |
| Onboarding / discoverability surfaces (`components/onboarding/**`, empty states, locked-state UI, first-contact flows, nav affordances) | ux-advisor advises (read-only); ui-coder implements |
| `README.md`, `CHANGELOG.md` | orchestrator - updated inline as part of each commit, no specialist agent |
| `e2e/**` | playwright |
| `.github/workflows/**` | workflow-expert review on EVERY change, no mechanical-change exception (complexity is not the gate, YAML's silent-failure mode is - #1859/#1815/#1806); orchestrator (edits) |
| `.claude/agents/**` | workflow-expert (review); orchestrator (edits) |

**Cross-layer fixes.** Default routing, not a hard wall: `ops/standards/process.md` → File-ownership pattern (#1125). Worked example: a `ui-coder` finding the root cause in `lib/` touches the helper in the same change (#1117 / #1121).

---

## Orchestration playbook

The main agent (Claude in the user's session) orchestrates. Coder agents do not call other agents directly - they receive research findings via the prompt.

Standard flow for non-trivial work:

1. **Plan** - invoke `planner`. It surfaces unknowns tagged as `[EXPERT-RESEARCH]`, `[USER-DECISION + RESEARCH]`, or `[USER-DECISION]`.
2. **Research in parallel** - dispatch specialists (`next16-expert`, `pokeapi-expert`, `srs-expert`, `researcher`) in a single message when their questions are independent. Fold answers into the plan.
3. **Implement** - invoke `ui-coder` and/or `data-coder` with full context (research findings + spec). Run in parallel when their work is independent. **Multi-surface decomposition gate:** a `ui-coder` brief covering 3+ distinct UI surfaces, a locale-by-state matrix on more than one surface, or a new e2e spec alongside surface work must be split into sequential per-surface agents - the hard pre-dispatch check lives in `.claude/agents/ui-coder.md` (#1766/#1767).
4. **E2E** - if the change is user-facing, invoke `playwright` to add or update E2E smoke tests. Pass the diff summary and affected pages.
5. **Review** - invoke `code-reviewer` at the end. Iterate on its punch list.

**When to skip the planner.** Step 1 is skippable. Skip the `planner` invocation when *all* of the following hold:

- the issue body names the **exact files** to change;
- it names **specific line numbers or line ranges** (or an equivalently precise anchor - a named symbol, a single config key);
- it states the **expected outcome** concretely enough to write acceptance criteria from directly;
- there are **zero open design questions** - nothing the planner would tag `[EXPERT-RESEARCH]`, `[USER-DECISION]`, or `[USER-DECISION + RESEARCH]`.

When every box is ticked the issue *is* the plan and a planner round-trip would return precisely what the issue already says - validated by 49 consecutive retros. If any box is unticked (a file is unnamed, an outcome is fuzzy, a design choice is open), run the planner. Implement directly only against an issue that meets the full checklist.

**Planner-skip decision tree (#1248).** A simpler yes/no version of the checklist above, for quick triage:

**Skip the planner when the issue body already contains:**
- Root cause (what is broken and why)
- Fix location (file path or function)
- Fix direction (how the change should work)
- Testable acceptance criteria (what the change should achieve)

If any of the four is missing, run the planner. If all four are present, go straight to implement.

**Record the skip.** When skipping the planner, the orchestrator posts a one-line comment on the issue - `<!-- planner-skipped: <reason> -->` - so the decision is auditable at retro time without a planner round-trip (#1856). Full criteria and the template live in `.claude/agents/planner.md` under "Skip criteria and recording".

When *not* to use a sub-agent: small one-off edits, single-file changes, or anything where the round-trip cost outweighs the value.

**Hard rule - `workflow-expert` reviews EVERY `.github/workflows/**` change.** No exception for mechanical-looking edits: complexity is not the gate, YAML's silent-failure mode is. Three separate incidents (#1859, #1815, #1806) came from bypassing the review because a change "looked mechanical". Additionally, for any change that involves marker-based dedup (HTML-comment idempotency markers) or GitHub search-index lookups, invoke `workflow-expert` **before** writing the change, not only as a reviewer afterwards. GitHub's search index strips HTML comments, so a `<!-- marker -->` dedup that relies on search to find prior comments silently fails - exactly the platform quirk a `workflow-expert` design-time pass surfaces before it costs a fix commit at review time. A monitor that keeps a tracking issue finds it with `.github/scripts/find-marker-issue.mjs` (marker = the whole first line of the body, and the issue opened by an allowed `--author` that is a bot account, since the repo is public; #2081), listing issues with `--json number,body,author`. A PR-comment marker lookup likewise filters on the writer's bot login and anchors the marker to the first line (#2124). `npm run lint:workflow-markers` (in the `lint` chain) fails on an `in:body` or marker `--search`, on an unanchored jq `.body | contains(`/`test(`/`index(`, and on any step that lists issue bodies (`gh issue list`, `gh search issues`, an `/issues` list endpoint, or a `gh api graphql` issue-body query) without calling the helper, and on a PR-comment read (`/comments`, `--json comments`, `pulls/`) that mentions a marker without an author filter (`.user.login`, or `.author.login` plus a bot check; never exemptible) or without a first-line anchor (#2131). The only escapes are a reasoned comment directly above the one statement: `# marker-lookup-exempt:` (PR-comment lookups only; waives the anchor, never the author filter; none in the tree today, count pinned by a test) or `# issue-body-read-exempt:` (non-marker, `--label`-gated body reads, such as task-list checkboxes; the count in the tree is pinned by a test).

**`ux-advisor` before writing onboarding/discoverability code.** On the same design-time pattern as `workflow-expert` before GitHub Actions, invoke `ux-advisor` on the brief **before** dispatching the implementer for any change that adds a user-facing feature, changes how something is displayed, or changes how something is accessed/discovered. The planner's testability + first-contact UX pre-flight (#1276) names this hook; any discoverability gap `ux-advisor` cannot resolve from the existing code becomes a `[USER-DECISION]` open question or a dedicated acceptance criterion. At review time, `code-reviewer` raises a new surface with no declared discovery path as a Concern (the "Discoverability" check in its step-3 list); the check lives in the agent definition.

**Service Worker cache changes (#1247).** vitest cannot surface failures that only manifest under the deployed CDN's URL shape (versioned cache buckets, host-added image query params such as Vercel's former `dpl`, cache-tag expiry branches). Treat `code-reviewer` as a blocking gate, not advisory, for any change under `app/sw.ts`, `app/sw/**`, or `lib/pwa/**`. See retros #1166 and #1168 for the cases that prompted this.

**Orchestration entrypoints - `/batch-issues` and `/ship`.** Two local slash-commands run the playbook end-to-end so the gate, the in-session `code-reviewer` pass, the issue-first cross-check, and branch-off-`qa` are not re-derived by hand each time:

- **`/batch-issues`** (`.claude/commands/batch-issues.md`) - drains the open backlog in conflict-minimising batches, parallel where safe, draining into `qa` and opening a draft `qa -> main` promotion PR. Use for a backlog pass. Drain protocol (the command file is canonical; these are the load-bearing steps):
  1. Pre-flight: list the backlog, confirm a clean tree, sync `qa` and triage. There is no review workflow to suspend: `auto-review.yml` was removed on 2026-08-16, so the in-session `code-reviewer` is the only review gate (#2021).
  2. Implement per batch: worktree off `origin/qa`, coder agents, in-session `code-reviewer`, `npm run pre-pr`, PR into `qa`.
  3. Close-out: fire the QA preview deploy (`--ref qa`), loop any mini-batch follow-ups, then open the draft `qa -> main` promotion PR.
- **`/ship`** (`.claude/commands/ship.md`, #1718) - the single-change projection of `/batch-issues`: one issue (or one freshly-created issue) → branch off `qa` → implement → `npm run pre-pr` gate → PR into `qa` with `Closes #N` → `code-reviewer` → auto-merge. It **defers** to `/batch-issues` for the gate, review, and branching rules rather than restating them, so the two paths never diverge. Use for one linear change where the batch machinery is overkill.

Both run the same `npm run pre-pr` gate (AGENTS.md "Pre-PR build gate") and the same `code-reviewer` pass; the only difference is batch fan-out vs single change.

---

## Issue lifecycle

Issues sit on the [project board](https://github.com/orgs/Frazzled-Productions/projects/1). Only one transition is automated: **any open -> Done**, by `auto-status.yml` when the issue closes (via `closes #N` on merge, or manually). The intermediate states (Planned, In Progress, PR, Ready to merge) were driven by the removed `auto-issue` / `auto-pr` / `auto-review` workflows and are now set by hand, if at all.

### Commands

The `/go`, `/continue`, `/split`, `/replan`, `/fix` and `/resolve` comment commands were removed with their workflows; nothing responds to them. The last one, `/preview`, went with `vercel-preview-on-ready.yml` in the move to Cloudflare: `deploy.yml` builds and `preview-upload.yml` uploads a preview version for every PR into `qa` (and the promotion PR) without being asked.

### Backlog ownership

- Backlog lives in GitHub Issues, labelled `priority:now` / `priority:next` / `priority:later`.
- The [Poké Memory roadmap](https://github.com/orgs/Frazzled-Productions/projects/1) is a kanban view over the same issues with a `Priority` field matching those labels.
- **The user owns priorities.** Don't move issues between priority labels or columns without explicit user direction.
- Issues filed from mobile (or anywhere) are labelled manually, or by the monitor workflow that filed them.

---

## Branching model - qa staging flow

`main` is strict and production-tracked; `qa` is the integration branch where batch work is bundled and QA-tested before promotion (#806).

```
Batch PRs ─▶ qa ─▶ qa→main PR (preview version + maintainer QA) ─▶ main ─▶ release + production
```

| Branch | Ruleset | Who PRs into it |
|---|---|---|
| `main` | `main-protection` - strict-up-to-date; required checks `test`, `e2e`, `Test coverage report`, `Check version bump approval`, `Restrict main PR source` | Only `qa`. A non-`qa` PR needs the `hotfix` label. |
| `qa` | `qa-staging` - required checks `test`, `e2e`, `Test coverage report`, `integration-gate`, `changelog-gate`, `i18n-leak`; **not** strict-up-to-date. Bypass actors: `poke-memory-bot` and the repo admin role. | `/batch-issues`, `/ship`, and one-off feature branches. |

**Why `qa` exists.** `main`'s strict-up-to-date rule forces every queued PR to rebase + re-run CI one at a time - the serial-rebase tax. A GitHub merge queue would remove it but is unavailable for personal-account repos (#797). `qa` is non-strict, so `/batch-issues` merges PRs back-to-back with no rebase tax, then promotes the bundled result to `main` in a single PR.

**The flow:**

1. `/batch-issues` opens each batch PR against `qa` and drains them straight in (no rebase tax).
2. At end of drain it opens a **draft** `qa -> main` PR carrying every `Closes #N`. `preview-upload.yml` uploads a preview version of `qa` for it (from the bundle `deploy.yml` builds) and comments the URL, refreshed on every later push to `qa`.
3. The maintainer tests the preview, marks the draft ready, and merges `qa -> main`. The full required suite runs against strict `main`.
4. The merge triggers `auto-release.yml`: it cuts the release, pushes the `[skip ci]` release commit to `main`, publishes the GitHub Release, resets `qa` to `main` so the next batch starts clean, and dispatches `deploy.yml` on `main` so the released version goes to production (the merge itself deployed already).

**Batch-drain pre-flight: aggregate coverage check.** Diff coverage is gated per-PR, but a set of PRs that each clear the 90% patch bar individually can still leave the *aggregate* `qa -> main` diff below the bar - a UI-heavy PR with E2E but thin unit coverage is the usual culprit. This surfaces as a failed `qa -> main` promotion needing a dedicated catch-up PR. To catch it before the drain rather than after, run the diff-coverage gate against the whole `qa`-vs-`main` diff before initiating a batch drain:

1. Run `npm run test:coverage` once to produce `coverage/coverage-final.json` (the `json` reporter). The script reads this file; it does not run the suite itself.
2. Pipe the aggregate diff into the gate: `git diff origin/main...origin/qa | node scripts/diff-coverage.mjs`. The script reads a unified diff on **stdin** - it has no diff-range argument. (`npm run test:diff-coverage` is the per-PR shortcut and defaults to `origin/qa...HEAD` - override the base with `DIFF_COVERAGE_BASE` - so it is not the right invocation for this `main...qa` aggregate check.)

A non-zero exit means the aggregate patch coverage is below the 90% bar; fold the gap into the batch as an extra test-only change. Do this at drain start, not at promotion time.

**Hotfix bypass.** A genuine hotfix can skip `qa` by opening a PR straight into `main` with the `hotfix` label - `main-pr-source-gate.yml` checks for it. Only the repo owner applies the label.

**Managing `qa`.** `qa` is the loose branch: the repo admin role and `poke-memory-bot` are bypass actors on the `qa-staging` ruleset, so the owner can fast-forward or reset `qa` directly (the `/batch-issues` pre-flight relies on this) and `auto-release.yml` can force-push the post-release reset. `main-protection` has no owner bypass - `main` stays strict for everyone.

**Note on `closes #N`.** GitHub auto-closes a linked issue only when the PR merges into the *default* branch. A batch PR merged into `qa` does not close its issue; the `qa -> main` promotion PR carries the aggregated `Closes #N` lines and closes them all on merge.

---

## GitHub Actions catalog

**Trust rule for comment/edit-triggered jobs (#1859).** Any job triggered by a user-authorable event (`issue_comment`, `issues: edited`, and similar) must gate on the event author before any secret-bearing or write-token step runs: bot-produced artefacts (idempotency markers, tracking issues) are only trusted when the comment/issue author is `poke-memory-bot[bot]`, and human commands (today only `/preview`) require `author_association` OWNER / MEMBER / COLLABORATOR. Body-content markers alone are attacker-postable and never sufficient.

**Bot token rule (#2419, #2383; OpenSpec changes `bot-token-trusted-steps` and `bot-key-main-only`).** The `poke-memory-bot` App token is a bypass actor on the `main-protection` and `qa-staging` rulesets, so no job that holds it runs code from a `qa` or branch checkout. A job that mints it checks out only `main`, or checks out another ref with `persist-credentials: false` and runs nothing from it; `qa` or branch code (`npm ci`, builds, tests, repository scripts) runs in a separate job, or a separate run, with the read-only `GITHUB_TOKEN` and hands its results on as an artefact read as data. The token job writes nothing from the branch to disk: `visual-baseline-push.yml` builds its commit with git plumbing. **Only runs on `main` mint it**, with no exceptions: every minting job names the GitHub environment `bot`, so once the bot's private key lives only there, admitting `main` (ops #613), and the repository secret is gone, no other ref can read it (a workflow file is itself code from its ref, so until then any branch could add a job that names the key). Every minting workflow triggers only on `push` to `main`, `schedule`, `issues`, `workflow_run` or `workflow_dispatch`, and no workflow uses `pull_request_target`. Where the work starts from a pull request or needs `qa` or branch code, an unprivileged run does that part and a `workflow_run` follow-up on `main` mints: `qa-issue-label-trigger.yml` then `qa-issue-label.yml`, `dependabot-hotfix-label-trigger.yml` then `dependabot-hotfix-label.yml`, `cut-release.yml` then `cut-release-open-pr.yml`, `visual-baseline-update.yml` then `visual-baseline-push.yml`. **Follow-up rules:** each names one triggering workflow and checks `workflow_run.path`, `head_repository.full_name`, a successful conclusion and the expected event (and the dispatch branch, for a dispatched workflow) in its job `if:`, as plain `&&` conditions (`workflows:` matches by display name, which a branch can copy); it finds a PR only through the API by the triggering run's head branch and head commit, never from `workflow_run.pull_requests` (empty or a different, open PR for a merged one) or an artefact; it checks out only `main`, or nothing; artefacts are plain files with validated values passed through `env:`. A `workflow_run` workflow takes effect only once it is on `main`. **Dispatch refs:** `cut-release.yml` and `visual-baseline-update.yml` on `qa`, never `main` (a dispatch on `main` skips their jobs, so `qa` or branch code never runs in `main`'s Actions cache scope, which every branch and the Production deploy restore); `auto-release.yml` and `auto-close-umbrella.yml` by hand only on `main`. A job that checks out a ref other than `main` and runs code from it skips on `refs/heads/main`. `scripts/workflows-bot-token.test.mjs` enforces all of this in `npm test`.

### `code-quality.yml` - Code quality

Pull requests, merge groups and pushes to main run shared jscpd and Knip checks. jscpd compares clone fingerprints with the event base and enforces the committed ceiling. Lower the ceiling when removing clones. Knip compares each finding with `.github/knip.jsonl` without line numbers. When fixing findings, remove the matching rows and lower `max-issues` by the same amount. To inspect the inventory after a clean `npm ci`, run the following before generating build artefacts.

```sh
npx --yes --package knip@6.57.0 knip --no-exit-code --reporter json | jq -r -f .github/knip.jq | diff -u .github/knip.jsonl -
```

### `ci.yml` - CI

| | |
|---|---|
| **Trigger** | `pull_request` (any), push to `main` |
| **Jobs** | `changes` (path classification), `test` (`typecheck && build && test`), `e2e-browser` (Playwright matrix - `chromium` + `mobile-safari` legs run in parallel inside the official Playwright container), `e2e-real-auth` (`e2e/auth-real.spec.ts`, the username door end to end, against a local build of the Worker served by `opennextjs-cloudflare preview` with a fresh local D1 and a random per-run `BETTER_AUTH_SECRET` in `.dev.vars`; no secrets, so it also runs on fork and Dependabot PRs), `e2e` (aggregator over the matrix legs and `e2e-real-auth`), `em-dash` (`npm run lint:em-dash` on every PR, independent of `changes`, so docs-only PRs are gated too; #2134) |
| **What it does** | `test` runs `npm ci && npm run typecheck && npm run build && npm test`. `e2e-browser` runs the Playwright smoke suite split by browser project so the two projects run as parallel matrix legs (#643). The `changes` job classifies the PR so `test`/`e2e` inner steps no-op on docs-only changes; `.claude/skills/**` is re-included as code so the skills layout lint runs (#1992), though today the fast path never applies because the `code` filter sets no `predicate-quantifier` (#2200). |
| **Required checks** | `test` and `e2e` are `ci.yml`'s two required status checks (not the workflow name `CI`); `main`'s full required set also includes `Check version bump approval` and `Restrict main PR source` (see Branching model). `e2e` is a thin aggregator over the `e2e-browser` matrix, so the required-check name stays stable when matrix legs are added or renamed. The `qa` ruleset requires only `test` + `e2e`. `main-protection` enforces strict-up-to-date; the bot app bypasses for auto-merges. |
| **Concurrency** | Cancels concurrent runs on the same ref - only the latest push on a branch completes. |

---

### `version-bump-gate.yml` - Version bump gate

| | |
|---|---|
| **Trigger** | `pull_request` (opened, synchronize, reopened, labeled, unlabeled) |
| **Job** | `gate` |
| **What it does** | Scans `changelog.d/unreleased/*.md` frontmatter for `kind: minor-bump` or `kind: major-bump`. If found and the PR lacks the `version-bump:approved` label, the job fails. |
| **Fork PRs** | Skipped (`head.repo.fork == false` guard - fork contributors cannot apply the label, so running on fork PRs would produce an unresolvable failure). |
| **Required check** | Yes - `Check version bump approval` is a required status check on the `main-protection` ruleset. |
| **Concurrency** | Cancels concurrent runs on the same PR. |

---

### `main-pr-source-gate.yml` - Main PR source gate

| | |
|---|---|
| **Trigger** | `pull_request` into `main` (opened, synchronize, reopened, labeled, unlabeled) |
| **Job** | `gate` (check name `Restrict main PR source`) |
| **What it does** | Fails any PR into `main` whose head branch is not `qa`, unless the PR carries the `hotfix` label. Enforces the qa staging flow - `main` only takes promotion PRs from `qa`. |
| **Hotfix bypass** | The `hotfix` label lets a non-`qa` PR through. Same approval pattern as `version-bump:approved`; only the repo owner applies it. A `labeled` event re-runs the gate so adding the label to an open PR clears it. |
| **Fork PRs** | Skipped (`head.repo.fork == false` guard - same pattern as `version-bump-gate.yml`). |
| **Required check** | Yes - `Restrict main PR source` is a required status check on the `main-protection` ruleset. |
| **Concurrency** | Cancels concurrent runs on the same PR. |

---

### `dependabot-hotfix-label.yml` - Dependabot hotfix label

| | |
|---|---|
| **Trigger** | `workflow_run` (completed) of `dependabot-hotfix-label-trigger.yml` ("Dependabot hotfix label trigger": `pull_request: [opened, synchronize, reopened]` into `main`, job `if: github.actor == 'dependabot[bot]'`, `permissions: {}`, a single `run: true` step). No `pull_request_target`, which GitHub blocks by default in public repositories from 2 December 2026 (#2383). |
| **Job** | `label` (`Apply hotfix label`). Job `if:`: a successful `pull_request` run of `.github/workflows/dependabot-hotfix-label-trigger.yml` from this repository, started by `dependabot[bot]`. |
| **What it does** | Dependabot SECURITY-advisory PRs ignore `target-branch` in `dependabot.yml` and always open against `main`, where they immediately fail the required `Restrict main PR source` check (`main-pr-source-gate.yml`). Auto-retargeting the base to `qa` doesn't stick - Dependabot resets it back to `main` on its next push (#1942) - so this workflow instead applies the `hotfix` label, the bypass `main-pr-source-gate.yml` already understands. It finds the open PR into `main` through the API by the trigger's head branch and head commit, requires `user.login == 'dependabot[bot]'`, and adds `hotfix` unless present; a closed PR, a moved head or another author is a notice and no token. Version-update PRs target `qa` and do not start the trigger; one Dependabot moves onto `main` does, and is labelled as before. A `pull_request` run does not start while the PR conflicts with `main`, so such a PR is labelled once Dependabot rebases it. |
| **Token** | Mints a `poke-memory-bot` App installation token (`actions/create-github-app-token@v3`, same pattern as `qa-issue-label.yml`) for the label mutation, in the `bot` environment (a `workflow_run` run's ref is `main`), minted only when a label is to be added. The default `GITHUB_TOKEN` cannot be used here: GitHub suppresses new workflow runs for events triggered by `GITHUB_TOKEN`, so a `github.token`-applied label would never re-fire `main-pr-source-gate.yml`'s `labeled` trigger and the gate would stay red. |
| **Trust** | No checkout, no PR code; the trigger runs the PR's own copy, so it only says "Dependabot touched a PR into `main`", and the labeller trusts nothing from it but the head branch and head commit GitHub sets. Takes effect once both files are on `main` (follow-up rules above). |
| **Required check** | No - convenience labelling only. |
| **Concurrency** | Cancels concurrent runs for the same head branch. |

---

### `migration-check.yml` - Migration check

| | |
|---|---|
| **Trigger** | `pull_request` touching `db/d1/migrations/**`, `wrangler.jsonc`, or the workflow file itself |
| **Job** | `check` |
| **What it does** | Two D1 checks (move-to-cloudflare, design D11). (1) **Append-only:** fails when the PR edits, renames or deletes a file in `db/d1/migrations/` that already exists on its base branch; wrangler records applied migrations by file name, so a change to an applied file would never reach a database that has it, and the fix belongs in a new file. (2) **Applies cleanly:** `wrangler d1 migrations apply DB --local` on a fresh local D1 (Miniflare's SQLite). There is no parity check any more: `deploy.yml` applies the migrations itself before every production deploy, and to the preview database after it (`preview-upload.yml` no longer writes D1, change `preview-upload-trust-main`). Replaced the Supabase parity check (#1806) and `scripts/check-migrations.mjs`. |
| **Required secrets** | None. Runs on fork and Dependabot PRs too. |
| **Required check** | No - informational. |
| **Concurrency** | Cancels concurrent runs on the same ref. |

---

### `deploy.yml` - Deploy

| | |
|---|---|
| **Trigger** | push to `main`; `workflow_dispatch` (on `main`, from `auto-release.yml`); `pull_request` into `qa` or `main` (the promotion PR), ignoring changes confined to `**/*.md`, `docs/**` and `openspec/**` |
| **Jobs** | `production` (push and dispatch on `main`), `preview` (pull request: build and bundle only) |
| **What it does** | Cloudflare Workers deploys with OpenNext and wrangler (move-to-cloudflare, design D11; modelled on the company site's). **`production`** (push to `main`, or a dispatch on `main`; runs in the GitHub environment `Production`, which admits only `main`): `npm ci`, `npm test`, `npm run cf:build` with the `NEXT_PUBLIC_*` repo variables and `NEXT_PUBLIC_DEPLOY_ENV=cloudflare-production`, `wrangler d1 migrations apply DB --remote`, `npm run cf:deploy` (Worker `poke-memory`), then, so the preview database follows `main` (change `preview-upload-trust-main`, #2415), `wrangler d1 migrations apply DB --remote --env preview` and `scripts/cloudflare/seed-preview.mjs` loaded with `wrangler d1 execute DB --remote --env preview` (two test users with cards, settings, streak and grade log; idempotent, only those two ids). These come after the production deploy, so a failure there never holds production back; it turns the run red with production already live. The release commit carries `[skip ci]`, which suppresses its push event, so `auto-release.yml` dispatches this workflow on `main` after it, and the released version is what ends up live. A published Release does not deploy: its ref is the tag, which the environment refuses (deploy guard, Fraser's ruling of 19 November 2026, ops #610). **`preview`** (no environment, no secret: a pull request can edit this file and its own `wrangler.jsonc`, change `preview-deploy-guard`, koinori #2925 F3): builds with `NEXT_PUBLIC_DEPLOY_ENV=cloudflare-preview` (no analytics beacon), copies the static-assets cache into the assets, bundles the Worker with `wrangler deploy --dry-run --env preview --outdir`, and uploads the artefact `preview-bundle` (Worker bundle and `.open-next/assets`; kept one day; no migrations). [`preview-upload.yml`](#preview-uploadyml---preview-upload) uploads it. |
| **Skips** | `production` passes with a notice and deploys nothing with no `CLOUDFLARE_API_TOKEN` in `Production`, no `wrangler.jsonc`, or one still holding `REPLACE_WITH_` placeholders. `preview` skips fork PRs. |
| **Fork PRs** | `pull_request`, never `pull_request_target`: a fork PR gets no secrets, and the `preview` job also skips forks outright (`head.repo.fork == false`). The production token is set only on the wrangler steps, never on `npm ci` or the Next.js build. |
| **Required secrets / vars** | Secrets, in the `Production` environment only (no repository-level copy): `CLOUDFLARE_API_TOKEN` and `SENTRY_AUTH_TOKEN` (source maps). Optional secret `PREVIEW_TEST_PASSWORD` (the preview test users' password; without it they get a random one nobody knows; none exists today). Variables: `CLOUDFLARE_ACCOUNT_ID`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_CF_BEACON_TOKEN`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT`. |
| **Required check** | No. Neither job is named `e2e`, which is `ci.yml`'s required aggregator. |
| **Concurrency** | Production runs share one `deploy-production` group and never cancel (an older build cannot finish after a newer one); each PR has its own group, and a newer push cancels its older preview build. |
| **Guard tests** | `scripts/workflows-no-backups.test.mjs` fails if the production job loses `environment: Production` or its `main` check, if any `pull_request` job names the `Preview` environment or a Cloudflare secret, if anything but `preview-upload.yml` uploads a preview version, or if the production job stops migrating and seeding the preview database after the production deploy. |

### `preview-upload.yml` - Preview upload

| | |
|---|---|
| **Trigger** | `workflow_run` of `Deploy` (`completed`). GitHub runs it from the **default branch's** copy of the file, on the default branch ref, so a pull request cannot change it; it is active only once it is on `main`, so after the change that added it, previews resume with the next qa-to-main promotion. |
| **Jobs** | `upload`, `preview-e2e` (check name `Preview auth specs`, after `upload`) |
| **Runs when** | The Deploy run came from a `pull_request`, succeeded, its head repository is this one, and its PR's base branch is `qa` or `main`. |
| **What it does** | **`upload`** (environment `Preview`, deployment branches `main` only; GitHub-hosted runner; `contents: read`, `actions: read`, `pull-requests: write`): checks for `CLOUDFLARE_PREVIEW_API_TOKEN`, checks out **`main`** whatever the PR's base (never the PR head or `qa`, which takes any CI-green change, #2415), `npm ci` from it, downloads `preview-bundle` from the triggering run, refuses symlinks and non-files, moves the assets where `main`'s `wrangler.jsonc` expects them, lists with read-only `gh api .../compare/main...<target>` calls (this run's `github.token`; the PR head and its base branch, since the bundle was built from the PR merged into its base) the trusted files (`wrangler.jsonc`, `package.json`, `package-lock.json`, `.npmrc`, `.nvmrc`, `playwright.config.ts`, `e2e/`) and `db/d1/migrations/` files that differ from `main` and prints a notice for each (a failed call only warns; names with unusual characters are counted, not listed), uploads the bundle as it is (`wrangler versions upload --config wrangler.jsonc --env preview --preview-alias pr-<number> --no-bundle`) to the separate Worker `poke-memory-preview`, and posts or edits one PR comment with the URL, plus one line naming the differing trusted files and one saying the preview runs against `main`'s schema until any new migration reaches `main`. It never writes D1: the preview database follows `main` from `deploy.yml`'s production job, so the token can be Workers-only. The bindings are always `main`'s, so a PR cannot point its preview at the production database. PR number and head SHA come from the event, never from the artefact. **`preview-e2e`:** runs `main`'s `e2e/auth.spec.ts` (chromium + mobile-safari, pinned Playwright image) against that URL; its signed-out specs run for real (a deployed build with no auth trigger fails them, rather than skipping), its signed-in mock-seam specs skip themselves, a run that passed no test fails the job on its JSON report (`scripts/check-playwright-ran.mjs`), and its result shows on this run, not on the PR. |
| **Skips** | With no `CLOUDFLARE_PREVIEW_API_TOKEN` in `Preview` (Dependabot runs get no secrets either), no `wrangler.jsonc` on `main`, or one still holding `REPLACE_WITH_` placeholders, `upload` passes with a notice and uploads nothing; `preview-e2e` then skips. |
| **Idempotency** | One preview comment per PR, found again by the `<!-- poke-memory-preview -->` marker on its first line, authored by `github-actions[bot]` (#2124), and edited in place. |
| **Required secrets / vars** | `CLOUDFLARE_PREVIEW_API_TOKEN`, an environment secret in `Preview` only, never named `CLOUDFLARE_API_TOKEN` (F4: so no repository or organisation secret of that name can stand in); created 21 November 2026, the same day the first preview upload ran; Workers permissions on `poke-memory-preview` are enough, since this workflow never writes D1 (ops #612). Variable: `CLOUDFLARE_ACCOUNT_ID`. |
| **Concurrency** | One group per PR head branch; a newer upload cancels an older one still running. |
| **Preview scope** | Only `e2e/auth.spec.ts` runs against the preview (#829): the full suite against a remote preview chronically timed out, and guest-mode smoke is covered by the required `e2e-browser` check on a local build. Only its signed-out specs run for real there (#2435), and a deployed build with no auth trigger fails them rather than skipping them; the signed-in specs skip themselves because the mock-auth seam is never live in a production build (see Mock-auth seam below). A run where every spec skipped exits 0 from Playwright, so the job also parses the run's JSON report and fails if no test ran, rather than going green having tested nothing. |
| **Residual risk** | The preview Worker still runs the PR's code with the preview bindings (the preview database may hold a copy-rehearsal copy of real data); only trusted code from `main` holds the token. |

The functional Playwright projects are `chromium`, `mobile-safari`, `desktop-webkit`, and `mobile-chrome` (see `playwright.config.ts`). `ci.yml`'s `e2e-browser` matrix runs `chromium` + `mobile-safari`; `desktop-webkit` and `mobile-chrome` widen local and dispatch coverage for Safari-desktop and Chrome-mobile quirks. All four functional projects ignore `e2e/visual.spec.ts`, and `npm run test:e2e` names the four functional projects explicitly - so a developer run on macOS never compares against Linux-generated baselines. The visual snapshot spec runs only under the `visual-chromium` / `visual-webkit` projects via `npm run test:visual`, driven by `visual-regression.yml` below.

---

### `visual-regression.yml` - Visual Regression

| | |
|---|---|
| **Trigger** | `pull_request` (`opened`, `synchronize`, `reopened`, `labeled`) and `workflow_dispatch` |
| **Gate** | A `decide` job runs on every PR and sets `run=true` when `dorny/paths-filter` matches `components/**`, `app/**/*.tsx`, `app/globals.css`, `e2e/visual.spec.ts`, `playwright.config.ts`, or the workflow file itself - OR the PR carries the `visual-regression` label (escape hatch). `workflow_dispatch` always runs. Mirrors `integration-tests.yml`'s decide-job pattern. |
| **Job** | `decide` (path/label gate), `visual` (snapshot compare) |
| **What it does** | Builds the app and serves it, then runs `e2e/visual.spec.ts` under the `visual-chromium` + `visual-webkit` projects (`npm run test:visual`). The spec asserts `toHaveScreenshot()` for the two deterministic README surfaces (Stats, Journey) at a mobile and a desktop viewport. Practice, Pasture and Pokédex are excluded because their renders are not pixel-stable across runs (random card pick, `Math.random()` facts, and lazy sprite-decode races under the parallel worker pool) - see `e2e/visual.spec.ts` for the per-surface rationale. Committed baselines under `e2e/__screenshots__/` are compared with a fuzzy tolerance (`threshold: 0.25`, `maxDiffPixelRatio: 0.02` in `playwright.config.ts`), not byte-for-byte; on a mismatch the HTML report (expected/actual/diff) is uploaded as an artifact. |
| **Why a dedicated workflow** | Snapshot baselines are platform-sensitive. macOS Core Text and Linux font anti-aliasing differ visibly (the reason README screenshots are macOS-only - see AGENTS.md → "Screenshots"). The job runs inside the pinned `mcr.microsoft.com/playwright:v1.63.0-noble` Docker image so baselines are generated AND compared in the same deterministic Linux environment. The image tag MUST track the `@playwright/test` version in `package-lock.json`; `npm run lint:playwright-pin` (in the `lint` chain) fails on any `playwright:vX.Y.Z` tag in the repo that disagrees, so move every tag in the same PR as the package bump (#2074). |
| **Required check** | No - non-blocking, and a non-matching PR does not run it at all. |
| **Concurrency** | Per-ref, `cancel-in-progress: true`. |
| **Updating baselines** | When a UI change intentionally alters a surface, regenerate baselines inside the Docker image - never from macOS. Two paths: (1) **In CI** - dispatch `visual-baseline-update.yml` with the feature branch as its `branch` input (`gh workflow run visual-baseline-update.yml --ref qa -f branch=<branch>`; see "Dispatch ref" above; maintainer-gated, refuses `main`/`qa`); it runs the same pinned image, and the bot commits the regenerated PNGs as `chore(visual): regenerate baselines` to that branch. (2) **Locally**, from the repo root: `docker run --rm -v "$(pwd)":/work -w /work mcr.microsoft.com/playwright:v1.63.0-noble bash -c 'npm ci && npm run build && (npm start &) && npx wait-on http://localhost:3000 && npm run test:visual -- --update-snapshots'` - then commit the changed PNGs under `e2e/__screenshots__/`. |

---

### `visual-baseline-update.yml` - Visual Baseline Update

| | |
|---|---|
| **Trigger** | `workflow_dispatch` only, with a required `branch` input, on `qa` (`--ref qa`), never `main`: both jobs skip on `refs/heads/main` (bot token rule above). |
| **Gate** | The `gate` job refuses to run unless the actor is on its `MAINTAINERS` allowlist (or a verifiable org member), the run was dispatched on `qa`, and the `branch` input is neither `main` nor `qa`. Defence-in-depth: `visual-baseline-push.yml` re-checks the dispatcher and the branch. |
| **Job** | `gate` (maintainer + branch guard, records the tip, uploads `visual-baseline-target`), `regenerate` (snapshot regeneration, no bot token). The commit and push are [`visual-baseline-push.yml`](#visual-baseline-pushyml---visual-baseline-push). |
| **What it does** | `regenerate` runs inside the pinned `mcr.microsoft.com/playwright:v1.63.0-noble` image - the same pin `visual-regression.yml` uses for comparison. `gate` records the branch tip before any branch code runs. `regenerate` checks out that commit with `persist-credentials: false` and `contents: read`, builds the app, serves it, runs `npm run test:visual -- --update-snapshots` to rewrite `e2e/__screenshots__/{visual-chromium,visual-webkit}/*.png`, and uploads them as `visual-baselines` only when they changed. |
| **Token** | None here: the push and its token are in `visual-baseline-push.yml`. |
| **Required check** | No - manual dispatch only. |
| **Concurrency** | Per-branch input, `cancel-in-progress: false` (a queued regeneration should finish, not be cancelled by a second dispatch). |

### `visual-baseline-push.yml` - Visual Baseline Push

| | |
|---|---|
| **Trigger** | `workflow_run` (completed) of "Visual Baseline Update". Job `if:`: a successful `workflow_dispatch` run of `.github/workflows/visual-baseline-update.yml` dispatched on `qa`, from this repository. |
| **Job** | `push` (`Commit and push the regenerated baselines`), in the `bot` environment, `permissions: actions: read`. |
| **What it does** | Rechecks the run's `triggering_actor` against the maintainer rule. No `visual-baselines` artefact means nothing changed: a notice, no token. Otherwise reads `visual-baseline-target` as data (the branch must equal the one in the run title, "Visual Baseline Update for <branch>", which `qa`'s copy of the workflow sets from the input before any job runs, pass `git check-ref-format --branch` and not be `main` or `qa`; the commit is 40 hex characters) and requires `git ls-remote` to show that commit as the branch tip ("the branch moved" otherwise, nothing pushed). Then, with no checkout, fetches the recorded commit into an empty repository, builds a `chore(visual): regenerate baselines` commit with git plumbing from the artefact's PNG files only (refusing symlinks, non-PNG files and odd names, and a branch with a symlink in the screenshot path; no branch file is written to disk), mints the App token and gives it to the one `git push`; a branch that moved since rejects it as non-fast-forward. |
| **Token** | A push made with `GITHUB_TOKEN` would not start the branch's PR checks, so the push uses the `poke-memory-bot` App token, minted last (bot token rule above). No `[skip ci]` marker: it would skip the PR's own checks (#1145). Takes effect once this file is on `main`. |
| **Required check** | No. |

#### Mock-auth seam (E2E)

`e2e/auth.spec.ts` exercises the **signed-in** UI in a real browser without a
real OAuth handshake (issue #751, Option 2 of #742). It relies on a test-only
seam in `lib/auth/mockAuth.ts` that makes `AuthProvider` return a hard-coded
fake `User` plus a fake data client (`DataClient`, `lib/db/client.ts`) whose
`.from()` calls resolve from an in-memory fixture.

- **Activation**: the seam activates only when `NEXT_PUBLIC_E2E_AUTH_MOCK === "1"`
  AND `process.env.NODE_ENV !== "production"`. Both conditions are checked by
  `isMockAuthEnabled()`.
- **Deployment wiring**: `NEXT_PUBLIC_*` vars are inlined at **build time** when
  accessed as a literal static member expression (`process.env.NEXT_PUBLIC_…`);
  `isMockAuthEnabled()` and `assertMockAuthNotInProduction()` use that literal
  form so a production bundle dead-code-eliminates the mock branch. Every
  deployed build (production and the per-PR preview Worker) is a production
  build, so the seam is never live there. `preview-upload.yml`'s `preview-e2e`
  job sets no `NEXT_PUBLIC_E2E_AUTH_MOCK` at all: the bundle it tests is already
  built, so a runner-side value could not reach it and would only imply the seam
  was live (#2435). The specs in `e2e/auth.spec.ts` detect at runtime whether the
  seam is live and skip themselves if it is not, which leaves that file's
  signed-out specs as the half that runs against the preview. Playwright exits 0
  when every test skips, so the job also writes a JSON report and fails on one
  with no test run (`scripts/check-playwright-ran.mjs`, wired in as the `Fail if
  no auth spec ran` step), so it cannot report success having tested nothing. (On
  Vercel it was set in the Preview environment scope, which a production
  `next build` also ignored.)
- **Production safety**: the seam is provably unreachable in production.
  `isMockAuthEnabled()` short-circuits on `NODE_ENV === "production"`, and
  `next.config.ts` calls `assertMockAuthNotInProduction()` which fails the
  build loudly if the flag is ever set in a production build.
  `lib/auth/mockAuth.test.ts` asserts both guards.

---

### `coverage.yml` - Coverage

| | |
|---|---|
| **Trigger** | `pull_request` (any), `workflow_dispatch` |
| **Job** | `coverage` |
| **What it does** | Runs `npm ci && npm run test:coverage` (vitest v8 provider), enforces two coverage gates, then posts the coverage summary (statements / branches / functions / lines) plus the diff-coverage result as a PR comment. The comment is keyed on the `<!-- coverage-report -->` HTML marker (the comment's first line, posted by `github-actions[bot]`; a marker comment by anyone else is ignored, #2124), so re-runs update the existing comment instead of posting duplicates (same idempotency pattern as `pr-check-monitor.yml`). The comment posts on both pass and fail. |
| **Gates (#824)** | **Global floor** - values in `coverage-floor.json` at the repo root, imported by `vitest.config.ts`'s `coverage.thresholds`. `vitest run --coverage` exits non-zero if overall coverage regresses. **Diff coverage** - `scripts/diff-coverage.mjs` cross-references the PR's added/changed lines against the v8 per-statement hit counts in `coverage/coverage-final.json` and requires changed product lines to hit a 90% patch bar. The coverage step no longer carries `continue-on-error`; either gate failing fails the job. The numbers deliberately do not appear in this row, AGENTS.md, or the PR-comment template - they come from `coverage-floor.json` to prevent the drift #1333 cleaned up. The `/batch-issues` end-of-session ratchet updates the JSON file only. |
| **Fork PRs** | Skipped (`head.repo.fork == false` guard - fork PRs run with a read-only token and cannot post comments). |
| **Required check** | Yes - `coverage` (`Test coverage report`) is a required check on both the `qa-staging` and `main-protection` rulesets. Either gate failing (global floor or 90% diff-coverage patch bar) blocks merge. The diff-coverage gate uses `pull_request.base.sha` as the base, so it is correct for `qa`-targeting PRs (#1742). |
| **Concurrency** | Cancels concurrent runs on the same ref. |

---

### `changelog-gate.yml` - Changelog Gate

| | |
|---|---|
| **Trigger** | `pull_request` (opened, synchronize, reopened, labeled) |
| **Job** | `changelog-gate` |
| **What it does** | Uses `dorny/paths-filter` to classify the PR diff. If it touches a user-facing surface (`app/**`, `components/**`, `lib/**`) but adds **zero** `changelog.d/unreleased/*.md` files, the job fails - unless the PR carries the `no-changelog` escape-hatch label (for genuinely internal-only changes that nonetheless touch those paths). Promotes the previously prose-only "add a fragment unless internal-only" rule into CI (#1741). `lint:changelog` validates fragment *format*; this gate enforces *presence*. |
| **Fork PRs** | Skipped (`head.repo.fork == false` guard). |
| **Required check** | No - not yet on a ruleset. Promote once stable. |
| **Concurrency** | Cancels concurrent runs on the same ref. |

---

### `i18n-leak.yml` - i18n Leak

| | |
|---|---|
| **Trigger** | `pull_request` (all PRs, no workflow-level path filter) + `workflow_dispatch`. An internal `dorny/paths-filter` decides whether to run the gate (`components/**`, `app/**/*.tsx`, `messages/**`) or pass as a no-op, so the `i18n-leak` check ALWAYS reports and is safe as a required check (#1785). |
| **Job** | `i18n-leak` |
| **What it does** | Runs `npm run test:i18n-leak` - the English-leak / pseudo-locale render gate. Components under test render via `renderPseudo()` (the sentinel-bracketed `xx-pseudo` catalogue); any user-facing string not in the catalogue and not on the allowlist is an untranslated English leak and fails the job. Promotes the strongest locale-correctness guardrail from prose-only enforcement (#1737). On a PR touching none of the i18n paths the job is a no-op pass (it still reports). No build needed. |
| **Required check** | Yes - required on the `qa-staging` ruleset. Because the job always reports (no-op pass on non-i18n PRs), a non-matching PR resolves to pass rather than being blocked by a never-reported required check (#1785). |
| **Concurrency** | Cancels concurrent runs on the same ref. |

---

### `codeql.yml` - CodeQL

| | |
|---|---|
| **Trigger** | `pull_request` (opened, synchronize, reopened); push to `main`; weekly `schedule` (`0 9 * * 1` - Monday 09:00 UTC) |
| **Job** | `analyze` |
| **What it does** | Runs GitHub's CodeQL security scan over the `javascript-typescript` language pack with the `security-extended` query suite. No `autobuild` step - CodeQL v3 source-traces JS/TS without a build, keeping the scan fast; generated `.next/` output is out of scope. The weekly cron catches newly-published CVEs and dependency drift that no push would otherwise trigger. `.github/codeql/codeql-config.yml` (`config-file`) skips `vendor/**`, third-party code copied unmodified (the FSRS wasm binding's browser glue). |
| **Permissions** | `security-events: write` (uploads results to the Security tab), `contents: read`, `actions: read`. |
| **Concurrency** | Scheduled runs get a per-`run_id` group with `cancel-in-progress: false`, so a push to `main` during the weekly window cannot cancel the scan. Push and PR runs share a per-event-type+ref group and may cancel stale siblings. |

---

### `integration-tests.yml` - Integration Tests

| | |
|---|---|
| **Trigger** | `pull_request` (opened, synchronize, reopened, labeled); `workflow_dispatch` |
| **Jobs** | `decide` (gate), `integration`, `integration-gate` (aggregator) |
| **What it does** | The `decide` job runs on every PR and uses `dorny/paths-filter` to check whether the PR touches the cloud-write surface (`lib/sync/**`, `lib/db/**`, `app/api/sync/**`, `app/api/db/**`, `db/d1/**`, `lib/gradelog/**`, or this workflow file; the grade_log divergence monitor's SQL and its test now live under `lib/db/system/`). If a path matches, the PR carries the `integration-tests` label, or the run is a manual dispatch, the `integration` job runs the whole D1 suite (`npx vitest run --project node lib/db lib/sync`): schema and trigger tests, scope helper and cross-user tests, gateway contract and sync parity tests, all on node:sqlite through the D1 test shim, with no database service. It is separate from `ci.yml`'s `test` because that runs only `--changed` tests picked by the import graph, and a migration is SQL read from disk, so a migration change selects none of the tests that apply it. Until the move to Cloudflare it ran the Postgres suite (`lib/sync/integration/`) against a `postgres:15` service container. |
| **Why a gate job** | A bare `on.pull_request.paths:` filter would also filter out `labeled` events on PRs that don't touch the paths, breaking the label escape hatch. The cheap `decide` job combines "paths OR label" so the opt-in label still works. |
| **Required check** | Yes (#1738) - `integration-gate` is a required status check on the `qa-staging` ruleset. It is a thin always-reporting aggregator over `decide` + `integration`: a PR outside the path filter resolves to skipped == pass and is not blocked; a real `integration` failure fails the gate. Modelled on `ci.yml`'s `e2e` aggregator so the required-check name stays stable. |
| **Concurrency** | Cancels concurrent runs on the same ref. |

---

### `auto-status.yml` - Auto Status

| | |
|---|---|
| **Trigger** | `issues: [closed]` |
| **What it does** | Moves the issue to **Done** on the project board - regardless of how it was closed (PR merge, manual close, or `not_planned`) |
| **Note** | The only automated board transition. The others were driven by the removed `auto-issue.yml` / `auto-pr.yml` and are now set by hand. |
| **Token** | Repo- and org-scoped `poke-memory-bot` App tokens, in the `bot` environment; it checks out and runs only `main`'s `set-project-status.sh` (an `issues` run's ref is the default branch). |

---

### `auto-close-umbrella.yml` - Auto Close Umbrella

| | |
|---|---|
| **Trigger** | `issues: [closed]`; `workflow_dispatch` (inputs `issue_number` required, `dry_run` boolean default `true`) |
| **Job** | `close-umbrella` |
| **What it does** | When a child issue closes, finds any OPEN umbrella that tracks it, checks whether ALL of that umbrella's tracked children are now closed, and if so closes the umbrella with a comment noting all tracked items are complete. Saves the maintainer from hand-closing digests / epics once their children ship. |
| **How children are declared** | A task-list of `#N` refs in the umbrella body (`- [ ] #N` / `- [x] #N`). The checkbox tick is not trusted - each child's real state is read from the API. GitHub-native sub-issues are read as a best-effort secondary signal and unioned in; sub-issue API errors are non-fatal. Plain `#N` prose refs are ignored. |
| **Opt-in gate** | Fires only for umbrellas carrying the `auto-close-when-complete` label - the umbrella, not the child, must carry it. Weekly digests (snapshots) should carry it by default; open-ended epics (e.g. #1445) deliberately omit it so they never auto-close prematurely. The maintainer creates the label once (no label-sync manifest exists in `.github/`). |
| **Candidate lookup** | Lists open issues with the gate label and filters locally with jq on the fetched body - never `gh issue list --search '... in:body'`, which the GitHub search index strips. |
| **Child-reopened** | No `reopened` trigger by design - reopening a child leaves the umbrella closed; a human reopens it if needed. Avoids open/close thrash. |
| **Batch-close race** | A `qa -> main` promotion PR closing ~20 issues fires ~20 runs against the same umbrella; the "already closed" guard plus `cancel-in-progress: false` make this safe (first run closes, the rest find it closed). |
| **Dry run** | `workflow_dispatch` with `dry_run: true` posts a `[DRY RUN] Would close ...` comment instead of closing. |
| **Token** | Repo-scoped App token via `actions/create-github-app-token@v3` (mirrors `auto-status.yml`), in the `bot` environment, so once the key is only there a manual dispatch must run on `main` (the default ref). No board move - this workflow only closes the issue. |
| **Required check** | No - board / backlog hygiene, does not gate merge. |
| **Concurrency** | `auto-close-umbrella-${{ github.event.issue.number || github.event.inputs.issue_number }}` (the manual-dispatch branch produces a distinct key), `cancel-in-progress: false`. |

---

### `qa-issue-label.yml` - QA Issue Label

| | |
|---|---|
| **Trigger** | `workflow_run` (completed) of `qa-issue-label-trigger.yml` ("QA Issue Label trigger": `pull_request: [closed]`, `permissions: {}`, one job that succeeds for a merged same-repository PR into `qa` or the `qa -> main` promotion, with a single `run: true` step). |
| **Job** | `label` (check name `Label referenced issues`), in the `bot` environment. Job `if:`: a successful `pull_request` run of `.github/workflows/qa-issue-label-trigger.yml` from this repository. It finds the merged PR through the API (`pulls?state=closed&head=<owner>:<head branch>`, merged, head commit equal to the run's `head_sha`, base `qa` or the promotion); none is a notice, more than one fails. |
| **What it does** | Bridges the gap left by GitHub auto-closing `closes #N` issues only on the default branch. When a PR merges into `qa`, it parses the PR body and commit messages for `closes/fixes/resolves #N` keywords and adds the `status:in-qa` label to each referenced issue - a board signal that the work is done and staged. When the `qa -> main` promotion PR merges (`base: main`, `head: qa`), it closes every open `status:in-qa` issue itself, with a comment naming the promotion, and strips the label, so a hand-rolled promotion without `Closes #N` lines still closes them. |
| **Label creation** | The `status:in-qa` label (colon-namespaced, consistent with `priority:*`) is created idempotently on first run via `gh label create ... \|\| true`. The workflow owns the label - it is not created by hand. |
| **Scope** | Label only. Project-board column transitions are deliberately left to `auto-status.yml`; this workflow never touches board columns. |
| **Fork PRs** | Skipped, in the trigger (`head.repo.fork == false`) and in the labeller (`head_repository.full_name == github.repository`). |
| **Idempotency** | `gh label create ... \|\| true` no-ops once the label exists; `--add-label` / `--remove-label` are idempotent by nature, so a re-run changes nothing. |
| **Token** | `poke-memory-bot` App token, so its closes start `auto-status.yml` and `auto-close-umbrella.yml`. The parser that runs next to it is `main`'s `parse-closing-refs.sh` (sparse checkout `ref: main`, `persist-credentials: false`), never the merged branch's (#2419); a parser change on `qa` reaches labelling at the next promotion. Minted only after the merged PR is found; the PR body is read from the API, not the event. Takes effect once both files are on `main`; until then the promotion's `## Closes` list closes what is not labelled. |
| **Required check** | No - board hygiene only, does not gate merge. |
| **Concurrency** | Serialized per head commit (`cancel-in-progress: false`). |

---

### `pr-check-monitor.yml` - PR Check Monitor

| | |
|---|---|
| **Trigger** | `schedule: '*/15 * * * *'` (every 15 minutes); `workflow_dispatch` |
| **What it does** | Lists all open, non-draft, non-fork PRs older than 20 minutes and calls `GET /repos/{owner}/{repo}/commits/{sha}/check-runs?check_name=test` for each. If no check run exists (CI was never dispatched), posts a `<!-- pr-check-monitor:{sha} -->` comment on the PR with recovery instructions. |
| **Dedup** | The SHA-scoped HTML marker prevents duplicate alerts on the same HEAD commit. Only a comment by `github-actions[bot]` (the REST login of `GITHUB_TOKEN`) whose first line is the marker counts, so a comment someone else plants with the marker cannot suppress the alert (#2124). Re-running on a healthy PR (CI dispatched) produces no comment. |
| **Why schedule?** | `schedule`-triggered workflows operate on GitHub's internal cron queue, independently of webhook dispatch - they continue firing even when `push`/`pull_request` event dispatch is throttled. |
| **Permissions** | `contents: read`, `pull-requests: write`. `GITHUB_TOKEN` only - no Claude, no App token. |
| **Recovery time** | A stuck PR typically receives an alert within 30 minutes of the 20-minute threshold passing (15-minute cron interval plus GitHub cron jitter, which can exceed 15 minutes under load). |

---

### `cron-health-monitor.yml` - Cron Health Monitor

| | |
|---|---|
| **Trigger** | `schedule: '0 10 * * 1'` (weekly, Monday 10:00 UTC); `workflow_dispatch` |
| **What it does** | For each cron-driven workflow (`auto-release` and `pokeapi-species-monitor`; the user-count badge and the grade_log divergence check moved into the production Worker, move-to-cloudflare design D13, and alert by email from there), calls `gh run list --workflow=<file> --event schedule --branch <default-branch>` and checks (a) a scheduled run exists within the expected interval (48h for the daily workflows, 840h for the monthly `pokeapi-species-monitor`) and (b) the most recent completed run succeeded - any non-`success`/`skipped` conclusion (`failure`, `timed_out`, `startup_failure`, `cancelled`) counts as unhealthy. On a stale or unhealthy workflow it opens or updates a per-workflow tracking issue. If the `gh run list` call itself errors (transient GitHub API failure), that workflow is skipped for the run rather than treated as stale, so an outage cannot spam a tracking issue for every monitored workflow at once. |
| **Dedup** | A `<!-- cron-health-monitor:{file} -->` HTML marker keyed by workflow filename gives each watched workflow its own tracking issue. Re-runs edit that issue in place and add a re-check comment rather than opening duplicates. When a workflow recovers, the monitor closes its tracking issue automatically. |
| **Why schedule?** | The monitor runs on GitHub's internal cron queue, independently of the workflows it watches - so it still fires even if those workflows have stopped. It cannot detect its own staleness, but the blast radius of one un-monitored monitor is small. |
| **Permissions** | `contents: read`, `actions: read`, `issues: write`. `GITHUB_TOKEN` only - no Claude, no App token, no app checkout. |
| **Why monitor cron workflows?** | GitHub disables scheduled workflows after 60 days of repo inactivity, and a malformed cron or an expired secret can silently stop a workflow firing - none of which produces an alert on its own. `pr-check-monitor` watches open PRs; this watches the schedule-driven workflows themselves. |

---

### `cut-release.yml` - Cut Release

| | |
|---|---|
| **Trigger** | `workflow_dispatch` only. Any maintainer dispatches it on `qa` (`gh workflow run cut-release.yml --ref qa`), never `main`, to open the correct `qa -> main` promotion PR for a **hand-rolled** release (the path `/batch-issues` automates at end of drain; #1715). A dispatch on `main` skips `prepare`, and the follow-up acts only on a run from `qa`. |
| **What it does** | (1) Computes the `origin/main..origin/qa` range and parses `closes/fixes/resolves #N` from both the range's commit messages and each linked merged PR's body (the same keyword set GitHub honours, mirroring `qa-issue-label.yml`), aggregating a `## Closes` section so the promotion closes every referenced issue on merge. (2) Runs the aggregate diff-coverage gate over the whole `qa`-vs-`main` diff (`git diff origin/main...origin/qa \| node scripts/diff-coverage.mjs`, WORKFLOW.md "Batch-drain pre-flight") and surfaces the result in the PR body. (3) Uploads the body and `meta.txt` (coverage status, `Closes` count, the fail-on-breach input) as `promotion-pr`; [`cut-release-open-pr.yml`](#cut-release-open-pryml---cut-release-open-pr) then opens, or edits in place if already open, the `qa -> main` PR as a **draft**. |
| **Why** | A hand-rolled promotion opened by hand skips the aggregated `Closes #N` and the aggregate diff-coverage check. The v0.10.35 release missed every `Closes #N` (11 issues left open, reconciled manually + the #1714 label safety net) and skipped the aggregate check. This makes the correct promotion PR a single dispatch, whether or not the batch came through `/batch-issues` (it reads the live range, not session state). |
| **Idempotency** | Looks up an existing open PR (`--base main --head qa`) and edits it; never opens a duplicate on re-dispatch. |
| **Coverage breach** | Below-bar aggregate diff coverage fails the job *after* the PR is opened/updated (so the maintainer still gets the PR), unless the `coverage_fail_on_breach` dispatch input is set false (annotate-only). |
| **Token** | None here (bot token rule above). `prepare` checks out `qa` with `persist-credentials: false` and the read-only `GITHUB_TOKEN`, runs `npm ci`, the `Closes` aggregation and the coverage gate, and uploads the artefact. **Does not merge** - the maintainer's preview QA is the gate. |
| **Concurrency** | Shares `group: auto-release` (`cancel-in-progress: false`) so a dispatch cannot race a release run touching the same qa/main state. |

---

### `cut-release-open-pr.yml` - Cut Release: open PR

| | |
|---|---|
| **Trigger** | `workflow_run` (completed) of "Cut Release". Job `if:`: a successful `workflow_dispatch` run of `.github/workflows/cut-release.yml` from `qa`, in this repository. |
| **Job** | `open-pr` (`Open/update the qa->main promotion PR`), in the `bot` environment, `permissions: actions: read`. |
| **What it does** | Downloads `promotion-pr` from that run, refuses anything but a plain `body.md` and a `meta.txt` of exactly three known `key=value` lines, then mints the `poke-memory-bot` App token (so the PR is bot-opened and its CI runs) and opens, edits or re-drafts the draft PR titled "Promote qa to main" from the body. Below-bar coverage fails the run after the PR is updated when `fail_on_breach` is true. Checks out nothing. |
| **Activation** | Takes effect once this file is on `main`. Until then, open the PR by hand from the artefact: `gh run download <run id> -n promotion-pr`, then `gh pr create --base main --head qa --draft --title "Promote qa to main" --body-file body.md`. |
| **Concurrency** | Its own group, `cut-release-open-pr` (`cancel-in-progress: false`): it only edits the PR, and joining `auto-release` could cancel a pending release run. |

---

### `auto-release.yml` - Auto Release

| | |
|---|---|
| **Trigger** | `push` to `main` - the primary trigger, the push a merged `qa -> main` promotion makes; `schedule` (daily `0 9 * * *` cron - 09:00 UTC) as a safety net; `workflow_dispatch` for manual cuts, on `main` only. On a push, the `find-pr` job (`GITHUB_TOKEN`, read-only, no checkout) asks `commits/{sha}/pulls` for the merged PR into `main` whose merge commit is the pushed commit: head `qa` is `promotion` (runs `release`), any other is `hotfix` (runs `backmerge-hotfix`), none (an admin push) runs neither, and two fail the job; only PRs from this repository count, and a `Merge pull request #N from ...` commit with no PR named fails the job rather than skip a release. Both minting jobs name `bot` (a `pull_request` run's ref, `refs/pull/N/merge`, would be refused; #2383). |
| **Gate** | Each run cuts at most one release - `cut-release.mjs` writes `skip=true` when no fragments exist. |
| **What it does** | Runs `.github/scripts/cut-release.mjs`: scans `changelog.d/unreleased/*.md` fragments, groups bullets by `kind` into Keep-a-Changelog subsections, decides bump type (`minor-bump` fragment or Added/Changed/Removed/Deprecated → minor; only Fixed/Security → patch), writes the new `## [X.Y.Z]` section into `CHANGELOG.md`, bumps `package.json`, deletes consumed fragments (`git rm changelog.d/unreleased/*.md`), commits as `chore(release): vX.Y.Z (TYPE) [skip ci]`, tags `vX.Y.Z`, pushes commit + tag to `main`, and creates a matching GitHub Release with the assembled section as the body |
| **Fragment parsing** | `cut-release.mjs` and the PR-time lint (`scripts/lint-changelog-fragments.mjs`, in the `lint` chain) share one parser, `scripts/lib/changelog-fragment.mjs`, so the lint accepts exactly what the cut accepts. The parser tolerates extra front-matter keys (e.g. `issue:`); only `kind:` is required. Before #1664 a strict cut-side regex diverged from the tolerant lint and an `issue:`-bearing fragment broke the cut. |
| **No-op condition** | No `*.md` files in `changelog.d/unreleased/` → script writes `skip=true` and the workflow exits cleanly. Internal-only changes without a fragment do not trigger a release. |
| **Bootstrap** | One-time: on first run, if no `v0.1.0` tag exists, creates `v0.1.0` at SHA `cddb3a8` (last commit whose CHANGELOG content matched the current `[0.1.0]` section) and the matching GitHub Release. Subsequent runs no-op the bootstrap. |
| **Loop break** | The `[skip ci]` marker on the release commit: GitHub starts no `push` run for it, so it cannot re-fire this workflow (nor `deploy.yml`, which the last step dispatches instead). The tag push and the `qa` reset are not pushes to `main`. Do not remove the marker. |
| **qa reset** | On a `qa -> main` promotion only (`github.event_name == 'push'`, which `release` reaches only for a promotion), a final step force-updates `qa` to `main` (`git push origin +HEAD:refs/heads/qa`) so the next batch run starts from a clean integration branch. `schedule`/`workflow_dispatch` runs never reset `qa` (it may hold in-progress batch work); when they cut a release they merge `main` into `qa` instead (next row). The reset and the backmerge are mutually exclusive by their `if:`s. |
| **qa backmerge (#2058)** | Every other path that lands a commit on `main` merges `main` back into `qa` straight after its push, via the shared `.github/scripts/backmerge-main-into-qa.sh` (merge, never reset; no-op when `main` is already an ancestor of `qa`; a conflict fails the step with an `::error::` naming the files and leaves `qa` untouched; a merge that would change `.github/workflows/**` on `qa` fails fast without pushing, because the poke-memory-bot App has no `workflows` permission and GitHub refuses workflow-file updates from it (a maintainer merges and pushes by hand, or the App is granted `workflows: write` and `BACKMERGE_ALLOW_WORKFLOW_CHANGES=1` is set); only a non-fast-forward rejection (`qa` moved mid-run) is retried, from a fresh fetch after a 5s backoff, up to 3 attempts, and any other rejection fails at once; the caller's HEAD is restored on exit; tested by `scripts/backmerge-main-into-qa.test.mjs`). The producers: the `schedule`/`workflow_dispatch` release commit (the "Backmerge release into qa" step), and a hotfix or Dependabot PR merged into `main` (the `backmerge-hotfix` job). (`refresh-user-count.yml`'s daily stats commit was the third until the badge moved to the Worker's `GET /api/stats/users`, design D13.) **Rule: every new workflow that pushes to `main` must call this script straight after its push**, or `qa` drifts behind `main` (#1959, #1989, #2044). |
| **qa drift guard** | The daily safety net behind both the reset and every backmerge. The reset step is gated on `success()`, so a failed prior step (e.g. a `cut-release` crash) skips it, leaving `qa` un-reset (#1659/#1664); a backmerge can fail on a conflict or on a workflow-file change the App may not push. The sibling `qa-drift-check` job runs on the daily `schedule`/`workflow_dispatch` (not `push`, to avoid racing the reset), checks `git merge-base --is-ancestor origin/main origin/qa`, and opens/updates a marker-keyed (`<!-- qa-drift-check -->`) tracking issue when `main` is not an ancestor of `qa`. The issue lists the `main`-only commits (their subjects name the cause: a failed backmerge via `.github/scripts/backmerge-main-into-qa.sh`, a skipped reset, or a hand push to `main`) and only offers a reset of `qa` when it cannot discard work (`qa` has no commits of its own, or `git merge-tree` shows they add nothing `main` lacks); otherwise it prescribes merging `main` into `qa` (#2058). It is **alert-only** (no auto-reset): `qa` may carry un-promoted batch work a force-reset would destroy, so reconciliation stays human-in-the-loop. The issue auto-closes once `qa` is back in sync. Permissions: `contents: read` + `issues: write` (uses `GITHUB_TOKEN`, no App token / push). |
| **Deploy interaction** | The release commit carries `[skip ci]`, so its push does not run `deploy.yml`; the job's last step dispatches it on `main` (`gh workflow run deploy.yml --ref main`, with `actions: write`), so production is rebuilt with the bumped `package.json` and the new `CHANGELOG.md` section, and the in-app version banner (`NEXT_PUBLIC_APP_VERSION`) and What's new update. |
| **Prerequisite** | The `poke-memory-bot` App must be a bypass actor on **both** the `main-protection` ruleset (to land the release commit on `main`) and the `qa-staging` ruleset (to force-push the qa reset and push the backmerges). It has no `workflows` permission, so it cannot push a backmerge that changes `.github/workflows/**` (see the qa backmerge row). If a push step fails with a protected-branch error, that is the missing setup. |
| **Concurrency** | `group: auto-release` with `cancel-in-progress: false`: a running release is never cancelled, but GitHub keeps only one pending run a group, so a newer queued run replaces an older pending one (the cron and `qa-drift-check` catch a release lost that way). |

---

### `pokeapi-species-monitor.yml` - PokéAPI Species Monitor

| | |
|---|---|
| **Trigger** | Monthly `schedule` (`0 7 1 * *` - 07:00 UTC on the 1st); `workflow_dispatch`. Gated `if: github.repository == 'Frazzled-Productions/poke-memory'`. |
| **Job** | `monitor` |
| **What it does** | Detects upstream species growth (#1739, parent #1644). One HTTP call reads the live `/pokemon-species` `count`; it compares against the seeded default-form count derived from `lib/pokemon/generated-core.json` filtered to `isDefaultForm` (1025 today). On growth it opens, or updates in place (HTML marker `<!-- pokeapi-species-monitor -->`), a `priority:later` tracking issue listing the new species ids; no-op when counts match. The re-seed + binary review stay human-driven (no auto-PR). Species-count-to-species-count avoids the 10001+ mega/regional/gigantamax trap - never switch to `/pokemon`, never use the raw 1174 record count. |
| **Why not a failure monitor** | The alert IS the issue. The job exits 0 on growth (it files/updates the issue), so `cron-health-monitor.yml` does not flag it as failing. |
| **Health watch** | Registered in `cron-health-monitor.yml`'s `WORKFLOWS` list at 840h tolerance (matching the monthly `auto-deep-audit` entry). |
| **Required check** | No - cron, not a PR gate. |
| **Concurrency** | `group: pokeapi-species-monitor` with `cancel-in-progress: false`. |

---

### Removed workflows

Deleted on 2026-08-16 with the rest of the Claude automation (#2003 / #2004): `auto-issue`, `auto-pr`, `auto-review`, `auto-resolve`, `auto-retro`, `auto-retro-harvest`, `auto-backlog-groom`, `auto-deep-audit`, `auto-workflow-suggest`, `auto-app-suggest`, `auto-codequality-suggest`, `auto-digest-fanout`, `issue-overlap-scan`, `settings-coverage-audit`. Deleted in #2022 as dead leftovers: `ci-failure-autofix` and `vercel-failure-autofix` (gated on `auto/issue-*` branches nothing creates, posting `/fix` comments nothing reads), and the `extract-linked-issues.sh` helper only `auto-review.yml` called. Deleted in the move to Cloudflare (move-to-cloudflare): `qa-preview-deploy`, `vercel-preview-on-ready` and `stale-preview-check` (Vercel deploy hooks; `deploy.yml` previews every PR, including the promotion PR, which refreshes on each push to `qa`), and `e2e.yml` (its auth specs became `deploy.yml`'s `preview-e2e` job), with `scripts/vercel-ignored-build.sh`. Deleted later in the same change: `restore-test.yml`, the restore check that downloaded the newest production backup to a GitHub-hosted runner, a transfer the privacy notice does not cover; the restore check now runs inside Cloudflare as the production Worker's monthly Cron Trigger (owner ruling 20 November 2026, design D10), and `scripts/workflows-no-backups.test.mjs` fails if any workflow touches the backups again. `vercel.json` (reduced to `"git": { "deploymentEnabled": false }`, guarded by `scripts/vercel-config.test.mjs`) kept a still-connected Vercel Git integration from rebuilding pokememory.com until the Vercel project was deleted on 20 November 2026; both were removed in #2407. Their catalog entries are in git history before those PRs.

---

## Build gates

The local gate and CI catch type/build/test errors at different points:

### Local pre-PR gate (`npm run pre-pr`)

After pushing, before opening the PR, run **`npm run pre-pr`** (`scripts/pre-pr.mjs`, #1716) - it runs the full gate in order, fail-fast: lint -> typecheck -> build -> test -> coverage -> diff-coverage, and exits non-zero on the first failure. This is THE local gate; it mirrors the CI required checks (CI remains the enforcement layer) and removes the per-step skip risk of re-deriving the chain by hand.

- `npm run lint` (em-dash + i18n + pseudo-locale + agents-size) catches errors that do **not** surface in typecheck/build/test, so a hand-run that omits it ships a red PR (#1541).
- The diff-coverage leg is the one that has bitten most (green-locally-then-red on CI's per-diff bar, #1642 / #1646 / #1649): `test:coverage` enforces only the global floor; the 90% per-diff patch bar runs after it against the fresh `coverage/coverage-final.json`. Override the diff base for a main-targeting PR with `DIFF_COVERAGE_BASE=origin/main npm run pre-pr`.
- An opt-in `pre-push` git hook running the same command is documented but not installed by default.

**Pre-PR e2e smoke** for high-surface-area diffs (touching `app/layout.tsx`, `app/page.tsx`, `components/onboarding/**`, `components/Nav.tsx` / `BottomTabBar.tsx` / `MobileNavPaddingWrapper.tsx`, `lib/settings/persistence.ts`, or `playwright.config.ts`): run `scripts/pre-pr-smoke.sh` (chromium-only subset in the pinned Docker image). Same two-attempt budget.

**Push discipline.** Push with an explicit `git push origin <branch>` - never a bare `git push`. A worktree created via `git worktree add -b <branch> origin/qa` sets the branch's upstream to `origin/qa`, so a bare `git push` does NOT update `origin/<branch>`: at best it fast-fails (rejected, harmless), and at worst it silently pushes to `origin/qa` or no-ops, leaving the PR branch stale and CI red on the old commit. Always name the remote and branch (mirrors the `gh pr create --head <branch>` rule). Worked example: a pseudo-locale regen "pushed" but never landed on the PR branch (#1474).

### CI gate (`ci.yml`)

Runs on every `pull_request` event and every push to `main`: the same `typecheck && build && test` triple.

- Named checks: `test` and `e2e` (job IDs). `e2e` aggregates the parallel `e2e-browser` matrix legs into one status so the required-check name is stable. Branch protection requires both by name.
- Concurrent runs on the same ref are cancelled - only the latest push completes.

### Coverage gate (`coverage.yml`)

Runs on every `pull_request` event. Fails the `coverage` job on either a global-floor breach (`coverage.thresholds` in `vitest.config.ts`) or a diff-coverage breach (`scripts/diff-coverage.mjs`, 90% patch bar). See the `coverage.yml` catalog entry above for detail. `coverage` (`Test coverage report`) is a required check on both the `qa-staging` and `main-protection` rulesets as of #1742, so a breach blocks merge.

### Visual-regression gate (`visual-regression.yml`)

Runs on PRs that touch rendered UI (`components/**`, `app/**/*.tsx`, `app/globals.css`) or carry the `visual-regression` label. Compares committed Playwright screenshot baselines (`e2e/__screenshots__/`) against a fresh render of the two deterministic README surfaces (Stats, Journey) at a mobile and a desktop viewport, across the Chromium and WebKit engines. Practice, Pasture and Pokédex are excluded because their renders are not pixel-stable across runs (see `e2e/visual.spec.ts`). The job runs inside the pinned `mcr.microsoft.com/playwright` Docker image so Linux font rendering is deterministic; baselines are generated AND compared in the same image. A mismatch fails the `visual` job and uploads an expected/actual/diff report. Not a required check, and a non-matching PR does not run it. When a UI change is an intended visual update, regenerate baselines inside the Docker image (see the `visual-regression.yml` catalog entry above) and commit the changed PNGs in the same PR. For an in-CI one-click regeneration, dispatch `visual-baseline-update.yml` on `qa` with the feature branch as its `branch` input - it runs the same pinned image, refuses to push to `main` or `qa`, and is owner-gated. See the `visual-regression.yml` catalog entry for the exact local `docker run` command and the `visual-baseline-update.yml` entry for the CI path.

### Perf budget gate (`perf-budget.yml`)

Runs `e2e/perf-budget.spec.ts` on every pull request and on pushes to `main` / `qa`. The spec measures fresh-visitor time-to-interactive on the practice page with empty `storageState` (no localStorage, no IndexedDB seed) - it pre-dismisses the onboarding modal via `addInitScript`, navigates to `/`, and waits for the above-fold interactive element (the Reveal button or a documented end-state heading) to become visible. The wall-clock figure is logged on every run (look for `[perf-budget] project=...` in the job output) so the baseline can be tracked over time, and the assertion fails the job if it exceeds the per-project budget.

Current budgets, defined as the `BUDGETS` constant in `e2e/perf-budget.spec.ts`:

| Project | Budget |
|---|---|
| `chromium` | 5000 ms |
| `mobile-safari` | 8000 ms |

**Ratchet down only.** When a perf-improving change lowers the measured time meaningfully, lower the budget in the same PR so future regressions are caught at the new baseline. **Never** raise a budget to make a red run pass - investigate the cause first. A deliberate, justified regression (e.g. a feature that materially expands the seed payload) is the only case for raising a budget, and the PR description must explain why.

The spec body is gated on `PERF_BUDGET=1`. Without the env var, `test.skip(...)` short-circuits the test, so the spec is invisible to `ci.yml`'s `e2e-browser` matrix and to `preview-upload.yml`'s preview auth specs. The dedicated `perf-budget.yml` workflow is the only place it executes in CI; it runs the same pinned `mcr.microsoft.com/playwright:v1.63.0-noble` image as the other Playwright jobs for parity, builds locally, serves via `npm start`, and runs the spec on chromium and mobile-safari in parallel matrix legs. A `changes` filter mirrors the `e2e-browser` pattern so docs-only PRs report a no-op skip rather than burning the full 10–15 min build per leg.

**Status: non-required initially.** Per #1268, the check runs on every PR but does not gate merge. Promotion to required happens after one week of stable baseline - add the `perf-budget` aggregator job (the single stable check-name produced by this workflow; the matrix legs themselves render as `Perf budget (chromium)` and `Perf budget (mobile-safari)`) to the `qa-staging` and `main-protection` rulesets' required-checks list when the baseline has held without spurious failures. The aggregator mirrors `ci.yml`'s `e2e` pattern so the required-check name stays stable regardless of how the matrix evolves. No spec or workflow change is needed at promotion time.

### `paths-ignore` and label escape hatches don't compose (#1250)

When a workflow uses `paths-ignore` on a `pull_request` trigger, GitHub still fires `labeled` events on the PR, but the workflow re-evaluates `paths-ignore` against the PR's changed files and skips the run. Applying the escape-hatch label has no effect. If you need a label-based override, drop `paths-ignore` and gate the work inside the job (e.g. `if: contains(github.event.pull_request.labels.*.name, 'X')`).

---

## Scope warning

When the planner posts its plan, it assesses scope against four thresholds. When any is crossed, it appends a warning block:

| Threshold | Value |
|---|---|
| Distinct files | ≥ 4 |
| Distinct surfaces | ≥ 3 |
| Infra + logic, with files | ≥ 3 files |
| Acceptance criteria | ≥ 6 |

Before offering `/split`, the planner runs a **coupling check** - it sketches the boundary between proposed children and checks whether they would share surface area (same symbol name, same `localStorage` key or DB table, same leaf module directory, or same file). If coupling is found, `/split` is **not** offered; the warning still fires but the recommendation is to proceed as a single issue.

When children are cleanly independent, the warning includes a numbered **Suggested split** block; file the children by hand (the `/split` command was removed with `auto-issue.yml`).

---

## Dispatch throttle: detection and recovery

GitHub applies an undocumented per-repo throttle on `push` and `pull_request` event dispatch when automation density crosses an internal heuristic. This section documents how to identify and recover from it.

### Identifying the throttle

The signature is selective silence: `push` and `pull_request` events stop dispatching across all branches while `issues`, `issue_comment`, and `deployment_status` events continue normally.

Quick check - if the most-recent `push`-triggered run is >20 minutes old during active development, suspect the throttle:

```sh
gh api "repos/Frazzled-Productions/poke-memory/actions/runs?event=push&per_page=1" \
  --jq '.workflow_runs[0].created_at'
```

Compare against:

```sh
gh api "repos/Frazzled-Productions/poke-memory/actions/runs?event=issues&per_page=1" \
  --jq '.workflow_runs[0].created_at'
```

If `issues` events are recent but `push` events stopped 15+ minutes ago, the throttle is active.

### Confirmed non-recoveries (from 2026-05-12 incident)

These do **not** recover dispatch during an active throttle window:

- `gh pr close <N> && gh pr reopen <N>` - `pull_request: reopened` is also suppressed.
- Pushing an empty commit to the PR branch - `push` events are suppressed, so `pull_request: synchronize` does not fire. (At the time Vercel still picked up the commit; since the move to Cloudflare the preview deploy is a GitHub Actions job too, so nothing does.)

### Recovery procedure

1. **Wait for the window to clear.** Anti-abuse throttles typically lift in 15–60 minutes once the dispatch rate drops. Monitor by polling the push-event check above until a run newer than the suspected clear time appears.

2. **Identify stuck PRs.** The `pr-check-monitor` workflow will have posted `<!-- pr-check-monitor:{sha} -->` comments on any PR that had no `test` check dispatched within 20 minutes of opening. Use those comments as your recovery list.

3. **Re-trigger CI on each stuck PR.** Once `push` events resume, push an empty commit to each stuck branch:

```sh
git fetch origin
git checkout <branch-name>
git commit --allow-empty -m "chore: re-trigger CI after dispatch throttle"
git push
```

   The `synchronize` event will now dispatch and CI will pick up the commit.

4. **Verify CI ran.** Confirm the `test` check appears:

```sh
gh api "repos/Frazzled-Productions/poke-memory/commits/<sha>/check-runs?check_name=test" \
  --jq '.check_runs[].status'
```

### Root cause context

The throttle is triggered by automation density, not by any single workflow. High-volume bursts - e.g. 4 PR merges in 15 minutes, each cascading through 6–8 workflows plus parallel issue-comment automation - can exceed GitHub's (undocumented) per-repo heuristic for compute-heavier event types. Reducing steady-state dispatch rate (e.g. removing automatic labelling for issues and PRs) lowers the risk of re-triggering the throttle.

---

## Retrospectives

`auto-retro.yml` (per-issue retro comments) and `auto-retro-harvest.yml` (the weekly digest and recurring-pattern filer) were removed on 2026-08-16. [`docs/retros.md`](docs/retros.md) is the frozen digest of the retros they produced, kept as a historical record.

Behavioural-rule lessons (reusable conventions, not specific defects) are promoted to `AGENTS.md` by hand.
