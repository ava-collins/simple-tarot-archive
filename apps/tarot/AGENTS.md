# Expo HAS CHANGED

Read the exact versioned docs at https://docs.expo.dev/versions/v58.0.0/ before writing any code.

## App shape

- `src/app/_layout.tsx` wraps the app in `AuthProvider` (`src/auth/auth-context`), which runs
  the Cognito OAuth flow through `expo-auth-session` and `expo-web-browser`.
- Readings and avatars run as Expo Server Functions. Auth, SecureStore, navigation, form state,
  and avatar display/randomization stay client-side. Contract:
  `docs/server-functions-architecture.md`.

## Verify

`yarn workspace tarot test` and `yarn workspace tarot build-types`; `yarn ios` builds and
runs the app in the iOS simulator.
