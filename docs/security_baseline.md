# Security Baseline

## Purpose

This document describes Simple Tarot's security model: the trust boundary, the controls the
system relies on today, how user data is handled and retained, and the hardening work planned
before a production release.

It is a public summary. Detailed security findings, remediation records, and the live
authorization test harness are maintained privately and are deliberately not part of this
repository — describing unremediated weaknesses in deployed infrastructure in public would not
serve users. Maintainers and agents needing that detail should ask the repository owner rather
than assume it does not exist.

Simple Tarot is pre-production. The controls below are real and implemented; the planned work
below is not yet complete.

## Trust model

The mobile application is an **untrusted public client**. Cognito client IDs, domains, API URLs,
and callback paths are correctly treated as public values — they confer no privilege, and
publishing them is safe by design. AWS credentials and third-party API keys stay in the server
environment and are never delivered to the client.

Authorization decisions are made at API Gateway and in the API. They are never made from decoded
claims held in the app or from UI state. See
[Cognito → Expo Config Contract](cognito_expo_config_contract.md) for exactly which values are
public and why.

## Trust boundary

```text
Expo app
  | Cognito authentication; tokens held in Expo SecureStore
  | HTTPS + Authorization: Bearer <access token>
  v
API Gateway HTTP API
  | Cognito JWT authorizer on ANY / and ANY /{proxy+}
  v
Lambda / Express API
  | the verified Cognito sub is the only user-data partition identity
  +--> DynamoDB user history and profile
  +--> S3 structured API logs
  +--> Bedrock Retrieve (Knowledge Base) then Bedrock Converse
  |       +--> Bedrock Knowledge Base
  |               +--> S3 corpus
  |               +--> S3 Vectors index
  +--> SerpAPI for avatar thumbnails
```

Two elements of this diagram changed during 2026 and older documents may show the earlier shape:
the vector store moved from OpenSearch Serverless to S3 Vectors, and generation moved from a
single `RetrieveAndGenerate` call to explicit `Retrieve` followed by `Converse`. See
[Bedrock Platform Decisions](bedrock_platform_decisions.md).

## Controls in place

### Authentication and endpoint authorization

- Every deployed API Gateway route carries a Cognito JWT authorizer configured with the user pool
  as issuer and the public app client as audience. API Gateway validates signature, issuer, expiry,
  and audience before Lambda is invoked. This applies to all routes, including `/health` and
  `/avatars`, which do not independently require authentication in Express.
- The API's direct Cognito verifier uses `jose` against the remote Cognito JWKS and validates the
  issuer, the access-token purpose, the client, and a non-empty subject.
- Reading history derives its DynamoDB partition key from the verified subject. **There is no
  `userId` request parameter to tamper with** — a caller cannot address another user's data,
  because the identity is never taken from the request.
- `GET /readings` and `GET /readings/:entryId` fail closed when no authenticated user is present.
- `GET /readings/:entryId` builds its DynamoDB key from the verified subject plus the decoded
  id, so another user's `entryId` addresses the caller's own partition and returns 404.
  Malformed ids are rejected before any DynamoDB call.
- Cognito is configured to avoid user-existence disclosure at the app-client level, requires a
  12-character mixed-complexity password, verifies email, and uses a public client with no secret.

### Mobile session and data handling

- Access, ID, and refresh tokens are stored in Expo SecureStore — not AsyncStorage, and not in
  source.
- The API client sends the access token in the `Authorization` header, never as a URL parameter,
  and refreshes ahead of expiry.
- Sign-out clears locally stored tokens. No password or AWS credential is persisted by the app.
- Cognito and API configuration reach the app through `EXPO_PUBLIC_*` variables, which are
  restricted to public identifiers and URLs by contract.

### Data protection and isolation

- DynamoDB uses AWS-managed encryption at rest. Production enables point-in-time recovery and
  retains the table when the stack is deleted.
- User records use a composite key and a per-user partition derived from the verified subject.
  History responses return a deliberate subset of stored properties rather than raw items.
- The API log bucket blocks all public access, enforces TLS, uses S3-managed encryption, and
  applies bounded retention. Lambda is granted only `PutObject` beneath the log prefix.
- The corpus bucket blocks public access, enforces TLS, and enables versioning.
- Lambda holds resource-scoped grants for DynamoDB, S3, and Bedrock. The Knowledge Base role is
  scoped to the corpus bucket, the configured embedding model, and the specific vector index.

### Input, output, error, and log handling

- The reading endpoint validates body shape and primitive types before any prompt is constructed.
  DynamoDB access uses SDK expressions rather than string-built queries.
- Unexpected failures return generic messages. Stack traces are never returned to callers.
- `authorization`, `cookie`, `proxy-authorization`, `set-cookie`, and API-key headers are redacted
  from error logs. Structured logs deliberately exclude the question text and request body,
  recording only whether a question was present.
