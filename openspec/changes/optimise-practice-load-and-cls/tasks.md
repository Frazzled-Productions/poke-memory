## 1. Early seed discovery and parallel session load

- [x] 1.1 Preload `generated-core.json` (`fetchPriority="high"`) and `generated-chains.json` from `app/layout.tsx` `<head>` with `crossOrigin="anonymous"`, matching `credentials: "same-origin"` in `lib/pokemon/seed-async.ts`. Verified by `app/layout.test.tsx` and `lib/pokemon/seed-async.test.ts`.
- [x] 1.2 Start `loadSession()` on mount in `ReviewSession.tsx` in parallel with seed loading. Verified by `components/review/ReviewSession.perf.test.tsx`.

## 2. Initial payload and request waterfall reduction

- [x] 2.1 Defer `loadFlavorTexts()` until after the first card is ready and idle (plus reveal-time warm-up). Verified by `components/review/ReviewSession.perf.test.tsx` and live Chrome network capture (`flavor: null` on boot, 172.6 KB cold JSON transfer).
- [x] 2.2 Set `prefetch={false}` on secondary shell, nav, footer, sidebar, and onboarding `<Link>` elements. Verified by `components/Footer.test.tsx`, `components/NavLinks.test.tsx`, `components/BottomTabBar.test.tsx`, and live Chrome capture (`rscCount: 0`).

## 3. DPR-matched sprite preloading, decode-ahead, and lookahead

- [x] 3.1 Add `resolveResponsiveSpriteWidth` in `lib/sprites/imageLoaderHelpers.ts` and wire `resolveSpriteDecodeUrl` / `decodeSpriteUrls` / `warmDecodeSprites` in `lib/sprites/decode.ts` so 1x and 2x/3x Retina displays decode the exact WebP candidate selected by `next/image`. Verified failing-first in `components/sprites/decode.test.tsx` and `components/review/ReviewSession.perf.test.tsx`.
- [x] 3.2 Add proactive lookahead GPU decode in `components/sprites/SpritePreloader.tsx` and fix `newQueue.slice(0, 2)` in `ReviewSession.tsx`. Verified by `components/sprites/SpritePreloader.test.tsx` and live Chrome sprite capture.
- [x] 3.3 Persist validated boot sprite hints (`lib/sprites/bootSpriteHint.ts`, `KEY_BOOT_SPRITE_HINT`) and preload them plus DPR-matched favourite sprites in the inline `<head>` script with future-timestamp rejection (`<= now + 60_000`). Verified failing-first by executing the actual boot script in `app/layout.test.tsx`, plus `lib/sprites/bootSpriteHint.test.ts` and `lib/storage/keys.test.ts`.

## 4. Zero-CLS layout geometry and disclosure preservation

- [x] 4.1 Gate `FirstVisitOnboardingModal` render on `!authLoading` so the guest storage section never shifts an open dialog. Verified by `components/onboarding/FirstVisitOnboardingModal.test.tsx`.
- [x] 4.2 Reserve fixed dimensions on `Nav`, `MobileNavSlot`, `NavLinks`, `StreakBadge`, `Footer` (hidden pre-mount with SSR PokéAPI attribution and UK company disclosure `17258540` intact), `ReviewSession` skeleton (distinct React key), `PokemonCard`, `EvolutionCardLayout`, `MultipleChoiceNameCard`, `TypedEntryNameCard`, and `SpritePicker` (`grid-rows-2`, `aspect-square`), and restore stored favourite synchronously in `FavouriteThemeProvider`. Verified by `components/review/SpritePicker.test.tsx`, `components/theme/FavouriteThemeProvider.test.tsx`, SSR HTML checks, and live Chrome runs (`clsMax: 0.0000` across all 8 cold/warm runs).
