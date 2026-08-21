# AWS Architecture Plan: Bedrock Generation Model Fix + Vector Store Cost Mitigation

## Summary

**Status: Phase 1 complete and verified end-to-end (2026-07-16).** `SimpleTarotBedrockRag-dev` and
`SimpleTarotApi-dev` are both `CREATE_COMPLETE` in `us-east-2`, generating with
`amazon.nova-lite-v1:0`. Corpus is ingested, and a real mobile-app sign-up → sign-in → reading flow
has been verified working (single-card reading, grounded with citations). Getting there took two
model swaps, not the one originally planned below — see the "What actually happened" note at the
end of Trade-offs & Decisions — and, once deployed, three additional IAM gaps plus a Lambda timeout
gap that the original Security Review missed entirely. See the "Post-deploy fixes" note at the end
of Security Review before assuming that section's IAM conclusion still holds.

The `bedrock-region-reset` branch has a written design
(`docs/superpowers/specs/2026-07-15-us-east-2-bedrock-end-to-end-design.md`) and near-complete
CDK implementation for a `us-east-2`-pinned Bedrock RAG deployment. Deployment failed at
`SimpleTarotBedrockRag-dev` because the chosen generation model, Claude Sonnet 4.5, has no direct
on-demand inference offering in any commercial region — it's inference-profile-only
(cross-region), which is incompatible with the stack's `CfnApplicationInferenceProfile` (which
requires the source model to support on-demand in the target region). The originally proposed fix
below (swap to Claude 3.5 Sonnet V2) also failed on deploy for the same reason — see the update
note. The working fix was a model-family change, not just a version swap. Separately, the existing
OpenSearch Serverless vector store carries a fixed cost floor that is disproportionate for an
early-stage, low-traffic app; Amazon S3 Vectors is a cheaper, natively-supported alternative worth
adopting as a follow-up.

## Discovery Summary

- Account: `<aws-account-id>`, ~30 days old, IAM Identity Center, management account, no SCP/region-deny.
- **Correction:** staying in `us-east-2` is a design decision, not an externally imposed hard
  requirement (no compliance/data-residency mandate is in play). It's motivated by an observed
  problem: the Bedrock Playground succeeds in `us-east-2` but fails in `us-east-1` with a daily
  token throttling error on this account. The design doc frames this as a goal to prove the
  region-pinned architecture end-to-end, not a mandate from outside the project.
- `SimpleTarotCognito-dev` and `SimpleTarotUserData-dev` deployed successfully; `SimpleTarotBedrockRag-dev`
  rolled back; `SimpleTarotApi-dev` not yet attempted; no corpus ingested.
- Root cause (confirmed against AWS docs): `CreateApplicationInferenceProfile` requires the source
  model to support **on-demand** inference in the target region. Claude Sonnet 4.5 and Claude
  Haiku 4.5 don't — they're cross-region-inference-profile-only in the current Bedrock catalog.
- **Correction (post-deploy-attempt):** the account Quotas console screenshots that appeared to
  show real on-demand TPM/RPM for Claude 3 Haiku, Claude 3.5 Sonnet, and Claude 3.5 Sonnet V2 in
  `us-east-2` were misleading — those are stale/vestigial quota grants, not current model
  capability. Ground truth is `aws bedrock list-foundation-models --region us-east-2
  --by-provider anthropic`, which returns `inferenceTypesSupported` per model. As of the actual
  deploy attempt, **every** Anthropic model in `us-east-2` — including Claude 3.5 Sonnet V2, which
  this plan originally recommended — reports `INFERENCE_PROFILE` only, zero `ON_DEMAND`. The only
  Bedrock models confirmed `ON_DEMAND` in `us-east-2` at deploy time were
  `amazon.titan-embed-text-v2:0` (already the embedding model) and `amazon.nova-lite-v1:0`.
- The API layer already treats the generation model as an opaque config value:
  `apps/api/src/bedrock/bedrock-client.ts` takes `config.modelArn` as an injected parameter and
  passes it straight into `RetrieveAndGenerateCommand` — there is no model-specific code anywhere.

