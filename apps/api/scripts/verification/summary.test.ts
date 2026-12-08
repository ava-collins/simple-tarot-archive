import { describe, expect, it } from 'vitest';
import type { IntentMode } from '../../src/intent/contracts';
import type { ReadingSignal } from './contracts';
import { evaluateBounds, type CaseOutcome } from './evaluate-bounds';
import { gradeReadingResponse } from './grade-reading-response';
import {
    asPercentage,
    facetBreadthAbort,
    facetBreadthFrom,
    infrastructureStatusesFrom,
    interruptedAfterReadingsLine,
    progressLine,
    readingStartLine,
    summaryFor
} from './summary';
import {
    runOutcomeFrom,
    verdictCaseRecordFrom,
    type VerdictFile
} from './verdict-record';

type Entry = { body?: unknown; expected: IntentMode; outcome: CaseOutcome };

/**
 * Shaped like `mapGeneratedReadingResponse`'s output: `facets` is omitted rather than
 * empty when nothing was mapped, and `intentFallback` only ever appears as `true`. The
 * `grader agrees with every fixture body` test below is what keeps these honest — a
 * fixture that claimed a signal its own body does not earn would undercut the point of
 * building these records with the real `verdictCaseRecordFrom`.
 */
const readingBody = (
    intentMode: IntentMode,
    intentFacetCount: number,
    mappedFacets: number,
    intentFallback?: true
) => ({
    ...(mappedFacets === 0
        ? {}
        : {
              facets: Array.from({ length: mappedFacets }, (_, index) => ({
                  id: `facet-${index}`,
                  label: 'A concern',
                  text: 'One answered line.'
              }))
          }),
    metadata: {
        composerMode: 'enabled',
        intentFacetCount,
        ...(intentFallback === undefined ? {} : { intentFallback }),
        intentMode,
        itemCount: 1,
        mode: 'bedrock'
    }
});

const graded = (
    caseId: string,
    expected: IntentMode,
    signal: ReadingSignal,
    body: unknown
): Entry => ({
    body,
    expected,
    outcome: { caseId, grade: { signal }, kind: 'graded' }
});

const faceted = (
    signal: ReadingSignal,
    intentFacetCount: number,
    mappedFacets = intentFacetCount
): Entry =>
    graded(
        'faceted',
        'faceted',
        signal,
        readingBody('faceted', intentFacetCount, mappedFacets)
    );

/** Analysed several concerns, answered them in one paragraph: the known defect. */
const fullCollapse = (intentFacetCount: number): Entry =>
    graded(
        'faceted',
        'faceted',
        'full-collapse',
        readingBody('faceted', intentFacetCount, 0, true)
    );

/** Classification failed open, so the reading carries no facet count at all. */
const failOpen = (): Entry => ({
    body: {
        metadata: {
            composerMode: 'enabled',
            intentFallback: true,
            intentMode: 'guidance',
            itemCount: 1,
            mode: 'bedrock'
        }
    },
    expected: 'faceted',
    outcome: { caseId: 'faceted', grade: { signal: 'fail-open' }, kind: 'graded' }
});

const guidance = (): Entry =>
    graded('guidance', 'guidance', 'ok', readingBody('guidance', 0, 0));

const wildcard = (): Entry =>
    graded('wildcard', 'wildcard', 'ok', readingBody('wildcard', 0, 0));

const infrastructure = (status: number, expected: IntentMode = 'faceted'): Entry => ({
    expected,
    outcome: { caseId: expected, kind: 'infrastructure', status }
});

/**
 * Assembled in the driver's own order — records, bounds, breadth abort, run outcome — so
 * the summary and the verdict file under test are the ones a paid run would produce. A
 * test that built `runOutcome` by hand could not catch the ordering defect these tests
 * exist to pin: the summary and the file both reported the bounds verdict on a run that
 * exited 2.
 */
const fileFrom = (entries: Entry[]): VerdictFile => {
    const cases = entries.map(entry =>
        verdictCaseRecordFrom(entry.outcome, entry.expected, entry.body)
    );
    const result = evaluateBounds(entries.map(entry => entry.outcome));

    return {
        baseUrl: 'http://127.0.0.1:41234',
        cases,
        corpusVersion: 'a'.repeat(64),
        finishedAt: '2026-12-08T00:04:00.000Z',
        result,
        runOutcome: runOutcomeFrom(result, facetBreadthAbort(cases)),
        runs: entries.filter(entry => entry.expected === 'faceted').length,
        stackName: 'SimpleTarotBedrockRag-dev',
        startedAt: '2026-12-08T00:00:00.000Z'
    };
};

