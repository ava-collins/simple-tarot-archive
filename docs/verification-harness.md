# Verification Harness

Two commands check the intent-aware single-card reading, and they answer different questions.

| Command | Answers | Cost | Where it runs |
|---|---|---|---|
| `yarn verify` | Does the repository build, lint and pass its tests, and is every suite still part of that run? | Free, offline | Locally and in CI on every pull request |
| `yarn verify:live` | Does the deployed Bedrock pipeline still produce well-formed, correctly routed faceted readings whose answers interpret the drawn card? | Real Bedrock spend | Locally, by hand, never in CI |

`yarn verify` is the gate. `yarn verify:live` is a measurement taken against a real model, and it
is deliberately kept out of every automated path so the cheap check can never turn into the
expensive one.

- [`yarn verify`](#yarn-verify)
- [`yarn verify:live`](#yarn-verifylive)
- [The signals and their bounds](#the-signals-and-their-bounds)
- [Exit statuses](#exit-statuses)
- [The verdict file](#the-verdict-file)
- [AWS prerequisites and cost](#aws-prerequisites-and-cost)
- [Interrupting a run](#interrupting-a-run)
- [What is not linted or typechecked](#what-is-not-linted-or-typechecked)
- [The pull request workflow](#the-pull-request-workflow)

## `yarn verify`

Defined in the root `package.json` as `node scripts/verify.mjs`; the source is
[`scripts/verify.mjs`](../scripts/verify.mjs). It runs `yarn build` and then `yarn test`, always
both: a failed build does not stop the test gate, so one run reports the failure of each gate. That
holds across the two gates, not within `yarn build`: its `yarn lint &&` stage short-circuits, so a
lint error still hides every type error in that run, and the type errors appear only after lint is
clean. Each child's
exit status is read from the child process itself, never from anything downstream of its output.
Do not pipe `yarn verify`, `yarn build` or `yarn test` through `tail` or `head`: the shell then
reports the pager's exit status instead of the gate's, which is exactly the masking this command
exists to prevent. Redirect to a file and read the file.

`yarn build` is the repository's typecheck gate: lint, then `build-types` in every workspace. ESLint
warnings do not fail it. The summary's `eslint` column prints the warning and error counts next to a
baseline of 386 held in the script as `WARNING_BASELINE`, for example
`386 warnings (baseline 386), 0 errors`; the baseline is reported, not enforced. The errors are
printed beside the warnings because a failing build and a clean one would otherwise render the same
warning count.

A **clean tree with no ESLint output reports `unknown`** (`unknown warnings (baseline 386), unknown
errors`), and that is correct: ESLint prints no summary line at all when it has nothing to say, and
the script reports `unknown` rather than fabricating a `0`. The same symptom used to be what a
`build` script that had lost its `yarn lint` stage printed, so `unknown` alone cannot tell the two
apart. The coverage guard now catches the second case separately: see check 5 below.

### The coverage guard

After both gates, the script checks that no workspace has silently dropped out of `yarn test`. The
root `test` script is `yarn workspaces foreach -A --exclude simpletarot --exclude @simpletarot/ui
run test`, and `foreach run test` skips a workspace that has no `test` script without saying so.
The guard has six checks, each catching a different way a gate can silently stop gating:

1. **A new workspace is missing from the expected set.** Any workspace not excluded must be listed
   in `EXPECTED_COVERED` in `scripts/verify.mjs` (today `api`, `infra`, `tarot`,
   `@simpletarot/cards` and `@simpletarot/hooks`), or excluded in the root `test` script. An
   expected workspace that has disappeared from the workspace list trips it too.
2. **A covered workspace declares no `test` script.** `foreach` would skip it silently.
3. **An excluded workspace gains a `test` script.** Its tests would never run under the gate.
   `@simpletarot/ui` is excluded and has no suite (verify UI work in Storybook). The root workspace
   is exempt from this check because its `test` script is the dispatcher that runs every other
   workspace's tests, so it must always exist and must always be excluded.
4. **The root `test` script's `--exclude` values drift from the script's own `EXCLUDED` constant.**
   The two are compared, not derived from one another, so changing either alone trips the guard.
5. **The root `build` script no longer runs `yarn lint`.** The script splits `build` on `&&` and
   requires one stage to equal `BUILD_LINT_STAGE` (`yarn lint`). Without the stage `yarn build` stops
   linting and the warning count reads `unknown`, which is also what a clean tree reports. The check
   looks only for the stage's presence, not its position, so `build-types && yarn lint` would still
   pass it.
6. **`apps/api/vitest.config.mjs` no longer includes `scripts/**/*.test.ts`.** That glob runs the
   verification harness's own suite. The guard otherwise works at workspace granularity: `api`
   dropping the glob loses the harness's tests (over a hundred) while `yarn test` still passes and the
   guard still reports five covered workspaces. The config is read as text, never imported; if its
   `include` array cannot be read at all, that is reported as a trip of its own.

Adding a workspace, or changing which ones are tested, is therefore a two-place edit: the root
`test` script and `scripts/verify.mjs`.

### `yarn verify` exit statuses

| Status | Meaning |
|---|---|
| 0 | Build and test passed, and the coverage guard held |
| 1 | A gate failed, or the coverage guard tripped |
| 2 | Could not evaluate coverage (workspace list or a manifest unreadable) and nothing else failed |
| 3 | Unused: the script takes no arguments |

A failed gate takes precedence: if the build fails and the guard also cannot evaluate, the status
is 1.

### `scripts/verify.mjs` is covered only by observation

Root `.mjs` files are outside every vitest config, and `eslint.config.mjs` ignores `**/*.mjs`, so
this script is untested, unlinted and untypechecked. It is not covered by the suite it runs. Its
behaviour was observed by hand instead: the happy path, a build failure not stopping the test gate,
a covered workspace losing its `test` script, an excluded workspace gaining one, exclusion drift
against the root script, and both branches of a fault inside the guard. Those observations are not
repeatable by a command. The two checks added later, the lint stage and the harness test glob, were
each observed tripping by hand the same way. A change to the script should be re-observed likewise.

## `yarn verify:live`

Defined in the root `package.json` as `yarn workspace api verify:live`, which runs
[`apps/api/scripts/live-reading-check.ts`](../apps/api/scripts/live-reading-check.ts) through
`ts-node`. It exists to catch a defect that no offline test can: a faceted question whose separate
concerns the model merges or drops. It does this against the `SimpleTarotBedrockRag-dev` stack in
`us-east-2`, in order:

1. Describes the stack with CloudFormation and requires five outputs, reporting a missing one as a
   stack problem rather than a reading failure.
2. **Preflight:** loads the active composer bundle from the corpus bucket in S3 and requires
   composer schema 2. Against a schema-1 release no intent chain runs and no response carries an
   intent mode, which would otherwise grade as a wall of `malformed` readings that look exactly
   like the defect. The card sent is read out of the loaded bundle (lowest card index), never
   hardcoded, because the request normaliser requires an exact name match against the corpus.
3. Starts the API in Bedrock mode on a free loopback port, or uses `--base-url`.
4. Sends the cases, grades every response, and evaluates the bounds.
5. Prints a summary and writes a [verdict file](#the-verdict-file). The summary's last stdout line
   states the status the run exits with.

```sh
yarn verify:live                              # 12 readings against a spawned API
yarn verify:live --runs 20                    # more faceted repetitions
yarn verify:live --base-url http://127.0.0.1:4100
```

### The cases

The questions are data in
[`apps/api/scripts/verification/cases.ts`](../apps/api/scripts/verification/cases.ts); the driver
owns the card, the spread and the repetition count. A default run sends **twelve readings**: one
`guidance`, ten `faceted` (the only case that repeats), and one `wildcard`.

Two assumptions in `cases.ts` cannot be verified offline: that the faceted question classifies as
`faceted` with **more than one** facet, and that the wildcard string routes to `wildcard`. Only a
live run can confirm either, which is why both are data rather than code. **If a first run shows
drift concentrated on one case, suspect the question before the code.**

### Flags

- `--runs <n>` is the number of faceted repetitions. Default 10, positive integer, **at most 200**.
  The cap bounds spend; it is not a technical limit, and it does not bound wall-clock time (see
  [AWS prerequisites and cost](#aws-prerequisites-and-cost)). `--runs 0` is a usage error that
  exits 3 before any AWS call, so it costs nothing.
- `--base-url <url>` targets an API that is already running, instead of spawning one.

**`--base-url` is not an offline mode and cannot be.** It skips spawning the API, but the driver
still resolves the CloudFormation stack and runs the schema-2 preflight, which reads the active
bundle from S3. It needs AWS credentials exactly like a default run. The server it targets must
itself be running in Bedrock mode with the composer enabled and must not require authentication,
or the configuration guard aborts the run.

`--base-url` must be a loopback URL (`localhost`, `127.0.0.1` or `[::1]`). The deployed dev API
sits behind a Cognito authorizer, and token handling belongs to the private corpus repository's
evaluation harness, not here. A non-loopback URL is a usage error (exit 3). A query string, a
fragment, or any credentials in the URL are usage errors too. Credentials are rejected rather than
silently stripped because the value is printed in the summary and stored in the verdict file, and
the redactor would not remove them.

### Why `--runs 1` is the wrong choice for a cheap verdict

`--runs 1` smoke-tests the harness; it does not judge the API. One faceted reading lost to a 429 or
503 means nothing about facet collapse was measured, so the run reports exit 2. That is correct,
and it makes `--runs 1` unsuitable for a cheap pass or fail.

## The signals and their bounds

Every graded response gets exactly one signal, first match winning. The grader is
[`grade-reading-response.ts`](../apps/api/scripts/verification/grade-reading-response.ts), the
bounds are in [`evaluate-bounds.ts`](../apps/api/scripts/verification/evaluate-bounds.ts), and the
constants are in [`constants.ts`](../apps/api/scripts/verification/constants.ts). Response fields
are described in
[Bedrock RAG API Integration](bedrock_rag_api_integration.md#response-contract).

| Signal | Meaning | Bound |
|---|---|---|
| `malformed` | The response lacks the fields the contract promises (no intent mode, inconsistent facet count, facets without a count, and similar) | None allowed |
| `full-collapse` | A faceted reading that fell back to a single paragraph (`intentFallback` with mode `faceted`) | None allowed |
| `partial-collapse` | A faceted reading that mapped fewer facets than the analysis found | 10% of graded readings, minimum one |
| `ungrounded-facet` | A faceted reading with a facet line that shares no word with the card's own keywords or title, or that is shorter than two sentences | 10% of graded readings, minimum one |
| `fail-open` | The classification failed open to guidance (`intentFallback` with mode `guidance`) | 10% of graded readings, minimum one |
| `routing-drift` | The reading routed to an intent mode other than the one the case expects | 10% of graded readings, minimum one |

A response that is not any of these is `ok`.

**`partial-collapse` is tolerated, not zero-tolerance, and that is deliberate.** It fires when
fewer lines came back than concerns were analysed, and what the querent sees of that is nothing:
the facet labels are never rendered — `facets` reaches
[`single-card-view.ts`](../packages/hooks/src/readings/single-card-view.ts) and no screen reads a
label — and [`response-mapper.ts`](../apps/api/src/readings/response-mapper.ts) joins the facet
texts into one block for display. So the signal mostly measures which label sits above which
answer, which nobody sees, and it is what failed both paid runs of 2026-12-08. It stays counted,
because a concern genuinely left unanswered is a coverage failure and coverage is the whole reason
the question is split up.

**`ungrounded-facet` is the only signal that reads the text, and it reads it crudely.** The driver
passes the grader the card's own words — its title and its orientation keyword list, the only
card-specific material the generation prompt carries — and a faceted reading earns the signal when
any facet line shares no word with that list, or falls short of two sentences. The two conditions
are one failure seen from two sides, told apart by `detail`: the defect it was built for was facet
lines that restated the concern with a hedging clause attached, one sentence long, with no card
content in them at all.

It is checked **before** `partial-collapse`, which inverts their severities on purpose: on the runs
of 2026-12-08 six or seven faceted readings in ten collapsed partially, so grounding placed second
would have been masked on exactly the readings most in need of it.

The single-card themes are **not** part of that vocabulary. `singleCardThemesFor` in
[`card-composer.ts`](../apps/api/src/composer/card-composer.ts) keys them on the card's arcana,
suit, number and element, so every card sharing one of those traits gets the same sentence: an
answer grounded only in a theme would read the same way had a different card of the same suit been
drawn, which is the thing being measured.

**Every other check is purely structural, and a word-overlap check is a weak proxy.** The rest of
the grader compares the number of facets the response rendered against the number the analysis
reported and checks the fields exist. `ungrounded-facet` catches a line with none of the card in
it; it cannot tell a line that *uses* a keyword from one that merely *contains* it, and a paraphrase
("a fresh start" for "new beginnings") scores zero against it. That is why it is tolerated rather
than zero-tolerance, and why a `pass` still has to be read.

**The floor-of-one rule.** The tolerated signals are allowed `max(1, floor(graded * 0.10))`
occurrences, so one occurrence is always inside the bound whatever the run size. A reading that
came back 429 or 503 is recorded as infrastructure (after up to three attempts with backoff) and is
neither graded nor counted toward `graded`. A run in which nothing was graded is inconclusive.

Two consequences follow, and neither is a bug:

- **A single routing drift on the guidance or wildcard case can never fail the run.** Each is sent
  once, so one drift is always inside the bound. That is the tolerated-drift decision applied
  consistently. It also means a permanent misclassification of either case passes silently, and the
  only place that shows is the per-case `intentMode` in the verdict file.
- **A pass can hide an unmeasured defect.** A faceted reading with `intentFacetCount <= 1` analysed
  a single facet. That is a valid analysis and can never grade as partial collapse, so a run of
  such readings would pass on exactly the defect it exists to detect. The driver guards this
  itself and reports exit 2 instead, with a tolerance:
  - If **every** graded faceted reading analysed at most one facet, the run exits 2.
  - If **more than the tolerated share** did, it exits 2. The tolerance is the same
    `max(1, floor(measured * 0.10))` rule as above, applied to the faceted readings that reported a
    facet count: one merged reading is tolerated for up to nineteen of them and two for twenty to
    twenty-nine, so with the default ten, one merged reading passes and two exit 2.
  - A merge rate **at or below** the tolerance still passes. One merged reading in ten is treated
    as noise, as one drift is, and the only place it shows is the per-case `intentFacetCount` in
    the verdict file.

**Read the per-case records on a pass, not only on a failure.** The verdict file is where
`intentMode` and `intentFacetCount` live for each reading, and the consequences above, including a
tolerated merged reading, are visible only there.

## Exit statuses

`yarn verify:live` uses four statuses, defined as `VERIFICATION_EXIT` in `constants.ts`:

| Status | Meaning |
|---|---|
| 0 | Pass: every bound held and the faceted readings measured facet collapse |
| 1 | Violation: at least one bound was exceeded |
| 2 | Inconclusive: the run could not measure what it exists to measure |
| 3 | Usage error: bad flags, rejected before any AWS call |

Exit 2 is raised by:

- a stack that is missing, unreadable, or missing required outputs;
- a preflight failure: the active bundle cannot be loaded, or is not schema 2;
- a failure to reserve a port, or an API that never answered `GET /health`;
- the configuration guard: the first reading was not an intent-aware Bedrock reading, which means
  an override did not reach the API process or the API is requiring authentication;
- a transport failure: no response at all after three attempts;
- **the facet breadth could not be measured**, which has three causes, each with its own message:
  - every graded faceted reading came back with `intentFacetCount <= 1`;
  - more of them did than the tolerated share allows (`max(1, floor(measured * 0.10))`, see
    [the signals](#the-signals-and-their-bounds));
  - no faceted reading produced a gradeable response at all, for example because every one failed
    at 429 or 503.

  One facet makes partial collapse unmeasurable, so the run is inconclusive rather than a pass.
  **Reword the faceted question in [`cases.ts`](../apps/api/scripts/verification/cases.ts) first,
  and only then suspect the classifier.** These aborts are decided after the bounds evaluation, so
  unlike the others in this list they **do write a verdict file**: see below;
- an interrupt (see [Interrupting a run](#interrupting-a-run)).

A bound violation keeps exit 1 even when the facet breadth was also unmeasurable: the more specific
news wins, and the file still records the reason. Nothing else is turned into a violation.

**Exit 2 does not mean there is no verdict file, and a verdict file does not mean a pass.** Two
different things reach exit 2:

- **An abort before the bounds are evaluated writes no file.** A stack, preflight, card, port,
  health, configuration-guard or transport abort, or an interrupt before the last reading, produces
  text on stderr and no file, and exit 2 with no file is a valid outcome.
- **A facet-breadth abort writes a file and exits 2.** The readings completed and the bounds were
  evaluated, so the file exists and its `result.verdict` is whatever the bounds said, typically
  `pass`. The run's own conclusion is in `runOutcome` (see below): `status` `inconclusive`,
  `exitCode` 2, and `couldNotEvaluate` carrying the reason.

The file is the seam an orchestrator reads results through, so it must neither assume the file
exists nor read `result.verdict` alone. Decide on `runOutcome.exitCode` (or the process's exit
status), never on `result.verdict`. The summary agrees with the file: for a breadth abort it prints a
`Could not evaluate:` block, and its last stdout line reads
`Verdict: inconclusive (exit 2) -- bounds verdict pass, but this run could not measure facet breadth`.
That line is the last on stdout except after an interrupt, which prints one more line (see
[Interrupting a run](#interrupting-a-run)).

## The verdict file

A run that reaches the bounds evaluation writes
`apps/api/.verification/live-<start time>.json`, where the start time is the run's ISO-8601 start
timestamp. The directory is git-ignored and does not exist until a live run has created it, which
is why it is described here and not linked. If the write fails, the failure is reported on stderr
and the run keeps the exit status it earned.

The file is one JSON object:

- `startedAt`, `finishedAt`, `baseUrl`, `stackName`, `corpusVersion`, `runs`;
- `card`: the card every reading in the run was built from — `cardIndex`, `cardName`, `position`,
  `reversed`, and `keywords`, the orientation keyword list the `ungrounded-facet` signal is
  measured against. A file whose purpose is judging whether a reading reflects a card has to say
  which card; before this it had to be inferred from the driver's card selection and the deck
  contract in [`packages/cards/README.md`](../packages/cards/README.md);
- `cases`: one record per reading, in the order sent, each with `caseId`, `expected`, `signal`
  (a reading signal, or `infrastructure`), and where available `detail`, `intentMode`,
  `intentFacetCount`, `facetCount`, `httpStatus` and `reading`;
- `result`: the bounds evaluation alone. `verdict` (`pass`, `fail` or `inconclusive`), `graded`,
  `infrastructure`, `counts` and `rates` per signal, `bounds`, and `violations`;
- `runOutcome`: what the run as a whole concluded and exited with. `status` (`pass`, `violation` or
  `inconclusive`, so `fail` in `result.verdict` is `violation` here), `exitCode`, and
  `couldNotEvaluate`, present only when the facet breadth could not be measured. It carries the same
  sentence the driver writes to stderr. It differs from `result.verdict` exactly when the bounds
  passed but the breadth abort turned the run inconclusive. A violating run that also failed to
  measure breadth keeps `status` `violation` and still carries `couldNotEvaluate`.

The shape is `VerdictFile` in
[`verdict-record.ts`](../apps/api/scripts/verification/verdict-record.ts). Case records are built
from an allowlist of fields, copied one at a time: citations and `metadata.modelId` are never
copied, and nothing is spread, so a field the response gains later cannot arrive here with it.

**`reading` is the one field that carries reading text.** It is present for every reading that did
not grade `ok`, and for every faceted case whatever it graded. It carries `reading.summary` and
`reading.facets` — the mapped facets as the response returned them, `id`, `label` and `text` each,
in order. The facet list is all or nothing: a ragged list is what earns `malformed`, and `detail`
describes it rather than the file reproducing the entries that happened to be well formed.

Three consequences:

- **Any run with a faceted case in it holds model prose.** That text is grounded in the private
  corpus, so a verdict file is not safe to paste into an issue, a pull request or a chat without
  reading it first. The directory is git-ignored, which stops it being committed, not shared. So
  does `card.keywords`, which is corpus content too.
- **A faceted case that graded `ok` is unverified, not verified.** Whether a facet line interprets
  the card is the acceptance criterion for the feature and only `ungrounded-facet` looks at it at
  all, crudely. The text is in the file so that judgement can be made by reading.
- **The counts alone cannot diagnose a partial collapse, which is why this field exists.** See
  [Reading a failing run](#reading-a-failing-run).

**The file is redacted, and that is load-bearing.** The inference profile ARN embeds the AWS
account id, is carried in every response, and is logged by the API on every Bedrock call. Every
string written to the verdict file passes through the redaction sweep, and every line the driver
prints goes through a single output helper that redacts; the spawned API's output is captured, not
inherited. Nothing here offers a way around either.

**The redactor is two patterns wide.** It replaces AWS ARNs and bare 12-digit account ids, such as
`123456789012`, and nothing else. Anything secret that is not one of those is unprotected by
construction, so the verdict file must never be fed a new field without asking what redacts it.
For `reading`, the answer is those same two patterns and nothing more, which is why the point above
stands: the sweep stops an ARN reaching the file, and does not make reading text safe to share.

**The limit applies to the printed child tail, which is the larger surface.** When a run aborts or
does not pass, the driver prints the last forty lines of the spawned API's output on stderr, through
the same two-pattern redactor. That child inherits the harness's whole environment, so any
`SERPAPI_API_KEY`, `AWS_SESSION_TOKEN` or Cognito secret exported in the shell is present in its
process, and none of them is an ARN or a 12-digit number. The tail is arbitrary API log output,
whereas the verdict file's fields are all literals the driver chose, so the weaker guarantee
matters more on the louder surface. The whole-branch review found no live path that prints such a
value (the API's error middleware redacts headers and restricts the AWS error fields it logs); that
is the absence of a known path, not a guarantee. Treat a pasted run log as containing whatever the
API logged.

## Reading a failing run

The signal names what went wrong. It does not say what to change, and for `partial-collapse` the
counts alone cannot tell you, because two different faults produce the same numbers.

`facetsFrom` in [`response-mapper.ts`](../apps/api/src/readings/response-mapper.ts) pairs the lines
after the summary with the analysed facets **by position**, and drops a facet with no line. So
`intentFacetCount: 3, facetCount: 2` means the generation returned three non-empty lines where four
were asked for, and that happens two ways:

- **A concern went unanswered.** The first two lines answer the first two concerns, the third
  concern has no line and is dropped. The two labels that survive are correct; one concern is
  missing from the reading with nothing marking its absence.
- **Two concerns were answered in one line.** Every later answer shifts up by one position, so a
  surviving facet carries a *label* for one concern above *text* about another, and the tail facet
  is still dropped. This is the worse fault: not a gap, a mislabelled answer.

The grader cannot distinguish them — it is structural and never reads the text (see
[The signals and their bounds](#the-signals-and-their-bounds)). `reading` is what
distinguishes them. Read `reading.summary` first: the merge can be into line one, in which case
every facet is shifted and the summary is carrying an answer. Then read each `reading.facets` entry
and ask whether its `text` answers the concern its `label` names.

**The same reading applies to a pass.** A run where the model answers every concern with three
restatements of the whole question grades `ok` on every case unless `ungrounded-facet` catches it,
and it only catches a line with none of the card's own words in it. Nothing in this harness measures
whether the facets say different things.

**For `ungrounded-facet`, read `reading.facets` against `card.keywords`.** Ask of each entry the
question the signal approximates and cannot answer: could this text have been written had a
different card been drawn? A line that names a keyword in passing and then gives general advice
satisfies the signal and fails the question.

**Fixing before reading risks trading a visible fault for an invisible one.** The grader counts
facets, so filler satisfies it: an instruction that makes the model emit the missing line will turn
the run green whether the line answers the concern or pads it. Read the text, decide which of the
two faults you have, then change the prompt in
[`prompt-builder.ts`](../apps/api/src/composer/prompt-builder.ts) — where
`FACETED_SINGLE_CARD_SYSTEM_PROMPT` already forbids joining concerns into one line, stretching the
card to cover a concern it cannot speak to, answering a listed question with guidance that would
read the same way had a different card been drawn, and spending line 1 on a listed question.

## AWS prerequisites and cost

The driver uses the default AWS credential chain, so credentials must be available to the shell
that runs it, for a principal that can:

- describe the `SimpleTarotBedrockRag-dev` CloudFormation stack in `us-east-2`;
- read the active composer bundle from the corpus bucket named by that stack's outputs (the
  preflight reads the bundle through the API's own S3 artifact reader);
- invoke the stack's application inference profile for Converse, which the spawned API does. This
  applies to `--base-url` as well, where the server you started needs it.

The dev stack must be deployed, and its active corpus release must be composer schema 2. The
spawned API also reads `apps/api/.env`, but the driver's overrides (Bedrock mode, composer enabled,
and the five stack-derived values) take precedence and the file is never written.

**Cost.** A default run is twelve readings: one guidance, ten faceted, one wildcard. A faceted
reading is two Converse calls, a classification and then a generation, so a clean default run makes
roughly 24 model calls plus the stack and S3 reads. `--runs` is capped at 200 to bound spend, not
for any technical reason.

**Retries are paid.** A reading that comes back 429 or 503 is retried, up to three attempts in all,
and each retry repeats the whole reading. A truncation 503 comes from a Converse call that
*completed* (the model ran out of tokens) and was therefore billed, and a reading that truncated
once may well truncate again. So the worst case is about **three times** the clean figure, roughly
72 model calls for a default run, not 24. What nobody has confirmed is whether a 429 throttle
rejection is billed; treat 72 as the pessimistic upper bound, not as a measured cost.

**Duration.** Each attempt has a 120-second timeout, and the two retries wait 2 and 8 seconds
(`READING_TIMEOUT_MS`, `MAX_READING_ATTEMPTS` and `RETRY_BACKOFF_MS` in
[`live-reading-check.ts`](../apps/api/scripts/live-reading-check.ts)). A reading that fails every
attempt therefore takes about six minutes (three times two minutes plus ten seconds of backoff).
Readings are sent one at a time, so the worst case for the default twelve is roughly **75 minutes**,
and at `--runs 200` (202 readings) roughly **21 hours**. A healthy run is far quicker, but nothing
bounds the total: there is deliberately no wall-clock deadline, because aborting mid-run would throw
away readings already paid for. The one way to stop early is to interrupt it, which discards the
run (see [Interrupting a run](#interrupting-a-run)). Treat `--runs 200` as a long run as well as an
expensive one.

## Interrupting a run

- **A first Ctrl-C (or SIGTERM) at any point before the last reading reports exit 2.** The driver
  shuts the API child down and writes no verdict file.
- **A Ctrl-C after the last reading keeps the exit status the run had earned** (`runOutcome.exitCode`
  in the verdict file), including exit 1 on a violation and exit 2 on a facet-breadth abort, because
  the readings were complete and the verdict file had been written before the interrupt arrived.
  The run prints a line saying so, after the verdict line, so on an interrupted run the verdict is
  not the last line of stdout.
- **A second Ctrl-C kills the driver immediately**, without waiting for the API child to shut down.
  That is deliberate: it is the escape hatch for a hanging shutdown. It can leave an orphaned
  Express process running in Bedrock mode and holding a port. To spot one:

  ```sh
  pgrep -fl 'ts-node/register ./src/index.ts'
  ```

  The child is `node -r ts-node/register ./src/index.ts` started in `apps/api`. Kill it by process
  id. Do this before the next run if the second interrupt was used.

## What is not linted or typechecked

- **Harness source is typechecked but not linted.** `apps/api/tsconfig.json` includes `scripts/**/*`,
  so `yarn build` typechecks the driver and the verification modules. `eslint.config.mjs` ignores
  `**/scripts/**`, so none of it is linted.
- **Test files are never linted, and whether they are typechecked depends on the workspace.** The
  ESLint config ignores `**/*.test.ts` and `**/*.test.tsx` repository-wide. For types,
  `apps/api/tsconfig.json`, `packages/hooks` and `packages/cards` exclude test files, so a type
  error there fails nothing. `apps/tarot` and `apps/infra` have no such exclusion, and their test
  files **are** typechecked by `yarn build`; `packages/ui` excludes only `.js` files and Storybook
  output and has no test files today. The harness tests in
  `apps/api/scripts/verification/*.test.ts` are in the first group: they run under `vitest`
  (`apps/api/vitest.config.mjs` includes `scripts/**/*.test.ts`) through `yarn workspace api test`,
  which strips types without checking them. A type error in a harness test therefore fails nothing;
  a failing assertion does. Do not carry that over to a type error in a tarot or infra test, which
  does fail `yarn build`.
- **`scripts/verify.mjs` is neither.** See above.

The guard against all three is behaviour: the tests, and the hand observations recorded for
`verify.mjs`.

## The pull request workflow

[`.github/workflows/verify.yml`](../.github/workflows/verify.yml) runs `yarn verify` on every pull
request and on manual dispatch. It mirrors the setup of the other two workflows: checkout,
Node 24 without the package-manager cache, Yarn 4.15.0 through Corepack, and
`yarn install --immutable`. It holds no AWS credentials and has no OIDC role, and it never runs the
live check, so CI cannot spend Bedrock money.

**The workflow does not gate `main` on its own.** A `pull_request` check protects a branch only
once it is marked a required status check in the GitHub repository settings: Settings, Branches,
branch protection for `main`, Require status checks to pass, and select the `verify` job. That
setting lives outside the repository and is not made or verified by anything in it. Until a
maintainer enables it, nothing stops a merge that failed `verify`, and the release workflow
([`semantic-release.yml`](../.github/workflows/semantic-release.yml)) still publishes without
running the tests: it runs `yarn build` and `yarn release` and is unchanged by design, so a flaky
test can never block publishing a version.

The workflow has also not been observed running. `yarn install --immutable` in CI needs the
lockfile change that added the CloudFormation client to `apps/api` to be committed, and the
harness was written uncommitted. The YAML parses and matches the other two workflows step for step;
that the job goes green on GitHub is unconfirmed until it first runs.