## Architecture

No new services for the model fix. One config value changes.

| Component | Original | Deployed |
|---|---|---|
| Generation model | `anthropic.claude-sonnet-4-5-20250929-v1:0` (no on-demand → deploy fails) | `amazon.nova-lite-v1:0` (on-demand confirmed in `us-east-2` via live catalog; `anthropic.claude-3-5-sonnet-20241022-v2:0` was tried first and also failed — no Anthropic model is on-demand in this Region) |
| `CfnApplicationInferenceProfile` (bedrock-rag-stack.ts:227-238) | Unchanged — still created, now succeeds because the source model supports on-demand | Unchanged |
| `RetrieveAndGenerate` call (bedrock-client.ts) | Unchanged — `modelArn` is already a parameter | Unchanged |
| IAM on Lambda role | `bedrock:RetrieveAndGenerate` on `*` | Unchanged — verified sufficient, see Security Review |
| KB service role | `bedrock:InvokeModel` scoped to embedding model only | Unchanged — correct as-is, generation invocation authorizes under the caller's `RetrieveAndGenerate` grant, not the KB role |

## Architecture Flow

Unchanged from the existing design doc (sign-up → Cognito token → API Gateway → Lambda →
`RetrieveAndGenerate` → vector store retrieval + Nova Lite generation in `us-east-2` → DynamoDB
persistence). Only the model identity changed for the deployed fix; the retrieval backend changes
if the S3 Vectors follow-up (below) is adopted.

```mermaid
sequenceDiagram
    participant App as Mobile App
    participant APIGW as API Gateway (JWT auth)
    participant Lambda
    participant KB as Bedrock Knowledge Base
    participant Store as Vector Store (AOSS today / S3 Vectors proposed)
    participant Model as Nova Lite (on-demand, us-east-2)
    participant DDB as DynamoDB

    App->>APIGW: POST /reading (Cognito token)
    APIGW->>Lambda: invoke (validated)
    Lambda->>KB: RetrieveAndGenerate(prompt, modelArn)
    KB->>Store: vector search
    Store-->>KB: chunks
    KB->>Model: generate (in-region only)
    Model-->>KB: text + citations
    KB-->>Lambda: response
    Lambda->>DDB: persist reading
    Lambda-->>App: reading + citations
```

## Security Review

Ran via the `iac-reviewer` agent against `bedrock-rag-stack.ts` and `api-stack.ts`, then
cross-checked one of its findings against current AWS IAM docs.

- **No blockers.** The agent initially flagged the Lambda's IAM policy
  (`bedrock:RetrieveAndGenerate` on `Resource: '*'` only, no explicit `bedrock:InvokeModel`) as a
  possible runtime `AccessDenied` risk. Verified against AWS's own sample policies
  (`docs.aws.amazon.com/bedrock/.../kb-permissions.html`): the standard, documented pattern for
  `RetrieveAndGenerate` callers is exactly `bedrock:RetrieveAndGenerate` on `*` — no separate
  `InvokeModel` grant needed, because Bedrock authorizes the internal generation call under that
  single action. **This is a false positive; current IAM is correct and sufficient.**
- **Warning:** `Resource: '*'` on `bedrock:RetrieveAndGenerate` is unavoidable (the action doesn't
  support resource-level ARNs) — document it as an accepted AWS limitation, not a gap to close.
- **Suggestion (optional tightening, not blocking):** add a scoped `bedrock:Retrieve` statement on
  the KB ARN if a code path ever calls `Retrieve` directly (not currently used).
- **Suggestion (dev-appropriate, revisit before prod):** AOSS encryption policy uses
  `AWSOwnedKey: true` and the S3 corpus bucket relies on default SSE-S3. Fine for dev/non-regulated
  data; switch to customer-managed KMS before a prod environment is cut. (Moot if the S3 Vectors
  migration below is adopted — no AOSS encryption policy to manage.)
