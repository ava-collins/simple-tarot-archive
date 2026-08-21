# Bedrock Platform Decisions

## Purpose

This document records **why** the AWS Bedrock platform choices are what they are: the region,
the generation model, the embedding model, the vector store, the chunking configuration, and
the IAM and CloudFormation constraints discovered while deploying them.

It does not describe runtime behavior. For that, see
[Bedrock RAG API Integration](bedrock_rag_api_integration.md) for the end-to-end request flow,
[Deterministic Composer Runtime](deterministic-composer-runtime.md) for composition and prompt
modes, and [Bedrock Corpus Operations](bedrock_corpus_operations.md) for the corpus data source.

Read this before changing a model, moving a region, replacing the vector store, altering
chunking, or adding a cross-stack reference. Several of these decisions were reached only after
a deployment failed, and the failure modes are not obvious from the resulting code.

## Region

Generation runs in `us-east-2`. The real invariant is **no `us-east-1` dependency**, not
`us-east-2` specifically: no compliance or data-residency mandate is in play. The motivation was
an observed account-level problem — the Bedrock Playground succeeded in `us-east-2` and failed in
`us-east-1` with a daily token throttling error.

Two rules follow from it:

- Generation stays in a single named region. Do not use global or geographic cross-Region
  inference profiles.
- All active configuration, endpoints, resources, and model ARNs use the same region.

This is enforced mechanically, not just documented: repository checks grep for `us-east-1` and
`global.anthropic` across `apps/infra`, `apps/api`, docs, and the synthesized `cdk.out` templates,
expecting zero active matches.

## Generation model

The generation model is `amazon.nova-lite-v1:0`, configured through
`SIMPLE_TAROT_BEDROCK_GENERATION_MODEL_ID`.

**Why not Claude.** `CreateApplicationInferenceProfile` requires the source model to support
**on-demand** inference in the target region. Every Anthropic model in `us-east-2` reports
`INFERENCE_PROFILE` only, with zero `ON_DEMAND`. A stack sourcing an application inference profile
from one fails at `CreateStack` with:

```text
The provided foundation model does not support On Demand inference
```

Two models were tried and both failed with that identical error, in this order:

1. `anthropic.claude-sonnet-4-5-20250929-v1:0` — the original target.
2. `anthropic.claude-3-5-sonnet-20241022-v2:0` — chosen on the strength of Service Quotas console
   entries that appeared to show on-demand quota.

`amazon.nova-lite-v1:0` was then selected because a live catalog query showed it and
`amazon.titan-embed-text-v2:0` were the only models confirmed `ON_DEMAND` in `us-east-2` at deploy
time. Note this is a model-family change, not a version swap.

**Ground truth for on-demand support.** The Service Quotas console is not authoritative — it shows
stale, vestigial quota grants for models that no longer support on-demand inference, which is what
caused the second failed attempt. Query the catalog instead and read `inferenceTypesSupported`:

```sh
aws bedrock list-foundation-models --region us-east-2 --by-provider anthropic \
  --query "modelSummaries[].[modelId,inferenceTypesSupported,modelLifecycle.status]" --output table
```

Treat this as a pre-flight check before any model change, not an assumption carried over from a
previous session. On-demand availability in this region has shifted quickly: two deploy attempts in
a single session hit the same wall on two different models, and `amazon.nova-lite-v1:0`'s own status
could change.

**Alternatives rejected.** `us-west-2` was checked, since the constraint is only "not `us-east-1`".
Two Claude 3-era models there are genuinely `ON_DEMAND`, but both carry `LEGACY` lifecycle status
and are a likely near-term deprecation target.

**Changing the model.** No model identifier is hardcoded in `apps/api`; the Bedrock client receives
its model ARN from CDK-injected environment configuration. Mechanically a swap is editing
`SIMPLE_TAROT_BEDROCK_GENERATION_MODEL_ID` in `apps/infra/.env.<environment>` and redeploying. The
real cost is prompt and quality re-tuning — reading tone and structure were never validated against
this model family from scratch, only checked end to end for correct execution.

