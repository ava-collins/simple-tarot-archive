# Simple Tarot

## Overview

Simple Tarot is a React Native app that gives simple tarot
readings using highly customized AI generated content.

### Backend

The backend is organized around two surfaces.

1. `apps/api` is the REST API for generated readings. It validates reading
   requests, loads the approved active composer bundle in development, builds
   deterministic context and prompts, and can either return local placeholder
   responses or perform one explicit Amazon Bedrock Knowledge Base retrieval
   followed by one Bedrock Converse generation call.

2. `apps/infra` provisions AWS infrastructure with CDK, including Cognito auth
   and the Bedrock RAG stack for generated tarot readings.

The current Bedrock path uses private corpus artifacts in S3, an Amazon Bedrock Knowledge Base,
and an Amazon S3 Vectors vector store. Corpus sources, transformation code, relationship rules,
and generated artifacts are maintained outside this public repository.

### UI

Live Component Reference
[Storybook UI Component Library](https://ava-collins.github.io/simple-tarot/)

## Contents

A yarn workspace monorepository to manage the mobile tarot application,
AWS infrastructure, and shared React Native component libraries.

`apps/api` is an Express REST API for generated tarot readings. It exposes
`GET /health`, `GET /avatars`, `POST /readings`, and `GET /readings`. The development definition
also includes an authenticated, non-persisting `POST /reading-evaluations` route for the private
evaluation workflow. The API validates Cognito JWT tokens to support authenticated reading persistence to
DynamoDB and reading history retrieval. The API also includes a local development mode
and can call Bedrock Knowledge Bases in Bedrock runtime mode.

`apps/tarot` is the Expo Router React Native mobile app. It owns app routing,
auth/session integration, navigation, Expo public config, and thin Server
Function wrappers around shared package code.

`apps/infra` is an AWS CDK v2 TypeScript app. It owns the Cognito auth
infrastructure for Simple Tarot and the Bedrock RAG stack. Dev and prod are
isolated by explicit CDK environment selection and distinct resources.
Dev is deployed as the pre-production/test environment; infrastructure changes are
reviewed through an explicit CDK diff before deployment. Prod is defined but not
deployed. The Bedrock stack creates the S3 corpus bucket,
an S3 Vectors vector bucket and index, Bedrock Knowledge Base, S3 data
source, IAM role, and CloudFormation outputs that hand off deployment values
to the API and corpus operations.

`docs` describes the system as it is built: architecture, contracts, operations,
and the decisions behind them. It is reference material, not planning material.

`packages/hooks` owns reusable API contracts, API clients, request builders,
resource helpers, constants, and hooks. Its root export is server-safe; React
hooks are exported from `@simpletarot/hooks/client`.

`packages/cards` is a shared React Native package for generated tarot card SVG
components and the `useSvgCards` hook. It generates card React components from
raw SVG files using SVGR tool.

`packages/ui` owns the Storybook-driven React Native presentation layer:
atoms, molecules, organisms, and mobile screen components consumed by the app.

## Github Actions

[Build and Deploy](https://github.com/ava-collins/simple-tarot/actions/workflows/sb.yml)
builds static storybook and deploys to
[github pages](https://ava-collins.github.io/simple-tarot).

[Release](https://github.com/ava-collins/simple-tarot/actions/workflows/semantic-release.yml)
Runs [semantic-release](https://github.com/semantic-release/semantic-release)
and
[conventional commits](https://github.com/conventional-changelog/conventional-changelog/tree/master/packages/conventional-changelog-conventionalcommits)
analyzer to generate notes and semver increments to each package via git commit
messages.

[Verify](https://github.com/ava-collins/simple-tarot/actions/workflows/verify.yml)
runs `yarn verify` (build, lint, tests and a coverage guard) on every pull
request. It is not a gate until it is marked a required status check for `main`
in the repository settings; see
[Verification Harness](./docs/verification-harness.md#the-pull-request-workflow).

## Docs

### Apps

|                                          |                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------- |
| [Tarot App](./apps/tarot/README.md)      | Expo SDK 58 app — routes, auth/session, navigation, device API calls     |
| [REST API](./apps/api/README.md)         | Reading generation — endpoints, auth modes, Bedrock config, avatar images |
| [Infrastructure](./apps/infra/README.md) | CDK stacks — explicit dev/prod selection and distinct resources           |

### Shared Packages

|                                                  |                                                                             |
| ------------------------------------------------ | --------------------------------------------------------------------------- |
| [@simpletarot/hooks](./packages/hooks/README.md) | Server-safe API clients/contracts/resources and client React hooks          |
| [@simpletarot/cards](./packages/cards/README.md) | SVGR card component generation and `useSvgCards` hook                       |
| [@simpletarot/ui](./packages/ui/README.md)       | Storybook-driven React Native component library — screens, organisms, atoms |

### Architecture

-   [Mobile Data Access](./docs/mobile-data-access.md) — how the app calls the REST API from the device: package boundaries for the API modules, shared reading/avatar clients and hooks, UI screens, the `EXPO_PUBLIC_*` inlining rule and its checks, the `avatarSlot` pattern, legacy modules, and why Expo Server Functions and EAS Update are not used; linked from [Tarot App](./apps/tarot/README.md#data-access), [REST API](./apps/api/README.md#endpoints), and [Infrastructure](./apps/infra/README.md#expo-contract)
-   [Bedrock Platform Decisions](./docs/bedrock_platform_decisions.md) — why this region, generation model, embedding model, vector store, and chunking configuration; the IAM and CloudFormation constraints found while deploying them; and the superseded decisions older documents still describe
-   [Bedrock RAG API Integration](./docs/bedrock_rag_api_integration.md) — current end-to-end flow from mobile request through shared deterministic execution, explicit Knowledge Base retrieval, bounded evidence, Converse generation, development-only evaluation, and CloudFormation wiring
-   [Deterministic Composer Runtime](./docs/deterministic-composer-runtime.md) — implemented opaque active-bundle loading, deterministic card and relationship composition, evidence precedence, active-version filtering, safe metadata, development rollout, and rollback
-   [Private Corpus Artifact Boundary](./docs/private-corpus-artifact-boundary.md) — public ownership and compatibility contract for approved opaque corpus artifacts without private source, compiler, or rule details
-   [Security Baseline](./docs/security_baseline.md) — trust model, implemented controls, data retention, OWASP API Top Ten posture, and hardening planned before production
-   [User Reading Persistence](./docs/user_reading_persistence.md) — DynamoDB single-table design, auth flow, S3 log structure, and AWS CLI inspection commands; see [Cognito → Expo Config Contract](./docs/cognito_expo_config_contract.md) for the auth identity source
-   [Cognito → Expo Config Contract](./docs/cognito_expo_config_contract.md) — CDK output → `EXPO_PUBLIC_*` mapping and EAS delivery; used by [Infrastructure](./apps/infra/README.md#expo-contract) and [Tarot App](./apps/tarot/README.md)

### Operations

-   [TestFlight Release Operations](./docs/testflight_release_operations.md) — push the dev stack's values to the EAS `preview` environment, then run the manually started `testflight` workflow (checks, iOS build, TestFlight submit); runbook for build, signing and submit failures, and TestFlight rollback; commands in [Tarot App](./apps/tarot/README.md#testflight-builds)
-   [Bedrock Corpus Operations](./docs/bedrock_corpus_operations.md) — public infrastructure boundary for the development selective data source; private activation and completed ingestion are prerequisites for useful [REST API](./apps/api/README.md#bedrock-mode) retrieval in `BEDROCK_RUNTIME_MODE=bedrock`
-   [Verification Harness](./docs/verification-harness.md) — `yarn verify`, the offline build/test gate and its workspace coverage guard, and `yarn verify:live`, the paid Bedrock check for facet collapse and card grounding: the signals and their bounds, exit statuses, the verdict file, AWS prerequisites and cost, and the required-status-check step that makes the pull request workflow a gate; commands in [REST API](./apps/api/README.md#commands)
-   [Infrastructure Operations](./apps/infra/README.md#commands) — explicit CDK dev/prod environment selection, deployment, validation, and rollback

### Developer Workflow

-   [Monorepository Orientation](./docs/yarn_workspace_dependency_goals.md) — workspace dependency rules, `workspace:*` protocol, peer/dev/runtime split
-   [Commit Messages & Releases](./docs/semantic_release_commit_messages.md) — conventional commit format, type → semver mapping, valid scopes

# Copyright

The [Rider Waite](https://sacred-texts.com/tarot/faq.htm#uscopyright) cards used
in this application are in the public domain; svg pictorial keys were obtained
under [Creative Commons](https://creativecommons.org/publicdomain/zero/1.0/)
open source licensing.

The code in this repository is not open for personal use and not for
distributing.
