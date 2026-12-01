# apps/api

Express 5 REST API. `src/lambda.ts` wraps the same app with `@codegenie/serverless-express`
for the CDK API stack. Endpoints and response contracts: `README.md`.

## Runtime modes

`BEDROCK_RUNTIME_MODE` selects how `POST /readings` generates text:

- `local` (the code default; `yarn api:dev` serves on port 4100) returns deterministic
  placeholder readings and makes no AWS calls.
- `bedrock` composes deterministic context from the active corpus bundle, runs one Knowledge
  Base `Retrieve`, then one Bedrock `Converse` call. It fails closed with safe 400/503 errors
  while enabled; it never falls back to `local`.

## Auth and persistence

- `API_AUTH_MODE` is `disabled` or `cognito`. Cognito access tokens are validated with `jose`,
  and the token's `sub` claim is the application `userId`.
- Anyone may request a reading; only authenticated readings and failed attempts persist to
  DynamoDB. Request metadata goes to the S3 API log bucket, never to DynamoDB.

## Changing Bedrock, corpus, or persistence code

Work through `.agents/bedrock-rag-change-checklist.md` (repo root) first: required reading,
contracts to preserve, and verification commands. `.agents/bedrock-rag-api-reference.md` holds
the request path, file map, DynamoDB key shapes, and invariants.
