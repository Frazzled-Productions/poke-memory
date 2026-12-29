## 1. Tokens, shell and palettes

- [ ] 1.1 Geist + per-locale CJK font chain, `--surface-fg` / `--surface-muted`, `--grade-*` tokens, motion tokens, surface re-scoping in `full` and the Reduce Motion safety net in `app/globals.css`; verified by `lib/theme/surface-contrast.test.ts` and `lib/theme/grade-palette.test.ts`.
- [ ] 1.2 Restore pinch-to-zoom, align the dark `themeColor`, add the localised skip link and `HtmlLangSync`; verified by `components/i18n/HtmlLangSync.test.tsx` and `e2e/ux-a11y.spec.ts` (zoom, lang, skip link).
- [ ] 1.3 Move Practice spacing from `sm:` to `md:` in `app/page.tsx`, `ReviewCardLayout` and the card layouts; verified by the landscape test in `e2e/ux-a11y.spec.ts`.
- [ ] 1.4 Panel family on `bg-surface text-surface-fg`, dialog scroll cap, AA subtle labels in `lib/utils/class-names.ts`; verified by `lib/utils/class-names.test.ts`.
- [ ] 1.5 AA type badges and curated palettes; verified by `lib/pokemon/types.test.ts` and `lib/theme/curated-pokemon.test.ts` (both failed before the palette change).
- [ ] 1.6 Sync `app/audit-themes/page.tsx` with the CSS recipes and grade palette; verified by the typecheck and the build.

## 2. Practice craft

- [ ] 2.1 AA grade buttons, bevel press, full-opacity tabular previews, desktop keycaps, one grade palette across `GradeButtons`, `SwipeHint`, `PracticeSidebar`, `GradeBreakdownBar`, `GradeDistributionChart`; verified by their component tests.
- [ ] 2.2 Shortcut overlay key trap, `aria-modal`, focus restore, Cmd/Ctrl+Z row; verified by `GradeButtons.test.tsx` and `e2e/ux-a11y.spec.ts`.
- [ ] 2.3 Elevated flashcard surface and `motion-safe` reveal across the card layouts; typed entry scroll and 16 px input; feedback hold flushed on unmount; verified by component tests.
- [ ] 2.4 Option keys on multiple-choice and picker cards, arrow keys and an always-mounted live region in Higher or Lower, no picker spoiler; verified by their component tests and `ReviewSession.test.tsx`.
- [ ] 2.5 Scope panel mobile overlay and focus rings, quieter passive badges, localised scope and badge labels; verified by component tests.

## 3. Chrome, toasts, dialogs

- [ ] 3.1 Nav and sign-in contrast on the mascot bar, focus rings, AA bottom tab bar, safe areas, 44 px targets (the desktop nav stays non-sticky so it never covers page controls); verified by component tests.
- [ ] 3.2 Toast offsets and entrance, localised toast, celebration and hint copy, celebration dark mode and Escape; verified by component and i18n-leak tests.
- [ ] 3.3 16 px inputs and scroll caps in the sign-in, feedback and delete-account dialogs, localised delete-account copy, quiet feedback counter; verified by component tests.

## 4. Pokédex and Pasture

- [ ] 4.1 Dark silhouettes, focus rings and accessible names on tiles, no locked-name leak (#2297); verified by `PokedexGrid` tests in all four locales.
- [ ] 4.2 Transliteration on the detail page and evolution cards; 44 px audio buttons; Pasture reduced motion; verified by component tests and `Pasture.module.test.ts`.

## 5. Verification

- [ ] 5.1 Locales and pseudo-locale: `npm run lint:i18n`, `npm run lint:pseudo-locale`, `npm run test:i18n-leak`.
- [ ] 5.2 `npm run pre-pr` (lint, typecheck, build, tests, coverage floor, diff coverage).
- [ ] 5.3 Before and after screenshots and contrast metrics in the PR body; README screenshots regenerated.