const casesOf = (entries: Entry[]) => fileFrom(entries).cases;

const summaryOf = (entries: Entry[]): string =>
    summaryFor({
        file: fileFrom(entries),
        generationModelId: 'amazon.nova-lite-v1:0',
        region: 'us-east-2',
        verdictPath: '/repo/apps/api/.verification/live-2026-12-08T00:00:00.000Z.json'
    });

/** What survives a truncated stdout: the last line with anything on it. */
const finalLine = (summary: string): string =>
    summary
        .split('\n')
        .filter(line => line.trim().length > 0)
        .at(-1) ?? '';

const cleanPass = (): Entry[] => [
    guidance(),
    ...Array.from({ length: 10 }, () => faceted('ok', 3)),
    wildcard()
];

/** Every faceted reading analysed one facet: ten `ok` grades and nothing measured. */
const collapsedPass = (): Entry[] => [
    guidance(),
    ...Array.from({ length: 10 }, () => faceted('ok', 1)),
    wildcard()
];

/** Ten faceted readings lost to infrastructure, the other two cases graded ok. */
const unmeasuredPass = (): Entry[] => [
    guidance(),
    ...Array.from({ length: 10 }, () => infrastructure(503)),
    wildcard()
];

describe('fixtures', () => {
    it('builds bodies the real grader agrees with', () => {
        const entries = [
            guidance(),
            wildcard(),
            faceted('ok', 3),
            faceted('ok', 1),
            faceted('partial-collapse', 3, 2),
            fullCollapse(3),
            failOpen()
        ];

        for (const entry of entries) {
            if (entry.outcome.kind !== 'graded') continue;
            expect(gradeReadingResponse(entry.body, entry.expected).signal).toBe(
                entry.outcome.grade.signal
            );
        }
    });
});

describe('asPercentage', () => {
    it('renders a rate to one decimal place', () => {
        expect(asPercentage(0)).toBe('0.0%');
        expect(asPercentage(0.1)).toBe('10.0%');
        expect(asPercentage(1)).toBe('100.0%');
    });
});

