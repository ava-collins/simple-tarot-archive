# US East (Ohio) Bedrock End-to-End Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deploy the Simple Tarot dev environment in `us-east-2` and verify the real mobile app flow from Cognito sign-up through a grounded, persisted Bedrock reading.

**Architecture:** CDK creates a single-region Bedrock application inference profile backed by an on-demand foundation model in `us-east-2`, then passes that profile and the Knowledge Base into the API stack. Lambda keeps using `BedrockAgentRuntimeClient` with `RetrieveAndGenerate`; the existing corpus pipeline populates the Knowledge Base before the mobile smoke test.
>
> **Update (2026-07-15, post-implementation):** Claude Sonnet 4.5 was the original target model throughout this plan. Deployment failed: `CreateStack` for a single-Region application inference profile sourced from it returns `The provided foundation model does not support On Demand inference`. Confirmed against the live catalog (`aws bedrock list-foundation-models`, ground truth over the Quotas console, which shows stale on-demand entries) that no Anthropic model currently supports on-demand inference in `us-east-2` — only cross-Region inference profiles. `amazon.nova-lite-v1:0` is the model actually deployed. Anywhere below that references `anthropic.claude-sonnet-4-5-20250929-v1:0` reflects the original (infeasible) plan, not the deployed system.

**Tech Stack:** TypeScript, AWS CDK 2.260, CloudFormation, AWS SDK v3, Bedrock Agent Runtime, Bedrock Knowledge Bases, OpenSearch Serverless, Lambda Node.js 22, API Gateway HTTP API, Cognito, DynamoDB, Expo 57, Jest, and Vitest.

## Global Constraints

- Deploy dev only; production deployment is out of scope.
- All active configuration, endpoints, resources, and model ARNs use `us-east-2`.
- Generation stays in `us-east-2`; do not use global or geographic cross-Region profiles.
- Keep `amazon.titan-embed-text-v2:0` with 1,024 embedding dimensions.
- Source the application profile from `anthropic.claude-sonnet-4-5-20250929-v1:0` in `us-east-2`.
- Keep `BedrockAgentRuntimeClient` and `RetrieveAndGenerateCommand`.
- Deployed Lambda uses Bedrock mode only, with no local fallback.
- Grant only `bedrock:RetrieveAndGenerate`; AWS requires `Resource: "*"` for this action.
- Never log complete prompts, credentials, Cognito tokens, verification codes, or passwords.
- Use the real mobile app sign-up, confirmation, and sign-in flow for the final test.
- Preserve the existing OpenSearch Serverless networking design.

## File Responsibilities

- `apps/api/src/readings/*` carries truthful local/Bedrock generation metadata.
- `apps/api/src/bedrock/bedrock-client.ts` remains the Knowledge Base runtime adapter.
- `apps/infra/lib/config.ts` defines regional model/profile configuration.
- `apps/infra/lib/bedrock-rag-stack.ts` owns the single-region profile and Knowledge Base.
- `apps/infra/lib/api-stack.ts` injects Bedrock identifiers and runtime permission.
- `apps/infra/lib/simple-tarot-stage.ts` owns cross-stack wiring.
- Infrastructure tests assert the CloudFormation and Region contract.
- Environment examples and Bedrock docs describe the deployed `us-east-2` workflow.

---

### Task 1: Make generation metadata truthful

**Files:**
- Modify: `apps/api/src/readings/contracts.ts:41-45`
- Modify: `apps/api/src/readings/local-generated-reading.ts:39-55`
- Modify: `apps/api/src/bedrock/bedrock-client.ts:100-104`
- Modify: `apps/api/src/readings/response-mapper.ts:9-39`
- Modify: `apps/api/src/routes/readings.ts:25-30,87-90,111-180,225-239`
- Test: `apps/api/src/readings/response-mapper.test.ts`
- Test: `apps/api/src/bedrock/bedrock-client.test.ts`
- Test: `apps/api/src/readings/local-generated-reading.test.ts`
- Test: `apps/api/src/routes/readings.test.ts`
- Test: `apps/api/src/readings/persistence/*.test.ts`

