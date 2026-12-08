# Simple Tarot Agent Instructions

## Workspace

Yarn 4 workspace monorepo. Each workspace has a README; `apps/api`, `apps/infra`,
`apps/tarot`, `packages/cards`, `packages/hooks`, and `packages/ui` also carry an
`AGENTS.md` with rules for work inside them.

| Workspace | Role |
|---|---|
| `apps/tarot` | Expo SDK 58 mobile app (expo-router); thin platform composition layer |
| `apps/api` | Express 5 REST API: readings, reading history, avatars; also deployed as a Lambda |
| `apps/infra` | AWS CDK v2: Cognito, Bedrock RAG, user-data, and API stacks per environment |
| `packages/hooks` | Reusable data fetching, resources, API clients, auth form hooks |
| `packages/ui` | Presentational React Native components, developed in Storybook |
| `packages/cards` | Generated tarot card SVG components |

```text
apps/tarot ── REST ──> apps/api ──> Bedrock (composer context + KB Retrieve + Converse)
                                ──> DynamoDB reading history (authenticated users)
                                ──> SerpAPI image search (GET /avatars)
```

### Commands

Scripts live in each `package.json`. The ones with non-obvious behavior:

- `yarn verify` is the gate to run before declaring any change done: `yarn build` and `yarn test`
  together, plus a check that no suite has dropped out of the run. Run it unpiped. A per-workspace
  command never ends a change; see `docs/verification-harness.md`.
- `yarn build` is the typecheck gate: lint, then `build-types` in every workspace.
- `yarn test` runs every workspace suite; `packages/ui` has none, so verify UI work
  in Storybook (`yarn storybook`).
- `yarn workspace <name> test` runs one suite. Workspace names: `tarot`, `api`,
  `infra`, `@simpletarot/hooks`, `@simpletarot/ui`, `@simpletarot/cards`.

### Environment files

Each workspace that needs env values ships an example file beside the real one;
copy it before running locally. Real env files stay out of git.

- `apps/api/.env` — auth mode, Bedrock settings, DynamoDB table, S3 log bucket.
- `apps/infra/.env.dev`, `apps/infra/.env.prod` — CDK config; see `apps/infra/AGENTS.md`.
- `apps/tarot/.env.local` — `EXPO_PUBLIC_*` values only: API URL, Cognito endpoints.
- `packages/cards/.env` — `CARD_SVG_SOURCE_DIR`, needed only to regenerate card artwork.

### Commits

Never commit before the maintainer has manually reviewed the change. Leave work
uncommitted, describe what changed and how to check it, and create a commit only
when the maintainer asks for one after that review. This covers every workspace,
every branch, and amend, rebase, and squash commits as well as new ones. For
Claude Code, `.claude/hooks/confirm-git-commit.sh` enforces it: every
commit-creating git command asks first.

Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`), enforced by commitlint.
semantic-release derives each workspace's version from them; the
`simple-tarot-semantic-release` skill covers the details.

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
git-ignored as a guard.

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
- Keep `packages/ui` presentational: it renders the data, status, resources, and callbacks it receives through props. Network requests, server actions, environment variables, and app data fetching belong in `packages/hooks` or the app.
- One bounded exception exists today: the `AvatarRollback` fallback inside `AccountScreen` fetches when no `avatarSlot` is injected, so Storybook can render the screen without a server. It is documented in `docs/mobile-data-access.md#the-avatarslot-pattern`. It is a one-off: route every new UI data need through `packages/hooks`.
- Keep apps such as `apps/tarot` as thin platform composition layers. Logic a future web app would also need belongs in a shared package.

### UI Composition

- Compose UI from atoms to molecules to organisms to full screens.
- Treat screens as mobile screens at this stage and wrap them in the existing `MobileView` template.
- Keep shared data code independent of mobile-only presentation assumptions so future platform templates can reuse it.

### Code Design

- Prefer small, focused units with one primary responsibility.
- Prefer pure, deterministic behavior: the same input produces the same output. Isolate I/O, time, randomness, environment access, and mutable state at explicit boundaries.
- Extract common code after a second genuine use.
- Move reusable strings to the nearest owning constants module. Use package-level constants when a value crosses package or app boundaries.

### Configuration

- Use environment variables for infrastructure configuration and secrets.
- Use `EXPO_PUBLIC_*` only for Expo values that are intentionally public and non-secret.
- Never expose credentials, tokens, or secrets through an Expo public variable.

### React 19 Data Consumption

- Prefer render-time Promise consumption with React 19 `use()`, Suspense fallbacks, and Error Boundaries when the flow can be modeled as a resource.
- Keep reusable fetching and resource creation in `packages/hooks`. Give `packages/ui` resolved data, status, resources, and callbacks through explicit interfaces.

### Checkpoints and Verification

- Divide implementation plans into small, coherent major checkpoints. Within one checkpoint, run test-writing, test-running, and implementation straight through.
- Within every checkpoint, specify exact files, interfaces, tests, implementation steps, and automated verification commands.
- After automated verification, leave the checkpoint changes uncommitted and end with concrete manual-verification instructions and an explicit stop.
- The user validates the checkpoint and commits its files, following the review-before-commit rule under [Commits](#commits).
- Begin the next checkpoint only after the user confirms validation and the commit and authorizes continuation.

### Documentation

- Include a documentation checkpoint or explicit documentation work in the checkpoint that changes an architecture or operational contract.
- Update affected architecture docs, app/package READMEs, operations guidance, links, and agent instructions.
- Verify that documentation describes the resulting architecture and that every path, command, and link it names still exists.
