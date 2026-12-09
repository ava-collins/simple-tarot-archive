import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
    CloudFormationClient,
    DescribeStacksCommand
} from '@aws-sdk/client-cloudformation';
import { createComposerBundleLoader } from '../src/composer/bundle-loader';
import { SINGLE_CARD_REQUEST_SPREAD } from '../src/composer/constants';
import type { ComposerBundleV2 } from '../src/composer/contracts';
import { createS3ArtifactReader } from '../src/composer/s3-artifact-reader';
import type { ReadingItem } from '../src/readings/contracts';
import {
    FACETED_CASE,
    GUIDANCE_CASE,
    WILDCARD_CASE,
    type VerificationCase
} from './verification/cases';
import { VERIFICATION_EXIT } from './verification/constants';
import type { CardGrounding } from './verification/contracts';
import type { CaseOutcome } from './verification/evaluate-bounds';
import { gradeReadingResponse } from './verification/grade-reading-response';
import {
    MAX_RUNS,
    parseHarnessArguments,
    type HarnessArguments
} from './verification/harness-arguments';
import { redactSecrets } from './verification/redact-secrets';
import { reportFor, writeFailureLine } from './verification/report';
import { progressLine, readingStartLine } from './verification/summary';
import {
    buildVerdictFile,
    verdictCaseRecordFrom,
    type VerdictCard,
    type VerdictCaseRecord,
    type VerdictFile
} from './verification/verdict-record';

/**
 * The live driver: the one part of the harness that spends money. It resolves the dev
 * Bedrock stack, confirms the active corpus release can produce an intent-aware reading at
 * all, spawns the API in Bedrock mode, runs the three cases, grades every response through
 * the pure judging modules and writes one verdict file.
 *
 * Two rules govern everything below.
 *
 * 1. **Nothing unredacted leaves this process.** `config.ts` prefers
 *    `BEDROCK_INFERENCE_PROFILE_ARN` over every other model source, so the ARN — which
 *    embeds the AWS account id — is in `metadata.modelId` on every response and is logged
 *    by the child on every Bedrock call. The child's output is therefore captured, never
 *    inherited, and every string printed here goes through `redactSecrets`. Everything
 *    written to the verdict file goes through `buildVerdictFile`, which is the only write
 *    path in this file.
 * 2. **A misconfigured harness must never report a regression, and must never report a
 *    pass it did not measure.** A run that silently fell back to local mode, or hit a
 *    schema-1 release, produces responses with no `intentMode` at all — twelve
 *    zero-tolerance `malformed` grades that look exactly like the defect being measured. A
 *    run whose faceted question collapses into one concern produces the opposite: `ok`
 *    grades and a bounds verdict of `pass` on an unmeasured check — and so do a run where
 *    more of them merge than the tolerated rate allows, and a run whose faceted readings
 *    all failed at 429 or 503 while the other two cases graded `ok`. All of them abort
 *    with the distinct "could not evaluate" status: see `runPreflight`,
 *    `createConfigurationGuard` and `facetBreadthAbort`. The bounds verdict is never
 *    rewritten — `runOutcomeFrom` carries the status the run exits with alongside it, into
 *    the summary's final line and into the verdict file, so neither can report a pass on a
 *    run that exits 2.
 */

const API_ROOT = resolve(__dirname, '..');

const STACK_NAME = 'SimpleTarotBedrockRag-dev';
const STACK_REGION = 'us-east-2';

/**
 * Four of these become child env overrides; `BedrockGenerationModelId` is resolved so the
 * summary can name the model the run measured, and so a stack missing it is reported as a
 * stack problem rather than as a reading failure.
 */
const REQUIRED_STACK_OUTPUTS = [
    'BedrockCorpusBucketName',
    'BedrockDataSourceId',
    'BedrockGenerationModelId',
    'BedrockInferenceProfileArn',
    'BedrockKnowledgeBaseId'
] as const;

type StackOutputName = (typeof REQUIRED_STACK_OUTPUTS)[number];
type StackOutputs = Record<StackOutputName, string>;

