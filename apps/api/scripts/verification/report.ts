import { join, resolve } from 'node:path';
import { evaluateBounds, type CaseOutcome } from './evaluate-bounds';
import { facetBreadthAbort, interruptedAfterReadingsLine, summaryFor } from './summary';
import {
    runOutcomeFrom,
    type VerdictCard,
    type VerdictCaseRecord,
    type VerdictFile
} from './verdict-record';

/**
 * Every decision the live driver makes after the last reading: what the run concluded,
 * what to print, in which order, and the status to exit with. Separated from the driver
 * because the driver is I/O only, and this sequence is the one part of it whose ordering
 * has already produced a defect -- a verdict file that said `pass` on a run that exited 2.
 * Pure and deterministic: the clock is injected as `finishedAt`, and nothing here writes.
 *
 * Nothing here redacts: the driver passes every line through its single `write` helper.
 */

const API_ROOT = resolve(__dirname, '..', '..');
const VERDICT_DIRECTORY = '.verification';

export type ReportStream = 'stdout' | 'stderr';
export type ReportLine = { stream: ReportStream; text: string };

export type ReportInput = {
    baseUrl: string;
    /** The card every reading in the run was built from. */
    card: VerdictCard;
    cases: VerdictCaseRecord[];
    /** `undefined` when no child was spawned, i.e. under `--base-url`. */
    childOutput: string | undefined;
    corpusVersion: string;
    /** Injected, never read from the clock in here: this function must be deterministic. */
    finishedAt: string;
    generationModelId: string;
    interrupted: boolean;
    outcomes: CaseOutcome[];
    region: string;
    runs: number;
    stackName: string;
    startedAt: string;
};

export type Report = {
    /** Emitted after the verdict write. */
    afterWrite: ReportLine[];
    /** Emitted before the verdict write, so a failed write costs the file and not the verdict. */
    beforeWrite: ReportLine[];
    exitCode: number;
    file: VerdictFile;
    verdictPath: string;
};

/** Derived before the write is attempted, so the summary can name a path that fails. */
export const verdictPathFor = (startedAt: string): string =>
    join(API_ROOT, VERDICT_DIRECTORY, `live-${startedAt}.json`);

/** The stderr line for a verdict file that could not be written. */
export const writeFailureLine = (verdictPath: string, failure: string): string =>
    `The verdict file could not be written to ${verdictPath}. ${failure}`;

export function reportFor(input: ReportInput): Report {
    const result = evaluateBounds(input.outcomes);
    // Before the summary and before the write, because both must report the status
    // this run exits with rather than the bounds verdict alone. Three causes reach it:
    // faceted readings that each raised a single concern, more of them merged to one
    // facet than the tolerated rate allows, and faceted readings that never came back
    // gradeable at all. `evaluateBounds` cannot see any of them -- it reports
    // `inconclusive` only when *nothing* graded and it does not know which case is
    // which.
    const breadthFailure = facetBreadthAbort(input.cases);
    const file: VerdictFile = {
        baseUrl: input.baseUrl,
        card: input.card,
        cases: input.cases,
        corpusVersion: input.corpusVersion,
        finishedAt: input.finishedAt,
        result,
        runOutcome: runOutcomeFrom(result, breadthFailure),
        runs: input.runs,
        stackName: input.stackName,
        startedAt: input.startedAt
    };
    const verdictPath = verdictPathFor(input.startedAt);

    // Summary first, write second: a failed write then costs the file, not the verdict.
    const beforeWrite: ReportLine[] = [
        {
            stream: 'stdout',
            text: summaryFor({
                file,
                generationModelId: input.generationModelId,
                region: input.region,
                verdictPath
            })
        }
    ];
    const afterWrite: ReportLine[] = [];

    // Not gated on the verdict alone: an unmeasured run whose other two readings
    // graded `ok` has a verdict of `pass`, and the child's output is exactly where the
    // cause of its 429s and 503s is recorded.
    if (
        input.childOutput !== undefined &&
        (result.verdict !== 'pass' || breadthFailure !== undefined)
    ) {
        afterWrite.push({
            stream: 'stderr',
            text: `API process output (redacted):\n${input.childOutput}`
        });
    }
    // Kept on stderr as well as in the summary and the file: it is the operator's cue.
    if (breadthFailure !== undefined) {
        afterWrite.push({ stream: 'stderr', text: breadthFailure });
    }
    // Every interrupt during the readings themselves unwinds through
    // `throwIfInterrupted`, so reaching here with the flag set means the whole plan
    // completed and was graded. The verdict is earned and keeps its own status; this
    // only says so, since the count comes from the records rather than from intent.
    if (input.interrupted) {
        afterWrite.push({
            stream: 'stdout',
            text: interruptedAfterReadingsLine(input.cases.length)
        });
    }

    return {
        afterWrite,
        beforeWrite,
        exitCode: file.runOutcome.exitCode,
        file,
        verdictPath
    };
}
