# Schema 2 Topic Tags Compatibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the API consumer accept strictly validated schema-2 legacy theme `topicTags`.

**Architecture:** Keep bundle validation version-aware. Schema 1 retains its existing exact legacy
theme shape; schema 2 requires `topicTags: string[]`, validates it at the artifact boundary, and
does not use it during composition.

**Tech Stack:** TypeScript, Vitest, Yarn workspaces

## Global Constraints

- Preserve schema-1 rollback compatibility.
- Reject unknown fields and malformed topic tags.
- Do not render topic tags into prompts, logs, resolved context, or responses.
- Leave the checkpoint uncommitted for user validation.
- Do not deploy or mutate AWS resources.

---

### Task 1: Schema-2 legacy theme compatibility

**Files:**
- Modify: `apps/api/src/composer/test-fixture.ts`
- Modify: `apps/api/src/composer/artifact-validator.test.ts`
- Modify: `apps/api/src/composer/artifact-validator.ts`
- Modify: `apps/api/src/composer/contracts.ts`
- Modify: `docs/deterministic-composer-runtime.md`

**Interfaces:**
- Consumes: `parseComposerBundle(value, expectedCorpusVersion, expectedSchemaVersion)`
- Produces: version-aware legacy theme validation requiring `topicTags: string[]` in schema 2

- [ ] **Step 1: Add schema-2 topic tags to the sanitized fixture and a malformed-value regression test**

- [ ] **Step 2: Run the focused validator test and confirm the valid schema-2 bundle fails because `topicTags` is not accepted**

Run: `yarn workspace api test src/composer/artifact-validator.test.ts`

Expected: FAIL in the complete sanitized v2 consumer bundle acceptance test.

- [ ] **Step 3: Add the minimal version-aware contract validation**

Pass the expected schema version into legacy theme validation, require `topicTags` only for schema
2, validate it as a string array, and represent its versioned presence in the consumer type.

- [ ] **Step 4: Document the private validated field**

Update the consumer compatibility section to state that schema-2 legacy theme topic tags are
validated but never composed or rendered.

- [ ] **Step 5: Run checkpoint verification**

Run:

```sh
yarn workspace api test src/composer/artifact-validator.test.ts
yarn workspace api test
yarn workspace api build-types
git diff --check
git status --short
```

Expected: all commands exit zero; only checkpoint files are modified and remain uncommitted.
