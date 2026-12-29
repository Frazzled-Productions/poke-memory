## MODIFIED Requirements

### Requirement: Install nudge (baseline)

`PwaInstallNudge`, mounted in the root layout, SHALL count one visit per browser session in
`appVisitCount` and render from the third visit when not dismissed on `android` or `ios`, as a fixed
floating overlay so post-hydration mount causes zero layout shift. Android SHALL show an install button;
iOS SHALL show manual steps. Dismissing or accepting SHALL set `onboarding.installNudgeDismissed`. A
rejected prompt SHALL be swallowed.

#### Scenario: Second visit

- **WHEN** `appVisitCount` is 2
- **THEN** the nudge renders nothing

#### Scenario: Third visit mounts after hydration

- **WHEN** `appVisitCount` reaches 3 on an eligible browser
- **THEN** the nudge renders as a fixed floating overlay without shifting main document flow

#### Scenario: Dismissed on another device

- **WHEN** a signed-in player dismisses the nudge on one device and settings sync
- **THEN** `onboarding.installNudgeDismissed` travels with the settings blob and the nudge stays hidden
  on their other devices, while `appVisitCount` stays per device

#### Scenario: Install tapped again after a dismissal

- **WHEN** the same event's `prompt()` rejects
- **THEN** nothing visible happens and the nudge stays (#2325)

Source: `components/onboarding/PwaInstallNudge.tsx`, `components/onboarding/PwaInstallNudge.i18n.test.tsx`.

### Requirement: Precache manifest (baseline)

The worker SHALL precache `.next/static` JS and CSS, root `public` PNG, SVG, ICO and webmanifest files, and
`public/pokemon-data/*.json`, excluding sprites, `generated-flavor.json`, and `generated-locale-names.json`,
with a 2 MiB per-file cap. Outdated precaches SHALL be cleaned up on update.

#### Scenario: Flavour text

- **WHEN** the manifest is built
- **THEN** `generated-flavor.json` is not in it and is cached only by use

#### Scenario: Locale names excluded from precache

- **WHEN** the manifest is built
- **THEN** `generated-locale-names.json` is not in the precache manifest and is cached at runtime via stale-while-revalidate when requested

Source: `scripts/build-sw.mjs`, `app/sw.ts`.

### Requirement: Sprites and cries served from IndexedDB (baseline)

The `idb-first` route SHALL cache an in-memory `hasOfflinePack` boolean (initialised via store count on
first request and reset on an offline-pack update message). When `hasOfflinePack` is `false`, `/sprites/`
and `/cries/` requests SHALL bypass IndexedDB directly to `fetch`. Otherwise it SHALL look up the
pathname in `offline-pack`, racing a 1.5 second timeout, and fall back to `fetch` on miss, timeout or
error.

#### Scenario: Non-pack user loads sprites

- **WHEN** `offline-pack` is empty and multiple `/sprites/` requests arrive
- **THEN** the worker checks the store count once, caches `hasOfflinePack = false`, and subsequent sprite and cry requests bypass IndexedDB directly to `fetch`

#### Scenario: Pack downloaded, offline

- **WHEN** `/sprites/pokemon/webp/25/320.webp` is in the store
- **THEN** it is served from IndexedDB with no network use

#### Scenario: Pack downloaded after worker boot

- **WHEN** the worker previously cached `hasOfflinePack = false` and receives an offline-pack invalidation message
- **THEN** `hasOfflinePack` is reset so subsequent sprite and cry requests check IndexedDB

#### Scenario: IndexedDB stalls

- **WHEN** the lookup takes over 1.5 seconds
- **THEN** the handler falls back to the network, and offline that fetch fails

Source: `app/sw.ts`, `lib/pwa/swIdb.ts`.

### Requirement: App icon due count (baseline)

Where `setAppBadge` exists, `usePwaBadge` SHALL set the badge to `computeQueueCount`'s total and clear it
at zero, with no session, and on unmount. On same-tab `SESSION_CHANGED_EVENT` updates it SHALL use the
in-memory session payload instead of re-parsing IndexedDB and skip only the single paired `storage` event
from the same tick. Later storage-only resets, cross-tab storage events, and settings changes SHALL always
resync from IndexedDB.

#### Scenario: Same-tab card grade fires session change

- **WHEN** a card is graded and `saveSession` dispatches paired `storage` and `SESSION_CHANGED_EVENT` notifications
- **THEN** `usePwaBadge` updates the badge once from the in-memory session without calling `loadSession()`

#### Scenario: Storage-only reset or cross-tab update after a same-tab grade

- **WHEN** a storage-only reset or cross-tab `storage` event fires later with an unchanged window epoch
- **THEN** `usePwaBadge` reads IndexedDB and updates or clears the badge

#### Scenario: Cards due

- **WHEN** 12 cards are due and a settings save fires
- **THEN** the badge shows 12

#### Scenario: No session

- **WHEN** `loadSession` returns null
- **THEN** the badge is cleared

Source: `components/pwa/usePwaBadge.ts`, `lib/review/persistence.ts`, `components/pwa/usePwaBadge.test.tsx`.

### Requirement: Tab title due count (baseline)

`useDocumentTitleBadge` SHALL prefix the title with `(N)` from the same count, strip it at zero and on
unmount, and reapply it when a route changes the `<title>`. On same-tab `SESSION_CHANGED_EVENT` updates
it SHALL update the title once from the in-memory session without calling `loadSession()` and skip only
the single paired `storage` event from the same tick so later storage-only resets and cross-tab refreshes
always resync.

#### Scenario: Same-tab card grade updates document title

- **WHEN** a card is graded and `saveSession` dispatches paired `storage` and `SESSION_CHANGED_EVENT` notifications
- **THEN** `useDocumentTitleBadge` updates `document.title` once without re-reading IndexedDB

#### Scenario: Storage-only reset or cross-tab update after a same-tab grade

- **WHEN** a storage-only reset or cross-tab `storage` event fires later with an unchanged window epoch
- **THEN** `useDocumentTitleBadge` reads IndexedDB and updates or clears the title prefix

#### Scenario: Route change

- **WHEN** a navigation replaces the title with 8 cards due
- **THEN** the title becomes `(8) <route title>`

#### Scenario: Nothing due

- **WHEN** the count is 0
- **THEN** the title has no prefix

Source: `components/pwa/useDocumentTitleBadge.ts`, `lib/review/persistence.ts`, `components/pwa/useDocumentTitleBadge.test.tsx`.
