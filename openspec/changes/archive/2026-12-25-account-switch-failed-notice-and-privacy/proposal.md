## Why

Two wording items were left out of the shared-device account-switch and sign-out fixes (#2476, #2482) pending owner approval (#2477):

1. When an account switch cannot proceed because the previous account's local storage cannot be archived or cleared, the incoming user stays unsigned-in on this device and sees the previous account's cards without any explanation.
2. Signing out now deletes this browser's Web Push reminder subscription, so the privacy notice's list of when a subscription is deleted is incomplete until sign-out is named.

## What Changes

- Expose `accountSwitchFailed` on `AuthContext` (`lib/auth/AuthContext.tsx`) whenever `guardAccountSwitch` or `finishAccountSwitch` fails to archive or clear local storage, resetting it to `false` on any successful resolution or normal sign-out.
- Render an `AccountSwitchErrorBanner` (`role="alert"`) in `app/layout.tsx` inside `AuthProvider` displaying the owner-approved notice (translated in `en`, `ja`, `zh-Hans`, `zh-Hant` and regenerated in `xx-pseudo`) whenever `accountSwitchFailed` is true, and nothing otherwise.
- Update the Web Push subscriptions section of `app/privacy/page.tsx` to include `"when you sign out on that device"` in the sentence listing when a subscription is deleted, and update the notice's `Last updated` date to 25 December 2026.

## Capabilities

### Modified Capabilities

- `accounts-and-auth`: expose `accountSwitchFailed` in `AuthProvider` and show the approved notice when an account switch cannot archive or clear local storage.
- `push-notifications`: privacy notice lists signing out on that device as a push-subscription deletion trigger.

## Also touches

- Review and quiz screens (home), Pokédex, Pasture, Stats, Journey, Settings and What's new: the failed-switch alert banner sits in the root layout above `ScrollRegion` so it is visible on whichever route the user lands on when a switch fails; it renders nothing on normal loads.
- Guest mode (localStorage): no change, because a guest load has no failed switch and the banner stays hidden.
- Cloud sync and database migrations (D1): no change, because no cloud table, RPC or sync write changes.
- Superuser mode and QA-seed scenarios: no change to mastery or write-guard behaviour; the error notice still shows if a switch fails.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale): adds `auth.accountSwitchFailed` to all four catalogues and regenerates `messages/xx-pseudo.json`.
- Push notifications and the service worker (offline): no runtime behaviour change; only the privacy notice copy is updated to match #2482.
- Sign-in: failed switches through either sign-in path (username or OAuth via `/auth/callback-complete`) surface the notice via `AuthProvider`.
- Privacy notice and sub-processors: adds `"when you sign out on that device"` to the Web Push subscription deletion sentence in `app/privacy/page.tsx` and updates `Last updated` to 25 December 2026; no sub-processor change.
- Accessibility (keyboard, screen reader, reduced motion): uses `role="alert"` so assistive technology announces the notice when a switch fails; no animation or focus trap.
- README screenshots: no change, because normal loads render no banner and the privacy page is not a screenshot surface.
- Changelog fragments and the release: adds one `fixed` fragment (`changelog.d/unreleased/2477-account-switch-wording.md`).
- CI and GitHub Actions: no workflow change.

## Out of scope

- Changing how `guardAccountSwitch` or `finishAccountSwitch` archives, clears or recovers storage (#2476, #2482).
- The remaining non-wording sync leftovers tracked in #2479.
- Adding a dismiss or retry button with unapproved copy.

## Owner decisions

- 25 December 2026 (Item 136 / #2477): approved exact English copy for the failed account-switch notice: `"Could not switch accounts on this browser because local storage could not be cleared. Try again, or clear site data in your browser settings."`
- 25 December 2026 (Item 136 / #2477): approved adding `"when you sign out on that device"` to the push-subscription deletion sentence in `app/privacy/page.tsx`.

## Removes

Nothing, because both changes add missing user-facing wording without replacing existing behaviour or settings.

## Clarifications

None needed on 25 December 2026; both wordings were approved verbatim by the owner in Item 136 (#2477).
