import { READING_SIGNALS, TOLERATED_SIGNAL_RATE } from './constants';
import { toleratedCount } from './evaluate-bounds';
import type { VerdictCaseRecord, VerdictFile } from './verdict-record';

/**
 * Everything the live driver prints, as pure functions over the records it already holds.
 * Separated from the driver because the driver is I/O only and these are the one part of
 * it that would otherwise first run during a paid Bedrock run.
 *
 * Nothing here redacts: the driver passes every string returned from this module through
 * its single `write` helper, which is where redaction belongs.
 */

const COLUMNS = [20, 8, 10, 8];
const LABEL_WIDTH = 19;

export const asPercentage = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

const row = (cells: string[]): string =>
    cells
        .map((cell, index) => cell.padEnd(COLUMNS[index] ?? 0))
        .join('')
        .trimEnd();

const field = (label: string, value: string): string =>
    `  ${label.padEnd(LABEL_WIDTH)}${value}`;

const plural = (count: number, noun: string): string =>
    `${count} ${noun}${count === 1 ? '' : 's'}`;

const statusList = (statuses: number[]): string =>
    statuses.length === 0 ? 'no HTTP status' : `HTTP ${statuses.join(', ')}`;

// --- Facet breadth -------------------------------------------------------------------

export type FacetBreadth = {
    /** Every faceted case the run sent, whether or not it came back gradeable. */
    attempted: number;
    /** `intentFacetCount` of every graded faceted reading that reported one. */
    counts: number[];
    /** How many of those analysed a single facet or none at all. */
    merged: number;
    /** `max(1, floor(measured * 0.1))` -- the project's tolerated-rate rule. */
    mergedTolerance: number;
    /** True when at least one was measured and none raised more than a single facet. */
    collapsed: boolean;
    /** True when more merged than the tolerance allows. Implied by `collapsed`. */
    mergedBeyondTolerance: boolean;
    /** True when faceted readings were attempted and none reported a facet count. */
    unmeasured: boolean;
    mean: number;
};

const isFaceted = (record: VerdictCaseRecord): boolean => record.expected === 'faceted';

/**
 * A faceted reading that analysed exactly one facet is a *valid* analysis — the intent
 * validator rejects `faceted` only at zero facets — and it can never be graded
 * `partial-collapse`, because the grader compares mapped facets against analysed ones and
 * one of one is complete. So a classifier that merges this case's separate asks into a
 * single concern grades `ok` every time and the run passes green on exactly the collapse
 * this harness exists to measure.
 *
 * Two concepts, not one. `collapsed` is *every* measured reading merged, which is a wrong
 * question or a dead classifier. `mergedBeyondTolerance` is *more than the tolerated rate*
 * merged, which is the classification-stage defect: three of ten merged says the same
 * thing about the classifier as three of ten collapsed generations say about the
 * generator, and a guard that only fired at ten of ten tolerated nine. The tolerance is
 * the project's own `max(1, floor(n * 0.1))` rule, so one merged reading among ten stays
 * noise, as it was always meant to.
 *
 * `unmeasured` closes the other half of the same hole, and it is the worse one.
 * `evaluateBounds` reports `inconclusive` only when *nothing* graded, and it deliberately
 * cannot tell one case from another — so a run whose faceted readings all failed at 429 or
 * 503 while the guidance and wildcard readings graded `ok` has two graded responses, no
 * violations, and a verdict of `pass`. That run measured nothing whatsoever about facet
 * collapse. The faceted reading is the token-heaviest generation in the plan and a
 * truncated generation surfaces here as a 503, so it is not a remote possibility; a single
 * `fail-open`, which carries no facet count, reaches it too.
 */
export function facetBreadthFrom(cases: VerdictCaseRecord[]): FacetBreadth {
    const faceted = cases.filter(isFaceted);
    const counts = faceted.flatMap(record =>
        record.signal !== 'infrastructure' && record.intentFacetCount !== undefined
            ? [record.intentFacetCount]
            : []
    );
    const total = counts.reduce((sum, count) => sum + count, 0);
    const merged = counts.filter(count => count <= 1).length;
    const mergedTolerance = toleratedCount(counts.length, TOLERATED_SIGNAL_RATE);

    return {
        attempted: faceted.length,
        collapsed: counts.length > 0 && merged === counts.length,
        counts,
        mean: counts.length === 0 ? 0 : total / counts.length,
        merged,
        mergedBeyondTolerance: counts.length > 0 && merged > mergedTolerance,
        mergedTolerance,
        unmeasured: faceted.length > 0 && counts.length === 0
    };
}

/** What became of the faceted readings: each record's signal, or its HTTP status. */
const facetedOutcomeHistogram = (cases: VerdictCaseRecord[]): string => {
    const labels = cases
        .filter(isFaceted)
        .map(record =>
            record.signal === 'infrastructure'
                ? `infrastructure ${statusList(record.httpStatus === undefined ? [] : [record.httpStatus])}`
                : record.signal
        );

    return [...new Set(labels)]
        .map(label => `${label} x${labels.filter(other => other === label).length}`)
        .join(', ');
};