const CHILD_HOST = '127.0.0.1';
/** ts-node compiles the API on first start, so this is generous on purpose. */
const HEALTH_TIMEOUT_MS = 90_000;
const HEALTH_POLL_INTERVAL_MS = 250;
const HEALTH_REQUEST_TIMEOUT_MS = 2_000;
const SHUTDOWN_TIMEOUT_MS = 5_000;
/** A faceted reading is two Bedrock calls, the second with a raised token cap. */
const READING_TIMEOUT_MS = 120_000;

/** Throttling and unavailability. Infrastructure, never a bound violation. */
const INFRASTRUCTURE_STATUSES: readonly number[] = [429, 503];
const MAX_READING_ATTEMPTS = 3;
/** One delay per retry; the token bucket refills on the order of seconds. */
const RETRY_BACKOFF_MS: readonly number[] = [2_000, 8_000];

/** Retry `n` waits the `n`th delay. Past the end of the list the last one repeats. */
const backoffFor = (retry: number): number =>
    RETRY_BACKOFF_MS[retry - 1] ?? RETRY_BACKOFF_MS.at(-1) ?? 0;

const CARD_POSITION = 'present';
const CAPTURED_OUTPUT_LIMIT = 200_000;
const REPORTED_OUTPUT_LINES = 40;
const MAX_CAUSE_DEPTH = 4;
const READING_OK_STATUS = 200;
const REPORTED_BODY_LIMIT = 1_000;

const USAGE = [
    'Usage: yarn verify:live [--runs <n>] [--base-url <url>]',
    '',
    `  --runs <n>        Repetitions of the faceted case. Default 10, maximum ${MAX_RUNS}.`,
    '  --base-url <url>  Target an API already running locally instead of spawning one.',
    '',
    'Flags take a space-separated value. Every run costs real Bedrock calls against',
    `${STACK_NAME} in ${STACK_REGION}.`
].join('\n');

/** Could not evaluate. Every throw of this exits `VERIFICATION_EXIT.inconclusive`. */
class HarnessAbort extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'HarnessAbort';
    }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const describeError = (error: unknown, depth = 0): string => {
    if (!(error instanceof Error)) {
        return String(error);
    }

    const cause =
        error.cause === undefined || depth >= MAX_CAUSE_DEPTH
            ? ''
            : ` <- ${describeError(error.cause, depth + 1)}`;

    return `${error.name}: ${error.message}${cause}`;
};

/**
 * The one output path, and the only place redaction happens. A throw from the stream
 * itself is swallowed deliberately: there is nowhere left to report it, and an uncaught
 * exception exits Node with status 1, which in this harness's protocol means "bound
 * violation". A broken terminal must never manufacture a finding about the API. Losing a
 * line and keeping the earned status is the same trade the verdict-file write makes.
 */
const write = (stream: NodeJS.WriteStream, text: string): void => {
    try {
        stream.write(`${redactSecrets(text)}\n`);
    } catch {
        // The stream is gone; the exit status still carries the result.
    }
};

// --- The dev stack -------------------------------------------------------------------

async function describeStackOutputs(): Promise<Map<string, string>> {
    const client = new CloudFormationClient({ region: STACK_REGION });

    try {
        const response = await client.send(
            new DescribeStacksCommand({ StackName: STACK_NAME })
        );
        const stack = response.Stacks?.[0];

        if (!stack) {
            throw new HarnessAbort(
                `Stack ${STACK_NAME} was not found in ${STACK_REGION}.`
            );
        }

        return new Map(
            (stack.Outputs ?? []).flatMap(output =>
                output.OutputKey === undefined || output.OutputValue === undefined
                    ? []
                    : [[output.OutputKey, output.OutputValue] as [string, string]]
            )
        );
    } catch (error) {
        throw error instanceof HarnessAbort
            ? error
            : new HarnessAbort(
                  `Could not describe stack ${STACK_NAME} in ${STACK_REGION}. ${describeError(
                      error
                  )}`
              );
    } finally {
        client.destroy();
    }
}

