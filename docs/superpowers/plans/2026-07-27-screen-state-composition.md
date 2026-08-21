# Screen State Composition Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Introduce an internal discriminated `ScreenState` molecule, migrate all repeated full-screen states to it, and remove the final custom screen-level buttons.

**Architecture:** `ScreenState` composes existing `Button` and `FeedbackText` atoms with controlled status/prompt layouts while screens retain `MobileView`, branch precedence, data, and callbacks. The existing dependency-free UI guard expands to reject direct screen `Pressable` controls, duplicated state styles, missing `ScreenState` composition, color literals, and style escape hatches.

**Tech Stack:** React 19, React Native 0.86, TypeScript 6, Storybook 10, Node.js ESM, Yarn 4

## Global Constraints

- Preserve every public screen prop, callback, branch order, user-visible string, and story state.
- Keep `ScreenState` internal; do not export it from `packages/ui/index.tsx`.
- Do not add arbitrary style, color, alignment, or child-rendering props.
- Screens remain responsible for `MobileView`.
- Full-screen statuses/prompts use `ScreenState`; inline form/content errors stay local `FeedbackText`.
- Reading-history empty state remains inside its refreshable list.
- Account avatar, claims, email, scroll layout, and optional action behavior remain unchanged.
- Remove all direct screen-level `Pressable` controls.
- Leave the completed checkpoint uncommitted for user validation.

---

### Task 1: Extend the screen composition guard

**Files:**
- Modify: `packages/ui/scripts/check-ui-atom-usage.mjs`

**Interfaces:**
- Consumes: existing `check-ui-atoms`
- Produces: screen-level composition policy and `ScreenState` source checks

- [ ] **Step 1: Add target screen definitions**

Add:

```js
const screenStateFiles = [
    'stories/screens/account-screen.tsx',
    'stories/screens/cognito-sign-in-screen.tsx',
    'stories/screens/auth-callback-screen.tsx',
    'stories/screens/sign-out-screen.tsx',
    'stories/screens/logout-callback-screen.tsx',
    'stories/screens/new-reading-screen.tsx',
    'stories/screens/reading-history-screen.tsx',
    'stories/screens/single-card-reading-screen.tsx'
];

const duplicatedScreenStylePattern =
    /\b(button|buttonText|primaryButton|signOutButton|signOutButtonText|disabledButton|pressed|mutedText|errorText)\s*:/;
```

Add `stories/molecules/screen-state.tsx` to the guarded component files so the
existing literal-color and style-escape rules apply when it exists.

- [ ] **Step 2: Add screen source checks**

Collect all `.tsx` sources under `stories/screens`; report
`custom screen button bypasses the Button atom` for `<Pressable`.

For each `screenStateFiles` entry:

- report `duplicated full-screen state style remains` when the style pattern
  matches; and
- report `screen does not compose ScreenState` when `<ScreenState` is absent.

Do not remove the existing reading-tree and atom checks.

- [ ] **Step 3: Run the guard in the red state**

Run:

```sh
yarn workspace @simpletarot/ui check-ui-atoms
```

Expected: exit 1 for Account/Cognito custom buttons, duplicated state styles,
and all eight target screens missing `ScreenState`.

---

### Task 2: Implement and document `ScreenState`

**Files:**
- Create: `packages/ui/stories/molecules/screen-state.tsx`
- Create: `packages/ui/stories/molecules/screen-state.stories.tsx`
- Create: `packages/ui/stories/molecules/screen-state.mdx`

**Interfaces:**
- Produces:

```ts
export interface ScreenStateAction {
    disabled?: boolean;
    label: string;
    onPress: () => void;
    variant?: ButtonVariant;
}

export type ScreenStateProps =
    | {
          action?: ScreenStateAction;
          kind: 'status';
          message: React.ReactNode;
          title?: string;
          tone?: FeedbackTone;
      }
    | {
          action?: ScreenStateAction;
          feedback?: React.ReactNode;
          feedbackTone?: FeedbackTone;
          kind: 'prompt';
          message?: React.ReactNode;
          title: string;
      };
```

- [ ] **Step 1: Implement the discriminated component**

Import `Button`, `FeedbackText`, their types, React, and React Native
`StyleSheet`, `Text`, and `View`.

Render the shared container with `styles.status` for status or `styles.prompt`
for prompt. Render an optional title in both kinds. For status, render:

```tsx
<FeedbackText tone={tone ?? 'muted'}>{message}</FeedbackText>
```

For prompt, render optional ordinary message text and:

```tsx
<FeedbackText tone={feedbackTone}>{feedback}</FeedbackText>
```

When action exists, render a stretched wrapper containing:

```tsx
<Button
    disabled={action.disabled}
    label={action.label}
    onPress={action.onPress}
    variant={action.variant}
/>
```

