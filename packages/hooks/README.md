# @simpletarot/hooks

-   [Overview](#overview)
-   [Entrypoints](#entrypoints)
-   [Contents](#contents)
-   [Data Consumption](#data-consumption)
-   [Known Contract Gaps](#known-contract-gaps)
-   [Validation](#validation)
-   [Changelog](#changelog)

## Overview

This package owns reusable data contracts, API clients, request builders, resource helpers,
constants, and application state hooks shared across mobile and future web UI components.

It is the only place shared data logic belongs. `packages/ui` stays presentational and receives
resolved data through props; `apps/tarot` stays a composition layer. Anything a second platform
would otherwise reimplement lives here.

## Entrypoints

The package has three entrypoints, and the split between them is its most important invariant.

| Import | File | Contains |
| --- | --- | --- |
| `@simpletarot/hooks` | `index.tsx` | Re-exports `./server` verbatim |
| `@simpletarot/hooks/server` | `server.ts` | Contracts, clients, request builders, resource factories, constants, validators — **no React** |
| `@simpletarot/hooks/client` | `client.ts` | React hooks only, behind `'use client'` |

**The root barrel and `./server` must never export a React hook.** They are the React-free
surface: plain fetch clients, contracts and builders that any code can import, including the
app's device-side API modules and non-React tests. The name `./server` is historical — it was
first imported by Expo Server Functions, which the app no longer uses (see
[Mobile Data Access](../../docs/mobile-data-access.md#decisions)); renaming it is planned
follow-up work. Keep it free of React so it stays importable anywhere.

`packages/hooks/entrypoints.test.ts` enforces this. It imports all three entrypoints and asserts
both directions: that the server surface *has* the factories and *does not have* the hooks, and
that the client surface has the hooks. If you add an export, extend that test.

Consuming code follows the same rule: use `/server` for API clients, request builders, shared
types and constants; use `/client` for React hooks.

## Contents

`src/readings` — reading contracts, the readings REST client (`createReading`, `listReadings`,
`getReading`), the one-card request builder, resource helpers, `useRscReadingHistory`,
`useReadingDetail` (loads one saved reading by `entryId`), and the pure `toSingleCardView` mapper.

`src/avatars` — avatar contracts, the avatar REST client, resource helpers, and `useRscAvatarImage`.

`src/account` — auth form hooks (`useLoginForm`, `useSignupForm`, `useForgotPasswordForm`),
`useAvatarImage`, shared validators, and `FormError`.

`src/reading` — **singular, and distinct from `src/readings`.** It holds presentation-adjacent
reading state rather than API concerns: `useInstructions` (the ritual instruction sequence) and
`use-deck.ts`. Note that `use-deck.ts` exports `useReading`, a full 78-card shuffle with reversal
flags and a Celtic Cross deal — it is tested but **exported from no entrypoint**, so it is not
reachable by consumers today.

`src/constants` — `tarot-api.ts`, holding the endpoint paths, the JSON content type, and
`TAROT_API_ENV_KEYS`, which names the `EXPO_PUBLIC_TAROT_API_URL` variable so apps do not hardcode
it.

`src/common` — `api-response.ts`, holding `parseJsonResponse` (the shared fetch-response handler)
and `trimTrailingSlashes`. Only `trimTrailingSlashes` is exported publicly.

## Data Consumption

Two patterns coexist, deliberately.

**Resource-based (preferred).** `createReadingHistoryResource` and `createAvatarThumbnailsResource`
return a promise. Passing one to `useRscReadingHistory` or `useRscAvatarImage` as
`initialReadingsResource` / `initialAvatarsResource` makes the hook consume it with React 19's
`use()`, so the caller suspends rather than rendering a loading state. This is the pattern
`AGENTS.md` asks for in new code.

**Classic fallback.** The same hooks fall back to a `useEffect` fetch when no resource is passed,
which is what keeps them usable in Storybook and in tests. `useAvatarImage` is the older
non-resource variant and fetches directly from a base URL without authentication.

Every hook takes its I/O as injected functions — `listReadings`, `createOneCardReading`,
`listAvatarThumbnails`. Nothing in this package imports app code or reads an environment
variable itself, which is what lets the same hook serve the app, Storybook, and tests unchanged.

## Known Contract Gaps

Two boundary behaviors are worth knowing before debugging something surprising.

**Reading metadata is narrower here than on the wire.** `ReadingResponse.metadata` is declared as
`{ mode, itemCount, modelId? }`. The API also returns `composerMode`, `corpusVersion`,
`namedPairCount`, and `wholeSpreadCount`. Those values arrive at runtime and are simply not typed,
so they are invisible to consumers and easy to drop accidentally. Widen the type here before
relying on them.

**API error codes are erased at this boundary.** `parseJsonResponse` converts every failed response
into a plain `Error`, carrying only `body.message` — or `Request failed with status <n>.` when the
body has no message. The API's `code` and `retryable` fields do not survive, so UI cannot
distinguish a retryable 503 from a permanent 400, and a validation failure (which uses a different
response shape entirely) surfaces only as the generic status text. See
[the API's response and error contracts](../../apps/api/README.md#response-and-error-contracts).

## Validation

```sh
yarn workspace @simpletarot/hooks test
yarn workspace @simpletarot/hooks build-types
yarn lint
```

The test suite covers contracts, clients, request builders, resources, hooks, and the entrypoint
guard described above. Run it after any change to `server.ts`, `client.ts`, or `index.tsx`.

## Changelog

Generated by [semantic-release](https://github.com/semantic-release/semantic-release) and [conventional commits](https://github.com/conventional-changelog/conventional-changelog/tree/master/packages/conventional-changelog-conventionalcommits) analyzer to generate notes and semver increments via git commit messages.

[Changelog](./CHANGELOG.md)
