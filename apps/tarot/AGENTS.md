# Expo HAS CHANGED

Read the exact versioned docs at https://docs.expo.dev/versions/v58.0.0/ before writing any code.

## App shape

- `src/app/_layout.tsx` wraps the app in `AuthProvider` (`src/auth/auth-context`), which runs
  the Cognito OAuth flow through `expo-auth-session` and `expo-web-browser`.
- Readings and avatars call the REST API from the device through `src/readings/reading-api.ts`
  and `src/avatars/avatar-api.ts`; there is no app server. Contract: `docs/mobile-data-access.md`.

## Native project

- `ios/` is committed prebuild output: regenerate with `npx expo prebuild --clean --platform ios`,
  then `pod install` in `ios/`. Native customizations live in `plugins/`, registered in `app.json`.
- `assets/expo.icon` is referenced only by `app.json` `ios.icon`; prebuild needs it even though no
  code imports it.
- The root `Stack` gets its first screen from `src/app/index.tsx` redirecting to `/account`. Leave
  `unstable_settings` unset: an `anchor` stacks a second Account screen underneath.

## Native builds

- Read `EXPO_PUBLIC_*` values only as `process.env.EXPO_PUBLIC_X`. A variable key
  (`process.env[key]`) is not inlined and is empty in a store build; `src/config/env-access.test.ts`
  fails on it.
- Before a store build, run `yarn check:release-env:local`: it exports a production iOS bundle and
  fails if a value is missing from it.
- `@simpletarot/hooks` and `@simpletarot/cards` resolve to git-ignored `dist/`; on EAS the
  `eas-build-post-install` script builds them. Keep that script when editing `package.json`.
- `yarn eas` runs the CLI version pinned in this workspace, not a global install. Apple sign-in breaks
  on old versions ("iTunes service key is empty"): upgrade `eas-cli` here and raise `cli.version` in `eas.json`.
- EAS commands that prompt (Apple sign-in, `eas credentials`, a first `eas build`) fail in Claude's
  shell; ask the maintainer to run them in a real terminal.
- `eas workflow:run` uploads the local project folder unless `--ref` is passed: run it from a clean
  checkout of the release commit.
- Free Expo plan: the `testflight` workflow job can't submit an EAS build (`build_id`); use the
  `submit` job. 15 iOS builds per month per account; only build jobs use quota.
- Custom workflow jobs default to the `production` environment and don't run `eas-build-*` hooks:
  set `environment` and build the workspace packages explicitly (see `.eas/workflows/testflight.yml`).
- `ios/` is committed and EAS doesn't re-run prebuild, so an `app.json` setting that writes Info.plist
  (such as `ios.config.usesNonExemptEncryption`) must also be added to `ios/tarot/Info.plist` by hand.
- Release procedure and runbook: `docs/testflight_release_operations.md`.

## Upgrading the Expo SDK

- React and React Native versions move together in five places: this app, the root `resolutions`,
  and the peer and dev entries of `packages/ui`, `packages/hooks` and `packages/cards`.
- Recheck the Storybook web shims described in `packages/ui/AGENTS.md`.

## Verify

`yarn workspace tarot test` and `yarn workspace tarot build-types` are the fast loop while you edit.
`build-types` does not lint, so they are not the gate: before declaring a change done, run `yarn verify`
from the repository root (see `docs/verification-harness.md`). `yarn ios` builds and runs the app in
the iOS simulator.
