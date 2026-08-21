# Simple Tarot Project Spec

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

`docs` are a collection of documents that facilitate the planning and execution
of the project as a whole.

`packages/hooks` owns reusable API contracts, API clients, request builders,
resource helpers, constants, and hooks. Its root export is server-safe; React
hooks are exported from `@simpletarot/hooks/client`.

`packages/cards` is a shared React Native package for generated tarot card SVG
components and the `useSvgCards` hook. It generates card React components from
raw SVG files using SVGR tool.

`packages/ui` owns the Storybook-driven React Native presentation layer:
atoms, molecules, organisms, and mobile screen components consumed by the app.

## Github Actions

[Build and Deploy](https://github.com/avacollins/simple-tarot/actions/workflows/sb.yml)
builds static storybook and deploys to
[github pages](https://avacollins.github.io/simple-tarot).

[Release](https://github.com/avacollins/simple-tarot/actions/workflows/semantic-release.yml)
Runs [semantic-release](https://github.com/semantic-release/semantic-release)
and
[conventional commits](https://github.com/conventional-changelog/conventional-changelog/tree/master/packages/conventional-changelog-conventionalcommits)
analyzer to generate notes and semver increments to each package via git commit
messages.

## Docs

### Apps

|                                          |                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------- |
| [Tarot App](./apps/tarot/README.md)      | Expo SDK 57 app — routes, auth/session, navigation, Server Functions      |
| [REST API](./apps/api/README.md)         | Reading generation — endpoints, auth modes, Bedrock config, avatar images |
| [Infrastructure](./apps/infra/README.md) | CDK stacks — explicit dev/prod selection and distinct resources           |

### Shared Packages

|                                                  |                                                                             |
| ------------------------------------------------ | --------------------------------------------------------------------------- |
| [@simpletarot/hooks](./packages/hooks/README.md) | Server-safe API clients/contracts/resources and client React hooks          |
| [@simpletarot/cards](./packages/cards/README.md) | SVGR card component generation and `useSvgCards` hook                       |
| [@simpletarot/ui](./packages/ui/README.md)       | Storybook-driven React Native component library — screens, organisms, atoms |

### Architecture

-   [Server Functions Architecture](./docs/server-functions-architecture.md) — package boundaries for Expo Server Function wrappers, shared reading/avatar clients and hooks, UI screens, the `avatarSlot` pattern, and the status of remaining legacy modules; linked from [Tarot App](./apps/tarot/README.md#server-functions), [REST API](./apps/api/README.md#endpoints), and [Infrastructure](./apps/infra/README.md#expo-contract)
-   [Bedrock Platform Decisions](./docs/bedrock_platform_decisions.md) — why this region, generation model, embedding model, vector store, and chunking configuration; the IAM and CloudFormation constraints found while deploying them; and the superseded decisions older documents still describe
-   [Bedrock RAG API Integration](./docs/bedrock_rag_api_integration.md) — current end-to-end flow from mobile request through shared deterministic execution, explicit Knowledge Base retrieval, bounded evidence, Converse generation, development-only evaluation, and CloudFormation wiring
-   [Deterministic Composer Runtime](./docs/deterministic-composer-runtime.md) — implemented opaque active-bundle loading, deterministic card and relationship composition, evidence precedence, active-version filtering, safe metadata, development rollout, and rollback
-   [Private Corpus Artifact Boundary](./docs/private-corpus-artifact-boundary.md) — public ownership and compatibility contract for approved opaque corpus artifacts without private source, compiler, or rule details
-   [Security Baseline](./docs/security_baseline.md) — trust model, implemented controls, data retention, OWASP API Top Ten posture, and hardening planned before production
-   [User Reading Persistence](./docs/user_reading_persistence.md) — DynamoDB single-table design, auth flow, S3 log structure, and AWS CLI inspection commands; see [Cognito → Expo Config Contract](./docs/cognito_expo_config_contract.md) for the auth identity source
-   [Cognito → Expo Config Contract](./docs/cognito_expo_config_contract.md) — CDK output → `EXPO_PUBLIC_*` mapping and EAS delivery; used by [Infrastructure](./apps/infra/README.md#expo-contract) and [Tarot App](./apps/tarot/README.md)

### Operations

-   [Bedrock Corpus Operations](./docs/bedrock_corpus_operations.md) — public infrastructure boundary for the development selective data source; private activation and completed ingestion are prerequisites for useful [REST API](./apps/api/README.md#bedrock-mode) retrieval in `BEDROCK_RUNTIME_MODE=bedrock`
-   [Infrastructure Operations](./apps/infra/README.md#commands) — explicit CDK dev/prod environment selection, deployment, validation, and rollback

### Developer Workflow

-   [Monorepository Orientation](./docs/yarn_workspace_dependency_goals.md) — workspace dependency rules, `workspace:*` protocol, peer/dev/runtime split
-   [Commit Messages & Releases](./docs/semantic_release_commit_messages.md) — conventional commit format, type → semver mapping, valid scopes

### Planning

-   [UI Storybook Final Verification Design](./docs/superpowers/specs/2026-07-27-ui-storybook-final-verification-design.md) — approved checkpoint-5 design for complete remediated-component stories, focused interaction tests, source guards, and representative browser smoke verification
-   [UI Storybook Final Verification Implementation Plan](./docs/superpowers/plans/2026-07-27-ui-storybook-final-verification.md) — checkpoint plan for remaining theme cleanup, explicit story coverage, focused interaction tests, browser smoke verification, and repository validation
-   [Screen State Composition Design](./docs/superpowers/specs/2026-07-27-screen-state-composition-design.md) — approved checkpoint-4 design for a discriminated `ScreenState` molecule, remaining screen-level atom migrations, and consistent full-screen states
-   [Screen State Composition Implementation Plan](./docs/superpowers/plans/2026-07-27-screen-state-composition.md) — checkpoint plan for the ScreenState guard, molecule, eight-screen migration, Storybook coverage, and verification
-   [Reading Tree Atom Migration Design](./docs/superpowers/specs/2026-07-27-reading-tree-atoms-design.md) — approved checkpoint-3 design for replacing reading/history/result custom controls and feedback with generic atoms while preserving tarot-specific composition
-   [Reading Tree Atom Migration Implementation Plan](./docs/superpowers/plans/2026-07-27-reading-tree-atoms.md) — checkpoint plan for the reading-tree source guard, atom migration, Storybook updates, and verification
-   [Generic UI Atoms Design](./docs/superpowers/specs/2026-07-27-generic-ui-atoms-design.md) — approved checkpoint-2 design for replacing form-specific UI primitives with controlled, theme-owned `Button`, `Input`, `FeedbackText`, and `InputField` components
-   [Generic UI Atoms Implementation Plan](./docs/superpowers/plans/2026-07-27-generic-ui-atoms.md) — checkpoint plan for the source guard, generic atom implementation, auth/account migration, Storybook contract, and verification
-   [UI Monochrome Palette Design](./docs/superpowers/specs/2026-07-27-ui-monochrome-palette-design.md) — approved first checkpoint for replacing beige and brown reading UI literals with existing black, white, and grey theme tokens while retaining semantic status colors
-   [UI Monochrome Palette Implementation Plan](./docs/superpowers/plans/2026-07-27-ui-monochrome-palette.md) — checkpoint plan for the targeted palette guard, theme-token migration, Storybook documentation, and verification
-   [Private Retrieval-Evaluation Harness Design](./docs/superpowers/specs/2026-07-20-private-retrieval-evaluation-harness-design.md) — historical approved design for the implemented development-only evaluation endpoint and private harness; use the durable [Bedrock RAG architecture](./docs/bedrock_rag_api_integration.md) for current public behavior
-   [Private Retrieval-Evaluation Harness Implementation Plan](./docs/superpowers/plans/2026-07-20-private-retrieval-evaluation-harness.md) — historical checkpoint plan for the implemented shared trace, development route, and private interactive records; use durable public and private operations documentation for current commands
-   [Explicit Bedrock Retrieval and Converse Design](./docs/superpowers/specs/2026-07-18-explicit-retrieval-converse-design.md) — historical approved design for the implemented explicit retrieval and generation path; use the durable [Bedrock RAG architecture](./docs/bedrock_rag_api_integration.md) for current behavior
-   [Explicit Bedrock Retrieval and Converse Implementation Plan](./docs/superpowers/plans/2026-07-18-explicit-retrieval-converse.md) — historical four-checkpoint implementation and development verification record; use the durable [Bedrock RAG architecture](./docs/bedrock_rag_api_integration.md) for current operations
-   [Deterministic Composer Runtime Design](./docs/superpowers/specs/2026-07-18-deterministic-composer-runtime-design.md) — historical approved design for the implemented composer runtime; use the durable [runtime architecture](./docs/deterministic-composer-runtime.md) for current behavior
-   [Deterministic Composer Runtime Implementation Plan](./docs/superpowers/plans/2026-07-18-deterministic-composer-runtime.md) — historical checkpoint plan and rollout record; use the durable [runtime architecture](./docs/deterministic-composer-runtime.md) for current operations

# Copyright

The [Rider Waite](https://sacred-texts.com/tarot/faq.htm#uscopyright) cards used
in this application are in the public domain; svg pictorial keys were obtained
under [Creative Commons](https://creativecommons.org/publicdomain/zero/1.0/)
open source licensing.

The code in this repository is not open for personal use and not for
distributing.