**Interfaces:**
- Consumes: existing `ReadingResponse.metadata.mode` and `BedrockRuntimeConfig.mode`.
- Produces: required `GeneratedReading.mode`; response mode and ID prefix derived from the generator; explicit failed-attempt mode.

- [ ] **Step 1: Write a failing Bedrock response test**

Add to `response-mapper.test.ts`:

```ts
it('labels Bedrock responses and IDs from the generated mode', () => {
    const response = mapGeneratedReadingResponse(
        {
            items: [{
                cardIndex: 0,
                cardName: 'The Star',
                position: 'guidance',
                reversed: false
            }],
            spread: 'single_card'
        },
        {
            citations: [],
            mode: 'bedrock',
            modelId: 'arn:aws:bedrock:us-east-2:123456789012:application-inference-profile/profile-id',
            text: 'Trust the wider pattern.\nguidance: The Star restores perspective.'
        }
    );

    expect(response.readingId).toBe('bedrock-single_card-0');
    expect(response.metadata.mode).toBe('bedrock');
});
```

- [ ] **Step 2: Verify RED**

Run:

```sh
yarn workspace api test src/readings/response-mapper.test.ts
```

Expected: FAIL because `GeneratedReading` lacks `mode` and the mapper hardcodes local metadata.

- [ ] **Step 3: Write failing generator and failure-metadata tests**

Require `mode: 'bedrock'` in `bedrock-client.test.ts`, `mode: 'local'` in local-generator tests, and add this route test:

```ts
it('records Bedrock mode for failed Bedrock generation', async () => {
    const store = createStore();
    const handler = createPostReadingHandler({
        generateReading: vi.fn().mockRejectedValue(
            Object.assign(new Error('Bedrock throttled'), {
                name: 'ThrottlingException',
                $metadata: { httpStatusCode: 429 }
            })
        ),
        generationMode: 'bedrock',
        now: vi.fn().mockReturnValue(new Date('2026-07-15T18:00:00.000Z')),
        readingHistoryStore: store
    });

    await handler(createRequest(), createResponse() as never, vi.fn());

    expect(store.saveFailedReadingAttempt).toHaveBeenCalledWith(
        expect.objectContaining({
            generationMetadata: { itemCount: 1, mode: 'bedrock' }
        })
    );
});
```

- [ ] **Step 4: Verify the new tests fail for the intended reasons**

```sh
yarn workspace api test src/bedrock/bedrock-client.test.ts src/readings/local-generated-reading.test.ts src/routes/readings.test.ts
```

Expected: FAIL because generators lack `mode` and `generationMode` is not a handler option.

- [ ] **Step 5: Implement mode propagation**

Change `GeneratedReading` to:

```ts
export type GeneratedReading = {
    text: string;
    citations: ReadingCitation[];
    mode: 'local' | 'bedrock';
    modelId?: string;
};
```

Add `mode: 'local'` to both local result objects. Return this from Bedrock:

```ts
return {
    citations,
    mode: 'bedrock',
    modelId: config.modelArn,
    text
};
```

Update the mapper:

```ts
const readingIdFor = (
    request: ReadingRequest,
    mode: GeneratedReading['mode']
): string =>
    `${mode}-${request.spread}-${request.items.map(item => item.cardIndex).join('-')}`;

// returned fields
readingId: readingIdFor(request, generated.mode),
mode: generated.mode,
```

Extend `ReadingsRouterOptions` with:

```ts
generationMode?: GeneratedReading['mode'];
```

Make `generationMetadataFor(request, mode)` accept that mode, default the handler option to `local`, and set `generationMode: config.bedrock.mode` in `defaultOptions()`.

- [ ] **Step 6: Update all GeneratedReading fixtures explicitly**

Use `mode: 'local'` for local fixtures and `mode: 'bedrock'` for Bedrock fixtures. Find omissions with:

```sh
rg -n "GeneratedReading|generatedReading|modelId:" apps/api/src --glob '*.test.ts'
```

- [ ] **Step 7: Verify GREEN and commit**