- **Suggestion (dev-appropriate, revisit before prod):** AOSS network policy sets
  `AllowFromPublic: true`. This is the standard, AWS-documented pattern for Bedrock KB ↔ AOSS
  integration (data-plane access is still IAM/SigV4-gated by the separate data access policy at
  lines 106-141), so it's not an open door — but scope the `dashboard` resource type out for prod.
  (Also moot under S3 Vectors — that surface disappears entirely.)
- No hardcoded secrets/credentials in any of the three files reviewed.

**Post-deploy fixes (2026-07-16): the IAM conclusion above was wrong.** Live end-to-end testing
against the deployed stack surfaced three separate `AccessDeniedException`/`ValidationException`
failures in sequence, each fixed with a scoped `apiFunction.addToRolePolicy` addition in
`api-stack.ts`, verified via `cdk diff` (single additive statement each time) before deploy and
confirmed against AWS's own docs before writing:
- `bedrock:GetInferenceProfile` on the inference-profile ARN — required to resolve a
  `CfnApplicationInferenceProfile` before generation; not covered by the `RetrieveAndGenerate`-only
  policy this review approved. Confirmed via AWS's "Prerequisites for inference profiles" doc.
- `bedrock:Retrieve` on the Knowledge Base ARN — required in addition to `RetrieveAndGenerate`
  itself. AWS's own `kb-permissions.html` sample policy (the doc this review's false-positive claim
  was checked against) shows both statements together for "chat with your document and use
  RetrieveAndGenerate on a specific Knowledge Base" — the review read only the single-statement
  example above it.
- `bedrock:InvokeModel` on **both** the inference-profile ARN and the underlying foundation-model
  ARN (`arn:aws:bedrock:us-east-2::foundation-model/amazon.nova-lite-v1:0`) — directly contradicts
  this review's "no separate InvokeModel grant needed" conclusion. AWS's inference-profile
  prerequisites doc states explicitly that when an inference profile appears in an IAM policy's
  `Resource` field, the underlying foundation model must also be granted.

Net effect: using `RetrieveAndGenerate` through a `CfnApplicationInferenceProfile` against a
specific Knowledge Base needs five actions, not one: `bedrock:RetrieveAndGenerate` (`*`),
`bedrock:Retrieve` (KB ARN), `bedrock:GetInferenceProfile` (profile ARN), and `bedrock:InvokeModel`
(profile ARN + underlying foundation-model ARN). The original review's mistake was checking IAM
requirements against docs written for a raw foundation-model ARN, when this design's whole reason
for existing is that Claude models forced an inference-profile ARN — the exact case those docs
don't cover. Lesson: when `modelArn` is an inference-profile ARN, check AWS's inference-profile
prerequisites doc, not just the Knowledge Base permissions doc, and treat the "false positive"
verdict on any pre-deploy IAM review as unconfirmed until an actual authenticated request has
succeeded end-to-end — CDK `diff`/`synth` cannot catch a runtime `AccessDeniedException`.

**Also found post-deploy: Lambda timeout.** `api-stack.ts`'s `NodejsFunction` never set an explicit
`timeout`, leaving AWS Lambda's default of 3 seconds. A real `RetrieveAndGenerate` call against this
Knowledge Base + Nova Lite takes ~2.6–3.4s, so the function was being killed mid-response (CloudWatch
`REPORT` lines showed `Status: timeout` at `Duration: 3000.00 ms`) even after all IAM grants were
correct. Fixed by setting `timeout: cdk.Duration.seconds(29)` — kept under 30s because the
`apigatewayv2.HttpApi` (HTTP API, not REST API) integration timeout is a hard, non-configurable 30s
ceiling, so anything higher would just move the failure to a generic API Gateway 504 instead of a
clean Lambda-side error.

## SCP Guardrails (recommended baseline, org-level)

None currently exist on this management account. Recommended before this moves past dev:
- Deny public security groups on private resources (EC2/RDS/ElastiCache — not currently used, but guard for future).
- Deny unencrypted storage creation (S3/RDS/EBS).
- Deny public RDS instances.
- Require IMDSv2 on any EC2 usage.
- Deny root access key creation.
- Deny S3 public access grants (redundant with `BLOCK_ALL` already set on the corpus bucket, but enforces it org-wide).

