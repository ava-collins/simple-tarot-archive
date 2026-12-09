# Bedrock RAG API Integration

This document explains how the Simple Tarot API connects tarot reading
requests to an Amazon Bedrock Knowledge Base backed by private corpus artifacts in S3.

## Purpose

The Bedrock RAG work adds a REST API path for generated tarot readings:

- `apps/api` receives reading requests, loads the approved active composer bundle in development,
  composes exact context, and builds a deterministic prompt. Authenticated requests also persist
  reading history through the API's user-data store.
- `apps/infra` deploys the Bedrock Knowledge Base dependencies: S3, S3
  Vectors, IAM, Bedrock data source resources, the user-data table, the API
  log bucket, and the API Gateway/Lambda runtime.
- Approved corpus artifacts are produced through a private workflow and handed to public AWS
  operations for Knowledge Base ingestion.

See [Private Corpus Artifact Boundary](private-corpus-artifact-boundary.md) for the durable
ownership and compatibility contract. This integration document describes only the public AWS and
runtime side of that boundary.

The deployed API runs in Bedrock mode in `us-east-2`. Local placeholder mode
remains available explicitly for offline development without AWS credentials.

## Architecture

```mermaid
flowchart LR
    Mobile["Tarot app or API client"]
    Harness["Private evaluation harness"]
    Auth["Cognito JWT authorizer"]
    Route["POST /readings<br/>apps/api/src/routes/readings.ts"]
    EvalRoute["Development POST /reading-evaluations"]
    Executor["Shared reading executor"]
    Composer["Active bundle loader and<br/>deterministic composer"]
    Query["Reading-level query and<br/>active-version filter"]
    Local["Local placeholder generator"]
    Retriever["Knowledge Base retriever<br/>bedrock/knowledge-base-retriever.ts"]
    Evidence["Bounded internal evidence"]
    Prompt["Explicit generation prompt"]
    Converse["Bedrock Converse<br/>bedrock/converse-client.ts"]
    KB["Bedrock Knowledge Base"]
    Vectors["S3 Vectors<br/>vector index"]
    S3["S3 corpus bucket<br/>development: corpus/active/"]
    Mapper["Response mapper<br/>readings/response-mapper.ts"]
    DDB["DynamoDB user-data table<br/>profile, readings, failed attempts"]
    Logs["S3 API log bucket<br/>request diagnostics"]

    Mobile --> Auth
    Harness --> Auth
    Auth --> Route
    Auth --> EvalRoute
    Route --> Executor
    EvalRoute --> Executor
    Executor -->|"BEDROCK_RUNTIME_MODE != bedrock"| Local
    Executor -->|"BEDROCK_RUNTIME_MODE=bedrock"| Composer
    Composer --> Query
    Query --> Retriever
    Retriever --> KB
    KB --> Vectors
    KB --> S3
    Retriever --> Evidence
    Composer --> Prompt
    Evidence --> Prompt
    Prompt --> Converse
    Local --> Mapper
    Converse --> Mapper
    Route --> DDB
    Route --> Logs
    EvalRoute --> Logs
    Mapper --> Mobile
    Mapper --> Harness
```

## API Runtime Flow

`POST /readings` is defined in `apps/api/src/routes/readings.ts`. It delegates composition and
generation to the shared `apps/api/src/readings/reading-executor.ts` boundary.

The route:

1. Validates the request body with `validateReadingRequest`.
2. Uses the offline placeholder generator without S3 access in local mode.
3. In enabled mode, reads the active pointer, validates or reuses one immutable bundle snapshot,
   and composes exact card and relationship context.
4. For a schema-2 single card, delegates to the intent-aware single-card chain below, which
   runs no Knowledge Base retrieval and makes one or two Converse calls.
5. For every other spread, builds one reading-level retrieval query and the exact active-version
   retrieval filter, requests five Knowledge Base results without a reranker, and reduces usable
   text to bounded internal evidence.
6. Builds the precedence-ordered explicit generation prompt.
7. Calls Bedrock Converse through the configured application inference profile. If retrieval
   succeeds with zero usable results, this call still uses deterministic context alone.
8. Maps generated text plus aggregate composer metadata into the public response; citations remain
   an empty array because retrieval evidence is internal.
