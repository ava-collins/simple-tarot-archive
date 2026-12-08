# Agent Reference: Bedrock RAG API

Use this when changing or debugging the Simple Tarot Bedrock reading path.
Also use this when changing authenticated reading persistence, because the
same `POST /readings` route now owns generation, DynamoDB writes, S3 API logs,
and profile updates. Development also exposes `POST /reading-evaluations`, which reuses the exact
reading executor but never writes reading or profile state.

Opaque composer loading and deterministic runtime composition are implemented for development.
Follow `docs/deterministic-composer-runtime.md`; do not infer or expand the runtime contract from
private artifact contents.

## Scope

The Bedrock path spans:

- `apps/api/src/routes/readings.ts`
- `apps/api/src/routes/reading-evaluations.ts`
- `apps/api/src/evaluations/*`
- `apps/api/src/readings/*`
- `apps/api/src/bedrock/*`
- `apps/api/src/composer/*`
- `apps/api/src/intent/*`
- `apps/api/src/config.ts`
- `apps/api/src/auth/*`
- `apps/api/src/logging/*`
- `apps/api/src/readings/persistence/*`
- `apps/infra/lib/api-stack.ts`
- `apps/infra/lib/bedrock-rag-stack.ts`
- `apps/infra/lib/config.ts`
- `apps/infra/lib/user-data-stack.ts`
- `packages/hooks/src/constants/tarot-api.ts` (endpoint paths and the
  `EXPO_PUBLIC_TAROT_API_URL` key name)
- `apps/tarot/src/config/tarot-api-config.ts` (reads that key and builds clients)
- `apps/tarot/src/readings/use-reading-history.ts`

Corpus sources, transformation code, relationship rules, generated artifacts, publication,
activation, and ingestion are private. The public repository owns Bedrock infrastructure and
runtime integration only.

The deployed API stack sets `BEDROCK_RUNTIME_MODE=bedrock` unconditionally and
receives the Knowledge Base ID, application inference profile ARN, and region
directly from `SimpleTarotBedrockRag-<env>` via CDK cross-stack references.
Development also receives the corpus bucket/data-source identities and runs with composer enabled.
Production is composer-disabled with no artifact-read grant.
Development alone sets `EVALUATION_RUNTIME_MODE=enabled` with Cognito application auth; production
omits the setting.
There is no local-mode fallback in the deployed Lambda; local mode exists only
for offline API development (`yarn api:dev` without Bedrock env vars set).

## Runtime Decision

`getApiConfig().bedrock.mode` decides generation mode:

- `local`: default unless `BEDROCK_RUNTIME_MODE=bedrock`
- `bedrock`: requires region, Knowledge Base ID, and one model or inference
  profile setting

Model precedence in `apps/api/src/config.ts`:

1. `BEDROCK_INFERENCE_PROFILE_ARN`
2. `BEDROCK_INFERENCE_PROFILE_ID`
3. `BEDROCK_MODEL_ARN`
4. `BEDROCK_MODEL_ID`

`BEDROCK_MODEL_ID` is expanded into a foundation model ARN. Inference profile
IDs are passed through without ARN expansion.

## Request Path

```mermaid
flowchart LR
    Req["POST /readings"]
    Auth["Cognito user context"]
    Validate["validateReadingRequest"]
    Composer["load and compose active bundle"]
    Query["buildRetrievalQuery"]
    Retrieve["createKnowledgeBaseRetriever"]
    Evidence["buildRetrievalEvidence"]
    Prompt["buildExplicitGenerationPrompt"]
    Single["deterministic single-card chain"]
    Intent["createIntentAnalyzer"]
    Converse["createConverseGenerator"]
    Mode["getApiConfig().bedrock.mode"]
    Local["createLocalGeneratedReading"]
    Map["mapGeneratedReadingResponse"]
    Store["ReadingHistoryStore"]
    Logs["S3 API log sink"]

    Req --> Auth
    Auth --> Validate
    Validate --> Mode
    Mode --> Local
    Mode --> Composer
    Composer --> Single
    Composer --> Query
    Query --> Retrieve
    Retrieve --> Evidence
    Evidence --> Prompt
    Composer --> Prompt
    Single --> Intent
    Intent --> Prompt
    Single --> Prompt
    Prompt --> Converse
    Local --> Map
    Converse --> Map
    Map --> Store
    Req --> Logs
```

Important files:

