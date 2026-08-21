# S3 Vectors Vector Store Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: DONE (2026-07-16), executed inline task-by-task per this plan.** Tasks 1–7 (config, stack
rewrite, tests, README, synth/diff review) went exactly as written. Tasks 8–9 (deploy, ingest,
verify) hit five real AWS/CloudFormation deploy gotchas not anticipated in this plan — logical-ID
type-change rejection, three separate name-collision-on-replacement issues, an IAM-policy race
during KB creation, an orphaned-resource cleanup, an S3-Vectors filterable-metadata size limit
requiring a chunking config change, and a stale weak-cross-stack-reference requiring a manual
Lambda environment sync. All are root-caused and fixed; the full narrative and final resource
identifiers are recorded in Phase 2 of
`docs/superpowers/plans/2026-07-15-bedrock-model-vector-store-plan.md` rather than duplicated here.
Only genuinely open item: comparing actual Cost Explorer spend before/after, which needs a billing
cycle to elapse.

**Goal:** Replace the `SimpleTarotBedrockRag-<env>` stack's OpenSearch Serverless vector store
with Amazon S3 Vectors, eliminating the AOSS fixed-cost floor (~$174/mo) in favor of pure
pay-per-use pricing, per Phase 2 of `docs/superpowers/plans/2026-07-15-bedrock-model-vector-store-plan.md`.

**Architecture:** `bedrock-rag-stack.ts` currently provisions an `aws-opensearchserverless`
collection + 2 security policies + 1 access policy + 1 vector index, then points the Bedrock
Knowledge Base's `storageConfiguration` at it (`type: OPENSEARCH_SERVERLESS`). This plan replaces
all five of those constructs with two `aws-s3vectors` L1 resources (`CfnVectorBucket` +
`CfnIndex`) and repoints `storageConfiguration` to `type: S3_VECTORS`. The Knowledge Base service
role's IAM policy swaps `aoss:APIAccessAll` for the five S3 Vectors data-plane actions scoped to
the new index ARN. No other stack, and no `apps/api` code, changes — the API only ever consumed
the Knowledge Base ID and inference profile ARN, never the vector store type.

**Tech Stack:** AWS CDK v2 (`aws-cdk-lib` 2.260.0, TypeScript), `aws-cdk-lib/aws-s3vectors` L1
constructs (`CfnVectorBucket`, `CfnIndex`), `aws-cdk-lib/aws-bedrock` (`CfnKnowledgeBase`
`S3VectorsConfigurationProperty`), Jest CDK assertions (`aws-cdk-lib/assertions`).

## Global Constraints

- Region stays `us-east-2` for every resource — no `us-east-1` dependency anywhere (established
  constraint from the parent plan).
- `amazon.titan-embed-text-v2:0` embedding model and its 1024 dimensions are unchanged.
- The corpus bucket, `CfnDataSource`, and `CfnApplicationInferenceProfile` are unchanged — this
  migration touches only the vector store block and the Knowledge Base's `storageConfiguration`.
- Distance metric for the new S3 Vectors index is `cosine`, not the AOSS index's `l2`/euclidean —
  AWS's own guidance (ElastiCache best practices doc, general Titan model guidance) recommends
  COSINE for Titan-family text embeddings specifically; this migration is the right moment to
  correct it rather than carry over a mismatched setting.
- `cdk diff` must be reviewed (and the diff shown to the user) before every `cdk deploy` against
  the real `dev` AWS account — this migration **replaces** the vector store, which deletes the
  existing AOSS collection and empties retrieval until the corpus is re-ingested against the new
  backend. Confirm before deploying.
- AWS CLI profile for all deploys: `AdministratorAccess-<aws-account-id>`, region `us-east-2`. Run
  `aws sso login --profile AdministratorAccess-<aws-account-id>` first if `aws sts get-caller-identity`
  fails.

---

### Task 1: Update `InfraConfig` for S3 Vectors naming

**Files:**
- Modify: `apps/infra/lib/config.ts`

