# @simpletarot/ui

-   [Overview](#overview)
-   [Contents](#contents)
-   [Components](#components)
-   [Storybook](#storybook)
-   [Validation](#validation)
-   [Changelog](#changelog)

## Overview

This package provides the Storybook-driven React Native presentation layer
shared by the mobile app: screens, organisms, molecules, and atoms for account
auth and tarot reading flows.

## Contents

`stories/atoms` provides visual primitives such as `Card`, `CardDeck`,
`CardDeal`, `Background`, `StartArrow`, `AvatarDisplay`, `AvatarRollback`,
`Button`, `Input`, `FeedbackText`, and `PressableSurface` (makes a composed
surface such as `ReadingListCard` tappable).

`stories/molecules` combines atoms into focused rows and cards such as
`InputField`, `ScreenState`, `QuickNav`, `ReadingListCard`, and `ShuffleCard`.

`stories/organisms` owns compound sections, forms, and lists such as
`LoginForm`, `SignupForm`, `ForgotPasswordForm`, `UserAccount`, `Shuffle`,
`DealCards`, `NewReading`, `ReadingHistoryList`, and `NewReadingForm`.

`stories/screens` provides the top-level mobile screens. Twelve are exported and
consumed by `apps/tarot`: `AccountScreen`, `LoginScreen`, `SignupScreen`,
`CognitoSignInScreen`, `AuthCallbackScreen`, `SignOutScreen`,
`LogoutCallbackScreen`, `ReadingHistoryScreen`, `NewReadingScreen`,
`SingleCardReadingScreen`, `SingleCardResultScreen`, and `SavedReadingScreen`.
The two single-card screens are the MVP reading flow, and `SavedReadingScreen`
reopens a saved reading from history by wrapping `SingleCardResultScreen`; see
[the app's reading flows](../../apps/tarot/README.md#reading-flows).

`ForgotPasswordScreen` and `HomeScreen` also live here but are **not exported**
from `index.tsx`, so the app cannot reach them. They exist in Storybook only.
Exporting either one is what makes it available to `apps/tarot`.

`stories/templates` provides `MobileView`, the shared screen layout wrapper.

## Components

Components are organized by atomic design level (atoms -> molecules ->
organisms -> screens -> templates) and documented in Storybook alongside their
stories (`*.stories.tsx`) and usage docs (`*.mdx`). Every changed or new
component should keep both files beside the component.

Storybook paths distinguish active mobile app components from older development
surfaces and rollback paths. Components in the tarot app dependency chain keep
their direct element paths, such as `Screens/AccountScreen` or
`Atoms/AvatarDisplay`. Components kept for same-day rollback use a `Rollback`
suffix and `Element/Rollback/ComponentRollback` path. Storybook-only components
that are not yet implemented in the app use `Element/Dev/Component`.

### Export surface is the app boundary

`index.tsx` exports **19 runtime values**, and that list is deliberately much
smaller than the component tree: `MobileView`; the `AvatarDisplay`, `Button`,
`FeedbackText`, and `Input` atoms; the `QuickNav` molecule; eleven screens; and
`theme` plus `colors`. Matching `*Props` types are exported alongside.

**No organism is exported, and neither are the card atoms** — `Card`,
`CardDeck`, `CardDeal`, `Shuffle`, `DealCards`, and the forms are reachable only
from inside this package and from Storybook. That is the intended boundary: the
app composes screens, not parts of screens. If `apps/tarot` needs something
smaller, the question to answer first is whether the composition belongs in a
screen here instead.

Adding a screen therefore means three things, not one: the component, an entry
in `index.tsx`, and the `*.stories.tsx` plus `*.mdx` that
`scripts/check-story-coverage.mjs` requires.

`index.tsx` re-exports the screens and shared atoms consumed by `apps/tarot`. Molecules, organisms, and most atoms are internal building blocks composed by screens rather than exported directly — import components from `@simpletarot/ui` rather than reaching into `stories/`.

Atoms expose controlled semantic variants and states instead of arbitrary
visual style overrides. Consumers own surrounding layout with wrapper views;
the atoms own their colors, typography, borders, sizing, pressed state, and
disabled state.

Reading, history, and result trees compose their generic actions, question
entry, errors, and loading feedback from these atoms. Tarot cards, decks,
reading content, result containers, and pull-to-refresh remain
domain-specific composition.

Full-screen loading, signed-out, retry, callback, and informational states use
the internal `ScreenState` molecule. Inline form/content feedback and
domain-specific empty states remain local to their owning composition.

Screens are mobile screens and should use the shared `MobileView` template.
They compose typed props, hooks from `@simpletarot/hooks/client`, server-safe
types/constants from `@simpletarot/hooks/server`, and card components from
`@simpletarot/cards` with the atoms/molecules/organisms in this package.

### Design-system colors

Components consume colors through `stories/utils/theme.tsx`. Neutral
presentation uses the theme's black, white, and grey tokens; errors, success,
and warnings use their semantic theme tokens. Component-level color literals
are not part of the UI contract.

## Storybook

```sh
yarn workspace @simpletarot/ui storybook       # dev server on port 6006
yarn workspace @simpletarot/ui build-storybook # static build
```

Live component reference:
[Storybook UI Component Library](https://ava-collins.github.io/simple-tarot/)

Built and deployed to GitHub Pages by the
[Build and Deploy](https://github.com/ava-collins/simple-tarot/actions/workflows/sb.yml)
workflow.

## Validation

This package has no test suite and is excluded from `yarn test`. After changing a component, validate through Storybook and type checking:

```sh
yarn workspace @simpletarot/ui check-theme-colors
yarn workspace @simpletarot/ui check-ui-atoms
yarn workspace @simpletarot/ui check-story-coverage
yarn workspace @simpletarot/ui build-types
yarn workspace @simpletarot/ui build-storybook
yarn lint
```

### How the interaction tests actually run

Fifteen story files carry `play` functions, and `stories/tests` holds three
dedicated screen suites (login, signup, forgot-password) that drive the forms
with `userEvent` and assert against the shared `errorMessages` from
`@simpletarot/hooks`. `stories/tests/force-reload-decorator.ts` forces a full
page reload through `sessionStorage` so each play function starts from a clean
mount.

**There is no test runner wired up for these.** No Vitest addon or
`test-runner` is configured, and root `yarn test` excludes this workspace
entirely. They execute when a story is opened in the Storybook UI, or in CI by
driving Storybook itself — not through any `yarn test` invocation. Treat them
as executable documentation that a human or a browser must open.

### What the guard scripts do and do not catch

`check-story-coverage.mjs` validates against a **hardcoded list** of components
and their required story variants, so it verifies the components it knows about
rather than discovering new ones. A component added without being registered in
that script passes. `stories/atoms/the-spread.tsx` is the current example — it
has neither a `.stories.tsx` nor an `.mdx`, and all three guards still pass.
When adding a component, add it to the script as well.

None of the three guards runs as part of root `yarn build` or `yarn test`. They
must be invoked explicitly, as above.

Fallback background gradients and tarot/card visuals are intentional domain
exceptions. Ordinary controls, text, borders, and fixtures must use theme
tokens.

## Changelog

Generated by [semantic-release](https://github.com/semantic-release/semantic-release) and [conventional commits](https://github.com/conventional-changelog/conventional-changelog/tree/master/packages/conventional-changelog-conventionalcommits) analyzer to generate notes and semver increments via git commit messages.

[Changelog](./CHANGELOG.md)
