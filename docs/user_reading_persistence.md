# User Reading Persistence

This document captures the current authenticated user persistence flow for the
mobile reading history MVP.

## Runtime Shape

The mobile app authenticates users with Cognito and sends the Cognito access
token to the API:

```http
Authorization: Bearer <cognito-access-token>
```

The mobile app never receives DynamoDB or S3 credentials. API Gateway HTTP API
validates the Cognito JWT for deployed requests, and the Express API normalizes
the authenticated user from API Gateway/Lambda event context. Local API runs can
also validate Cognito bearer tokens directly when Cognito auth env vars are set.

## API Endpoints

-   `POST /readings`
    -   Generates a reading in local mode or Bedrock mode.
    -   Persists successful readings for authenticated users.
    -   Persists sanitized failed generation attempts for authenticated users.
    -   Updates the user's minimal profile item after successful reading saves.
-   `GET /readings`
    -   Returns only successful readings for the signed-in user.
    -   Sorts newest first through the DynamoDB sort key query.
    -   Excludes failed attempts from user-facing history.
    -   Gives each item an `entryId` (see [Saved reading ids](#saved-reading-ids)).
-   `GET /readings/:entryId`
    -   Returns one of the signed-in user's successful readings as
        `{ entryId, createdAt, question?, reading }`, where `reading` is the stored
        `ReadingResponse` exactly as saved. Nothing is regenerated.
    -   Reads with a single `GetItem` on the caller's own `pk` and the reading's `sk`.
    -   Returns `404 READING_NOT_FOUND` for a malformed id, another user's id, a
        missing item, or an item at that key that is not a successful reading.

## DynamoDB Table Shape

The user-data table uses a single-table shape:

```text
pk = USER#<cognitoSub>
sk = PROFILE
```

Profile item fields:

-   `entityType = userProfile`
-   `userId`
-   `createdAt`
-   `updatedAt`
-   `firstSeenAt`
-   `lastSeenAt`
-   `lastReadingAt`
-   `readingCount`
-   `cognitoIssuer`, when present in JWT claims

Successful reading items:

```text
pk = USER#<cognitoSub>
sk = READING#<createdAt>#<readingId>
```

Successful readings store the complete `ReadingResponse`, complete
`GeneratedReading`, original request, original `question` when provided,
`generationMetadata`, timestamps, and optional `requestId`.

### Saved reading ids

`readingId` is deterministic (`<mode>-<spread>-<cardIndexes>`), so drawing the
same card twice produces the same `readingId`. The unique identity of a saved
reading is its sort key. The API therefore exposes an opaque `entryId`: the
base64url encoding of `<createdAt>#<readingId>`, built and parsed only in
`apps/api/src/readings/persistence/reading-entry-id.ts`. Clients treat it as an
opaque string. Decoding rejects anything that is not URL-safe, lacks the `#`,
has a non-canonical ISO `createdAt`, or has a `readingId` outside
`[A-Za-z0-9_-]`, so malformed ids never reach DynamoDB. The key is always built
from the verified caller's `userId`, never from the id.

Failed generation attempts:

```text
pk = USER#<cognitoSub>
sk = READING_ATTEMPT#<createdAt>#<requestId>
```

Failed attempts store the original request/question and sanitized failure
fields. They are intentionally API/admin-only for now and are not returned by
`GET /readings`.

## API Metadata And Logs

Do not persist API metadata such as source IP, route, method, duration, or user
agent in DynamoDB reading/profile items. The API writes that request/diagnostic
metadata to the S3 API log bucket under `api-logs/`.

S3 API logs must not log authorization headers, tokens, cookies, or full raw
request bodies.

## Mobile Configuration

The mobile app needs these public values in `apps/tarot/.env.local` or the
matching EAS environment:

```sh
EXPO_PUBLIC_TAROT_API_URL=https://<api-id>.execute-api.<region>.amazonaws.com
```

Use the exact `ApiUrl` CloudFormation output from `SimpleTarotApi-<environment>`.
The current CDK API is an API Gateway HTTP API, so the URL does not include a
REST API stage path such as `/dev` unless the stack output itself includes one.

## AWS CLI Inspection

Fetch the profile item:

```sh
USER_DATA_TABLE_NAME=$(aws cloudformation describe-stacks \
  --stack-name SimpleTarotUserData-dev \
  --query "Stacks[0].Outputs[?OutputKey=='UserDataTableName'].OutputValue" \
  --output text)

COGNITO_SUB=<signed-in-user-sub>

aws dynamodb get-item \
  --table-name "$USER_DATA_TABLE_NAME" \
  --key '{
    "pk": { "S": "USER#'"$COGNITO_SUB"'" },
    "sk": { "S": "PROFILE" }
  }'
```

Inspect the whole user partition:

```sh
aws dynamodb query \
  --table-name "$USER_DATA_TABLE_NAME" \
  --key-condition-expression "pk = :pk" \
  --expression-attribute-values '{
    ":pk": { "S": "USER#'"$COGNITO_SUB"'" }
  }'
```

## Bedrock and composer metadata

The deployed development API runs in Bedrock mode with deterministic composer loading enabled.
Successful readings and failed attempts persist generation mode plus aggregate composer metadata:
composer mode, optional corpus version, and optional named-pair and whole-spread counts. They do
not persist the composed prompt, themes, facts, supports, source IDs, or rule IDs.

Explicit Knowledge Base retrieval evidence is also internal-only. It is not persisted in the
`GeneratedReading`, `ReadingResponse`, DynamoDB records, or S3 request logs. Successful Bedrock
responses preserve the public `citations` field as an empty array. Retrieval and Converse failures
persist only their sanitized public error code, message, and status with the existing aggregate
generation metadata.

Production remains composer-disabled. See
[Deterministic Composer Runtime](deterministic-composer-runtime.md) and
[Bedrock Corpus Operations](bedrock_corpus_operations.md) for the current runtime and activation
boundaries.
