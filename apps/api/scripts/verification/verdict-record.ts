import type { IntentMode } from '../../src/intent/contracts';
import { INTENT_MODES } from '../../src/intent/constants';
import type { ReadingFacet } from '../../src/readings/contracts';
import { VERIFICATION_EXIT } from './constants';
import type { ReadingSignal } from './contracts';
import type { BoundsVerdict, CaseOutcome } from './evaluate-bounds';
import { isCompleteFacet } from './grade-reading-response';
import { redactSecrets } from './redact-secrets';

/**
 * What the model actually said, for a reading that did not grade `ok`.
 *
 * The counts say a facet was lost. Only the text says which one, and whether the facets that
 * survived carry the answer that belongs under their label: `facetsFrom` in the response
 * mapper pairs the lines after the summary with the analysed facets *by position* and drops
 * the tail, so a reading that answered two concerns in one line shifts every later answer up
 * under the wrong label and loses the last one. By count that is indistinguishable from a
 * concern the model simply left unanswered, and it is the worse of the two. `summary` is here
 * for the same reason: the merge can be into line one, which the facet list alone never shows.
 *
 * Both fields are optional because a `malformed` response need not carry either.
 */
export type VerdictReadingRecord = {
    summary?: string;
    facets?: ReadingFacet[];
};

export type VerdictCaseRecord = {
    caseId: string;
    expected: IntentMode;
    signal: ReadingSignal | 'infrastructure';
    detail?: string;
    intentMode?: IntentMode;
    intentFacetCount?: number;
    facetCount?: number;
    httpStatus?: number;
    reading?: VerdictReadingRecord;
};

/** The three terminal statuses a run can reach, named as the exit contract names them. */
export type RunStatus = 'pass' | 'violation' | 'inconclusive';

/**
 * What the run as a whole concluded, and the status the process exits with. This is not
 * always `result.verdict`: a run that could not measure facet breadth exits
 * `inconclusive` even though the bounds evaluation genuinely returned `pass`, and both
 * facts matter. `result` keeps the bounds verdict unaltered and this field carries the
 * status the process actually ends with, so a reader holding only the verdict file can
 * tell that the run exited 2 and why.
 */
export type RunOutcome = {
    status: RunStatus;
    /** The process exit status, so the file needs no table to be read against. */
    exitCode: number;
    /**
     * Present only when the run could not measure facet breadth. The same sentence the
     * driver writes to stderr, so the file and the terminal cannot disagree.
     */
    couldNotEvaluate?: string;
};

/**
 * The card every reading in the run was built from. A file whose purpose is judging whether
 * a reading reflects a card has to say which card: before this, the card had to be inferred
 * from `cardItemFrom` and the deck contract in `packages/cards/README.md`.
 *
 * `keywords` is the card's orientation keyword list — the only card-specific material the
 * generation prompt carries, and so the vocabulary the `ungrounded-facet` signal is measured
 * against. It is corpus content, which the verdict directory already holds now that failing
 * readings record their text, and the directory is git-ignored.
 */
export type VerdictCard = {
    cardIndex: number;
    cardName: string;
    position: string;
    reversed: boolean;
    keywords: string[];
};

export type VerdictFile = {
    startedAt: string;
    finishedAt: string;
    baseUrl: string;
    stackName: string;
    corpusVersion: string;
    card: VerdictCard;
    runs: number;
    cases: VerdictCaseRecord[];
    result: BoundsVerdict;
    runOutcome: RunOutcome;
};

/** Every key written out, so a new bounds verdict fails to compile until it is listed. */
const STATUS_FOR_VERDICT: Record<BoundsVerdict['verdict'], RunStatus> = {
    fail: 'violation',
    inconclusive: 'inconclusive',
    pass: 'pass'
};

/**
 * Combines the bounds verdict with a facet-breadth abort into the one status the run exits
 * with. A violation outranks an unmeasurability: the collapse signals are still detectable
 * at one analysed facet, so "we found a violation" must not degrade to "we could not
 * evaluate". Every other verdict -- above all a pass -- becomes inconclusive, which is what
 * the breadth guard is for. `couldNotEvaluate` is carried either way, so a violating run
 * that also failed to measure breadth still says so in its file.
 */