async function resolveStackOutputs(): Promise<StackOutputs> {
    const outputs = await describeStackOutputs();
    const missing = REQUIRED_STACK_OUTPUTS.filter(name => {
        const value = outputs.get(name);

        return value === undefined || value.length === 0;
    });

    if (missing.length > 0) {
        throw new HarnessAbort(
            `Stack ${STACK_NAME} is missing required outputs: ${missing.join(', ')}.`
        );
    }

    return Object.fromEntries(
        REQUIRED_STACK_OUTPUTS.map(name => [name, outputs.get(name) ?? ''])
    ) as StackOutputs;
}

// --- Preflight: the active corpus release --------------------------------------------

type Preflight = {
    card: VerdictCard;
    corpusVersion: string;
    item: ReadingItem;
};

/**
 * The card comes from the bundle, never from a hardcoded pair: `reading-normalizer`
 * resolves the card by `cardIndex` and then requires `card.name === item.cardName`
 * exactly, so a pair that drifts from the corpus fails every reading with a 400 that
 * looks nothing like the defect being measured. Lowest index, so the choice is stable
 * across runs.
 *
 * `keywords` is the upright list because the run never reverses the card. It travels into
 * the verdict file and into the grader's grounding check, which is why it is read here
 * rather than re-derived: the words the prompt carries and the words the grade is measured
 * against have to be the same list.
 */
function verdictCardFrom(bundle: ComposerBundleV2): VerdictCard {
    const [chosen] = Object.values(bundle.cardsById)
        .filter(card => Number.isInteger(card.index) && card.name.length > 0)
        .sort((left, right) => left.index - right.index);

    if (!chosen) {
        throw new HarnessAbort(
            'The active composer bundle carries no card with a usable index and name.'
        );
    }

    return {
        cardIndex: chosen.index,
        cardName: chosen.name,
        keywords: [chosen.title, ...chosen.uprightKeywords],
        position: CARD_POSITION,
        reversed: false
    };
}

/**
 * `composeCardContexts` takes the single-card deterministic path only when
 * `bundle.schemaVersion === 2`. Against a schema-1 active release the request routes
 * through Retrieve+Converse, no intent chain runs, and no response carries `intentMode`.
 */
async function runPreflight(outputs: StackOutputs): Promise<Preflight> {
    const loader = createComposerBundleLoader({
        dataSourceId: outputs.BedrockDataSourceId,
        knowledgeBaseId: outputs.BedrockKnowledgeBaseId,
        reader: createS3ArtifactReader({
            bucketName: outputs.BedrockCorpusBucketName,
            // Explicit: the corpus bucket lives in the Bedrock region, and a client built
            // without one reaches the wrong endpoint.
            region: STACK_REGION
        })
    });

    const loaded = await loader.loadActiveBundle().catch((error: unknown) => {
        throw new HarnessAbort(
            `Could not load the active composer bundle from the corpus bucket. ${describeError(
                error
            )}`
        );
    });
    const { bundle, pointer } = loaded;

    if (bundle.schemaVersion !== 2) {
        throw new HarnessAbort(
            [
                `The active release is composer schema ${bundle.schemaVersion}, not 2, so no`,
                'single-card intent chain runs and no response would carry an intent mode.',
                `Active corpusVersion ${pointer.corpusVersion}.`
            ].join(' ')
        );
    }

    const card = verdictCardFrom(bundle);

    return {
        card,
        corpusVersion: pointer.corpusVersion,
        item: {
            cardIndex: card.cardIndex,
            cardName: card.cardName,
            position: card.position,
            reversed: card.reversed
        }
    };
}

// --- The API child process -----------------------------------------------------------

type ApiChild = {
    hasExited(): boolean;
    output(): string;
    shutDown(): Promise<void>;
};

/**
 * The child the signal handlers must reach. `runLiveCheck`'s `finally` is the only other
 * shutdown guarantee, and it is skipped by a `kill` of this process or of the wrapping
 * yarn — which would leave an Express process running in Bedrock mode, holding a port.
 */