- Validation: `apps/api/src/readings/validation.ts`
- Local placeholder: `apps/api/src/readings/local-generated-reading.ts`
- Composer loading and deterministic context: `apps/api/src/composer/*`
- Enabled prompt: `apps/api/src/composer/prompt-builder.ts`
- Public contracts: `apps/api/src/readings/contracts.ts`
- Response mapping: `apps/api/src/readings/response-mapper.ts`
- Retrieval query: `apps/api/src/bedrock/retrieval-query-builder.ts`
- Active retrieval filter: `apps/api/src/bedrock/retrieval-filter.ts`
- Knowledge Base retrieval: `apps/api/src/bedrock/knowledge-base-retriever.ts`
- Evidence budgets: `apps/api/src/bedrock/retrieval-evidence.ts`
- Explicit RAG orchestration: `apps/api/src/bedrock/explicit-rag-generator.ts`
- Schema-2 single-card chain: `apps/api/src/bedrock/deterministic-single-card-generator.ts`
- Intent contract, prompt, validator, analyzer: `apps/api/src/intent/*`
- Untrusted-value escaping: `apps/api/src/bedrock/escape-prompt-data.ts`
- Bedrock Converse: `apps/api/src/bedrock/converse-client.ts`
- Shared reading execution: `apps/api/src/readings/reading-executor.ts`
- Evaluation response contract: `apps/api/src/evaluations/contracts.ts`
- Development evaluation route: `apps/api/src/routes/reading-evaluations.ts`
- Reading persistence: `apps/api/src/readings/persistence/*`
- API log sink: `apps/api/src/logging/api-log-sink.ts`

## Authenticated Persistence Path

Authenticated API requests use the Cognito `sub` claim as the application
`userId`. The mobile app sends a Cognito access token; it never receives
DynamoDB, S3, or Bedrock credentials.

`POST /readings`:

- persists successful readings to DynamoDB
- persists sanitized failed generation attempts to DynamoDB
- updates a minimal `PROFILE` item after successful saves
- writes request/diagnostic metadata to the S3 API log bucket when configured

`GET /readings` returns only successful readings for the signed-in user,
newest first, each with an opaque `entryId` (base64url of
`<createdAt>#<readingId>`, `persistence/reading-entry-id.ts`). Failed attempts
remain API/admin-only.

`GET /readings/:entryId` returns one stored `ReadingResponse` verbatim via
`GetItem` on the caller's `pk`; malformed or foreign ids return
`404 READING_NOT_FOUND`. It never calls Bedrock.

DynamoDB key shapes:

- profile: `pk = USER#<cognitoSub>`, `sk = PROFILE`
- successful reading: `pk = USER#<cognitoSub>`,
  `sk = READING#<createdAt>#<readingId>`
- failed attempt: `pk = USER#<cognitoSub>`,
  `sk = READING_ATTEMPT#<createdAt>#<requestId>`

API metadata such as source IP, route, method, duration, and user agent belongs
in the S3 API log source; DynamoDB holds reading data only. Logs never carry
authorization headers, tokens, cookies, or full raw request bodies.

## Development Evaluation Path

When evaluation mode is enabled, `POST /reading-evaluations` accepts the normal reading request
behind the same Cognito authentication boundary. `createApiServer` injects the same
`ReadingExecutor` instance used by `POST /readings`, so evaluation reuses that reading's single
retrieval and Converse call.

The schema-versioned response contains the normal reading, only its resolved composer context,
bounded ranked candidates and exact admitted evidence, exact system/user prompts, retrieval
counts/filter, and safe generation metrics. It must never contain the complete composer bundle,
S3 bucket/key/URI, raw retrieval metadata, or credentials. The route does not accept persistence
dependencies and does not save a reading, failed attempt, profile, corpus change, or harness run.
API logs stay aggregate-only.

Disabled/local and production configurations do not mount the route. Enabling it requires Cognito
auth, Bedrock mode, and composer mode at startup. The private corpus repository owns saved cases,
interactive relevance/quality feedback, and exclusive-create run records.

## Bedrock calls

`createExplicitRagReadingGenerator` delegates a schema-2 single card to the injected single-card
generator (see "Schema-2 single-card chain" below) and runs no retrieval for it. For every other
spread it performs exactly one retrieval and one generation boundary:

1. `buildRetrievalQuery` combines user intent with whole-spread and named-position themes.
2. `createKnowledgeBaseRetriever` sends `RetrieveCommand` with the Knowledge Base ID, five results
   by default, and an `andAll` filter for exact corpus version, approved status, and
   correspondence-theme document kind. No reranker is configured.
3. `buildRetrievalEvidence` omits empty text, caps each result at 2,000 characters, and caps the
   total at 8,000 characters.
4. `buildExplicitGenerationPrompt` places deterministic context before escaped, untrusted
   retrieved themes and user intent.