export function runOutcomeFrom(
    result: BoundsVerdict,
    couldNotEvaluate?: string
): RunOutcome {
    const status: RunStatus =
        couldNotEvaluate !== undefined && result.verdict !== 'fail'
            ? 'inconclusive'
            : STATUS_FOR_VERDICT[result.verdict];
    const outcome: RunOutcome = { exitCode: VERIFICATION_EXIT[status], status };

    return couldNotEvaluate === undefined ? outcome : { ...outcome, couldNotEvaluate };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

function isIntentMode(value: unknown): value is IntentMode {
    return INTENT_MODES.some(mode => mode === value);
}

/**
 * The summary and the mapped facets, named field by field. An allowlist like the record
 * around it: `id`, `label` and `text` are copied one at a time rather than spread, so a facet
 * that gains a field later cannot arrive here with it.
 *
 * The facet list is all or nothing. A list with one ragged entry is what earns a `malformed`
 * grade, whose `detail` already describes it; reproducing the entries that happen to be well
 * formed would misreport which ones the API actually returned, and the positions of what
 * remained are the whole point of recording them.
 */
function readingRecordFrom(
    body: Record<string, unknown>
): VerdictReadingRecord | undefined {
    const record: VerdictReadingRecord = {};

    if (typeof body.summary === 'string') {
        record.summary = body.summary;
    }
    if (Array.isArray(body.facets)) {
        const facets = body.facets.filter(isCompleteFacet);

        if (facets.length === body.facets.length) {
            record.facets = facets.map(({ id, label, text }) => ({ id, label, text }));
        }
    }

    return Object.keys(record).length === 0 ? undefined : record;
}

/**
 * Builds the per-case record by copying a fixed set of fields out of the response. This is an
 * allowlist: `metadata.modelId` is absent because it is never read, not because it is
 * stripped, so a field added to the response later cannot leak through here. Citations are
 * never copied.
 *
 * Reading text — `summary` and the mapped `facets`, under `reading` — is copied for every
 * reading that did not grade `ok`, because the signal says a facet was lost and only the text
 * says which one, and for every faceted case whatever it graded, because the faceted signals
 * are structural and cannot see whether a line interprets the card. So any run with a faceted
 * case in it holds model prose, which is the trade this makes: that file is not safe to paste
 * anywhere. Every string in it still passes through `redactSecrets` in `buildVerdictFile`.
 */
export function verdictCaseRecordFrom(
    outcome: CaseOutcome,
    expected: IntentMode,
    body: unknown
): VerdictCaseRecord {
    if (outcome.kind === 'infrastructure') {
        return {
            caseId: outcome.caseId,
            expected,
            signal: 'infrastructure',
            httpStatus: outcome.status
        };
    }

    const record: VerdictCaseRecord = {
        caseId: outcome.caseId,
        expected,
        signal: outcome.grade.signal
    };
    if (outcome.grade.detail !== undefined) {
        record.detail = outcome.grade.detail;
    }
    if (!isRecord(body)) {
        return record;
    }

    const metadata = body.metadata;
    if (isRecord(metadata)) {
        if (isIntentMode(metadata.intentMode)) {
            record.intentMode = metadata.intentMode;
        }
        if (typeof metadata.intentFacetCount === 'number') {
            record.intentFacetCount = metadata.intentFacetCount;
        }
    }
    record.facetCount = Array.isArray(body.facets) ? body.facets.length : 0;

    // Every faceted case records its text, passing or not. The grader is structural and
    // filler satisfies it, so a faceted case that graded `ok` is unverified rather than
    // verified until someone has read whether its lines say anything about a card — which is
    // the acceptance criterion for this feature and cannot be counted.
    if (outcome.grade.signal !== 'ok' || expected === 'faceted') {
        const reading = readingRecordFrom(body);

        if (reading !== undefined) {
            record.reading = reading;
        }
    }

    return record;
}

function redactStrings<T>(value: T): T {
    if (typeof value === 'string') {
        return redactSecrets(value) as T;
    }
    if (Array.isArray(value)) {
        return value.map(item => redactStrings(item)) as T;
    }
    if (isRecord(value)) {
        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, redactStrings(item)])
        ) as T;
    }
    return value;
}

/**
 * Assembles the verdict file and sweeps every string in it, through `cases` and `result`,
 * with `redactSecrets` as the last line of defence before it is serialized. Numbers (counts,
 * rates, bounds, statuses) are left alone: the redactor takes and returns strings only.
 */
export function buildVerdictFile(input: VerdictFile): VerdictFile {
    return redactStrings(input);
}