```sh
yarn workspace api test
yarn workspace api build-types
git add apps/api/src
git commit -m "fix(api): preserve Bedrock generation mode"
```

Expected: all API tests and TypeScript checks pass before the commit.

---

### Task 2: Create a single-region application inference profile

**Files:**
- Modify: `apps/infra/lib/config.ts:15-40,135-180`
- Modify: `apps/infra/lib/bedrock-rag-stack.ts:17-19,226-243`
- Test: `apps/infra/test/config.test.ts`
- Test: `apps/infra/test/bedrock-rag-stack.test.ts`

**Interfaces:**
- Consumes: `InfraConfig.awsRegion` and `bedrockGenerationModelId`.
- Produces: `bedrockGenerationInferenceProfileName`, `BedrockRagStack.generationInferenceProfile`, and `BedrockInferenceProfileArn`.

- [ ] **Step 1: Write the failing CDK assertion**

Set the test Region to `us-east-2`, then add:

```ts
it('creates a single-region Claude Sonnet application inference profile', () => {
    const template = synthesizeBedrockStack();

    template.hasResourceProperties('AWS::Bedrock::ApplicationInferenceProfile', {
        InferenceProfileName: 'simple-tarot-dev-generation',
        ModelSource: {
            CopyFrom:
                'arn:aws:bedrock:us-east-2::foundation-model/' +
                'anthropic.claude-sonnet-4-5-20250929-v1:0'
        }
    });
    template.hasOutput('BedrockInferenceProfileArn', {});
});
```

- [ ] **Step 2: Verify RED**

```sh
yarn workspace infra test --runInBand test/bedrock-rag-stack.test.ts
```

Expected: FAIL because the resource and output do not exist.

- [ ] **Step 3: Add regional profile configuration**

Add to `InfraConfig`:

```ts
bedrockGenerationInferenceProfileName: string;
```

Return:

```ts
bedrockGenerationInferenceProfileName: `simple-tarot-${environmentName}-generation`,
```

Change the generation model default to:

```ts
'anthropic.claude-sonnet-4-5-20250929-v1:0'
```

Add config assertions for both exact values.

- [ ] **Step 4: Implement the profile resource and output**

Add the public property:

```ts
public readonly generationInferenceProfile: bedrock.CfnApplicationInferenceProfile;
```

Create and assign it:

```ts
const generationInferenceProfile = new bedrock.CfnApplicationInferenceProfile(
    this,
    'GenerationInferenceProfile',
    {
        description: 'Simple Tarot single-region reading generation profile',
        inferenceProfileName: props.config.bedrockGenerationInferenceProfileName,
        modelSource: {
            copyFrom:
                `arn:aws:bedrock:${props.config.awsRegion}::foundation-model/` +
                props.config.bedrockGenerationModelId
        }
    }
);
this.generationInferenceProfile = generationInferenceProfile;
```

Output:

```ts
new cdk.CfnOutput(this, 'BedrockInferenceProfileArn', {
    value: generationInferenceProfile.attrInferenceProfileArn
});
```

Keep `BedrockGenerationModelId`, now containing the regional foundation-model ID.

- [ ] **Step 5: Verify GREEN and commit**

```sh
yarn workspace infra test --runInBand test/config.test.ts test/bedrock-rag-stack.test.ts
yarn workspace infra build-types
git add apps/infra/lib/config.ts apps/infra/lib/bedrock-rag-stack.ts apps/infra/test/config.test.ts apps/infra/test/bedrock-rag-stack.test.ts
git commit -m "feat(infra): add regional Bedrock inference profile"
```

Expected: config, profile, output, and type checks pass.

---

### Task 3: Wire deployed Lambda to Bedrock RAG

**Files:**
- Modify: `apps/infra/lib/api-stack.ts:1-43`
- Modify: `apps/infra/lib/simple-tarot-stage.ts:35-48`
- Test: `apps/infra/test/api-stack.test.ts`
- Test: `apps/infra/test/simple-tarot-stage.test.ts`

**Interfaces:**
- Consumes: `BedrockRagStack.knowledgeBase` and `generationInferenceProfile`.
- Produces: Lambda Bedrock environment values and `bedrock:RetrieveAndGenerate` permission.