## Cost Estimate

| Component | Baseline (dev, ~500 readings/mo) | At 10x scale (~5,000 readings/mo) |
|---|---|---|
| Vector store (see Cost Mitigation below) | see below | see below |
| Nova Lite generation (input ~3K tok, output ~800 tok/reading; published on-demand rate is roughly $0.06/$0.24 per 1M in/out — not independently re-verified against a live pricing fetch, treat as approximate) | ~$1 | ~$5 |
| Titan Embed V2 (embedding, one-time corpus ingest + occasional re-ingest) | <$1 | <$1 |
| Lambda + API Gateway + DynamoDB + S3 | <$10 | ~$20–40 |

Note: Nova Lite is materially cheaper than any Claude model would have been at this volume —
generation cost is now a rounding error against the vector store cost, more so than it already was
with Claude 3.5 Sonnet V2. The real cost lever remains the vector store choice below, not the
generation model.

### Cost Mitigation: Vector Store Choice

The original $700–900/mo OpenSearch Serverless estimate in the first draft of this plan was too
pessimistic, and there's a better option regardless:

- **Correction on AOSS:** the stack already sets `standbyReplicas: 'DISABLED'`
  (bedrock-rag-stack.ts:75), which is AWS's documented non-redundant "dev/test" mode — real floor
  is closer to **~$174/mo**, not $700–900. AWS also now runs a "NextGen" generation of OpenSearch
  Serverless collections with **no minimum OCU** at all, scaling to zero after 10 minutes idle;
  whether this collection lands on Classic or NextGen billing isn't something to assume from CDK
  alone — verify against actual Cost Explorer spend once deployed.
- **Recommended: migrate to Amazon S3 Vectors as the Knowledge Base vector store.** Natively
  supported by Bedrock Knowledge Bases, confirmed available in `us-east-2`. AWS's own guidance
  states up to ~90% lower cost than OpenSearch Serverless at moderate query volume, with true
  pay-per-use pricing and zero infrastructure to provision — no fixed floor at all.

| | OpenSearch Serverless (current) | S3 Vectors (proposed) |
|---|---|---|
| Cost | OCU-hour + storage, fixed floor even in non-redundant mode | Pure pay-per-use, ~90% cheaper at moderate query volume, no floor |
| Latency | Sub-millisecond, built for high QPS | Sub-second — fine for a request/response reading flow, not built for high-QPS |
| CDK footprint | `CfnCollection` + 2x `CfnSecurityPolicy` + `CfnAccessPolicy` + `CfnIndex` (bedrock-rag-stack.ts:38-172, ~130 lines) | Single `storageConfiguration.type: 'S3_VECTORS'` block |
| Security surface | AOSS network policy (`AllowFromPublic: true`), AOSS encryption policy (`AWSOwnedKey`), data access policy | None of the above — removed entirely |
| Migration path if outgrown | — | AWS provides one-step export from S3 Vectors → OpenSearch Serverless if query volume/latency needs grow |

For a ~30-day-old dev account serving a tarot-reading app (no sub-millisecond retrieval
requirement for a spread lookup), S3 Vectors is the better fit on cost, simplicity, and reduced
security surface. This is a larger change than the model-ID fix — it replaces the storage
configuration block and removes the AOSS resources — so it's scoped as a follow-up phase, not part
of the immediate deploy-unblock.

## Trade-offs & Decisions

