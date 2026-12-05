# TestFlight Release Operations

How the tarot app reaches testers: one iOS store build with the `testflight` profile, uploaded to
TestFlight, where the internal group **Team (Expo)** receives it through automatic distribution.
The build talks to the dev stack: it reads the EAS `preview` environment, which holds the dev
stack's public values (see [Mobile Data Access](mobile-data-access.md#public-configuration)).

The release is started by hand. There is no push trigger.

## Standard procedure

### Before a release

1. **The dev stack is deployed** and serves the API the build expects. Deploy the API before an
   app build that needs a new endpoint ([Infrastructure](../apps/infra/README.md#commands)).
2. **EAS `preview` holds the dev stack's values.** When a value changes (a new API URL or Cognito
   client), push it and check that it reaches the bundle. From `apps/tarot`:

   ```sh
   yarn eas env:push --environment preview --path .env.local
   yarn check:release-env:local
   ```

   Values are inlined at build time, so a changed value needs a new build.
3. **The working tree is the release commit, clean and pushed.** `eas workflow:run` packages and
   uploads the local project directory (unless run with `--ref`), so start it from a clean
   checkout; pushing keeps the built commit findable.
4. **Build quota is left.** On the Expo free plan the `simples` account gets 15 iOS builds per
   calendar month; the count resets on the 1st. Only the build step uses one.

### Release

From `apps/tarot`:

```sh
yarn eas workflow:run .eas/workflows/testflight.yml
```

[`testflight.yml`](../apps/tarot/.eas/workflows/testflight.yml) runs three jobs in order, each
only if the one before passed:

| Job | What it does | Typical time |
| --- | --- | --- |
| `checks` | Install, build the workspace packages, `yarn build` (lint and types), `yarn test`, `check:release-env` against `preview` | ~3 min |
| `build_ios` | EAS build with the `testflight` profile; the build number increments remotely | ~6 min |
| `submit_ios` | EAS Submit with the `testflight` submit profile, using the App Store Connect API key stored in EAS | ~1 min |

Follow the run on expo.dev, or with `yarn eas workflow:status` and `yarn eas workflow:logs`.

If the workflow cannot be used, the same release by hand (in a real terminal, since it may prompt
for Apple sign-in):

```sh
yarn eas build -p ios --profile testflight --auto-submit
```

### Done

1. Apple processes the upload, usually within 10–30 minutes. The build then appears in
   TestFlight and is sent to **Team (Expo)** without further action.
2. A tester installs it from the TestFlight app, signs in, gets a single-card reading, and sees it
   in History.

## Runbook

| Symptom | Cause | Fix |
| --- | --- | --- |
| `checks` fails in `check:release-env`, naming keys | A value is missing from EAS `preview`, or is not inlined into the bundle | Push the values (step 2 above) and run again. A key reported as not inlined means app code reads it with a variable key; see [Mobile Data Access](mobile-data-access.md#public-configuration). |
| `checks` fails in lint, types or tests | The commit is broken | Fix and push; nothing was built, no quota used. |
| Bundling fails with `Unable to resolve "@simpletarot/cards"` (or `hooks`) | Workspace packages were not built; their `dist/` is git-ignored | `apps/tarot/package.json` must keep `eas-build-post-install`. The hook prints nothing; check the `POST_INSTALL_HOOK` phase in the build log. |
| Install fails under Yarn 1 | Corepack was not enabled, so the root `packageManager` (Yarn 4) was ignored | Keep `eas-build-pre-install: corepack enable` in `apps/tarot/package.json` and `defaults.tools.corepack: true` in the workflow. |
| `Authentication with Apple Developer Portal failed! iTunes service key is empty` | The EAS CLI is too old for Apple's current sign-in | Upgrade `eas-cli` in `apps/tarot` and raise `cli.version` in `eas.json`. Only the manual path signs in to Apple. |
| `TestFlight jobs that submit an EAS build (build_id) require a paid plan` | The `testflight` workflow job is paid-only for EAS builds | Use the `submit` job (as the workflow does now). |
| Build finished, submit job failed | Submission problem after a good build | Submit the existing build without rebuilding: `yarn eas submit -p ios --profile testflight --id <build_id>` (the ID is in the `build_ios` outputs). |
| `App Store Connect API Keys cannot be set up in --non-interactive mode`, or submit rejects the key | The API key is missing, revoked or expired | In a real terminal: `yarn eas credentials -p ios`, profile `production`, then App Store Connect: Manage your API Key. |
| Build fails at signing: certificate or provisioning profile invalid | The distribution certificate expired (yearly) or was revoked | `yarn eas credentials -p ios` in a real terminal to create new ones, then run again. |
| Build stuck "Processing" in App Store Connect for over an hour | Apple-side processing delay or a rejected binary | Check App Store Connect activity and the email Apple sends for invalid binaries. A processing failure needs a new build; a delay needs waiting. |
| Build shows "Missing Compliance" | `ITSAppUsesNonExemptEncryption` is missing from the build's Info.plist | Answer "None of the algorithms mentioned above" in App Store Connect. Keep the key in both `app.json` (`ios.config.usesNonExemptEncryption`) and the committed `ios/tarot/Info.plist`. |
| Sign-in page does not return to the app | The Cognito app client lacks `tarot://auth/callback` (or `tarot://auth/logout` for sign-out) | Fix the mobile callback and logout URLs in `apps/infra/.env.dev` and deploy the auth stack. |
| Signed in, but readings fail with `Unauthorized` (401) | The token is expired, or the build's Cognito values point at a different user pool than the API's authorizer | Sign out and in. If it persists, compare EAS `preview` with the dev stack outputs ([Cognito → Expo Config Contract](cognito_expo_config_contract.md)) and rebuild. |
| New builds refused for quota | The free plan's 15 iOS builds this month are used | Wait for the 1st, move to a paid plan, or build locally with `eas build --local`. |

## Rollback

TestFlight keeps earlier builds installable for 90 days, so a rollback is a change of which build
testers install, not a rebuild.

1. **Testers return to the previous build.** In the TestFlight app: the app's page → Previous
   Builds → install the earlier build number.
2. **Stop the bad build from being installed.** In App Store Connect → TestFlight, open the build
   and choose Expire Build. Apple documents no way to undo this: treat it as permanent, and expire
   only a build that should never be installed again.
3. **Ship the fix** as a new build with the standard procedure.

The API and the dev stack are not rolled back. A rollback is safe only while the older build still
works against the current API; after an incompatible API change, roll the API forward instead.

To rehearse without losing the current build, expire an older build instead of the newest one.

Last rehearsed: 2026-12-05 — Expire Build on build 2 while build 3 stayed current.

## Related

-   [Tarot App README](../apps/tarot/README.md#testflight-builds) — the build commands and the `testflight` profile
-   [Mobile Data Access](mobile-data-access.md) — the `EXPO_PUBLIC_*` inlining rule and its checks
-   [Cognito → Expo Config Contract](cognito_expo_config_contract.md) — where the public values come from
-   [Infrastructure README](../apps/infra/README.md#commands) — deploying the dev stack