const facetHistogram = (counts: number[]): string =>
    [...new Set(counts)]
        .sort((left, right) => left - right)
        .map(count => {
            const occurrences = counts.filter(other => other === count).length;

            return `${plural(count, 'facet')} x${occurrences}`;
        })
        .join(', ');

const facetBreadthLine = (breadth: FacetBreadth): string => {
    if (breadth.counts.length === 0) {
        return breadth.attempted === 0
            ? 'no faceted reading was attempted'
            : `NONE of ${plural(breadth.attempted, 'attempted reading')} reported a facet count`;
    }

    const summary = `mean ${breadth.mean.toFixed(1)} over ${plural(breadth.counts.length, 'reading')} (${facetHistogram(breadth.counts)})`;

    if (breadth.collapsed) {
        return `${summary} -- EVERY reading merged to a single facet`;
    }

    // Deliberately a different sentence: at 2 of 10 the one above would be false.
    return breadth.mergedBeyondTolerance
        ? `${summary} -- ${breadth.merged} of ${breadth.counts.length} merged to a single facet, over the ${breadth.mergedTolerance} tolerated`
        : summary;
};

/**
 * The message for a run that could not measure what it was built to measure, or
 * `undefined` when it could. Three causes, three messages: the faceted readings came back
 * and raised a single concern *each*, or more of them merged than the tolerated rate
 * allows, or they did not come back gradeable at all. Each message says only what its own
 * cause establishes, so none of them can be false on another's data.
 *
 * Computed before the summary and before the verdict file is written, because both have to
 * report the status the run will exit with.
 */
export function facetBreadthAbort(cases: VerdictCaseRecord[]): string | undefined {
    const breadth = facetBreadthFrom(cases);

    if (breadth.collapsed) {
        return [
            `Every graded faceted reading analysed at most one facet (${plural(breadth.counts.length, 'reading')}),`,
            'so this run could not measure facet collapse at all: one facet of one is always',
            'complete, so it grades ok however the reading was written. Reword the faceted',
            'question in scripts/verification/cases.ts so it raises several distinct concerns,',
            'or investigate the intent classifier, before trusting the bounds verdict.'
        ].join(' ');
    }

    if (breadth.mergedBeyondTolerance) {
        return [
            `${breadth.merged} of ${plural(breadth.counts.length, 'graded faceted reading')} analysed a single`,
            `facet, and at most ${breadth.mergedTolerance} may (${asPercentage(TOLERATED_SIGNAL_RATE)} of those measured, minimum one).`,
            'A single facet of one is always complete, so each of those readings grades ok',
            'however it was written, and this run measured facet collapse on the remainder',
            'only. Reword the faceted question in scripts/verification/cases.ts so it raises',
            'several distinct concerns, or investigate the intent classifier, before trusting',
            'this run.'
        ].join(' ');
    }

    if (breadth.unmeasured) {
        return [
            `No faceted reading produced a gradeable response: ${plural(breadth.attempted, 'faceted reading')}`,
            `attempted, and they came back as ${facetedOutcomeHistogram(cases)}.`,
            'Nothing about facet collapse was measured, so this run says nothing about the',
            'defect it exists to detect, whatever the other cases graded.'
        ].join(' ');
    }

    return undefined;
}

// --- Infrastructure ------------------------------------------------------------------

/** The distinct HTTP statuses the infrastructure records carry, ascending. */
export function infrastructureStatusesFrom(cases: VerdictCaseRecord[]): number[] {
    return [
        ...new Set(
            cases.flatMap(record =>
                record.signal === 'infrastructure' && record.httpStatus !== undefined
                    ? [record.httpStatus]
                    : []
            )
        )
    ].sort((left, right) => left - right);
}

/**
 * 429 is throttling and 503 covers retrieval, generation and composer unavailability, and
 * an exhausted generation budget looks the same as a truncated one at this layer. Naming
 * the statuses and pointing at the API's own output is what separates "Bedrock was busy"
 * from "generation keeps truncating" without inventing an error code the verdict record
 * does not carry.
 */
const inconclusiveNote = (cases: VerdictCaseRecord[]): string[] => {
    const statuses = infrastructureStatusesFrom(cases);

    if (statuses.length === 0) {
        return [
            'No reading could be graded, and none failed at an infrastructure status either.',
            ''
        ];
    }

    return [
        `No reading could be graded: every one failed at ${statusList(statuses)}.`,
        '429 is Bedrock throttling; 503 is retrieval, generation or composer',
        'unavailability, including a generation that ran out of tokens. For which one it',
        'was: when this harness started the API it prints that process output to stderr,',
        "and when --base-url targeted a server it did not start, that server's own logs",
        'hold it instead.',
        ''
    ];
};

// --- Per-reading progress ------------------------------------------------------------

/** Fills the same column the completion line's duration occupies, so the pair aligns. */
const IN_FLIGHT = 'sending';
const DURATION_WIDTH = IN_FLIGHT.length;

