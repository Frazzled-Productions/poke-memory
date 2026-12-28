## MODIFIED Requirements
### Requirement: The resubscribe route replaces a rotated subscription
`POST /api/push/resubscribe` SHALL require exact Origin and a session (401 without one), read a JSON object of at most 8192 bytes, answer 400 `invalid_json` or `invalid_payload` unless `endpoint` is a string on a known push host and `p256dh` and `auth` are non-empty strings, then delete the caller's row for that endpoint and insert the new one. Both gateway and rotation SHALL limit endpoint, p256dh and auth secret to 2048, 256 and 128 characters respectively. Failures SHALL answer 500 `delete_failed` or `insert_failed`. It SHALL NOT remove the row for the previous endpoint.

#### Scenario: Signed out
- **WHEN** a valid body arrives with no session
- **THEN** the route answers 401 (`app/api/push/resubscribe/route.test.tsx:83`)

#### Scenario: Bad body
- **WHEN** the body is not JSON, a field is missing or `endpoint` is empty
- **THEN** the route answers 400 (`app/api/push/resubscribe/route.test.tsx:91-108`)

#### Scenario: Unknown host
- **WHEN** the endpoint is on a host outside the known list
- **THEN** the route answers 400 `invalid_payload` and writes nothing (`app/api/push/resubscribe/route.test.tsx:164`)

#### Scenario: Success
- **WHEN** the caller is signed in and the body is valid
- **THEN** the delete and insert run and the route answers 200 (`app/api/push/resubscribe/route.test.tsx:114`)

#### Scenario: Database failure
- **WHEN** the delete or the insert fails
- **THEN** the route answers 500 (`app/api/push/resubscribe/route.test.tsx:136-149`)

Cites: `app/api/push/resubscribe/route.ts:23-69`, `lib/push/endpoints.ts`, `lib/auth/requireAuth.ts:33-35`, `lib/api/parseJsonBody.ts:26-27`.
