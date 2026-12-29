## MODIFIED Requirements
### Requirement: Feedback route input handling (baseline)

`POST /api/feedback` SHALL require exact Origin and rate limit before parsing a JSON object of at most 16384 bytes. It SHALL answer 400 `invalid_json` for an unparseable body, 400 `invalid_category` for anything
but bug, feature or other, and 400 `missing_message` for a non-string or blank message. Non-object bodies SHALL return 400.

#### Scenario: Blank message

- **WHEN** the message is only whitespace
- **THEN** the route answers 400 `missing_message`

#### Scenario: Unknown category

- **WHEN** the category is `praise`
- **THEN** the route answers 400 `invalid_category`

#### Scenario: Body is literal null

- **WHEN** the body is the JSON value `null`
- **THEN** the handler returns 400 and no row is inserted (ops #442)

Source (planned): `app/api/feedback/route.ts`, `lib/api/parseJsonBody.ts:19`; tests
`app/api/feedback/route.test.tsx`.

### Requirement: Feedback rate limit (baseline)

Before validation and identity, the route SHALL check the D1 rate-limit buckets with action `feedback`
and a salted hash of Cloudflare's `cf-connecting-ip` header, or of `unknown` without it. The caps are 5
in 10 minutes and 20 in an hour per hash. Only an explicit refusal SHALL answer 429 `rate_limited`. A
limiter error SHALL log a warning and return 503.

#### Scenario: Over the cap

- **WHEN** the bucket check refuses the attempt
- **THEN** the route answers 429 and inserts nothing

#### Scenario: Limiter unavailable

- **WHEN** the bucket check errors
- **THEN** nothing is inserted and the route answers 503

Source (planned): `app/api/feedback/route.ts`, `lib/auth/rateLimitIp.ts`, `lib/db/system.ts`.