9. Persists authenticated successful readings and minimal profile updates.
10. Persists authenticated failed generation attempts with sanitized failure fields.
11. Writes request/diagnostic metadata to the S3 API log bucket when configured.

See [Deterministic Composer Runtime](deterministic-composer-runtime.md) for loader, composition,
error, metadata, and rollback details.

`GET /readings` returns only the signed-in user's successful readings, newest
first. Failed generation attempts are persisted for support/admin use but are
not returned to the mobile app history screen. `GET /readings/:entryId` returns
one stored reading verbatim and never calls Bedrock; see
[User Reading Persistence](user_reading_persistence.md#saved-reading-ids).

## Development Evaluation Flow

`POST /reading-evaluations` is defined in `apps/api/src/routes/reading-evaluations.ts`. It is
mounted only when `EVALUATION_RUNTIME_MODE=enabled`; startup also requires Cognito auth, Bedrock
generation, and composer mode. The verified development deployment supplies those values.
Production omits the evaluation setting, and disabled/local configurations do not mount the route.

The evaluation route accepts the same reading request and invokes the same shared executor, so it
adds no second composition, retrieval, or Converse call. It returns schema version 1 with:

- the normal `ReadingResponse`, request ID, evaluation time, and active corpus version
- only the resolved `ComposedReadingContext` used for that reading, never the complete bundle
- retrieval query/filter/counts and up to five ranked candidates, capped at 2,000 characters each
- the exact admitted evidence under the existing 8,000-character total limit and truncation flags
- the exact system and user prompts sent to Converse
- safe generation duration, model, token-count, stop-reason, and output-length metrics

The route does not write successful reading history, failed attempts, profile state, corpus state,
or evaluation records. Its S3 application log is aggregate-only. Prompt, evidence, resolved
context, generated output, access tokens, and credential-bearing headers are never logged. The
private corpus repository owns interactive review and create-only human-rated records.

The request contract lives in `apps/api/src/readings/contracts.ts`.

Required request fields:

- `spread`: non-empty string.
- `items`: at least one ordered card item.
- `items[].cardIndex`: number.
- `items[].cardName`: non-empty string.
- `items[].position`: non-empty string.
- `items[].reversed`: boolean.
- `question`: optional string.

## Prompt Grounding

Enabled development uses `apps/api/src/composer/prompt-builder.ts`, which orders:

- authority and non-contradiction instructions
- active corpus and spread identity
- ordered exact card, orientation, and position context
- named positional relationships
- whole-spread relationships
- optional bounded retrieved themes
- optional card questions, one per analysed concern, for faceted single-card readings only
- optional intent analysis, for faceted and wildcard single-card readings only
- user intent
- response requirements

Retrieved text may enrich the exact context but cannot replace or contradict it. Private source and
rule IDs are not rendered.

## Explicit retrieval and generation

`apps/api/src/bedrock/explicit-rag-generator.ts` coordinates small focused boundaries:

- `retrieval-query-builder.ts` combines the user question or general intent with whole-spread and
  named-position themes into one reading-level query.
- `retrieval-filter.ts` requires the exact active corpus version, approved status, and
  correspondence-theme document kind.
- `knowledge-base-retriever.ts` sends one `RetrieveCommand` for five results by default. No
  reranker is configured.
- `retrieval-evidence.ts` omits empty text, caps each result at 2,000 characters, and caps total
  evidence at 8,000 characters.
- `composer/prompt-builder.ts` places authoritative deterministic context before escaped retrieved
  themes and user intent.
- `converse-client.ts` sends one `ConverseCommand` through the configured application inference
  profile. Its defaults are a 3,072-token maximum and temperature `0.7`; a caller may supply a
  per-call inference config and an `AbortSignal`, which the intent-aware chain below uses.

Retrieval evidence is untrusted, prompt-only data for normal readings. It does not enter the normal
response, persistence, logs, or safe errors. The authenticated development evaluation response is
the deliberate exception: it exposes only bounded ranked candidates and exact admitted evidence
for private review, without persistence or content-bearing logs. Retrieval success with zero usable
evidence still reaches Converse; retrieval failure does not. The Converse client returns generated
text and an empty citations array.

Boundary logs contain request ID, timing, configured resource identity, counts, prompt lengths,
token usage, output length, and stop reason. They do not contain queries, retrieved evidence,
prompts, or generated text.

## Intent-aware single-card chain

`apps/api/src/bedrock/deterministic-single-card-generator.ts` owns the schema-2 single-card
path; `explicit-rag-generator.ts` delegates that branch to it and the retrieval path above is
untouched. No Knowledge Base retrieval runs for a schema-2 single card, before or after this
change.

A request with no question, or a question of whitespace only, makes **one** Converse call with
the unchanged `DETERMINISTIC_SINGLE_CARD_SYSTEM_PROMPT` and carries no intent metadata. Nothing
is classified, so nothing can fall back.

A request carrying a question makes **two** Converse calls:

1. The intent call. `apps/api/src/intent/intent-prompt.ts` asks the model to classify the
   question as one JSON object; `intent-validator.ts` parses it strictly and rejects anything it
   does not recognise. The call uses a 512-token maximum, temperature `0.2`, and a 4,000 ms
   deadline enforced with `AbortSignal.timeout`. It runs on its **own** Bedrock client with
   `maxAttempts: 1`, separate from the generation client's `BEDROCK_MAX_ATTEMPTS`: this is the
   call allowed to fail open, the generation call after it is not, and both draw on one
   account-level token bucket. Retrying the call that may fail would make the throttle the
   querent actually sees more likely, and the deadline cannot prevent that — it bounds how long
   a failure costs, not how much of the budget it spends. The accepted classification is
   aggregate: a mode, ordered concerns, life domains, and a time horizon.
2. The generation call, whose prompt the mode selects:

| Mode | Prompt | Output |
|---|---|---|
| `faceted` | `FACETED_SINGLE_CARD_SYSTEM_PROMPT` | one summary line plus one line per concern, 4,096-token maximum |
| `wildcard` | `WILDCARD_SINGLE_CARD_SYSTEM_PROMPT` | two lines naming influences the querent has not named |
| `guidance` | `DETERMINISTIC_SINGLE_CARD_SYSTEM_PROMPT`, unchanged | two lines, default 3,072-token maximum |

`guidance` deliberately carries no `<intent>` block, so its prompt is byte-identical to the
no-question prompt and to the fail-open prompt below. Faceted and wildcard prompts receive an
`<intent>` block after the card context, carrying the mode, domains, and horizon, which come from
closed unions the validator enforces.

**A faceted prompt renders the concerns as questions about the card**, in a `<card-questions>`
block placed immediately after the card context and before the `<intent>` block — one
`<question id="facet-N">` per analysed concern, each of the form "What does *card* *orientation*
mean for *label*? The querent's concern: *concern*". The card name and orientation are
deterministic composed data and are rendered as they are; concern labels and text are escaped as
untrusted data, because they were derived from the querent's own input.

The concerns appear **only** as those questions. The `<intent>` block carries no `<facet>` entries,
and that is the fix for a measured defect rather than a tidying: supplied as a bare list of
concerns next to a card block, with every instruction about them sitting far from the only evidence
that could ground them, the model answered the concerns as general advice and left the card out of
every line but the summary. A reader giving the reading by hand asks the card each concern in turn
— "what does this card mean when asking about job security?" — and the prompt now carries exactly
those questions. See the design in the maintainer's agent-docs vault,
`SIMPLE-TAROT/specs/2026-12-08-faceted-card-grounding-design.md`.

`wildcard` is a question that is not a question — gibberish, a test string, a fragment with no
discernible ask. Its reading names unknown forces at work rather than remarking on the question,
and it always carries the `hidden-knowledge` domain, which the validator derives from the mode
rather than accepting from the model.

### Why this step fails open

A rejected, timed-out, throttled, or failed intent call does **not** fail the request. The chain
falls back to `DETERMINISTIC_SINGLE_CARD_SYSTEM_PROMPT`, returns the two-line reading, and
records the fallback in response metadata.

This is a deliberate exception to the pipeline's fail-closed stance, not an oversight.
Fail-closed exists to protect corpus correctness: never serve a reading built from a stale,
corrupt, or cross-version corpus. A missing intent classification threatens no such
correctness — it costs personalisation only, and it never changes which bundle a reading is
built from. So this one enhancement fails open while the corpus path keeps failing closed, still
returning safe 400/503 errors and never falling back to an old bundle or the local placeholder.

### Response contract

`ReadingResponse` gains an optional `facets` array of `{ id, label, text }`, present only for a
faceted reading that produced at least one line. `label` is a short noun phrase safe to show the
querent, and the validator is what keeps that promise: a label over 80 characters or a concern
over 300 rejects the whole analysis, so the chain falls open rather than publishing a paragraph
as a label. Nothing downstream re-checks either field. Existing clients keep working unchanged:
`summary` is still the first line, and `positions[0].text` carries the facet texts joined by a
blank line.

`metadata` gains three optional fields. All three are optional because this metadata is shared
by Celtic Cross, schema 1, and local mode, and is read back from every reading already stored in
DynamoDB, so a required field would make the type lie about history.

| Field | Meaning |
|---|---|
| `intentMode` | the classification that shaped the reading, or `guidance` on a fallback |
| `intentFacetCount` | concerns the analysis found, which may exceed `facets.length` |
| `intentFallback` | the intent-aware path did not deliver what it promised |

`intentFallback` has two causes, told apart by `intentMode`:

- `intentMode: 'guidance'` with no facet count — the intent call failed and the chain used
  today's prompt.
- `intentMode: 'faceted'` with a facet count — the classification succeeded, but the generation
  answered every concern in one line, so no facet survived mapping. Anyone counting fail-open
  events from `intentFallback` alone conflates the two; `intentMode` separates them.

A faceted generation that answered only some concerns keeps the concerns it answered and is
**not** a fallback. There, `facets.length` below `intentFacetCount` is the signal, and the
unanswered concerns are dropped rather than padded with a canned line.

Questions are capped at 1,000 characters and rejected with a `400` naming the field rather than
truncated: a silently shortened question produces a reading that answers less than was asked. The
cap bounds the **trimmed** question, which is the string the request stores and the model sees, so
surrounding whitespace never decides the outcome. The `400` body carries both `errors` and a
`message` joining them, because a question the user typed is the first input to this route that a
person can get wrong, and a bare status line tells them nothing.

### Evaluation, persistence, and logs

`EVALUATION_SCHEMA_VERSION` is **unchanged** and the evaluation trace carries no intent fields.
This path's trace keeps `mode: 'deterministic'` and its existing fields. An intent trace is
deferred to the evaluation-trace stage of this work, which is also where the fallback rate and
the per-call durations get measured properly.

Authenticated successful readings persist the accepted analysis as an optional `intentAnalysis`
on the reading-history record. The record's `schemaVersion` stays `1`: the field is additive and
optional, so records written before it simply have none and no migration is needed. Failed
attempts persist no intent, and a fallback persists none either, because no analysis was
accepted.

Logs stay aggregate. The chain logs the mode, the facet count, the fallback flag, and the
request ID — never question text, concern labels, or concern text. Validator rejection reasons
name no model-supplied key, because a model chooses its own key names and could echo question
text into one.

## Runtime Configuration

API configuration lives in `apps/api/src/config.ts` and is loaded from
environment variables at startup in `apps/api/src/index.ts`.

Local mode:

```sh
BEDROCK_RUNTIME_MODE=local
```

Bedrock mode:

```sh
BEDROCK_RUNTIME_MODE=bedrock
BEDROCK_REGION=us-east-2
BEDROCK_KNOWLEDGE_BASE_ID=<BedrockKnowledgeBaseId output>
BEDROCK_INFERENCE_PROFILE_ARN=<BedrockInferenceProfileArn output>
BEDROCK_MAX_ATTEMPTS=5
BEDROCK_RETRIEVAL_RESULTS=5
COMPOSER_RUNTIME_MODE=enabled
EVALUATION_RUNTIME_MODE=enabled
BEDROCK_CORPUS_BUCKET=<BedrockCorpusBucketName output>
BEDROCK_DATA_SOURCE_ID=<BedrockDataSourceId output>
```

Model selection precedence:

1. `BEDROCK_INFERENCE_PROFILE_ARN`
2. `BEDROCK_INFERENCE_PROFILE_ID`
3. `BEDROCK_MODEL_ARN`
4. `BEDROCK_MODEL_ID`

When `BEDROCK_MODEL_ID` is set, the API expands it into a regional foundation
model ARN. Inference profile IDs and ARNs are passed through as provided.

The deployed API stack sets `BEDROCK_RUNTIME_MODE=bedrock` unconditionally,
imports the Knowledge Base ID, `us-east-2` region, and application inference
profile ARN from the Bedrock stack. The Lambda role has `bedrock:Retrieve` on
the Knowledge Base ARN, `bedrock:GetInferenceProfile` on the application
inference profile ARN, and `bedrock:InvokeModel` on the profile plus underlying
foundation-model ARN. Corpus upload and Knowledge Base ingestion must complete
before retrieval can return approved private context.

The development definition sets composer and evaluation modes enabled, configures the existing
Cognito issuer and client ID for application authentication, and grants only the three approved
object-read patterns. The evaluation switch adds no AWS resource or IAM action. Local mode
disables composer and evaluation automatically. Production is composer-disabled, omits evaluation
configuration, and has no composer artifact-read grant.

## Infrastructure Flow

`apps/infra/bin/simple-tarot-infra.ts` creates the Cognito, user-data, Bedrock
RAG, and API stacks. The Bedrock stack is implemented in
`apps/infra/lib/bedrock-rag-stack.ts`; user-data and API runtime resources live
in `apps/infra/lib/user-data-stack.ts` and `apps/infra/lib/api-stack.ts`.

```mermaid
flowchart TB
    Config["apps/infra/.env.dev or .env.prod<br/>lib/config.ts"]
    Stack["BedrockRagStack"]
    Bucket["S3 CorpusBucket<br/>versioned, SSL-only, private"]
    VectorBucket["S3Vectors::VectorBucket"]
    Index["S3Vectors::Index<br/>cosine, float32, non-filterable metadata"]
    Role["Bedrock KnowledgeBaseRole"]
    KB["Bedrock CfnKnowledgeBase"]
    DS["Bedrock CfnDataSource<br/>S3 inclusion prefix"]
    Profile["Bedrock application<br/>inference profile"]
    UserData["UserDataStack<br/>DynamoDB + S3 API logs"]
    APIStack["ApiStack<br/>HTTP API + Lambda"]
    Outputs["CloudFormation outputs"]

    Config --> Stack
    Stack --> Bucket
    Stack --> VectorBucket
    VectorBucket --> Index
    Stack --> Role
    Bucket --> Role
    Role --> KB
    Index --> KB
    Stack --> Profile
    Bucket --> DS
    KB --> DS
    UserData --> APIStack
    KB --> APIStack
    Profile --> APIStack
    Bucket --> APIStack
    DS --> APIStack
    APIStack --> Outputs
    DS --> Outputs
```

The stack creates:

- private S3 bucket for approved corpus artifacts.
- S3 Vectors vector bucket and index (`cosine` distance, `float32`, corpus
  metadata keys marked non-filterable to stay under S3 Vectors' 2048-byte
  filterable-metadata cap).
- IAM role assumed by Bedrock.
- Bedrock Knowledge Base using the configured embedding model.
- Environment-specific S3 data source: development reads `corpus/active/`
  with `NONE` chunking, while production retains the legacy `corpus/` prefix
  and fixed-size chunking until a separate production migration.
- Regional Bedrock application inference profile for generation in
  `us-east-2`.
- DynamoDB user-data table for profile, reading history, and failed attempts.
- S3 API log bucket for request diagnostics that should not live in DynamoDB.
- API Gateway HTTP API + Lambda runtime with Cognito JWT authorization.
- CloudFormation outputs needed by the API, mobile app, and corpus operations.

Development environments use destroy removal policy and auto-delete bucket
objects. Production uses retain removal policy.

## Corpus Lifecycle

```mermaid
sequenceDiagram
    participant Owner as Private corpus workflow
    participant Release as Approved private release
    participant S3 as S3 corpus bucket / corpus/active/
    participant Sync as Bedrock data source sync
    participant KB as Bedrock Knowledge Base
    participant Runtime as Bedrock Converse runtime
    participant API as apps/api Bedrock mode

    Owner->>Release: build, validate, publish, and approve
    Release->>S3: activate approved semantic objects
    S3->>Sync: start controlled ingestion
    Sync->>KB: embed and index chunks
    API->>Release: read active pointer and opaque composer bundle
    API->>KB: Retrieve with active-version filter
    KB-->>API: bounded candidate text
    API->>API: compose internal evidence and prompt
    API->>Runtime: Converse through inference profile
    Runtime-->>API: generated reading text
```

Corpus sources, transformation code, relationship rules, and generated artifacts are private.
The public repository owns Bedrock infrastructure and runtime integration only. The Bedrock stack
creates the bucket and data source but does not upload artifacts or start an ingestion job.

Before API calls can retrieve updated context, the private workflow must activate an approved
release under the configured development prefix and complete its controlled ingestion. Do not
substitute source data or generated artifacts from this public workspace.

## Integration Outputs

After deploying the Bedrock RAG stack, the deployed Lambda consumes the
Bedrock values through CDK references. Copy the outputs only when testing a
direct local API runtime in Bedrock mode:

| CloudFormation output | API env var |
| --- | --- |
| `BedrockKnowledgeBaseId` | `BEDROCK_KNOWLEDGE_BASE_ID` |
| `BedrockRegion` | `BEDROCK_REGION` |
| `BedrockInferenceProfileArn` | `BEDROCK_INFERENCE_PROFILE_ARN` |
| `BedrockGenerationModelId` | informational source-model identifier |
| `BedrockCorpusBucketName` | `BEDROCK_CORPUS_BUCKET` in enabled development composer mode |
| `BedrockDataSourceId` | `BEDROCK_DATA_SOURCE_ID` and ingestion sync target |

For local authenticated persistence runs, also copy:

| CloudFormation output | API env var |
| --- | --- |
| `UserDataTableName` | `USER_DATA_TABLE_NAME` |
| `ApiLogBucketName` | `API_LOG_BUCKET_NAME` |
| `CognitoIssuer` | `COGNITO_ISSUER` |
| `CognitoUserPoolClientId` | `COGNITO_CLIENT_ID` |

For the mobile app, copy `ApiUrl` to `EXPO_PUBLIC_TAROT_API_URL`. The current
API Gateway resource is an HTTP API, so the URL does not include a `/dev` REST
stage path unless CloudFormation outputs one.

## Known Caveats

- The public repository contains no corpus-generation, publication, activation, or ingestion
  automation. Those operations remain private.
- Development uses `NONE` chunking because approved semantic objects already define retrieval
  boundaries. Production retains `FIXED_SIZE` chunking (200 max tokens, 20% overlap) until a
  separately reviewed production migration.
- The route creates one retriever and one Converse generator when its default options are resolved.
  The current implementation favors focused testable boundaries over additional client lifecycle
  abstraction.
- Reranking and structured model output are not implemented. Change either only through a fresh
  reviewed design and checkpointed plan.
- The evaluation endpoint is an authenticated development operator surface, not a mobile or
  production API. Disable it by omitting or setting `EVALUATION_RUNTIME_MODE=disabled`; normal
  readings remain available through the same executor.

## Verification Commands

While editing, the per-workspace commands are a fast loop. They are partial: `build-types` does not
lint, so a clean per-workspace run can hide an ESLint error that `yarn build` fails on.

```sh
yarn workspace api test
yarn workspace api build-types
yarn workspace infra test
yarn workspace infra build-types
```

Before declaring a change done, run `yarn verify` from the repository root and read its exit status
unpiped. It runs `yarn build` and `yarn test` together and checks that no suite has dropped out of
the run; a per-workspace command never ends a change. See
[Verification Harness](verification-harness.md#yarn-verify). The live Bedrock check described there
is a separate, paid measurement and is not part of the gate.

Infrastructure synth requires an explicit environment and its populated
matching config file. For dev:

```sh
yarn workspace infra cdk synth -c environment=dev 'SimpleTarotDev/*'
```
