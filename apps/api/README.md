# Simple Tarot API

`apps/api` is the REST backend for the Bedrock RAG tarot reading MVP.

-   [Endpoints](#endpoints)
-   [Response and Error Contracts](#response-and-error-contracts)
-   [Local Mode](#local-mode)
-   [Bedrock Mode](#bedrock-mode)
-   [Commands](#commands)

## Endpoints

-   `GET /health`
-   `GET /avatars`
-   `POST /readings`
-   `GET /readings`
-   `GET /readings/:entryId`
-   development only: `POST /reading-evaluations`

`GET /avatars` returns `{ thumbnails: string[] }` — a list of image URLs sourced
from Google Images via SerpAPI. Requires `SERPAPI_API_KEY` in the environment;
returns an empty array when the key is absent so the app degrades gracefully to
the default placeholder image. The Expo app calls this route directly from the
device; see [Mobile Data Access](../../docs/mobile-data-access.md).

`POST /readings` accepts a spread, ordered card items, reversed flags, and an
optional question of at most 1,000 characters, counted after trimming. A longer
question is rejected with `400` and the error `question must be at most 1000
characters`. It is never truncated, because a silently shortened question
produces a reading that answers less than was asked — clients should enforce the
same cap in their own UI, and the mobile question field does not yet.

Validation failures return `{ errors: string[], message: string }`, where
`message` joins the reasons. Every reason is a static template naming a field, so
the body never echoes request content back to the caller.

The route validates input, then either uses the legacy local prompt or loads the
approved active composer bundle and composes exact context. A Celtic Cross or
schema-1 spread then calls Bedrock Knowledge Bases with an active-version
filter. A schema-2 single card skips retrieval and runs the intent-aware chain:
one Converse call without a question, or a classification call followed by the
generation call with one. See
[Deterministic Composer Runtime](../../docs/deterministic-composer-runtime.md)
and
[Bedrock RAG API Integration](../../docs/bedrock_rag_api_integration.md#intent-aware-single-card-chain).

Authenticated successful readings are persisted to DynamoDB with the full
`ReadingResponse`, generated reading text, original request/question,
and created timestamp. Authenticated failed generation attempts are persisted
with sanitized failure fields and are excluded from user-facing history.

`GET /readings` returns the signed-in user's successful reading history newest
first. Each item carries an opaque `entryId`.

`GET /readings/:entryId` returns one saved reading as
`{ entryId, createdAt, question?, reading }`, with `reading` exactly as stored.
It returns `404 READING_NOT_FOUND` for a malformed id or a reading the caller
does not own. See
[User Reading Persistence](../../docs/user_reading_persistence.md#saved-reading-ids).

`POST /reading-evaluations` accepts the same reading request and runs the same composer,
retrieval, evidence, prompt, and Converse execution exactly once. It returns the normal reading
plus the reading-specific resolved composer context, bounded ranked candidates and admitted
evidence, exact system/user prompts, and generation metrics. It does not save a reading, failed
attempt, or profile change. The route exists only when `EVALUATION_RUNTIME_MODE=enabled`, which
also requires Cognito authentication, Bedrock mode, and enabled composer mode at startup. The
development deployment enables it; local/disabled and production configurations return 404.
API logs remain aggregate-only and never contain prompt, evidence, context, generated output, or
credentials. The response is intended for the private corpus evaluation harness, not the mobile
app or the public reading contract.

The API also maintains a minimal user profile item when successful readings are
saved. See [User Reading Persistence](../../docs/user_reading_persistence.md)
for table keys, profile fields, and AWS CLI inspection commands. See
[Mobile Data Access](../../docs/mobile-data-access.md) for how the mobile app
calls the readings and avatar routes.

## Response and Error Contracts

Four behaviors here are easy to assume wrongly. Each is deliberate, and each has bitten before.

**`readingId` is not unique.** It is derived deterministically from the generation mode, the
spread, and the card indices, so the same cards drawn twice produce the same `readingId` — across
repeat readings and across different users. It identifies a *reading shape*, not a stored record.
Persisted history rows stay distinct because the DynamoDB sort key prefixes it with the creation
timestamp. Do not treat it as a primary key, a deduplication key, or a cache key.

**There are two error shapes, not one.** Request validation failures return a list:

```json
{ "errors": ["spread must be a non-empty string"] }
```

Every other failure returns a coded object:

```json
{ "code": "COMPOSER_UNAVAILABLE", "message": "...", "retryable": true }
```

The shared client in `@simpletarot/hooks` reads only `message`, so a validation failure surfaces
in the app as a generic status-code error rather than a field-level message. Anything needing
per-field feedback must validate client-side as well.

**A faceted reading says the same thing twice.** A faceted single-card response carries both
`facets`, an array of `{ id, label, text }`, and `positions[0].text`, which is those same texts
joined by a blank line. The duplication is deliberate: it keeps `summary` plus `positions` valid
for every existing client and every reading already stored in DynamoDB. Render one or the other,
never both. `facets` is absent unless the reading is faceted and produced at least one line, and
`metadata.intentFacetCount` may exceed `facets.length` — the analysis found a concern the
generation did not answer, and unanswered concerns are dropped rather than padded. See
[Bedrock RAG API Integration](../../docs/bedrock_rag_api_integration.md#response-contract) for
`intentMode`, `intentFacetCount`, and `intentFallback`.

**Error dispatch keys off `error.name`, not the class.** The handler matches the string in
`error.name` to choose a status and code. A new error class that does not set `name` explicitly
falls through to a 500, even when it extends an existing error type. Set `name` in the
constructor.

Coded responses in use: `401 UNAUTHORIZED`, `429 BEDROCK_THROTTLED`, `400 INVALID_COMPOSER_REQUEST`,
`503 COMPOSER_UNAVAILABLE`, `503 BEDROCK_RETRIEVAL_UNAVAILABLE`, `503 BEDROCK_GENERATION_UNAVAILABLE`,
and `500 INTERNAL_SERVER_ERROR`. The three 503s carry `retryable: true`.

## Local Mode

Local mode remains available for offline generation and does not require
Bedrock access. Set it explicitly after copying the Bedrock-first example:

```sh
cp apps/api/.env.example apps/api/.env
BEDROCK_RUNTIME_MODE=local yarn api:dev
```

Local readings are deterministic fixtures: `modelId` is `local-test-variant-1` for a
single-item request and `local-test-variant-2` for multi-item requests. To exercise the failure
path without Bedrock, send the reserved question `__simple_tarot_local_failure__`, which forces a
generation error and a 500 response.

To exercise authenticated persistence locally, configure Cognito auth and the
user-data table env vars in `apps/api/.env`.

```sh
API_AUTH_MODE=cognito
COGNITO_ISSUER=<cognito-issuer-output>
COGNITO_CLIENT_ID=<cognito-user-pool-client-id-output>
USER_DATA_TABLE_NAME=<user-data-table-name-output>
API_LOG_BUCKET_NAME=<api-log-bucket-name-output>
```

## Bedrock Mode

Set these values to perform explicit Knowledge Base retrieval followed by
Bedrock Converse generation:

```sh
BEDROCK_RUNTIME_MODE=bedrock
BEDROCK_REGION=us-east-2
BEDROCK_KNOWLEDGE_BASE_ID=<cloudformation-output>
BEDROCK_MODEL_ID=
BEDROCK_INFERENCE_PROFILE_ID=
BEDROCK_INFERENCE_PROFILE_ARN=<BedrockInferenceProfileArn-output>
BEDROCK_MAX_ATTEMPTS=5
BEDROCK_RETRIEVAL_RESULTS=5
COMPOSER_RUNTIME_MODE=enabled
EVALUATION_RUNTIME_MODE=enabled
BEDROCK_CORPUS_BUCKET=<cloudformation-output>
BEDROCK_DATA_SOURCE_ID=<cloudformation-output>
```

These can live in `apps/api/.env`; the API loads them through `dotenv` at
startup.

Use `BEDROCK_MODEL_ARN` instead of `BEDROCK_MODEL_ID` when calling a model that
requires an explicit ARN. When `BEDROCK_MODEL_ID` is provided, the API expands
it to a foundation model ARN for the configured region.

The CDK Bedrock stack creates a regional application inference profile from the
configured `us-east-2` foundation model. Use its output ARN:

```sh
BEDROCK_INFERENCE_PROFILE_ARN=<BedrockInferenceProfileArn-output>
```

`BEDROCK_INFERENCE_PROFILE_ARN` has highest precedence, followed by
`BEDROCK_INFERENCE_PROFILE_ID`, `BEDROCK_MODEL_ARN`, then `BEDROCK_MODEL_ID`.

Corpus sources, transformation code, relationship rules, and generated artifacts are private.
This workspace consumes the configured Knowledge Base through Bedrock Agent Runtime; it does not
generate corpus artifacts. See
[Bedrock Corpus Operations](../../docs/bedrock_corpus_operations.md) for the approved-artifact
handoff and ingestion boundary.

Development implements opaque composer-bundle loading and deterministic context composition. The
active pointer is read per enabled request; immutable bundles are size/checksum/schema validated
and cached by complete pointer identity. One reading-level query requests five results with no
reranker and filters to the active corpus version, approved status, and correspondence-theme
document kind. Each non-empty result contributes at most 2,000 characters and total retrieved
evidence is capped at 8,000 characters. The normal reading route keeps evidence internal to prompt
assembly; the authenticated development evaluation route returns the same bounded candidates and
exact admitted evidence for private review. See
[Deterministic Composer Runtime](../../docs/deterministic-composer-runtime.md).

Local mode disables composer automatically and does not create an S3 reader. The configuration
also accepts `COMPOSER_RUNTIME_MODE=disabled`, but deployed Bedrock generation requires composed
context, so that setting is an operational shutdown rather than a live fallback. If retrieval
succeeds with no usable text, Converse still generates from deterministic context alone; a
retrieval failure prevents Converse and returns a safe retryable error.

The deployed API CDK stack sets `BEDROCK_RUNTIME_MODE=bedrock` unconditionally
(no deployed local-mode fallback), imports the Knowledge Base ID and
application inference profile ARN from the same stage, and grants the Lambda
scoped `Retrieve` on the Knowledge Base, `GetInferenceProfile` on the profile,
and `InvokeModel` on the profile and underlying foundation model. Converse uses
the configured application inference profile. Generated and failed reading
metadata records the active generation mode.
Composer metadata is aggregate-only: mode, optional corpus version, and optional named-pair and
whole-spread counts. Safe composer request errors return 400; artifact or load failures return a
retryable 503. Retrieval and generation failures return distinct retryable 503 responses, and
Bedrock throttling returns 429. Successful normal Bedrock responses retain the public response
shape but return an empty `citations` array because retrieved evidence is private and internal to
that route. Evaluation responses use their separate development-only contract and are never
persisted.

## Commands

```sh
yarn workspace api test
yarn workspace api build-types
yarn api:build
yarn api:dev
yarn verify
yarn verify:live
```

`yarn verify` (from the repository root) is the offline gate: build, lint, every workspace's tests
and a coverage guard. `yarn verify:live` spends real Bedrock money against the dev stack and needs
AWS credentials; it runs twelve readings by default. Do not run it casually, and see
[Verification Harness](../../docs/verification-harness.md) for the exit statuses, the verdict file
and what it cannot measure.