describe('summaryFor', () => {
    it('reports a clean pass with no violations block', () => {
        const summary = summaryOf(cleanPass());
        expect(summary).toContain('SimpleTarotBedrockRag-dev (us-east-2)');
        expect(summary).toContain('amazon.nova-lite-v1:0');
        expect(summary).toContain('Verdict: pass');
        expect(summary).toContain('12 (12 graded, 0 infrastructure)');
        expect(summary).not.toContain('Violations:');
        // The infrastructure field is rendered only when there is one, so this fails if
        // that condition is ever dropped. Anchored, because `field` pads its label.
        expect(summary).not.toMatch(/^ {2}infrastructure/m);
    });
    it('names the verdict file path', () => {
        expect(summaryOf(cleanPass())).toContain(
            '/repo/apps/api/.verification/live-2026-12-08T00:00:00.000Z.json'
        );
    });
    it('never renders NaN when nothing was graded', () => {
        const summary = summaryOf([
            infrastructure(503, 'guidance'),
            ...Array.from({ length: 10 }, () => infrastructure(429))
        ]);
        expect(summary).not.toContain('NaN');
        expect(summary).toContain('0.0%');
        expect(summary).toContain('Verdict: inconclusive');
    });
    it('lists the violations and the failing verdict', () => {
        const summary = summaryOf([
            guidance(),
            fullCollapse(3),
            ...Array.from({ length: 9 }, () => faceted('ok', 3)),
            wildcard()
        ]);
        expect(summary).toContain('Violations:');
        expect(summary).toContain('full-collapse: 1 of 12 graded responses');
        expect(summary).toContain('Verdict: violation (exit 1)');
    });
    it('names the distinct infrastructure statuses once each', () => {
        const summary = summaryOf([
            guidance(),
            infrastructure(429),
            infrastructure(429),
            infrastructure(503),
            ...Array.from({ length: 7 }, () => faceted('ok', 3)),
            wildcard()
        ]);
        expect(summary).toContain('3 readings at HTTP 429, 503');
        // The mirror of the clean-pass assertion: one of the two fails if the field's
        // condition is ever dropped or inverted.
        expect(summary).toMatch(/^ {2}infrastructure/m);
    });
    it('tells an all-infrastructure run where the cause is recorded', () => {
        const summary = summaryOf([infrastructure(503), infrastructure(429)]);
        expect(summary).toContain('No reading could be graded');
        expect(summary).toContain('HTTP 429, 503');
        // True in both modes: stderr when this harness started the API, the server's own
        // logs when --base-url pointed at one it did not.
        expect(summary).toContain('stderr');
        expect(summary).toContain('--base-url');
    });
    it('reports the facet count distribution and its mean', () => {
        const summary = summaryOf([
            guidance(),
            faceted('ok', 2),
            faceted('ok', 2),
            ...Array.from({ length: 8 }, () => faceted('ok', 3)),
            wildcard()
        ]);
        expect(summary).toContain('2 facets x2, 3 facets x8');
        expect(summary).toContain('mean 2.8 over 10 readings');
    });
    it('marks a run where every faceted reading merged to one facet', () => {
        const summary = summaryOf([
            guidance(),
            ...Array.from({ length: 10 }, () => faceted('ok', 1)),
            wildcard()
        ]);
        expect(summary).toContain('EVERY reading merged to a single facet');
        // Was `Verdict: pass` on a run that exits 2. The bounds verdict is still named,
        // because it is still true.
        expect(summary).toContain('Verdict: inconclusive (exit 2)');
        expect(summary).toContain('bounds verdict pass');
    });
    it('marks a passing run where no faceted reading reported a facet count', () => {
        const summary = summaryOf(unmeasuredPass());
        expect(summary).toContain('NONE of 10 attempted readings reported a facet count');
        // `evaluateBounds` knows nothing about which case is which, so two graded ok
        // responses out of twelve readings is a pass as far as the bounds are concerned --
        // and the run still exits 2, which is what the verdict line has to say.
        expect(summary).toContain('Verdict: inconclusive (exit 2)');
        expect(summary).toContain('bounds verdict pass');
    });
    it('says so when no faceted reading was attempted at all', () => {
        expect(summaryOf([guidance(), wildcard()])).toContain(
            'no faceted reading was attempted'
        );
    });
});

/**
 * The regression tests for the defect where the summary's final line and the verdict file
 * both read `pass` on a run that exits 2. Both breadth-abort causes are probed, and the
 * assertions are on the file's content and on the summary's final line rather than only on
 * a status: the exit code was always 2, and it was the two reports that lied.
 */
describe('a run that cannot measure facet breadth', () => {
    const causes: [string, () => Entry[]][] = [
        ['every faceted reading merged to one facet', collapsedPass],
        ['every faceted reading lost to a 503', unmeasuredPass]
    ];

    for (const [cause, entries] of causes) {
        describe(cause, () => {
            it('records inconclusive and exit 2 in the verdict file', () => {
                const { runOutcome } = fileFrom(entries());
                expect(runOutcome.status).toBe('inconclusive');
                expect(runOutcome.exitCode).toBe(2);
            });
            it('keeps the bounds verdict in the file, because it is true', () => {
                // The two fields are the point: `result` is what the bounds evaluated and
                // `runOutcome` is what the run concluded. Neither is rewritten.
                expect(fileFrom(entries()).result.verdict).toBe('pass');
            });
            it('names the reason in the file, so the file alone is enough', () => {
                const { runOutcome } = fileFrom(entries());
                expect(runOutcome.couldNotEvaluate).toBeDefined();
                expect(runOutcome.couldNotEvaluate).toBe(
                    facetBreadthAbort(fileFrom(entries()).cases)
                );
            });
            it('ends the summary with the status the run exits with', () => {
                expect(finalLine(summaryOf(entries()))).toBe(
                    'Verdict: inconclusive (exit 2) -- bounds verdict pass, but this run could not measure facet breadth'
                );
            });
            it('states the reason in the summary too', () => {
                expect(summaryOf(entries())).toContain('Could not evaluate:');
            });
        });
    }

    it('ends a clean run with a bare passing verdict line', () => {
        expect(finalLine(summaryOf(cleanPass()))).toBe('Verdict: pass (exit 0)');
        expect(fileFrom(cleanPass()).runOutcome).toEqual({
            exitCode: 0,
            status: 'pass'
        });
    });

    it('keeps exit 1 when the bounds found a violation as well', () => {
        // A violation outranks an unmeasurability, and the file still says breadth was
        // unmeasured so the next run is not planned on a false premise.
        const entries = [
            guidance(),
            fullCollapse(1),
            ...Array.from({ length: 9 }, () => faceted('ok', 1)),
            wildcard()
        ];
        const { runOutcome } = fileFrom(entries);
        expect(runOutcome).toMatchObject({ exitCode: 1, status: 'violation' });
        expect(runOutcome.couldNotEvaluate).toContain('one facet');
        expect(finalLine(summaryOf(entries))).toContain('Verdict: violation (exit 1)');
    });
});

