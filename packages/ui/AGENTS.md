# Expo-specific code

Before writing or changing code that imports an `expo` or `expo-*` module here, read
`apps/tarot/AGENTS.md`: it pins the Expo SDK version and the versioned docs to check.

# Storybook

- Verify with `yarn storybook` as well as `yarn build-storybook`: the dev server pre-bundles with
  esbuild, which rejects missing named exports that the Rollup build accepts.
- `.storybook/main.ts` holds web shims tied to the Expo SDK (Reanimated mock, assets-registry
  alias, esbuild stubs for two upstream files); recheck each one on every SDK upgrade.