let liveChild: ApiChild | undefined;
let interrupted = false;

/**
 * The child's output, kept past the teardown so `main`'s catch can append it to an abort
 * report. Every abort after the spawn — the configuration guard, the transport failure,
 * the health timeout — otherwise reaches the catch as a bare message while the only trace
 * of the process that actually died sits unread in the capture, and reproducing it costs
 * another paid run.
 */
let lastChildOutput: string | undefined;

/**
 * Aborted by the signal handler and combined into every reading request's signal. Killing
 * the child is not enough on its own: under `--base-url` there is no child to kill, the
 * external server keeps serving, and an in-flight reading would otherwise run to its
 * 120-second timeout — and be graded and recorded — before the loop noticed the interrupt.
 */
const interruptController = new AbortController();

const INTERRUPTED_MESSAGE = 'Interrupted before the run finished.';

/** Checked wherever the driver is about to wait, so an interrupt unwinds promptly. */
const throwIfInterrupted = (): void => {
    if (interrupted) {
        throw new HarnessAbort(INTERRUPTED_MESSAGE);
    }
};

/**
 * A sleep that returns as soon as the run is interrupted, so a Ctrl-C during an
 * eight-second backoff is not paid for in full. The rejection `timers/promises` raises on
 * abort is swallowed on purpose: `throwIfInterrupted` owns control flow, and a sleep that
 * threw an error of its own would bypass it and surface as something else.
 */
const sleepUnlessInterrupted = async (ms: number): Promise<void> => {
    try {
        await sleep(ms, undefined, { signal: interruptController.signal });
    } catch {
        // Aborted, or already aborted before the call. Either way: stop waiting.
    }
};

/**
 * Both signals get one handler each. `process.once` leaves the default behaviour restored
 * afterwards, so a second signal still kills this process outright — the escape hatch if
 * shutting the child down hangs. The flag is what unwinds the reading loop promptly: after
 * the child is gone the loop would otherwise spend its retry budget on a dead server.
 *
 * The exit status is set before the asynchronous part, and the shutdown's rejection is
 * handled rather than floated: an unhandled rejection terminates Node with status 1, and 1
 * means "bound violation" in this harness's protocol. An interrupt must never be
 * reportable as a violation.
 */
const handleShutdownSignals = (): void => {
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
        process.once(signal, () => {
            // First, so a failure anywhere after it cannot lose the status.
            process.exitCode = VERIFICATION_EXIT.inconclusive;

            try {
                interrupted = true;
                interruptController.abort();
                write(
                    process.stderr,
                    `Received ${signal}; shutting the API process down.`
                );
                void (async () => {
                    await liveChild?.shutDown();
                })().catch((error: unknown) => {
                    write(
                        process.stderr,
                        `Shutting the API process down failed. ${describeError(error)}`
                    );
                });
            } catch {
                // An uncaught exception in a signal handler exits 1, and 1 means "bound
                // violation" here. Nothing this handler does is worth a fabricated
                // finding about the API.
            }
        });
    }
};

function createOutputCapture() {
    let captured = '';

    return {
        append(chunk: string): void {
            captured = `${captured}${chunk}`.slice(-CAPTURED_OUTPUT_LIMIT);
        },
        /** Redacted here as well as at the point of printing: this text is ARN-bearing. */
        tail(): string {
            const lines = captured.split('\n').filter(line => line.trim().length > 0);

            return redactSecrets(lines.slice(-REPORTED_OUTPUT_LINES).join('\n'));
        }
    };
}

/**
 * Overrides sit above `apps/api/.env`, which the child still reads through `dotenv` and
 * which is never written: `dotenv` does not overwrite a variable already present in the
 * environment it is given.
 */