describe('facetBreadthFrom', () => {
    it('counts only graded faceted readings that reported a facet count', () => {
        const breadth = facetBreadthFrom(
            casesOf([
                guidance(),
                wildcard(),
                infrastructure(503),
                faceted('ok', 4),
                faceted('ok', 2)
            ])
        );
        expect(breadth.counts).toEqual([4, 2]);
        expect(breadth.mean).toBe(3);
        expect(breadth.attempted).toBe(3);
        expect(breadth.collapsed).toBe(false);
        expect(breadth.unmeasured).toBe(false);
        expect(breadth.merged).toBe(0);
        expect(breadth.mergedBeyondTolerance).toBe(false);
    });
    it('tolerates max(1, floor(measured * 0.1)) merged readings', () => {
        const toleranceOver = (measured: number, merged: number) =>
            facetBreadthFrom(
                casesOf([
                    ...Array.from({ length: merged }, () => faceted('ok', 1)),
                    ...Array.from({ length: measured - merged }, () => faceted('ok', 3))
                ])
            );
        // One is always allowed, whatever the run size; the second never is below twenty.
        expect(toleranceOver(1, 1).mergedTolerance).toBe(1);
        expect(toleranceOver(10, 1).mergedBeyondTolerance).toBe(false);
        expect(toleranceOver(10, 2).mergedBeyondTolerance).toBe(true);
        expect(toleranceOver(20, 2).mergedTolerance).toBe(2);
        expect(toleranceOver(20, 2).mergedBeyondTolerance).toBe(false);
        expect(toleranceOver(20, 3).mergedBeyondTolerance).toBe(true);
    });
    it('is unmeasured, not collapsed, when every faceted reading failed', () => {
        const breadth = facetBreadthFrom(casesOf([guidance(), infrastructure(429)]));
        expect(breadth.counts).toEqual([]);
        expect(breadth.attempted).toBe(1);
        expect(breadth.collapsed).toBe(false);
        expect(breadth.unmeasured).toBe(true);
        expect(breadth.mean).toBe(0);
    });
    it('is neither when no faceted reading was attempted', () => {
        const breadth = facetBreadthFrom(casesOf([guidance(), wildcard()]));
        expect(breadth.attempted).toBe(0);
        expect(breadth.collapsed).toBe(false);
        expect(breadth.unmeasured).toBe(false);
    });
});