**Interfaces:**
- Produces: `InfraConfig.bedrockVectorBucketName: string` (new field, consumed by Task 3).
- Removes: `InfraConfig.bedrockCollectionName` and `InfraConfig.aossIndexPrincipalArn` (both
  AOSS-only, no longer referenced by any stack after Task 3).

- [ ] **Step 1: Remove the two AOSS-only fields from the `InfraConfig` interface**

In `apps/infra/lib/config.ts`, delete these two lines from the `InfraConfig` interface (around
line 33 and line 40):

```ts
    bedrockCollectionName: string;
```
```ts
    aossIndexPrincipalArn?: string;
```

- [ ] **Step 2: Add the new S3 Vectors bucket name field**

In the same interface, add this line where `bedrockCollectionName` used to be (keep
`bedrockVectorIndexName` — it's reused unchanged by the new index):

```ts
    bedrockVectorBucketName: string;
```

- [ ] **Step 3: Update `getInfraConfig`'s return object**

Remove these two lines from the returned object:

```ts
        bedrockCollectionName: `st-${environmentName}-rag`,
```
```ts
        aossIndexPrincipalArn:
            optionalEnvValue(env, 'SIMPLE_TAROT_AOSS_INDEX_PRINCIPAL_ARN', '') ||
            undefined
```

Add in their place (any position in the returned object literal — keep it near
`bedrockVectorIndexName` for readability):

```ts
        bedrockVectorBucketName: `st-${environmentName}-vectors`,
```

Note: removing `aossIndexPrincipalArn` means the trailing comma on the line above it (previously
`bedrockGenerationModelId: ...,`) must remain a comma if `bedrockVectorBucketName` is the new last
field, or you'll need to fix a trailing-comma/missing-comma TypeScript error — just make sure the
object literal is valid after the edit.

- [ ] **Step 4: Type-check the infra workspace**

Run: `yarn workspace infra build-types`
Expected: no output, exit code 0. If it fails, the error will point at every remaining reference
to the two removed fields — fix each one before continuing (Task 3 and Task 4 remove the
remaining references in `bedrock-rag-stack.ts` and its test).

- [ ] **Step 5: Commit**

```bash
git add apps/infra/lib/config.ts
git commit -m "chore(infra): swap AOSS config fields for S3 Vectors bucket name"
```

---

### Task 2: Remove the now-unused AOSS env var from example files

**Files:**
- Modify: `apps/infra/.env.dev.example`
- Modify: `apps/infra/.env.prod.example`

- [ ] **Step 1: Remove the line from both example files**

Delete this line (present in both files, currently the last line):

```
SIMPLE_TAROT_AOSS_INDEX_PRINCIPAL_ARN=
```

- [ ] **Step 2: Verify no other file still requires it**

Run: `grep -rn "AOSS_INDEX_PRINCIPAL_ARN" apps/ docs/`
Expected: no matches (Task 4 removes the remaining test-fixture references before this check will
be fully clean — if you run this before Task 4, matches in `apps/infra/test/*.ts` are expected and
fine, they get cleaned up there).

- [ ] **Step 3: Commit**

```bash
git add apps/infra/.env.dev.example apps/infra/.env.prod.example
git commit -m "chore(infra): drop unused AOSS index principal env var from examples"
```

---

### Task 3: Replace the AOSS vector store with S3 Vectors in `bedrock-rag-stack.ts`

**Files:**
- Modify: `apps/infra/lib/bedrock-rag-stack.ts`

**Interfaces:**
- Consumes: `props.config.bedrockVectorBucketName` (from Task 1), `props.config.awsRegion`,
  `props.config.bedrockVectorIndexName`, `props.config.bedrockEmbeddingDimensions` (all
  pre-existing).
- Produces: `this.knowledgeBase` (`bedrock.CfnKnowledgeBase`, unchanged public field/type — Task 4
  in the parent plan's `api-stack.ts` already consumes `attrKnowledgeBaseId` /
  `attrKnowledgeBaseArn` from this and needs no changes).

- [ ] **Step 1: Replace the import block**

Current imports (top of file):

```ts
import * as bedrock from 'aws-cdk-lib/aws-bedrock';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as aoss from 'aws-cdk-lib/aws-opensearchserverless';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cdk from 'aws-cdk-lib/core';
import { Construct } from 'constructs';
import { InfraConfig } from './config';
```

Replace with:

```ts
import * as bedrock from 'aws-cdk-lib/aws-bedrock';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3vectors from 'aws-cdk-lib/aws-s3vectors';
import * as cdk from 'aws-cdk-lib/core';
import { Construct } from 'constructs';
import { InfraConfig } from './config';
```

- [ ] **Step 2: Delete the field-mapping constants**

Delete these three lines (no longer needed — `S3VectorsConfigurationProperty` has no field
mapping, unlike OpenSearch):

```ts
const VECTOR_FIELD = 'bedrock-vector';
const TEXT_FIELD = 'bedrock-text';
const METADATA_FIELD = 'bedrock-metadata';
```

- [ ] **Step 3: Replace the entire AOSS block with the S3 Vectors block**

Delete everything from `const collectionResource = ...` through the closing
`vectorIndex.addDependency(dataAccessPolicy);` line. **This range is not just the AOSS
collection/policies** — the `knowledgeBaseRole` creation, `corpusBucket.grantRead(knowledgeBaseRole)`,
and the `bedrock:InvokeModel` policy grant sit *in the middle* of this range too (the original
file interleaves them between the collection/security-policies block and the
`indexCreatorPrincipalArn`/data-access-policy/AOSS-index block). Delete all of it — the
replacement code below re-creates `knowledgeBaseRole` and its `grantRead`/`InvokeModel` grant
identically, just reordered to sit before the new vector store resources instead of after the
(now-deleted) collection. If you delete only the AOSS-named resources and leave the original
`knowledgeBaseRole` block in place, you'll get a duplicate-declaration TypeScript error when you
paste the replacement below.

Replace it with:

```ts
    const knowledgeBaseRole = new iam.Role(this, 'KnowledgeBaseRole', {
      assumedBy: new iam.ServicePrincipal('bedrock.amazonaws.com')
    });

    corpusBucket.grantRead(knowledgeBaseRole);
    knowledgeBaseRole.addToPolicy(new iam.PolicyStatement({
      actions: ['bedrock:InvokeModel'],
      resources: [
        `arn:aws:bedrock:${props.config.awsRegion}::foundation-model/${props.config.bedrockEmbeddingModelId}`
      ]
    }));

    const vectorBucket = new s3vectors.CfnVectorBucket(this, 'VectorBucket', {
      vectorBucketName: props.config.bedrockVectorBucketName
    });

    const vectorIndex = new s3vectors.CfnIndex(this, 'VectorStoreIndex', {
      vectorBucketArn: vectorBucket.attrVectorBucketArn,
      indexName: props.config.bedrockVectorIndexName,
      dataType: 'float32',
      dimension: props.config.bedrockEmbeddingDimensions,
      distanceMetric: 'cosine'
    });
    vectorIndex.addDependency(vectorBucket);

    knowledgeBaseRole.addToPolicy(new iam.PolicyStatement({
      actions: [
        's3vectors:PutVectors',
        's3vectors:GetVectors',
        's3vectors:DeleteVectors',
        's3vectors:QueryVectors',
        's3vectors:GetIndex'
      ],
      resources: [vectorIndex.attrIndexArn]
    }));
```

This preserves the `knowledgeBaseRole` variable name and creation order (role created before the
vector store, same as before) since `knowledgeBase` below still references
`knowledgeBaseRole.roleArn`. The `s3vectors:*` grant is the exact policy AWS documents for a
Bedrock KB service role using S3 Vectors (`kb-permissions.html#kb-permissions-s3vectors`) — five
actions, scoped to the index ARN, no bucket-level or `VectorBucketPolicy` resource policy needed
(unlike AOSS's mandatory data access policy, S3 Vectors authorizes purely through the KB role's
identity-based policy).

- [ ] **Step 4: Update the Knowledge Base's `storageConfiguration`**

Find this block (currently right after `knowledgeBaseConfiguration`):

```ts
      storageConfiguration: {
        type: 'OPENSEARCH_SERVERLESS',
        opensearchServerlessConfiguration: {
          collectionArn: collection.attrArn,
          vectorIndexName: props.config.bedrockVectorIndexName,
          fieldMapping: {
            vectorField: VECTOR_FIELD,
            textField: TEXT_FIELD,
            metadataField: METADATA_FIELD
          }
        }
      }
```

Replace with:

```ts
      storageConfiguration: {
        type: 'S3_VECTORS',
        s3VectorsConfiguration: {
          indexArn: vectorIndex.attrIndexArn
        }
      }
```

Leave the line right after unchanged — `knowledgeBase.addDependency(vectorIndex);` still refers to
the (now S3 Vectors) `vectorIndex` variable, so no edit needed there as long as you kept the
variable name `vectorIndex` in Step 3, which the code above does.

- [ ] **Step 5: Type-check the infra workspace**

Run: `yarn workspace infra build-types`
Expected: no output, exit code 0. Any TypeScript error here means a leftover reference to
`collection`, `encryptionPolicy`, `networkPolicy`, `dataAccessPolicy`, `collectionResource`,
`indexCreatorPrincipalArn`, `VECTOR_FIELD`, `TEXT_FIELD`, or `METADATA_FIELD` was missed — search
the file for that identifier and remove it.

- [ ] **Step 6: Commit**

```bash
git add apps/infra/lib/bedrock-rag-stack.ts
git commit -m "feat(infra): migrate Knowledge Base vector store from AOSS to S3 Vectors"
```

---

### Task 4: Update `bedrock-rag-stack.test.ts` for the new resources

**Files:**
- Modify: `apps/infra/test/bedrock-rag-stack.test.ts`

- [ ] **Step 1: Remove the now-unused AOSS env var from `baseEnv`**

Delete this line from the `baseEnv` object (around line 16-17):

```ts
  SIMPLE_TAROT_AOSS_INDEX_PRINCIPAL_ARN:
    'arn:aws:iam::123456789012:role/cdk-hnb659fds-cfn-exec-role-123456789012-us-east-2',
```

- [ ] **Step 2: Replace the AOSS collection/index test**

Replace this whole `it` block:

```ts
  it('creates an OpenSearch Serverless vector collection and index', () => {
    const template = synthesizeBedrockStack();

    template.hasResourceProperties('AWS::OpenSearchServerless::Collection', {
      Name: 'st-dev-rag',
      Type: 'VECTORSEARCH',
      StandbyReplicas: 'DISABLED',
    });

    template.hasResourceProperties('AWS::OpenSearchServerless::Index', {
      IndexName: 'tarot-readings',
      Settings: {
        Index: {
          Knn: true,
        },
      },
      Mappings: {
        Properties: {
          'bedrock-vector': Match.objectLike({
            Type: 'knn_vector',
            Dimension: 1024,
          }),
          'bedrock-text': {
            Type: 'text',
          },
          'bedrock-metadata': {
            Type: 'text',
          },
        },
      },
    });
  });
```

With:

```ts
  it('creates an S3 Vectors bucket and index', () => {
    const template = synthesizeBedrockStack();

    template.hasResourceProperties('AWS::S3Vectors::VectorBucket', {
      VectorBucketName: 'st-dev-vectors',
    });

    template.hasResourceProperties('AWS::S3Vectors::Index', {
      IndexName: 'tarot-readings',
      DataType: 'float32',
      Dimension: 1024,
      DistanceMetric: 'cosine',
    });
  });
```

- [ ] **Step 3: Replace the AOSS policies test**

Replace this whole `it` block:

```ts
  it('creates Bedrock access, network, and encryption policies for the vector store', () => {
    const template = synthesizeBedrockStack();

    template.resourceCountIs('AWS::OpenSearchServerless::SecurityPolicy', 2);
    template.hasResourceProperties('AWS::OpenSearchServerless::SecurityPolicy', {
      Name: 'st-dev-rag-enc',
      Type: 'encryption',
      Policy: Match.serializedJson(Match.objectLike({
        AWSOwnedKey: true,
      })),
    });
    template.hasResourceProperties('AWS::OpenSearchServerless::SecurityPolicy', {
      Name: 'st-dev-rag-net',
      Type: 'network',
      Policy: Match.serializedJson(Match.arrayWith([
        Match.objectLike({
          AllowFromPublic: true,
        }),
      ])),
    });
    template.hasResourceProperties('AWS::OpenSearchServerless::AccessPolicy', {
      Name: 'st-dev-rag-data',
      Type: 'data',
    });

    const accessPolicies = template.findResources('AWS::OpenSearchServerless::AccessPolicy');
    expect(JSON.stringify(accessPolicies)).toContain(
      'arn:aws:iam::123456789012:role/cdk-hnb659fds-cfn-exec-role-123456789012-us-east-2'
    );
  });
```

With:

```ts
  it('grants the Knowledge Base role S3 Vectors index permissions', () => {
    const template = synthesizeBedrockStack();
    const policies = JSON.stringify(template.findResources('AWS::IAM::Policy'));

    expect(policies).toContain('s3vectors:PutVectors');
    expect(policies).toContain('s3vectors:GetVectors');
    expect(policies).toContain('s3vectors:DeleteVectors');
    expect(policies).toContain('s3vectors:QueryVectors');
    expect(policies).toContain('s3vectors:GetIndex');
  });
```

- [ ] **Step 4: Update the Knowledge Base `storageConfiguration` assertion**

In the `it('creates the Bedrock Knowledge Base and S3 data source', ...)` test, replace:

```ts
      StorageConfiguration: {
        Type: 'OPENSEARCH_SERVERLESS',
        OpensearchServerlessConfiguration: {
          VectorIndexName: 'tarot-readings',
          FieldMapping: {
            VectorField: 'bedrock-vector',
            TextField: 'bedrock-text',
            MetadataField: 'bedrock-metadata',
          },
        },
      },
```

With:

```ts
      StorageConfiguration: {
        Type: 'S3_VECTORS',
        S3VectorsConfiguration: {
          IndexArn: Match.anyValue(),
        },
      },
```

- [ ] **Step 5: Run the bedrock-rag-stack tests**

Run: `yarn workspace infra test bedrock-rag-stack`
Expected: all tests in this file pass (6 tests: corpus bucket, S3 Vectors bucket/index, KB role
permissions, inference profile, Knowledge Base/data source, output emission).

- [ ] **Step 6: Commit**

```bash
git add apps/infra/test/bedrock-rag-stack.test.ts
git commit -m "test(infra): assert S3 Vectors resources instead of AOSS"
```

---

### Task 5: Clean up the leftover AOSS env var in the other two test fixtures

**Files:**
- Modify: `apps/infra/test/api-stack.test.ts`
- Modify: `apps/infra/test/simple-tarot-stage.test.ts`

These two files' `baseEnv` objects still set `SIMPLE_TAROT_AOSS_INDEX_PRINCIPAL_ARN` even though
`InfraConfig` no longer reads it (Task 1). It's harmless as an ignored env var, but leaving it
would be stale/misleading — remove it for both.

- [ ] **Step 1: Remove the line from `apps/infra/test/api-stack.test.ts`**

Delete:

```ts
  SIMPLE_TAROT_AOSS_INDEX_PRINCIPAL_ARN:
    'arn:aws:iam::123456789012:role/cdk-hnb659fds-cfn-exec-role-123456789012-us-east-2',
```

- [ ] **Step 2: Remove the equivalent line from `apps/infra/test/simple-tarot-stage.test.ts`**

Find and delete the matching `SIMPLE_TAROT_AOSS_INDEX_PRINCIPAL_ARN` line in that file's
`baseEnv` (or equivalent fixture object) — same value as above.

- [ ] **Step 3: Run the full infra test suite**

Run: `yarn workspace infra test`
Expected: `Test Suites: 6 passed, 6 total` (same count as before this migration — no tests were
added or removed net, only rewritten).

- [ ] **Step 4: Commit**

```bash
git add apps/infra/test/api-stack.test.ts apps/infra/test/simple-tarot-stage.test.ts
git commit -m "test(infra): remove stale AOSS env var from unrelated test fixtures"
```

---

### Task 6: Update `apps/infra/README.md` for the new vector store

**Files:**
- Modify: `apps/infra/README.md`

- [ ] **Step 1: Update the Bedrock RAG Stack resource list**

Replace (around line 111-124):

```markdown
The stack creates:

-   an S3 bucket for normalized corpus documents
-   an OpenSearch Serverless `VECTORSEARCH` collection and vector index
-   OpenSearch Serverless encryption, network, and data access policies
-   a Bedrock Knowledge Base using the configured embedding model
-   an S3 data source scoped to the configured corpus prefix
-   a regional Bedrock application inference profile for the configured
    generation model
-   CloudFormation outputs consumed by `apps/api`

The first MVP pass uses public OpenSearch Serverless network access so Bedrock
can manage ingestion without introducing VPC routing. Tighten this after the
API deployment topology is known.
```

With:

```markdown
The stack creates:

-   an S3 bucket for normalized corpus documents
-   an Amazon S3 Vectors vector bucket and vector index
-   a Bedrock Knowledge Base using the configured embedding model, backed by
    the S3 Vectors index
-   an S3 data source scoped to the configured corpus prefix
-   a regional Bedrock application inference profile for the configured
    generation model
-   CloudFormation outputs consumed by `apps/api`

S3 Vectors was chosen over OpenSearch Serverless for cost: OpenSearch
Serverless carries a fixed OCU-hour floor even in non-redundant mode
(~$174/mo), while S3 Vectors is pure pay-per-use with no fixed floor. The
tradeoff is retrieval latency — sub-second/cold, as low as 100ms warm for S3
Vectors versus OpenSearch Serverless's sub-millisecond — acceptable for this
app's single-request reading flow. See
`docs/superpowers/plans/2026-07-15-bedrock-model-vector-store-plan.md` and
`docs/superpowers/plans/2026-07-16-s3-vectors-vector-store-migration-plan.md`
for the full cost/latency analysis.
```

- [ ] **Step 2: Update the CDK execution role note**

Replace (around line 226-231):

```markdown
The stack grants OpenSearch Serverless index creation to the standard modern
CDK CloudFormation execution role:

```text
arn:aws:iam::<account-id>:role/cdk-hnb659fds-cfn-exec-role-<account-id>-<region>
```
```

With: delete this section entirely — S3 Vectors resources are created directly by CloudFormation
(no data-plane access policy step like AOSS required), so there's no equivalent execution-role
grant to document.

- [ ] **Step 3: Commit**

```bash
git add apps/infra/README.md
git commit -m "docs(infra): describe S3 Vectors vector store instead of AOSS"
```

---

### Task 7: Synth, diff, and review before touching AWS

**Files:** none (verification only)

- [ ] **Step 1: Run the full test suite one more time**

Run: `yarn test`
Expected: all workspaces with test suites pass, including `apps/infra`.

- [ ] **Step 2: Synthesize the dev stage**

Run: `yarn workspace infra cdk synth -c environment=dev 'SimpleTarotDev/SimpleTarotBedrockRag-dev'`
Expected: synth succeeds. Inspect the output for `AWS::S3Vectors::VectorBucket` and
`AWS::S3Vectors::Index` resources and confirm no `AWS::OpenSearchServerless::*` resources remain.

- [ ] **Step 3: Confirm AWS SSO session is valid**

Run: `aws sts get-caller-identity --profile AdministratorAccess-<aws-account-id>`
If this fails: run `aws sso login --profile AdministratorAccess-<aws-account-id>` and retry.

- [ ] **Step 4: Diff against the deployed stack**

Run:
```bash
export AWS_PROFILE=AdministratorAccess-<aws-account-id>
yarn workspace infra cdk diff -c environment=dev 'SimpleTarotDev/SimpleTarotBedrockRag-dev'
```

Expected: the diff shows removal of `AWS::OpenSearchServerless::Collection`,
`AWS::OpenSearchServerless::SecurityPolicy` (x2), `AWS::OpenSearchServerless::AccessPolicy`,
`AWS::OpenSearchServerless::Index`, and addition of `AWS::S3Vectors::VectorBucket` and
`AWS::S3Vectors::Index`, plus an IAM policy statement change on the Knowledge Base role
(`aoss:APIAccessAll` removed, five `s3vectors:*` actions added) and a `StorageConfiguration`
change on `AWS::Bedrock::KnowledgeBase`.

**Check specifically whether `AWS::Bedrock::KnowledgeBase` itself is shown as an in-place
modification (`[~]`) or a full replacement (`[-]`/`[+]`, or CDK's "requires replacement"
annotation).** `storageConfiguration` may or may not be a replacement-triggering property for this
resource type — this hasn't been verified against AWS's CloudFormation resource spec. If the KB
shows as replaced, its `BedrockKnowledgeBaseId` output will almost certainly change, which means
Task 8 Step 2's assumption (KB ID stays stable) is wrong, and `SimpleTarotApi-dev` will need a
follow-up deploy to pick up the new ID (`BEDROCK_KNOWLEDGE_BASE_ID` env var in
`apps/infra/lib/api-stack.ts` — same mechanism as the Phase 1 IAM fixes, a plain `cdk deploy` of
that stack, no code change needed since it already reads the value from
`props.knowledgeBase.attrKnowledgeBaseId`). Note whichever case this diff shows before continuing.

**Show this diff to the user and confirm before proceeding to Task 8** — this is a replacing
change to a live AWS resource holding the current (working) corpus index.

---

### Task 8: Deploy and re-ingest the corpus

**Files:** none (AWS deployment/data operations only)

- [ ] **Step 1: Deploy the Bedrock RAG stack**

Run:
```bash
export AWS_PROFILE=AdministratorAccess-<aws-account-id>
yarn workspace infra cdk deploy -c environment=dev 'SimpleTarotDev/SimpleTarotBedrockRag-dev' --require-approval never
```
Expected: `UPDATE_COMPLETE` (or the old AOSS resources show `DELETE_COMPLETE` alongside new
`CREATE_COMPLETE` S3 Vectors resources). Note the actual deploy time in your report to the user —
AOSS collections are documented to take several minutes to provision; whether S3 Vectors resources
are faster hasn't been independently verified in this session, so just record what you observe
rather than assuming it matches any expectation.

- [ ] **Step 2: Get the fresh stack outputs**

Run:
```bash
aws cloudformation describe-stacks --region us-east-2 --stack-name SimpleTarotBedrockRag-dev \
  --query 'Stacks[0].Outputs' --output json
```
Compare `BedrockKnowledgeBaseId` and `BedrockDataSourceId` against their pre-deploy values (from
Task 7 Step 3 or the plan doc's Phase 1 record). If Task 7 Step 4's diff showed the Knowledge Base
as an in-place modification, these should be unchanged and `apps/tarot/.env.local` /
`apps/api/.env` need no updates. If the diff showed a replacement (or if the IDs above differ from
their pre-deploy values regardless of what the diff predicted), redeploy `SimpleTarotApi-dev` so
its Lambda environment picks up the new `BEDROCK_KNOWLEDGE_BASE_ID`:
```bash
yarn workspace infra cdk deploy -c environment=dev 'SimpleTarotDev/SimpleTarotApi-dev' --require-approval never
```

- [ ] **Step 3: Re-upload an approved corpus artifact**

This historical normalization and upload step was superseded by the private corpus boundary. The
public repository no longer creates corpus artifacts. Start with an artifact approved through the
private workflow and follow
[`docs/bedrock_corpus_operations.md`](../../bedrock_corpus_operations.md) using the current
`BedrockCorpusBucketName`, Knowledge Base, and data-source outputs. Do not use the removed public
normalization command, generated path, or historical hardcoded bucket name.

- [ ] **Step 4: Start and wait for the ingestion job**

Run:
```bash
aws bedrock-agent start-ingestion-job --region us-east-2 \
  --knowledge-base-id <BedrockKnowledgeBaseId> --data-source-id <BedrockDataSourceId> \
  --output json
```
Note the returned `ingestionJobId`, then poll:
```bash
aws bedrock-agent get-ingestion-job --region us-east-2 \
  --knowledge-base-id <BedrockKnowledgeBaseId> --data-source-id <BedrockDataSourceId> \
  --ingestion-job-id <ingestionJobId> --query 'ingestionJob.status' --output text
```
Expected: `COMPLETE` within roughly 20-30 seconds (matches the AOSS ingestion time observed in
Phase 1 — S3 Vectors ingestion throughput should be comparable or better for this small corpus).
If `FAILED`, check `numberOfDocumentsFailed` in the full job output and the KB role's
`s3vectors:*` permissions from Task 3 Step 3.

---

### Task 9: Verify retrieval works against the new vector store

**Files:** none (verification only)

- [ ] **Step 1: Run a direct retrieve-and-generate call**

Run:
```bash
aws bedrock-agent-runtime retrieve-and-generate --region us-east-2 \
  --input '{"text":"What does the Fool card mean upright?"}' \
  --retrieve-and-generate-configuration '{
    "type": "KNOWLEDGE_BASE",
    "knowledgeBaseConfiguration": {
      "knowledgeBaseId": "<BedrockKnowledgeBaseId>",
      "modelArn": "<BedrockInferenceProfileArn>"
    }
  }'
```
Expected: a generated response with a non-empty `citations` array referencing the Fool card
content. If `citations` is empty or the retrieval text looks irrelevant, ingestion likely didn't
complete — recheck Task 8 Step 4.

- [ ] **Step 2: Confirm via the mobile app (optional but recommended)**

If Task 8 Step 2 found the KB ID unchanged (and, if it had changed, `SimpleTarotApi-dev` was
already redeployed with the new value), the existing signed-in mobile session should work as-is.
Request a reading and confirm it returns grounded content with citations, same as the Phase 1
verification.

- [ ] **Step 3: Report ingestion stats to the user**

State the number of documents scanned/indexed/failed from Task 8 Step 4's final job output, and
the retrieval verification result from Step 1 above.

---

### Task 10: Update the parent plan doc with the outcome

**Files:**
- Modify: `docs/superpowers/plans/2026-07-15-bedrock-model-vector-store-plan.md`

- [ ] **Step 1: Mark Phase 2 done in the Next Steps section**

Update the "Phase 2 — vector store cost mitigation (follow-up)" section's three numbered items to
reflect what actually happened (mirror the style already used for Phase 1's completed items —
strikethrough or "Done (date)" prefixes, plus a note on any deviation from the original 3-line
sketch, e.g. the `cosine` vs `l2` distance metric correction, or any deploy behavior that differed
from what Task 8 predicted).

- [ ] **Step 2: Add a note on Cost Explorer comparison as a manual follow-up**

The plan's step 3 ("Compare actual Cost Explorer spend before/after over a billing cycle") cannot
be completed synchronously — it requires a billing cycle to elapse. Add a note stating this is
still outstanding and needs to be checked back on later (state the date this migration deployed,
so whoever checks Cost Explorer later knows which date range to compare against).

- [ ] **Step 3: Commit**

```bash
git add docs/superpowers/plans/2026-07-15-bedrock-model-vector-store-plan.md
git commit -m "docs: record S3 Vectors migration outcome in Phase 2 plan"
```