**What actually happened:** the plan below originally recommended swapping only the model ID
(Claude Sonnet 4.5 → Claude 3.5 Sonnet V2), on the strength of Quotas console screenshots showing
apparent on-demand quota for the latter. That deploy attempt failed with the identical
CloudFormation error (`The provided foundation model does not support On Demand inference`).
Querying the live catalog directly (`aws bedrock list-foundation-models --region us-east-2
--by-provider anthropic`) showed every Anthropic model in `us-east-2` — not just Sonnet 4.5 —
reports `INFERENCE_PROFILE` only; the console quota rows were stale and didn't reflect actual
capability. `us-west-2` was checked as an alternative (the design doc's real constraint is "no
`us-east-1` dependency," not "must be `us-east-2`"): two Claude 3-era models there
(`claude-3-sonnet-20240229-v1:0`, `claude-3-haiku-20240307-v1:0`) still show genuine `ON_DEMAND`,
but both are `LEGACY` status and a likely near-term deprecation target. Given that, the deployed
fix is `amazon.nova-lite-v1:0` — a model-family change (Amazon Nova instead of Anthropic Claude),
not just a version swap. It's the only current-generation, non-legacy model confirmed on-demand in
`us-east-2` at deploy time. The **lesson for future model swaps in this Region:** verify against
`aws bedrock list-foundation-models`, not the Quotas console, before assuming a model is on-demand.

**Kept from the original recommendation, still valid:** the `RetrieveAndGenerate` +
`CfnApplicationInferenceProfile` architecture is unchanged — this remained a config-only swap once
the right model was identified, zero application code impact, preserves the already-reviewed
IAM/network posture.

**Not recommended right now: decouple to `Retrieve` + `ConverseCommand`.** Still doesn't help the
region constraint — `ConverseCommand` has the same on-demand-vs-inference-profile limitation as
`RetrieveAndGenerate`; the constraint is resolved by model selection, not API shape. Worth
revisiting later for per-call control (different models for per-card vs. synthesis generation,
prompt caching, structured citation extraction via tool use) — a separate, forward-looking
decision.

**Recommended follow-up: migrate vector store from OpenSearch Serverless to S3 Vectors.** See Cost
Mitigation above. Bundle with a corpus re-ingestion since it's a new storage backend.

**Switching generation models later** (e.g., to a current-generation Claude model once one ships
with genuine on-demand support in `us-east-2`, or if quality needs push past what Nova Lite
delivers): trivial regardless of which model. `bedrock-client.ts` never hardcodes a model — it
receives `modelArn` from CDK-injected environment config. Switching means: change
`SIMPLE_TAROT_BEDROCK_GENERATION_MODEL_ID` in `.env.dev` → `cdk deploy` the Bedrock and API stacks.
No code changes, ~10–15 minutes plus AOSS propagation. The real cost of switching is prompt/quality
re-tuning, and — for a cross-model-family switch like this one — validating tone and reading
quality against the corpus from scratch, not just re-tuning existing Claude-tuned prompts.

## Risks & Mitigations

- **Risk:** Nova Lite is a materially different model family than the Claude models this app's
  prompts and corpus were likely designed against — reading tone, structure, and quality need
  fresh validation, not just a "does it run" check. **Mitigation:** run the existing corpus + a
  handful of sample spreads through Nova Lite before declaring this done; compare qualitatively
  against whatever baseline (Playground output, prior local-mode placeholder) is available.
- **Risk:** on-demand model availability in this Region is shifting fast — two deploy attempts in
  one session hit the same wall on two different Claude models. Nova Lite's on-demand status could
  change too. **Mitigation:** the trivial-switch property above means this isn't a lock-in; treat
  `aws bedrock list-foundation-models` as a pre-flight check before any future model change here,
  not an assumption to carry over from a prior session.
- **Risk:** S3 Vectors' sub-second latency (vs. AOSS sub-millisecond) could be noticeable under
  concurrent load. **Mitigation:** not a concern at current/projected traffic for a single-request
  reading flow; AWS's one-step export path to AOSS exists if this ever changes.

## Next Steps

### Phase 1 — unblock deployment (model swap) — DONE (2026-07-15)
1. ~~Set `SIMPLE_TAROT_BEDROCK_GENERATION_MODEL_ID=anthropic.claude-3-5-sonnet-20241022-v2:0`~~ —
   tried first, failed to deploy (same on-demand error). Landed on
   `SIMPLE_TAROT_BEDROCK_GENERATION_MODEL_ID=amazon.nova-lite-v1:0` in `config.ts`'s default (and
   both `.env.*.example` files) instead, confirmed on-demand via the live catalog.