- [ ] **Step 1: Write failing API stack assertions**

Update the test helper to synthesize `BedrockRagStack` and pass its resources to `ApiStack`. Replace local-mode assertions with:

```ts
it('configures Lambda for regional Bedrock RAG', () => {
    const template = synthesizeApiStack();

    template.hasResourceProperties('AWS::Lambda::Function', {
        Environment: {
            Variables: Match.objectLike({
                BEDROCK_RUNTIME_MODE: 'bedrock',
                BEDROCK_REGION: 'us-east-2',
                BEDROCK_KNOWLEDGE_BASE_ID: Match.anyValue(),
                BEDROCK_INFERENCE_PROFILE_ARN: Match.anyValue()
            })
        }
    });
});

it('grants only the Bedrock Agent Runtime generation action', () => {
    const policies = JSON.stringify(
        synthesizeApiStack().findResources('AWS::IAM::Policy')
    );

    expect(policies).toContain('bedrock:RetrieveAndGenerate');
    expect(policies).not.toContain('bedrock:InvokeModel');
    expect(policies).not.toContain('bedrock:*');
});
```

- [ ] **Step 2: Write the failing stage wiring assertion**

Replace the local-only stage test with:

```ts
it('wires Bedrock stack outputs into the API Lambda', () => {
    const template = Template.fromStack(synthesize('dev').stage.apiStack);
    const fn = Object.values(template.findResources('AWS::Lambda::Function'))[0];
    const variables = fn.Properties.Environment.Variables;

    expect(variables.BEDROCK_RUNTIME_MODE).toBe('bedrock');
    expect(variables.BEDROCK_REGION).toBe('us-east-2');
    expect(JSON.stringify(variables.BEDROCK_KNOWLEDGE_BASE_ID)).toContain(
        'SimpleTarotBedrockRag-dev'
    );
    expect(JSON.stringify(variables.BEDROCK_INFERENCE_PROFILE_ARN)).toContain(
        'SimpleTarotBedrockRag-dev'
    );
});
```

- [ ] **Step 3: Verify RED**

```sh
yarn workspace infra test --runInBand test/api-stack.test.ts test/simple-tarot-stage.test.ts
```

Expected: FAIL because `ApiStackProps` lacks Bedrock resources and Lambda remains local.

- [ ] **Step 4: Implement the API stack contract**

Import Bedrock and IAM:

```ts
import * as bedrock from 'aws-cdk-lib/aws-bedrock';
import * as iam from 'aws-cdk-lib/aws-iam';
```

Extend `ApiStackProps`:

```ts
generationInferenceProfile: bedrock.CfnApplicationInferenceProfile;
knowledgeBase: bedrock.CfnKnowledgeBase;
```

Set Lambda environment values:

```ts
BEDROCK_INFERENCE_PROFILE_ARN:
    props.generationInferenceProfile.attrInferenceProfileArn,
BEDROCK_KNOWLEDGE_BASE_ID: props.knowledgeBase.attrKnowledgeBaseId,
BEDROCK_REGION: props.config.awsRegion,
BEDROCK_RUNTIME_MODE: 'bedrock',
```

Add permission:

```ts
apiFunction.addToRolePolicy(new iam.PolicyStatement({
    actions: ['bedrock:RetrieveAndGenerate'],
    resources: ['*']
}));
```

- [ ] **Step 5: Wire the resources through the stage**

Add to the `ApiStack` props in `simple-tarot-stage.ts`:

```ts
generationInferenceProfile: this.bedrockStack.generationInferenceProfile,
knowledgeBase: this.bedrockStack.knowledgeBase,
```

Update direct `ApiStack` test constructions with the same resources from their Bedrock fixture.

- [ ] **Step 6: Verify GREEN and commit**

```sh
yarn workspace infra test --runInBand test/api-stack.test.ts test/simple-tarot-stage.test.ts
yarn workspace infra build-types
git add apps/infra/lib/api-stack.ts apps/infra/lib/simple-tarot-stage.ts apps/infra/test/api-stack.test.ts apps/infra/test/simple-tarot-stage.test.ts
git commit -m "feat(infra): enable deployed Bedrock RAG runtime"
```

