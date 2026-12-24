## MODIFIED Requirements

### Requirement: Service worker build (baseline)

`scripts/build-sw.mjs` SHALL run after `next build` and write `public/sw/sw.js` as a static file, baking
in the precache manifest, the `package.json` version and the public VAPID key. It SHALL fail the build
when the manifest has no `/_next/static/` URL or the emitted worker lacks that URL. `next.config.ts` SHALL serve
`/sw/sw.js` with `Cache-Control: no-cache` and `Service-Worker-Allowed: /`.

#### Scenario: Manifest with no files at all

- **WHEN** no file matches any glob
- **THEN** the script throws, the process exits 1 and no worker is written

#### Scenario: Run without a Next build

- **WHEN** `.next` is absent and the script is run directly
- **THEN** it exits 1, says there are no `/_next/static/` files and writes no worker, although `public` files matched

Source: `scripts/build-sw.mjs:25`, `scripts/build-sw.mjs:147`, `scripts/build-sw.mjs:162`, `scripts/build-sw.mjs:181`, `scripts/build-sw.mjs:186`, `scripts/build-sw.mjs:206`, `scripts/build-sw.mjs:230`, `scripts/build-sw.mjs:240`, `scripts/build-sw.mjs:65`, `scripts/build-sw.mjs:85`, `lib/pwa/cacheStrategy.ts:145`, `lib/pwa/cacheStrategy.ts:216`, `next.config.ts:63`.

### Requirement: Silent update at a safe moment (baseline)

A new worker SHALL wait (`skipWaiting: false`) and `clientsClaim` SHALL be on. There is no refresh banner.
When a worker is waiting, seen by the `waiting` event or by probing the registration on mount, and the
tab goes hidden with no review session active and no offline download running in it, the client SHALL post `REQUEST_SKIP_WAITING` to it. The
worker SHALL activate only when at most one window client exists, counting uncontrolled clients.

#### Scenario: Review session running

- **WHEN** the tab hides during an active review session with a worker waiting
- **THEN** nothing is posted and the worker keeps waiting

#### Scenario: Offline download running

- **WHEN** the only tab hides during an offline pack download with a worker waiting
- **THEN** nothing is posted and the download carries on; the first hide after it finishes, fails or is stopped posts the message

#### Scenario: Two tabs open

- **WHEN** one of two tabs hides with a worker waiting
- **THEN** the message is posted, the worker declines, neither tab reloads and the next hide tries again

#### Scenario: Serwist's own message

- **WHEN** the client asks a waiting worker to activate
- **THEN** it sends `REQUEST_SKIP_WAITING`, not `SKIP_WAITING`, which would bypass the client count

Source: `app/sw.ts:395`, `app/sw.ts:396`, `app/sw.ts:426`, `app/sw.ts:432`, `app/sw.ts:433`, `components/pwa/ServiceWorkerProvider.tsx:105`, `components/pwa/ServiceWorkerProvider.tsx:114`, `components/pwa/ServiceWorkerProvider.tsx:150`, `components/pwa/ServiceWorkerProvider.tsx:154`, `components/pwa/ServiceWorkerProvider.tsx:165`.