2. `yarn workspace infra cdk synth -c environment=dev` — confirmed no `us-east-1` references,
   `BedrockGenerationModelId` output showed the new model.
3. Deployed: `SimpleTarotBedrockRag-dev` (`CREATE_COMPLETE`) then `SimpleTarotApi-dev`
   (`CREATE_COMPLETE`). API URL: the `ApiUrl` output of `SimpleTarotApi-dev` (redacted; read it from CloudFormation).
   Note: the pre-existing `SimpleTarotBedrockRag-dev` stack was in `ROLLBACK_COMPLETE` from the
   original Sonnet 4.5 attempt and had to be deleted (`aws cloudformation delete-stack` +
   `wait stack-delete-complete`) before each redeploy attempt — CloudFormation won't update a
   rolled-back stack in place.
   Note: this account's IAM Identity Center SSO access token needed re-`aws sso login` more often
   than expected — `aws sts get-caller-identity` kept succeeding (the CLI silently refreshes) while
   `cdk deploy`'s Node SDK credential path failed with "Unable to resolve AWS account to use" on a
   token the CLI still considered valid. Re-running `aws sso login --profile
   AdministratorAccess-<aws-account-id>` fixed it each time this came up.
4. **Done (2026-07-16):** corpus build/upload/ingestion per the design doc's "Corpus Deployment"
   section. Normalized 1638 documents (deterministic — matched the already-committed
   `tarot-corpus.jsonl`), uploaded to
   `s3://simpletarotbedrockrag-dev-corpusbucket36de2aaa-rrknyhvs6nbc/corpus/tarot-corpus.jsonl`,
   ran `start-ingestion-job` (job `FB5WG74XFG`), reached `COMPLETE` with 0 failures in ~20s.
5. **Done (2026-07-16):** mobile app smoke test (sign-up → sign-in → reading flow). Required
   updating `apps/tarot/.env.local`, which was still pointing at the old `us-east-1` deployment
   (stale Cognito pool/client, stale API URL) — synced to the current `us-east-2` stack outputs.
   Sign-up and sign-in worked immediately. The reading request then surfaced the three IAM gaps and
   the Lambda timeout gap documented in the Security Review section above; single-card reading is
   now confirmed working end-to-end (Bedrock generation, grounded citations, response returned to
   the app).

### Phase 2 — vector store cost mitigation (follow-up) — DONE (2026-07-16)

Full implementation plan and step-by-step record:
`docs/superpowers/plans/2026-07-16-s3-vectors-vector-store-migration-plan.md`.

