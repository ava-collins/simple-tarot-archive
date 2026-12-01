---
name: simple-tarot-documentation
description: Use when adding, moving, or linking Simple Tarot docs — README index entries, docs/ reference files, app README cross-links — or when editing agent instruction files (AGENTS.md, CLAUDE.md, skills).
---

# Simple Tarot Documentation

## Goal

Keep project documentation discoverable from the root README and mirrored into
the app or package README where a future reader naturally enters the repo.

## Link Structure

-   `README.md` is the canonical human docs index. Add new durable docs there
    under the closest section: Apps, Shared Packages, Architecture, Operations,
    or Developer Workflow.
-   Cross-cutting architecture docs belong under `README.md#architecture`, then
    should be linked from the affected app README sections.
-   App-specific implementation notes belong in that app's README. Link outward
    to the deeper `docs/` file instead of duplicating long explanations.
-   Operations runbooks belong under `README.md#operations`.
-   **`docs/` describes the system as it is now.** There is no planning section
    and no plans directory. Design rationale that stays useful after the work
    ships belongs in a subsystem doc — see
    `docs/bedrock_platform_decisions.md` for the pattern: decisions, the
    constraints behind them, and a superseded-decisions table. Do not add a
    dated plan or checkpoint file to `docs/`. Specs, plans, decision records,
    and research/review/test notes are agent working docs: write them to the
    maintainer's Obsidian vault per the user-level agent-docs rule
    (`~/.claude/bin/agent-docs-path.sh` prints the folder), never under this
    repository and never in `docs/superpowers/`.
-   Documents describing unremediated security weaknesses stay out of this
    public repository. `docs/security_baseline.md` is the public summary; detail
    lives privately.
-   Keep `CLAUDE.md`, app `AGENTS.md`, and local skills aligned when docs encode
    agent-facing conventions such as Expo SDK versions or documentation linking
    rules.

## Validation

After documentation link changes:

```sh
rg -n "new-doc-name|stale-version|old-heading" README.md apps docs .agents
git diff --check
```

For docs-only changes, code tests are usually unnecessary unless the touched doc
or plan explicitly asks for them.