const childEnvironment = (port: number, outputs: StackOutputs): NodeJS.ProcessEnv => ({
    ...process.env,
    BEDROCK_CORPUS_BUCKET: outputs.BedrockCorpusBucketName,
    BEDROCK_DATA_SOURCE_ID: outputs.BedrockDataSourceId,
    BEDROCK_INFERENCE_PROFILE_ARN: outputs.BedrockInferenceProfileArn,
    BEDROCK_KNOWLEDGE_BASE_ID: outputs.BedrockKnowledgeBaseId,
    BEDROCK_REGION: STACK_REGION,
    BEDROCK_RUNTIME_MODE: 'bedrock',
    COMPOSER_RUNTIME_MODE: 'enabled',
    HOST: CHILD_HOST,
    PORT: String(port)
});

function spawnApi(port: number, outputs: StackOutputs): ApiChild {
    const capture = createOutputCapture();
    const child = spawn(process.execPath, ['-r', 'ts-node/register', './src/index.ts'], {
        cwd: API_ROOT,
        env: childEnvironment(port, outputs),
        // Captured, never inherited. The child logs the inference profile ARN on every
        // Bedrock call, so its own stdout must not reach this terminal unfiltered.
        // `scripts/verify.mjs` tees its children's output; that pattern is wrong here.
        stdio: ['ignore', 'pipe', 'pipe']
    });

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => capture.append(chunk));
    child.stderr?.on('data', (chunk: string) => capture.append(chunk));
    // A captured pipe that errors with no listener throws, which would take the driver
    // down and leave the child running. Recorded like the child's own 'error' instead.
    child.stdout?.on('error', (error: Error) => capture.append(describeError(error)));
    child.stderr?.on('error', (error: Error) => capture.append(describeError(error)));

    let exitCode: number | null | undefined;
    const exited = new Promise<void>(resolveExit => {
        child.once('exit', code => {
            exitCode = code;
            resolveExit();
        });
        child.once('error', (error: Error) => {
            capture.append(describeError(error));
            exitCode = null;
            resolveExit();
        });
    });

    return {
        hasExited: () => exitCode !== undefined,
        output: () => capture.tail(),
        async shutDown(): Promise<void> {
            if (exitCode !== undefined) {
                return;
            }

            child.kill('SIGTERM');
            await Promise.race([
                exited,
                sleep(SHUTDOWN_TIMEOUT_MS, undefined, { ref: false })
            ]);

            if (exitCode === undefined) {
                child.kill('SIGKILL');
                await Promise.race([
                    exited,
                    sleep(SHUTDOWN_TIMEOUT_MS, undefined, { ref: false })
                ]);
            }
        }
    };
}

async function reserveLocalPort(): Promise<number> {
    return new Promise<number>((resolvePort, rejectPort) => {
        const server = createServer();

        server.once('error', rejectPort);
        server.listen(0, CHILD_HOST, () => {
            const address = server.address();
            const port = isRecord(address) ? Number(address.port) : 0;

            server.close(closeError => {
                if (closeError) {
                    rejectPort(closeError);

                    return;
                }
                if (!Number.isInteger(port) || port <= 0) {
                    rejectPort(new Error('No local port was assigned.'));

                    return;
                }
                resolvePort(port);
            });
        });
    }).catch((error: unknown) => {
        throw new HarnessAbort(
            `Could not reserve a local port for the API child process. ${describeError(
                error
            )}`
        );
    });
}

async function isHealthy(baseUrl: string): Promise<boolean> {
    try {
        const response = await fetch(`${baseUrl}/health`, {
            signal: AbortSignal.timeout(HEALTH_REQUEST_TIMEOUT_MS)
        });

        if (!response.ok) {
            return false;
        }

        const body: unknown = await response.json();

        return isRecord(body) && body.status === 'ok';
    } catch {
        return false;
    }
}

/**
 * Neither abort message carries the child's output any more: `main`'s catch appends it to
 * every abort, so appending it here as well would print the same forty lines twice.
 */
