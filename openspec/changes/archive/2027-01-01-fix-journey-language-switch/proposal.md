# Proposal: Refresh Journey page when Pokémon-name language changes (#2339)

## Why
On the Journey page, the language switcher in the status bar saves the chosen `activePokemonNameLocale` and dispatches `SETTINGS_SAVED_EVENT`. The status bar, language breakdown, and Pokémon names update immediately, but the Journey page's load effect does not subscribe to settings saves or cross-tab settings storage updates. As a result, the mastery snapshot, collection timeline, close-to-mastery list, next-badge hint, and records remain stuck on the previous language until the page remounts.

## What Changes
- Extract a pure reload-coordination state machine and settings fingerprint helper in `lib/journey/settingsReload.ts` (`resolveJourneyLocale`, `isJourneySettingsStorageKey`, `buildJourneySettingsFingerprint`, `createJourneyReloadState`, `reduceJourneyReloadState`).
- Subscribe `app/journey/page.tsx` to `SETTINGS_SAVED_EVENT` and `storage` events for `KEY_SETTINGS` (and `null` for `storage.clear()`), reloading Journey whenever the active Pokémon-name locale or another Journey-relevant setting changes.
- Suppress self-emitted `SETTINGS_SAVED_EVENT` notifications during retroactive badge awards so awarding a badge on load never triggers a duplicate load, ignore unrelated UI preference writes (such as hint dismissals), cancel stale in-flight async loads on rapid language switches, stage local state commits after `loadGradeLog` finishes, and clear stale timeline / evolution wall / close-to-mastery state behind their per-section skeletons while a cloud pull is in flight.
- Add RED-before-GREEN component regression tests in `app/journey/page.test.tsx` and a 300-seed deterministic invariant suite in `lib/journey/settingsReload.invariant.test.ts`.

## Non-Goals
- No new user-facing controls, toggles, or UI chrome.
- No changes to the status bar or `LanguageSwitcher` component.
