# Simple Tarot Mobile App

`apps/tarot` is the Expo React Native mobile app for Simple Tarot. It uses Expo
Router, owns app-specific auth/session and navigation wiring, and composes
shared screens, hooks, contracts, and API clients from the workspace packages.

## Expo Version

This app targets Expo SDK 58. Before changing Expo-specific APIs or config,
read the SDK 58 docs linked from [AGENTS.md](./AGENTS.md).

## Cognito Public Config

The mobile app receives Cognito configuration through Expo public environment
variables. These values are public identifiers, URLs, and route paths; they are
not secrets. Do not add AWS credentials, Cognito client secrets, or private API
keys to `EXPO_PUBLIC_*` variables.

Create the local env file from the example:

```sh
cp apps/tarot/.env.local.example apps/tarot/.env.local
```

Then copy values from the deployed CDK stack outputs into `apps/tarot/.env.local`.
The full mapping is documented in
[Cognito -> Expo Config Contract](../../docs/cognito_expo_config_contract.md).

For preview and testing builds, create the same `EXPO_PUBLIC_*` values in the
appropriate EAS environment. TestFlight builds read the `preview` environment,
which holds the dev stack's values; see [TestFlight Builds](#testflight-builds).
Values are inlined into the bundle at build time, so changing one needs a new
build.

## Authentication

Sign-in and sign-up use **Cognito's API directly with a username and password**,
not the hosted OAuth UI. `src/auth/cognito-password-auth.ts` calls Cognito to
authenticate, register, confirm a sign-up, and refresh a session. Only sign-out
opens a browser session, against the hosted logout URL.

This matters when reading the config contract: the hosted-UI values are still
required and still configured, but the authorization-code flow is not the path
the app currently takes. The `/auth/callback` route exists and is wired, and the
password flow never navigates to it.

ID token claims are decoded client-side for display only. They are never
verified in the app and never used for an authorization decision — every
authorization decision belongs to API Gateway and the API. See
[Security Baseline](../../docs/security_baseline.md).

Tokens are stored with `expo-secure-store` via `src/auth/token-storage.ts` and
refreshed 60 seconds ahead of expiry.

## API Public Config

Reading generation, reading history, and avatar discovery call the deployed API
Gateway HTTP API through:

```sh
EXPO_PUBLIC_TAROT_API_URL=https://<api-id>.execute-api.<region>.amazonaws.com
```

Use the exact `ApiUrl` CloudFormation output from
`SimpleTarotApi-<environment>`. This URL is a public service endpoint, not a
secret. The current API is an HTTP API, so the output does not include a REST
API stage path such as `/dev`.

`apps/tarot/src/config/tarot-api-config.ts` reads this value and passes it to
the shared clients from `@simpletarot/hooks/server`. The app sends the Cognito
access token in the `Authorization` header for reading requests and avatar
discovery. Read every `EXPO_PUBLIC_*` value with dot notation
(`process.env.EXPO_PUBLIC_X`): Expo inlines only reads whose key it can see at
build time.

## Data Access

Readings and avatar thumbnail discovery call the REST API directly from the
device. `src/readings/reading-api.ts` and `src/avatars/avatar-api.ts` bind the
configured base URL and the user's access token to the shared clients from
`@simpletarot/hooks/server`; routes pass those functions into React hooks from
`@simpletarot/hooks/client` and render full mobile screens from
`@simpletarot/ui`. There is no app server.

See [Mobile Data Access](../../docs/mobile-data-access.md) for the ownership
split, the env-inlining checks, the `avatarSlot` pattern, the remaining legacy
modules, and why Server Functions were removed.

## Reading Flows

**`/readings/single-card` is the canonical MVP flow.** It is what `QuickNav`
reaches, and it is the flow to extend or debug unless you have a reason to do
otherwise. It renders `SingleCardReadingScreen`, takes no question input, and on
completion navigates to `/readings/single-card/result`, passing the card data as
URL search params. The result route re-validates them and redirects back if they
are missing or out of range.

