---
name: simple-tarot-workspace-dependencies
description: Use when adding, removing, or moving a Simple Tarot dependency — package.json manifests, yarn.lock, peer vs dev ownership in shared packages — or when triaging Yarn peer warnings.
---

# Simple Tarot Workspace Dependencies

## Goal

Keep the Yarn 4 monorepo explicit: every workspace declares what it imports,
shared packages declare what consumers must provide, and local packages use
workspace links.

## Before Editing

Inspect the workspace and dependency graph:

```sh
yarn workspaces list --json
yarn explain peer-requirements
yarn why <package>
```

Search imports before deciding ownership:

```sh
rg "from ['\"]|require\\(['\"]|import\\(['\"]" apps packages -g '*.ts' -g '*.tsx' -g '*.js' -g '*.mjs'
```

If the latest package version matters, verify it:

```sh
yarn npm info <package>
```

If network is blocked, request approval instead of guessing.

## Dependency Rules

1. If a workspace imports a package by name, that workspace must declare it.
2. Use `workspace:*` for first-party workspace dependencies.
3. Apps use `dependencies` for concrete runtime providers.
4. Shared libraries use `peerDependencies` for host-provided runtimes.
5. Shared libraries also use `devDependencies` for local build, test, and Storybook providers.
6. Dependencies between shared packages flow one way: `@simpletarot/ui` may depend on `@simpletarot/hooks`, never the reverse.
7. Put shared non-visual types in `packages/hooks` or a future small shared package, not in UI.
8. Update exact peer pairs together, especially `@rneui/base` and `@rneui/themed`.
9. Settle which workspace owns an import before suppressing any Yarn peer warning.

## Workspace Expectations

`apps/tarot` is the Expo React Native mobile app. It provides concrete runtime
versions for React, React Native, Expo, RNEUI, and mobile dependencies.
It consumes `@simpletarot/ui` through `workspace:*`.

`apps/api` is the REST API server package. Runtime imports belong in
`dependencies`; TypeScript, nodemon, and build tools belong in
`devDependencies`.

`packages/hooks` owns shared hook logic and non-visual application types (see
rule 6). React and React DOM should remain peers and
also exist as dev dependencies when local tests need them.

`packages/ui` owns visual components and Storybook. It may depend on
`@simpletarot/hooks`. Runtime requirements used by exported components should be
peers; Storybook, Babel, TypeScript, ESLint, React, and local render providers
should be dev dependencies.

## Validation

After manifest or lockfile changes:

```sh
yarn install --immutable --mode=skip-build
```

Run the smallest relevant workspace checks:

```sh
yarn workspace @simpletarot/ui build-types
yarn workspace @simpletarot/hooks build-types
yarn workspace tarot build-types
```

Report remaining warnings separately from the issue that was fixed.

## Warning Triage

Treat first-party missing peer warnings as actionable. Fix the workspace that
owns the import or the app that provides the runtime.

For third-party warnings, inspect the peer tree:

```sh
yarn explain peer-requirements <hash>
```

A production app's dependencies are its runtime requirements. When a warning
names a testing-only peer, document it as a known optional upstream peer (or use
package extensions later) and leave the app's manifest unchanged.