Use one monotone container with `flex: 1`, `width: '100%'`,
`justifyContent: 'center'`, `gap: 16`, `paddingHorizontal: 32`, and grey0
background. Status aligns items center; prompt stretches. Title is 30-point
bold primary text; message is 16/22 grey5 text.

- [ ] **Step 2: Add Storybook coverage**

Create `Molecules/ScreenState` stories with `tags: ['autodocs']`:

- `LoadingStatus`: muted checking-session message;
- `ErrorStatusWithAction`: error message and Try Again action;
- `Prompt`: title/body/sign-in action;
- `PromptWithFeedback`: title/body/error/sign-in action; and
- `PromptWithDisabledAction`: Cognito copy and disabled Continue action.

Use console callbacks and no style props.

- [ ] **Step 3: Add MDX documentation**

Document the status/prompt distinction, discriminated prop contract, atom
composition, default tones, centered layout, and internal-only usage. Include
canvases for all five states.

- [ ] **Step 4: Run type generation**

Run:

```sh
yarn workspace @simpletarot/ui build-types
```

Expected: exit 0.

---

### Task 3: Migrate the reading state screens

**Files:**
- Modify: `packages/ui/stories/screens/new-reading-screen.tsx`
- Modify: `packages/ui/stories/screens/new-reading-screen.stories.tsx`
- Modify: `packages/ui/stories/screens/new-reading-screen.mdx`
- Modify: `packages/ui/stories/screens/reading-history-screen.tsx`
- Modify: `packages/ui/stories/screens/reading-history-screen.stories.tsx`
- Modify: `packages/ui/stories/screens/reading-history-screen.mdx`
- Modify: `packages/ui/stories/screens/single-card-reading-screen.tsx`
- Modify: `packages/ui/stories/screens/single-card-reading-screen.stories.tsx`
- Modify: `packages/ui/stories/screens/single-card-reading-screen.mdx`

**Interfaces:**
- Consumes: `ScreenState`
- Preserves: all public props and branch precedence

- [ ] **Step 1: Migrate New Reading**

Replace auth-loading nested views with status `ScreenState` and signed-out
title/body/action composition with prompt `ScreenState`. Keep the signed-in
`KeyboardAvoidingView` and `NewReadingForm` unchanged. Remove `Button`,
`FeedbackText`, `Text`, `StyleSheet`, `theme`, and all local styles; retain
only `KeyboardAvoidingView`.

- [ ] **Step 2: Migrate Reading History**

Replace auth-loading and signed-out branches with status/prompt
`ScreenState`. Keep the populated screen header, inline `FeedbackText` error,
and `ReadingHistoryList`. Remove only state-specific action/center/status/body
styles; retain screen, header, eyebrow, title, and error spacing styles.

- [ ] **Step 3: Migrate Single Card Reading**

Replace:

- auth loading with muted status;
- signed out with prompt and Sign In action;
- generating with muted status; and
- error with error status and Try Again action.

Keep the successful `NewReading` branch. Remove all local styles and direct
Button/FeedbackText/Text/View/theme imports.

- [ ] **Step 4: Update stories and MDX**

Preserve every existing arg and story. Story metas already use autodocs.
Update docs to name `ScreenState` as the shared full-screen composition and
state explicitly that populated content and inline errors remain local.

- [ ] **Step 5: Run type generation**

Run:

```sh
yarn workspace @simpletarot/ui build-types
```

Expected: exit 0.

---

### Task 4: Migrate Account and Cognito screens

**Files:**
- Modify: `packages/ui/stories/screens/account-screen.tsx`
- Modify: `packages/ui/stories/screens/account-screen.stories.tsx`
- Modify: `packages/ui/stories/screens/account-screen.mdx`
- Modify: `packages/ui/stories/screens/cognito-sign-in-screen.tsx`
- Modify: `packages/ui/stories/screens/cognito-sign-in-screen.stories.tsx`
- Modify: `packages/ui/stories/screens/cognito-sign-in-screen.mdx`

**Interfaces:**
- Consumes: `ScreenState`, `Button`, and inline `FeedbackText`
- Preserves: `AccountScreenProps`, `CognitoSignInScreenProps`, action
  optionality, disabled condition, and loading labels

- [ ] **Step 1: Migrate Account full-screen states**

Use status ScreenState for `Checking session...`. Use prompt ScreenState for
signed out with title `Account`, current body copy, optional error feedback,
and Sign In action.

- [ ] **Step 2: Migrate Account signed-in controls**

Replace signed-in error text with `FeedbackText`. In `buttonGroup`, use
standard primary Buttons for optional Start a Reading and Reading History,
then a standard muted Button for Sign Out. Remove `Pressable` and obsolete
title/muted/error/button/sign-out/pressed styles. Retain avatar, claims, body,
label, wrapper, scroll, and group styles.