`/readings/new` is a **secondary entry point**, reachable only from the history
screen. It accepts a question, and renders the result inline instead of
navigating. It predates the single-card flow and is a candidate for removal;
treat it as legacy rather than as a second supported path.

Card selection happens **client-side**, in `createOneCardReadingRequest` from
`@simpletarot/hooks/server` — the API receives an already-chosen card. Note that
`reversed` is currently hardcoded to `false`, so reversals are never generated,
even though the API contract, the result screen's rotation, and the card SVGs all
support them. A full shuffle-and-reverse implementation exists in the hooks
package but is not exported.

**`/readings/[entryId]` reopens a saved reading.** Tapping a card on the
history screen (`/readings`) pushes this route with the reading's opaque
`entryId`. It fetches the stored reading through `getReadingOnServer` and
`useReadingDetail`, maps it with `toSingleCardView`, and renders
`SavedReadingScreen`, which shows the same `SingleCardResultScreen` as the
original draw. Done and History replace the route with `/readings`. A
non-single-card reading shows an unsupported message; a missing or failed
reading shows a "couldn't be opened" message. Deep links
(`tarot://readings/<entryId>`) work for signed-in users; a signed-out user sees
a sign-in prompt and, after signing in, lands on `/account` (there is no
return-to-path yet).

The reading flows call:

- `POST /readings` to generate and persist a reading
- `GET /readings` to fetch only the signed-in user's successful readings,
  newest first
- `GET /readings/:entryId` to reopen one saved reading

Failed generation attempts are persisted by the API for support/admin use but
are not shown in the mobile history screen.

Reading routes should stay thin: gather auth/navigation/API-module
callbacks, then pass typed props to the screen components from
`@simpletarot/ui`.

## Commands

Run commands from the repository root:

```sh
yarn workspace tarot start
yarn workspace tarot ios
yarn workspace tarot android
yarn workspace tarot web
yarn workspace tarot lint
yarn workspace tarot test
yarn workspace tarot build-types
```

## TestFlight Builds

A TestFlight build is one EAS build with the `testflight` profile (store-signed, reading the EAS
`preview` environment), submitted with the `testflight` submit profile. The usual release is the
manually started workflow; run these from `apps/tarot`:

```sh
yarn eas env:push --environment preview --path .env.local   # dev stack values, when they change
yarn check:release-env:local                                  # values are inlined in a production bundle
yarn eas workflow:run .eas/workflows/testflight.yml           # checks → build_ios → submit_ios
```

Without the workflow: `yarn eas build -p ios --profile testflight --auto-submit`.

On EAS, `eas-build-post-install` runs `build:workspace-deps`, which builds
`@simpletarot/cards` and `@simpletarot/hooks` into their git-ignored `dist/`
folders before the bundle is made. See
[Mobile Data Access](../../docs/mobile-data-access.md#public-configuration).

Preconditions, the done check, the runbook and rollback:
[TestFlight Release Operations](../../docs/testflight_release_operations.md).

## Validation

```sh
yarn workspace tarot test
yarn workspace tarot build-types
yarn lint
```

These are the fast loop while you edit. Before declaring a change done, run `yarn verify`
from the repository root: it reads each gate's exit status from the process itself, so a
partial command cannot stand in for it. See
[Verification Harness](../../docs/verification-harness.md).

Tests cover the API config reader, the Cognito config and password-auth
clients, token storage, the readings and avatars API modules, and the
`EXPO_PUBLIC_*` read rule (`src/config/env-access.test.ts`); `scripts/` holds the
release env check and its tests. There is no UI snapshot suite here — presentation is
covered by Storybook in `packages/ui`.

## Notes

- The app scheme is `tarot`.
- Cognito callback/logout URLs must match the redirect URIs generated by the
  Expo auth runtime exactly.
- Auth screens and auth runtime code should stay in `apps/tarot` until a second
  consumer exists.
