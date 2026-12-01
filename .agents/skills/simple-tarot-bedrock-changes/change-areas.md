# Change Areas

One section per area of the reading pipeline. Each names what to read, what to edit, which tests
to update, and the invariants to preserve. The contracts in `SKILL.md` step 3 apply to all of
them.

## Prompt

- **Read:** `docs/bedrock_rag_api_integration.md` → "Prompt Grounding".
- **Edit:** `apps/api/src/composer/prompt-builder.ts` for Bedrock generation;
  `apps/api/src/readings/local-generated-reading.ts` for the offline placeholder only.
- **Test:** the matching colocated test.
- **Preserve:**
  - Card order, position, and orientation stated explicitly in the prompt.
  - Authoritative deterministic context first; retrieved themes after it, escaped as untrusted
    data.

## Composer

- **Read:** `docs/deterministic-composer-runtime.md`, `docs/private-corpus-artifact-boundary.md`.
- **Edit:** `apps/api/src/composer/*`.
- **Test:** colocated `apps/api/src/composer/*.test.ts`.
- **Preserve:**
  - S3 reads bounded to the active pointer, release manifests, and composer bundles.
  - Zero-based sequential spread-position order.
  - A pointer read on every request, immutable checksum and schema validation, a one-entry cache
    keyed by complete pointer identity, and fail-closed errors.

## Bedrock runtime

- **Read:** `docs/bedrock_rag_api_integration.md` → "Explicit retrieval and generation",
  "Runtime Configuration".
- **Edit:** the smallest focused unit in `apps/api/src/bedrock/` (query builder, retrieval filter,
  Knowledge Base retriever, evidence builder, explicit-RAG orchestrator, Converse client) or
  `apps/api/src/config.ts`.
- **Test:** the colocated test, or `apps/api/src/config.test.ts`.
- **Preserve** (an approved design is the only route to changing these):
  - One reading-level `Retrieve`: five results by default, no reranker, 2,000 characters per
    result, 8,000 evidence characters in total.
  - One `Converse` call. Zero retrieval results still generate from deterministic context; a
    retrieval failure prevents `Converse`.
  - Model precedence: inference profile ARN, profile ID, model ARN, model ID.
  - The deployed API stack sets `BEDROCK_RUNTIME_MODE=bedrock` unconditionally. Local mode exists
    only for offline development (`yarn api:dev` without Bedrock env vars).

## Evaluation

- **Read:** `docs/bedrock_rag_api_integration.md` → "Development Evaluation Flow".
- **Edit:** `apps/api/src/routes/reading-evaluations.ts`, `apps/api/src/evaluations/*`.
- **Test:** `apps/api/src/routes/reading-evaluations.test.ts`; also
  `apps/api/src/readings/reading-executor.test.ts` when the shared executor changes.
- **Preserve:**
  - One shared `ReadingExecutor` (`apps/api/src/readings/reading-executor.ts`); evaluation reuses
    its composition, retrieval, and `Converse` call.
  - The route mounts in development only, behind Cognito, after the fail-closed Bedrock and
    composer prerequisites pass. Production and disabled/local configurations return 404.
  - Its own response schema: reading-specific resolved context, bounded candidates, exact admitted
    evidence, exact prompts, and safe metrics.
  - Evaluation stays read-only and resource-free: no reading or profile persistence, no
    content-bearing logs, no corpus mutation, no new AWS resource or IAM permission.
  - Saved cases, access-token values, human feedback, and run records live in the private corpus
    repository.

## Persistence

- **Read:** `docs/user_reading_persistence.md`.
- **Edit:** `apps/api/src/readings/persistence/*`; `apps/api/src/routes/readings.ts` when route
  wiring changes.
- **Test:** `apps/api/src/readings/persistence/reading-history-store.test.ts`,
  `apps/api/src/routes/readings.test.ts`.
- **Preserve:**
  - Key shapes, unless the change is an intentional data migration:
    `USER#<sub>` / `PROFILE`; `USER#<sub>` / `READING#<createdAt>#<readingId>`;
    `USER#<sub>` / `READING_ATTEMPT#<createdAt>#<requestId>`.
  - Request metadata (source IP, user agent, route, method, duration) goes to the S3 API logs;
    DynamoDB holds reading data only.

## Mobile history

- **Read:** `apps/tarot/README.md`, `docs/server-functions-architecture.md`.
- **Edit:** `packages/hooks/src/constants/tarot-api.ts`,
  `apps/tarot/src/config/tarot-api-config.ts`, `apps/tarot/src/readings/use-reading-history.ts`,
  `apps/tarot/src/app/readings/*`.
- **Test:** the nearby `apps/tarot` tests.
- **Preserve:**
  - `EXPO_PUBLIC_TAROT_API_URL` is the exact `ApiUrl` output. The HTTP API has no stage path, so
    nothing is appended.
  - The user-facing history shows successful readings only; failed attempts stay API/admin-only
    until a product requirement changes that.

## Corpus

- **Read:** `docs/bedrock_corpus_operations.md`, `docs/private-corpus-artifact-boundary.md`.
- **Edit:** source, transformation, rule, and artifact changes happen in the private corpus
  workflow. In this repo, change only the public ingestion or compatibility surface, through an
  approved artifact contract.
- **Preserve:**
  - This repo holds no corpus generation, publication, activation, or ingestion scripts, and no
    private paths, real fixtures, or generated output.
  - Development infra owns the stable `corpus/active/` destination and a `NONE`-chunked data
    source; the private workflow populates and ingests it. Production keeps the legacy `corpus/`
    prefix and `FIXED_SIZE` chunking until a separately reviewed migration.
- **Then:** update human and agent docs when the public AWS or runtime handoff changes.

## Infra

- **Read:** `apps/infra/README.md`, `apps/infra/AGENTS.md`.
- **Edit:** the relevant stack in `apps/infra/lib/`: `bedrock-rag-stack.ts` (Bedrock resources),
  `user-data-stack.ts` (user-data table, API log bucket), `api-stack.ts` (HTTP API, Lambda,
  Cognito authorizer, runtime env), `config.ts` (naming and defaults).
- **Test:** the matching `apps/infra/test/*.test.ts`.
- **Preserve:**
  - CloudFormation outputs stay stable unless an API or deployment handoff is updated with them.
  - When a `bedrock-rag-stack.ts` resource that `api-stack.ts` consumes (Knowledge Base, index,
    data source, inference profile) gets a new physical ID or ARN, confirm after deploying that
    `ApiStack` picked up the new value: `aws cloudformation detect-stack-drift`, or check
    `aws lambda get-function-configuration` and `aws iam get-role-policy` directly.
    `ReferenceStrength.STRONG` exists for this case, and the check confirms it worked.
