## ADDED Requirements

### Requirement: The document language follows the app locale

`<html lang>` SHALL equal the active app locale (`en`, `ja`, `zh-Hans`, `zh-Hant`) once the locale is known,
and SHALL follow a locale switch without a reload. The body font SHALL be Geist with a CJK fallback chain that
prefers Japanese, Simplified or Traditional Han faces by `lang`.

#### Scenario: Japanese locale
- **WHEN** the app locale is `ja`
- **THEN** `<html lang="ja">` is set and Japanese text uses a Japanese face

#### Scenario: Switch locale
- **WHEN** the user switches from `en` to `zh-Hant`
- **THEN** `<html lang>` becomes `zh-Hant` without a reload

### Requirement: The app can be zoomed and skipped through

The viewport SHALL NOT set `maximumScale` or `userScalable`, so pinch-to-zoom works. Form inputs SHALL be at least
16 px on mobile so iOS does not zoom on focus. The first focusable element SHALL be a localised "Skip to main
content" link that moves focus to the page content.

#### Scenario: Pinch to zoom
- **WHEN** a user pinches on any page on a phone
- **THEN** the page zooms

#### Scenario: Skip link
- **WHEN** a keyboard user presses Tab once on a fresh page and then Enter
- **THEN** focus moves past the navigation to `#main-content`

### Requirement: Card and dialog text is readable in every theme intensity

Cards, dialogs and chart tooltips SHALL sit on `--surface` with `--surface-fg` text, never on the mascot-coloured
body. `--surface-fg` and `--surface-muted` SHALL meet 4.5:1 on `--surface` and `--surface-raised` for the brand
default and every curated mascot in accents, tinted and full, light and dark. Every curated mascot SHALL pass the
same palette checks as the generated palettes.

#### Scenario: Full intensity, light mode
- **WHEN** the theme intensity is full in light mode
- **THEN** card text is dark on the light card surface (at least 7:1 for the brand default; it was 1.43:1)

#### Scenario: Full intensity, dark mode
- **WHEN** the theme intensity is full in dark mode with any curated mascot
- **THEN** card text meets 4.5:1 on the card surface

### Requirement: Toasts, celebrations and hints are localised and reachable

Badge and protection toasts SHALL sit above the bottom tab bar on mobile and enter with motion only when Reduce
Motion is off. The milestone celebration SHALL follow the system dark mode, be dismissed by a focusable button or
Escape, and use localised copy. The swipe hint, toasts, celebration and Higher or Lower SHALL show no hard-coded
English in non-English locales.

#### Scenario: Toast with the bottom tab bar
- **WHEN** a badge toast shows on a phone using the bottom tab bar
- **THEN** it does not cover the tab bar

#### Scenario: Japanese celebration
- **WHEN** a streak milestone celebration shows in `ja`
- **THEN** its copy is Japanese and Escape dismisses it
