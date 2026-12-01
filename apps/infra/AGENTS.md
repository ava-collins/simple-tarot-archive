# apps/infra

AWS CDK v2 app. Each environment deploys four stacks:

| Stack | Key resources |
|---|---|
| `SimpleTarotCognito-<env>` | Cognito user pool, public OAuth app client, hosted domain |
| `SimpleTarotBedrockRag-<env>` | S3 corpus bucket, S3 Vectors store, Bedrock Knowledge Base |
| `SimpleTarotUserData-<env>` | DynamoDB user-data table, S3 API log bucket |
| `SimpleTarotApi-<env>` | Lambda (Node 22), API Gateway HTTP API, Cognito JWT authorizer |

## Selecting an environment

Every `cdk list`, `synth`, `diff`, or `deploy` takes `-c environment=dev|prod`; omitting it
fails closed. The matching `apps/infra/.env.<env>` file is read as a file, not from the process
environment, and its `SIMPLE_TAROT_ENV` must equal the selected context. Copy exact commands
from `README.md#commands`.

Review every diff before deploying. A diff that replaces a Cognito, DynamoDB, or S3 resource
needs explicit investigation and the user's approval.

## Contracts

- Stack outputs feed `apps/api` env vars (`README.md` → "API Contract") and the Expo app
  (`README.md` → "Expo Contract").
- `ApiStack` consumes other stacks' outputs with `ReferenceStrength.STRONG` (real
  CloudFormation Export/Import). The weak default silently keeps a replaced resource's old
  value, so keep it strong.
- Bedrock RAG stack or API IAM changes follow `.agents/bedrock-rag-change-checklist.md`
  (repo root).
