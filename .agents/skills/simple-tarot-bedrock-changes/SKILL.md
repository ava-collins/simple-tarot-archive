---
name: simple-tarot-bedrock-changes
description: Use when changing the Simple Tarot reading pipeline — Bedrock retrieval or Converse generation, prompts or the deterministic composer, reading evaluations, DynamoDB reading persistence, mobile reading history, the private-corpus handoff, or the Bedrock RAG, user-data, or API CDK stacks.
---

# Reading Pipeline Changes

The reading pipeline runs from the mobile app through `POST /readings` in `apps/api` to
Bedrock, DynamoDB, and S3 logs, all provisioned by `apps/infra`. Its contracts cross a
public/private boundary, so work through these steps in order.

## 1. Locate the change area

Find each area the change touches in [change-areas.md](change-areas.md): prompt, intent, composer,
Bedrock runtime, evaluation, persistence, mobile history, corpus, or infra.

Done when you know, for every touched area, the files to edit, the focused tests to update, and
the invariants to preserve.

## 2. Read before editing

Read [api-reference.md](api-reference.md) (request path, file map, infra resources, invariants),
then the docs each touched area names, then the exact code path you are changing.

Done when you can name the invariants your change sits next to and where each is enforced.

## 3. Edit within the contracts

These hold for every area. Change one only through an approved design (spec in the agent-docs
vault), and update its docs in the same checkpoint.

**API request:** `spread`, `items[].cardIndex`, `items[].cardName`, `items[].position`,
`items[].reversed`, optional `question`.

**API response:** `readingId`, `spread`, `summary`, `positions`, `citations`, `metadata`.

**Infra outputs** consumed by the API, mobile app, and operations: `ApiUrl`, `ApiFunctionName`,
`ApiFunctionArn`, `UserDataTableName`, `UserDataTableArn`, `ApiLogBucketName`,
`ApiLogBucketArn`, `BedrockCorpusBucketName`, `BedrockKnowledgeBaseId`, `BedrockDataSourceId`,
`BedrockRegion`, `BedrockGenerationModelId`, `BedrockEmbeddingModelId`,
`BedrockInferenceProfileArn`.

**Corpus boundary:** corpus sources, transformation code, relationship rules, real fixtures,
generated artifacts, publication, activation, ingestion, and rollback all live in the private
corpus repository. This public repo consumes only the documented opaque composer projection
(`docs/private-corpus-artifact-boundary.md`); infer nothing from private contents.

**Aggregate-only outputs:** normal responses, persistence, logs, and safe errors carry aggregate
metadata (mode, version, counts). Composed context and retrieved evidence stay inside the
request. The one exception is the authenticated development evaluation route, which returns only
the resolved context, bounded candidates, and admitted evidence for its own reading. Logs never
carry authorization headers, tokens, cookies, or raw request bodies.

Done when every contract above is unchanged, or its change has an approved design.

## 4. Verify

Run the commands for every touched area while you edit. They are the fast loop and they are
partial: `build-types` does not lint, so a per-workspace pass can hide an ESLint error that
`yarn build` would have failed on, and a per-workspace suite proves nothing about the others.


| Area | Commands |
|---|---|
| API (prompt, composer, Bedrock runtime, evaluation, persistence) | `yarn workspace api test` and `yarn workspace api build-types` |
| Infra | `yarn workspace infra test` and `yarn workspace infra build-types` |
| Mobile reading history | `yarn workspace tarot test` and `yarn workspace tarot build-types` |
| Docs only | `git diff --check` |

Done when every listed command passes **and `yarn verify` exits 0**. `yarn verify` is the gate: it
runs `yarn build` (lint, then `build-types` in every workspace) and `yarn test`, and it checks that
no suite has dropped out of the run. Run it unpiped; a `| tail` or `| head` reports the pager's exit
status instead. A per-workspace command never ends a change. See
[Verification Harness](../../../docs/verification-harness.md#yarn-verify).

## 5. Update the docs

When the change alters a contract, env semantics, an infra resource, or an invariant, update
`api-reference.md`, the area's `docs/` files, and the affected READMEs, following the
`simple-tarot-documentation` skill.

Done when no doc describes the pre-change behavior.