**Cost.** Roughly 3,000 input and 800 output tokens per reading. Published on-demand rates are
approximately $0.06 and $0.24 per million input and output tokens, giving order-of-magnitude
monthly costs of ~$1 at 500 readings and ~$5 at 5,000. These figures were never verified against a
live pricing fetch — treat them as approximate.

## Embedding model

`amazon.titan-embed-text-v2:0` at 1,024 dimensions, unchanged across every migration. It survived
the generation-model churn because it is one of only two models confirmed `ON_DEMAND` in
`us-east-2`.

No rationale for 1,024 dimensions specifically was ever recorded. It is a carried-forward
constraint.

**Distance metric is `cosine`, deliberately.** The previous OpenSearch Serverless index used `l2`,
which was a mismatch: AWS guidance recommends cosine similarity for Titan-family text embeddings.
The vector-store migration was used as the moment to correct it. See
`apps/infra/lib/bedrock-rag-stack.ts`.

## Vector store

Amazon S3 Vectors, replacing OpenSearch Serverless as of 2026-07-16.

**Cost.** The AOSS collection already ran with `standbyReplicas: 'DISABLED'`, AWS's documented
non-redundant dev/test mode, putting its floor near **$174/month** rather than the $700–900 figure
in an earlier draft — discard that number if you encounter it. S3 Vectors is pay-per-use with no
fixed floor. AWS states up to roughly 90% lower cost than OpenSearch Serverless at moderate query
volume.

**Beyond cost:**

- CDK footprint collapses from a collection plus two security policies plus an access policy plus
  an index (~130 lines) to a single `storageConfiguration` block.
- The security surface disappears entirely. There is no network policy, no encryption policy, and
  no data access policy. Authorization is purely identity-based through the Knowledge Base role,
  which holds `s3vectors:PutVectors`, `GetVectors`, `DeleteVectors`, `QueryVectors`, and `GetIndex`
  scoped to the index ARN. AOSS required a mandatory data access policy in addition.
- Latency is the tradeoff: sub-second rather than AOSS's sub-millisecond. Acceptable for a
  request/response reading flow, not for high query-per-second workloads.
- There is an exit path — AWS provides a one-step export from S3 Vectors to OpenSearch Serverless
  if query volume or latency requirements grow.

The AOSS-era encryption policy (`AWSOwnedKey`) and network policy (`AllowFromPublic`) became moot
rather than being remediated. The public network policy was the standard documented pattern for
Bedrock Knowledge Base integration, with data-plane access still gated by IAM and SigV4.

## Chunking and the filterable-metadata cap

S3 Vectors enforces a **2,048-byte cap on filterable metadata per vector**. OpenSearch Serverless
had no such limit, so this surfaced only during migration:

```text
Filterable metadata must have at most 2048 bytes
```

**The obvious fix does not work.** Marking the eight corpus metadata keys as
`nonFilterableMetadataKeys` on the index had *zero* effect — same error, same byte count. Those
fields were never the dominant contributor.

**The actual cause** is that Bedrock appears to store a chunk's own text as part of the filterable
metadata payload it writes. With `FIXED_SIZE` chunking at 512 max tokens (roughly 2,000+
characters), a single large chunk exceeded the cap on its own. Reducing `maxTokens` to **200**
resolved it and ingestion completed with zero failures. The `nonFilterableMetadataKeys` setting was
kept — it is correct and harmless, it simply was not the fix.

**Accepted retrieval-quality cost.** `FIXED_SIZE` chunking operates on raw file bytes, not JSONL
record boundaries. At 200 tokens it more frequently splits across adjacent records, so some
retrieved chunks carry a trailing fragment of JSON syntax from the neighbouring record. Generated
response text tested clean, but this is a real artifact worth revisiting if reading quality
regresses. The likely fix is record-aware input — one S3 object per document, or `NONE` chunking
with pre-chunked input.

Current configuration, in `apps/infra/lib/config.ts`:

