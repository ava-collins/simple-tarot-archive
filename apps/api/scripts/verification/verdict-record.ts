import type { IntentMode } from '../../src/intent/contracts';
import { INTENT_MODES } from '../../src/intent/constants';
import { VERIFICATION_EXIT } from './constants';
import type { ReadingSignal } from './contracts';
import type { BoundsVerdict, CaseOutcome } from './evaluate-bounds';
import { redactSecrets } from './redact-secrets';

export type VerdictCaseRecord = {
    caseId: string;
    expected: IntentMode;
    signal: ReadingSignal | 'infrastructure';
    detail?: string;
    intentMode?: IntentMode;
    intentFacetCount?: number;
    facetCount?: number;
    httpStatus?: number;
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

export type VerdictFile = {
    startedAt: string;
    finishedAt: string;
    baseUrl: string;
    stackName: string;
    corpusVersion: string;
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
 * Builds the per-case record by copying a fixed set of fields out of the response. This is an
 * allowlist: `metadata.modelId` is absent because it is never read, not because it is
 * stripped, so a field added to the response later cannot leak through here. No reading text,
 * summary, facet text or citations are copied either.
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