Expected: tests prove cross-stack imports, Bedrock-mode environment, and narrow runtime action.

---

### Task 4: Normalize Region configuration and documentation

**Files:**
- Modify: `apps/infra/.env.dev.example`
- Modify: `apps/infra/.env.prod.example`
- Modify: `apps/api/.env.example`
- Modify (ignored): `apps/infra/.env.dev`
- Modify (ignored): `apps/infra/.env.access`
- Modify (ignored): `apps/api/.env`
- Modify: `apps/infra/test/cognito-stack.test.ts`
- Modify: `apps/infra/test/user-data-stack.test.ts`
- Modify: `apps/infra/README.md`
- Modify: `apps/api/README.md`
- Modify: `docs/bedrock_rag_api_integration.md`
- Modify: `docs/bedrock_corpus_operations.md`

**Interfaces:**
- Consumes: outputs from Tasks 2-3.
- Produces: consistent `us-east-2` active inputs and documentation with no global profile.

- [ ] **Step 1: Update committed environment examples**

Use these infra values:

```dotenv
SIMPLE_TAROT_AWS_REGION=us-east-2
SIMPLE_TAROT_BEDROCK_GENERATION_MODEL_ID=anthropic.claude-sonnet-4-5-20250929-v1:0
```

Use this API example:

```dotenv
BEDROCK_RUNTIME_MODE=bedrock
BEDROCK_REGION=us-east-2
BEDROCK_KNOWLEDGE_BASE_ID=
BEDROCK_MODEL_ID=
BEDROCK_MODEL_ARN=
BEDROCK_INFERENCE_PROFILE_ID=
BEDROCK_INFERENCE_PROFILE_ARN=
BEDROCK_MAX_ATTEMPTS=5
BEDROCK_RETRIEVAL_RESULTS=5
```

- [ ] **Step 2: Update ignored active configuration without printing it**

Use `apply_patch` to change only these keys and preserve all other values:

```dotenv
# apps/infra/.env.dev
SIMPLE_TAROT_AWS_REGION=us-east-2
SIMPLE_TAROT_BEDROCK_GENERATION_MODEL_ID=anthropic.claude-sonnet-4-5-20250929-v1:0

# apps/infra/.env.access
SIMPLE_TAROT_AWS_REGION=us-east-2

# apps/api/.env
BEDROCK_RUNTIME_MODE=bedrock
BEDROCK_REGION=us-east-2
BEDROCK_INFERENCE_PROFILE_ID=
BEDROCK_INFERENCE_PROFILE_ARN=
```

Do not stage the ignored files. Populate the local API Knowledge Base ID and profile ARN only after deployment.

- [ ] **Step 3: Update infrastructure Region fixtures**

Set every `expectedRegion`/`region` and corresponding CDK execution-role ARN in `apps/infra/test` to `us-east-2`.

```sh
rg -n "us-east-1" apps/infra/test
```

Expected: no matches. Fictional malformed-token fixtures outside infrastructure tests may remain unchanged.

- [ ] **Step 4: Update durable documentation**

Apply these replacements in context:

- deployed API `local` mode → `bedrock` mode;
- runtime `us-east-1` → `us-east-2`;
- `BedrockGenerationModelId` → `BedrockInferenceProfileArn` for runtime handoff;
- `BEDROCK_INFERENCE_PROFILE_ID` → `BEDROCK_INFERENCE_PROFILE_ARN` for deployed/local output mapping;
- global profile guidance → single-region application-profile guidance;
- dev API example host → `execute-api.us-east-2.amazonaws.com`.

Keep local mode documented only for offline development.

- [ ] **Step 5: Validate and commit tracked files**