| Environment | Corpus prefix | Chunking |
| --- | --- | --- |
| `dev` | `corpus/active/` | `NONE` |
| `prod` | `corpus/` | `FIXED_SIZE`, 200 max tokens |

Development already uses the record-aware path described above; production retains fixed-size
chunking.

## IAM for inference profiles

The deployed Lambda role holds three Bedrock actions (`apps/infra/lib/api-stack.ts`):

- `bedrock:GetInferenceProfile` on the application inference profile ARN
- `bedrock:Retrieve` on the Knowledge Base ARN
- `bedrock:InvokeModel` on **both** the inference profile ARN and the underlying foundation-model
  ARN

**The durable rule:** when a model ARN is an application inference profile, granting `InvokeModel`
on the profile alone is insufficient — the underlying foundation model must be granted too. Check
AWS's inference-profile prerequisites documentation, not only the Knowledge Base permissions
documentation, which is written for raw foundation-model ARNs.

**How this was learned, and the process lesson.** An earlier design called
`RetrieveAndGenerate` and a pre-deploy IAM review concluded that a single
`bedrock:RetrieveAndGenerate` action on `Resource: '*'` was correct and sufficient, citing the
Knowledge Base permissions doc. That conclusion was wrong. Three separate
`AccessDeniedException` / `ValidationException` failures surfaced in sequence during live
end-to-end testing, each requiring an additional scoped grant. The review had checked requirements
against documentation written for the exact case this design does not use.

Treat a "false positive" verdict on any pre-deploy IAM review as **unconfirmed until an
authenticated request has succeeded end to end**. `cdk synth` and `cdk diff` cannot catch a runtime
`AccessDeniedException`.

## Lambda timeout

The API Lambda sets `timeout: cdk.Duration.seconds(29)`.

The function originally had no explicit timeout, leaving Lambda's 3-second default. Real generation
calls take roughly 2.6–3.4 seconds, so the function was killed mid-response — and because the real
latency straddles the default, the failure was intermittent rather than deterministic.

29 seconds is chosen against a ceiling: API Gateway **HTTP API** has a hard, non-configurable
30-second integration timeout. A higher Lambda timeout would only convert a clean Lambda-side error
into a generic API Gateway 504.

## Cross-stack references

