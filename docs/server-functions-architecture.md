# Server Functions Architecture

Readings and avatar thumbnail discovery run through Expo Server Functions. This is the app's
committed architecture: the Expo app owns composition and thin server wrappers,
`@simpletarot/hooks` owns the data contracts and clients, and `@simpletarot/ui` owns presentation.

Auth, token storage, navigation, and form state stay client-side and are expected to remain there.

## Ownership

| Concern                                                                         | Owner                                                                                   |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Server-side reading and avatar wrappers                                         | `apps/tarot/src/readings/server-actions.ts`, `apps/tarot/src/avatars/server-actions.ts` |
| Reading contracts, clients, request builders, resources, `useRscReadingHistory` | `packages/hooks/src/readings`                                                           |
| Avatar contracts, clients, resources, `useRscAvatarImage`                       | `packages/hooks/src/avatars`                                                            |
| Mobile screens consumed by the routes                                           | `packages/ui/stories/screens`                                                           |
| Cognito auth, SecureStore, navigation, form state                               | `apps/tarot` (client-side)                                                              |

The server modules carry `'use server'` and `import 'server-only'`. They build clients from
`getTarotApiConfig()` / `getAvatarApiConfig()` in `apps/tarot/src/config/tarot-api-config.ts`,
which reads `EXPO_PUBLIC_TAROT_API_URL` and throws if it is unset.

Access tokens are **passed from the client into the server action as an argument**. Server code
never reads SecureStore and never holds a session.

## The client boundary

Client screens call the server actions and pass them _into_ the hooks as injected functions:

```tsx
useRscReadingHistory({
    accessToken,
    listReadings,
    createOneCardReading,
    initialReadingsResource
});
```

The hooks therefore never import server code, which is what keeps them usable in Storybook and in
tests. See [the hooks package](../packages/hooks/README.md#data-consumption) for the resource
pattern and the `use()` versus `useEffect` split.

## The `avatarSlot` pattern

`AccountScreen` accepts an optional `avatarSlot: React.ReactNode`. The app injects an RSC-backed
avatar into it:

```tsx
<AccountScreen avatarSlot={<RscAvatarImage accessToken={tokens?.accessToken} size={200} />} ... />
```

When no slot is supplied, the screen falls back to rendering `AvatarRollback` internally. That
fallback is what lets Storybook render the account screen without a server, and it is the reason
the screen has an `apiBaseUrl` prop at all.

**This fallback is a known exception to the package boundary.** `AvatarRollback` calls
`useAvatarImage`, which fetches `/avatars` directly — so on that path `packages/ui` initiates a
network request, which [AGENTS.md](../AGENTS.md) otherwise forbids. Removing the exception means
making `avatarSlot` required and giving Storybook a mock slot instead. Until then, do not treat
the fallback as precedent for fetching elsewhere in `packages/ui`.

## Current boundaries

-   Route-level React Server Components are **not** enabled. Only these two flows use Server
    Functions; every route file remains a client component.
-   EAS Update support for Server Components is limited by Expo's current beta status.
-   A production native server target still needs an explicit EAS Hosting or custom-server decision
    before release.
-   `/avatars` still depends on the REST API route and its SerpAPI configuration. Server Functions
    moved the call boundary, not the SerpAPI implementation.

## Legacy paths

Three modules predate this architecture. Their status differs, and only one is safely removable:

| Module                                           | Status                                                                                                                                                                        |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/tarot/src/readings/use-reading-history.ts` | **Dead.** No route imports it; `useRscReadingHistory` replaced it. It has its own tests, which is why it still type-checks. Safe to delete together with its test.            |
| `packages/hooks/src/account/use-avatar-image.ts` | **Live.** Exported from `@simpletarot/hooks/client`, and `use-rsc-avatar-image.ts` imports `AvatarConfig` from it. Deleting it requires moving `AvatarConfig` first.          |
| `packages/ui/stories/atoms/avatar-rollback.tsx`  | **Live in Storybook.** It is the `avatarSlot` fallback described above and is also used by the `UserAccount` organism. Unreachable from the app, which always injects a slot. |

Removing any of them is a code change, not a documentation change. Do it deliberately, with the
`avatarSlot` decision above settled first.

## Related

-   [Tarot App README](../apps/tarot/README.md#server-functions) — route composition and the server wrappers
-   [Hooks README](../packages/hooks/README.md) — server-safe and client-only entrypoints
-   [UI README](../packages/ui/README.md) — screen and component ownership
-   [REST API README](../apps/api/README.md#endpoints) — the underlying `/readings` and `/avatars` routes
-   [Infrastructure README](../apps/infra/README.md#expo-contract) — the `ApiUrl` handoff
-   [Cognito → Expo Config Contract](cognito_expo_config_contract.md) — the public auth configuration that stays client-side
