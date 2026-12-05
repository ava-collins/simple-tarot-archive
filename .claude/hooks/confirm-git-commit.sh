#!/usr/bin/env bash
# PreToolUse hook (Bash): make every commit-creating git command ask the maintainer first.
# Enforces the review-before-commit rule in AGENTS.md#commits. A false positive only
# costs an extra prompt; a miss would let a commit through unreviewed.
set -euo pipefail

command="$(jq -r '.tool_input.command // ""')"

if printf '%s' "$command" | grep -Eq '(^|[^[:alnum:]_-])git([[:space:]][^;&|]*)?[[:space:]](commit|rebase|cherry-pick|revert|merge|am)([[:space:]]|$)'; then
    jq -n '{
        hookSpecificOutput: {
            hookEventName: "PreToolUse",
            permissionDecision: "ask",
            permissionDecisionReason: "AGENTS.md#commits: commits need the maintainer'"'"'s manual review first. Approve only if you have reviewed this change and asked for the commit."
        }
    }'
fi
