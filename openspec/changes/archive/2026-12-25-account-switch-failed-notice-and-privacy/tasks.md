## 1. Failing-first tests

- [x] 1.1 Add failing-first tests in `app/privacy/page.test.tsx` asserting `"when you sign out on that device"` in the Web Push subscriptions deletion sentence and the updated notice date (`25 December 2026`).
- [x] 1.2 Add failing-first tests in `components/auth/accountSwitch.test.tsx` proving `AccountSwitchErrorBanner` renders the approved notice when archiving or clearing fails (including a cut-off switch) and stays hidden when switching succeeds or no switch fails.
- [x] 1.3 Add `components/auth/AccountSwitchErrorBanner.test.tsx` (all four locales + hidden/visible states) and `components/auth/AccountSwitchErrorBanner.i18n-leak.test.tsx` (pseudo-locale leak check).

## 2. Privacy notice update

- [x] 2.1 Add `"when you sign out on that device"` to the push-subscription deletion sentence in `app/privacy/page.tsx` and update `Last updated` to `25 December 2026`, verified by `app/privacy/page.test.tsx`.

## 3. Failed account-switch notice

- [x] 3.1 Expose `accountSwitchFailed` on `AuthContext` in `lib/auth/AuthContext.tsx`, set on `guardAccountSwitch` or `finishAccountSwitch` failure and cleared otherwise, verified by `components/auth/accountSwitch.test.tsx` and `components/auth/AuthProvider.test.tsx`.
- [x] 3.2 Add `auth.accountSwitchFailed` to `messages/{en,ja,zh-Hans,zh-Hant}.json` with the exact approved English copy, and regenerate `messages/xx-pseudo.json` via `npm run generate:pseudo-locale`, verified by `npm run lint:i18n` and `npm run lint:pseudo-locale`.
- [x] 3.3 Implement `components/auth/AccountSwitchErrorBanner.tsx` and mount it in `app/layout.tsx` inside `AuthProvider`, verified by `components/auth/AccountSwitchErrorBanner.test.tsx`, `components/auth/AccountSwitchErrorBanner.i18n-leak.test.tsx`, and `components/auth/accountSwitch.test.tsx`.

## 4. Changelog and verification

- [x] 4.1 Add `changelog.d/unreleased/2477-account-switch-wording.md` (`kind: fixed`), verified by `npm run lint:changelog`.
- [x] 4.2 Run `openspec validate --strict`, `npm run test:i18n-leak`, and `npm run pre-pr` (lint, typecheck, build, test, coverage, diff-coverage) through `~/.agents/bin/agent-pool test -- ...`.