5. `createConverseGenerator` sends `ConverseCommand` through the configured inference profile.
   Its defaults are a 3,072-token maximum and temperature `0.7`; a caller may supply a per-call
   inference config and an `AbortSignal`.

Zero usable retrieval results still invoke Converse with deterministic context. Retrieval failure
prevents Converse. Retrieved evidence never enters normal responses, persistence, logs, or safe
errors. The authenticated development evaluation contract exposes only the already bounded
candidates and exact admitted evidence, without persistence or content-bearing logs. The generated
result contains text, an empty citations array, and the configured model/profile ID.

Tests are colocated in `apps/api/src/bedrock/*.test.ts`.

### Schema-2 single-card chain

`createDeterministicSingleCardGenerator` owns this branch. It is a **required** option of
`createExplicitRagReadingGenerator`, not a defaulted one: a missing one would serve every
single-card reading without the chain, silently, and no test would catch it.

1. Trim `request.question`. Empty means no intent call at all, and no intent metadata.
2. Otherwise `createIntentAnalyzer` classifies the question: `buildIntentPrompt`, one Converse
   call with a 512-token maximum, temperature `0.2`, and an `AbortSignal.timeout` of 4,000 ms,
   then `validateIntentAnalysis`. It never throws; every failure is an outcome.
3. `buildExplicitGenerationPrompt` takes the accepted analysis as an optional fourth argument.
   `faceted` selects the faceted prompt and a 4,096-token cap; `wildcard` selects the wildcard
   prompt; `guidance`, a failure, and no question all select today's prompt with default
   inference.
4. One generation `Converse` call, always. The trace stays `mode: 'deterministic'` with its
   existing fields; `EVALUATION_SCHEMA_VERSION` is unchanged.

The chain **fails open**, which is the one exception to the fail-closed stance below: a rejected,
timed-out, or failed classification serves today's two-line reading and sets `intentFallback` in
response metadata. It never changes which bundle a reading is built from. `mapGeneratedReadingResponse`
takes the analysis as a fourth argument and the fallback flag as a fifth — the flag is told, not
derived, because the same mapper serves local mode and schema-1 spreads where no chain ever ran.

The route reads the active pointer on every enabled request and validates/caches one immutable
bundle by complete pointer identity. It fails closed with safe 400/503 errors and never falls back
to the local placeholder while enabled. Response and persistence metadata contain aggregate composer
mode/version/counts only. See `docs/deterministic-composer-runtime.md`.

## Corpus Path

```mermaid
flowchart TB
    Owner["Private corpus workflow"]
    Release["Approved private release"]
    S3["S3 bucket created by BedrockRagStack"]
    Active["Development corpus/active/"]
    Sync["Controlled Bedrock ingestion"]

    Owner --> Release
    Release --> Active
    Active --> S3
    S3 --> Sync
    Active --> Runtime["Development composer runtime"]
```

Do not add corpus-generation commands, private paths, relationship rules, or real artifact examples
to this public reference. The private workflow owns release publication, activation, ingestion,
and rollback. Follow `docs/bedrock_corpus_operations.md` for the public infrastructure boundary.

## Infra Path

`apps/infra/lib/bedrock-rag-stack.ts` creates:

- private versioned S3 corpus bucket
- S3 Vectors vector bucket (`AWS::S3Vectors::VectorBucket`)
- S3 Vectors index (`AWS::S3Vectors::Index`), `cosine` distance metric,
  `float32` data type, with the corpus's 8 custom metadata keys
  (`cardIndex`, `cardName`, `keywords`, `orientation`, `position`,
  `sourceCollection`, `sourcePath`, `spread`) marked non-filterable
- Bedrock Knowledge Base IAM role, granted `bedrock:InvokeModel` (embedding
  model) and the five `s3vectors:*` data-plane actions scoped to the index ARN
- Bedrock Knowledge Base (`storageConfiguration.type: S3_VECTORS`)
- environment-specific S3 data source: development uses `corpus/active/`, `NONE` chunking, and
  `DELETE`; production retains `corpus/`, `FIXED_SIZE` chunking at 200 max tokens / 20% overlap,
  and its existing logical identity
- CloudFormation outputs for API and operations handoff

OpenSearch Serverless (AOSS) was the original vector store and was fully
migrated away from on 2026-07-16 for cost (AOSS carries a fixed OCU-hour
floor; S3 Vectors is pure pay-per-use). No AOSS resources remain in this
stack. If you see AOSS mentioned elsewhere (older docs, git history), it's
describing the pre-migration architecture.

