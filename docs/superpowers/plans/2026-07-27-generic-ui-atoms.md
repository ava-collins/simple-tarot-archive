# Generic UI Atoms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace form-specific button, input, and error primitives with controlled, theme-owned `Button`, `Input`, `FeedbackText`, and `InputField` components and migrate their existing authentication/account consumers.

**Architecture:** Atoms own visual state through narrow semantic props and consume only `stories/utils/theme.tsx`; organisms retain validation and layout responsibilities. A dependency-free repository guard enforces the removal of legacy files/names, color literals, and style escape hatches, while Storybook stories and MDX pages define the supported variants.

**Tech Stack:** React 19, React Native 0.86, TypeScript 6, Storybook 10, Node.js ESM, Yarn 4

## Global Constraints

- Use the exact public names `Button`, `Input`, and `FeedbackText`, with `InputField` remaining internal.
- Delete `FormButton`, `FormInput`, `FormErrorText`, and `FormInputRow`; do not retain aliases or compatibility wrappers.
- Neutral presentation uses only `theme.colors.black`, `white`, and grey tokens; feedback may use `error`, `success`, and `warning`.
- Do not expose arbitrary `style`, `buttonStyle`, `titleStyle`, container-style, or color props.
- Keep `packages/ui` presentational: no data fetching, environment access, routes, or server actions.
- Loading labels and validation selection remain owned by organism callers.
- Preserve the current user-visible authentication and account states.
- Leave the completed checkpoint uncommitted for user validation.

---

### Task 1: Add the generic-atom source guard

**Files:**
- Create: `packages/ui/scripts/check-ui-atom-usage.mjs`
- Modify: `packages/ui/package.json`

**Interfaces:**
- Consumes: repository files under `packages/ui/stories`
- Produces: `yarn workspace @simpletarot/ui check-ui-atoms`, exiting nonzero with one line per violation

- [ ] **Step 1: Create the failing guard**

Create an ESM script that:

1. reports each existing legacy component, story, or MDX file;
2. scans `packages/ui/index.tsx` plus all `.ts`/`.tsx` files under `stories` for the identifiers `FormButton`, `FormInput`, `FormErrorText`, and `FormInputRow`;
3. scans the four new component files, when present, for hexadecimal, `rgb()`, `rgba()`, or named `black`/`white` color literals; and
4. scans the new component files for `buttonStyle`, `titleStyle`, `containerStyle`, or a declared `style` prop.

Use `readdirSync`, `readFileSync`, `statSync`, and `existsSync` from `node:fs`; resolve the package root from `import.meta.url`. Deduplicate messages with a `Set`, print `UI atom usage check passed.` on success, and otherwise print:

```text
UI atom usage check failed:
- <relative path>: <reason>
```

Add the alphabetized package script:

```json
"check-ui-atoms": "node ./scripts/check-ui-atom-usage.mjs"
```

- [ ] **Step 2: Run the guard and verify the legacy surface fails**

Run:

```sh
yarn workspace @simpletarot/ui check-ui-atoms
```

Expected: exit 1 with legacy file/name violations for the existing `form-*` components.

- [ ] **Step 3: Review the guard**

Confirm it has no third-party imports, reports paths relative to `packages/ui`, ignores story prose that merely discusses forms, and does not require new files to exist before the migration.

---

### Task 2: Implement the generic atoms and their Storybook contracts

**Files:**
- Create: `packages/ui/stories/atoms/button.tsx`
- Create: `packages/ui/stories/atoms/button.stories.tsx`
- Create: `packages/ui/stories/atoms/button.mdx`
- Create: `packages/ui/stories/atoms/input.tsx`
- Create: `packages/ui/stories/atoms/input.stories.tsx`
- Create: `packages/ui/stories/atoms/input.mdx`
- Create: `packages/ui/stories/atoms/feedback-text.tsx`
- Create: `packages/ui/stories/atoms/feedback-text.stories.tsx`
- Create: `packages/ui/stories/atoms/feedback-text.mdx`
- Delete: `packages/ui/stories/atoms/form-button.tsx`
- Delete: `packages/ui/stories/atoms/form-button.stories.tsx`
- Delete: `packages/ui/stories/atoms/form-input.tsx`
- Delete: `packages/ui/stories/atoms/form-input.stories.tsx`
- Delete: `packages/ui/stories/atoms/form-error-text.tsx`
- Delete: `packages/ui/stories/atoms/form-error-text.stories.tsx`