async function waitForHealth(baseUrl: string, child?: ApiChild): Promise<void> {
    const deadline = Date.now() + HEALTH_TIMEOUT_MS;

    while (Date.now() < deadline) {
        throwIfInterrupted();
        if (child?.hasExited() === true) {
            throw new HarnessAbort(
                `The API child process exited before it served GET ${baseUrl}/health.`
            );
        }
        if (await isHealthy(baseUrl)) {
            return;
        }
        await sleepUnlessInterrupted(HEALTH_POLL_INTERVAL_MS);
    }

    throw new HarnessAbort(
        `GET ${baseUrl}/health did not answer with status ok within ${HEALTH_TIMEOUT_MS} ms.`
    );
}

// --- Running and classifying one reading ---------------------------------------------

type ReadingAttempt =
    | { kind: 'response'; status: number; body: unknown }
    | { kind: 'transport'; detail: string };

const readingRequestFor = (card: ReadingItem, question: string) => ({
    items: [card],
    question,
    spread: SINGLE_CARD_REQUEST_SPREAD
});

async function postReading(
    baseUrl: string,
    card: ReadingItem,
    question: string
): Promise<ReadingAttempt> {
    try {
        const response = await fetch(`${baseUrl}/readings`, {
            body: JSON.stringify(readingRequestFor(card, question)),
            headers: { 'content-type': 'application/json' },
            method: 'POST',
            // Both: the per-reading budget, and the interrupt, which otherwise would not
            // reach a request already in flight against a server this process did not
            // start.
            signal: AbortSignal.any([
                AbortSignal.timeout(READING_TIMEOUT_MS),
                interruptController.signal
            ])
        });
        const text = await response.text();
        let body: unknown;

        try {
            body = JSON.parse(text) as unknown;
        } catch {
            // Left undefined: a non-JSON body is graded `malformed` like any other
            // response that cannot carry the fields the contract promises.
            body = undefined;
        }

        return { body, kind: 'response', status: response.status };
    } catch (error) {
        return { detail: describeError(error), kind: 'transport' };
    }
}

/**
 * The error body, truncated and serialized, so a 400 names the cause the status alone does
 * not. `write` redacts it on the way out like every other line.
 */
const describeResponseBody = (body: unknown): string => {
    const serialized = body === undefined ? undefined : JSON.stringify(body);

    return serialized === undefined
        ? 'The response carried no JSON body.'
        : `Response body: ${serialized.slice(0, REPORTED_BODY_LIMIT)}`;
};

/**
 * Checks the first response of the run — and only the first — for the two environmental
 * causes the schema-2 preflight cannot see: an override that did not reach the child, and
 * a request that carried no question. Both produce a response with no `intentMode`, which
 * the grader calls `malformed` with zero tolerance. Crying regression at a misconfigured
 * harness is a stated failure of this check even when the API is sound, so this aborts.
 */
function createConfigurationGuard() {
    let asserted = false;

    return {
        assert(status: number, body: unknown): void {
            if (asserted) {
                return;
            }
            asserted = true;

            const metadata =
                isRecord(body) && isRecord(body.metadata) ? body.metadata : undefined;
            const failures = [
                status === READING_OK_STATUS
                    ? undefined
                    : `the response status is ${status}, not ${READING_OK_STATUS}`,
                metadata?.mode === 'bedrock'
                    ? undefined
                    : `metadata.mode is ${JSON.stringify(metadata?.mode)}, not "bedrock"`,
                metadata?.intentMode === undefined
                    ? 'metadata.intentMode is absent'
                    : undefined
            ].filter((failure): failure is string => failure !== undefined);

            if (failures.length === 0) {
                return;
            }

            throw new HarnessAbort(
                [
                    `The first reading of the run answered HTTP ${status} and is not an intent-aware`,
                    `Bedrock reading (${failures.join(
                        '; '
                    )}), so this run would measure the harness`,
                    'and not the API. A 4xx names the request: a rejected card name or question is a',
                    '400 and an unexpected 401 or 403 means the API is requiring authentication. A 500',
                    'names the API itself. On a 200, check that the BEDROCK_RUNTIME_MODE=bedrock and',
                    `COMPOSER_RUNTIME_MODE=enabled overrides reached the API process. ${describeResponseBody(
                        body
                    )}`
                ].join(' ')
            );
        }
    };
}