```sh
rg -n "us-east-1|global\.anthropic|BedrockGenerationModelId.*BEDROCK_INFERENCE_PROFILE_ID" apps/infra apps/api/README.md docs/bedrock_rag_api_integration.md docs/bedrock_corpus_operations.md --glob '!*.test.ts' --glob '!cdk.out/**'
git diff --check
git add apps/infra/.env.dev.example apps/infra/.env.prod.example apps/api/.env.example apps/infra/test apps/infra/README.md apps/api/README.md docs/bedrock_rag_api_integration.md docs/bedrock_corpus_operations.md
git commit -m "docs(infra): target Bedrock deployment in us-east-2"
```

Expected: no active example uses `us-east-1` or the global profile; ignored real env files are not staged.

---

### Task 5: Run full local and synthesized verification

**Files:**
- Verify: all tracked files changed in Tasks 1-4
- Generate (ignored): `apps/infra/cdk.out/**`

**Interfaces:**
- Consumes: complete application and CDK implementation.
- Produces: test, type-check, lint, and synthesized-template evidence before AWS mutation.

- [ ] **Step 1: Run all relevant tests**

```sh
yarn workspace api test
yarn workspace infra test --runInBand
yarn workspace tarot test
```

Expected: all suites pass.

- [ ] **Step 2: Run type checks and lint**

```sh
yarn workspace api build-types
yarn workspace infra build-types
yarn workspace tarot build-types
yarn lint
```

Expected: every command exits successfully without new warnings.

- [ ] **Step 3: Synthesize the complete dev stage**

```sh
env AWS_PROFILE=AdministratorAccess-<aws-account-id> yarn workspace infra cdk synth -c environment=dev 'SimpleTarotDev/*'
```

Expected: synthesis writes four dev stack templates.

- [ ] **Step 4: Audit synthesized templates**

```sh
rg -n "us-east-1|global\.anthropic" apps/infra/cdk.out
rg -n "us-east-2|AWS::Bedrock::ApplicationInferenceProfile|bedrock:RetrieveAndGenerate|BEDROCK_RUNTIME_MODE|BEDROCK_INFERENCE_PROFILE_ARN|BEDROCK_KNOWLEDGE_BASE_ID" apps/infra/cdk.out
```

Expected: the first command has no active matches. The second shows the profile, Bedrock-mode Lambda, imports, and permission.

- [ ] **Step 5: Review repository state**

```sh
git diff --check
git status --short
git log -5 --oneline
```

Expected: no uncommitted tracked implementation changes and four focused implementation commits after the design commit.

---

### Task 6: Bootstrap, deploy, upload, and ingest

**Files:**
- Read: `apps/infra/.env.dev`
- Generate: `apps/api/corpus/generated/tarot-corpus.jsonl`
- AWS: `CDKToolkit`, `SimpleTarotCognito-dev`, `SimpleTarotUserData-dev`, `SimpleTarotBedrockRag-dev`, `SimpleTarotApi-dev`

**Interfaces:**
- Consumes: verified CDK stage and IAM Identity Center profile `AdministratorAccess-<aws-account-id>`.
- Produces: deployed `us-east-2` infrastructure and a completed Knowledge Base ingestion.

- [ ] **Step 1: Verify account and models**

```sh
aws sts get-caller-identity --profile AdministratorAccess-<aws-account-id> --output json
aws bedrock list-foundation-models --region us-east-2 --profile AdministratorAccess-<aws-account-id> --query "modelSummaries[?modelId=='amazon.titan-embed-text-v2:0' || modelId=='anthropic.claude-sonnet-4-5-20250929-v1:0'].[modelId,inferenceTypesSupported,modelLifecycle.status]" --output table
```

Expected: account `<aws-account-id>`; both models `ACTIVE`; Titan `ON_DEMAND`; Claude `INFERENCE_PROFILE`.

- [ ] **Step 2: Check or create CDK bootstrap**

```sh
aws cloudformation describe-stacks --stack-name CDKToolkit --region us-east-2 --profile AdministratorAccess-<aws-account-id> --query 'Stacks[0].StackStatus' --output text
```

If absent:

```sh
env AWS_PROFILE=AdministratorAccess-<aws-account-id> yarn workspace infra cdk bootstrap aws://<aws-account-id>/us-east-2
```

