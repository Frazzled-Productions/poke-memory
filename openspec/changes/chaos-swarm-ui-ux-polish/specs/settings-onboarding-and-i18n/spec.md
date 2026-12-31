## MODIFIED Requirements

### Requirement: Machine-translation banner (baseline, current behaviour)

Outside English the banner SHALL show until dismissed for that locale, floating in `#floating-top-stack` at the root layout level (with zero layout shift and a 44x44 px dismiss button) and inline inside the first-visit modal's scrollable body. Dismissing SHALL write `poke-memory:mt-banner-dismissed:<locale>` and add the locale to `dismissedMtBannerLocales`. `useAppLocale` reads the cookie once and re-reads only on a `storage` event (#2313).

#### Scenario: English
- **WHEN** the app language is English
- **THEN** no banner renders

#### Scenario: Switch to Japanese in Settings
- **WHEN** the user switches from English to Japanese with no reload
- **THEN** no banner shows until the page is reloaded

#### Scenario: Dismissed on another device
- **WHEN** a pull brings a cloud dismissal
- **THEN** it is written to the local key, and a mounted banner stays until its next mount

#### Scenario: Reset progress
- **WHEN** a user who dismissed the banner resets progress
- **THEN** the standalone key is cleared and the banner returns until a pull rewrites the key

#### Scenario: Cookie set before load
- **WHEN** the page loads with cookie `ja` and no dismissal
- **THEN** the banner floats above content without compressing `[data-card-region]` and its dismiss button is at least 44x44 px

## ADDED Requirements

### Requirement: Mobile bottom tab bar stays anchored to the viewport bottom

On mobile viewports below `md`, `BottomTabBar` (and `BottomTabBarFallback`) SHALL be fixed to the viewport bottom (`position: fixed; bottom: 0; inset-x: 0`) with `env(safe-area-inset-bottom)` padding and AX5-safe tab sizing, while `body` tracks `100svh` / `100dvh`. `BottomTabBar` SHALL sync `--bottom-nav-height` (`0px` in hamburger mode), and `MobileNavPaddingWrapper` SHALL reserve matching bottom clearance so scrollable pages clear the bar.

#### Scenario: Scrolling a tall page on mobile
- **WHEN** a user scrolls `/settings` to the very bottom on a `375x667` viewport
- **THEN** the bottom tab bar remains flush with the viewport bottom (`<= 2 px`) and the `Advanced` section sits fully above the tab bar

#### Scenario: AX5 large text scaling across routes
- **WHEN** the root font size is 32 px on a `390x844` viewport across `/`, `/stats`, `/journey`, `/pokedex`, `/pasture`, `/settings`, and `/whats-new`
- **THEN** all five tabs remain inside the viewport flush at `bottom: 0` with zero horizontal overflow on every route

### Requirement: Customer-facing UI copy avoids internal developer and QA jargon

Customer-visible catalogue copy in `en`, `ja`, `zh-Hans`, and `zh-Hant` SHALL describe features in plain user language and SHALL NOT leak internal developer or QA terms (`superuser`, `pretend-all-mastered`, `re-seed`, `current seed`, `pre-fetch`).

#### Scenario: Closest-to-mastery sort info panel
- **WHEN** a user opens the Closest-to-mastery info button on `/pokedex`
- **THEN** the explanation describes mastery ordering in plain language without mentioning superuser mode