const position = (index: number, total: number): string =>
    `[${String(index).padStart(String(total).length)}/${total}]`;

export type ReadingStartInput = { caseId: string; index: number; total: number };

/**
 * Printed before the request goes out. The completion line alone is not enough: a reading
 * hung for its full 120-second timeout would print nothing at all, which is exactly the
 * "is it working or stuck?" question these lines exist to answer.
 */
export function readingStartLine({
    caseId,
    index,
    total
}: ReadingStartInput): string {
    return `${position(index, total)} ${caseId.padEnd(10)}${IN_FLIGHT.padStart(DURATION_WIDTH)}`;
}

/**
 * Printed when an interrupt arrived after the last reading was graded — during the child's
 * shutdown, the summary, the verdict write or the breadth check — so nobody reading the
 * output wonders whether the interrupt truncated the run.
 *
 * It says only what the count establishes. The count comes from the records the run
 * produced, so it stays honest on its own; a sentence beside it claiming the whole case
 * plan completed would not, because that claim rests on the driver's five interrupt checks
 * and this function cannot see them. The operator can compare the number against the
 * summary's own reading count.
 */
export function interruptedAfterReadingsLine(readings: number): string {
    return `Interrupted during cleanup. ${plural(readings, 'reading')} had completed and been graded before the interrupt arrived, and the verdict reported here is computed from them.`;
}

export type ProgressInput = {
    durationMs: number;
    index: number;
    record: VerdictCaseRecord;
    total: number;
};

/**
 * One line per completed reading. The default run is twelve Bedrock round trips and
 * `--runs 200` is over two hundred, so without this the one command that spends money
 * looks identical whether it is working or hung.
 */
export function progressLine({
    durationMs,
    index,
    record,
    total
}: ProgressInput): string {
    const seconds = `${(durationMs / 1_000).toFixed(1)}s`;
    const detail =
        record.signal === 'infrastructure'
            ? `infrastructure ${statusList(record.httpStatus === undefined ? [] : [record.httpStatus])}`
            : record.signal;
    const facets =
        record.intentFacetCount === undefined
            ? ''
            : ` (${record.intentFacetCount} analysed, ${record.facetCount ?? 0} mapped)`;

    return `${position(index, total)} ${record.caseId.padEnd(10)}${seconds.padStart(DURATION_WIDTH)}  ${detail}${facets}`;
}

// --- The summary ---------------------------------------------------------------------

export type SummaryInput = {
    file: VerdictFile;
    generationModelId: string;
    region: string;
    verdictPath: string;
};

/**
 * The last line of the summary, and so the one line that survives a truncated stdout. It
 * reports the status the process exits with, not the bounds verdict: a run whose bounds
 * passed but whose facet breadth could not be measured exits 2, and a final line reading
 * `Verdict: pass` on that run is the single most misleading thing this harness could
 * print. The bounds verdict is still named whenever the two differ, because it remains
 * true and useful.
 */
const verdictLine = ({ result, runOutcome }: VerdictFile): string => {
    const line = `Verdict: ${runOutcome.status} (exit ${runOutcome.exitCode})`;

    return runOutcome.couldNotEvaluate === undefined
        ? line
        : `${line} -- bounds verdict ${result.verdict}, but this run could not measure facet breadth`;
};

export function summaryFor({
    file,
    generationModelId,
    region,
    verdictPath
}: SummaryInput): string {
    const { result } = file;
    const breadth = facetBreadthFrom(file.cases);

    return [
        '',
        `Live reading check: ${file.stackName} (${region})`,
        field('generation model', generationModelId),
        field('corpus version', file.corpusVersion),
        field('base url', file.baseUrl),
        field('faceted runs', String(file.runs)),
        field(
            'readings',
            `${file.cases.length} (${result.graded} graded, ${result.infrastructure} infrastructure)`
        ),
        field('faceted facets', facetBreadthLine(breadth)),
        ...(result.infrastructure === 0
            ? []
            : [
                  field(
                      'infrastructure',
                      `${plural(result.infrastructure, 'reading')} at ${statusList(infrastructureStatusesFrom(file.cases))}`
                  )
              ]),
        '',
        row(['signal', 'count', 'rate', 'bound']),
        ...READING_SIGNALS.map(signal =>
            row([
                signal,
                String(result.counts[signal]),
                asPercentage(result.rates[signal]),
                signal === 'ok' ? '-' : String(result.bounds[signal])
            ])
        ),
        '',
        ...(result.violations.length === 0
            ? []
            : [
                  'Violations:',
                  ...result.violations.map(violation => `  ${violation}`),
                  ''
              ]),
        ...(result.verdict === 'inconclusive' ? inconclusiveNote(file.cases) : []),
        ...(file.runOutcome.couldNotEvaluate === undefined
            ? []
            : ['Could not evaluate:', `  ${file.runOutcome.couldNotEvaluate}`, '']),
        `Verdict file: ${verdictPath}`,
        verdictLine(file),
        ''
    ].join('\n');
}