- [ ] **Step 3: Migrate Cognito**

Replace the entire local wrapper with prompt `ScreenState`, preserving:

```tsx
action={{
    disabled: !authRequestReady || isLoading,
    label: isLoading ? 'Opening...' : 'Continue',
    onPress: onContinuePress
}}
feedback={error}
kind="prompt"
message="Continue with the secure sign-in page."
title="Sign in"
```

Remove all React Native style imports and local styles.

- [ ] **Step 4: Update stories and MDX**

Preserve all Account and Cognito story variants and args; add
`tags: ['autodocs']` where absent. Update docs for shared prompt/status
composition, inline signed-in Account feedback, primary reading actions,
muted sign-out, and Cognito disabled/loading behavior.

- [ ] **Step 5: Run type generation**

Run:

```sh
yarn workspace @simpletarot/ui build-types
```

Expected: exit 0.

---

### Task 5: Migrate callback and sign-out screens

**Files:**
- Modify: `packages/ui/stories/screens/auth-callback-screen.tsx`
- Modify: `packages/ui/stories/screens/auth-callback-screen.stories.tsx`
- Modify: `packages/ui/stories/screens/auth-callback-screen.mdx`
- Modify: `packages/ui/stories/screens/sign-out-screen.tsx`
- Modify: `packages/ui/stories/screens/sign-out-screen.stories.tsx`
- Modify: `packages/ui/stories/screens/sign-out-screen.mdx`
- Modify: `packages/ui/stories/screens/logout-callback-screen.tsx`
- Modify: `packages/ui/stories/screens/logout-callback-screen.stories.tsx`
- Modify: `packages/ui/stories/screens/logout-callback-screen.mdx`

**Interfaces:**
- Consumes: prompt `ScreenState`
- Preserves: callback title precedence and all static copy

- [ ] **Step 1: Migrate Auth Callback**

Compute the current title in the same precedence order. Render prompt
ScreenState with `feedback={error}` and pass the return-to-app message only
when `error` is absent. Remove all local style and Text/View/theme imports.

- [ ] **Step 2: Migrate Sign Out and Logout Callback**

Each screen keeps `MobileView` and renders one prompt ScreenState with its
current title and message. Remove all local StyleSheet/Text/View/theme code.

- [ ] **Step 3: Update stories and MDX**

Preserve Loading, Success, Error, and static story states. Add autodocs tags
where absent. Document ScreenState composition and unchanged title/copy
contracts.

- [ ] **Step 4: Run the guard and type generation**

Run:

```sh
yarn workspace @simpletarot/ui check-ui-atoms
yarn workspace @simpletarot/ui build-types
```

Expected: both exit 0.

- [ ] **Step 5: Run focused source scans**

Run:

```sh
rg -n "<Pressable|\\b(button|buttonText|primaryButton|signOutButton|signOutButtonText|disabledButton|pressed|mutedText|errorText)\\s*:" packages/ui/stories/screens
```

Expected: no matches.

---

### Task 6: Update documentation and verify checkpoint 4

**Files:**
- Modify: `packages/ui/README.md`
- Modify: `README.md`
- Verify: all files from Tasks 1–5
- Do not commit

**Interfaces:**
- Produces: documented internal ScreenState contract and complete automated
  evidence

- [ ] **Step 1: Update package/root documentation**

Add this implementation plan beside the checkpoint-4 design under root
README Planning. In `packages/ui/README.md`, list `ScreenState` as an internal
molecule and state that full-screen statuses/prompts use it while inline and
domain-specific content stays local.

- [ ] **Step 2: Synchronize the immutable workspace**

Run:

```sh
yarn install --immutable --mode=skip-build
```

Expected: exit 0; existing peer warnings are acceptable.

- [ ] **Step 3: Run full automated verification**

Run:

```sh
yarn workspace @simpletarot/ui check-theme-colors
yarn workspace @simpletarot/ui check-ui-atoms
yarn workspace @simpletarot/ui build-types
yarn workspace @simpletarot/ui build-storybook
yarn lint
git diff --check
```

Expected: all exit 0; existing Storybook and lint warnings remain
non-blocking.

- [ ] **Step 4: Audit scope**

Confirm no `yarn.lock` change, no package export change, no removed story
state, and no changes to forms, tarot cards, reading results, or refreshable
empty-state composition.

- [ ] **Step 5: Stop for manual acceptance**

Ask the user to inspect ScreenState stories and every affected screen state,
including Account signed-in actions, Cognito disabled/loading action,
callback title/error precedence, reading branch precedence, and unchanged
inline errors/content.

Leave all changes uncommitted. Do not start checkpoint 5 until the user
confirms visual acceptance, confirms the checkpoint commit, and explicitly
authorizes continuation.
