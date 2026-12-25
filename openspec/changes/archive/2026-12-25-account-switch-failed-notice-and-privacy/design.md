## Decisions

- **Expose `accountSwitchFailed` from `AuthProvider` rather than storing a separate localStorage flag.** The failure only happens when browser storage (IndexedDB or localStorage) is already refusing reads, writes or deletes, so relying on another storage write to display the notice would fail in the exact scenario it needs to report. Keeping the boolean in `AuthProvider` state works even when both IndexedDB and localStorage throw, and survives client-side navigation (`router.replace("/")` from `/auth/callback-complete`) because `AuthProvider` lives in the root layout.
- **Mount `AccountSwitchErrorBanner` in `app/layout.tsx` right below `MachineTranslationBanner`.** A failed switch can happen on any route (username sign-in to `/`, OAuth callback redirecting to `/`, or revisiting any route with an existing session cookie). Returning `null` whenever `accountSwitchFailed` is false guarantees zero DOM or layout impact on every normal load.
- **Keep the banner non-dismissible and exact to the approved copy.** While a switch has failed, the incoming user is not signed in and the device still holds the previous account's cards; hiding the notice would hide that risk, and no dismiss or retry label was approved.
- **Set `accountSwitchFailed` on both `guardAccountSwitch` failure and `finishAccountSwitch` failure.** Both leave the browser unable to finish switching because local storage could not be cleared.
- **Translate `auth.accountSwitchFailed` in all four catalogues and regenerate `xx-pseudo.json`.** Keeps `lint:i18n`, `lint:pseudo-locale` and `test:i18n-leak` green with zero hard-coded English in components.

## Unchanged behaviour

- WHEN `guardAccountSwitch` succeeds or no switch is needed THEN `accountSwitchFailed` SHALL CONTINUE TO be false and no notice SHALL render.
- WHEN a switch fails THEN `user` SHALL CONTINUE TO stay null and the previous account's local data and ownership SHALL CONTINUE TO stay untouched.