- Bedrock is reached through a narrowly scoped server-side client. A caller cannot supply a URL,
  AWS resource identifier, model ARN, knowledge base ID, or S3 key, which substantially limits
  server-side request forgery and cloud-resource injection paths.

## Data handling and retention

Readings and their supporting records may contain personal or sensitive material: the question
text, generated reading text, citations, failure details, the Cognito subject and issuer, source
IP, and user agent.

| Data | Location | Retention |
| --- | --- | --- |
| Reading history and user profile | DynamoDB | Retained indefinitely; no TTL is configured |
| Request and diagnostic logs | S3 log bucket | 365 days in production, 30 days in development |
| Session tokens | Device keychain via Expo SecureStore | Until sign-out or expiry |

User-facing account and history **export and deletion flows are planned and not yet implemented**.
Anyone needing their data removed should contact the repository owner. Deletion will need to span
Cognito, DynamoDB, logs, and backups, and some backup retention is unavoidable for a period after
deletion.

## OWASP API Top Ten posture

Assessed against the 2023 list.

| # | Risk | Posture |
| --- | --- | --- |
| API1 | Broken Object Level Authorization | **Strong.** Object selection derives from the verified subject; there is no client-supplied user identifier. Negative cross-user tests are retained and must be extended when item-detail or delete endpoints are added. |
| API2 | Broken Authentication | **Partial.** Signature, issuer, and audience validation are in place. Token-purpose separation, MFA, threat protection, explicit token lifetimes, and sign-out revocation are tracked hardening items. |
| API3 | Broken Object Property Level Authorization | **Partial.** History uses explicit response mapping. Citation metadata and any future profile endpoints need explicit allowlists. |
| API4 | Unrestricted Resource Consumption | **Primary hardening area.** Throttling, per-user quotas, and explicit input and output bounds are the main tracked work before production. |
| API5 | Broken Function Level Authorization | **Not applicable by design.** No administrative endpoint is exposed. Roles, scopes, and deny-by-default tests are required before one is introduced. |
| API6 | Unrestricted Access to Sensitive Business Flows | **Tracked.** Reading generation and self-registration need compensating abuse controls. |
| API7 | Server-Side Request Forgery | **Low exposure.** Callers cannot choose outbound URLs. Third-party URLs must be validated before any future server-side fetching or proxying. |
| API8 | Security Misconfiguration | **Tracked.** Prompt and response controls, transport policy, monitoring, and session defaults are hardening areas. |
| API9 | Improper Inventory Management | **Partial.** Endpoints are documented; deployed-stage inventory, versioning, ownership, and drift evidence are tracked work. |
| API10 | Unsafe Consumption of APIs | **Partial.** Third-party and model outputs need stricter schemas, size limits, and output minimization. |

## Planned hardening

Before a production release, in no particular order:

- Per-user generation quotas, route-level throttling, and Lambda concurrency limits, with cost and
  error alarms.
- An explicit server-side input contract covering length, cardinality, numeric range, and request
  body size.
- Bedrock Guardrails for prompt attacks, content policy, and sensitive-information filtering,
  alongside strict validation of model output and minimized citation projection.
- Token-purpose separation through a Cognito resource-server scope required on protected routes,
  enforced defensively in the API as well as at the authorizer.
- Account protection: MFA, Cognito threat protection, and velocity controls on registration and
  recovery.
- Session policy: explicit token lifetimes and refresh-token revocation on sign-out.
- Operational telemetry: API Gateway access logs, explicit log retention, service alarms, and
  configuration drift detection.
- Authenticated data export and deletion flows, with documented classification and retention.
- Supply-chain controls: dependency and secret scanning, lockfile integrity, and SBOM generation
  in CI.
- Mobile hardening verified at runtime against signed release builds, following OWASP MASTG.

Two principles govern how these are approached. Identity is not a budget — Cognito proves who a
caller is, but does not restrict how aggressively a valid identity consumes a paid operation.
And guardrails reduce risk without replacing validation and least privilege; device attestation
likewise serves as an abuse signal, never as a substitute for server-side authorization.

## Testing posture

Automated tests cover token validation, cross-user isolation of reading history, and the presence
of the Cognito authorizer on every deployed route. Run them with:

```sh
yarn workspace api test
yarn workspace infra test --runInBand
```

Runtime verification against deployed infrastructure — token matrices, abuse thresholds, input
fuzzing, prompt-injection testing, and configuration drift — is maintained privately and is
performed against isolated test environments only.

**Only perform active testing against accounts and endpoints for which explicit authorization,
source IPs, time windows, traffic ceilings, and data-handling rules have been agreed.** Never run
state-changing security tooling against production or with real customer accounts.

## Reporting a vulnerability

Report suspected vulnerabilities privately to the repository owner rather than opening a public
issue. Please allow time for remediation before any public disclosure.
