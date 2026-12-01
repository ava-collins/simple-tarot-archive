# Simple Tarot Agent Instructions

## Repository Orientation

Read `README.md` first; it indexes every durable document. `docs/` describes the
system as built — architecture, contracts, operations, and the decisions behind
them. There is no plans directory and no planning section: design rationale that
outlives the work belongs in a subsystem doc, not a dated plan file.

Agent working documents — design specs, implementation plans, decision records,
and research, review, or test notes — never go in this repository. They live in
the maintainer's Obsidian vault, outside the repo, following the user-level
agent-docs rule (`~/.claude/rules/agent-docs.md`; resolve the folder with
`~/.claude/bin/agent-docs-path.sh`). A skill that names a repo-relative path such
as `docs/superpowers/` is overridden by that rule; `docs/superpowers/` is
git-ignored as a guard. Past specs and plans were moved there from git history.

Ignore these when gathering context — they contain no architectural information
and will waste your attention:

- `assets/` — source images and card artwork only.
- `.superpowers/` — local agent scratch state, git-ignored.
- `tools/` — git-ignored private security material; ask before assuming it exists.
- `packages/cards/src/cards/` — 84 generated SVG components. Read
  `packages/cards/README.md` for the deck-index contract instead.
- `**/dist/`, `**/CHANGELOG.md` — build output and generated release notes.

## Implementation Plan Requirements

Apply these rules whenever creating or executing a Simple Tarot implementation plan.
Write the plan (and any spec it implements) to the agent-docs vault described in
Repository Orientation, never into this repository.

### Package and Platform Boundaries

- Put reusable data fetching, resources, hooks, API clients, contracts, and non-visual orchestration in `packages/hooks`.
- Keep `packages/ui` presentational. It must not initiate network requests, import app server actions, read environment variables, or own app-specific data fetching.
- One bounded exception exists today: the `AvatarRollback` fallback inside `AccountScreen` fetches when no `avatarSlot` is injected, so Storybook can render the screen without a server. It is documented in `docs/server-functions-architecture.md`. Do not extend it or treat it as precedent.
- Keep apps such as `apps/tarot` as thin platform composition layers. Do not place reusable logic only in the mobile app when a future web app would need to reproduce it.

### UI Composition

- Compose UI from atoms to molecules to organisms to full screens.
- Treat screens as mobile screens at this stage and wrap them in the existing `MobileView` template.
- Keep shared data code independent of mobile-only presentation assumptions so future platform templates can reuse it.

### Code Design

- Prefer small, focused units with one primary responsibility.
- Prefer pure, deterministic behavior: the same input produces the same output. Isolate I/O, time, randomness, environment access, and mutable state at explicit boundaries.
- Extract common code after a second genuine use. Do not create speculative abstractions for a single call site.
- Move reusable strings to the nearest owning constants module. Use package-level constants when a value crosses package or app boundaries.

### Configuration

- Use environment variables for infrastructure configuration and secrets.
- Use `EXPO_PUBLIC_*` only for Expo values that are intentionally public and non-secret.
- Never expose credentials, tokens, or secrets through an Expo public variable.

### React 19 Data Consumption

- Prefer render-time Promise consumption with React 19 `use()`, Suspense fallbacks, and Error Boundaries when the flow can be modeled as a resource.
- Avoid new `useEffect` plus `useState` fetch loops when the React 19 resource pattern is suitable.
- Keep reusable fetching and resource creation in `packages/hooks`. Give `packages/ui` resolved data, status, resources, and callbacks through explicit interfaces.

### Checkpoints and Verification

- Divide implementation plans into small, coherent major checkpoints. Do not pause between internal test-writing, test-running, and implementation steps within one checkpoint.
- Within every checkpoint, specify exact files, interfaces, tests, implementation steps, and automated verification commands.
- After automated verification, leave the checkpoint changes uncommitted and end with concrete manual-verification instructions and an explicit stop.
- The user validates the checkpoint and commits its files. Do not create the checkpoint commit on the user's behalf unless the user explicitly requests it.
- Do not begin the next checkpoint until the user confirms validation, confirms the checkpoint commit, and explicitly authorizes continuation.

### Documentation

- Include a documentation checkpoint or explicit documentation work in the checkpoint that changes an architecture or operational contract.
- Update affected architecture docs, app/package READMEs, operations guidance, links, and agent instructions.
- Verify that documentation describes the resulting architecture and does not leave users or agents following stale paths.