type CaseContext = {
    baseUrl: string;
    card: ReadingItem;
    /** The card's own words, so a faceted reading can be graded for card grounding. */
    grounding: CardGrounding;
    guard: { assert(status: number, body: unknown): void };
};

type CaseResult = { body: unknown; outcome: CaseOutcome };

/**
 * One reading, retried twice on throttling or unavailability. An exhausted
 * `BEDROCK_MAX_ATTEMPTS` budget is indistinguishable from contract drift at the HTTP
 * layer, so 429 and 503 are recorded as infrastructure rather than graded. A transport
 * failure is not: no response at all means the server is gone, and a run that kept grading
 * past that would report on a process that had stopped answering.
 */
async function runCase(
    context: CaseContext,
    verificationCase: VerificationCase
): Promise<CaseResult> {
    let infrastructureStatus = 0;
    let transportDetail = '';

    for (let attempt = 1; attempt <= MAX_READING_ATTEMPTS; attempt += 1) {
        throwIfInterrupted();
        if (attempt > 1) {
            await sleepUnlessInterrupted(backoffFor(attempt - 1));
            // Again after the sleep: an interrupt during an eight-second backoff would
            // otherwise buy one more doomed request before the loop's next check.
            throwIfInterrupted();
        }

        const result = await postReading(
            context.baseUrl,
            context.card,
            verificationCase.question
        );

        if (result.kind === 'transport') {
            transportDetail = result.detail;
            continue;
        }
        if (INFRASTRUCTURE_STATUSES.includes(result.status)) {
            infrastructureStatus = result.status;
            continue;
        }

        context.guard.assert(result.status, result.body);

        return {
            body: result.body,
            outcome: {
                caseId: verificationCase.caseId,
                grade: gradeReadingResponse(
                    result.body,
                    verificationCase.expected,
                    context.grounding
                ),
                kind: 'graded'
            }
        };
    }

    // An interrupt on the last attempt aborts the request, which reads as a transport
    // failure; saying so is less useful than saying it was interrupted.
    throwIfInterrupted();

    if (infrastructureStatus === 0) {
        throw new HarnessAbort(
            [
                `No response from POST ${context.baseUrl}/readings for case`,
                `${verificationCase.caseId} in ${MAX_READING_ATTEMPTS} attempts.`,
                transportDetail
            ].join(' ')
        );
    }

    return {
        body: undefined,
        outcome: {
            caseId: verificationCase.caseId,
            kind: 'infrastructure',
            status: infrastructureStatus
        }
    };
}

const casePlanFor = (runs: number): VerificationCase[] => [
    GUIDANCE_CASE,
    // The only case that repeats: the only one with a known statistical failure mode.
    ...Array.from({ length: runs }, () => FACETED_CASE),
    WILDCARD_CASE
];

// --- Reporting -----------------------------------------------------------------------

/**
 * The single verdict write path. `buildVerdictFile` is called here and nowhere else, and
 * nothing else in this file serializes to that directory: `caseId` and `detail` are
 * unredacted until it sweeps them, so a second write path would bypass the whole
 * redaction layer.
 *
 * Returns the failure description rather than throwing. The summary is already on screen
 * by the time this runs, and a run that cannot write its file has still earned its exit
 * code: losing twelve paid readings to an `mkdir` error would be the worse outcome.
 */
async function writeVerdictFile(
    input: VerdictFile,
    path: string
): Promise<string | undefined> {
    try {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(
            path,
            `${JSON.stringify(buildVerdictFile(input), null, 4)}\n`,
            'utf8'
        );

        return undefined;
    } catch (error) {
        return describeError(error);
    }
}

/**
 * The child's output as an abort report appends it, or nothing when no child ran or it
 * printed nothing. Already redacted by `capture.tail()` and again by `write`, so this
 * exposes nothing the harness was not already prepared to print.
 */
