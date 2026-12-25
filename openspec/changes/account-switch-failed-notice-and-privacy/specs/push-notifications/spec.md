## ADDED Requirements

### Requirement: Privacy notice lists sign-out as a push-subscription deletion trigger

The Web Push subscriptions section of `app/privacy/page.tsx` SHALL include `"when you sign out on that
device"` in the sentence listing when a push-reminder subscription is deleted, alongside turning the daily
reminder toggle off, deleting the account, browser/OS endpoint invalidation, and replacing the least
recently subscribed device at the 10-device cap.

#### Scenario: Reading the Web Push section in the privacy notice

- **WHEN** a visitor views `/privacy` in any locale
- **THEN** the Web Push subscriptions paragraph states that the subscription is deleted `"when you sign out on that device"` and the header reflects the revision date

Source: `app/privacy/page.tsx`; tests `app/privacy/page.test.tsx`.