**Interfaces:**
- Produces:

```ts
export type ButtonVariant = 'primary' | 'secondary' | 'muted';
export type ButtonSize = 'standard' | 'compact';
export interface ButtonProps {
    accessibilityLabel?: string;
    disabled?: boolean;
    label: string;
    onPress: () => void;
    size?: ButtonSize;
    variant?: ButtonVariant;
}

export interface InputProps {
    disabled?: boolean;
    hasError?: boolean;
    keyboardType?: KeyboardType;
    label?: string;
    multiline?: boolean;
    onChangeText?: (text: string) => void;
    placeholder?: string;
    textContentType?: TextInputProps['textContentType'];
    value?: string;
}

export type FeedbackTone = 'error' | 'success' | 'warning' | 'muted';
export interface FeedbackTextProps {
    children?: React.ReactNode;
    tone?: FeedbackTone;
}
```

- [ ] **Step 1: Implement `Button`**

Use a React Native `Pressable` with `accessibilityRole="button"`,
`accessibilityState={{ disabled }}`, and the visible label as the fallback
accessibility label. Apply styles with the callback form:

```tsx
style={({ pressed }) => [
    styles.base,
    size === 'compact' ? styles.compact : styles.standard,
    styles[variant],
    pressed && !disabled ? styles.pressed : undefined,
    disabled ? styles.disabled : undefined
]}
```

Set standard height to 60 with `alignSelf: 'stretch'`; compact height to 44
with `alignSelf: 'flex-start'`. Map primary to black/white, secondary to a
transparent surface with `greyOutline` border and primary text, and muted to
`grey3`/white. Give the label centered bold typography and internal horizontal
padding. Defaults are primary, standard, and enabled.

- [ ] **Step 2: Implement `Input`**

Compose `View`, optional `Text` label, and native `TextInput`. Set
`editable={!disabled}`, `secureTextEntry={textContentType === 'password'}`,
`multiline`, `keyboardType`, and all supplied value/callback/content props.
Use theme tokens for the label, input text, white surface, grey placeholder,
neutral border, semantic error border, and disabled surface/text. A standard
input has a minimum height of 48; multiline has a minimum height of 112 and
`textAlignVertical: 'top'`. Defaults are enabled, no error, default keyboard,
and single-line.

- [ ] **Step 3: Implement `FeedbackText`**

Return `null` when children is `null`, `undefined`, `false`, or `''`. Render
all other children in a `Text` with 14-point type and 20-point line height.
Map error/success/warning/muted to `theme.colors.error`, `.success`,
`.warning`, and `.grey5`; default to error.

- [ ] **Step 4: Add stories**

Define Storybook CSF stories with `component`, `tags: ['autodocs']`, and
action callbacks:

- `Atoms/Button`: `Primary`, `Secondary`, `Muted`, `Compact`, `Disabled`.
- `Atoms/Input`: `Default`, `Error`, `Password`, `Multiline`, `Disabled`.
- `Atoms/FeedbackText`: `Error`, `Success`, `Warning`, `Muted`, `Empty`.

Use only theme-controlled props. The empty feedback story passes `children:
''`.

- [ ] **Step 5: Add MDX pages**

Each MDX page imports its story namespace, renders `<Meta of={Stories} />`, a
title and concise contract description, then `<Canvas of={Stories.Primary} />`
or the component's default/error story and `<Controls />`. Document the
supported variants and explicitly state that consumers wrap atoms for layout
rather than passing styles.

- [ ] **Step 6: Remove the legacy atom files and review**