const childOutputReport = (): string =>
    lastChildOutput === undefined || lastChildOutput.trim().length === 0
        ? ''
        : `\n\nAPI process output (redacted):\n${lastChildOutput}`;

// --- The run -------------------------------------------------------------------------

async function runLiveCheck(args: HarnessArguments): Promise<number> {
    const startedAt = new Date().toISOString();
    const outputs = await resolveStackOutputs();
    const { card, corpusVersion, item } = await runPreflight(outputs);

    // Nothing is spawned after an interrupt that arrived during the preflight.
    throwIfInterrupted();

    const port = args.baseUrl === undefined ? await reserveLocalPort() : 0;
    const baseUrl = args.baseUrl ?? `http://${CHILD_HOST}:${port}`;
    const child = args.baseUrl === undefined ? spawnApi(port, outputs) : undefined;

    liveChild = child;

    try {
        await waitForHealth(baseUrl, child);

        const context: CaseContext = {
            baseUrl,
            card: item,
            grounding: { vocabulary: card.keywords },
            guard: createConfigurationGuard()
        };
        const plan = casePlanFor(args.runs);
        const outcomes: CaseOutcome[] = [];
        const cases: VerdictCaseRecord[] = [];

        for (const [index, verificationCase] of plan.entries()) {
            write(
                process.stdout,
                readingStartLine({
                    caseId: verificationCase.caseId,
                    index: index + 1,
                    total: plan.length
                })
            );

            const startedReadingAt = Date.now();
            const { body, outcome } = await runCase(context, verificationCase);
            const record = verdictCaseRecordFrom(
                outcome,
                verificationCase.expected,
                body
            );

            outcomes.push(outcome);
            cases.push(record);
            write(
                process.stdout,
                progressLine({
                    durationMs: Date.now() - startedReadingAt,
                    index: index + 1,
                    record,
                    total: plan.length
                })
            );
        }

        await child?.shutDown();

        const report = reportFor({
            baseUrl,
            card,
            cases,
            childOutput: child?.output(),
            corpusVersion,
            finishedAt: new Date().toISOString(),
            generationModelId: outputs.BedrockGenerationModelId,
            interrupted,
            outcomes,
            region: STACK_REGION,
            runs: args.runs,
            stackName: STACK_NAME,
            startedAt
        });

        for (const line of report.beforeWrite) {
            write(line.stream === 'stdout' ? process.stdout : process.stderr, line.text);
        }

        const writeFailure = await writeVerdictFile(report.file, report.verdictPath);

        if (writeFailure !== undefined) {
            write(process.stderr, writeFailureLine(report.verdictPath, writeFailure));
        }

        for (const line of report.afterWrite) {
            write(line.stream === 'stdout' ? process.stdout : process.stderr, line.text);
        }

        return report.exitCode;
    } finally {
        await child?.shutDown();
        // After the shutdown, so the child's dying words are in it, and before `liveChild`
        // is cleared: `main`'s catch runs after this block and has no other way to reach
        // the output of a process that has already been torn down.
        lastChildOutput = child?.output();
        liveChild = undefined;
    }
}

async function main(): Promise<number> {
    // First, and before any AWS call: `--runs 0` must cost nothing.
    const parsed = parseHarnessArguments(process.argv.slice(2));

    if (!parsed.ok) {
        write(process.stderr, `${parsed.message}\n\n${USAGE}`);

        return VERIFICATION_EXIT.usage;
    }

    handleShutdownSignals();

    try {
        return await runLiveCheck(parsed.value);
    } catch (error) {
        const message =
            error instanceof HarnessAbort ? error.message : describeError(error);

        write(process.stderr, `${message}${childOutputReport()}`);

        return VERIFICATION_EXIT.inconclusive;
    }
}

main()
    .then(code => {
        process.exitCode = code;
    })
    .catch((error: unknown) => {
        write(process.stderr, describeError(error));
        process.exitCode = VERIFICATION_EXIT.inconclusive;
    });