1. **Done.** Replaced the AOSS block in `bedrock-rag-stack.ts` (collection, 2 security policies,
   access policy, index) with `aws-cdk-lib/aws-s3vectors`'s `CfnVectorBucket` + `CfnIndex`, and
   changed `CfnKnowledgeBase.storageConfiguration` to `type: 'S3_VECTORS'`. Distance metric set to
   `cosine` (not AOSS's `l2`) per AWS's documented recommendation for Titan-family text embeddings.
   Chunking reduced from 512 to 200 max tokens (see gotcha below). Final live identifiers: KB
   `9LXZLLBNAJ`, DataSource `R7WHYY2GSD` (name `simple-tarot-dev-corpus-v2`), index
   `tarot-readings-v2` in vector bucket `st-dev-vectors`. The `-v2`/`-v3` suffixes on the KB, index,
   and data source names are permanent artifacts of the deploy gotchas below, not meaningful
   versioning — nothing in the app references these names, only their IDs/ARNs, so no further
   renaming is planned.
2. **Done.** Re-ran corpus ingestion against the new backend (`start-ingestion-job` +
   `get-ingestion-job` poll) — final successful run: 1638-document corpus, 0 failures, ~2 minutes.
   Verified via a direct `retrieve-and-generate` CLI call: grounded, multi-citation response
   correctly matching the queried card.
3. **Not yet done — genuine follow-up, not skippable synchronously.** Compare actual Cost Explorer
   spend before/after over a billing cycle. Migration deployed 2026-07-16; check Cost Explorer for
   `us-east-2` OpenSearch Serverless and S3 Vectors/S3 line items starting from that date once at
   least a few days of both pre- and post-migration spend are available.

**Deploy gotchas hit along the way (five distinct issues, each root-caused and fixed in sequence
before the deploy succeeded — useful precedent for any future AWS::Bedrock::KnowledgeBase or
AWS::S3Vectors::* resource replacement in this stack):**

- **CloudFormation forbids changing a resource's `Type` under the same logical ID.** Naming the new
  `s3vectors.CfnIndex` construct `'VectorStoreIndex'` (reusing the old AOSS index's construct ID)
  produced `Update of resource type is not permitted`. Fix: give it a distinct construct ID
  (`'S3VectorsIndex'`) so CloudFormation treats it as delete-old + create-new instead of an illegal
  in-place type change.
- **`AWS::Bedrock::KnowledgeBase` / `AWS::S3Vectors::Index` replacement uses create-before-delete,
  and both enforce name uniqueness** (KB names per account, S3 Vectors index names per vector
  bucket, Bedrock data source names per knowledge base). Since none of `bedrockKnowledgeBaseName`,
  `bedrockVectorIndexName`, or `bedrockDataSourceName` changed between deploys, each of three
  separate replacement cycles collided with its own still-existing predecessor
  (`... already exists`, 409) until the name was bumped (`-v2`, `-v3` suffixes). Any future
  replacement of one of these resources needs the same treatment: bump the name, don't just rely on
  the logical ID changing.
- **IAM eventual-consistency / missing `DependsOn` race between the KB role's policy and
  `CreateKnowledgeBase`.** The KB role's `s3vectors:*` grant and the `CfnKnowledgeBase` resource had
  no CloudFormation-level ordering between them, so CloudFormation started creating the KB before
  the IAM policy update had even reached `UPDATE_COMPLETE`, producing a transient
  `AccessDeniedException` on `s3vectors:QueryVectors`. Fixed with an explicit
  `knowledgeBase.node.addDependency(knowledgeBaseRole)` (a `Node`-level dependency, which pulls in
  the role's child `DefaultPolicy` resource too, unlike `CfnResource.addDependency` which only
  accepts direct L1 resources). Confirmed via the synthesized template's `DependsOn` list before
  redeploying.
- **First replacement cycle orphaned the old KB and DataSource.** The very first successful
  replacement (before the dependency fix above) left the old `AWS::Bedrock::KnowledgeBase`
  (`WEGPWOTB4E`) and `AWS::Bedrock::DataSource` (`JZRPRLSUYO`) undeleted —
  `DELETE_FAILED (skipped)` after 3 retries, with CloudFormation warning "may still exist and could
  incur charges." Root cause: `DeleteDataSource`'s default `dataDeletionPolicy` tries to clean up
  vectors from the old AOSS collection, but the KB role's policy had already been swapped to
  S3-Vectors-only permissions by the same deploy, so the old data source could no longer clean up
  after itself. Fix (manual, outside CloudFormation, exactly as AWS's own error message suggests):
  `update-data-source --data-deletion-policy RETAIN` (safe since the AOSS collection was already
  fully deleted — nothing left to retain), then `delete-data-source` + `delete-knowledge-base`
  directly. Every subsequent replacement cycle in this migration deleted its predecessor cleanly
  with no orphans, because by then the IAM race above was already fixed.
- **S3 Vectors enforces a 2048-byte cap on *filterable* metadata per vector — AOSS had no such
  limit.** First ingestion attempt failed on one record: `Filterable metadata must have at most
  2048 bytes`. Marking the corpus's 8 custom metadata keys (`cardIndex`, `cardName`, `keywords`,
  `orientation`, `position`, `sourceCollection`, `sourcePath`, `spread`) as
  `nonFilterableMetadataKeys` on the S3 Vectors index had **zero effect** — same error, same byte
  count, confirming those fields were never the dominant contributor. Root cause was chunk size:
  Bedrock's `FIXED_SIZE` chunker was configured for 512 max tokens (≈2000+ characters), and Bedrock
  appears to store the chunk's own text as part of the filterable-metadata payload it writes to S3
  Vectors, pushing single large chunks over the cap on their own. Reduced `maxTokens` from 512 to
  200 (within AWS's own documented range for short, FAQ-like content, which this corpus's
  card/position entries actually are) — ingestion then completed with 0 failures. The
  `nonFilterableMetadataKeys` config was kept regardless (it's correct and harmless, just wasn't
  the fix). Retrieval quality note: at 200 tokens, `FIXED_SIZE` chunking (which operates on raw
  file bytes, not JSONL record boundaries) more frequently splits chunks across adjacent JSONL
  records, so some retrieved chunks include a trailing fragment of JSON syntax
  (`",\"metadata\":{...}}`) from the neighboring record. The generated response text itself came
  out clean in testing, but this is a real, mild retrieval-quality artifact worth revisiting if
  reading quality ever regresses — likely fix would be a corpus format Bedrock can chunk
  record-aware (e.g., one S3 object per document, or `NONE` chunking with pre-chunked input).
- **Cross-stack reference staleness: `SimpleTarotApi-dev`'s Lambda and IAM role kept the deleted
  first KB's ID/ARN (`WEGPWOTB4E`) baked in after all of the above.** This repo's CDK cross-stack
  references default to `ReferenceStrength.WEAK` (`Fn::GetStackOutput`, which reads another stack's
  output value directly rather than via a CloudFormation Export/Import). Per CDK's own docs, weak
  references leave consumers "temporarily referenc[ing] a nonexistent resource until the consumers
  are updated as well" — and critically, `cdk diff` / `cdk deploy` (even with `--force`) reported
  **no changes** for `SimpleTarotApi-dev`, because `Fn::GetStackOutput`'s own arguments (stack name,
  output name) never change even though the value it resolves to did; CloudFormation's changeset
  computation only detects textual template differences, and none existed.
  First fix attempt (**wrong, corrected by human review**): manually synced the Lambda's
  `BEDROCK_KNOWLEDGE_BASE_ID` environment variable via `aws lambda update-function-configuration`.
  This masked the symptom for the env var alone, created CloudFormation drift, and — critically —
  missed that the Lambda's IAM role had the *same* staleness on its `bedrock:Retrieve` grant
  (scoped to the old KB ARN), which only surfaced as a live `AccessDeniedException` once tested
  end-to-end. Correctly identified by the user: this needed a real infra-code fix, not a manual
  patch. **Actual fix:** added `cdk.CrossStackReferences.of(this).consume(cdk.ReferenceStrength.STRONG)`
  as the first line of `ApiStack`'s constructor (`api-stack.ts`), switching every cross-stack
  reference `ApiStack` consumes (from `BedrockRagStack`, `UserDataStack`, and `CognitoStack`) from
  `Fn::GetStackOutput` to `Fn::ImportValue` against real CloudFormation Exports. Verified via
  `cdk diff` before deploying — a real, meaningful, forced-recompute diff across all four stacks
  (new `Exports` outputs on the three producers, `Fn::ImportValue` swapped in on the consumer's IAM
  policy, Lambda environment, and even the Cognito JWT authorizer's audience/issuer). Deployed
  cleanly; confirmed both the Lambda's environment and the IAM role's `bedrock:Retrieve` resource
  now correctly reference the live KB. This is now a **permanent structural fix**, not a one-off
  patch: since this project already deploys `ApiStack` together with its dependency stacks in a
  single `cdk deploy` invocation, STRONG references will keep `ApiStack` correctly in sync on any
  future replacement of a `BedrockRagStack`/`UserDataStack`/`CognitoStack` resource, without needing
  a manual verify-and-sync step.