`apps/infra/lib/user-data-stack.ts` creates:

- DynamoDB user-data table with `pk` and `sk`
- S3 API log bucket under the API log source contract
- `UserDataTableName`, `UserDataTableArn`, `ApiLogBucketName`, and
  `ApiLogBucketArn` outputs

`apps/infra/lib/api-stack.ts` creates:

- Node.js 22 Lambda for `apps/api`, 29s timeout (API Gateway HTTP API's
  integration timeout is a hard, non-configurable 30s ceiling)
- API Gateway HTTP API with Cognito JWT authorizer — every route requires a
  valid JWT at the gateway layer; the API's own "unauthenticated reads
  permitted" logic is unreachable through the deployed URL, only via a direct
  Express run
- Lambda environment for Bedrock, user-data table, and API log bucket
- development-only `COMPOSER_RUNTIME_MODE=enabled`, corpus bucket, data-source identities,
  Cognito application config, and `EVALUATION_RUNTIME_MODE=enabled`
- development-only `s3:GetObject` for the active pointer, release manifests, and composer bundles;
  production has none of these grants
- least-privilege permissions for DynamoDB and S3 API logs plus scoped Bedrock actions:
  `bedrock:Retrieve` on the Knowledge Base ARN, `bedrock:GetInferenceProfile` on the application
  inference profile ARN, and `bedrock:InvokeModel` on the profile and underlying foundation-model
  ARN
- `ApiUrl`, `ApiFunctionName`, and `ApiFunctionArn` outputs

**`ApiStack` consumes `BedrockRagStack`/`UserDataStack`/`CognitoStack`
resources with `ReferenceStrength.STRONG`** (`cdk.CrossStackReferences.of(this).consume(cdk.ReferenceStrength.STRONG)`,
first line of the constructor) — this uses real CloudFormation Export/Import,
not the CDK default `Fn::GetStackOutput`. Keep it: with the
default (weak) reference strength, a plain `cdk deploy` of `ApiStack` —
even with `--force` — reports "no changes" and silently leaves the Lambda
environment and IAM policy pointing at a stale/deleted value when a producer
stack replaces a consumed resource, because `Fn::GetStackOutput`'s own
arguments (stack name, output name) never change even though the value they
resolve to did. STRONG is safe here specifically because this project always
deploys `ApiStack` together with its dependency stacks in one `cdk deploy`
invocation.

`ApiUrl` is the mobile `EXPO_PUBLIC_TAROT_API_URL`. The current API is an
API Gateway HTTP API with no stage path, so use the output exactly as
CloudFormation emits it.

Defaults in `apps/infra/lib/config.ts`:

- stack name: `SimpleTarotBedrockRag-<environment>`
- KB name: `simple-tarot-<environment>-readings-v3`
- data source name: development `simple-tarot-dev-selective-corpus-v3`; production
  `simple-tarot-prod-corpus-v2`
- vector bucket name: `st-<environment>-vectors`
- vector index: `tarot-readings-v2`
- corpus prefix: development `corpus/active/`; production `corpus/`
- embedding model: `amazon.titan-embed-text-v2:0`
- embedding dimensions: `1024`
- generation model: `amazon.nova-lite-v1:0`

The suffixes on the KB, data source, and index names reflect required replacement cycles, not an
application compatibility contract. Nothing in the app references these names, only their
IDs/ARNs, so changing one triggers another replacement cycle.

## Mobile Handoff

The mobile app reads:

```sh
EXPO_PUBLIC_TAROT_API_URL=<ApiUrl output>
```

It calls `POST /readings` to generate and persist readings, `GET /readings`
to fetch successful signed-in user history, and `GET /readings/:entryId` to
reopen one saved reading at `/readings/[entryId]`. Keep failed attempts hidden from
the user-facing history screen unless product requirements change.

## Verification Commands

Use focused tests while you are still editing. They are a fast loop, not the gate: `build-types`
does not lint, and each command covers one workspace.

```sh
yarn workspace api test
yarn workspace api build-types
yarn workspace infra test
yarn workspace infra build-types
yarn workspace tarot test
yarn workspace tarot build-types
```

Before declaring the change done, run `yarn verify` from the repository root and read its exit
status unpiped. It is the gate; a per-workspace command never ends a change. See
[Verification Harness](../../../docs/verification-harness.md#yarn-verify).

Infrastructure synth requires an explicit environment and its matching real
config file, for example:

```sh
yarn workspace infra cdk synth -c environment=dev 'SimpleTarotDev/*'
```

The command above loads the ignored `apps/infra/.env.dev` file.
