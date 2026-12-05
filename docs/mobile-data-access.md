# Mobile Data Access

The tarot app calls the REST API directly from the device. Readings, reading history, saved-reading
detail, and avatar thumbnail discovery all go phone → API Gateway HTTP API → Lambda, with the
signed-in user's Cognito access token in the `Authorization` header. There is no app server in
between.

The Expo app owns composition and the thin device-side API modules, `@simpletarot/hooks` owns the
data contracts, clients and hooks, and `@simpletarot/ui` owns presentation.

## Ownership

| Concern | Owner |
| --- | --- |
| Device-side reading and avatar calls (bind config + token to a client) | `apps/tarot/src/readings/reading-api.ts`, `apps/tarot/src/avatars/avatar-api.ts` |
| API base URL and Cognito config | `apps/tarot/src/config/tarot-api-config.ts`, `apps/tarot/src/auth/cognito-config.ts` |
| Reading contracts, clients, request builders, resources, `useRscReadingHistory`, `useReadingDetail`, `toSingleCardView` | `packages/hooks/src/readings` |
| Avatar contracts, clients, resources, `useRscAvatarImage` | `packages/hooks/src/avatars` |
| Mobile screens consumed by the routes | `packages/ui/stories/screens` |
| Cognito auth, SecureStore, navigation, form state | `apps/tarot` |

The `Rsc` in `useRscReadingHistory`, `useRscAvatarImage` and `RscAvatarImage` is historical (see
[Decisions](#decisions)); the hooks have no server dependency. Renaming them is planned follow-up
work.

## Calling the API

The device-side modules expose one function per call, with the shapes the hooks accept:

| Function | Calls |
| --- | --- |
| `listReadings(accessToken)` | `GET /readings` |
| `getReading({ accessToken, entryId })` | `GET /readings/:entryId` |
| `createOneCardReading({ accessToken, question })` | `POST /readings` with a one-card request |
| `listAvatarThumbnails(accessToken)` | `GET /avatars` |

Each builds a client per call from `@simpletarot/hooks/server` with the configured base URL and
the token it is given. Routes pass these functions _into_ the hooks:

```tsx
useRscReadingHistory({
    accessToken,
    listReadings,
    createOneCardReading
});
```

The hooks therefore never import app code or read environment variables, which is what keeps them
usable in Storybook and in tests. See [the hooks package](../packages/hooks/README.md#data-consumption)
for the resource pattern and the `use()` versus `useEffect` split.

API Gateway's Cognito JWT authorizer and the API make every authorization decision. Errors from
the API (for example `Unauthorized` for an expired token) reach the screen unchanged.

## Public configuration

The app reads eight `EXPO_PUBLIC_*` values: the API URL and seven Cognito values (see
[Cognito → Expo Config Contract](cognito_expo_config_contract.md)). They are public identifiers,
never secrets.

**Read them only with dot notation**, `process.env.EXPO_PUBLIC_X`. Expo inlines a value into the
app bundle only when the key is visible at build time; a read through a variable key
(`process.env[key]`) stays a runtime lookup, which is empty in a store build. Two checks enforce
this:

- `apps/tarot/src/config/env-access.test.ts` fails if any app source reads `process.env[`.
- `yarn workspace tarot check:release-env:local` (or `check:release-env` where the environment
  already holds the values, as on EAS) exports a production iOS bundle and fails if a value is
  missing from it. It proves the unique values (API URL, client ID, domain, issuer); short values
  such as the region also appear elsewhere in the bundle, so the unit test is their guard.

A store build gets its values from the EAS environment its build profile names; the `testflight`
profile reads `preview`, which holds the dev stack's values. Because values are inlined, changing
one needs a new build.

## The `avatarSlot` pattern

`AccountScreen` accepts an optional `avatarSlot: React.ReactNode`. The app injects its avatar into
it:

```tsx
<AccountScreen avatarSlot={<RscAvatarImage accessToken={tokens?.accessToken} size={200} />} ... />
```

When no slot is supplied, the screen falls back to rendering `AvatarRollback` internally. That
fallback is what lets Storybook render the account screen without the app's API modules, and it is
the reason the screen has an `apiBaseUrl` prop at all.

**This fallback is a known exception to the package boundary.** `AvatarRollback` calls
`useAvatarImage`, which fetches `/avatars` directly — so on that path `packages/ui` initiates a
network request, which [AGENTS.md](../AGENTS.md) otherwise forbids. Removing the exception means
making `avatarSlot` required and giving Storybook a mock slot instead. Until then, do not treat
the fallback as precedent for fetching elsewhere in `packages/ui`.

## Legacy paths

| Module | Status |
| --- | --- |
| `packages/hooks/src/account/use-avatar-image.ts` | **Live.** Exported from `@simpletarot/hooks/client`, and `use-rsc-avatar-image.ts` imports `AvatarConfig` from it. Deleting it requires moving `AvatarConfig` first. |
| `packages/ui/stories/atoms/avatar-rollback.tsx` | **Live in Storybook.** It is the `avatarSlot` fallback described above and is also used by the `UserAccount` organism. Unreachable from the app, which always injects a slot. |

Removing either is a code change, not a documentation change. Do it deliberately, with the
`avatarSlot` decision above settled first.

## Decisions

### Device calls the API directly (2026-12-04)

From July to December 2026 these four calls ran as Expo Server Functions, a pilot of Expo's beta
React Server Components. The server functions were pass-throughs: they received the user's token
from the device, added the public API URL, and returned the API's JSON unchanged. They held no
secret and rendered nothing.

Shipping to TestFlight showed their cost. A native build needs the server half deployed (to EAS
Hosting) from the same commit as the binary, because the app calls actions by generated IDs; a
moved deployment breaks every older installed build. Production deployment of Server Functions is
beta in Expo, and they block EAS Update. With no server-side rendering planned, the device now
calls the API itself, and a release is one `eas build`.

To bring server-side work back (for example a server-rendered reading preview), recheck Expo's
release status for Server Functions and native server deployment first.

### EAS Update is not used

EAS Update would ship JavaScript-only changes to installed builds without a new binary. It is not
needed while testers install every build from TestFlight, and adding it means installing
`expo-updates` — a native change that needs a prebuild and a new build. Removing Server Functions
made it possible; adopt it when over-the-air fixes to installed builds become worth that setup.

### Superseded

| Decision | Superseded by | Date |
| --- | --- | --- |
| Readings and avatars run as Expo Server Functions (`apps/tarot/src/*/server-actions.ts`) | Device-side API modules | 2026-12-04 |
| Native builds reach the Server Functions on EAS Hosting at `extra.router.origin` (`testflight` alias) | No app server; `extra.router.origin` removed | 2026-12-04 |
| `getTarotApiConfig()` reads `process.env[key]` at request time on the server | Dot-notation reads inlined at build | 2026-12-04 |

## Related

-   [Tarot App README](../apps/tarot/README.md#data-access) — route composition and the API modules
-   [Hooks README](../packages/hooks/README.md) — React-free and client-only entrypoints
-   [UI README](../packages/ui/README.md) — screen and component ownership
-   [REST API README](../apps/api/README.md#endpoints) — the `/readings` and `/avatars` routes
-   [Infrastructure README](../apps/infra/README.md#expo-contract) — the `ApiUrl` handoff
-   [Cognito → Expo Config Contract](cognito_expo_config_contract.md) — the public auth configuration
