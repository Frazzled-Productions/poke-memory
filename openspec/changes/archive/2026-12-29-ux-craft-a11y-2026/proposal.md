## Why

The overnight 4-axis audit of `qa` at f5a931c3 found seven accessibility and craft blockers on the surfaces people use most, each measured with WCAG 2.1 relative luminance against the exact colours in source:

- All four grade buttons fail WCAG AA for their labels (Again 3.76:1, Hard 2.15:1, Good 3.77:1, Easy 2.77:1), and the breakdown bar under them swaps Good and Easy colours.
- 10 of 18 type badges fail AA (bug 1.98:1, grass 2.28:1).
- `full` light intensity paints white card text on pastel surfaces (1.43:1), and cards and dialogs sit on the mascot-coloured body.
- Pinch-to-zoom is disabled (`maximumScale: 1`, `userScalable: false`, WCAG 1.4.4).
- `<html lang>` is always `en`, so screen readers use the wrong voice and CJK text gets the wrong regional glyphs.
- The Geist webfont never applies: an unlayered `font-family: Arial` on `body` beats it.
- The Practice layout clips on landscape phones (640 to 767 px), the shortcut overlay lets Space and digits reach the card behind it, and the reverse sprite picker reads the answer to screen-reader users before they choose.

## What Changes

- Design tokens (`app/globals.css`): Geist plus a per-locale CJK fallback chain; `--surface-fg` / `--surface-muted` card text tokens; one AA grade palette (`--grade-*`, mirrored by `lib/theme/grade-palette.ts`); `card-rise` and `toast-in` motion tokens; a global Reduce Motion safety net. Dark `full` surfaces move to charcoal bases so card text keeps 4.5:1.
- Shell (`app/layout.tsx`, `app/page.tsx`): pinch-to-zoom restored, dark `themeColor` matches the dark body, a localised "Skip to main content" link, `<html lang>` follows the locale (`HtmlLangSync`), Practice desktop spacing moves from `sm:` to `md:`. The two inline `<script>` bodies are untouched.
- Panels (`lib/utils/class-names.ts`): `cardPanel`, `cardPanelPadded`, `dialogPanel` and `chartTooltipCard` sit on `bg-surface text-surface-fg`; dialogs cap at `90dvh` and scroll; subtle labels and chart ticks move to an AA zinc tone.
- Palettes: every type badge meets 4.5:1 (literal hex fills, unit-tested); every curated mascot passes the same `passesPaletteChecks` gate as the generated palettes.
- Practice: tactile elevated flashcards with a crisp reveal (`motion-safe` only), AA grade buttons with a bevel press and desktop keycap hints, one Good-green / Easy-blue palette on every grade surface, a capture-phase key trap in the shortcut overlay, `1`-`4` option keys on multiple-choice and picker cards, arrow keys in Higher or Lower, no answer spoiler on picker tiles, scrollable typed entry with 16 px inputs, mobile-safe scope panel.
- Chrome, toasts and dialogs: AA bottom tab bar, visible focus rings on mascot-coloured nav, safe-area padding and 44 px targets, toasts that clear the bottom tab bar, localised toast, celebration and swipe-hint copy, a working dark mode and keyboard dismiss on the milestone celebration, 16 px inputs and scroll caps in the sign-in, feedback and delete-account dialogs.
- Pokédex and Pasture: visible dark-mode silhouettes, mastery in tile accessible names, transliteration on the detail page, 44 px audio buttons, Pasture sparkles and hops honour Reduce Motion.

## Capabilities

### Modified Capabilities

- `review-session`: grade colours and contrast, flashcard surface and reveal motion, overlay key trap, option and arrow shortcuts, picker labels before answering.
- `pokedex-and-pasture`: tile silhouettes and accessible names, type badge contrast, Pasture reduced motion.
- `settings-onboarding-and-i18n`: `<html lang>`, font stacks, zoom, skip link, theme surface contrast, localised toasts and celebration.

## Also touches

- Review and quiz screens (home): yes, the main subject (see What Changes).
- Pokédex: yes, tiles, filter chips and detail page.
- Pasture: yes, reduced motion only.
- Stats: colours only, through the shared panel tokens, grade palette and type badges; no data change.
- Journey: colours only, through the shared panel tokens.
- Settings: colours only, through the shared panel tokens; delete-account dialog inputs.
- What's new: no change, because no new feature needs announcing; this is polish and accessibility.
- Guest mode (localStorage): no change, because nothing new is stored.
- Cloud sync and D1 migrations: no change, because no data shape changes.
- Superuser mode and QA-seed scenarios: no change in behaviour; `pretendAllMastered` still drives tile classes and the new accessible names follow it.
- Locales: every new string is in `en`, `ja`, `zh-Hans`, `zh-Hant`, and the pseudo-locale is regenerated.
- Push notifications and the service worker: no change.
- Sign-in: sign-in sheet layout only (scroll cap, 16 px inputs); no auth change.
- Privacy notice and sub-processors: no change, because no data is processed.
- Accessibility: yes, the main subject (keyboard, screen reader, zoom, reduced motion, contrast).
- README screenshots: regenerated where the six surfaces changed visibly.
- Changelog fragments and the release: one `changed` fragment; patch bump.
- CI and GitHub Actions: no change.

## Out of scope

- Files owned by the parallel security and speed PRs (`ReviewSession.tsx`, `useSwipeGrade.ts`, `StreakBadge.tsx`, `app/stats|settings|journey|pokedex|pasture/page.tsx`, root contexts, `lib/sync/**`, `lib/theme/stored-theme.ts`, headers and `package.json`).
- Text colours hard-coded in components that sit directly on the mascot body in `full` intensity, outside the shared panel tokens.
- A full onboarding redesign beyond tightening the existing modal.

## Owner decisions relied on

- 2026-12-28: the overnight 10,000x upgrade brief, with this change as PR 3 of three disjoint PRs (file and capability ownership in the audit's zero-overlap matrix).

## Removes

- The `font-family: Arial, Helvetica, sans-serif` body rule, the `maximumScale` / `userScalable` viewport lock, the per-component grade colour maps in `GradeButtons`, `SwipeHint`, `PracticeSidebar` and `GradeBreakdownBar`, and the dead `:global(.dark)` rules in `MilestoneCelebration.module.css`.

## Clarifications

- 2026-12-28: no grilling round; the brief came from the coordinator's audit, and the PR stays in draft for a blind cross-model review.