describe('facetBreadthAbort', () => {
    it('aborts when every graded faceted reading analysed a single facet', () => {
        const message = facetBreadthAbort(
            casesOf([
                guidance(),
                ...Array.from({ length: 10 }, () => faceted('ok', 1)),
                wildcard()
            ])
        );
        expect(message).toContain('at most one facet (10 readings)');
        expect(message).toContain('cases.ts');
    });
    it('does not abort when one of ten merged and the rest did not', () => {
        expect(
            facetBreadthAbort(
                casesOf([
                    guidance(),
                    faceted('ok', 1),
                    ...Array.from({ length: 9 }, () => faceted('ok', 3)),
                    wildcard()
                ])
            )
        ).toBeUndefined();
    });
    it('aborts when two of ten merged, which is over the tolerated rate', () => {
        const message = facetBreadthAbort(
            casesOf([
                guidance(),
                ...Array.from({ length: 2 }, () => faceted('ok', 1)),
                ...Array.from({ length: 8 }, () => faceted('ok', 3)),
                wildcard()
            ])
        );
        expect(message).toContain('2 of 10 graded faceted readings');
        expect(message).toContain('at most 1 may');
        expect(message).toContain('10.0%');
    });
    it('does not call a partial merge EVERY reading, which would be false', () => {
        // Two concepts, two messages: the collapse message is still reserved for a run
        // where every measured reading merged.
        const message = facetBreadthAbort(
            casesOf([
                guidance(),
                ...Array.from({ length: 3 }, () => faceted('ok', 1)),
                ...Array.from({ length: 7 }, () => faceted('ok', 3)),
                wildcard()
            ])
        );
        expect(message).toContain('3 of 10 graded faceted readings');
        expect(message).not.toContain('Every graded faceted reading');
    });
    it('keeps the all-merged message when every measured reading merged', () => {
        const message = facetBreadthAbort(casesOf(collapsedPass()));
        expect(message).toContain('Every graded faceted reading analysed at most one facet');
        expect(message).not.toContain('of 10 graded faceted readings analysed a single');
    });
    it('aborts a run that graded no faceted reading, naming what happened instead', () => {
        const message = facetBreadthAbort(casesOf(unmeasuredPass()));
        expect(message).toContain('No faceted reading produced a gradeable response');
        expect(message).toContain('10 faceted readings');
        expect(message).toContain('infrastructure HTTP 503 x10');
    });
    it('aborts a single faceted run lost to one 503, which the bounds call a pass', () => {
        const entries = [guidance(), infrastructure(503), wildcard()];
        expect(fileFrom(entries).result.verdict).toBe('pass');
        expect(facetBreadthAbort(casesOf(entries))).toContain('1 faceted reading');
    });
    it('aborts a single faceted run that only failed open, which carries no count', () => {
        const entries = [guidance(), failOpen(), wildcard()];
        expect(fileFrom(entries).result.verdict).toBe('pass');
        expect(facetBreadthAbort(casesOf(entries))).toContain('fail-open x1');
    });
    it('names a mixture of outcomes rather than only the first', () => {
        const message = facetBreadthAbort(
            casesOf([
                guidance(),
                infrastructure(503),
                infrastructure(429),
                failOpen(),
                wildcard()
            ])
        );
        expect(message).toContain('infrastructure HTTP 503 x1');
        expect(message).toContain('infrastructure HTTP 429 x1');
        expect(message).toContain('fail-open x1');
    });
    it('does not abort when no faceted reading was attempted at all', () => {
        expect(facetBreadthAbort(casesOf([guidance(), wildcard()]))).toBeUndefined();
    });
});

describe('infrastructureStatusesFrom', () => {
    it('returns each status once, ascending', () => {
        expect(
            infrastructureStatusesFrom(
                casesOf([
                    infrastructure(503),
                    infrastructure(429),
                    infrastructure(503),
                    faceted('ok', 3)
                ])
            )
        ).toEqual([429, 503]);
    });
});

describe('interruptedAfterReadingsLine', () => {
    it('reports the readings it counted and where the verdict came from', () => {
        const line = interruptedAfterReadingsLine(12);
        expect(line).toContain('12 readings had completed and been graded');
        expect(line).toContain('computed from them');
    });
    it('claims nothing the count cannot establish', () => {
        // The count is self-correcting; prose about the whole plan would not be, because
        // it rests on interrupt checks this function cannot see.
        const line = interruptedAfterReadingsLine(12);
        expect(line).not.toContain('whole case plan');
        expect(line).not.toContain('partial');
        expect(line).not.toContain('all ');
    });
    it('agrees with itself about a single reading', () => {
        expect(interruptedAfterReadingsLine(1)).toContain('1 reading had completed');
    });
});

describe('readingStartLine', () => {
    it('reports a reading in flight, aligned with its completion line', () => {
        expect(readingStartLine({ caseId: 'faceted', index: 3, total: 12 })).toBe(
            '[ 3/12] faceted   sending'
        );
    });
});

describe('progressLine', () => {
    const recordOf = (entry: Entry) =>
        verdictCaseRecordFrom(entry.outcome, entry.expected, entry.body);

    it('reports a graded reading with its facet counts', () => {
        expect(
            progressLine({
                durationMs: 4_210,
                index: 3,
                record: recordOf(faceted('partial-collapse', 3, 2)),
                total: 12
            })
        ).toBe('[ 3/12] faceted      4.2s  partial-collapse (3 analysed, 2 mapped)');
    });
    it('reports an infrastructure reading with its status', () => {
        expect(
            progressLine({
                durationMs: 800,
                index: 12,
                record: recordOf(infrastructure(503)),
                total: 12
            })
        ).toBe('[12/12] faceted      0.8s  infrastructure HTTP 503');
    });
});
