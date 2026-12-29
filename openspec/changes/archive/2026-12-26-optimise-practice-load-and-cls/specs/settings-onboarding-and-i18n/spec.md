## MODIFIED Requirements

### Requirement: First-visit modal on Practice (baseline, current behaviour)

`/` SHALL mount the modal, wait until `authLoading` is `false`, and open while `firstVisitOnboardingDismissed` is not true, including after a reset. Close, Get started, Escape and the Audio settings link (`prefetch={false}`) SHALL set the flag. The guest storage section SHALL show only when auth resolves to no user. While open, `#app-root` SHALL be inert and aria-hidden, scroll locked and Tab trapped. On close it tries to restore focus before `#app-root` stops being inert (#2316).

#### Scenario: Modal waits for auth before opening
- **WHEN** `/` mounts while `useAuth().loading` is `true`
- **THEN** the onboarding dialog does not render until `loading` becomes `false`, and then renders complete with the guest storage section for guests without shifting

#### Scenario: Dismissed once
- **WHEN** the user closes the modal and reloads
- **THEN** it stays closed

#### Scenario: Signed-in visitor
- **WHEN** a signed-in user sees the modal
- **THEN** the guest storage section is absent

## ADDED Requirements

### Requirement: Saved favourite sprite restores synchronously before async palette refresh

`FavouriteThemeProvider` SHALL restore the stored favourite into context state synchronously on mount so `FavouriteMascot` and `ThemeWatermark` render the saved sprite immediately without a fallback swap, while applying corrected palette colours once the on-demand palette module resolves. The inline `<head>` boot script SHALL preload the saved favourite's mascot and watermark WebP sprites at DPR-matched widths (`32`/`180` on 1x; `64`/`320` on 2x/3x).

#### Scenario: Returning user with a saved favourite theme on 2x display
- **WHEN** a returning user has a saved favourite with `themeIntensity: "tinted"` on a 2x display
- **THEN** the inline `<head>` boot script preloads `/sprites/pokemon/webp/<id>/64.webp` and `/sprites/pokemon/webp/<id>/320.webp`, and `FavouriteThemeProvider` restores the saved favourite synchronously on mount