Delete all six legacy atom implementation/story files. Confirm the new atoms
import only React, React Native, and `../utils/theme`, and expose no arbitrary
style or color prop.

---

### Task 3: Add `InputField` and migrate auth/account consumers

**Files:**
- Create: `packages/ui/stories/molecules/input-field.tsx`
- Create: `packages/ui/stories/molecules/input-field.stories.tsx`
- Create: `packages/ui/stories/molecules/input-field.mdx`
- Delete: `packages/ui/stories/molecules/form-input-row.tsx`
- Delete: `packages/ui/stories/molecules/form-input-row.stories.tsx`
- Delete: `packages/ui/stories/molecules/form-input-row.mdx`
- Modify: `packages/ui/stories/organisms/login-form.tsx`
- Modify: `packages/ui/stories/organisms/signup-form.tsx`
- Modify: `packages/ui/stories/organisms/forgot-password-form.tsx`
- Modify: `packages/ui/stories/organisms/user-account.tsx`
- Modify: the co-located `*.stories.tsx` and `*.mdx` files for those four organisms

**Interfaces:**
- Consumes: `ButtonProps`, `InputProps`, `FeedbackTone`, and `FeedbackText`
- Produces:

```ts
export interface InputFieldProps {
    feedback?: React.ReactNode;
    feedbackTone?: FeedbackTone;
    inputProps: InputProps;
}
```

- [ ] **Step 1: Implement and document `InputField`**

Render a `View` with 10-point vertical margins, spread `inputProps` into
`Input`, and render:

```tsx
<FeedbackText tone={feedbackTone}>{feedback}</FeedbackText>
```

Default `feedbackTone` to error. Add `Molecules/InputField` `Default` and
`Error` stories; the error story sets both `inputProps.hasError` and feedback
copy. Add MDX describing the molecule as presentation-only and explaining
that callers reduce validation errors to strings.

- [ ] **Step 2: Migrate `LoginForm`**

Replace both `FormInputRow` uses with `InputField`, passing
`feedback={emailError ? emailError.message : undefined}` and the equivalent
password message. Replace the top-level error `Text` with `FeedbackText`.
Replace `FormButton` with:

```tsx
<View style={styles.action}>
    <Button
        label={isLoading ? 'Logging in...' : 'Login'}
        onPress={onSubmit}
        disabled={isLoading || errors.length > 0}
    />
</View>
```

Add `action: { marginBottom: 20 }`, retain link styles, and remove the old
error-text style.

- [ ] **Step 3: Migrate `SignupForm`**

Use `InputField` for every field and pass only each matching error message.
Use `FeedbackText tone="muted"` for instructional/status copy and default
`FeedbackText` for errors. Replace `FormButton` with a primary `Button`,
preserving the existing loading/verification label logic and disabled
condition inside an `action` wrapper with 20-point bottom margin.

- [ ] **Step 4: Migrate `ForgotPasswordForm`**

Use `InputField` for the email field and pass its error message. Replace
`FormButton` with a primary `Button`, preserving its label, callback, and
disabled condition inside the same 20-point action wrapper.

- [ ] **Step 5: Migrate `UserAccount`**

Replace the reset-password control with a primary standard `Button`. Replace
logout with `<Button variant="muted" ... />`. Keep spacing in layout `View`
wrappers and delete the `logbtn` style so the organism no longer overrides
button appearance.

- [ ] **Step 6: Align organism stories and MDX**

Keep all existing story states and args. Replace prose and source references
to `FormButton`, `FormInput`, `FormErrorText`, and `FormInputRow` with the new
generic names. Ensure the docs still identify loading, validation,
verification, reset-password, and logout states.

- [ ] **Step 7: Delete legacy molecule files and review**

Delete the implementation, story, and MDX for `FormInputRow`. Search the
targeted organisms to confirm `FormError` appears only as validation data and
is never passed into a visual atom or molecule.

---

### Task 4: Publish the atom API, update documentation, and make the guard green