Expected: `CDKToolkit` reaches `CREATE_COMPLETE` or `UPDATE_COMPLETE`.

- [ ] **Step 3: Review and deploy the dev stage**

```sh
env AWS_PROFILE=AdministratorAccess-<aws-account-id> yarn workspace infra cdk diff --method=template -c environment=dev 'SimpleTarotDev/*'
env AWS_PROFILE=AdministratorAccess-<aws-account-id> yarn workspace infra cdk deploy -c environment=dev 'SimpleTarotDev/*' --require-approval never
```

Expected: four new stacks in `us-east-2`, then `CREATE_COMPLETE`. On failure, inspect the first failed CloudFormation event before changing or retrying anything.

- [ ] **Step 4: Verify the deployed profile is single-region**

```sh
aws cloudformation describe-stacks --stack-name SimpleTarotBedrockRag-dev --region us-east-2 --profile AdministratorAccess-<aws-account-id> --query 'Stacks[0].Outputs' --output table
aws bedrock list-inference-profiles --region us-east-2 --profile AdministratorAccess-<aws-account-id> --type-equals APPLICATION --query "inferenceProfileSummaries[?inferenceProfileName=='simple-tarot-dev-generation'].[inferenceProfileArn,status,models[].modelArn]" --output json
```

Expected: profile `ACTIVE`; its only model ARN is Claude Sonnet 4.5 in `us-east-2`.

- [ ] **Step 5: Hand off an approved corpus artifact**

This historical normalization and upload step was superseded by the private corpus boundary. The
public repository no longer creates corpus artifacts. Start with an artifact approved through the
private workflow and follow
[`docs/bedrock_corpus_operations.md`](../../bedrock_corpus_operations.md) for current upload and
ingestion verification. Do not use the removed public normalization command or generated path.

- [ ] **Step 6: Start and poll ingestion**

```sh
KNOWLEDGE_BASE_ID=$(aws cloudformation describe-stacks --stack-name SimpleTarotBedrockRag-dev --region us-east-2 --profile AdministratorAccess-<aws-account-id> --query "Stacks[0].Outputs[?OutputKey=='BedrockKnowledgeBaseId'].OutputValue | [0]" --output text)
DATA_SOURCE_ID=$(aws cloudformation describe-stacks --stack-name SimpleTarotBedrockRag-dev --region us-east-2 --profile AdministratorAccess-<aws-account-id> --query "Stacks[0].Outputs[?OutputKey=='BedrockDataSourceId'].OutputValue | [0]" --output text)
aws bedrock-agent start-ingestion-job --knowledge-base-id "${KNOWLEDGE_BASE_ID}" --data-source-id "${DATA_SOURCE_ID}" --region us-east-2 --profile AdministratorAccess-<aws-account-id> --output json
```

Set `INGESTION_JOB_ID` to the exact returned `ingestionJob.ingestionJobId`, then poll:

```sh
aws bedrock-agent get-ingestion-job --knowledge-base-id "${KNOWLEDGE_BASE_ID}" --data-source-id "${DATA_SOURCE_ID}" --ingestion-job-id "${INGESTION_JOB_ID}" --region us-east-2 --profile AdministratorAccess-<aws-account-id> --query 'ingestionJob.[status,statistics,failureReasons]' --output json
```

Expected: `COMPLETE`, new documents indexed, and empty failure reasons. Do not proceed on `FAILED`.

---

### Task 7: Sync the app and run the authenticated smoke test

**Files:**
- Modify (ignored): `apps/tarot/.env.local`
- Modify (ignored): `apps/api/.env`

**Interfaces:**
- Consumes: deployed stack outputs and completed ingestion.
- Produces: verified sign-up/sign-in, Bedrock reading, citations, persistence, history, and sanitized logs.

- [ ] **Step 1: Read all required outputs**

```sh
aws cloudformation describe-stacks --stack-name SimpleTarotCognito-dev --region us-east-2 --profile AdministratorAccess-<aws-account-id> --query 'Stacks[0].Outputs' --output table
aws cloudformation describe-stacks --stack-name SimpleTarotApi-dev --region us-east-2 --profile AdministratorAccess-<aws-account-id> --query 'Stacks[0].Outputs' --output table
aws cloudformation describe-stacks --stack-name SimpleTarotBedrockRag-dev --region us-east-2 --profile AdministratorAccess-<aws-account-id> --query 'Stacks[0].Outputs' --output table
```

