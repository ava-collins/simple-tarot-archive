# Schema 2 Topic Tags Compatibility Design

## Goal

Allow the development API to load the currently active schema-2 composer bundle while preserving
strict versioned artifact validation and schema-1 rollback compatibility.

## Design

Schema-2 legacy theme fragments include `topicTags`, while schema-1 fragments do not. The consumer
will require an exact `topicTags` string array for schema 2, continue requiring the existing exact
field set for schema 1, and reject malformed or cross-version shapes.

The field is private artifact metadata. It is validated during bundle loading but is not rendered
into prompts, resolved reading context, logs, or public responses.

## Verification

The artifact-validator fixture and tests will cover a valid schema-2 bundle with topic tags and a
malformed topic-tag value. Focused tests, the full API suite, and API type checking must pass.

No deployment or AWS mutation is part of this checkpoint.