**Files:**
- Modify: `packages/ui/index.tsx`
- Modify: `packages/ui/README.md`
- Modify: `README.md`

**Interfaces:**
- Produces public exports for `Button`, `ButtonProps`, `ButtonVariant`,
  `ButtonSize`, `Input`, `InputProps`, `FeedbackText`,
  `FeedbackTextProps`, and `FeedbackTone`
- Keeps `InputField` internal

- [ ] **Step 1: Update public exports**

Remove the `form-error-text` export. Add explicit value and type exports from
the three new atom modules. Do not export `InputField`.

- [ ] **Step 2: Update package documentation**

In `packages/ui/README.md`, replace the legacy atom/molecule names with
`Button`, `Input`, `FeedbackText`, and `InputField`. Add the guard to the
validation block:

```sh
yarn workspace @simpletarot/ui check-theme-colors
yarn workspace @simpletarot/ui check-ui-atoms
yarn workspace @simpletarot/ui build-types
yarn workspace @simpletarot/ui build-storybook
yarn lint
```

State that atoms expose semantic variants instead of visual style overrides.
Link this implementation plan beside the approved design in the root README.

- [ ] **Step 3: Run the guard and verify it passes**

Run:

```sh
yarn workspace @simpletarot/ui check-ui-atoms
```

Expected: exit 0 and `UI atom usage check passed.`

- [ ] **Step 4: Run focused source checks**

Run:

```sh
rg -n "FormButton|FormInput|FormErrorText|FormInputRow|buttonStyle|titleStyle" packages/ui/index.tsx packages/ui/stories
rg -n "#[0-9A-Fa-f]{3,8}|rgba?\\(|['\\\"](black|white)['\\\"]" packages/ui/stories/atoms/button.tsx packages/ui/stories/atoms/input.tsx packages/ui/stories/atoms/feedback-text.tsx packages/ui/stories/molecules/input-field.tsx
```

Expected: both searches return no matches.

- [ ] **Step 5: Review the complete diff**

Confirm no hooks import remains in the new atoms/molecule, no unrelated
screen or reading-tree refactor entered checkpoint 2, and all old files are
deleted rather than wrapped.

---

### Task 5: Verify checkpoint 2 and hand off for manual acceptance

**Files:**
- Verify all files changed in Tasks 1–4
- Do not commit

**Interfaces:**
- Consumes: completed generic atom migration
- Produces: automated verification evidence and manual Storybook checklist

- [ ] **Step 1: Synchronize the immutable workspace**

Run:

```sh
yarn install --immutable --mode=skip-build
```

Expected: exit 0; existing peer-dependency warnings are acceptable.

- [ ] **Step 2: Run package guards and type generation**

Run:

```sh
yarn workspace @simpletarot/ui check-theme-colors
yarn workspace @simpletarot/ui check-ui-atoms
yarn workspace @simpletarot/ui build-types
```

Expected: all exit 0.

- [ ] **Step 3: Build Storybook**

Run:

```sh
yarn workspace @simpletarot/ui build-storybook
```

Expected: exit 0. Existing `eval`, large-chunk, and Babel deoptimization
warnings are non-blocking if no new build error appears.

- [ ] **Step 4: Run repository lint and whitespace checks**

Run:

```sh
yarn lint
git diff --check
git status --short
```

Expected: lint exits 0 with no errors; existing warnings may remain;
`git diff --check` is clean; status lists only checkpoint-2 files.

- [ ] **Step 5: Stop for user manual verification**

Ask the user to run Storybook and inspect:

- every Button variant, compact sizing, pressed state, and disabled state;
- Input default, error, password, multiline, and disabled states;
- every FeedbackText tone plus empty rendering;
- InputField default and error composition;
- Login, Signup, Forgot Password, and User Account default/loading/error states;
- the Account, Login, Signup, and Forgot Password screens that compose them.

Confirm the user should commit only after visual acceptance. Do not start the
reading/history/result refactor in checkpoint 3 until they confirm the commit
and explicitly authorize continuation.