Expected: Cognito identifiers/domain/issuer, API URL/function, and Bedrock IDs/profile ARN.

- [ ] **Step 2: Patch ignored local environment files**

Use `apply_patch` with the exact output values from Step 1. Preserve redirect paths. Set:

```dotenv
# apps/tarot/.env.local
EXPO_PUBLIC_AWS_REGION=us-east-2
EXPO_PUBLIC_COGNITO_USER_POOL_ID=(CognitoUserPoolId output)
EXPO_PUBLIC_COGNITO_CLIENT_ID=(CognitoUserPoolClientId output)
EXPO_PUBLIC_COGNITO_DOMAIN=(CognitoDomain output)
EXPO_PUBLIC_COGNITO_ISSUER=(CognitoIssuer output)
EXPO_PUBLIC_TAROT_API_URL=(ApiUrl output)

# apps/api/.env
BEDROCK_RUNTIME_MODE=bedrock
BEDROCK_REGION=us-east-2
BEDROCK_KNOWLEDGE_BASE_ID=(BedrockKnowledgeBaseId output)
BEDROCK_INFERENCE_PROFILE_ID=
BEDROCK_INFERENCE_PROFILE_ARN=(BedrockInferenceProfileArn output)
```

Parenthesized labels describe exact dynamic outputs and must not be written literally. Do not stage either file.

- [ ] **Step 3: Start the app and complete real authentication**

```sh
yarn workspace tarot ios:go
```

In the app, sign up with an email controlled by the user and a password satisfying the deployed policy; retrieve the private email code; confirm; then sign in. Pause for the user at the email step and never copy the code or password into logs or chat.

Expected: authenticated account state with no missing-config error.

- [ ] **Step 4: Generate a real reading**

Create a reading with a recognizable harmless question. Confirm:

- HTTP success and non-placeholder generated text;
- `metadata.mode` is `bedrock`;
- `metadata.modelId` is the `us-east-2` application-profile ARN;
- grounded citations appear for cards represented in the ingested corpus.

On error, inspect the exact exception and request ID; never switch the Lambda back to local mode to make the test pass.

- [ ] **Step 5: Verify persistence through app history**

Navigate away, open reading history, and locate the same question and summary.

Expected: the saved reading returns for the signed-in user with Bedrock metadata.

- [ ] **Step 6: Verify sanitized Lambda logs**

```sh
aws logs tail /aws/lambda/simple-tarot-dev-api --since 30m --region us-east-2 --profile AdministratorAccess-<aws-account-id> --format short
```

Expected: start/completion boundaries, Knowledge Base ID, application-profile ARN, request ID, lengths, and citation count; no full question, auth header, token, code, password, or credentials.

- [ ] **Step 7: Record final stack and repository state**

```sh
aws cloudformation describe-stacks --region us-east-2 --profile AdministratorAccess-<aws-account-id> --stack-name SimpleTarotCognito-dev --query 'Stacks[0].[StackName,StackStatus]' --output text
aws cloudformation describe-stacks --region us-east-2 --profile AdministratorAccess-<aws-account-id> --stack-name SimpleTarotUserData-dev --query 'Stacks[0].[StackName,StackStatus]' --output text
aws cloudformation describe-stacks --region us-east-2 --profile AdministratorAccess-<aws-account-id> --stack-name SimpleTarotBedrockRag-dev --query 'Stacks[0].[StackName,StackStatus]' --output text
aws cloudformation describe-stacks --region us-east-2 --profile AdministratorAccess-<aws-account-id> --stack-name SimpleTarotApi-dev --query 'Stacks[0].[StackName,StackStatus]' --output text
git status --short
```

Expected: every stack `CREATE_COMPLETE` or `UPDATE_COMPLETE`; tracked tree clean; ignored env files remain uncommitted.
