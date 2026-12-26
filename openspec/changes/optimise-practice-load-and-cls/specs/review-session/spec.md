## MODIFIED Requirements

### Requirement: Nothing builds until the seed has loaded (baseline)

`<head>` SHALL preload `generated-core.json` (high priority) and `generated-chains.json` with `as="fetch"` and `crossOrigin="anonymous"`, matching `credentials: "same-origin"` in `loadSeed()`. `ReviewSession` SHALL start `loadSession()` on mount in parallel with seed loading and wait for the seed before building or hydrating. While loading, it SHALL show a busy skeleton keyed distinctly from `ReviewCardLayout`; on seed error it SHALL show a localised alert with a retry button.

#### Scenario: Seed preload matches fetch credentials
- **WHEN** the home page HTML loads
- **THEN** `<head>` emits `<link rel="preload" as="fetch" crossOrigin="anonymous">` for both `generated-core.json` and `generated-chains.json`, and `loadSeed()` fetches both with `credentials: "same-origin"`

#### Scenario: Parallel session read while seed loads
- **WHEN** `ReviewSession` mounts before `useSeed()` resolves
- **THEN** `loadSession()` starts immediately on mount while the busy skeleton renders

#### Scenario: Seed fetch fails offline
- **WHEN** the seed cannot be fetched
- **THEN** an alert with a retry button shows, and no session is built or saved

### Requirement: Reveal shows the answer without a pop-in (baseline)

Reveal SHALL pick a fact for the card, warm `loadFlavorTexts()` in the background if not yet ready, wait for the evolution answer sprite to decode via its DPR-matched pre-generated WebP variant (bounded by the decoder's time limit), then show the answer, lock the card and play the cry and spoken name by setting. The cry SHALL finish before the name is spoken. Cry cards SHALL not replay their cry. Decoding SHALL block a second reveal, and leaving during decode SHALL stop the rest.

#### Scenario: Slow decode
- **WHEN** the decode has not finished on an evolution card
- **THEN** the answer stays hidden until it finishes or times out

#### Scenario: Name card
- **WHEN** a name card is revealed
- **THEN** no decode wait applies and background flavour-text loading starts if not yet cached

## ADDED Requirements

### Requirement: Non-critical data and secondary route prefetches stay off the Practice boot waterfall

`ReviewSession` SHALL NOT call `loadFlavorTexts()` eagerly on mount; it SHALL defer background loading until after the first card is ready and the browser is idle (or on first card reveal). Shell, navigation, footer, sidebar, and onboarding links to secondary routes SHALL set `prefetch={false}` so Practice boot issues zero speculative RSC route prefetches.

#### Scenario: Cold Practice load avoids flavour JSON and speculative RSC requests
- **WHEN** a guest opens `/` on a cold load
- **THEN** `generated-flavor.json` is not requested before the first card is ready and idle, and zero `?_rsc=` route prefetch requests fire

#### Scenario: Idle deferral warms flavour text after first card
- **WHEN** the first Practice card finishes loading and the idle deferral timer elapses
- **THEN** `loadFlavorTexts()` runs in the background

### Requirement: DPR-matched WebP decode-ahead and lookahead preloading

`resolveSpriteDecodeUrl`, `decodeSpriteUrls`, `warmDecodeSprites`, and the boot sprite hint writer SHALL map raw `/sprites/pokemon/<id>.png` paths to the pre-generated WebP width selected by `next/image`'s `1x`/`2x` `srcSet` for `window.devicePixelRatio`. `ReviewSession` SHALL take two heads from `newQueue` (`newQueue.slice(0, 2)`) alongside `reviewQueue` and `dueLearning`, and `SpritePreloader` SHALL proactively call `warmDecodeSprites`.

#### Scenario: Retina 2x display decodes 320.webp for reverse picker tiles
- **WHEN** `window.devicePixelRatio` is 2 and a reverse card is active or decoded ahead
- **THEN** `resolveSpriteDecodeUrl`, `decodeSpriteUrls`, `warmDecodeSprites`, and `poke-memory:boot-sprite-hint:v1` all use `/sprites/pokemon/webp/<id>/320.webp` matching `next/image`'s 2x candidate

#### Scenario: Standard 1x display decodes 150.webp for reverse picker tiles
- **WHEN** `window.devicePixelRatio` is 1 and a reverse card is active or decoded ahead
- **THEN** `resolveSpriteDecodeUrl`, `decodeSpriteUrls`, `warmDecodeSprites`, and `poke-memory:boot-sprite-hint:v1` all use `/sprites/pokemon/webp/<id>/150.webp`

### Requirement: Validated boot sprite hints preload before hydration

The inline `<head>` boot script SHALL preload validated allowlisted WebP hints from `poke-memory:boot-sprite-hint:v1` on `/` only when `updatedAt` is finite, within 24 hours old, and no more than 60 seconds in the future.

#### Scenario: Future-dated boot sprite hint is rejected before paint
- **WHEN** `poke-memory:boot-sprite-hint:v1` contains an `updatedAt` more than 60 seconds in the future
- **THEN** both `readBootSpriteHint()` and the inline `<head>` boot script ignore it and emit no `<link rel="preload" as="image">`

#### Scenario: Valid boot sprite hint preloads on Practice
- **WHEN** `poke-memory:boot-sprite-hint:v1` holds valid WebP URLs within TTL on `/`
- **THEN** the inline `<head>` boot script appends `<link rel="preload" as="image" fetchpriority="high">` for each URL

### Requirement: Practice shell and card geometry reserve stable layout dimensions

`Nav`, `MobileNavSlot`, `NavLinks`, `StreakBadge`, `Footer`, `PokemonCard`, `EvolutionCardLayout`, `MultipleChoiceNameCard`, `TypedEntryNameCard`, and `SpritePicker` SHALL reserve stable dimensions across SSR, hydration, and image load (`Footer` hidden pre-mount while retaining PokéAPI attribution and UK company disclosure `17258540` in SSR HTML; explicit square sprite dimensions; `grid-rows-2` on `SpritePicker`).

#### Scenario: Default bottom-nav guest loads Practice without layout shift
- **WHEN** a guest loads `/` on a 390x844 mobile viewport (cold or warm reload)
- **THEN** CLS stays at 0.0000 and SSR HTML still includes PokéAPI attribution and company number `17258540`