`ApiStack` opts into `ReferenceStrength.STRONG` on its first constructor line, switching every
cross-stack reference it consumes to `Fn::ImportValue` against real CloudFormation exports. The
rationale is summarised in the [Infrastructure README](../apps/infra/README.md#api-stack); the
failure it prevents is worth recording here because it is silent.

With CDK's default weak references (`Fn::GetStackOutput`), replacing a producer resource leaves the
consumer pointing at the old value **and `cdk diff` / `cdk deploy --force` report no changes**.
`Fn::GetStackOutput`'s own arguments — stack name and output name — never change even when the
value they resolve to does, and CloudFormation changeset computation only detects textual template
differences. The consumer template is byte-identical before and after, so there is nothing to act
on, while the resolved value has moved underneath. This defeats diff review, which the rest of this
project's deployment discipline depends on.

The first attempted fix — manually syncing the Lambda's environment variable with
`aws lambda update-function-configuration` — was **wrong** and was rejected in review. It masked
one symptom, created CloudFormation drift, and missed that the Lambda's IAM role carried the same
staleness on its `bedrock:Retrieve` grant, which surfaced later as a live `AccessDeniedException`.

STRONG references are safe here specifically because this project always deploys `ApiStack`
together with its dependency stacks in a single `cdk deploy` invocation. Exported values cannot be
deleted while an importer exists, so a split deployment model would need this revisited.

## CloudFormation failure modes

Six distinct issues arose during the vector-store migration. Each is stated as the rule it implies.

1. **A resource's `Type` cannot change under the same logical ID.** Reusing an existing construct
   ID for a differently-typed replacement fails with `Update of resource type is not permitted`.
   Give the replacement a new construct ID so CloudFormation performs delete-then-create.

2. **Replacement is create-before-delete, so names collide.** Knowledge Base names are unique per
   account, S3 Vectors index names per vector bucket, and data source names per Knowledge Base.
   Replacing any of them without changing the name collides with its own still-existing predecessor
   (`... already exists`, HTTP 409). This happened three separate times. Any future replacement must
   bump the resource name, not just the logical ID. The `-v2` / `-v3` suffixes on live resource
   names are artifacts of this, not meaningful versioning — nothing in the application references
   these names, only their IDs and ARNs.

3. **IAM propagation races resource creation.** Without explicit ordering, CloudFormation began
   creating the Knowledge Base before the role's policy update reached `UPDATE_COMPLETE`, producing
   a transient `AccessDeniedException`. Fix with `knowledgeBase.node.addDependency(role)` — a
   node-level dependency, which also pulls in the role's child `DefaultPolicy`. `CfnResource.addDependency`
   accepts only direct L1 resources and is not sufficient here. Confirm the `DependsOn` list in the
   synthesized template before deploying.

4. **A resource cannot clean up after itself once its permissions are revoked.** A single deploy
   both swapped the Knowledge Base role to the new backend's permissions and asked the old data
   source to delete its vectors from the old one, orphaning both the old data source and Knowledge
   Base (`DELETE_FAILED`, with a warning that they may still incur charges). Recovery is manual:
   `update-data-source --data-deletion-policy RETAIN`, then delete the data source and Knowledge
   Base directly. Every later replacement cycle cleaned up correctly once issue 3 was fixed.

5. **The filterable-metadata cap.** Covered above under chunking.

6. **Stale weak cross-stack references.** Covered above under cross-stack references.

Two related operational notes:

- CloudFormation will not update a stack sitting in `ROLLBACK_COMPLETE`. Delete it and wait for
  `stack-delete-complete` before redeploying.
- `aws sts get-caller-identity` is **not** a valid readiness check for `cdk deploy` on IAM Identity
  Center credentials. The CLI silently refreshes its own token while the Node SDK credential path
  fails with `Unable to resolve AWS account to use`. Re-run `aws sso login` when that appears.

## Open items

- **Cost Explorer before/after comparison has never been done.** The migration deployed 2026-07-16
  to eliminate a ~$174/month floor, and that saving remains unverified against actual spend. More
  than a billing cycle has now elapsed, so this is actionable and overdue. It also resolves the
  second open question below.
- **Whether the AOSS collection billed as Classic or NextGen was never determined.** NextGen
  collections have no minimum OCU and scale to zero after ten minutes idle, so the ~$174/month
  baseline the migration was justified against is itself unconfirmed.
- **Generation quality against this model family has not been validated.** Execution correctness is
  confirmed; reading tone and structure were never compared against a baseline.
- **Nova Lite pricing was never independently verified.**
- **The JSONL chunk-boundary artifact is accepted, not fixed.** Revisit if reading quality
  regresses.
- **Customer-managed KMS before production.** The S3 corpus bucket relies on default SSE-S3, which
  is acceptable for development and non-regulated data.
- **No service control policies exist on this account.** Recommended before this moves past
  development: deny public security groups, deny unencrypted storage creation, deny public RDS
  instances, require IMDSv2, deny root access key creation, and deny S3 public access grants.

## Superseded decisions

Recorded so that older documents and git history can be read correctly.

| Superseded | Replaced by | When |
| --- | --- | --- |
| `anthropic.claude-sonnet-4-5-20250929-v1:0`, then `anthropic.claude-3-5-sonnet-20241022-v2:0` | `amazon.nova-lite-v1:0` | 2026-07-15 |
| OpenSearch Serverless vector store, `l2` distance metric | S3 Vectors, `cosine` | 2026-07-16 |
| `RetrieveAndGenerate` in one call, five IAM actions | Explicit `Retrieve` then `Converse`, three IAM actions | 2026-07-18 |

Any document describing `RetrieveAndGenerate`, OpenSearch Serverless, or an Anthropic generation
model as current behavior predates one of these changes and should be read as history.
